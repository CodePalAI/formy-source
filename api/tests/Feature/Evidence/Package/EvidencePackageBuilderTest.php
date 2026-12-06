<?php

use App\Models\Evidence\EvidenceObject;
use App\Models\Evidence\EvidenceRequest;
use App\Services\Evidence\Core\Base64Url;
use App\Services\Evidence\Core\CanonicalJson;
use App\Services\Evidence\Core\Digest;
use App\Services\Evidence\Package\EvidencePackageBuilder;
use App\Services\Evidence\Package\PackageUnavailable;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;

function h2bPackageStage(EvidenceRequest $request, string $role, string $mediaType, string $bytes): EvidenceObject
{
    $digest = Digest::of($bytes);
    $path = 'evidence/staging/'.$request->id.'/'.Digest::hexOf($digest);
    Storage::disk('local')->put($path, $bytes);

    return EvidenceObject::query()->create([
        'evidence_request_id' => $request->id,
        'role' => $role,
        'name' => $role.'.bin',
        'media_type' => $mediaType,
        'bytes' => strlen($bytes),
        'digest' => $digest,
        'disk' => 'local',
        'path' => $path,
        'plane_state' => 'adopted',
    ]);
}

function h2bPackageRequest(string $packageDisk = 'local'): array
{
    config(['evidence.environment' => 'test', 'evidence.storage_disk' => $packageDisk, 'evidence.staging_disk' => 'local']);
    Storage::fake('local');
    Storage::fake($packageDisk);

    $request = EvidenceRequest::factory()->create([
        'environment' => 'test',
        'status' => EvidenceRequest::STATUS_COMPLETED,
        'completion_id' => (string) Str::uuid7(),
        'completion_jws' => 'completion.jws.bytes',
        'completion_digest' => Digest::of('completion.jws.bytes'),
        'completed_at' => '2026-09-23 05:53:22',
    ]);
    h2bPackageStage($request, 'approval_input', 'application/json', '{"a":1}');
    h2bPackageStage($request, 'consent_event', 'application/json', '{"c":1}');
    h2bPackageStage($request, 'definition', 'application/json', '{"f":1}');
    h2bPackageStage($request, 'document', 'application/pdf', '%PDF-document');
    h2bPackageStage($request, 'certificate', 'application/pdf', '%PDF-certificate');

    $receiptBytes = CanonicalJson::encode([
        'archive' => ['key' => 'objects/x', 'lock_mode' => 'COMPLIANCE', 'region' => 'il-central-1', 'retain_until' => '2026-10-23T05:53:23.940Z', 'version_id' => 'v1'],
        'bytes' => 7,
        'digest' => Digest::of('payload'),
        'environment' => 'test',
        'media_type' => 'application/json',
        'request_id' => $request->id,
        'stored_at' => '2026-09-23T05:53:23.940Z',
        'type' => 'formy.evidence.archive-receipt/v1',
    ]);
    $request->forceFill([
        'manifest_attestation' => ['attestation' => 'manifest.jws.bytes', 'receipts' => [Base64Url::encode($receiptBytes)]],
        'delivery_attestation' => ['attestation' => 'delivery.jws.bytes', 'receipts' => []],
        'certificate_digest' => $request->objects()->where('role', 'certificate')->value('digest'),
    ])->save();

    return [$request->fresh(), $receiptBytes];
}

it('throws PackageUnavailable before completion', function () {
    config(['evidence.environment' => 'test', 'evidence.storage_disk' => 'local', 'evidence.fake_plane.state_path' => null]);
    Storage::fake('local');
    $request = EvidenceRequest::factory()->create([
        'environment' => 'test',
        'status' => EvidenceRequest::STATUS_PROCESSING,
    ]);

    expect(fn () => app(EvidencePackageBuilder::class)->build($request))->toThrow(PackageUnavailable::class);
});

it('throws PackageUnavailable when its scratch directory cannot be created', function () {
    [$request] = h2bPackageRequest('local');
    // A storage path of this test's own, so the shared scratch directory of
    // the other parallel workers is untouched.
    $storage = sys_get_temp_dir().'/formy-evidence-scratch-'.Str::random(12);
    mkdir($storage.'/app/evidence', 0775, true);
    // A file where the directory should be.
    file_put_contents($storage.'/app/evidence/package-tmp', '');
    $original = app()->storagePath();
    app()->useStoragePath($storage);

    try {
        expect(fn () => app(EvidencePackageBuilder::class)->build($request))
            ->toThrow(PackageUnavailable::class, 'Could not create the evidence package scratch directory.');
    } finally {
        app()->useStoragePath($original);
        unlink($storage.'/app/evidence/package-tmp');
        rmdir($storage.'/app/evidence');
        rmdir($storage.'/app');
        rmdir($storage);
    }
});

it('builds the exact package layout on a non-local disk with original receipt bytes and deterministic mtimes', function () {
    [$request, $receiptBytes] = h2bPackageRequest('s3');

    $package = app(EvidencePackageBuilder::class)->build($request);

    expect($package->disk)->toBe('s3')
        ->and(Storage::disk('s3')->exists($package->path))->toBeTrue()
        ->and($package->digest)->toStartWith('sha-256:');

    $inspectDir = storage_path('app/evidence/package-test');
    if (! is_dir($inspectDir)) {
        mkdir($inspectDir, 0775, true);
    }
    $zipPath = $inspectDir.'/package.zip';
    file_put_contents($zipPath, Storage::disk('s3')->get($package->path));
    $zip = new \ZipArchive();
    expect($zip->open($zipPath))->toBeTrue();
    $names = [];
    for ($i = 0; $i < $zip->numFiles; $i++) {
        $stat = $zip->statIndex($i);
        $names[] = $stat['name'];
        expect($stat['mtime'])->toBe($request->completed_at->getTimestamp());
    }
    sort($names);
    $receiptName = 'receipts/'.Digest::hexOf(Digest::of($receiptBytes)).'.json';
    $expected = [
        'README.txt',
        'certificate.pdf',
        'completion.jws',
        'delivery.jws',
        'manifest.jws',
        'objects/'.Digest::hexOf($request->objects()->where('role', 'approval_input')->value('digest')).'.json',
        'objects/'.Digest::hexOf($request->objects()->where('role', 'consent_event')->value('digest')).'.json',
        'objects/'.Digest::hexOf($request->objects()->where('role', 'definition')->value('digest')).'.json',
        'objects/'.Digest::hexOf($request->objects()->where('role', 'document')->value('digest')).'.pdf',
        'package.json',
        $receiptName,
    ];
    sort($expected);
    expect($names)->toBe($expected)->and($zip->getFromName($receiptName))->toBe($receiptBytes);
    $zip->close();
});

it('reuses a cached package and invalidates it when inventory proof arrives', function () {
    [$request] = h2bPackageRequest('s3');

    $first = app(EvidencePackageBuilder::class)->build($request);
    $second = app(EvidencePackageBuilder::class)->build($request->fresh());
    expect($second->digest)->toBe($first->digest);

    $request->forceFill(['inventory_proof' => ['proof' => ['ok' => true], 'root' => 'root.jws.bytes']])->save();
    $third = app(EvidencePackageBuilder::class)->build($request->fresh());
    expect($third->digest)->not->toBe($first->digest);
});

it('leaves the certificate out until the signed delivery manifest covers it', function () {
    [$request] = h2bPackageRequest('local');
    $request->forceFill(['delivery_attestation' => null])->save();

    $package = app(EvidencePackageBuilder::class)->build($request->fresh());

    $zipPath = storage_path('app/evidence/package-test/undelivered.zip');
    if (! is_dir(dirname($zipPath))) {
        mkdir(dirname($zipPath), 0775, true);
    }
    file_put_contents($zipPath, Storage::disk('local')->get($package->path));
    $zip = new \ZipArchive();
    expect($zip->open($zipPath))->toBeTrue();
    $names = [];
    for ($i = 0; $i < $zip->numFiles; $i++) {
        $names[] = $zip->statIndex($i)['name'];
    }
    $zip->close();

    expect($names)->not->toContain('certificate.pdf')
        ->and($names)->not->toContain('delivery.jws')
        ->and($names)->toContain('completion.jws');
});
