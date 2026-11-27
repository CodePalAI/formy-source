<?php

use App\Jobs\Form\DeletePendingSubmissionFile;
use App\Jobs\Form\PurgeExpiredFormSubmissions;
use App\Models\Forms\FormSubmission;
use App\Models\Forms\FormSubmissionFile;
use App\Models\Forms\FormSubmissionFileDeletion;
use App\Models\Integration\FormIntegration;
use App\Models\Morning\MorningDocumentIssuance;
use App\Service\Forms\SubmissionRetentionService;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\Storage;

/**
 * Automatic submission retention.
 *
 * The behaviour that actually matters here is the *exemption*: Formy stores
 * signature evidence inside the submission row and links Morning tax documents
 * to it, so a retention timer that deleted those would destroy records the
 * customer is separately obliged to keep. Retention is a data-minimisation
 * tool, not a licence to shred evidence.
 */

function makeRetentionForm($test, array $formData = [])
{
    $user = $test->actingAsProUser();
    $workspace = $test->createUserWorkspace($user);

    return $test->createForm($user, $workspace, $formData);
}

function makeRetentionSubmission($form, array $attributes = [])
{
    return $form->submissions()->create(array_merge([
        'data' => ['x' => 'y'],
        'status' => FormSubmission::STATUS_COMPLETED,
    ], $attributes));
}

it('keeps submissions forever when no retention window is configured', function () {
    $form = makeRetentionForm($this);
    $submission = makeRetentionSubmission($form);
    $submission->forceFill(['updated_at' => now()->subYears(5)])->saveQuietly();

    $service = app(SubmissionRetentionService::class);

    expect($service->cutoff($form))->toBeNull();
    expect($service->countExpired($form))->toBe(0);
    expect($service->purge($form))->toBe(0);
    expect($form->submissions()->count())->toBe(1);
});

it('ignores a half-configured window rather than guessing a unit', function () {
    $form = makeRetentionForm($this, ['submission_retention_value' => 30]);

    expect(app(SubmissionRetentionService::class)->cutoff($form))->toBeNull();
});

it('computes the cutoff for each supported unit', function (string $unit, int $value, string $expected) {
    $form = makeRetentionForm($this, [
        'submission_retention_value' => $value,
        'submission_retention_unit' => $unit,
    ]);

    $cutoff = app(SubmissionRetentionService::class)
        ->cutoff($form, Carbon\CarbonImmutable::parse('2026-03-31 12:00:00'));

    expect($cutoff->toDateString())->toBe($expected);
})->with([
    ['day', 10, '2026-03-21'],
    ['week', 2, '2026-03-17'],
    // No overflow: one month before 31 March is 28 February, not 3 March.
    ['month', 1, '2026-02-28'],
    ['year', 1, '2025-03-31'],
]);

it('purges only submissions older than the window', function () {
    $form = makeRetentionForm($this, [
        'submission_retention_value' => 30,
        'submission_retention_unit' => 'day',
    ]);

    $old = makeRetentionSubmission($form);
    $old->forceFill(['updated_at' => now()->subDays(45)])->saveQuietly();

    $recent = makeRetentionSubmission($form);
    $recent->forceFill(['updated_at' => now()->subDays(5)])->saveQuietly();

    $service = app(SubmissionRetentionService::class);

    expect($service->countExpired($form))->toBe(1);
    expect($service->purge($form))->toBe(1);
    expect($form->submissions()->pluck('id')->all())->toBe([$recent->id]);
});

it('never purges a signed submission', function () {
    $form = makeRetentionForm($this, [
        'submission_retention_value' => 1,
        'submission_retention_unit' => 'day',
    ]);

    $signed = makeRetentionSubmission($form, ['is_signed' => true]);
    $signed->forceFill(['updated_at' => now()->subYears(3)])->saveQuietly();

    $service = app(SubmissionRetentionService::class);

    expect($service->countExpired($form))->toBe(0);
    expect($service->countExempt($form))->toBe(1);
    expect($service->purge($form))->toBe(0);
    expect($form->submissions()->count())->toBe(1);
});

it('never purges a submission carrying signature evidence', function () {
    $form = makeRetentionForm($this, [
        'submission_retention_value' => 1,
        'submission_retention_unit' => 'day',
    ]);

    // `is_signed` false but evidence present — the evidence is what carries the
    // tamper-detection hash, so it governs regardless of the flag.
    $submission = makeRetentionSubmission($form, [
        'is_signed' => false,
        'meta' => ['signature_evidence' => ['document_hash' => str_repeat('a', 64)]],
    ]);
    $submission->forceFill(['updated_at' => now()->subYears(3)])->saveQuietly();

    $service = app(SubmissionRetentionService::class);

    expect($service->countExpired($form))->toBe(0);
    expect($service->purge($form))->toBe(0);
    expect($form->submissions()->count())->toBe(1);
});

it('never purges a submission backing a Morning document issuance', function () {
    $form = makeRetentionForm($this, [
        'submission_retention_value' => 1,
        'submission_retention_unit' => 'day',
    ]);

    $submission = makeRetentionSubmission($form);
    $submission->forceFill(['updated_at' => now()->subYears(3)])->saveQuietly();

    $integration = FormIntegration::create([
        'form_id' => $form->id,
        'integration_id' => 'morning',
        'status' => FormIntegration::STATUS_ACTIVE,
        'logic' => [],
        'data' => [],
    ]);

    MorningDocumentIssuance::create([
        'form_integration_id' => $integration->id,
        'form_submission_id' => $submission->id,
        'workspace_id' => $form->workspace_id,
        'state' => MorningDocumentIssuance::STATE_SUCCEEDED,
        'reference' => 'FORMY-' . $integration->id . '-' . $submission->id,
    ]);

    $service = app(SubmissionRetentionService::class);

    expect($service->countExpired($form))->toBe(0);
    expect($service->countExempt($form))->toBe(1);
    expect($service->purge($form))->toBe(0);
    expect($form->submissions()->count())->toBe(1);
});

it('purges unprotected submissions while sparing protected ones in the same sweep', function () {
    $form = makeRetentionForm($this, [
        'submission_retention_value' => 1,
        'submission_retention_unit' => 'day',
    ]);

    $plain = makeRetentionSubmission($form);
    $plain->forceFill(['updated_at' => now()->subYears(2)])->saveQuietly();

    $signed = makeRetentionSubmission($form, ['is_signed' => true]);
    $signed->forceFill(['updated_at' => now()->subYears(2)])->saveQuietly();

    expect(app(SubmissionRetentionService::class)->purge($form))->toBe(1);
    expect($form->submissions()->pluck('id')->all())->toBe([$signed->id]);
});

it('still lets an owner delete a protected submission by hand', function () {
    // The exemption constrains the automatic timer, not the person who owns
    // the data and explicitly asked for it to go.
    $user = $this->actingAsProUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    $signed = makeRetentionSubmission($form, ['is_signed' => true]);

    $this->deleteJson(route('open.forms.submissions.destroy', [
        'form' => $form,
        'submission_id' => $signed->id,
    ]), [
        'expected_form_revision' => $form->definition_revision,
        'expected_submission_revision' => $signed->submission_revision,
    ])->assertSuccessful();

    expect($form->submissions()->count())->toBe(0);
});

it('dispatches one purge job per form with retention configured', function () {
    Queue::fake();

    $user = $this->actingAsProUser();
    $workspace = $this->createUserWorkspace($user);

    $withRetention = $this->createForm($user, $workspace, [
        'submission_retention_value' => 7,
        'submission_retention_unit' => 'day',
    ]);
    $this->createForm($user, $workspace);

    $this->artisan('forms:purge-expired-submissions')->assertSuccessful();

    Queue::assertPushed(
        PurgeExpiredFormSubmissions::class,
        fn (PurgeExpiredFormSubmissions $job) => $job->formId === $withRetention->id
    );
    Queue::assertPushed(PurgeExpiredFormSubmissions::class, 1);
});

it('reports counts without deleting anything on a dry run', function () {
    $form = makeRetentionForm($this, [
        'submission_retention_value' => 1,
        'submission_retention_unit' => 'day',
    ]);

    $plain = makeRetentionSubmission($form);
    $plain->forceFill(['updated_at' => now()->subYears(2)])->saveQuietly();

    $signed = makeRetentionSubmission($form, ['is_signed' => true]);
    $signed->forceFill(['updated_at' => now()->subYears(2)])->saveQuietly();

    $this->artisan('forms:purge-expired-submissions --dry-run')
        ->expectsOutputToContain('would delete 1 expired submission(s)')
        ->expectsOutputToContain('1 expired submission(s) protected')
        ->assertSuccessful();

    expect($form->submissions()->count())->toBe(2);
});

it('stages a durable deletion instead of dropping the file inline', function () {
    Queue::fake();
    Storage::fake();

    $form = makeRetentionForm($this);
    $submission = makeRetentionSubmission($form);

    FormSubmissionFile::create([
        'form_submission_id' => $submission->id,
        'path' => 'forms/' . $form->id . '/submissions/doc.pdf',
        'path_hash' => hash('sha256', 'forms/' . $form->id . '/submissions/doc.pdf'),
        'workspace_id' => $form->workspace_id,
        'disk' => config('filesystems.default'),
    ]);

    $submission->delete();

    $deletion = FormSubmissionFileDeletion::first();

    expect($deletion)->not->toBeNull();
    expect($deletion->path)->toBe('forms/' . $form->id . '/submissions/doc.pdf');
    expect($deletion->workspace_id)->toBe($form->workspace_id);

    Queue::assertPushed(DeletePendingSubmissionFile::class);
});

it('credits storage back to the workspace only once the object is gone', function () {
    Storage::fake();

    $form = makeRetentionForm($this);
    $workspace = $form->workspace;
    $path = 'forms/' . $form->id . '/submissions/doc.pdf';

    Storage::put($path, str_repeat('x', 500));
    $workspace->forceFill(['storage_used_bytes' => 800])->save();

    $deletion = FormSubmissionFileDeletion::create([
        'path' => $path,
        'disk' => config('filesystems.default'),
        'workspace_id' => $workspace->id,
        'next_attempt_at' => now(),
    ]);

    (new DeletePendingSubmissionFile($deletion->id))->handle();

    Storage::assertMissing($path);
    expect(FormSubmissionFileDeletion::count())->toBe(0);
    expect($workspace->fresh()->storage_used_bytes)->toBe(300);
});

it('keeps the staged deletion when the object cannot be removed', function () {
    Storage::fake();

    // A path that does not exist is treated as already gone, so to exercise the
    // failure path we point at a disk that cannot be resolved.
    $deletion = FormSubmissionFileDeletion::create([
        'path' => 'forms/1/submissions/doc.pdf',
        'disk' => 'this-disk-does-not-exist',
        'next_attempt_at' => now(),
    ]);

    expect(fn () => (new DeletePendingSubmissionFile($deletion->id))->handle())
        ->toThrow(InvalidArgumentException::class);

    $deletion->refresh();

    expect($deletion->attempts)->toBe(1);
    expect($deletion->last_error)->not->toBeNull();
});

it('redispatches deletions whose lease has expired', function () {
    Queue::fake();

    $stale = FormSubmissionFileDeletion::create([
        'path' => 'forms/1/submissions/a.pdf',
        'next_attempt_at' => now()->subHour(),
    ]);

    FormSubmissionFileDeletion::create([
        'path' => 'forms/1/submissions/b.pdf',
        'next_attempt_at' => now()->addHour(),
    ]);

    $this->artisan('forms:retry-pending-submission-file-deletions')->assertSuccessful();

    Queue::assertPushed(
        DeletePendingSubmissionFile::class,
        fn (DeletePendingSubmissionFile $job) => $job->deletionId === $stale->id
    );
    Queue::assertPushed(DeletePendingSubmissionFile::class, 1);

    // The claim pushes the lease forward so a concurrent sweep cannot re-claim.
    expect($stale->fresh()->next_attempt_at->isFuture())->toBeTrue();
});

it('does not treat an inline signature or a remote url as a stored file', function () {
    // A signature field carries either an uploaded filename or an inline
    // `data:` URI, and a url field can hold a full URL. Neither is a storage
    // path, and `FileUploadPathService` throws on the separators they contain —
    // which would abort the submission itself, not merely skip a value.
    $form = makeRetentionForm($this, [
        'properties' => [
            ['id' => 'sig', 'name' => 'חתימה', 'type' => 'signature'],
            ['id' => 'doc', 'name' => 'מסמך', 'type' => 'files'],
        ],
    ]);

    $paths = app(App\Service\Forms\SubmissionFilePathService::class)->fromData($form, [
        'sig' => 'data:image/png;base64,iVBORw0KGgo=',
        'doc' => ['https://example.co.il/a/b.pdf', 'חוזה.pdf'],
    ]);

    expect($paths)->toHaveCount(1)
        ->and($paths[0])->toContain('חוזה.pdf');
});

it('stores a signed submission whose signature is an inline data uri', function () {
    $form = makeRetentionForm($this, [
        'properties' => [
            ['id' => 'sig', 'name' => 'חתימה', 'type' => 'signature'],
        ],
    ]);

    $submission = makeRetentionSubmission($form, [
        'is_signed' => true,
        'data' => ['sig' => 'data:image/png;base64,iVBORw0KGgo='],
    ]);

    expect($submission->exists)->toBeTrue()
        ->and($submission->storedFiles()->count())->toBe(0);
});

it('scopes the exempt count to the form and the window', function () {
    // Regression: the protected-rows clause chained `orWhere` straight onto the
    // caller's query, so the OR escaped the `form_id` and `updated_at`
    // constraints and counted signed submissions belonging to every other form
    // and workspace. The dry-run preview an owner uses to decide whether to
    // enable retention reported a global number.
    $form = makeRetentionForm($this, [
        'submission_retention_value' => 1,
        'submission_retention_unit' => 'day',
    ]);

    $expiredSigned = makeRetentionSubmission($form, ['is_signed' => true]);
    $expiredSigned->forceFill(['updated_at' => now()->subYears(3)])->saveQuietly();

    // Signed, but inside the window: not yet exempt-and-expired.
    makeRetentionSubmission($form, ['is_signed' => true]);

    // A different form's expired signed submission must not be counted here.
    $otherForm = $form->workspace->forms()->create($form->only([
        'title', 'properties', 'submission_retention_value', 'submission_retention_unit',
    ]) + ['creator_id' => $form->creator_id]);
    // Protected via signature evidence rather than `is_signed`: that is the
    // branch the ungrouped OR let escape the form and window constraints.
    $otherSigned = makeRetentionSubmission($otherForm, [
        'meta' => ['signature_evidence' => ['digest' => 'abc']],
    ]);
    $otherSigned->forceFill(['updated_at' => now()->subYears(3)])->saveQuietly();

    expect(app(SubmissionRetentionService::class)->countExempt($form))->toBe(1);
});
