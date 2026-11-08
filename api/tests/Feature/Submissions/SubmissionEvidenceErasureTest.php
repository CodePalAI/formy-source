<?php

use App\Jobs\Form\DeletePendingSubmissionFile;
use App\Models\Forms\FormSubmission;
use App\Models\Forms\FormSubmissionFileDeletion;
use App\Service\Forms\DeleteFormSubmission;
use App\Service\Forms\SubmissionFileDeletionKind;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\Storage;

beforeEach(function () {
    Queue::fake();
    config(['pdf.disk' => 'local']);
    $this->disk = Storage::fake('local');
    $this->owner = $this->actingAsUser();
    $this->form = $this->createForm($this->owner, $this->createUserWorkspace($this->owner));
    $this->submission = $this->form->submissions()->create([
        'status' => FormSubmission::STATUS_COMPLETED,
        'data' => ['answer' => 'Original'],
        'is_signed' => true,
    ]);
    $this->prefix = sprintf('forms/%d/submissions/%d/evidence', $this->form->id, $this->submission->id);
});

function eraseReviewedEvidenceResponse(): void
{
    $test = test();
    app(DeleteFormSubmission::class)->deleteReviewed(
        $test->owner,
        $test->form,
        $test->form->definition_revision,
        [$test->submission->id => $test->submission->submission_revision],
    );
}

it('never lists or accesses storage during an ordinary signed response save or deletion transaction', function () {
    Storage::shouldReceive('disk')->never();
    $this->submission->update(['data' => ['answer' => 'Amended']]);
    eraseReviewedEvidenceResponse();

    expect(FormSubmissionFileDeletion::where('kind', SubmissionFileDeletionKind::EvidencePrefix)->count())->toBe(1);
});

it('rolls back the erasure intent together with the response delete', function () {
    $this->disk->put($this->prefix . '/unrecorded.pdf', '%PDF-1.4 original');
    expect(fn () => DB::transaction(function (): void {
        eraseReviewedEvidenceResponse();
        throw new RuntimeException('Rollback deletion');
    }))->toThrow(RuntimeException::class, 'Rollback deletion');

    expect(FormSubmission::whereKey($this->submission->id)->exists())->toBeTrue()
        ->and(FormSubmissionFileDeletion::count())->toBe(0)
        ->and($this->disk->exists($this->prefix . '/unrecorded.pdf'))->toBeTrue();
    Queue::assertNotPushed(DeletePendingSubmissionFile::class);
});

it('erases rolled-back unrecorded artifacts without touching another response directory', function () {
    $this->disk->put($this->prefix . '/unrecorded.pdf', '%PDF-1.4 orphan');
    $other = sprintf('forms/%d/submissions/%d/evidence/other.pdf', $this->form->id, $this->submission->id + 1);
    $this->disk->put($other, '%PDF-1.4 other');
    eraseReviewedEvidenceResponse();
    $intent = FormSubmissionFileDeletion::where('kind', SubmissionFileDeletionKind::EvidencePrefix)->sole();
    (new DeletePendingSubmissionFile($intent->id))->handle();

    expect($this->disk->files($this->prefix))->toBe([])
        ->and($this->disk->exists($other))->toBeTrue()
        ->and($intent->fresh())->toBeNull();
});

it('bounds each evidence erasure attempt and leaves durable work for the existing sweep', function () {
    for ($i = 0; $i <= DeletePendingSubmissionFile::EVIDENCE_BATCH_SIZE; $i++) {
        $this->disk->put($this->prefix . '/' . $i . '.pdf', '%PDF-1.4 orphan');
    }
    eraseReviewedEvidenceResponse();
    $intent = FormSubmissionFileDeletion::where('kind', SubmissionFileDeletionKind::EvidencePrefix)->sole();
    $job = new DeletePendingSubmissionFile($intent->id);
    $job->handle();
    expect($this->disk->files($this->prefix))->toHaveCount(1)
        ->and($intent->fresh()->next_attempt_at->isFuture())->toBeTrue();
    $job->handle();
    expect($this->disk->files($this->prefix))->toBe([])
        ->and($intent->fresh())->toBeNull();
});

it('records storage failure and retains the same retryable erasure intent', function () {
    $path = $this->prefix . '/unrecorded.pdf';
    $this->disk->put($path, '%PDF-1.4 orphan');
    eraseReviewedEvidenceResponse();
    $intent = FormSubmissionFileDeletion::where('kind', SubmissionFileDeletionKind::EvidencePrefix)->sole();
    $disk = Mockery::mock($this->disk)->makePartial();
    $disk->shouldReceive('delete')->once()->with($path)->andReturn(false);
    Storage::set('local', $disk);

    expect(fn () => (new DeletePendingSubmissionFile($intent->id))->handle())
        ->toThrow(RuntimeException::class, 'Cannot erase a submission evidence object');
    expect($intent->fresh()->attempts)->toBe(1)
        ->and($intent->fresh()->last_error)->toContain('Cannot erase')
        ->and($this->disk->exists($path))->toBeTrue();

    Storage::set('local', $this->disk);
    (new DeletePendingSubmissionFile($intent->id))->handle();
    expect($this->disk->exists($path))->toBeFalse()->and($intent->fresh())->toBeNull();
});

it('refuses evidence deletion while the response still exists', function () {
    $intent = FormSubmissionFileDeletion::create([
        'kind' => SubmissionFileDeletionKind::EvidencePrefix,
        'path' => $this->prefix, 'disk' => 'local',
    ]);
    expect(fn () => (new DeletePendingSubmissionFile($intent->id))->handle())
        ->toThrow(RuntimeException::class, 'while its response exists')
        ->and($intent->fresh()->attempts)->toBe(1);
});

it('rejects any broader or caller-shaped directory', function (string $path) {
    $intent = FormSubmissionFileDeletion::create([
        'kind' => SubmissionFileDeletionKind::EvidencePrefix, 'path' => $path, 'disk' => 'local',
    ]);
    expect(fn () => (new DeletePendingSubmissionFile($intent->id))->handle())
        ->toThrow(RuntimeException::class, 'Invalid server-owned')
        ->and($intent->fresh()->attempts)->toBe(1);
})->with([
    'forms', 'forms/1/submissions', 'forms/1/submissions/2', 'forms/1/submissions/2/evidence/',
    'forms/1/submissions/2/evidence/../..', 'forms/01/submissions/2/evidence', 'forms/1/submissions/0/evidence',
]);
