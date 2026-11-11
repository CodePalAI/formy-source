<?php

use App\Models\Email\EmailAutomationRun;
use App\Models\Email\EmailMessage;
use App\Models\Email\EmailSuppression;
use App\Models\Forms\Form;
use App\Models\Forms\FormSubmission;
use App\Models\User;
use App\Service\Email\EmailContextBuilder;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

/**
 * The shipped "published but never shared" journey, end to end: the sweep
 * picks the form, the real template and automation JSON are imported, and the
 * engine applies consent and the contact ceiling exactly as for any other
 * proactive lifecycle email.
 */
const NEVER_SHARED_TEMPLATE = 'lifecycle.form-never-shared';

beforeEach(function () {
    config()->set([
        'mail.default' => 'array',
        'mail.mailers.array' => ['transport' => 'array'],
        'email.ledger.enabled' => true,
        'email.automations.enabled' => true,
        'email.consent.enabled' => true,
        'email.contact_ceiling.enabled' => true,
        'email.contact_ceiling.cooldown_hours' => 24,
        // Exercised in EmailSendWindowTest; here it must not make the result
        // depend on what day the suite happens to run.
        'email.send_window.categories' => [],
        'email.sender_identity.name' => 'Formy',
        'email.sender_identity.address' => '1 Example Street, Test City, 1234567',
        'email.sender_identity.contact' => 'support@example.test',
    ]);

    $this->artisan('email:templates:import', [
        '--path' => 'database/email-templates/'.NEVER_SHARED_TEMPLATE.'.json',
        '--activate' => true,
    ])->assertSuccessful();
    $this->artisan('email:automations:import', [
        '--path' => 'database/email-automations/engagement.form-never-shared.json',
        '--activate' => true,
    ])->assertSuccessful();
});

function neverSharedForm(?User $user = null, array $attributes = [], int $publishedHoursAgo = 25): Form
{
    $user ??= User::factory()->create();
    $form = createForm($user, createUserWorkspace($user), ['visibility' => 'public', ...$attributes]);

    DB::table('forms')->where('id', $form->id)
        ->update(['publication_observed_at' => Carbon::now()->subHours($publishedHoursAgo)]);

    return $form->fresh();
}

function neverSharedSends(): int
{
    return EmailMessage::query()
        ->where('template_key', NEVER_SHARED_TEMPLATE)
        ->whereNotNull('sent_at')
        ->count();
}

/** @return array<int, \Symfony\Component\Mime\Email> */
function neverSharedDelivered(): array
{
    return collect(app('mailer')->getSymfonyTransport()->messages())
        ->map(fn ($sent) => $sent->getOriginalMessage())
        ->all();
}

it('emails the owner once when a public form has no views a day after publishing', function () {
    $owner = User::factory()->create(['email' => 'owner@test.app']);
    $form = neverSharedForm($owner, ['title' => 'הרשמה לחוג']);

    $this->artisan('formy:send-form-never-shared-nudges')->assertSuccessful();

    expect(neverSharedSends())->toBe(1)
        ->and(EmailAutomationRun::query()->sole()->email)->toBe('owner@test.app')
        ->and($form->fresh()->never_shared_nudge_checked_at)->not->toBeNull();

    $mail = neverSharedDelivered()[0];
    $html = $mail->getHtmlBody();
    expect($mail->getTo()[0]->getAddress())->toBe('owner@test.app')
        ->and($mail->getSubject())->toContain('הרשמה לחוג')
        ->and($html)->toContain('dir="rtl"')
        ->and($html)->toContain('https://wa.me/?text=')
        ->and($html)->toContain(e($form->share_url))
        ->and($html)->toContain(e(front_url('/forms/'.$form->slug.'/show/share')))
        ->and($html)->toContain('/email/unsubscribe');
});

it('never sends a second reminder for the same form', function () {
    $form = neverSharedForm();

    $this->artisan('formy:send-form-never-shared-nudges')->assertSuccessful();
    $this->artisan('formy:send-form-never-shared-nudges')->assertSuccessful();

    // Even with the marker cleared, the journey enrols a form only once.
    DB::table('forms')->where('id', $form->id)->update(['never_shared_nudge_checked_at' => null]);
    $this->artisan('formy:send-form-never-shared-nudges')->assertSuccessful();

    expect(neverSharedSends())->toBe(1);
    expect(EmailAutomationRun::query()->count())->toBe(1);
});

it('claims the form without touching updated_at, which keys respondents\' saved drafts', function () {
    $form = neverSharedForm();
    $updatedAt = $form->updated_at;

    $this->travel(7)->minutes();
    $this->artisan('formy:send-form-never-shared-nudges')->assertSuccessful();

    expect($form->fresh()->updated_at->equalTo($updatedAt))->toBeTrue();
});

it('skips a form somebody has already opened', function () {
    $form = neverSharedForm();
    $form->views()->create([]);

    $this->artisan('formy:send-form-never-shared-nudges')->assertSuccessful();

    expect(neverSharedSends())->toBe(0);
    expect(EmailAutomationRun::query()->count())->toBe(0);
});

it('skips a form that already has a submission', function () {
    $form = neverSharedForm();
    $form->submissions()->create(['data' => [], 'status' => FormSubmission::STATUS_COMPLETED]);

    $this->artisan('formy:send-form-never-shared-nudges')->assertSuccessful();

    expect(neverSharedSends())->toBe(0);
});

it('waits until a full day has passed since the form was first published', function () {
    $form = neverSharedForm(publishedHoursAgo: 23);

    $this->artisan('formy:send-form-never-shared-nudges')->assertSuccessful();

    expect(neverSharedSends())->toBe(0);
    expect($form->fresh()->never_shared_nudge_checked_at)->toBeNull();
});

it('leaves forms published before the lookback window alone', function () {
    neverSharedForm(publishedHoursAgo: 24 * 4);

    $this->artisan('formy:send-form-never-shared-nudges')->assertSuccessful();

    expect(neverSharedSends())->toBe(0);
});

it('skips drafts and forms that were taken offline', function (string $visibility) {
    neverSharedForm(attributes: ['visibility' => $visibility]);

    $this->artisan('formy:send-form-never-shared-nudges')->assertSuccessful();

    expect(neverSharedSends())->toBe(0);
})->with(['draft', 'closed']);

it('skips a never-published draft', function () {
    $user = User::factory()->create();
    $form = createForm($user, createUserWorkspace($user), ['visibility' => 'draft']);
    expect($form->fresh()->publication_observed_at)->toBeNull();

    $this->travel(2)->days();
    $this->artisan('formy:send-form-never-shared-nudges')->assertSuccessful();

    expect(neverSharedSends())->toBe(0);
});

it('skips deleted forms, blocked owners and forms whose workspace is gone', function (string $case) {
    $form = neverSharedForm();

    match ($case) {
        'deleted form' => $form->delete(),
        'blocked owner' => $form->creator->forceFill(['blocked_at' => now()])->save(),
        'workspace gone' => DB::table('forms')->where('id', $form->id)->update(['workspace_id' => 999999]),
    };

    $this->artisan('formy:send-form-never-shared-nudges')->assertSuccessful();

    expect(neverSharedSends())->toBe(0);
})->with(['deleted form', 'blocked owner', 'workspace gone']);

it('does not write to an owner who unsubscribed', function () {
    $owner = User::factory()->create(['email' => 'gone@test.app']);
    EmailSuppression::factory()->create(['email' => 'gone@test.app']);
    neverSharedForm($owner);

    $this->artisan('formy:send-form-never-shared-nudges')->assertSuccessful();

    expect(neverSharedSends())->toBe(0)
        ->and(neverSharedDelivered())->toBe([]);
});

it('holds the reminder while the owner is at the contact ceiling', function () {
    $owner = User::factory()->create();
    EmailMessage::factory()->create([
        'user_id' => $owner->id,
        'to_email' => $owner->email,
        'category' => EmailMessage::CATEGORY_LIFECYCLE,
        'initiation' => EmailMessage::INITIATION_PROACTIVE,
        'status' => EmailMessage::STATUS_DELIVERED,
        'created_at' => now()->subHour(),
    ]);
    neverSharedForm($owner);

    $this->artisan('formy:send-form-never-shared-nudges')->assertSuccessful();

    expect(neverSharedSends())->toBe(0)
        ->and(EmailAutomationRun::query()->sole()->status)->toBe(EmailAutomationRun::STATUS_ACTIVE);
});

it('drops a held reminder if the form was opened while it waited', function () {
    $owner = User::factory()->create();
    EmailMessage::factory()->create([
        'user_id' => $owner->id,
        'to_email' => $owner->email,
        'category' => EmailMessage::CATEGORY_LIFECYCLE,
        'initiation' => EmailMessage::INITIATION_PROACTIVE,
        'status' => EmailMessage::STATUS_DELIVERED,
        'created_at' => now()->subHour(),
    ]);
    $form = neverSharedForm($owner);

    $this->artisan('formy:send-form-never-shared-nudges')->assertSuccessful();
    $form->views()->create([]);

    $this->travel(24)->hours();
    $this->artisan('formy:email:run-automations')->assertSuccessful();

    expect(neverSharedSends())->toBe(0);
    expect(EmailAutomationRun::query()->sole()->status)->toBe(EmailAutomationRun::STATUS_EXITED);
});

it('offers a WhatsApp link with the form link already written', function () {
    $form = neverSharedForm(attributes: ['title' => 'הרשמה לחוג']);

    $context = app(EmailContextBuilder::class)->forForm($form)['form'];

    expect($context['whatsapp_share_url'])->toStartWith('https://wa.me/?text=')
        ->and(rawurldecode(substr($context['whatsapp_share_url'], strlen('https://wa.me/?text='))))
        ->toBe('אשמח אם תמלאו את הטופס "הרשמה לחוג": '.$form->share_url)
        ->and($context['share_url'])->toEndWith('/forms/'.$form->slug.'/show/share');
});

it('skips a form whose closing date has passed', function () {
    neverSharedForm(attributes: ['closes_at' => Carbon::now()->subHour()]);
    $open = neverSharedForm(attributes: ['closes_at' => Carbon::now()->addWeek()]);

    $this->artisan('formy:send-form-never-shared-nudges')->assertSuccessful();

    expect(neverSharedSends())->toBe(1)
        ->and(EmailAutomationRun::query()->sole()->subject_id)->toBe($open->id);
});

it('drops a held reminder if the form closed while it waited', function () {
    $owner = User::factory()->create();
    EmailMessage::factory()->create([
        'user_id' => $owner->id,
        'to_email' => $owner->email,
        'category' => EmailMessage::CATEGORY_LIFECYCLE,
        'initiation' => EmailMessage::INITIATION_PROACTIVE,
        'status' => EmailMessage::STATUS_DELIVERED,
        'created_at' => now()->subHour(),
    ]);
    $form = neverSharedForm($owner, ['closes_at' => Carbon::now()->addHours(2)]);

    $this->artisan('formy:send-form-never-shared-nudges')->assertSuccessful();
    $this->travel(24)->hours();
    $this->artisan('formy:email:run-automations')->assertSuccessful();

    expect(neverSharedSends())->toBe(0);
});

it('takes over the two-day no-responses reminder once it really sends', function () {
    $form = neverSharedForm();

    $this->artisan('formy:send-form-never-shared-nudges')->assertSuccessful();

    expect($form->fresh()->no_responses_2d_checked_at)->not->toBeNull();
});

it('leaves the no-responses reminder alone while the journey is only in shadow', function () {
    \App\Models\Email\EmailAutomation::query()
        ->where('trigger_event', 'form.never_shared')
        ->update(['status' => \App\Models\Email\EmailAutomation::STATUS_SHADOW]);
    $form = neverSharedForm();

    $this->artisan('formy:send-form-never-shared-nudges')->assertSuccessful();

    expect($form->fresh()->never_shared_nudge_checked_at)->not->toBeNull()
        ->and($form->fresh()->no_responses_2d_checked_at)->toBeNull();
});

it('never mails about a form published before the reminder shipped', function () {
    $before = neverSharedForm(publishedHoursAgo: 2);
    DB::table('forms')->update(['never_shared_nudge_checked_at' => null]);

    (require database_path('migrations/2026_10_27_090000_add_never_shared_nudge_marker_to_forms_table.php'))->up();
    $after = neverSharedForm(publishedHoursAgo: 1);
    $this->travel(30)->hours();
    $this->artisan('formy:send-form-never-shared-nudges')->assertSuccessful();

    expect(neverSharedSends())->toBe(1)
        ->and(EmailAutomationRun::query()->sole()->subject_id)->toBe($after->id)
        ->and($before->fresh()->never_shared_nudge_checked_at)->not->toBeNull();
});

it('skips a form whose two-day no-responses reminder already went out', function () {
    $form = neverSharedForm();
    DB::table('forms')->where('id', $form->id)->update(['no_responses_2d_checked_at' => Carbon::now()->subHours(3)]);

    $this->artisan('formy:send-form-never-shared-nudges')->assertSuccessful();

    expect(neverSharedSends())->toBe(0)
        ->and(EmailAutomationRun::query()->count())->toBe(0)
        ->and($form->fresh()->never_shared_nudge_checked_at)->not->toBeNull();
});
