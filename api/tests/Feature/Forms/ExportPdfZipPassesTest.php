<?php

use App\Jobs\Form\ExportFormSubmissionsJob;
use App\Service\Forms\FormExportService;
use App\Service\Forms\SubmissionExportWorkDirectory;
use App\Services\Pdf\SubmissionPdfRenderer;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\Storage;

/**
 * FORMY-PHP-5M: a ZIP of PDFs for a large form outlived the worker timeout and
 * the owner got a failed export. A pass now stops before the timeout and the
 * next pass carries on from the PDFs already stored.
 */
beforeEach(function () {
    $root = Storage::fake('export-work-tests')->path('passes');
    File::ensureDirectoryExists($root);
    app()->instance(SubmissionExportWorkDirectory::class, new SubmissionExportWorkDirectory($root));
    Storage::fake(config('filesystems.default'));
    config(['pdf.enabled' => true, 'pdf.driver' => 'browsershot', 'pdf.disk' => config('filesystems.default')]);

    $this->owner = $this->actingAsProUser();
    $this->workspace = $this->createUserWorkspace($this->owner);
    $this->form = $this->createForm($this->owner, $this->workspace, [
        'properties' => [['id' => 'name', 'name' => 'Name', 'type' => 'text']],
    ]);
    $this->ids = collect(range(1, 3))
        ->map(fn ($i) => $this->form->submissions()->create(['data' => ['name' => "Answer {$i}"], 'status' => 'completed'])->id)
        ->all();
    $this->service = app(FormExportService::class);
    $this->jobId = $this->service->initializeAsyncExport($this->form, $this->owner->id);
});

function slowRenderer($test, int $secondsPerPdf): object
{
    $calls = new ArrayObject();
    $renderer = Mockery::mock(SubmissionPdfRenderer::class);
    $renderer->shouldReceive('withSharedBrowser')->andReturnUsing(fn (callable $work) => $work());
    $renderer->shouldReceive('renderSubmission')->andReturnUsing(function () use ($test, $secondsPerPdf, $calls) {
        $calls->append(true);
        $test->travel($secondsPerPdf)->seconds();

        return '%PDF-answer';
    });
    app()->instance(SubmissionPdfRenderer::class, $renderer);

    return $calls;
}

it('hands the rest of a slow ZIP of PDFs to a next pass instead of failing', function () {
    Queue::fake();
    $renders = slowRenderer($this, ExportFormSubmissionsJob::PASS_BUDGET_SECONDS);

    (new ExportFormSubmissionsJob($this->form, [], $this->ids, $this->jobId, $this->owner->id, 'pdf_zip', null, 'all', app()->getLocale()))
        ->handle($this->service);

    expect(count($renders))->toBe(1);
    $status = Cache::get($this->service->getCacheKey($this->jobId));
    expect($status['status'])->toBe('processing');
    Queue::assertPushed(ExportFormSubmissionsJob::class, fn ($job) => $job->pass === 2
        && $job->jobId === $this->jobId
        && $job->format === 'pdf_zip'
        && $job->submissionIds === $this->ids);
});

it('reuses the PDFs a previous pass stored and finishes the archive', function () {
    Queue::fake();
    $renders = new ArrayObject();
    $renderer = $this->mock(SubmissionPdfRenderer::class);
    $renderer->shouldReceive('withSharedBrowser')->andReturnUsing(fn (callable $work) => $work());
    $renderer->shouldReceive('renderSubmission')->andReturnUsing(function () use ($renders) {
        // Only the first PDF is slow enough to use up a pass.
        if (count($renders) === 0) {
            $this->travel(ExportFormSubmissionsJob::PASS_BUDGET_SECONDS)->seconds();
        }
        $renders->append(true);

        return '%PDF-answer';
    });

    (new ExportFormSubmissionsJob($this->form, [], $this->ids, $this->jobId, $this->owner->id, 'pdf_zip', null, 'all', app()->getLocale()))
        ->handle($this->service);
    // The fake clock moved the row's updated_at forward but not the stored
    // file's mtime; line them up as they are when time passes for real.
    foreach ($this->form->submissions()->whereNotNull('pdf_path')->get() as $submission) {
        touch(Storage::path($submission->pdf_path), now()->getTimestamp());
    }
    $next = Queue::pushed(ExportFormSubmissionsJob::class)->first();
    $next->handle($this->service);

    // Three answers, three renders: the second pass took the first PDF from
    // storage rather than rendering it again.
    expect(count($renders))->toBe(3);
    $status = Cache::get($this->service->getCacheKey($this->jobId));
    expect($status['status'])->toBe('completed');
    $zip = new ZipArchive();
    expect($zip->open(Storage::path($status['file_path'])))->toBeTrue();
    $pdfs = collect(range(0, $zip->numFiles - 1))->map(fn ($i) => $zip->getNameIndex($i))->filter(fn ($name) => str_ends_with($name, '.pdf'));
    $zip->close();
    expect($pdfs)->toHaveCount(3);
});

it('lets the last pass run to the end rather than continuing forever', function () {
    Queue::fake();
    $renders = slowRenderer($this, ExportFormSubmissionsJob::PASS_BUDGET_SECONDS);

    (new ExportFormSubmissionsJob($this->form, [], $this->ids, $this->jobId, $this->owner->id, 'pdf_zip', null, 'all', app()->getLocale(), null, null, null, ExportFormSubmissionsJob::MAX_PASSES))
        ->handle($this->service);

    expect(count($renders))->toBe(3);
    Queue::assertNothingPushed();
    expect(Cache::get($this->service->getCacheKey($this->jobId))['status'])->toBe('completed');
});

it('runs a job queued before passes existed as its first pass', function () {
    Queue::fake();
    slowRenderer($this, ExportFormSubmissionsJob::PASS_BUDGET_SECONDS);

    // A payload serialized by the previous release has no `pass` key, so
    // unserializing it leaves the typed property uninitialized.
    $payload = (new ExportFormSubmissionsJob($this->form, [], $this->ids, $this->jobId, $this->owner->id, 'pdf_zip', null, 'all', app()->getLocale()))
        ->__serialize();
    unset($payload['pass']);
    $job = (new ReflectionClass(ExportFormSubmissionsJob::class))->newInstanceWithoutConstructor();
    $job->__unserialize($payload);
    expect((new ReflectionProperty($job, 'pass'))->isInitialized($job))->toBeFalse();

    $job->handle($this->service);

    expect(Cache::get($this->service->getCacheKey($this->jobId))['status'])->toBe('processing');
    Queue::assertPushed(ExportFormSubmissionsJob::class, fn ($next) => $next->pass === 2 && $next->jobId === $this->jobId);
});
