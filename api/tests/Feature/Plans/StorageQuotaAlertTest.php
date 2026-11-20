<?php

use App\Jobs\Billing\CheckStorageQuotaThresholds;
use App\Mail\StorageQuotaWarningMail;
use App\Models\StorageQuotaNotification;
use App\Models\Workspace;
use App\Service\Plans\StorageQuotaAlerts;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Storage;

/*
|--------------------------------------------------------------------------
| Storage alerts
|--------------------------------------------------------------------------
|
| The storage twin of the signed-document balance alerts. A workspace whose
| storage fills up starts refusing every response that carries a file or a
| signature, and before these the owner first heard about it from a
| respondent. The properties that matter:
|
|  1. **Warned once per threshold**, until usage drops back below it.
|  2. **Per workspace**, because storage is not pooled across an account.
|  3. **Never on unlimited storage**, or with billing switched off.
|  4. **One email when both thresholds are crossed at once**, for 100%.
|
*/

beforeEach(function () {
    Storage::fake();
    Mail::fake();
    config([
        'feature-flags.enabled' => true,
        'formy.pricing_enabled' => true,
        'plans.storage_alert_thresholds' => [100, 80],
        'formy.plan_trial.enabled' => true,
        'formy.plan_trial.tier' => 'basic',
        'formy.plan_trial.days' => 14,
        'formy.plan_trial.start' => 'offer',
    ]);
});

function storeWorkspaceBytes(Workspace $workspace, int $bytes): void
{
    $workspace->forceFill(['storage_used_bytes' => $bytes])->saveQuietly();
}

function storageAlertFileForm(App\Models\User $owner, Workspace $workspace, array $attributes = []): App\Models\Forms\Form
{
    return test()->createForm($owner, $workspace, array_merge([
        'visibility' => 'public',
        'properties' => [['id' => 'attachment', 'name' => 'Attachment', 'type' => 'files', 'allowed_file_types' => 'pdf']],
    ], $attributes));
}

it('warns the owner when a workspace passes 80% of its storage', function () {
    $owner = $this->createUserOnTier('lite');
    $workspace = $this->createUserWorkspace($owner);
    // Lite stores 500MB; 400MB is 80%.
    storeWorkspaceBytes($workspace, 400_000_000);

    $this->artisan('formy:notify-storage-quota')->assertSuccessful();

    Mail::assertSent(StorageQuotaWarningMail::class, fn (StorageQuotaWarningMail $mail) => $mail->hasTo($owner->email)
        && $mail->threshold === 80
        && $mail->usedBytes === 400_000_000
        && $mail->limitBytes === 500_000_000
        && $mail->workspaceName === $workspace->name);
});

it('says nothing while there is room', function () {
    $owner = $this->createUserOnTier('lite');
    storeWorkspaceBytes($this->createUserWorkspace($owner), 399_000_000);

    $this->artisan('formy:notify-storage-quota')->assertSuccessful();

    Mail::assertNothingSent();
});

it('never warns unlimited storage, or while billing is switched off', function (bool $billing) {
    config(['formy.pricing_enabled' => $billing]);
    $owner = $billing ? $this->createEnterpriseUser() : $this->createUserOnTier('lite');
    storeWorkspaceBytes($this->createUserWorkspace($owner), 900_000_000_000);

    $this->artisan('formy:notify-storage-quota')->assertSuccessful();

    Mail::assertNothingSent();
})->with(['unlimited plan' => true, 'billing off' => false]);

it('warns once and then stays quiet on later runs', function () {
    $owner = $this->createUserOnTier('lite');
    storeWorkspaceBytes($this->createUserWorkspace($owner), 420_000_000);

    $this->artisan('formy:notify-storage-quota')->assertSuccessful();
    $this->artisan('formy:notify-storage-quota')->assertSuccessful();
    $this->artisan('formy:notify-storage-quota')->assertSuccessful();

    Mail::assertSentCount(1);
});

it('warns again when storage fills up', function () {
    $owner = $this->createUserOnTier('lite');
    $workspace = $this->createUserWorkspace($owner);
    storeWorkspaceBytes($workspace, 420_000_000);
    $this->artisan('formy:notify-storage-quota')->assertSuccessful();

    storeWorkspaceBytes($workspace, 500_000_000);
    $this->artisan('formy:notify-storage-quota')->assertSuccessful();

    Mail::assertSentCount(2);
    Mail::assertSent(StorageQuotaWarningMail::class, fn (StorageQuotaWarningMail $mail) => $mail->threshold === 100 && $mail->exhausted());
    expect(StorageQuotaNotification::where('workspace_id', $workspace->id)->pluck('threshold')->sort()->values()->all())
        ->toBe([80, 100]);
});

it('sends one email when a workspace jumps past both thresholds, and never the lower one afterwards', function () {
    $owner = $this->createUserOnTier('lite');
    $workspace = $this->createUserWorkspace($owner);
    storeWorkspaceBytes($workspace, 500_000_000);

    (new CheckStorageQuotaThresholds($workspace->id))->handle(app(StorageQuotaAlerts::class));

    Mail::assertSentCount(1);
    Mail::assertSent(StorageQuotaWarningMail::class, fn (StorageQuotaWarningMail $mail) => $mail->threshold === 100);

    // A file is deleted and usage drops below 100% again: "you are running
    // low" must not follow "it is full".
    storeWorkspaceBytes($workspace, 450_000_000);
    (new CheckStorageQuotaThresholds($workspace->id))->handle(app(StorageQuotaAlerts::class));
    $this->artisan('formy:notify-storage-quota')->assertSuccessful();

    Mail::assertSentCount(1);
});

it('warns again once usage drops back below a threshold and climbs past it', function () {
    $owner = $this->createUserOnTier('lite');
    $workspace = $this->createUserWorkspace($owner);
    storeWorkspaceBytes($workspace, 410_000_000);
    $this->artisan('formy:notify-storage-quota')->assertSuccessful();

    // Old responses deleted: the warning re-arms.
    storeWorkspaceBytes($workspace, 300_000_000);
    $this->artisan('formy:notify-storage-quota')->assertSuccessful();
    expect(StorageQuotaNotification::where('workspace_id', $workspace->id)->exists())->toBeFalse();

    storeWorkspaceBytes($workspace, 410_000_000);
    $this->artisan('formy:notify-storage-quota')->assertSuccessful();

    Mail::assertSentCount(2);
});

it('warns about each workspace on its own, since storage is not pooled', function () {
    $owner = $this->createUserOnTier('lite');
    storeWorkspaceBytes($this->createUserWorkspace($owner), 410_000_000);
    storeWorkspaceBytes($this->createUserWorkspace($owner), 420_000_000);
    storeWorkspaceBytes($this->createUserWorkspace($owner), 10_000_000);

    $this->artisan('formy:notify-storage-quota')->assertSuccessful();

    Mail::assertSentCount(2);
});

it('warns the account owner and not a co-admin', function () {
    $owner = $this->createUserOnTier('lite');
    $workspace = $this->createUserWorkspace($owner);
    $coAdmin = $this->createUser();
    $workspace->users()->attach($coAdmin->id, ['role' => 'admin']);
    storeWorkspaceBytes($workspace, 420_000_000);

    $this->artisan('formy:notify-storage-quota')->assertSuccessful();

    Mail::assertSentCount(1);
    Mail::assertSent(StorageQuotaWarningMail::class, fn (StorageQuotaWarningMail $mail) => $mail->hasTo($owner->email));
});

it('reports without sending or recording anything on a dry run', function () {
    $owner = $this->createUserOnTier('lite');
    $workspace = $this->createUserWorkspace($owner);
    storeWorkspaceBytes($workspace, 500_000_000);

    $this->artisan('formy:notify-storage-quota', ['--dry-run' => true])
        ->expectsOutputToContain("would warn user {$owner->id} about workspace {$workspace->id}")
        ->assertSuccessful();

    Mail::assertNothingSent();
    expect(StorageQuotaNotification::count())->toBe(0);
});

it('opens checkout for the plan with room from a Free owner\'s warning, beside the no-card trial', function () {
    $owner = $this->createUser();
    $workspace = $this->createUserWorkspace($owner);
    $this->createForm($owner, $workspace);
    // Free stores 50MB; 40MB is 80%.
    storeWorkspaceBytes($workspace, 40_000_000);

    $this->artisan('formy:notify-storage-quota')->assertSuccessful();

    Mail::assertSent(StorageQuotaWarningMail::class, function (StorageQuotaWarningMail $mail) {
        $html = $mail->render();

        return $mail->targetTier === 'lite'
            && $mail->linkKind === 'checkout'
            && $mail->targetStorageBytes === 500_000_000
            && str_contains($mail->manageUrl, '/redirect/checkout?plan=lite&source_surface=email&gate=storage_warning_email')
            && $mail->trialOffer !== null
            && str_contains($mail->trialOffer['url'], '/plan-trial?surface=storage_warning_email')
            && str_contains($html, 'אחסון של 5GB');
    });
});

it('takes a paying owner to the plan change and a Pro owner to a conversation', function (string $tier, string $kind, string $url) {
    $owner = $this->createUserOnTier($tier);
    $workspace = $this->createUserWorkspace($owner);
    storeWorkspaceBytes($workspace, (int) $workspace->max_storage_bytes);

    $this->artisan('formy:notify-storage-quota')->assertSuccessful();

    Mail::assertSent(StorageQuotaWarningMail::class, fn (StorageQuotaWarningMail $mail) => $mail->linkKind === $kind
        && $mail->trialOffer === null
        && str_contains($mail->manageUrl, str_replace('{workspace}', (string) $workspace->id, $url)));
})->with([
    'Lite' => ['lite', 'change', '/redirect/upgrade?plan=basic&workspace={workspace}&source_surface=email&gate=storage_exhausted_email'],
    'Pro' => ['pro', 'contact', '/pricing?source_surface=email&gate=storage_exhausted_email#org-quote'],
]);

it('checks at write time when a response stores a file, without waiting for the daily run', function () {
    $owner = $this->createUserOnTier('lite');
    $workspace = $this->createUserWorkspace($owner);
    $form = storageAlertFileForm($owner, $workspace);
    storeWorkspaceBytes($workspace, 400_000_000 - 500);
    $upload = $this->post('/forms/'.$form->slug.'/upload-file', [
        'field_id' => 'attachment',
        'file' => UploadedFile::fake()->createWithContent('document.pdf', str_pad("%PDF-1.4\n", 1_000, 'x')),
    ])->assertCreated()->json();

    $this->postJson('/forms/'.$form->slug.'/answer', [
        'attachment' => ['document_'.$upload['uuid'].'.pdf'],
        'expected_form_revision' => $form->definition_revision,
    ])->assertSuccessful();

    Mail::assertSent(StorageQuotaWarningMail::class, fn (StorageQuotaWarningMail $mail) => $mail->threshold === 80 && $mail->hasTo($owner->email));
});

it('checks nothing at write time for a response that stores no files', function () {
    $owner = $this->createUserOnTier('lite');
    $workspace = $this->createUserWorkspace($owner);
    storeWorkspaceBytes($workspace, 450_000_000);
    $plain = $this->createForm($owner, $workspace, [
        'visibility' => 'public',
        'properties' => [['id' => 'name', 'name' => 'Name', 'type' => 'text']],
    ]);

    $this->postJson(route('forms.answer', $plain->slug), [
        'name' => 'דנה',
        'expected_form_revision' => $plain->definition_revision,
    ])->assertSuccessful();

    Mail::assertNothingSent();
});

it('names the live forms that take files or signatures once storage is full, and what respondents meet', function () {
    $owner = $this->createUserOnTier('lite');
    $workspace = $this->createUserWorkspace($owner);
    for ($i = 1; $i <= 5; $i++) {
        storageAlertFileForm($owner, $workspace, ['title' => "טופס קבצים $i"]);
    }
    $this->createForm($owner, $workspace, [
        'visibility' => 'public',
        'title' => '[לחצו כאן](https://evil.test)',
        'properties' => [['id' => 'signature', 'name' => 'Signature', 'type' => 'signature']],
    ]);
    $this->createForm($owner, $workspace, [
        'visibility' => 'public',
        'title' => 'טופס בלי קבצים',
        'properties' => [['id' => 'name', 'name' => 'Name', 'type' => 'text']],
    ]);
    storageAlertFileForm($owner, $workspace, ['visibility' => 'draft', 'title' => 'טיוטה עם קבצים']);
    storeWorkspaceBytes($workspace, 500_000_000);

    $this->artisan('formy:notify-storage-quota')->assertSuccessful();

    Mail::assertSent(StorageQuotaWarningMail::class, function (StorageQuotaWarningMail $mail) {
        $html = $mail->render();

        return $mail->threshold === 100
            && count($mail->liveForms) === 5
            && $mail->moreLiveForms === 1
            && str_contains($html, 'מי שמצרף קובץ או חותם בטפסים של סביבת העבודה לא יכול לשלוח אותם')
            && str_contains($html, 'ועוד טופס אחד')
            && ! str_contains($html, 'href="https://evil.test')
            && ! str_contains($html, 'טופס בלי קבצים')
            && ! str_contains($html, 'טיוטה עם קבצים');
    });
});

it('renders the warning in plain Hebrew with the numbers and the plan with room', function () {
    $owner = $this->createUser(['name' => 'דנה']);
    $mail = new StorageQuotaWarningMail(
        owner: $owner,
        workspaceName: 'הסטודיו',
        usedBytes: 400_000_000,
        limitBytes: 500_000_000,
        threshold: 80,
        manageUrl: 'https://formy.co.il/redirect/upgrade?plan=basic&workspace=7&source_surface=email&gate=storage_warning_email',
        targetTier: 'basic',
        linkKind: 'change',
        targetStorageBytes: 5_000_000_000,
    );

    $html = $mail->render();

    expect($mail->build()->subject)->toContain('הסטודיו')
        ->and($html)->toContain('דנה', 'הסטודיו', 'מתקרב לסופו', '400MB מתוך 500MB', 'נשארו 100MB פנויים', 'שום דבר לא הפסיק לעבוד', 'במסלול בייסיק יש אחסון של 5GB', 'שדרוג למסלול בייסיק')
        ->and($html)->not->toContain('—');
});

it('keeps a link out of the email when the workspace name is written as one', function () {
    // A co-admin names the workspace; the email goes to the account owner.
    $mail = new StorageQuotaWarningMail(
        owner: $this->createUser(['name' => 'דנה']),
        workspaceName: '[עדכון כרטיס](https://evil.test/pay)',
        usedBytes: 500_000_000,
        limitBytes: 500_000_000,
        threshold: 100,
        manageUrl: 'https://formy.co.il/redirect/upgrade?plan=basic&workspace=7&source_surface=email&gate=storage_exhausted_email',
        targetTier: 'basic',
        linkKind: 'change',
        targetStorageBytes: 5_000_000_000,
    );

    $html = $mail->render();

    expect($html)->toContain('עדכון כרטיס')
        ->and($html)->not->toContain('href="https://evil.test')
        // The preheader is plain text: the name as it is, without Markdown escapes.
        ->and($html)->toContain('האחסון של "[עדכון כרטיס](https://evil.test/pay)" מלא');
});
