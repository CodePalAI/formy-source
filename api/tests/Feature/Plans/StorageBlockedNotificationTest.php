<?php

use App\Mail\StorageBlockedMail;
use App\Models\AdminAuditLog;
use App\Models\Forms\Form;
use App\Models\User;
use App\Models\Workspace;
use App\Service\Plans\StorageBlockedNotifier;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Storage;

/*
 * A respondent refused because the workspace's storage is full is told only
 * that the form cannot take files right now. The owner used to hear nothing
 * at all. Now they are told at once, at most once a day, with the plan that
 * has room, and the form's creator hears it too without a billing button.
 */

beforeEach(function () {
    Storage::fake();
    Mail::fake();
    Cache::flush();
    config([
        'formy.pricing_enabled' => true,
        'audit.categories.billing' => true,
        'formy.plan_trial.enabled' => true,
        'formy.plan_trial.tier' => 'basic',
        'formy.plan_trial.days' => 14,
        'formy.plan_trial.start' => 'offer',
    ]);
});

function storageBlockedForm(User $owner, ?Workspace $workspace = null, array $attributes = []): Form
{
    return test()->createForm($owner, $workspace ?? test()->createUserWorkspace($owner), array_merge([
        'visibility' => 'public',
        'title' => 'בקשת החזר',
        'properties' => [[
            'id' => 'attachment',
            'name' => 'Attachment',
            'type' => 'files',
            'allowed_file_types' => 'pdf',
        ]],
    ], $attributes));
}

function storageSignatureForm(User $owner): Form
{
    return test()->createForm($owner, test()->createUserWorkspace($owner), [
        'visibility' => 'public',
        'title' => 'טופס הסכמה',
        'properties' => [['id' => 'signature', 'name' => 'Signature', 'type' => 'signature']],
    ]);
}

function fillWorkspaceStorage(Form $form, int $leave = 0): void
{
    $workspace = $form->workspace;
    $workspace->forceFill(['storage_used_bytes' => $workspace->max_storage_bytes - $leave])->saveQuietly();
}

function uploadToFullStorage(Form $form, int $bytes = 1_000)
{
    return test()->post('/forms/'.$form->slug.'/upload-file', [
        'field_id' => 'attachment',
        'file' => UploadedFile::fake()->createWithContent('document.pdf', str_pad("%PDF-1.4\n", $bytes, 'x')),
    ]);
}

function uploadReference(Form $form, int $bytes = 1_000): string
{
    $upload = uploadToFullStorage($form, $bytes)->assertCreated()->json();

    return 'document_'.$upload['uuid'].'.pdf';
}

function signWithFullStorage(Form $form)
{
    return test()->postJson('/forms/'.$form->slug.'/answer', [
        'signature' => 'data:image/png;base64,'.base64_encode(str_repeat('x', 3_000)),
        'expected_form_revision' => $form->definition_revision,
    ]);
}

it('tells the owner at once when storage refuses a file, with the plan change that has room', function () {
    $owner = $this->createUserOnTier('lite');
    $form = storageBlockedForm($owner);
    fillWorkspaceStorage($form);

    uploadToFullStorage($form)->assertForbidden()->assertExactJson([
        'type' => 'plan_limit',
        'code' => 'workspace_storage',
        'message' => trans('messages.public_form.upload_unavailable'),
    ]);

    Mail::assertQueued(StorageBlockedMail::class, fn (StorageBlockedMail $mail) => $mail->hasTo($owner->email)
        && $mail->audience === StorageBlockedMail::AUDIENCE_OWNER
        && $mail->formTitle === 'בקשת החזר'
        && $mail->limitBytes === 500_000_000
        && $mail->usedBytes === 500_000_000
        && $mail->targetTier === 'basic'
        && $mail->targetStorageBytes === 5_000_000_000
        && $mail->linkKind === 'change'
        && $mail->trialOffer === null
        && str_contains($mail->upgradeUrl, '/redirect/upgrade?plan=basic&workspace='.$form->workspace_id.'&source_surface=email&gate=storage_blocked_email'));

    $audit = AdminAuditLog::query()->where('action', 'plan.storage_blocked')->sole();
    expect((int) $audit->target_id)->toBe((int) $owner->id)
        ->and($audit->meta['form_id'])->toBe($form->id)
        ->and($audit->meta['moment'])->toBe('upload')
        // Raised in the respondent's request, but nothing about them is kept.
        ->and($audit->ip)->toBeNull()
        ->and($audit->session_id)->toBeNull()
        ->and($audit->referrer)->toBeNull()
        ->and($audit->device)->toBeNull();
});

it('tells the owner when the answer itself does not fit, including a partial save', function (bool $partial) {
    $owner = $this->createUserOnTier('lite');
    $form = storageBlockedForm($owner, attributes: ['enable_partial_submissions' => true]);
    $reference = uploadReference($form);
    fillWorkspaceStorage($form);

    $this->postJson('/forms/'.$form->slug.'/answer', [
        'attachment' => [$reference],
        'is_partial' => $partial,
        'expected_form_revision' => $form->definition_revision,
    ])->assertForbidden()->assertJsonPath('code', 'workspace_storage');

    Mail::assertQueued(StorageBlockedMail::class, fn (StorageBlockedMail $mail) => $mail->hasTo($owner->email));
    expect(AdminAuditLog::query()->where('action', 'plan.storage_blocked')->sole()->meta['moment'])->toBe('submit');
})->with(['complete' => false, 'partial' => true]);

it('tells the owner when storage fills up between the checks and the write', function () {
    $owner = $this->createUserOnTier('lite');
    $form = storageBlockedForm($owner, attributes: ['editable_submissions' => true]);
    $reference = uploadReference($form);
    $outside = DB::transactionLevel();
    $limit = $form->workspace->max_storage_bytes;
    Workspace::retrieved(function (Workspace $workspace) use ($outside, $limit) {
        if (DB::transactionLevel() > $outside) {
            $workspace->storage_used_bytes = $limit;
        }
    });

    $this->postJson('/forms/'.$form->slug.'/answer', [
        'attachment' => [$reference],
        'expected_form_revision' => $form->definition_revision,
    ])->assertForbidden()->assertJsonPath('code', 'workspace_storage');

    Mail::assertQueued(StorageBlockedMail::class, fn (StorageBlockedMail $mail) => $mail->hasTo($owner->email));
});

it('offers a Free owner the no-card trial when its plan has room for a refused signature', function () {
    $owner = $this->createUser();
    $form = storageSignatureForm($owner);
    fillWorkspaceStorage($form);

    signWithFullStorage($form)->assertForbidden()->assertExactJson([
        'type' => 'plan_limit',
        'code' => 'workspace_storage',
        'message' => trans('messages.public_form.storage_unavailable'),
    ]);

    Mail::assertQueued(StorageBlockedMail::class, function (StorageBlockedMail $mail) use ($owner) {
        $html = $mail->render();

        return $mail->hasTo($owner->email)
            && $mail->targetTier === 'lite'
            && $mail->linkKind === 'checkout'
            && str_contains($mail->upgradeUrl, '/redirect/checkout?plan=lite&source_surface=email&gate=storage_blocked_email')
            && $mail->trialOffer !== null
            && $mail->trialOffer['storage_bytes'] === 5_000_000_000
            && str_contains($mail->trialOffer['url'], '/plan-trial?surface=storage_blocked_email')
            && str_contains($html, '5GB')
            && str_contains($html, 'התחלת ניסיון חינם במסלול');
    });
});

it('does not offer the trial when its plan could not hold what is stored', function () {
    // A trial on a plan with less room than the refusal needs is no offer.
    config(['plans.tiers.basic.limits.workspace_storage_bytes' => 40_000_000]);
    $owner = $this->createUser();
    $form = storageSignatureForm($owner);
    fillWorkspaceStorage($form);

    signWithFullStorage($form)->assertForbidden();

    Mail::assertQueued(StorageBlockedMail::class, fn (StorageBlockedMail $mail) => $mail->trialOffer === null);
});

it('asks a Pro owner to talk to us about Unlimited', function () {
    $owner = $this->createUserOnTier('pro');
    $form = storageBlockedForm($owner);
    fillWorkspaceStorage($form);

    uploadToFullStorage($form)->assertForbidden();

    Mail::assertQueued(StorageBlockedMail::class, function (StorageBlockedMail $mail) {
        $html = $mail->render();

        return $mail->linkKind === 'contact'
            && str_contains($mail->upgradeUrl, '/pricing?source_surface=email&gate=storage_blocked_email#org-quote')
            && str_contains($html, 'דברו איתנו על מסלול ללא הגבלה')
            && str_contains($html, 'אין מגבלה על האחסון');
    });
});

it('sends at most one message a day per person, across forms and across a deploy', function () {
    $this->travelTo(now()->startOfMonth()->addDays(9)->setTime(10, 0));
    $owner = $this->createUserOnTier('lite');
    $workspace = $this->createUserWorkspace($owner);
    $form = storageBlockedForm($owner, $workspace);
    $second = storageBlockedForm($owner, $workspace);
    fillWorkspaceStorage($form);

    uploadToFullStorage($form)->assertForbidden();
    uploadToFullStorage($form)->assertForbidden();
    // Every deploy empties the default cache store; the promise must hold.
    Cache::flush();
    uploadToFullStorage($second)->assertForbidden();

    Mail::assertQueuedCount(1);

    $this->travel(25)->hours();
    uploadToFullStorage($second)->assertForbidden();

    Mail::assertQueuedCount(2);
});

it('says nothing while the file still fits', function () {
    $owner = $this->createUserOnTier('lite');
    $form = storageBlockedForm($owner);
    fillWorkspaceStorage($form, leave: 10_000);

    uploadToFullStorage($form)->assertCreated();

    Mail::assertNothingQueued();
});

it('tells the form\'s creator too when they are not the account owner, without a billing button', function () {
    $owner = $this->createUserOnTier('lite');
    $workspace = $this->createUserWorkspace($owner);
    $member = $this->createUser();
    $workspace->users()->attach($member->id, ['role' => 'user']);
    $form = storageBlockedForm($member, $workspace, ['title' => 'טופס של חברת צוות']);
    expect((int) $form->creator_id)->toBe((int) $member->id);
    fillWorkspaceStorage($form);

    uploadToFullStorage($form)->assertForbidden();

    Mail::assertQueued(StorageBlockedMail::class, fn (StorageBlockedMail $mail) => $mail->hasTo($owner->email)
        && $mail->audience === StorageBlockedMail::AUDIENCE_OWNER);
    Mail::assertQueued(StorageBlockedMail::class, function (StorageBlockedMail $mail) use ($member, $form) {
        $html = $mail->render();

        return $mail->hasTo($member->email)
            && $mail->audience === StorageBlockedMail::AUDIENCE_PUBLISHER
            && str_contains($mail->upgradeUrl, '/forms/'.$form->slug.'/show/submissions')
            && str_contains($html, 'רק בעלי החשבון יכולים לשדרג את המסלול')
            && ! str_contains($html, 'שדרוג למסלול')
            && ! str_contains($html, '/redirect/');
    });
    Mail::assertQueuedCount(2);

    uploadToFullStorage($form)->assertForbidden();
    Mail::assertQueuedCount(2);
});

it('says nothing when a workspace member replacing a file in a saved response runs out of room', function () {
    $owner = $this->createUserOnTier('lite');
    $form = storageBlockedForm($owner, attributes: ['visibility' => 'private']);
    $submission = $form->submissions()->create(['data' => [], 'status' => 'completed']);
    $this->actingAsUser($owner);
    fillWorkspaceStorage($form);

    $this->post('/open/forms/'.$form->slug.'/submissions/'.$submission->id.'/upload-file', [
        'field_id' => 'attachment',
        'file' => UploadedFile::fake()->createWithContent('document.pdf', str_pad("%PDF-1.4\n", 1_000, 'x')),
    ])->assertForbidden()->assertJsonPath('target_plan', 'basic');

    Mail::assertNothingQueued();
    expect(AdminAuditLog::query()->where('action', 'plan.storage_blocked')->exists())->toBeFalse();
});

it('ignores refusals that are not about storage', function () {
    $owner = $this->createUserOnTier('lite');
    $form = storageBlockedForm($owner);

    app(StorageBlockedNotifier::class)->notify($form, new App\Exceptions\PlanLimitException(
        limitCode: 'signed_submissions',
        feature: 'signed_submissions_limit',
        limit: 25,
        current: 25,
        targetPlan: 'basic',
    ));

    Mail::assertNothingQueued();
});

it('renders the message in plain Hebrew with the numbers, the plan and its room', function () {
    $owner = $this->createUser(['name' => 'דנה']);
    $mail = new StorageBlockedMail(
        owner: $owner,
        formTitle: 'טופס קליטה',
        workspaceName: 'הסטודיו',
        usedBytes: 500_000_000,
        limitBytes: 500_000_000,
        targetTier: 'basic',
        targetStorageBytes: 5_000_000_000,
        upgradeUrl: 'https://formy.co.il/redirect/upgrade?plan=basic&workspace=7&source_surface=email&gate=storage_blocked_email',
        linkKind: 'change',
    );

    $html = $mail->render();

    expect($mail->build()->subject)->toContain('טופס קליטה')
        ->and($html)->toContain('דנה', 'טופס קליטה', 'הסטודיו', '500MB מתוך 500MB', 'במסלול בייסיק יש אחסון של 5GB', 'שדרוג למסלול בייסיק')
        ->and($html)->toContain('/redirect/upgrade?plan=basic&amp;workspace=7&amp;source_surface=email&amp;gate=storage_blocked_email')
        ->and($html)->not->toContain('—');
});

it('keeps a link out of the email when a form or workspace name is written as one', function () {
    // Any member names a form and a co-admin names the workspace; the email
    // goes to the account owner, who trusts it.
    $mail = new StorageBlockedMail(
        owner: $this->createUser(['name' => 'דנה']),
        formTitle: '[אימות תשלום](https://evil.test/form)',
        workspaceName: '[עדכון כרטיס](https://evil.test/workspace)',
        usedBytes: 500_000_000,
        limitBytes: 500_000_000,
        targetTier: 'basic',
        targetStorageBytes: 5_000_000_000,
        upgradeUrl: 'https://formy.co.il/redirect/upgrade?plan=basic&workspace=7&source_surface=email&gate=storage_blocked_email',
        linkKind: 'change',
    );

    $html = $mail->render();

    expect($html)->toContain('אימות תשלום', 'עדכון כרטיס')
        ->and($html)->not->toContain('href="https://evil.test')
        ->and($mail->build()->subject)->toContain('[אימות תשלום](https://evil.test/form)');
});
