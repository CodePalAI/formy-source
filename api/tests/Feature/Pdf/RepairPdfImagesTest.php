<?php

/*
| Repairing PDFs that printed a stored image as a broken-image icon.
|
| A stored image the optimizer left as a URL could print as Chromium's
| broken-image icon. Signed PDFs are
| sealed per state, so ensure() keeps serving the broken one; the repair
| renders the same state again and supersedes the record without losing the
| old one, which copies already delivered still verify against.
*/

use App\Events\Forms\FormSubmitted;
use App\Jobs\Form\StoreFormSubmissionJob;
use App\Service\Forms\SubmissionFilePathService;
use App\Services\Pdf\PdfImageAudit;
use App\Services\Pdf\SignedPdfArtifact;
use App\Services\Pdf\SubmissionPdfRenderer;
use App\Services\Signature\SignatureEvidenceVerifier;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Storage;

function brokenSignaturePdf(): string
{
    // What Chromium prints for an image that did not load: a 14x16 icon and its mask.
    return "%PDF-1.4\n4 0 obj\n<</Type /XObject\n/Subtype /Image\n/Width 14\n/Height 16\n/SMask 5 0 R\n>>\nendobj\n"
        . "5 0 obj\n<</Type /XObject\n/Subtype /Image\n/Width 14\n/Height 16\n>>\nendobj\n%%EOF";
}

function drawnSignaturePdf(): string
{
    return "%PDF-1.4\n4 0 obj\n<</Type /XObject\n/Subtype /Image\n/Width 286\n/Height 119\n/SMask 5 0 R\n>>\nendobj\n"
        . "5 0 obj\n<</Type /XObject\n/Subtype /Image\n/Width 286\n/Height 119\n>>\nendobj\n%%EOF";
}

function repairReport(array $options = []): array
{
    Artisan::call('formy:repair-pdf-images', $options + ['--json' => true, '--since' => now()->subHour()->toIso8601String()]);

    return json_decode(Artisan::output(), true, flags: JSON_THROW_ON_ERROR);
}

beforeEach(function () {
    config(['pdf.enabled' => true, 'pdf.disk' => 'local']);
    Storage::fake('local');
    Event::fake([FormSubmitted::class]);
    $user = $this->actingAsUser();
    $this->workspace = $this->createUserWorkspace($user);
    $this->user = $user;
    $this->form = $this->createForm($user, $this->workspace, [
        'properties' => [
            ['id' => 'name', 'type' => 'text', 'name' => 'Name'],
            ['id' => 'signature', 'type' => 'signature', 'name' => 'Signature'],
        ],
        'pdf_settings' => ['include_signature_certificate' => true],
    ]);
    $job = new StoreFormSubmissionJob($this->form, [
        'name' => 'Signer',
        'signature' => 'data:image/png;base64,' . base64_encode((string) base64_decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=')),
        'signature_consent' => ['accepted' => true, 'disclosure_version' => 'v1'],
        'signature_audit_trail' => [['type' => 'signature_drawn']],
    ]);
    $job->handle();
    $this->submission = $this->form->submissions()->findOrFail($job->getSubmissionId());
    $this->renderer = Mockery::mock(SubmissionPdfRenderer::class);
    $this->renderer->shouldReceive('withSharedBrowser')->andReturnUsing(fn (callable $work) => $work());
    $this->app->instance(SubmissionPdfRenderer::class, $this->renderer);
});

it('reads Chromium\'s broken-image icon out of a PDF', function () {
    expect(PdfImageAudit::imageSizes(brokenSignaturePdf()))->toBe(['14x16', '14x16'])
        ->and(PdfImageAudit::brokenImageIcons(brokenSignaturePdf()))->toBe(2)
        ->and(PdfImageAudit::brokenImageIcons(drawnSignaturePdf()))->toBe(0)
        ->and(PdfImageAudit::drawnImages(drawnSignaturePdf()))->toBe(2);
});

it('supersedes a broken signed PDF and still verifies the copy already delivered', function () {
    $this->renderer->shouldReceive('renderSubmission')->twice()->andReturn(brokenSignaturePdf(), drawnSignaturePdf());
    $old = app(SignedPdfArtifact::class)->ensure($this->form, $this->submission, $this->renderer);

    $record = app(SignedPdfArtifact::class)->repair(
        $this->form,
        $this->submission,
        $this->renderer,
        $old['state_hash'],
        'images_missing',
        fn (string $bytes) => PdfImageAudit::brokenImageIcons($bytes) === 0,
    );
    $submission = $this->submission->fresh();

    expect($record['pdf_sha256'])->toBe(hash('sha256', drawnSignaturePdf()))
        ->and($record['provenance'])->toBe($old['provenance'])
        ->and($record['repair']['supersedes'])->toMatchArray(['pdf_sha256' => $old['pdf_sha256'], 'path' => $old['path']])
        ->and($submission->pdf_path)->toBe($record['path'])
        ->and($submission->meta[SignedPdfArtifact::SUPERSEDED_META_KEY])->toBe([$old])
        ->and(Storage::disk('local')->get($old['path']))->toBe(brokenSignaturePdf())
        ->and(SignedPdfArtifact::readCurrentBytes($submission))->toBe(drawnSignaturePdf())
        // Served from now on, without another render.
        ->and(app(SignedPdfArtifact::class)->ensure($this->form, $submission, $this->renderer))->toEqual($record);

    $current = SignedPdfArtifact::verification($submission, $record['pdf_sha256']);
    $delivered = SignedPdfArtifact::verification($submission, $old['pdf_sha256']);
    $other = SignedPdfArtifact::verification($submission, str_repeat('ab', 32));
    expect($current)->toMatchArray(['status' => 'verified', 'matches_supplied_pdf' => true, 'supplied_pdf_superseded' => false])
        ->and($current['repaired_at'])->not->toBeNull()
        ->and($delivered)->toMatchArray(['status' => 'verified', 'matches_supplied_pdf' => true, 'supplied_pdf_superseded' => true])
        ->and($other['matches_supplied_pdf'])->toBeFalse()
        ->and(SignatureEvidenceVerifier::verify($submission, $old['pdf_sha256'])['valid'])->toBeTrue();

    $paths = collect(app(SubmissionFilePathService::class)->pdfDescriptors($submission))->pluck('path');
    expect($paths)->toContain($old['path'], $record['path']);
});

it('replaces nothing when the new rendition is refused or a superseded record is forged', function () {
    $this->renderer->shouldReceive('renderSubmission')->twice()->andReturn(brokenSignaturePdf(), brokenSignaturePdf() . ' ');
    $old = app(SignedPdfArtifact::class)->ensure($this->form, $this->submission, $this->renderer);
    $before = $this->submission->fresh()->meta;

    expect(fn () => app(SignedPdfArtifact::class)->repair(
        $this->form,
        $this->submission,
        $this->renderer,
        $old['state_hash'],
        'images_missing',
        fn (string $bytes) => PdfImageAudit::brokenImageIcons($bytes) === 0,
    ))->toThrow(RuntimeException::class, 'not accepted');
    expect($this->submission->fresh()->meta)->toBe($before);

    // A superseded entry is only believed when its own integrity holds.
    $forged = $old;
    $forged['pdf_sha256'] = str_repeat('cd', 32);
    $meta = $this->submission->fresh()->meta;
    $meta[SignedPdfArtifact::SUPERSEDED_META_KEY] = [$forged];
    $this->submission->forceFill(['meta' => $meta])->save();
    expect(SignedPdfArtifact::verification($this->submission->fresh(), $forged['pdf_sha256'])['matches_supplied_pdf'])->toBeFalse();
});

it('finds broken signed PDFs in a dry run without writing anything, and repairs them with --apply', function () {
    $this->renderer->shouldReceive('renderSubmission')->once()->andReturn(brokenSignaturePdf());
    $old = app(SignedPdfArtifact::class)->ensure($this->form, $this->submission, $this->renderer);
    $before = $this->submission->fresh()->meta;

    $dry = repairReport();
    expect($dry['mode'])->toBe('dry-run')
        ->and($dry['broken'])->toBe(['signed' => 1, 'plain' => 0])
        ->and($dry['broken_with_signature_answer'])->toBe(1)
        ->and($dry['items'][0])->toMatchArray(['submission_id' => $this->submission->id, 'scope' => 'current', 'provenance' => $old['provenance'], 'broken_icons' => 2, 'answer_signatures' => 1, 'result' => 'would_repair'])
        ->and($this->submission->fresh()->meta)->toBe($before)
        // Rendered before the window: not counted.
        ->and(repairReport(['--since' => now()->addMinute()->toIso8601String()])['broken']['signed'])->toBe(0);

    $this->renderer->shouldReceive('renderSubmission')->once()->andReturn(drawnSignaturePdf());
    $applied = repairReport(['--apply' => true]);

    expect($applied['repaired'])->toBe(['signed' => 1, 'plain' => 0])
        ->and($applied['items'][0]['result'])->toBe('repaired')
        ->and(SignedPdfArtifact::readCurrentBytes($this->submission->fresh()))->toBe(drawnSignaturePdf())
        ->and($this->submission->fresh()->meta[SignedPdfArtifact::SUPERSEDED_META_KEY][0]['path'])->toBe($old['path'])
        // Converges: nothing left to repair.
        ->and(repairReport()['broken']['signed'])->toBe(0);
});

it('counts a signature against the signing-time fields, even after its field is deleted', function () {
    $this->renderer->shouldReceive('renderSubmission')->once()->andReturn(brokenSignaturePdf());
    app(SignedPdfArtifact::class)->ensure($this->form, $this->submission, $this->renderer);
    $this->form->update(['properties' => [['id' => 'name', 'type' => 'text', 'name' => 'Name']]]);

    $dry = repairReport();
    expect($dry['broken_with_signature_answer'])->toBe(1)
        ->and($dry['items'][0]['answer_signatures'])->toBe(1);
});

it('keeps argument values out of exception traces even without the boot script', function () {
    $previous = ini_get('zend.exception_ignore_args');
    ini_set('zend.exception_ignore_args', '0');
    try {
        repairReport();

        expect(ini_get('zend.exception_ignore_args'))->toBe('1');
    } finally {
        ini_set('zend.exception_ignore_args', $previous);
    }
});

it('repairs an unsigned stored PDF by rendering it again', function () {
    $form = $this->createForm($this->user, $this->workspace, [
        'properties' => [['id' => 'photos', 'type' => 'files', 'name' => 'Photos']],
    ]);
    $job = new StoreFormSubmissionJob($form, ['photos' => []]);
    $job->handle();
    $submission = $form->submissions()->findOrFail($job->getSubmissionId());
    Storage::disk('local')->put('pdfs/broken.pdf', brokenSignaturePdf());
    $submission->forceFill(['pdf_path' => 'pdfs/broken.pdf'])->save();

    expect(repairReport(['--submission' => [$submission->id]])['broken'])->toBe(['signed' => 0, 'plain' => 1]);

    $this->renderer->shouldReceive('renderSubmission')->once()->andReturn(drawnSignaturePdf());
    $applied = repairReport(['--submission' => [$submission->id], '--apply' => true]);
    $fresh = $submission->fresh();

    expect($applied['repaired'])->toBe(['signed' => 0, 'plain' => 1])
        ->and(Storage::disk('local')->get($fresh->pdf_path))->toBe(drawnSignaturePdf());
});

it('repairs only --limit PDFs and reports the rest as over_limit', function () {
    $form = $this->createForm($this->user, $this->workspace, [
        'properties' => [['id' => 'photos', 'type' => 'files', 'name' => 'Photos']],
    ]);
    $ids = [];
    foreach (['first', 'second'] as $name) {
        $job = new StoreFormSubmissionJob($form, ['photos' => []]);
        $job->handle();
        $submission = $form->submissions()->findOrFail($job->getSubmissionId());
        Storage::disk('local')->put("pdfs/{$name}.pdf", brokenSignaturePdf());
        $submission->forceFill(['pdf_path' => "pdfs/{$name}.pdf"])->save();
        $ids[] = $submission->id;
    }

    $this->renderer->shouldReceive('renderSubmission')->once()->andReturn(drawnSignaturePdf());
    Artisan::call('formy:repair-pdf-images', ['--submission' => $ids, '--apply' => true, '--limit' => 1, '--since' => now()->subHour()->toIso8601String()]);
    $text = Artisan::output();
    $applied = repairReport(['--submission' => $ids]);

    expect($text)->toContain('=> repaired')->toContain('=> over_limit')
        ->and($applied['broken'])->toBe(['signed' => 0, 'plain' => 1]);
});

it('fails the run, and reports, when a re-render still prints a broken image', function () {
    $this->renderer->shouldReceive('renderSubmission')->twice()->andReturn(brokenSignaturePdf(), brokenSignaturePdf() . ' ');
    app(SignedPdfArtifact::class)->ensure($this->form, $this->submission, $this->renderer);
    $before = $this->submission->fresh()->meta;
    \Illuminate\Support\Facades\Exceptions::fake();
    \Illuminate\Support\Facades\Log::spy();

    $exit = Artisan::call('formy:repair-pdf-images', ['--json' => true, '--apply' => true, '--since' => now()->subHour()->toIso8601String()]);
    $report = json_decode(Artisan::output(), true);

    expect($exit)->toBe(1)
        ->and($report['failed'])->toBe(1)
        ->and($this->submission->fresh()->meta)->toBe($before);
    // Ids and the exception class only: a message can carry a file's link.
    \Illuminate\Support\Facades\Log::shouldHaveReceived('error')
        ->withArgs(fn (string $message, array $context) => $message === 'pdf.image_repair.failed'
            && $context === ['submission_id' => (int) $this->submission->id, 'form_id' => (int) $this->form->id, 'kind' => 'signed', 'exception' => RuntimeException::class]);
});
