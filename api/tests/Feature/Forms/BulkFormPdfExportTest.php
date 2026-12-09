<?php

declare(strict_types=1);

/*
| Formy — bulk export of blank forms as one ZIP of print-ready PDFs.
|
| The counterpart to a bulk edit: change a sentence across a form library, then
| take the library away as files. The hard promise here is the negative one —
| a deployment with no real renderer must refuse rather than hand back six
| hundred blank pages that look like a successful export.
|
| The renderer is stubbed throughout. What is under test is routing, refusal,
| archive shape and the signed download, not Chromium.
*/

use App\Jobs\Form\ExportFormsPdfArchiveJob;
use App\Models\User;
use App\Service\Forms\BulkFormJobStatus;
use App\Service\Forms\FormPdfArchiveWriter;
use App\Services\Pdf\PdfDriver;
use App\Services\Pdf\SubmissionPdfRenderer;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\Storage;
use Laravel\Sanctum\Sanctum;

beforeEach(function () {
    config([
        'formy.actor_provider' => 'local',
        'formy.local_actor.email' => 'local@formy.test',
        'pdf.enabled' => true,
    ]);

    bindBulkPdfDriver();
});

function bulkPdfActor(): User
{
    $email = config('formy.local_actor.email', 'local@formy.test');
    $user = User::firstWhere('email', $email) ?? User::factory()->create(['email' => $email]);
    Sanctum::actingAs($user);

    return $user;
}

/**
 * The test environment binds `NullPdfDriver`, which reports that it cannot
 * render. Most tests here need a deployment that can.
 */
function bindBulkPdfDriver(bool $capable = true): void
{
    app()->instance(PdfDriver::class, new class ($capable) implements PdfDriver
    {
        public function __construct(private readonly bool $capable)
        {
        }

        public function producesRealPdfs(): bool
        {
            return $this->capable;
        }

        public function htmlToPdf(string $html): string
        {
            return "%PDF-1.4\nstub\n%%EOF";
        }
    });
}

/**
 * The production renderer is `final`, so a Mockery double is the only option.
 *
 * `$failFor` names titles whose render throws, which is how the "one bad form
 * must not cost the user the other 599" promise is exercised.
 *
 * @param  array<int, string>  $failFor
 */
function bindBulkFormRenderer(array $failFor = []): void
{
    $mock = Mockery::mock(SubmissionPdfRenderer::class);
    $mock->shouldReceive('renderForm')->andReturnUsing(function ($form) use ($failFor) {
        if (in_array($form->title, $failFor, true)) {
            throw new RuntimeException('render failed');
        }

        return "%PDF-1.4\n" . $form->id . "\n%%EOF";
    });

    app()->instance(SubmissionPdfRenderer::class, $mock);
}

// --- Refusal -------------------------------------------------------------

it('refuses to queue an export when no real renderer is available', function () {
    bindBulkPdfDriver(false);

    $user = bulkPdfActor();
    $workspace = $this->createUserWorkspace($user);
    $this->createForm($user, $workspace, ['title' => 'טופס']);

    Queue::fake();

    $this->postJson(route('open.forms.bulk-pdf', $workspace->id), ['scope' => 'workspace'])
        ->assertStatus(503);

    Queue::assertNotPushed(ExportFormsPdfArchiveJob::class);
});

it('refuses to queue an export when the pdf feature is globally disabled', function () {
    config(['pdf.enabled' => false]);

    $user = bulkPdfActor();
    $workspace = $this->createUserWorkspace($user);
    $this->createForm($user, $workspace, ['title' => 'טופס']);

    Queue::fake();

    $this->postJson(route('open.forms.bulk-pdf', $workspace->id), ['scope' => 'workspace'])
        ->assertStatus(503);

    Queue::assertNotPushed(ExportFormsPdfArchiveJob::class);
});

it('refuses an export with nothing in it', function () {
    $user = bulkPdfActor();
    $workspace = $this->createUserWorkspace($user);

    Queue::fake();

    $this->postJson(route('open.forms.bulk-pdf', $workspace->id), ['scope' => 'workspace'])
        ->assertStatus(422);

    Queue::assertNotPushed(ExportFormsPdfArchiveJob::class);
});

it('refuses an export of a workspace the caller does not own', function () {
    $user = bulkPdfActor();
    $this->createUserWorkspace($user);
    $otherWorkspace = $this->createUserWorkspace($this->createUser());

    Queue::fake();

    $this->postJson(route('open.forms.bulk-pdf', $otherWorkspace->id), ['scope' => 'workspace'])
        ->assertForbidden();

    Queue::assertNotPushed(ExportFormsPdfArchiveJob::class);
});

// --- Dispatch ------------------------------------------------------------

it('queues the export and records it as pending', function () {
    Queue::fake();

    $user = bulkPdfActor();
    $workspace = $this->createUserWorkspace($user);
    $a = $this->createForm($user, $workspace, ['title' => 'א']);
    $this->createForm($user, $workspace, ['title' => 'ב']);

    $response = $this->postJson(route('open.forms.bulk-pdf', $workspace->id), [
        'scope' => 'selected',
        'ids' => [$a->id],
    ])->assertSuccessful();

    $jobId = $response->json('job_id');

    expect($response->json('total'))->toBe(1)
        ->and(BulkFormJobStatus::get($jobId)['type'])->toBe(BulkFormJobStatus::TYPE_PDF_ARCHIVE)
        ->and(BulkFormJobStatus::get($jobId)['status'])->toBe(BulkFormJobStatus::STATUS_PENDING);

    Queue::assertPushed(ExportFormsPdfArchiveJob::class, function ($job) use ($workspace, $a) {
        return $job->workspace->id === $workspace->id && $job->formIds === [$a->id];
    });
});

// --- The archive ---------------------------------------------------------

it('writes one pdf per form plus a manifest that maps them back', function () {
    Storage::fake('local');
    config(['filesystems.default' => 'local']);
    bindBulkFormRenderer();

    $user = bulkPdfActor();
    $workspace = $this->createUserWorkspace($user);
    $a = $this->createForm($user, $workspace, ['title' => 'בקשה לקצבה']);
    $b = $this->createForm($user, $workspace, ['title' => 'טופס תביעה']);

    $jobId = BulkFormJobStatus::newJobId();
    BulkFormJobStatus::queue($jobId, $workspace->id, $user->id, BulkFormJobStatus::TYPE_PDF_ARCHIVE, 2);

    (new ExportFormsPdfArchiveJob($workspace, $jobId, $user->id))->handle(app(FormPdfArchiveWriter::class));

    $record = BulkFormJobStatus::get($jobId);

    expect($record['status'])->toBe(BulkFormJobStatus::STATUS_COMPLETED)
        ->and($record['progress'])->toBe(100)
        ->and($record['written'])->toBe(2)
        ->and($record['failed'])->toBe([])
        ->and($record['file_url'])->toContain('signature=');

    $entries = zipEntries(Storage::disk('local')->path($record['file_path']));

    expect($entries)->toHaveKey('בקשה לקצבה.pdf')
        ->and($entries)->toHaveKey('טופס תביעה.pdf')
        ->and($entries['בקשה לקצבה.pdf'])->toContain((string) $a->id)
        ->and($entries['טופס תביעה.pdf'])->toContain((string) $b->id);

    $manifest = collect(explode("\n", $entries['manifest.jsonl']))
        ->map(fn ($line) => json_decode($line, true));

    expect($manifest->pluck('form_id')->all())->toEqualCanonicalizing([$a->id, $b->id])
        ->and($manifest->firstWhere('form_id', $a->id)['file'])->toBe('בקשה לקצבה.pdf');
});

/**
 * @return array<string, string>
 */
function zipEntries(string $path): array
{
    $zip = new ZipArchive();
    $zip->open($path);

    $entries = [];

    for ($index = 0; $index < $zip->numFiles; $index++) {
        $name = $zip->getNameIndex($index);
        $entries[$name] = $zip->getFromIndex($index);
    }

    $zip->close();

    return $entries;
}

it('keeps two identically named forms as two separate entries', function () {
    Storage::fake('local');
    config(['filesystems.default' => 'local']);
    bindBulkFormRenderer();

    $user = bulkPdfActor();
    $workspace = $this->createUserWorkspace($user);
    $this->createForm($user, $workspace, ['title' => 'בקשה לקצבה']);
    $this->createForm($user, $workspace, ['title' => 'בקשה לקצבה']);

    $jobId = BulkFormJobStatus::newJobId();
    BulkFormJobStatus::queue($jobId, $workspace->id, $user->id, BulkFormJobStatus::TYPE_PDF_ARCHIVE, 2);

    (new ExportFormsPdfArchiveJob($workspace, $jobId, $user->id))->handle(app(FormPdfArchiveWriter::class));

    $entries = zipEntries(Storage::disk('local')->path(BulkFormJobStatus::get($jobId)['file_path']));

    expect($entries)->toHaveKey('בקשה לקצבה.pdf')
        ->and($entries)->toHaveKey('בקשה לקצבה (2).pdf');
});

it('reports the forms it could not render instead of losing the rest', function () {
    Storage::fake('local');
    config(['filesystems.default' => 'local']);
    bindBulkFormRenderer(failFor: ['שבור']);

    $user = bulkPdfActor();
    $workspace = $this->createUserWorkspace($user);
    $this->createForm($user, $workspace, ['title' => 'תקין']);
    $broken = $this->createForm($user, $workspace, ['title' => 'שבור']);

    $jobId = BulkFormJobStatus::newJobId();
    BulkFormJobStatus::queue($jobId, $workspace->id, $user->id, BulkFormJobStatus::TYPE_PDF_ARCHIVE, 2);

    (new ExportFormsPdfArchiveJob($workspace, $jobId, $user->id))->handle(app(FormPdfArchiveWriter::class));

    $record = BulkFormJobStatus::get($jobId);

    expect($record['status'])->toBe(BulkFormJobStatus::STATUS_COMPLETED)
        ->and($record['written'])->toBe(1)
        ->and($record['failed'])->toHaveCount(1)
        ->and($record['failed'][0]['id'])->toBe($broken->id);
});

it('marks the record failed when the run cannot start', function () {
    Storage::fake('local');
    config(['filesystems.default' => 'local']);

    $user = bulkPdfActor();
    $workspace = $this->createUserWorkspace($user);

    $jobId = BulkFormJobStatus::newJobId();
    BulkFormJobStatus::queue($jobId, $workspace->id, $user->id, BulkFormJobStatus::TYPE_PDF_ARCHIVE, 0);

    $job = new ExportFormsPdfArchiveJob($workspace, $jobId, 99_999_999);

    expect(fn () => $job->handle(app(FormPdfArchiveWriter::class)))
        ->toThrow(Illuminate\Database\Eloquent\ModelNotFoundException::class);

    expect(BulkFormJobStatus::get($jobId)['status'])->toBe(BulkFormJobStatus::STATUS_FAILED);
});

// --- Download ------------------------------------------------------------

it('streams the finished archive from its signed url', function () {
    Storage::fake('local');
    config(['filesystems.default' => 'local']);
    bindBulkFormRenderer();

    $user = bulkPdfActor();
    $workspace = $this->createUserWorkspace($user);
    $this->createForm($user, $workspace, ['title' => 'בקשה לקצבה']);

    $jobId = BulkFormJobStatus::newJobId();
    BulkFormJobStatus::queue($jobId, $workspace->id, $user->id, BulkFormJobStatus::TYPE_PDF_ARCHIVE, 1);

    (new ExportFormsPdfArchiveJob($workspace, $jobId, $user->id))->handle(app(FormPdfArchiveWriter::class));

    $response = $this->get(BulkFormJobStatus::get($jobId)['file_url']);

    $response->assertOk();
    expect($response->headers->get('content-type'))->toBe('application/zip');
    expect($response->headers->get('content-disposition'))->toContain('attachment');
    expect($response->headers->get('x-content-type-options'))->toBe('nosniff');
});

it('rejects an unsigned download url', function () {
    $user = bulkPdfActor();
    $workspace = $this->createUserWorkspace($user);

    $jobId = BulkFormJobStatus::newJobId();
    BulkFormJobStatus::queue($jobId, $workspace->id, $user->id, BulkFormJobStatus::TYPE_PDF_ARCHIVE, 1);

    $this->get(route('open.forms.bulk-pdf.download', [$workspace->id, $jobId]))
        ->assertForbidden();
});

it('refuses to serve an archive for a job that never completed', function () {
    $user = bulkPdfActor();
    $workspace = $this->createUserWorkspace($user);

    $jobId = BulkFormJobStatus::newJobId();
    BulkFormJobStatus::queue($jobId, $workspace->id, $user->id, BulkFormJobStatus::TYPE_PDF_ARCHIVE, 1);

    $url = Illuminate\Support\Facades\URL::temporaryPublicSignedRoute(
        'open.forms.bulk-pdf.download',
        now()->addHour(),
        ['workspace' => $workspace->id, 'jobId' => $jobId]
    );

    $this->get($url)->assertNotFound();
});

it('refuses a download once the user has left the workspace', function () {
    Storage::fake('local');
    config(['filesystems.default' => 'local']);
    bindBulkFormRenderer();

    $user = bulkPdfActor();
    $workspace = $this->createUserWorkspace($user);
    $this->createForm($user, $workspace, ['title' => 'בקשה לקצבה']);

    $jobId = BulkFormJobStatus::newJobId();
    BulkFormJobStatus::queue($jobId, $workspace->id, $user->id, BulkFormJobStatus::TYPE_PDF_ARCHIVE, 1);

    (new ExportFormsPdfArchiveJob($workspace, $jobId, $user->id))->handle(app(FormPdfArchiveWriter::class));

    $url = BulkFormJobStatus::get($jobId)['file_url'];

    $workspace->users()->detach($user->id);

    $this->get($url)->assertForbidden();
});
