<?php

use App\Events\Forms\FormSubmitted;
use App\Listeners\Forms\NotifyFormSubmission;
use App\Mail\Forms\SignerIdentityCodeMail;
use App\Models\Enterprise\EnterpriseContract;
use App\Models\Enterprise\EnterpriseUsageLedgerEntry;
use App\Models\Integration\FormIntegration;
use App\Models\Messaging\MessagingDelivery;
use App\Models\Workspace;
use App\Service\AI\FormChat\ProductAvailability;
use App\Service\AI\FormChat\ProductKnowledge;
use App\Service\AI\Prompts\Form\GeneratedFormCapabilities;
use App\Service\Enterprise\EnterpriseContractLifecycle;
use App\Service\Enterprise\EnterpriseContracts;
use App\Service\Enterprise\EnterpriseMessagingQuota;
use App\Service\Plans\PlanPolicy;
use App\Services\Messaging\Contracts\MessagingProvider;
use App\Services\Messaging\MessageDispatcher;
use App\Services\Messaging\MessageResult;
use App\Services\Messaging\OutboundMessage;
use App\Services\Messaging\PhoneNumber;
use App\Services\Messaging\RecipientConsent;
use App\Services\Signature\SignerIdentityVerifier;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Queue;
use Tests\Support\EnterpriseFixtures;

beforeEach(function () {
    config([
        'feature-flags.enabled' => true,
        'formy.pricing_enabled' => true,
        'messaging.abuse.max_messages_per_workspace_per_hour' => 0,
        'messaging.driver' => 'twilio',
        'messaging.channels.sms.driver' => null,
        'messaging.channels.whatsapp.driver' => null,
        'messaging.twilio.account_sid' => 'AC'.str_repeat('1', 32),
        'messaging.twilio.auth_token' => 'NOT_A_REAL_TOKEN',
        'messaging.twilio.sms_from' => '+15551111111',
        'messaging.twilio.whatsapp_from' => '+15551111111',
        'messaging.twilio.whatsapp_otp_template_sid' => 'HX'.str_repeat('1', 32),
    ]);
    Mail::fake();
    Queue::fake();
    Http::preventStrayRequests();
    Http::fake(['api.twilio.com/*' => Http::response(['sid' => 'SM'.str_repeat('1', 32)], 201)]);
    $this->owner = $this->createProUser();
    $this->workspace = $this->createUserWorkspace($this->owner);
    $this->form = $this->createForm($this->owner, $this->workspace);
});

function excludedMessagingContract(Workspace $workspace, array $attributes = []): EnterpriseContract
{
    $customer = EnterpriseFixtures::customer();
    $contract = app(EnterpriseContractLifecycle::class)->draft($customer, $attributes + [
        'features' => ['sms' => false, 'whatsapp' => false],
        // A positive allowance proves exclusion is not merely quota exhaustion.
        'quotas' => ['messages' => 100],
    ]);
    // Model an active new-style term; provisioning readiness has its own suite.
    $contract->forceFill([
        'status' => EnterpriseContract::STATUS_ACTIVE,
        'readiness_version' => $attributes['readiness_version'] ?? EnterpriseContract::READINESS_VERSION,
        'features' => $attributes['features'] ?? ['sms' => false, 'whatsapp' => false],
        'starts_at' => now()->subDays(10),
        'ends_at' => now()->addYear(),
        'activated_at' => now()->subDays(10),
    ])->save();
    EnterpriseFixtures::link($customer, $workspace);
    $workspace->flush();

    return $contract;
}

function excludedMessagingMessage(string $channel): OutboundMessage
{
    return new OutboundMessage(
        to: PhoneNumber::parse('0522345678'),
        channel: $channel,
        body: 'A document awaits your signature.',
    );
}

it('refuses explicitly excluded channels before any provider call or quota charge', function (string $providerName, string $channel) {
    excludedMessagingContract($this->workspace);
    config([
        'messaging.channels.sms.all_workspaces' => true,
        'messaging.pilot_workspace_ids' => [$this->workspace->id],
    ]);
    app(RecipientConsent::class)->grant($this->workspace->id, PhoneNumber::parse('0522345678'), $channel, 'Test permission');
    $provider = new class ($providerName) implements MessagingProvider {
        public int $calls = 0;

        public function __construct(private readonly string $providerName)
        {
        }

        public function name(): string
        {
            return $this->providerName;
        }

        public function supports(string $channel): bool
        {
            return true;
        }

        public function send(OutboundMessage $message): MessageResult
        {
            $this->calls++;

            return MessageResult::sent($this->name(), 'unexpected');
        }
    };
    $dispatcher = new MessageDispatcher($provider);
    $message = excludedMessagingMessage($channel);
    $result = $dispatcher->send($message, $this->workspace->id);

    expect($result->accepted)->toBeFalse()
        ->and($result->errorCode)->toBe('channel_unavailable')
        ->and($result->retryable)->toBeFalse()
        ->and($dispatcher->canDeliver($channel, $this->workspace->id))->toBeFalse()
        ->and(app(RecipientConsent::class)->blockedReason($message, $this->workspace->id))->toBe('channel_unavailable')
        ->and(app(RecipientConsent::class)->rolloutConfigured($channel, $this->workspace->id))->toBeFalse()
        ->and($provider->calls)->toBe(0)
        ->and(EnterpriseUsageLedgerEntry::count())->toBe(0)
        ->and(MessagingDelivery::count())->toBe(0);
})->with(['twilio', 'green_api', 'micropay', 'meta_cloud', 'log'])->with(['sms', 'whatsapp']);

it('projects contract exclusions into workspace capabilities and AI authoring despite an open rollout', function () {
    excludedMessagingContract($this->workspace);
    $this->actingAs($this->owner);
    $availability = ProductAvailability::forWorkspace($this->workspace);
    $features = GeneratedFormCapabilities::forWorkspace($this->workspace);
    $params = [
        GeneratedFormCapabilities::PARAM_KEY => $features,
        ProductAvailability::PARAM_KEY => $availability,
    ];
    $listed = collect($this->getJson(route('open.workspaces.index'))->assertOk()->json())->firstWhere('id', $this->workspace->id);

    expect(MessageDispatcher::make()->canDeliver('sms'))->toBeTrue()
        ->and(MessageDispatcher::make()->canDeliver('whatsapp'))->toBeTrue()
        ->and($listed['enterprise']['channels'])->toBe(['sms' => false, 'whatsapp' => false])
        ->and($listed['features']['phone_delivery'])->toBeFalse()
        ->and(PlanPolicy::workspaceHasFeature($this->workspace, 'phone_delivery'))->toBeFalse()
        ->and($features['phone_delivery'])->toBeFalse()
        ->and(ProductKnowledge::holds(['feature' => 'phone_delivery'], $params))->toBeFalse()
        ->and(ProductKnowledge::holds(['deployment' => 'sms'], $params))->toBeFalse()
        ->and(ProductKnowledge::holds(['deployment' => 'whatsapp'], $params))->toBeFalse()
        ->and(PlanPolicy::reserveMessagingCreditWithReceipt($this->workspace)->allowed)->toBeFalse()
        ->and(PlanPolicy::workspaceHasFeature($this->workspace, 'bulk_send'))->toBeTrue();
    Http::assertNothingSent();
});

it('keeps explicitly purchased channels and absent legacy values working', function (array $features) {
    excludedMessagingContract($this->workspace, ['features' => $features]);
    $dispatcher = MessageDispatcher::make();

    foreach (['sms', 'whatsapp'] as $channel) {
        expect(app(EnterpriseContracts::class)->excludesChannel($this->workspace, $channel))->toBeFalse()
            ->and($dispatcher->canDeliver($channel, $this->workspace->id))->toBeTrue()
            ->and($dispatcher->send(excludedMessagingMessage($channel), $this->workspace->id)->accepted)->toBeTrue();
    }
    expect(PlanPolicy::workspaceHasFeature($this->workspace, 'phone_delivery'))->toBeTrue()
        ->and(EnterpriseUsageLedgerEntry::where('metric', 'messages')->sum('units'))->toEqual(2);
    Http::assertSentCount(2);
})->with([
    'purchased' => [['sms' => true, 'whatsapp' => true]],
    'legacy missing' => [[]],
    'legacy null' => [['sms' => null, 'whatsapp' => null]],
]);

it('does not turn legacy false channel values into a new rollout denial', function () {
    $contract = excludedMessagingContract($this->workspace);
    $contract->forceFill(['readiness_version' => null])->save();
    app(EnterpriseContracts::class)->forgetAll();
    $this->workspace->flush();
    config([
        'messaging.channels.sms.all_workspaces' => true,
        'messaging.pilot_workspace_ids' => [$this->workspace->id],
    ]);
    $dispatcher = MessageDispatcher::make();
    foreach (['sms', 'whatsapp'] as $channel) {
        expect(app(EnterpriseContracts::class)->excludesChannel($this->workspace, $channel))->toBeFalse()
            ->and(app(RecipientConsent::class)->rolloutConfigured($channel, $this->workspace->id))->toBeTrue()
            ->and($dispatcher->send(excludedMessagingMessage($channel), $this->workspace->id)->accepted)->toBeTrue();
    }
    expect(PlanPolicy::workspaceHasFeature($this->workspace, 'phone_delivery'))->toBeTrue()
        ->and(EnterpriseUsageLedgerEntry::where('metric', 'messages')->sum('units'))->toEqual(2);
    Http::assertSentCount(2);
});

it('excludes only the named channel without removing another purchased channel', function (string $excluded, string $purchased) {
    excludedMessagingContract($this->workspace, ['features' => [$excluded => false, $purchased => true]]);
    $dispatcher = MessageDispatcher::make();

    expect(PlanPolicy::workspaceHasFeature($this->workspace, 'phone_delivery'))->toBeTrue()
        ->and(PlanPolicy::reserveMessagingCreditWithReceipt($this->workspace, ['channel' => $excluded])->allowed)->toBeFalse()
        ->and($dispatcher->send(excludedMessagingMessage($excluded), $this->workspace->id)->accepted)->toBeFalse()
        ->and($dispatcher->send(excludedMessagingMessage($purchased), $this->workspace->id)->accepted)->toBeTrue()
        ->and(ProductAvailability::forWorkspace($this->workspace)[$excluded])->toBeFalse()
        ->and(ProductAvailability::forWorkspace($this->workspace)[$purchased])->toBeTrue();
    Http::assertSentCount(1);
})->with([['sms', 'whatsapp'], ['whatsapp', 'sms']]);

it('keeps a zero messages quota metered rather than treating it as unlimited', function () {
    $contract = excludedMessagingContract($this->workspace, [
        'features' => ['sms' => true, 'whatsapp' => true],
        'quotas' => ['messages' => 0],
    ]);
    $quota = app(EnterpriseMessagingQuota::class);

    expect($contract->quota('messages'))->toBe(0)
        ->and($quota->contractFor($this->workspace)?->id)->toBe($contract->id)
        ->and($quota->snapshot($contract)['limit'])->toBe(0)
        ->and($quota->snapshot($contract)['remaining'])->toBe(0)
        ->and(MessageDispatcher::make()->send(excludedMessagingMessage('sms'), $this->workspace->id)->errorCode)->toBe('quota_exceeded');
    Http::assertNothingSent();
});

it('sends a signer OTP by email when the selected phone channel is excluded', function (string $channel) {
    excludedMessagingContract($this->workspace);

    $result = app(SignerIdentityVerifier::class)->requestCode($this->form, 'signer@example.test', $channel, '0522345678');

    expect($result['channel'])->toBe(SignerIdentityVerifier::DELIVERY_EMAIL);
    Mail::assertSent(SignerIdentityCodeMail::class, fn ($mail) => $mail->hasTo('signer@example.test'));
    Http::assertNothingSent();
})->with(['sms', 'whatsapp']);

it('rejects SMS integration authoring and skips saved notifications even if WhatsApp was purchased', function () {
    excludedMessagingContract($this->workspace, ['features' => ['sms' => false, 'whatsapp' => true]]);
    $this->actingAs($this->owner, 'api');
    $payload = [
        'integration_id' => 'sms', 'status' => 'active', 'logic' => null,
        'data' => [
            'recipient_mode' => 'fixed', 'recipients' => ['0522345678'],
            'fixed_consent_confirmed' => true, 'message' => 'A response was received.',
        ],
    ];
    $this->postJson(route('open.forms.integrations.create', $this->form), $payload)->assertForbidden();
    $integration = FormIntegration::create(array_replace($payload, ['form_id' => $this->form->id, 'logic' => []]));
    $this->putJson(route('open.forms.integrations.update', [$this->form, $integration->id]), $payload)->assertForbidden();
    $this->putJson(route('open.forms.integrations.status', [$this->form, $integration->id]), ['status' => 'active'])->assertForbidden();
    $submission = $this->form->submissions()->create(['status' => 'completed', 'data' => ['name' => 'Dana']]);
    $event = new FormSubmitted($this->form, [...$submission->data, 'submission_id' => $submission->id]);
    DB::transaction(fn () => NotifyFormSubmission::getIntegrationHandler($event, $integration)->run());

    expect($integration->events()->first()->data->reason)->toBe('sms_unavailable');
    $this->putJson(route('open.forms.integrations.status', [$this->form, $integration->id]), ['status' => 'inactive'])->assertSuccessful();
    Http::assertNothingSent();
});

it('does not carry an exclusion past the contract term and grace', function () {
    $contract = excludedMessagingContract($this->workspace);
    $this->travelTo($contract->ends_at->addDays($contract->grace_days)->subSecond());
    expect(MessageDispatcher::make()->canDeliver('sms', $this->workspace->id))->toBeFalse();

    $this->travelTo($contract->ends_at->addDays($contract->grace_days)->addSecond());
    expect(MessageDispatcher::make()->canDeliver('sms', $this->workspace->id))->toBeTrue();
});
