<?php

use App\Enums\SettingsKey;
use App\Mail\Email\RenderedTemplateMail;
use App\Models\Email\EmailAutomation;
use App\Models\Email\EmailAutomationRun;
use App\Models\Email\EmailBroadcast;
use App\Models\Email\EmailMessage;
use App\Models\Email\EmailTemplate;
use App\Models\Setting;
use App\Models\User;
use App\Service\Email\EmailDeliverabilityGuard;
use App\Service\Email\EmailConsentService;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Mail;

/**
 * Bootstrap activates whatever ships, so the expected counts are read off the
 * shipped directory rather than pinned to a number that every new template
 * would falsify. Journeys ship as `shadow` and are activated; a journey that
 * ships `paused` is deliberately dormant and must survive activation untouched.
 */
function shippedKeysWithStatus(string $directory): Illuminate\Support\Collection
{
    return collect(glob(database_path($directory.'/*.json')))
        ->map(fn (string $path) => json_decode(file_get_contents($path), true))
        ->mapWithKeys(fn (array $document) => [$document['key'] => $document['status'] ?? 'active']);
}

function shippedTemplateCount(): int
{
    return shippedKeysWithStatus('email-templates')->count();
}

function shippedJourneyCount(bool $dormant = false): int
{
    return shippedKeysWithStatus('email-automations')
        ->filter(fn (string $status) => ($status === 'paused') === $dormant)
        ->count();
}

beforeEach(function () {
    if (getenv('FORMY_EMAIL_TEST_DATABASE') === 'pgsql') {
        expect(DB::connection()->getDriverName())->toBe('pgsql');
    }

    Mail::fake();
    config()->set([
        'email.sender_identity.name' => 'Formy',
        'email.sender_identity.address' => '1 Example Street, Test City, 1234567',
        'email.sender_identity.contact' => 'support@example.test',
        'email.automations.enabled' => true,
        'email.broadcasts.enabled' => true,
        'email.ledger.enabled' => true,
        'email.consent.enabled' => true,
        'email.deliverability.enabled' => true,
        'email.send_window.categories' => [],
    ]);
});

it('requires explicit activation authorization', function () {
    $this->artisan('email:bootstrap')->assertFailed();

    expect(EmailTemplate::count())->toBe(0)
        ->and(EmailAutomation::count())->toBe(0)
        ->and(Setting::get(SettingsKey::EMAIL_SYSTEM_ACTIVATION))->toBeNull();
});

it('reports status without initializing or sending', function () {
    expect(Artisan::call('email:bootstrap', ['--status' => true]))->toBe(0);
    $status = json_decode(Artisan::output(), true, flags: JSON_THROW_ON_ERROR);

    expect($status['activation'])->toBeNull()
        ->and($status['sender_identity_configured'])->toBeTrue()
        ->and(EmailTemplate::count())->toBe(0);
    Mail::assertNothingSent();
});

it('requires a complete public sender identity', function (string $field, string $value) {
    config()->set('email.sender_identity.'.$field, $value);

    $this->artisan('email:bootstrap', ['--activate' => true])->assertFailed();

    expect(EmailTemplate::count())->toBe(0)
        ->and(Setting::get(SettingsKey::EMAIL_SYSTEM_ACTIVATION))->toBeNull();
})->with([
    'name' => ['name', ''],
    'address' => ['address', '  '],
    'contact' => ['contact', 'not-an-email'],
]);

it('does not activate with a disabled engine or safety gate', function (string $feature) {
    config()->set('email.'.$feature.'.enabled', false);

    $this->artisan('email:bootstrap', ['--activate' => true])->assertFailed();

    expect(EmailAutomation::count())->toBe(0);
})->with(['automations', 'broadcasts', 'ledger', 'consent', 'deliverability']);

it('does not bypass an existing deliverability pause', function () {
    app(EmailDeliverabilityGuard::class)->pause(EmailDeliverabilityGuard::REASON_MANUAL);

    $this->artisan('email:bootstrap', ['--activate' => true])->assertFailed();

    expect(EmailTemplate::count())->toBe(0)
        ->and(Setting::get(SettingsKey::EMAIL_DELIVERABILITY_PAUSE))->not->toBeNull();
});

it('refuses a production activation with a log-only transport', function () {
    app()->instance('env', 'production');
    config()->set('mail.default', 'log');

    $this->artisan('email:bootstrap', ['--activate' => true])->assertFailed();

    expect(EmailTemplate::count())->toBe(0);
});

it('installs and activates every shipped template and journey without sending anything', function () {
    $this->artisan('email:bootstrap', ['--activate' => true])->assertSuccessful();

    $templates = shippedTemplateCount();
    $journeys = shippedJourneyCount();

    expect(EmailTemplate::where('status', 'active')->count())->toBe($templates)
        ->and(EmailAutomation::where('status', 'active')->count())->toBe($journeys)
        ->and(EmailAutomationRun::count())->toBe(0)
        ->and(EmailMessage::count())->toBe(0)
        ->and(EmailBroadcast::count())->toBe(0);

    $activation = Setting::get(SettingsKey::EMAIL_SYSTEM_ACTIVATION);
    expect($activation['automations_activated'])->toHaveCount($journeys)
        ->and($activation['templates_activated'])->toHaveCount($templates);
    Mail::assertNothingSent();
});

it('leaves a journey that ships paused switched off', function () {
    $this->artisan('email:bootstrap', ['--activate' => true])->assertSuccessful();

    $paused = EmailAutomation::where('status', 'paused')->pluck('key');

    expect($paused)->toHaveCount(shippedJourneyCount(dormant: true))
        ->and(EmailAutomation::whereIn('key', $paused)->where('status', 'active')->count())->toBe(0);
});

it('initializes safely when the production ledger already contains delivered mail', function () {
    EmailMessage::factory()->delivered()->count(13)->create();

    $this->artisan('email:bootstrap', ['--activate' => true])->assertSuccessful();

    expect(EmailAutomation::where('status', 'active')->count())->toBe(shippedJourneyCount())
        ->and(app(EmailDeliverabilityGuard::class)->snapshot()['attempted'])->toBe(13)
        ->and(Setting::get(SettingsKey::EMAIL_SYSTEM_ACTIVATION))->not->toBeNull();
    Mail::assertNothingSent();
});

it('initializes with a populated healthy email ledger without replaying messages', function () {
    EmailMessage::factory()->delivered()->count(99)->create();
    EmailMessage::factory()->bounced()->create();

    $this->artisan('email:bootstrap', ['--activate' => true])->assertSuccessful();

    expect(Setting::get(SettingsKey::EMAIL_SYSTEM_ACTIVATION))->not->toBeNull()
        ->and(Setting::get(SettingsKey::EMAIL_DELIVERABILITY_PAUSE))->toBeNull()
        ->and(EmailTemplate::where('status', 'active')->count())->toBe(shippedTemplateCount())
        ->and(EmailAutomation::where('status', 'active')->count())->toBe(shippedJourneyCount())
        ->and(EmailMessage::count())->toBe(100)
        ->and(EmailAutomationRun::count())->toBe(0);
    Mail::assertNothingSent();
});

it('refuses activation when the existing ledger breaches a safety threshold', function (string $status, string $reason) {
    EmailMessage::factory()->delivered()->count(95)->create();
    EmailMessage::factory()->count(5)->create(['status' => $status]);

    $this->artisan('email:bootstrap', ['--activate' => true])
        ->expectsOutputToContain('Sending is paused by the deliverability guard')
        ->assertFailed();

    expect(Setting::get(SettingsKey::EMAIL_SYSTEM_ACTIVATION))->toBeNull()
        ->and(Setting::get(SettingsKey::EMAIL_DELIVERABILITY_PAUSE)['reason'])->toBe($reason)
        ->and(EmailTemplate::count())->toBe(0)
        ->and(EmailAutomation::count())->toBe(0)
        ->and(EmailMessage::count())->toBe(100);
    Mail::assertNothingSent();
})->with([
    'bounces' => [EmailMessage::STATUS_BOUNCED, EmailDeliverabilityGuard::REASON_BOUNCE_RATE],
    'complaints' => [EmailMessage::STATUS_COMPLAINED, EmailDeliverabilityGuard::REASON_COMPLAINT_RATE],
]);

it('makes later boots a no-op even after clearing the application cache', function () {
    $this->artisan('email:bootstrap', ['--activate' => true])->assertSuccessful();
    $activation = Setting::get(SettingsKey::EMAIL_SYSTEM_ACTIVATION);
    $template = EmailTemplate::where('key', 'lifecycle.user-registered')->firstOrFail();
    $content = $template->content;
    $content['he']['subject'] = 'Admin edited subject';
    $template->update(['content' => $content, 'status' => EmailTemplate::STATUS_ARCHIVED]);
    $journey = EmailAutomation::where('key', 'onboarding.welcome')->firstOrFail();
    $journey->update(['status' => EmailAutomation::STATUS_PAUSED]);
    $stepIds = $journey->steps()->pluck('id')->all();
    Cache::flush();

    $this->artisan('email:bootstrap', ['--activate' => true])
        ->expectsOutputToContain('already initialized')
        ->assertSuccessful();

    expect($template->fresh()->content)->toBe($content)
        ->and($template->fresh()->status)->toBe(EmailTemplate::STATUS_ARCHIVED)
        ->and($template->versions()->count())->toBe(0)
        ->and($journey->fresh()->status)->toBe(EmailAutomation::STATUS_PAUSED)
        ->and($journey->steps()->pluck('id')->all())->toBe($stepIds)
        ->and(Setting::get(SettingsKey::EMAIL_SYSTEM_ACTIVATION))->toBe($activation);
});

it('does not make a runtime kill switch prevent a previously initialized instance from booting', function () {
    $this->artisan('email:bootstrap', ['--activate' => true])->assertSuccessful();
    config()->set('email.automations.enabled', false);

    $this->artisan('email:bootstrap', ['--activate' => true])->assertSuccessful();

    expect(config('email.automations.enabled'))->toBeFalse();
});

it('activates an existing shadow import without replacing its steps or template content', function () {
    $this->artisan('email:templates:import')->assertSuccessful();
    $this->artisan('email:automations:import')->assertSuccessful();
    $template = EmailTemplate::where('key', 'lifecycle.user-registered')->firstOrFail();
    $content = $template->content;
    $content['he']['subject'] = 'Reviewed welcome subject';
    $template->update(['content' => $content]);
    $stepIds = EmailAutomation::where('key', 'onboarding.welcome')->firstOrFail()->steps()->pluck('id')->all();

    $this->artisan('email:bootstrap', ['--activate' => true])->assertSuccessful();

    expect($template->fresh()->content)->toBe($content)
        ->and($template->versions()->count())->toBe(0)
        ->and(EmailAutomation::where('status', 'active')->count())->toBe(shippedJourneyCount())
        ->and(EmailAutomation::where('key', 'onboarding.welcome')->firstOrFail()->steps()->pluck('id')->all())->toBe($stepIds);
});

it('preserves paused customized and deleted journeys during the first activation', function () {
    $this->artisan('email:templates:import')->assertSuccessful();
    $this->artisan('email:automations:import')->assertSuccessful();
    $paused = EmailAutomation::where('key', 'onboarding.welcome')->firstOrFail();
    $paused->update(['status' => EmailAutomation::STATUS_PAUSED]);
    $customized = EmailAutomation::where('key', 'onboarding.no-form-nudge')->firstOrFail();
    $customized->update(['customized_at' => now(), 'name' => 'Operator journey']);
    $deleted = EmailAutomation::where('key', 'onboarding.verify-nudge')->firstOrFail();
    $deleted->delete();

    $this->artisan('email:bootstrap', ['--activate' => true])->assertSuccessful();

    expect($paused->fresh()->status)->toBe(EmailAutomation::STATUS_PAUSED)
        ->and($customized->fresh()->status)->toBe(EmailAutomation::STATUS_SHADOW)
        ->and($customized->fresh()->name)->toBe('Operator journey')
        ->and($deleted->fresh()->trashed())->toBeTrue()
        ->and(Setting::get(SettingsKey::EMAIL_SYSTEM_ACTIVATION)['skipped'])
        // The three touched above, plus whatever ships dormant and is skipped
        // for the same reason on every activation.
        ->toHaveCount(3 + shippedJourneyCount(dormant: true));
});

it('does not restore archived templates or activate their dependent journeys', function () {
    $this->artisan('email:templates:import')->assertSuccessful();
    $template = EmailTemplate::where('key', 'lifecycle.user-registered')->firstOrFail();
    $template->update(['status' => EmailTemplate::STATUS_ARCHIVED]);

    $this->artisan('email:bootstrap', ['--activate' => true])->assertSuccessful();

    expect($template->fresh()->status)->toBe(EmailTemplate::STATUS_ARCHIVED)
        ->and(EmailAutomation::where('key', 'onboarding.welcome')->firstOrFail()->status)->toBe(EmailAutomation::STATUS_SHADOW);
});

it('fails a missing dependency without restoring a soft-deleted template', function () {
    $this->artisan('email:templates:import')->assertSuccessful();
    $template = EmailTemplate::where('key', 'lifecycle.user-registered')->firstOrFail();
    $template->delete();

    $this->artisan('email:bootstrap', ['--activate' => true])->assertFailed();

    expect($template->fresh()->trashed())->toBeTrue()
        ->and($template->versions()->count())->toBe(0)
        ->and(EmailAutomation::count())->toBe(0)
        ->and(Setting::get(SettingsKey::EMAIL_SYSTEM_ACTIVATION))->toBeNull();
});

it('rolls back the whole activation when an existing template is invalid', function () {
    $this->artisan('email:templates:import')->assertSuccessful();
    $template = EmailTemplate::where('key', 'lifecycle.user-registered')->firstOrFail();
    $content = $template->content;
    $content['he']['subject'] = '{{ nonexistent.value }}';
    $template->update(['content' => $content]);

    $this->artisan('email:bootstrap', ['--activate' => true])->assertFailed();

    expect(EmailTemplate::where('status', 'active')->count())->toBe(0)
        ->and(EmailAutomation::count())->toBe(0)
        ->and($template->fresh()->content)->toBe($content)
        ->and(Setting::get(SettingsKey::EMAIL_SYSTEM_ACTIVATION))->toBeNull();
});

it('does not take over a custom journey using a shipped key', function () {
    EmailAutomation::factory()->create(['key' => 'onboarding.welcome', 'is_system' => false]);

    $this->artisan('email:bootstrap', ['--activate' => true])->assertFailed();

    expect(EmailTemplate::count())->toBe(0)
        ->and(EmailAutomation::count())->toBe(1)
        ->and(Setting::get(SettingsKey::EMAIL_SYSTEM_ACTIVATION))->toBeNull();
});

it('closes pending shadow runs without replay while leaving already-live runs alone', function () {
    $user = User::factory()->create();
    $this->artisan('email:templates:import', ['--activate' => true])->assertSuccessful();
    $this->artisan('email:automations:import')->assertSuccessful();
    $shadow = EmailAutomation::where('key', 'onboarding.welcome')->firstOrFail();
    $live = EmailAutomation::where('key', 'billing.past-due-immediate')->firstOrFail();
    $live->update(['status' => EmailAutomation::STATUS_ACTIVE]);

    $runs = [];
    foreach ([$shadow, $live] as $journey) {
        $runs[] = EmailAutomationRun::create([
            'email_automation_id' => $journey->id,
            'user_id' => $user->id,
            'email' => $user->email,
            'status' => EmailAutomationRun::STATUS_ACTIVE,
            'is_shadow' => ! $journey->sends(),
            'current_position' => 1,
            'next_run_at' => now()->addHour(),
            'dedupe_key' => 'bootstrap-test:'.$journey->key,
        ]);
    }

    $this->artisan('email:bootstrap', ['--activate' => true])->assertSuccessful();

    expect($runs[0]->fresh()->status)->toBe(EmailAutomationRun::STATUS_EXITED)
        ->and($runs[0]->fresh()->exit_reason)->toBe('activation_without_replay')
        ->and($runs[1]->fresh()->status)->toBe(EmailAutomationRun::STATUS_ACTIVE)
        ->and(Setting::get(SettingsKey::EMAIL_SYSTEM_ACTIVATION)['shadow_runs_closed'])->toBe(1);
    Mail::assertNothingSent();
});

it('sends a welcome for a new registration after activation', function () {
    $this->artisan('email:bootstrap', ['--activate' => true])->assertSuccessful();

    $user = User::factory()->create();

    Mail::assertSent(RenderedTemplateMail::class, fn ($mail) => $mail->hasTo($user->email)
        && $mail->template->key === 'lifecycle.user-registered');
});

it('still honors an unsubscribe after activation', function () {
    app(EmailConsentService::class)->suppress('unsubscribed@example.test', 'optional', 'unsubscribe');
    $this->artisan('email:bootstrap', ['--activate' => true])->assertSuccessful();

    User::factory()->create(['email' => 'unsubscribed@example.test']);

    Mail::assertNothingSent();
});
