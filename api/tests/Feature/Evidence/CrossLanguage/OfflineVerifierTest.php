<?php

require_once __DIR__ . '/../Support/H1ProtectedEvidenceHelpers.php';

use App\Jobs\Evidence\SubmitEvidenceDelivery;
use App\Models\Evidence\EvidenceRequest;
use App\Services\Evidence\Core\CanonicalJson;
use App\Services\Evidence\Package\EvidencePackageBuilder;
use App\Services\Evidence\Plane\EvidencePlane;
use App\Services\Evidence\Plane\FakeEvidencePlane;
use App\Services\Evidence\Processing\EvidenceProcessor;
use App\Services\Evidence\Trust\PinnedTrust;
use App\Services\Pdf\PdfDriver;
use Illuminate\Support\Facades\Bus;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Storage;
use Symfony\Component\Process\ExecutableFinder;
use Symfony\Component\Process\Process;

// Runs a real protected submission through the PHP application and the fake plane, then checks
// the downloaded package with the TypeScript offline verifier that recipients use.

function offline_verifier_cli(): string
{
    return base_path('../services/evidence-plane/dist/verifier/formy-verify.mjs');
}

function offline_verifier_or_skip(): array
{
    $cli = offline_verifier_cli();
    $node = env('FORMY_NODE_BINARY') ?: (new ExecutableFinder())->find('node');
    $missing = ! is_file($cli) ? 'the evidence plane verifier is not built (npm run build in services/evidence-plane)' : ($node === null ? 'node is not installed' : null);
    if ($missing !== null) {
        if (filter_var(env('FORMY_REQUIRE_PLANE_VERIFIER', false), FILTER_VALIDATE_BOOL)) {
            test()->fail('FORMY_REQUIRE_PLANE_VERIFIER is set but ' . $missing . '.');
        }
        test()->markTestSkipped('Offline verifier unavailable: ' . $missing . '.');
    }

    return [$node, $cli];
}

function offline_run_verifier(string $zipBytes, array $bundle): array
{
    [$node, $cli] = offline_verifier_or_skip();
    $dir = sys_get_temp_dir() . DIRECTORY_SEPARATOR . 'formy-offline-' . bin2hex(random_bytes(6));
    mkdir($dir, 0700, true);
    try {
        file_put_contents($dir . '/package.zip', $zipBytes);
        file_put_contents($dir . '/bundle.json', CanonicalJson::encode($bundle));
        $process = new Process([$node, $cli, $dir . '/package.zip', '--bundle', $dir . '/bundle.json', '--environment', 'test', '--json']);
        $process->setTimeout(60)->run();
        $report = json_decode($process->getOutput(), true);
        expect($report)->toBeArray('Verifier printed no JSON report. stderr: ' . $process->getErrorOutput());

        return [$process->getExitCode(), $report];
    } finally {
        @unlink($dir . '/package.zip');
        @unlink($dir . '/bundle.json');
        @rmdir($dir);
    }
}

function offline_failed_checks(array $report): array
{
    return collect($report['checks'] ?? [])->reject(fn (array $check): bool => $check['ok'] === true)->pluck('id')->values()->all();
}

function offline_rewrite_entry(string $zipBytes, callable $select, callable $rewrite): string
{
    $path = tempnam(sys_get_temp_dir(), 'formy-zip-');
    file_put_contents($path, $zipBytes);
    try {
        $zip = new ZipArchive();
        expect($zip->open($path))->toBeTrue();
        $name = null;
        for ($i = 0; $i < $zip->numFiles; $i++) {
            $candidate = (string) $zip->getNameIndex($i);
            if ($select($candidate)) {
                $name = $candidate;
                break;
            }
        }
        expect($name)->not->toBeNull('No package entry matched the tamper selector.');
        $zip->addFromString($name, $rewrite((string) $zip->getFromName($name)));
        $zip->close();

        return (string) file_get_contents($path);
    } finally {
        @unlink($path);
    }
}

beforeEach(function (): void {
    Storage::fake('local');
    config([
        'filesystems.default' => 'local',
        'evidence.enabled' => true,
        'evidence.environment' => 'test',
        'evidence.plane_driver' => 'fake',
        'evidence.staging_disk' => 'local',
        'evidence.storage_disk' => 'local',
        'evidence.binding.secret' => str_repeat('c', 32),
        'evidence.fake_plane.state_path' => null,
        'opnform.custom_code.enable_self_hosted' => false,
        'pdf.driver' => 'null',
    ]);
    Cache::forget('evidence.plane_readiness.v1');
    $plane = new FakeEvidencePlane();
    $plane->reset();
    $this->app->instance(EvidencePlane::class, $plane);
    $this->app->forgetInstance(PinnedTrust::class);
    $this->app->bind(PdfDriver::class, fn () => new class () implements PdfDriver {
        public function htmlToPdf(string $html): string
        {
            return "%PDF-1.4\n%" . hash('sha256', $html) . "\n%%EOF\n";
        }

        public function producesRealPdfs(): bool
        {
            return true;
        }
    });
});

function offline_completed_request(): EvidenceRequest
{
    Bus::fake();
    $form = h1_form();
    $requestId = test()->postJson(route('forms.answer', $form->slug), h1_payload($form))
        ->assertOk()
        ->assertJsonPath('evidence.status', EvidenceRequest::STATUS_APPROVAL_RECORDED)
        ->json('evidence.request_id');

    app(EvidenceProcessor::class)->advance($requestId);
    expect(EvidenceRequest::findOrFail($requestId)->status)->toBe(EvidenceRequest::STATUS_COMPLETED);
    app()->call([new SubmitEvidenceDelivery($requestId), 'handle']);

    // The daily inventory root exists only once its day has ended; reconciliation then fetches,
    // verifies and stores the recipient's inclusion proof.
    test()->travel(1)->days();
    test()->artisan('evidence:reconcile --limit=10')->assertSuccessful();

    return EvidenceRequest::findOrFail($requestId);
}

function offline_completed_package(): array
{
    $request = offline_completed_request();
    $package = app(EvidencePackageBuilder::class)->build($request);

    return [Storage::disk($package->disk)->get($package->path), app(EvidencePlane::class)->trustBundle()];
}

it('reconcile stores the verified inventory proof once the completion day has ended', function (): void {
    $request = offline_completed_request();

    expect($request->delivery_attestation)->toBeArray()
        ->and($request->inventory_proof)->toBeArray()
        ->and($request->inventory_proof['root'] ?? null)->toBeString()
        ->and($request->inventory_proof['proof']['leaf']['completion_id'] ?? null)->toBe($request->completion_id)
        ->and($request->inventory_proof['proof']['leaf']['completion'] ?? null)->toBe($request->completion_digest);
});

it('verifies an HTTP-captured protected submission offline with the recipient verifier', function (): void {
    offline_verifier_or_skip();
    [$zip, $bundle] = offline_completed_package();

    [$exitCode, $report] = offline_run_verifier($zip, $bundle);

    $ids = collect($report['checks'])->pluck('id')->all();
    expect(offline_failed_checks($report))->toBe([])
        ->and($report['verdict'])->toBe('test_material')
        ->and($report['ok'])->toBeTrue()
        // Exit 0 is reserved for production evidence; test material always exits 1.
        ->and($exitCode)->toBe(1)
        ->and($ids)->toContain('zip-open', 'zip-safety', 'C-signature', 'M-S-signature', 'C-manifest-attestation', 'C-manifest-digest', 'environment-consistent', 'P-A-digests', 'P-F-digests', 'receipts', 'delivery', 'inventory')
        ->and(collect($report['objects'])->pluck('role')->all())->toContain('approval-input', 'consent-event', 'form-definition');
});

it('fails offline verification when one archived object is altered', function (): void {
    offline_verifier_or_skip();
    [$zip, $bundle] = offline_completed_package();

    $tampered = offline_rewrite_entry(
        $zip,
        fn (string $name): bool => str_starts_with($name, 'objects/') && str_ends_with($name, '.pdf'),
        fn (string $bytes): string => $bytes . "\n% appended after sealing\n",
    );
    [$exitCode, $report] = offline_run_verifier($tampered, $bundle);

    expect($report['verdict'])->toBe('failed')
        ->and($report['ok'])->toBeFalse()
        ->and($exitCode)->toBe(1)
        ->and(offline_failed_checks($report))->not->toBe([]);
});

it('fails offline verification against a trust bundle from different keys', function (): void {
    offline_verifier_or_skip();
    [$zip] = offline_completed_package();

    [$exitCode, $report] = offline_run_verifier($zip, (new FakeEvidencePlane())->trustBundle());

    expect($report['verdict'])->toBe('failed')
        ->and($report['ok'])->toBeFalse()
        ->and($exitCode)->toBe(1);
});
