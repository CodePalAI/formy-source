<?php

use App\Exceptions\PlanLimitException;
use App\Models\Forms\Form;
use App\Models\Workspace;
use App\Service\Plans\RespondentPlanRefusal;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Storage;

/*
 * A respondent refused by the owner's plan learns that the form cannot take
 * what they sent right now. The owner's allowance, usage and the plan that
 * would lift it are not theirs to see, and the words never mention a plan.
 */

beforeEach(function () {
    Storage::fake();
    Mail::fake();
    config(['formy.pricing_enabled' => true]);
});

function respondentRefusalForm(array $attributes = []): Form
{
    $user = test()->createUserOnTier('basic');

    return test()->createForm($user, test()->createUserWorkspace($user), array_merge([
        'properties' => [[
            'id' => 'attachment',
            'name' => 'Attachment',
            'type' => 'files',
            'allowed_file_types' => 'pdf',
        ]],
    ], $attributes));
}

function respondentRefusalUpload(Form $form): string
{
    $upload = test()->post('/forms/' . $form->slug . '/upload-file', [
        'field_id' => 'attachment',
        'file' => UploadedFile::fake()->createWithContent('document.pdf', str_pad("%PDF-1.4\n", 1_000, 'x')),
    ])->assertCreated()->json();

    return 'document_' . $upload['uuid'] . '.pdf';
}

/**
 * Fill the workspace's storage only once the submission job is inside its own
 * transaction: the request's own checks pass and the job's recheck refuses,
 * as when another upload lands between the two.
 */
function fillStorageInsideTheJob(Form $form): void
{
    $outside = DB::transactionLevel();
    $limit = $form->workspace->max_storage_bytes;
    Workspace::retrieved(function (Workspace $workspace) use ($outside, $limit) {
        if (DB::transactionLevel() > $outside) {
            $workspace->storage_used_bytes = $limit;
        }
    });
}

it('says what was refused, and when, without the plan behind it', function (string $code, string $moment, string $key) {
    $refusal = new PlanLimitException(limitCode: $code, feature: $code, limit: 5, current: 5, targetPlan: 'lite');

    expect(RespondentPlanRefusal::payload($refusal, $moment))->toBe([
        'type' => 'plan_limit',
        'code' => $code,
        'message' => trans($key),
    ]);
    expect(RespondentPlanRefusal::response($refusal, $moment)->getStatusCode())->toBe(403);
})->with([
    'a signature' => ['signed_submissions', RespondentPlanRefusal::SUBMIT, 'messages.public_form.signing_unavailable'],
    'stored files when sending' => ['workspace_storage', RespondentPlanRefusal::SUBMIT, 'messages.public_form.storage_unavailable'],
    'stored files when uploading' => ['workspace_storage', RespondentPlanRefusal::UPLOAD, 'messages.public_form.upload_unavailable'],
    'anything else' => ['messaging_credits', RespondentPlanRefusal::SUBMIT, 'messages.public_form.unavailable'],
]);

it('never mentions a plan, in Hebrew or in English', function (string $locale) {
    app()->setLocale($locale);

    foreach (['signing_unavailable', 'storage_unavailable', 'upload_unavailable', 'unavailable'] as $key) {
        $message = trans('messages.public_form.' . $key);

        expect($message)->not->toBe('messages.public_form.' . $key)
            ->and(mb_strtolower($message))->not->toContain('plan')
            ->and(mb_strtolower($message))->not->toContain('upgrade')
            ->and($message)->not->toContain('מסלול')
            ->and($message)->not->toContain('שדרג')
            ->and($message)->not->toContain('—');
    }
})->with(['he', 'en']);

it('refuses in neutral words when storage fills up between the checks and the write', function () {
    $form = respondentRefusalForm(['editable_submissions' => true]);
    $reference = respondentRefusalUpload($form);
    fillStorageInsideTheJob($form);

    $this->postJson('/forms/' . $form->slug . '/answer', [
        'attachment' => [$reference],
        'expected_form_revision' => $form->definition_revision,
    ])->assertForbidden()->assertExactJson([
        'type' => 'plan_limit',
        'code' => 'workspace_storage',
        'message' => trans('messages.public_form.storage_unavailable'),
    ]);

    expect($form->submissions()->count())->toBe(0);
});

it('refuses in neutral words when a synchronous queue runs the submission', function () {
    config(['queue.default' => 'sync']);
    $form = respondentRefusalForm();
    $reference = respondentRefusalUpload($form);
    fillStorageInsideTheJob($form);

    $this->postJson('/forms/' . $form->slug . '/answer', [
        'attachment' => [$reference],
        'expected_form_revision' => $form->definition_revision,
    ])->assertForbidden()->assertExactJson([
        'type' => 'plan_limit',
        'code' => 'workspace_storage',
        'message' => trans('messages.public_form.storage_unavailable'),
    ]);

    expect($form->submissions()->count())->toBe(0);
});
