<?php

use App\Jobs\Enterprise\EvaluateEnterpriseAlerts;
use App\Mail\Forms\SignerIdentityCodeMail;
use App\Models\Enterprise\EnterpriseContract;
use App\Models\Enterprise\EnterpriseUsageCounter;
use App\Models\Enterprise\EnterpriseUsageLedgerEntry;
use App\Models\Forms\Form;
use App\Models\Forms\SigningReminderPublication;
use App\Models\Integration\FormIntegration;
use App\Models\User;
use App\Models\Workspace;
use App\Service\Enterprise\EnterpriseMessagingQuota;
use App\Service\Enterprise\EnterpriseQuota;
use App\Service\Plans\MessagingCreditReceipt;
use App\Service\Plans\PlanPolicy;
use App\Service\Plans\PlanUsageCounter;
use App\Services\BatchFill\BatchFillConsequences;
use App\Services\BatchFill\BatchFillMessageKinds;
use App\Services\Messaging\Contracts\MessagingProvider;
use App\Services\Messaging\MessageDispatcher;
use App\Services\Messaging\MessageResult;
use App\Services\Messaging\MetaTemplateFactory;
use App\Services\Messaging\OutboundMessage;
use App\Services\Messaging\PhoneNumber;
use App\Services\Messaging\RecipientConsent;
use App\Services\Signature\SignerIdentityVerifier;
use App\Services\Signing\SigningReminderPublisher;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Queue;
use Tests\Helpers\WhatsappWelcomeFixtures as Welcome;
use Tests\Support\EnterpriseFixtures;

/**
 * SMS and WhatsApp inside an enterprise contract. Every message a linked
 * workspace sends, reminders and one-time codes included, takes one unit from
 * the contract's yearly `messages` pool, shared by all its workspaces:
 *
 * - at the cap the phone channels stop and email, which is never counted,
 *   carries the message instead;
 * - the ledger records the channel, purpose and SMS segments of each message
 *   the dispatcher sends;
 * - a message the provider rejects goes back to the pool, through the v2
 *   receipt that carries its ledger key; v1 receipts written before contracts
 *   still parse and settle against the monthly counter they came from;
 * - the account welcome is a platform message and is never charged;
 * - the contract's `sms` and `whatsapp` features open the channels to its
 *   workspaces without the pilot list, under the installation's switches.
 *
 * A workspace no contract covers keeps its plan's monthly credits as before.
 */
beforeEach(function () {
    Mail::fake();
    Queue::fake([EvaluateEnterpriseAlerts::class]);
    // These tests exercise an explicitly purchased messaging pool, not the current quote defaults.
    config([
        'messaging.abuse.max_messages_per_workspace_per_hour' => 0,
        'enterprise.defaults.features.sms' => true,
        'enterprise.defaults.features.whatsapp' => true,
        'enterprise.defaults.quotas.messages' => 6000,
    ]);
});

function pooledMessagingContract(Workspace $workspace, array $attributes = []): EnterpriseContract
{
    $customer = EnterpriseFixtures::customer();
    $contract = EnterpriseFixtures::activeContract($customer, $attributes);
    EnterpriseFixtures::link($customer, $workspace);
    $workspace->flush();

    return $contract;
}

function pooledMessagingSpend(EnterpriseContract $contract, int $used): void
{
    $counter = app(EnterpriseQuota::class)->counter($contract, EnterpriseMessagingQuota::METRIC);

    DB::table('enterprise_usage_counters')->where('id', $counter->id)->update(['used' => $used]);
}

function pooledMessagingUsed(EnterpriseContract $contract): int
{
    return (int) (EnterpriseUsageCounter::query()
        ->where('enterprise_contract_id', $contract->id)
        ->where('metric', EnterpriseMessagingQuota::METRIC)
        ->value('used') ?? 0);
}

/**
 * @return list<array{0: string, 1: int, 2: string}>
 */
function pooledMessagingLedger(): array
{
    return EnterpriseUsageLedgerEntry::query()
        ->where('metric', EnterpriseMessagingQuota::METRIC)
        ->orderBy('id')
        ->get()
        ->map(fn (EnterpriseUsageLedgerEntry $entry) => [$entry->operation, $entry->units, $entry->status])
        ->all();
}

/**
 * A provider of no particular carrier: it keeps what it was handed, and
 * answers as `$answer` says (accepted by default).
 */
function pooledMessagingProvider(?Closure $answer = null): MessagingProvider
{
    return new class ($answer) implements MessagingProvider {
        /** @var list<OutboundMessage> */
        public array $sent = [];

        public function __construct(private ?Closure $answer)
        {
        }

        public function send(OutboundMessage $message): MessageResult
        {
            $this->sent[] = $message;

            return $this->answer === null
                ? MessageResult::sent($this->name(), 'pooled-' . count($this->sent))
                : ($this->answer)($message);
        }

        public function supports(string $channel): bool
        {
            return true;
        }

        public function name(): string
        {
            return 'pooled-fake';
        }
    };
}

function pooledMessagingMessage(
    string $channel = OutboundMessage::CHANNEL_SMS,
    string $body = 'מסמך ממתין לחתימתך ב-Formy.',
    string $purpose = OutboundMessage::PURPOSE_INVITATION,
): OutboundMessage {
    return new OutboundMessage(
        to: PhoneNumber::parse('0522345678'),
        channel: $channel,
        body: $body,
        purpose: $purpose,
    );
}

/**
 * Twilio, the installation-wide driver: not a managed provider, so no pilot
 * list or recipient consent stands between a workspace and the phone.
 */
function pooledMessagingTwilio(): void
{
    config([
        'feature-flags.enabled' => true,
        'messaging.driver' => 'twilio',
        'messaging.channels.sms.driver' => null,
        'messaging.channels.whatsapp.driver' => null,
        'messaging.twilio.account_sid' => 'ACtest',
        'messaging.twilio.auth_token' => 'test-token',
        'messaging.twilio.sms_from' => '+15551111111',
        'messaging.twilio.whatsapp_from' => '+15551111111',
        'messaging.twilio.whatsapp_otp_template_sid' => 'HXtest',
    ]);
    Http::preventStrayRequests();
    Http::fake(['https://api.twilio.com/*' => Http::response(['sid' => 'SMtest'], 201)]);
}

/**
 * Micropay for SMS and Meta for WhatsApp, both switched on, released to no
 * workspace: an empty pilot list and SMS not open to all workspaces.
 */
function pooledMessagingManaged(): void
{
    config([
        'messaging.driver' => 'log',
        'messaging.pilot_workspace_ids' => [],
        'messaging.channels.sms.driver' => 'micropay',
        'messaging.channels.sms.enabled' => true,
        'messaging.channels.sms.all_workspaces' => false,
        'messaging.channels.whatsapp.driver' => 'meta_cloud',
        'messaging.channels.whatsapp.enabled' => true,
        'messaging.micropay.api_token' => 'micropay-pooled-fixture',
        'messaging.micropay.sender' => '0533531067',
        'messaging.micropay.sender_approved' => true,
        'messaging.meta.access_token' => 'meta-pooled-fixture',
        'messaging.meta.app_secret' => 'meta-secret-fixture',
        'messaging.meta.verify_token' => 'meta-verify-fixture',
        'messaging.meta.app_id' => '123456',
        'messaging.meta.waba_id' => '223456',
        'messaging.meta.phone_number_id' => '323456',
        'messaging.meta.sender' => '+972533531067',
        'messaging.meta.sender_ready' => true,
        'messaging.meta.invitation_template' => 'formy_document_invitation',
        'messaging.meta.authentication_template' => 'formy_verification_code',
        'messaging.meta.template_language' => 'he',
        'messaging.meta.authentication_enabled' => false,
    ]);
    Http::preventStrayRequests();
    Http::fake([
        'www.micropay.co.il/*' => Http::response(['status' => 1, 'message' => 'OK', 'data' => ['taskId' => '987654']], 200),
        'graph.facebook.com/*' => Http::response(['messages' => [['id' => 'wamid.pooled-fixture']]], 200),
    ]);
}

function pooledMessagingInvitation(string $channel): OutboundMessage
{
    return new OutboundMessage(
        to: PhoneNumber::parse('0522345678'),
        channel: $channel,
        body: 'מסמך ממתין לחתימתך ב-Formy.',
        metaTemplate: $channel === OutboundMessage::CHANNEL_WHATSAPP
            ? MetaTemplateFactory::invitation([
                '1' => 'Recipient', '2' => 'Document', '3' => 'Formy', '4' => 'https://formy.co.il/signing/fixture',
            ], 'he')
            : null,
    );
}

function pooledMessagingConsent(Workspace $workspace, string ...$channels): void
{
    foreach ($channels as $channel) {
        app(RecipientConsent::class)->grant($workspace->id, PhoneNumber::parse('0522345678'), $channel, 'Recorded test permission');
    }
}

function pooledMessagingWelcome(User $user): OutboundMessage
{
    return new OutboundMessage(
        to: PhoneNumber::parse($user->phone),
        channel: OutboundMessage::CHANNEL_WHATSAPP,
        body: 'not sent by the Meta driver',
        context: ['user_id' => $user->id],
        metaTemplate: MetaTemplateFactory::accountWelcome(
            'נועה',
            'יוצרים טופס עם AI ומשנים אותו בשיחה',
            'https://formy.example.test/video/how-to/create-form-with-ai-portrait.42da57f3.mp4',
            'forms/create?utm_source=whatsapp&utm_medium=welcome&utm_campaign=general',
        ),
        purpose: OutboundMessage::PURPOSE_ACCOUNT_WELCOME,
    );
}

function pooledMessagingSmsIntegration(Form $form, array $recipients): FormIntegration
{
    return FormIntegration::create([
        'form_id' => $form->id,
        'integration_id' => 'sms',
        'status' => FormIntegration::STATUS_ACTIVE,
        'logic' => [],
        'data' => [
            'recipient_mode' => 'fixed',
            'recipients' => $recipients,
            'fixed_consent_confirmed' => true,
            'message' => 'Formy: התקבלה תשובה חדשה.',
        ],
    ]);
}

function pooledMessagingRefundReminder(SigningReminderPublication $publication): void
{
    (new ReflectionMethod(SigningReminderPublisher::class, 'refundOriginalCharge'))
        ->invoke(app(SigningReminderPublisher::class), $publication);
}

describe('the cap', function () {
    it('sends the 6,000th message by SMS and the signer’s 6,001st code by email', function () {
        pooledMessagingTwilio();
        // A Free owner: the phone channels come from the contract, not the plan.
        $owner = $this->createUser();
        $workspace = $this->createUserWorkspace($owner);
        $contract = pooledMessagingContract($workspace);
        $form = $this->createForm($owner, $workspace);
        pooledMessagingSpend($contract, 5999);
        $verifier = app(SignerIdentityVerifier::class);

        $last = $verifier->requestCode($form, 'first@example.test', OutboundMessage::CHANNEL_SMS, '+972522345678');
        $past = $verifier->requestCode($form, 'second@example.test', OutboundMessage::CHANNEL_SMS, '+972522345678');

        $entry = EnterpriseUsageLedgerEntry::query()->sole();

        expect($last['channel'])->toBe(OutboundMessage::CHANNEL_SMS)
            ->and($past['channel'])->toBe(SignerIdentityVerifier::DELIVERY_EMAIL)
            ->and(pooledMessagingUsed($contract))->toBe(6000)
            ->and(pooledMessagingLedger())->toBe([['sms', 1, 'charged']])
            ->and($entry->source_type)->toBe('message:signer_identity')
            ->and($entry->meta['channel'])->toBe('sms')
            ->and($entry->meta['purpose'])->toBe(OutboundMessage::PURPOSE_AUTHENTICATION)
            ->and($entry->meta['segments'])->toBeGreaterThanOrEqual(1);
        Http::assertSentCount(1);
        Mail::assertSent(SignerIdentityCodeMail::class, fn (SignerIdentityCodeMail $mail) => $mail->hasTo('second@example.test'));
        Mail::assertNotSent(SignerIdentityCodeMail::class, fn (SignerIdentityCodeMail $mail) => $mail->hasTo('first@example.test'));
    });

    it('refuses the message past the cap before the provider is called, whatever the AI overage policy', function (string $policy) {
        $workspace = $this->createUserWorkspace($this->createUser());
        $contract = pooledMessagingContract($workspace, ['ai_overage_policy' => $policy]);
        pooledMessagingSpend($contract, 5999);
        $provider = pooledMessagingProvider();
        $dispatcher = new MessageDispatcher($provider, $provider);

        $last = $dispatcher->send(pooledMessagingMessage(), $workspace->id);
        $past = $dispatcher->send(pooledMessagingMessage(OutboundMessage::CHANNEL_WHATSAPP), $workspace->id);

        expect($contract->ai_overage_policy)->toBe($policy)
            ->and($last->accepted)->toBeTrue()
            ->and($past->accepted)->toBeFalse()
            ->and($past->errorCode)->toBe('quota_exceeded')
            // The pool does not refill within the hour: the caller falls back to email.
            ->and($past->retryable)->toBeFalse()
            ->and($provider->sent)->toHaveCount(1)
            ->and(pooledMessagingUsed($contract))->toBe(6000)
            ->and(pooledMessagingLedger())->toBe([['sms', 1, 'charged']]);
    })->with([
        'pause' => [EnterpriseContract::OVERAGE_PAUSE],
        'allow' => [EnterpriseContract::OVERAGE_ALLOW],
    ]);

    it('never counts email: not on its own, and not as the fallback once the pool is spent', function () {
        pooledMessagingTwilio();
        $owner = $this->createUser();
        $workspace = $this->createUserWorkspace($owner);
        $contract = pooledMessagingContract($workspace);
        $form = $this->createForm($owner, $workspace);
        $verifier = app(SignerIdentityVerifier::class);

        $mailed = $verifier->requestCode($form, 'signer@example.test');

        expect($mailed['channel'])->toBe(SignerIdentityVerifier::DELIVERY_EMAIL)
            ->and(pooledMessagingUsed($contract))->toBe(0);

        pooledMessagingSpend($contract, 6000);
        $fallback = $verifier->requestCode($form, 'other@example.test', OutboundMessage::CHANNEL_SMS, '+972522345678');

        expect($fallback['channel'])->toBe(SignerIdentityVerifier::DELIVERY_EMAIL)
            ->and(pooledMessagingUsed($contract))->toBe(6000)
            ->and(EnterpriseUsageLedgerEntry::query()->count())->toBe(0)
            ->and(PlanPolicy::messagingCreditsUsed($workspace))->toBe(0);
        Mail::assertSent(SignerIdentityCodeMail::class, 2);
        Http::assertNothingSent();
    });
});

describe('the ledger', function () {
    it('records the channel, purpose and SMS segments of every message the dispatcher sends', function () {
        $workspace = $this->createUserWorkspace($this->createUser());
        $contract = pooledMessagingContract($workspace);
        $provider = pooledMessagingProvider();
        $dispatcher = new MessageDispatcher($provider, $provider);

        // 100 Hebrew characters: two Unicode parts of 67.
        $dispatcher->send(pooledMessagingMessage(OutboundMessage::CHANNEL_SMS, str_repeat('ש', 100)), $workspace->id);
        $dispatcher->send(pooledMessagingMessage(OutboundMessage::CHANNEL_WHATSAPP, str_repeat('ש', 100)), $workspace->id);
        $dispatcher->send(pooledMessagingMessage(OutboundMessage::CHANNEL_SMS, 'Your Formy code is 123456', OutboundMessage::PURPOSE_AUTHENTICATION), $workspace->id);

        $entries = EnterpriseUsageLedgerEntry::query()->orderBy('id')->get();

        expect($entries->map(fn (EnterpriseUsageLedgerEntry $entry) => [$entry->operation, $entry->units, $entry->source_type, $entry->meta])->all())->toBe([
            ['sms', 1, 'message:signing_invitation', ['channel' => 'sms', 'purpose' => 'signing_invitation', 'segments' => 2]],
            // WhatsApp has no segments: one message is one message.
            ['whatsapp', 1, 'message:signing_invitation', ['channel' => 'whatsapp', 'purpose' => 'signing_invitation']],
            ['sms', 1, 'message:signer_identity', ['channel' => 'sms', 'purpose' => 'signer_identity', 'segments' => 1]],
        ])
            ->and($entries->every(fn (EnterpriseUsageLedgerEntry $entry) => $entry->metric === EnterpriseMessagingQuota::METRIC
                && $entry->status === EnterpriseUsageLedgerEntry::STATUS_CHARGED
                && (int) $entry->workspace_id === $workspace->id
                && (int) $entry->enterprise_contract_id === $contract->id
                && preg_match('/\Amessage:[0-9a-f-]{36}\z/', $entry->idempotency_key) === 1))->toBeTrue()
            // A message is one unit of the pool, however many segments it takes.
            ->and(pooledMessagingUsed($contract))->toBe(3);
    });

    it('counts SMS segments the way the carrier bills them', function (string $body, int $segments) {
        expect(EnterpriseMessagingQuota::segments($body))->toBe($segments);
    })->with([
        'empty' => ['', 1],
        'one GSM part' => [str_repeat('a', 160), 1],
        'two GSM parts' => [str_repeat('a', 161), 2],
        'two full GSM parts' => [str_repeat('a', 306), 2],
        'three GSM parts' => [str_repeat('a', 307), 3],
        'one Hebrew part' => [str_repeat('ש', 70), 1],
        'two Hebrew parts' => [str_repeat('ש', 71), 2],
        'two full Hebrew parts' => [str_repeat('ש', 134), 2],
        'three Hebrew parts' => [str_repeat('ש', 135), 3],
        'one Hebrew letter makes the message Unicode' => [str_repeat('a', 100) . 'ש', 2],
    ]);
});

describe('refunds and receipts', function () {
    it('gives a message back to the pool when the provider rejects it or throws, and keeps one whose fate is unknown', function () {
        $workspace = $this->createUserWorkspace($this->createUser());
        $contract = pooledMessagingContract($workspace);
        $rejecting = pooledMessagingProvider(fn () => MessageResult::failed('pooled-fake', 'invalid_number', 'Rejected by the carrier.'));
        $throwing = pooledMessagingProvider(fn () => throw new RuntimeException('transport broke'));
        $unknown = pooledMessagingProvider(fn () => MessageResult::unknown('pooled-fake', 'timeout'));

        $rejected = (new MessageDispatcher($rejecting))->send(pooledMessagingMessage(), $workspace->id);
        expect(fn () => (new MessageDispatcher($throwing))->send(pooledMessagingMessage(), $workspace->id))
            ->toThrow(RuntimeException::class, 'transport broke');
        // Possibly delivered and billed: held for reconciliation, not refunded.
        $uncertain = (new MessageDispatcher($unknown))->send(pooledMessagingMessage(), $workspace->id);

        expect($rejected->errorCode)->toBe('invalid_number')
            ->and($uncertain->status)->toBe('unknown')
            ->and(pooledMessagingLedger())->toBe([['sms', 1, 'refunded'], ['sms', 1, 'refunded'], ['sms', 1, 'charged']])
            ->and(EnterpriseUsageLedgerEntry::query()->orderBy('id')->pluck('refund_reason')->all())->toBe(['not_sent', 'not_sent', null])
            ->and(pooledMessagingUsed($contract))->toBe(1);
    });

    it('stores a contract charge as a v2 receipt that carries its ledger key and settles it once', function () {
        $workspace = $this->createUserWorkspace($this->createUser());
        $contract = pooledMessagingContract($workspace);

        $receipt = PlanPolicy::reserveMessagingCreditWithReceipt($workspace, ['channel' => 'sms', 'purpose' => 'signing_reminder', 'segments' => 1]);
        $stored = json_decode(json_encode($receipt->toArray()), true);
        $parsed = MessagingCreditReceipt::fromArray($stored);

        expect($receipt->status)->toBe(MessagingCreditReceipt::CONTRACT)
            ->and($receipt->allowed)->toBeTrue()
            ->and($receipt->charged)->toBeTrue()
            ->and($stored)->toBe([
                'format_version' => 2,
                'status' => 'contract',
                'workspace_id' => $workspace->id,
                'period' => null,
                'ledger_key' => $receipt->ledgerKey,
            ])
            ->and(EnterpriseUsageLedgerEntry::query()->sole()->idempotency_key)->toBe($receipt->ledgerKey)
            ->and($parsed)->toEqual($receipt)
            ->and(pooledMessagingUsed($contract))->toBe(1);

        PlanPolicy::refundMessagingCredit($workspace, $parsed);
        PlanPolicy::refundMessagingCredit($workspace, $parsed);

        expect(pooledMessagingLedger())->toBe([['sms', 1, 'refunded']])
            ->and(EnterpriseUsageLedgerEntry::query()->sole()->refund_reason)->toBe('not_sent')
            ->and(pooledMessagingUsed($contract))->toBe(0)
            ->and(PlanPolicy::messagingCreditsUsed($workspace))->toBe(0);

        // A reminder that was never sent gives its stored receipt back the same way.
        $reminder = PlanPolicy::reserveMessagingCreditWithReceipt($workspace, ['channel' => 'whatsapp']);
        $publication = (new SigningReminderPublication())->forceFill([
            'workspace_id' => $workspace->id,
            'credit_receipt' => $reminder->toArray(),
        ]);

        pooledMessagingRefundReminder($publication);

        expect(EnterpriseUsageLedgerEntry::query()->where('idempotency_key', $reminder->ledgerKey)->sole()->refund_reason)->toBe('reminder_not_sent')
            ->and($publication->credit_refunded_at)->not->toBeNull()
            ->and(pooledMessagingUsed($contract))->toBe(0);
    });

    it('refuses a v2 receipt that is malformed', function (array $receipt) {
        expect(fn () => MessagingCreditReceipt::fromArray($receipt))->toThrow(InvalidArgumentException::class);
    })->with([
        'a ledger key that is not a message' => [['format_version' => 2, 'status' => 'contract', 'workspace_id' => 5, 'period' => null, 'ledger_key' => 'ai_completion:5']],
        'no ledger key' => [['format_version' => 2, 'status' => 'contract', 'workspace_id' => 5, 'period' => null]],
        'a period' => [['format_version' => 2, 'status' => 'contract', 'workspace_id' => 5, 'period' => '2026-09', 'ledger_key' => 'message:0b9c1e0e-9f6a-4d43-8d0e-6a1f4c3b2a10']],
        'a monthly status' => [['format_version' => 2, 'status' => 'charged', 'workspace_id' => 5, 'period' => null, 'ledger_key' => 'message:0b9c1e0e-9f6a-4d43-8d0e-6a1f4c3b2a10']],
        'a v1 receipt claiming the contract' => [['format_version' => 1, 'status' => 'contract', 'workspace_id' => 5, 'period' => null]],
    ]);

    it('still reads a v1 receipt and settles it against the monthly counter it was taken from', function () {
        $owner = $this->createUserOnTier('lite');
        $workspace = $this->createUserWorkspace($owner);
        $period = PlanUsageCounter::currentPeriod();
        $previous = now()->subMonthNoOverflow()->format('Y-m');

        // Written before contracts existed.
        $receipt = MessagingCreditReceipt::fromArray(json_decode(json_encode([
            'format_version' => 1,
            'status' => 'charged',
            'workspace_id' => $workspace->id,
            'period' => $period,
        ]), true));

        expect($receipt->status)->toBe(MessagingCreditReceipt::CHARGED)
            ->and($receipt->period)->toBe($period)
            ->and($receipt->ledgerKey)->toBeNull()
            ->and($receipt->charged)->toBeTrue();

        PlanUsageCounter::increment(PlanUsageCounter::SCOPE_WORKSPACE, $workspace->id, PlanUsageCounter::METRIC_MESSAGING_CREDITS, 3);
        PlanPolicy::refundMessagingCredit($workspace, $receipt);

        expect(PlanPolicy::messagingCreditsUsed($workspace))->toBe(2);

        // A reminder admitted last month, before the workspace joined a contract,
        // is settled against last month's counter; the pool is not touched.
        PlanUsageCounter::increment(PlanUsageCounter::SCOPE_WORKSPACE, $workspace->id, PlanUsageCounter::METRIC_MESSAGING_CREDITS, 1, $previous);
        $contract = pooledMessagingContract($workspace);
        $publication = (new SigningReminderPublication())->forceFill([
            'workspace_id' => $workspace->id,
            'credit_receipt' => ['format_version' => 1, 'status' => 'charged', 'workspace_id' => $workspace->id, 'period' => $previous],
        ]);

        pooledMessagingRefundReminder($publication);

        expect(PlanUsageCounter::used(PlanUsageCounter::SCOPE_WORKSPACE, $workspace->id, PlanUsageCounter::METRIC_MESSAGING_CREDITS, $previous))->toBe(0)
            ->and(PlanUsageCounter::used(PlanUsageCounter::SCOPE_WORKSPACE, $workspace->id, PlanUsageCounter::METRIC_MESSAGING_CREDITS, $period))->toBe(2)
            ->and($publication->credit_refunded_at)->not->toBeNull()
            ->and(EnterpriseUsageLedgerEntry::query()->count())->toBe(0)
            ->and(pooledMessagingUsed($contract))->toBe(0);
    });

    it('never charges the account welcome, even to a member of a contract workspace', function () {
        Welcome::configureMeta();
        Http::preventStrayRequests();
        Http::fake([Welcome::SEND_URL => Http::response(['messages' => [['id' => Welcome::MESSAGE_ID]]])]);
        $user = Welcome::account();
        $workspace = $this->createUserWorkspace($user);
        $contract = pooledMessagingContract($workspace);

        $result = MessageDispatcher::make()->send(pooledMessagingWelcome($user));

        expect($result->accepted)->toBeTrue()
            ->and(EnterpriseUsageLedgerEntry::query()->count())->toBe(0)
            ->and(pooledMessagingUsed($contract))->toBe(0)
            ->and(PlanPolicy::messagingCreditsUsed($workspace))->toBe(0);

        // It belongs to no workspace, so there is no pool to charge it to.
        expect(fn () => MessageDispatcher::make()->send(pooledMessagingWelcome($user), $workspace->id))
            ->toThrow(LogicException::class);
        expect(EnterpriseUsageLedgerEntry::query()->count())->toBe(0);
        Http::assertSentCount(1);
    });
});

describe('the contract’s channels', function () {
    beforeEach(function () {
        pooledMessagingManaged();
    });

    it('opens SMS and WhatsApp to a linked workspace that is not in the pilot list', function () {
        $workspace = $this->createUserWorkspace($this->createUser());
        $contract = pooledMessagingContract($workspace);
        pooledMessagingConsent($workspace, 'sms', 'whatsapp');
        $dispatcher = MessageDispatcher::make();

        $sms = $dispatcher->send(pooledMessagingInvitation(OutboundMessage::CHANNEL_SMS), $workspace->id);
        $whatsapp = $dispatcher->send(pooledMessagingInvitation(OutboundMessage::CHANNEL_WHATSAPP), $workspace->id);

        expect(config('messaging.pilot_workspace_ids'))->toBe([])
            ->and($sms->accepted)->toBeTrue()
            ->and($whatsapp->accepted)->toBeTrue()
            ->and($dispatcher->canDeliver(OutboundMessage::CHANNEL_SMS, $workspace->id))->toBeTrue()
            ->and($dispatcher->canDeliver(OutboundMessage::CHANNEL_WHATSAPP, $workspace->id))->toBeTrue()
            ->and(pooledMessagingLedger())->toBe([['sms', 1, 'charged'], ['whatsapp', 1, 'charged']])
            ->and(pooledMessagingUsed($contract))->toBe(2);
        Http::assertSentCount(2);
    });

    it('keeps a workspace no contract covers behind the pilot list', function () {
        // A live contract elsewhere opens the rollout, not this workspace.
        pooledMessagingContract($this->createUserWorkspace($this->createUser()));
        $workspace = $this->createUserWorkspace($this->createProUser());
        pooledMessagingConsent($workspace, 'sms', 'whatsapp');
        $dispatcher = MessageDispatcher::make();

        $sms = $dispatcher->send(pooledMessagingInvitation(OutboundMessage::CHANNEL_SMS), $workspace->id);
        $whatsapp = $dispatcher->send(pooledMessagingInvitation(OutboundMessage::CHANNEL_WHATSAPP), $workspace->id);

        expect($sms->errorCode)->toBe('workspace_not_in_pilot')
            ->and($whatsapp->errorCode)->toBe('workspace_not_in_pilot')
            ->and($dispatcher->canDeliver(OutboundMessage::CHANNEL_SMS, $workspace->id))->toBeFalse()
            ->and($dispatcher->canDeliver(OutboundMessage::CHANNEL_WHATSAPP, $workspace->id))->toBeFalse()
            ->and(EnterpriseUsageLedgerEntry::query()->count())->toBe(0)
            ->and(PlanPolicy::messagingCreditsUsed($workspace))->toBe(0);
        Http::assertNothingSent();
    });

    it('opens the channels for the linked workspace’s editor without opening them for the installation', function () {
        config(['feature-flags.enabled' => true]);
        $owner = $this->createUser();
        $workspace = $this->createUserWorkspace($owner);
        pooledMessagingContract($workspace);
        $dispatcher = MessageDispatcher::make();

        // Every other workspace reads the installation's flags, which stay shut.
        expect($dispatcher->canDeliver(OutboundMessage::CHANNEL_SMS))->toBeFalse()
            ->and($dispatcher->canDeliver(OutboundMessage::CHANNEL_WHATSAPP))->toBeFalse()
            ->and(app(RecipientConsent::class)->rolloutConfigured(OutboundMessage::CHANNEL_SMS))->toBeFalse()
            ->and(app(RecipientConsent::class)->rolloutConfigured(OutboundMessage::CHANNEL_WHATSAPP))->toBeFalse();
        $this->getJson('/content/feature-flags')
            ->assertOk()
            ->assertJsonPath('messaging.sms', false)
            ->assertJsonPath('messaging.whatsapp', false);

        // The linked workspace's own payload says its phone channels are live.
        $this->actingAs($owner);
        $listed = collect($this->getJson(route('open.workspaces.index'))->assertOk()->json())->firstWhere('id', $workspace->id);
        expect($listed['enterprise']['channels'])->toBe(['sms' => true, 'whatsapp' => true]);
    });

    it('still obeys the installation’s switch for each channel', function (string $channel, string $switch) {
        $workspace = $this->createUserWorkspace($this->createUser());
        $contract = pooledMessagingContract($workspace);
        pooledMessagingConsent($workspace, $channel);
        config([$switch => false]);
        $dispatcher = MessageDispatcher::make();

        $result = $dispatcher->send(pooledMessagingInvitation($channel), $workspace->id);

        expect($result->accepted)->toBeFalse()
            ->and($result->status)->toBe('unavailable')
            ->and($result->errorCode)->toBe('channel_unavailable')
            ->and($dispatcher->canDeliver($channel))->toBeFalse()
            ->and(EnterpriseUsageLedgerEntry::query()->count())->toBe(0)
            ->and(pooledMessagingUsed($contract))->toBe(0);
        Http::assertNothingSent();
    })->with([
        'SMS' => [OutboundMessage::CHANNEL_SMS, 'messaging.channels.sms.enabled'],
        'WhatsApp' => [OutboundMessage::CHANNEL_WHATSAPP, 'messaging.channels.whatsapp.enabled'],
    ]);

    it('does not use a legacy false value as a positive grant when rollout is closed', function () {
        $workspace = $this->createUserWorkspace($this->createUser());
        $contract = pooledMessagingContract($workspace, [
            'features' => ['document_studio' => true, 'sms' => false, 'whatsapp' => false, 'activity_log' => true],
        ]);
        pooledMessagingConsent($workspace, 'sms', 'whatsapp');
        $dispatcher = MessageDispatcher::make();

        $sms = $dispatcher->send(pooledMessagingInvitation(OutboundMessage::CHANNEL_SMS), $workspace->id);
        $whatsapp = $dispatcher->send(pooledMessagingInvitation(OutboundMessage::CHANNEL_WHATSAPP), $workspace->id);

        expect($sms->errorCode)->toBe('workspace_not_in_pilot')
            ->and($whatsapp->errorCode)->toBe('workspace_not_in_pilot')
            ->and(app(RecipientConsent::class)->rolloutConfigured(OutboundMessage::CHANNEL_SMS, $workspace->id))->toBeFalse()
            ->and(app(RecipientConsent::class)->rolloutConfigured(OutboundMessage::CHANNEL_WHATSAPP, $workspace->id))->toBeFalse()
            ->and($dispatcher->canDeliver(OutboundMessage::CHANNEL_SMS, $workspace->id))->toBeFalse()
            ->and(pooledMessagingUsed($contract))->toBe(0);
        Http::assertNothingSent();
    });
});

describe('batch fill', function () {
    it('forecasts a batch fill’s SMS from the pool the contract’s workspaces share', function () {
        // A Free owner, whose own plan has no messages at all.
        $owner = $this->createUser();
        $workspace = $this->createUserWorkspace($owner);
        $sibling = $this->createUserWorkspace($this->createUser());
        $customer = EnterpriseFixtures::customer();
        $contract = EnterpriseFixtures::activeContract($customer);
        EnterpriseFixtures::link($customer, $workspace);
        EnterpriseFixtures::link($customer, $sibling);
        $workspace->flush();
        $sibling->flush();
        pooledMessagingSpend($contract, 5992);
        // The sibling's messages come out of the same pool: 4 left.
        foreach (range(1, 4) as $ignored) {
            PlanPolicy::reserveMessagingCreditWithReceipt($sibling, ['channel' => 'sms']);
        }
        $form = $this->createForm($owner, $workspace);
        pooledMessagingSmsIntegration($form, ['0522345678', '0532345678']);
        $consequences = new BatchFillConsequences($form->fresh());

        $fits = $consequences->describe([['answers' => []], ['answers' => []]], [BatchFillMessageKinds::SMS => true])['messages']['sms'];
        $over = $consequences->describe([['answers' => []], ['answers' => []], ['answers' => []]], [BatchFillMessageKinds::SMS => true])['messages']['sms'];
        $off = $consequences->describe([['answers' => []], ['answers' => []], ['answers' => []]], [BatchFillMessageKinds::SMS => false])['messages']['sms'];

        expect([$fits['count'], $fits['credits_remaining'], $fits['available'], $fits['insufficient']])->toBe([4, 4, true, false])
            ->and([$over['count'], $over['credits_remaining'], $over['insufficient']])->toBe([6, 4, true])
            ->and($off['insufficient'])->toBeFalse()
            ->and(pooledMessagingUsed($contract))->toBe(5996);
    });

    it('forecasts a batch fill outside a contract from the workspace’s own monthly credits', function () {
        pooledMessagingContract($this->createUserWorkspace($this->createUser()));
        $owner = $this->createUserOnTier('lite');
        $workspace = $this->createUserWorkspace($owner);
        PlanUsageCounter::increment(PlanUsageCounter::SCOPE_WORKSPACE, $workspace->id, PlanUsageCounter::METRIC_MESSAGING_CREDITS, 20);
        $form = $this->createForm($owner, $workspace);
        pooledMessagingSmsIntegration($form, ['0522345678', '0532345678']);

        $sms = (new BatchFillConsequences($form->fresh()))
            ->describe([['answers' => []], ['answers' => []], ['answers' => []]], [BatchFillMessageKinds::SMS => true])['messages']['sms'];

        // Lite's 25 a month, 20 used.
        expect([$sms['count'], $sms['credits_remaining'], $sms['available'], $sms['insufficient']])->toBe([6, 5, true, true]);
    });
});

describe('outside a contract', function () {
    it('leaves a workspace no contract covers on its own monthly credits, with nothing on a ledger', function () {
        // Another organisation's contract is live; none of it may reach this workspace.
        pooledMessagingContract($this->createUserWorkspace($this->createUser()));
        $owner = $this->createUserOnTier('lite');
        $workspace = $this->createUserWorkspace($owner);
        $provider = pooledMessagingProvider();
        $dispatcher = new MessageDispatcher($provider, $provider);
        $period = PlanUsageCounter::currentPeriod();

        $receipt = PlanPolicy::reserveMessagingCreditWithReceipt($workspace, ['channel' => 'sms', 'purpose' => 'signing_invitation', 'segments' => 1]);

        expect($receipt->toArray())->toBe([
            'format_version' => 1,
            'status' => 'charged',
            'workspace_id' => $workspace->id,
            'period' => $period,
        ])->and(PlanPolicy::messagingCreditsUsed($workspace))->toBe(1);

        PlanPolicy::refundMessagingCredit($workspace, $receipt);
        $sent = $dispatcher->send(pooledMessagingMessage(), $workspace->id);
        $rejected = (new MessageDispatcher(pooledMessagingProvider(fn () => MessageResult::failed('pooled-fake', 'invalid_number'))))
            ->send(pooledMessagingMessage(), $workspace->id);

        expect($sent->accepted)->toBeTrue()
            ->and($rejected->errorCode)->toBe('invalid_number')
            ->and(PlanPolicy::messagingCreditsUsed($workspace))->toBe(1);

        // At Lite's 25 the phone channels stop.
        PlanUsageCounter::increment(PlanUsageCounter::SCOPE_WORKSPACE, $workspace->id, PlanUsageCounter::METRIC_MESSAGING_CREDITS, 24);
        $refused = $dispatcher->send(pooledMessagingMessage(), $workspace->id);

        expect($refused->errorCode)->toBe('quota_exceeded')
            ->and($provider->sent)->toHaveCount(1)
            ->and(PlanPolicy::messagingCreditsUsed($workspace))->toBe(25)
            ->and(EnterpriseUsageLedgerEntry::query()->count())->toBe(0)
            ->and(EnterpriseUsageCounter::query()->sum('used'))->toEqual(0);
    });

    it('meters no message while pricing is off', function () {
        $workspace = $this->createUserWorkspace($this->createUser());
        pooledMessagingContract($workspace);
        config(['formy.pricing_enabled' => false]);
        $provider = pooledMessagingProvider();

        $result = (new MessageDispatcher($provider))->send(pooledMessagingMessage(), $workspace->id);
        $receipt = PlanPolicy::reserveMessagingCreditWithReceipt($workspace, ['channel' => 'sms']);

        expect($result->accepted)->toBeTrue()
            ->and($receipt->status)->toBe(MessagingCreditReceipt::PRICING_DISABLED)
            ->and(EnterpriseUsageLedgerEntry::query()->count())->toBe(0)
            ->and(EnterpriseUsageCounter::query()->sum('used'))->toEqual(0)
            ->and(PlanPolicy::messagingCreditsUsed($workspace))->toBe(0);
    });
});
