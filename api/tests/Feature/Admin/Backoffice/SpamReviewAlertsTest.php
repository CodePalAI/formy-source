<?php

namespace Tests\Feature\Admin\Backoffice;

use App\Enums\SettingsKey;
use App\Jobs\Admin\SendAdminAlert;
use App\Models\AdminAlert;
use App\Models\AdminAlertDelivery;
use App\Models\AdminAuditLog;
use App\Models\Forms\Form;
use App\Models\Integration\FormIntegration;
use App\Models\Setting;
use App\Models\User;
use App\Service\Admin\AdminAlertService;
use App\Service\Forms\FormSpamService;
use App\Service\Integrations\EmailIntegrationSpamService;
use App\Service\Moderation\SpamReviewAlerts;
use Illuminate\Support\Facades\Config;
use Illuminate\Support\Facades\Queue;

/**
 * "Review needed" spam alerts are behind an admin switch that starts off.
 * Abuse alerts are not: they reach the queue and the operators either way.
 */
function spamReviewAdmin(): User
{
    Config::set('opnform.admin_emails', ['review-admin@example.com']);
    Config::set('opnform.moderator_emails', ['review-admin@example.com']);

    return User::factory()->create(['email' => 'review-admin@example.com', 'name' => 'Review Admin']);
}

/**
 * @return array{0: Form, 1: User}
 */
function spamReviewSubject(): array
{
    $creator = User::factory()->create(['email' => 'new-creator@example.test']);
    $workspace = createUserWorkspace($creator);
    $form = createForm($creator, $workspace, ['title' => 'Please sign in to continue']);

    return [$form->fresh(), $creator];
}

/**
 * Switched on only once the fixtures exist, so saving them never reaches the
 * real detector; the services under test answer with a canned verdict.
 */
function armSpamChecks(): void
{
    Config::set('services.openai.api_key', 'sk-test-not-a-real-key');
    Config::set('spam.enabled', true);
    Config::set('spam.keywords', ['sign in']);
    Config::set('spam.random_check_percentage', 0);
    Config::set('opnform.admin_emails', ['ops@example.test']);
    Config::set('formy.moderation.recipient', null);
}

function formSpamServiceAnswering(array $verdict): FormSpamService
{
    return new class (app(AdminAlertService::class), $verdict) extends FormSpamService {
        public function __construct(AdminAlertService $alerts, private array $verdict)
        {
            parent::__construct($alerts);
        }

        protected function analyze(Form $form): array
        {
            return $this->verdict;
        }
    };
}

function emailSpamServiceAnswering(array $verdict): EmailIntegrationSpamService
{
    return new class (app(AdminAlertService::class), $verdict) extends EmailIntegrationSpamService {
        public function __construct(AdminAlertService $alerts, private array $verdict)
        {
            parent::__construct($alerts);
        }

        protected function analyze(Form $form, FormIntegration $integration): array
        {
            return $this->verdict;
        }
    };
}

function selfAddressedIntegration(Form $form, User $creator): FormIntegration
{
    return FormIntegration::create([
        'form_id' => $form->id,
        'integration_id' => 'email',
        'status' => FormIntegration::STATUS_ACTIVE,
        'data' => [
            'send_to' => $creator->email,
            'subject' => 'Secure sign in required',
            'email_content' => 'Please sign in to continue.',
        ],
    ]);
}

const REVIEW_VERDICT = ['is_spam' => false, 'needs_admin_review' => true, 'reason' => 'Looks like a contract, unsure.'];
const ABUSE_VERDICT = ['is_spam' => true, 'needs_admin_review' => true, 'reason' => 'Harvests bank passwords.'];

beforeEach(function () {
    Queue::fake([SendAdminAlert::class]);
});

it('starts off, with the off record stored by the migration', function () {
    expect(app(SpamReviewAlerts::class)->enabled())->toBeFalse()
        ->and(Setting::get(SettingsKey::SPAM_REVIEW_ALERTS))->toMatchArray(['enabled' => false]);
});

it('treats a missing or malformed record as off', function () {
    Setting::forget(SettingsKey::SPAM_REVIEW_ALERTS);
    app(SpamReviewAlerts::class)->flush();
    expect(app(SpamReviewAlerts::class)->enabled())->toBeFalse();

    Setting::set(SettingsKey::SPAM_REVIEW_ALERTS, ['enabled' => 'yes']);
    app(SpamReviewAlerts::class)->flush();
    expect(app(SpamReviewAlerts::class)->enabled())->toBeFalse();
});

it('raises no alert and sends no email for a review verdict while off', function () {
    [$form] = spamReviewSubject();
    armSpamChecks();

    formSpamServiceAnswering(REVIEW_VERDICT)->checkForm($form);

    expect(AdminAlert::count())->toBe(0)
        ->and(AdminAlertDelivery::count())->toBe(0);
    Queue::assertNotPushed(SendAdminAlert::class);
});

it('raises a warning alert and emails the operators for a review verdict while on', function () {
    [$form, $creator] = spamReviewSubject();
    armSpamChecks();
    app(SpamReviewAlerts::class)->update(true);

    formSpamServiceAnswering(REVIEW_VERDICT)->checkForm($form);

    $alert = AdminAlert::sole();
    expect($alert->type)->toBe(AdminAlert::TYPE_SPAM_FORM)
        ->and($alert->severity)->toBe(AdminAlert::SEVERITY_WARNING)
        ->and($alert->user_id)->toBe($creator->id)
        ->and($alert->reason)->toBe(REVIEW_VERDICT['reason'])
        ->and(AdminAlertDelivery::count())->toBe(1);
    Queue::assertPushed(SendAdminAlert::class);
});

it('still raises a critical alert for an abuse verdict while off', function () {
    [$form] = spamReviewSubject();
    armSpamChecks();

    formSpamServiceAnswering(ABUSE_VERDICT)->checkForm($form);

    expect(AdminAlert::sole()->severity)->toBe(AdminAlert::SEVERITY_CRITICAL)
        ->and(AdminAlertDelivery::count())->toBe(1);
    Queue::assertPushed(SendAdminAlert::class);
});

it('applies the same switch to email integration review verdicts', function () {
    [$form, $creator] = spamReviewSubject();
    $integration = selfAddressedIntegration($form, $creator);
    armSpamChecks();

    emailSpamServiceAnswering(REVIEW_VERDICT)->checkForSpam($form, $integration);
    expect(AdminAlert::count())->toBe(0)
        ->and(AdminAlertDelivery::count())->toBe(0);

    app(SpamReviewAlerts::class)->update(true);
    emailSpamServiceAnswering(REVIEW_VERDICT)->checkForSpam($form, $integration);

    $alert = AdminAlert::sole();
    expect($alert->type)->toBe(AdminAlert::TYPE_SPAM_EMAIL_INTEGRATION)
        ->and($alert->severity)->toBe(AdminAlert::SEVERITY_WARNING)
        ->and(AdminAlertDelivery::count())->toBe(1);
});

it('still raises a critical alert for an email integration abuse verdict while off', function () {
    [$form, $creator] = spamReviewSubject();
    $integration = selfAddressedIntegration($form, $creator);
    armSpamChecks();

    emailSpamServiceAnswering(ABUSE_VERDICT)->checkForSpam($form, $integration);

    $alert = AdminAlert::sole();
    expect($alert->type)->toBe(AdminAlert::TYPE_SPAM_EMAIL_INTEGRATION)
        ->and($alert->severity)->toBe(AdminAlert::SEVERITY_CRITICAL)
        ->and(AdminAlertDelivery::count())->toBe(1);
});

it('keeps the switch admin-only', function () {
    $stranger = User::factory()->create();

    $this->getJson('/admin/alerts/review-settings')->assertStatus(401);
    $this->actingAs($stranger)->getJson('/admin/alerts/review-settings')->assertStatus(403);
    $this->actingAs($stranger)->putJson('/admin/alerts/review-settings', ['enabled' => true])->assertStatus(403);

    expect(app(SpamReviewAlerts::class)->enabled())->toBeFalse();
});

it('lets an admin read and flip the switch, and audits each change', function () {
    $admin = spamReviewAdmin();

    $this->actingAs($admin)->getJson('/admin/alerts/review-settings')
        ->assertOk()
        ->assertJsonPath('data.enabled', false);

    $this->actingAs($admin)->putJson('/admin/alerts/review-settings', ['enabled' => true])
        ->assertOk()
        ->assertJsonPath('data.enabled', true)
        ->assertJsonPath('data.set_by_id', $admin->id)
        ->assertJsonPath('data.set_by_name', 'Review Admin');

    expect(app(SpamReviewAlerts::class)->enabled())->toBeTrue();

    $this->actingAs($admin)->putJson('/admin/alerts/review-settings', ['enabled' => false])
        ->assertOk()
        ->assertJsonPath('data.enabled', false);

    expect(app(SpamReviewAlerts::class)->enabled())->toBeFalse()
        ->and(AdminAuditLog::where('action', 'admin.spam_review_alerts_updated')->count())->toBe(2);
});

it('rejects a request without a boolean', function () {
    $admin = spamReviewAdmin();

    $this->actingAs($admin)->putJson('/admin/alerts/review-settings', [])
        ->assertStatus(422);
    $this->actingAs($admin)->putJson('/admin/alerts/review-settings', ['enabled' => 'sometimes'])
        ->assertStatus(422);
});
