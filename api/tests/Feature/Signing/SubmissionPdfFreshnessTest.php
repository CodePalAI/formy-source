<?php

use App\Models\Forms\FormSubmission;
use App\Services\Pdf\SubmissionPdfFreshness;
use Illuminate\Support\Facades\Storage;

/*
|--------------------------------------------------------------------------
| Is the stored PDF still current?
|--------------------------------------------------------------------------
|
| The judgement is made by comparing a file's modification time against the
| submission row's. Both are whole seconds, and neither is sampled at the same
| instant as the other: the writer saves the row and then writes the object, so
| the two readings straddle a second boundary whenever the write happens to
| cross one.
|
| Compared strictly, an artifact written in the second after its row reads as
| stale immediately, and every subsequent download re-renders a file that is
| already correct — a headless browser run per download, and a signing suite
| that fails perhaps two runs in three depending on nothing but how busy the
| machine was.
|
*/

beforeEach(function () {
    config(['pdf.enabled' => true]);

    $this->disk = config('pdf.disk', config('filesystems.default'));
    Storage::fake($this->disk);

    $owner = $this->actingAsUser($this->createProUser());
    $workspace = $this->createUserWorkspace($owner);
    $this->form = $this->createForm($owner, $workspace);

    $this->submission = $this->form->submissions()->create([
        'data' => ['q' => 'the answer'],
        'status' => FormSubmission::STATUS_COMPLETED,
    ]);
});

/** Put a file on the fake disk with an exact modification time. */
function storeArtifactAged(string $disk, string $path, int $modifiedAt): void
{
    Storage::disk($disk)->put($path, '%PDF-1.4');
    touch(Storage::disk($disk)->path($path), $modifiedAt);
    clearstatcache();
}

it('treats an artifact written a second behind its row as current', function () {
    // The race, exactly: the row was saved at the end of one second and the
    // object landed at the start of the next. Nothing changed in between —
    // the writer does these two things back to back — so re-rendering here
    // buys nothing and costs a browser.
    $rowSavedAt = now()->startOfSecond();
    $this->submission->forceFill(['updated_at' => $rowSavedAt])->save();

    storeArtifactAged($this->disk, 'stored.pdf', $rowSavedAt->getTimestamp() - 1);

    expect(SubmissionPdfFreshness::isStale($this->submission->fresh(), $this->disk, 'stored.pdf'))
        ->toBeFalse();
});

it('still notices a document the chain has genuinely moved past', function () {
    // The tolerance is a second, not an amnesty. An approval that lands well
    // after the render has to force a fresh copy, because the stored one shows
    // none of the signatures that are the point of the round trip.
    $this->submission->forceFill(['updated_at' => now()])->save();

    storeArtifactAged($this->disk, 'stored.pdf', now()->getTimestamp() - 60);

    expect(SubmissionPdfFreshness::isStale($this->submission->fresh(), $this->disk, 'stored.pdf'))
        ->toBeTrue();
});

it('counts a participant signing as a change even when the row is untouched', function () {
    // One approver in a parallel group leaves `current_routing_order` where it
    // was, so the submission row never moves. Judging freshness on that row
    // alone serves a PDF missing a signature.
    $this->submission->forceFill(['updated_at' => now()->subMinutes(5)])->save();

    storeArtifactAged($this->disk, 'stored.pdf', now()->getTimestamp() - 120);

    $participant = $this->submission->participants()->create([
        'form_signing_step_id' => null,
        'email' => 'manager@example.com',
        'action' => \App\Models\Forms\FormSigningStep::ACTION_SIGN,
        'routing_order' => 1,
        'revision' => $this->submission->revision,
    ]);
    $participant->forceFill(['updated_at' => now()])->save();

    expect(SubmissionPdfFreshness::isStale($this->submission->fresh(), $this->disk, 'stored.pdf'))
        ->toBeTrue();
});

it('has nothing to serve when the file is gone', function () {
    expect(SubmissionPdfFreshness::isStale($this->submission, $this->disk, 'missing.pdf'))->toBeTrue()
        ->and(SubmissionPdfFreshness::isStale($this->submission, $this->disk, ''))->toBeTrue();
});
