<?php

use App\Jobs\Form\ExportFormSubmissionsJob;
use App\Service\Forms\FormExportService;
use App\Service\Forms\SubmissionArchiveWriter;
use App\Service\Forms\SubmissionExportWorkDirectory;
use App\Services\Pdf\SubmissionPdfRenderer;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\Storage;
use Vinkla\Hashids\Facades\Hashids;

/**
 * Batch fill's "download all PDFs": a ZIP a treasurer can print from, each file
 * named by the receipt's running number and the first short answer, instead of
 * one folder per response id. Every other export keeps its documented layout.
 */
beforeEach(function () {
    $root = Storage::fake('export-work-tests')->path('generation');
    File::ensureDirectoryExists($root);
    app()->instance(SubmissionExportWorkDirectory::class, new SubmissionExportWorkDirectory($root));
    Storage::fake(config('filesystems.default'));
    config(['pdf.enabled' => true, 'pdf.driver' => 'browsershot', 'pdf.disk' => config('filesystems.default')]);
    $renderer = $this->mock(SubmissionPdfRenderer::class);
    $renderer->shouldReceive('withSharedBrowser')->andReturnUsing(fn (callable $work) => $work());
    $renderer->shouldReceive('renderSubmission')->andReturn('%PDF-receipt');

    $this->owner = $this->actingAsProUser();
    $this->workspace = $this->createUserWorkspace($this->owner);
    $this->form = $this->createForm($this->owner, $this->workspace, [
        'properties' => [
            ['id' => 'note', 'name' => 'הערה', 'type' => 'text', 'multi_lines' => true],
            ['id' => 'number', 'name' => 'מספר קבלה', 'type' => 'text', 'generates_auto_increment_id' => true, 'hidden' => true],
            ['id' => 'secret', 'name' => 'פנימי', 'type' => 'text', 'hidden' => true],
            ['id' => 'amount', 'name' => 'סכום', 'type' => 'number'],
            ['id' => 'payer', 'name' => 'התקבל מאת', 'type' => 'text'],
        ],
    ]);
});

function readablePdfZip($test, array $submissions): array
{
    $service = app(FormExportService::class);
    $jobId = $service->initializeAsyncExport($test->form, $test->owner->id);
    $ids = array_map(fn ($submission) => $submission->id, $submissions);
    (new ExportFormSubmissionsJob($test->form, [], $ids, $jobId, $test->owner->id, 'pdf_zip', null, 'all', app()->getLocale(), null, SubmissionArchiveWriter::PDF_NAMES_READABLE))
        ->handle($service);
    $zip = new ZipArchive();
    expect($zip->open(Storage::path(Cache::get($service->getCacheKey($jobId))['file_path'])))->toBeTrue();
    $files = [];
    for ($i = 0; $i < $zip->numFiles; $i++) {
        $name = $zip->getNameIndex($i);
        $files[$name] = $zip->getFromIndex($i);
    }
    $zip->close();

    return $files;
}

it('names each receipt by its running number and first short answer, and keeps every id in the manifest', function () {
    $submit = fn (array $data) => $this->form->submissions()->create(['data' => $data, 'status' => 'completed']);
    $first = $submit(['note' => 'הערה ארוכה', 'number' => 'QA-001046', 'secret' => 'פנימי', 'amount' => 350, 'payer' => 'משה כהן']);
    $slashed = $submit(['number' => 'QA-001047', 'payer' => 'דנה/לוי']);
    $disguised = $submit(['number' => 'QA-001048', 'payer' => "\u{202E}fdp.exe"]);
    $unnumbered = $submit(['payer' => 'משה כהן']);
    $twin = $submit(['number' => 'QA-001046', 'payer' => 'משה כהן']);

    $files = readablePdfZip($this, [$first, $slashed, $disguised, $unnumbered, $twin]);
    $unnumberedName = 'משה כהן · ' . Hashids::encode($unnumbered->id) . '.pdf';

    expect(array_keys($files))->toEqualCanonicalizing([
        'QA-001046 · משה כהן.pdf',
        'QA-001047 · דנה-לוי.pdf',
        'QA-001048 · fdp.exe.pdf',
        $unnumberedName,
        'QA-001046 · משה כהן (2).pdf',
        'manifest.jsonl',
    ]);
    expect($files['QA-001046 · משה כהן.pdf'])->toBe('%PDF-receipt');

    // The export runs newest first, so of two responses that would share a
    // name, the older one is the one that gets "(2)".
    $manifest = array_map(fn ($line) => json_decode($line, true), array_filter(explode("\n", $files['manifest.jsonl'])));
    expect(collect($manifest)->pluck('file', 'submission_id')->all())->toEqual([
        Hashids::encode($twin->id) => 'QA-001046 · משה כהן.pdf',
        Hashids::encode($first->id) => 'QA-001046 · משה כהן (2).pdf',
        Hashids::encode($slashed->id) => 'QA-001047 · דנה-לוי.pdf',
        Hashids::encode($disguised->id) => 'QA-001048 · fdp.exe.pdf',
        Hashids::encode($unnumbered->id) => $unnumberedName,
    ]);
});

it('carries the naming from the export request to the queued job, and refuses an unknown one', function () {
    Queue::fake();
    $submission = $this->form->submissions()->create(['data' => ['payer' => 'א'], 'status' => 'completed']);
    $url = route('open.forms.submissions.export', $this->form);

    $this->postJson($url, ['format' => 'pdf_zip', 'columns' => [], 'submissionIds' => [$submission->id], 'pdf_names' => 'readable'])
        ->assertOk()->assertJsonPath('is_async', true);
    Queue::assertPushed(ExportFormSubmissionsJob::class, fn ($job) => $job->pdfNames === SubmissionArchiveWriter::PDF_NAMES_READABLE);

    $this->postJson($url, ['format' => 'pdf_zip', 'columns' => [], 'submissionIds' => [$submission->id]])->assertOk();
    Queue::assertPushed(ExportFormSubmissionsJob::class, fn ($job) => $job->pdfNames === SubmissionArchiveWriter::PDF_NAMES_REFERENCE);

    $this->postJson($url, ['format' => 'pdf_zip', 'columns' => [], 'pdf_names' => '../../etc'])
        ->assertUnprocessable()->assertJsonValidationErrors('pdf_names');
});
