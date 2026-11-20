<?php

use App\Models\Fireberry\FireberryIdentity;
use App\Models\Fireberry\FireberryTemplate;
use App\Models\Forms\FillLink;
use App\Models\Partners\PartnerConnection;
use App\Models\Partners\PartnerTrial;
use App\Service\Fireberry\Auth\FireberrySessionTokens;
use App\Service\Fireberry\Billing\FireberryEntitlement;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Mail;

/*
|--------------------------------------------------------------------------
| SMS from a Fireberry card, only where Formy can deliver it
|--------------------------------------------------------------------------
|
| A send from a CRM card records no per-recipient consent yet, so through a
| managed provider (Micropay) every SMS would be refused. Where SMS cannot be
| delivered, the components neither offer it nor mention the trial's SMS, and
| the server refuses an SMS send before it creates a link or starts the
| trial. The trial's SMS allowance is spent only while the trial supplies the
| plan.
|
*/

const SMS_ORIGIN = 'https://1-44444444-5555-6666-7777-888888888888.apps.fireberry.com';
const SMS_ORG = '6faa241f-590b-47d8-bff9-9f61076c8ee2';
const SMS_RECORD = '9b48a43f-1597-430e-a61d-f5a5921b376e';

beforeEach(function () {
    config([
        'fireberry.enabled' => true,
        'fireberry.org_allowlist' => [],
        'fireberry.component_origins' => [SMS_ORIGIN],
        'app.front_url' => 'https://formy.co.il',
        'formy.pricing_enabled' => true,
        'pdf.enabled' => false,
        'messaging.driver' => 'log',
    ]);
    Mail::fake();

    $this->owner = $this->createUser(['email' => 'owner@example.test', 'email_verified_at' => now()]);
    $this->workspace = $this->createUserWorkspace($this->owner);
    $this->connection = PartnerConnection::query()->create([
        'partner' => 'fireberry', 'external_org_id' => SMS_ORG, 'workspace_id' => $this->workspace->id,
        'owner_user_id' => $this->owner->id, 'status' => 'verified', 'verified_at' => now(),
        'first_seen_at' => now(), 'session_version' => 1, 'test_completions' => 0,
    ]);
    $this->identity = FireberryIdentity::query()->create([
        'partner_connection_id' => $this->connection->id, 'fireberry_user_id' => 'a6a54dd6-9cfe-4a3e-9135-a9ffc3a662f6',
        'email' => 'owner@example.test', 'full_name' => 'תומר גל', 'role' => 'owner', 'status' => 'active',
        'user_id' => $this->owner->id, 'verified_at' => now(), 'session_version' => 1,
    ]);
    $form = $this->createForm($this->owner, $this->workspace, [
        'visibility' => 'public', 'title' => 'השלמת פרטים',
        'properties' => [['id' => 'sms-name', 'type' => 'text', 'name' => 'שם מלא']],
    ]);
    $this->template = FireberryTemplate::query()->create([
        'partner_connection_id' => $this->connection->id, 'form_id' => $form->id, 'object_type' => 1,
        'starter_key' => 'details_consent', 'enabled' => true, 'position' => 0, 'mapping_health' => 'ok',
        'mapping' => ['version' => 1, 'entries' => [
            ['field' => 'sms-name', 'target' => 'self', 'fb_field' => 'accountname', 'fb_type' => 'text', 'fb_label' => 'שם לקוח', 'when_known' => 'confirm', 'write_back' => 'fill_empty', 'status' => 'ok'],
        ]],
    ]);
});

function smsSend(string $channel = 'sms')
{
    $token = FireberrySessionTokens::fromConfig()->mint(test()->identity->fresh(), test()->connection->fresh())['token'];

    return test()->withHeaders(['Origin' => SMS_ORIGIN, 'X-Formy-Fireberry' => '1', FireberrySessionTokens::HEADER => $token])
        ->postJson('/fireberry/v1/fill-links', [
            'template_id' => test()->template->id, 'object_type' => 1, 'record_id' => SMS_RECORD,
            'record_label' => 'שמרית נרקיס (דוגמה)', 'card' => ['self' => ['accountname' => 'שמרית נרקיס']],
            'channel' => $channel, 'recipient' => ['name' => 'שמרית נרקיס', 'phone' => '0546518740'],
        ]);
}

function smsTwilio(): void
{
    config([
        'messaging.driver' => 'twilio',
        'messaging.twilio.account_sid' => 'AC0123456789', 'messaging.twilio.auth_token' => 'secret', 'messaging.twilio.sms_from' => 'Formy',
    ]);
    Http::fake(['api.twilio.com/*' => Http::response(['sid' => 'SM0123456789'], 201)]);
}

function smsMicropay(): void
{
    config([
        'messaging.driver' => 'micropay',
        'messaging.channels.sms.enabled' => true,
        'messaging.channels.sms.all_workspaces' => true,
        'messaging.micropay.api_token' => 'secret', 'messaging.micropay.sender_approved' => true, 'messaging.micropay.sender' => 'Formy',
    ]);
}

it('neither offers nor mentions SMS where Formy cannot deliver one', function () {
    $bootstrap = fn () => $this->getJson('/fireberry/v1/bootstrap?org=' . SMS_ORG, ['Origin' => SMS_ORIGIN, 'X-Formy-Fireberry' => '1']);
    $offered = fn () => FireberryEntitlement::make()->summary($this->connection->fresh())['sms_available'];

    // No provider that can reach a phone.
    expect($offered())->toBeFalse();
    $bootstrap()->assertJsonPath('trial.sms', 0);

    // A managed provider needs a consent a CRM card send never records.
    smsMicropay();
    expect(\App\Services\Messaging\MessageDispatcher::make()->canDeliver('sms', $this->workspace->id))->toBeTrue()
        ->and($offered())->toBeFalse();
    $bootstrap()->assertJsonPath('trial.sms', 0);

    // A provider that delivers without one.
    smsTwilio();
    expect($offered())->toBeTrue();
    $bootstrap()->assertJsonPath('trial.sms', 20);
});

it('refuses an SMS it cannot deliver before it creates a link or starts the trial', function () {
    smsMicropay();

    smsSend()->assertStatus(422)->assertJsonPath('code', 'fireberry.send.sms_unavailable')
        ->assertJsonPath('entitlement.sms_available', false);

    expect(FillLink::query()->count())->toBe(0)
        ->and(PartnerTrial::query()->count())->toBe(0)
        ->and(FireberryEntitlement::make()->state($this->connection->fresh()))->toBe(FireberryEntitlement::PRE_TRIAL);
});

it('spends the trial\'s SMS only while the trial supplies the plan', function () {
    smsTwilio();

    smsSend()->assertCreated()->assertJsonPath('delivery.delivered', true)->assertJsonPath('entitlement.state', 'trial');
    expect(PartnerTrial::query()->sole()->sms_used)->toBe(1);

    // A teammate pays: the workspace runs on Basic, the trial no longer supplies it.
    $payer = $this->createUserOnTier('basic');
    $this->workspace->users()->attach($payer->id, ['role' => 'admin']);
    $this->workspace->refresh();
    expect(FireberryEntitlement::make()->state($this->connection->fresh()))->toBe(FireberryEntitlement::ACTIVE)
        ->and(PartnerTrial::query()->sole()->isRunning())->toBeTrue();

    smsSend()->assertCreated()->assertJsonPath('delivery.delivered', true);
    expect(PartnerTrial::query()->sole()->sms_used)->toBe(1);
    Http::assertSentCount(2);
});
