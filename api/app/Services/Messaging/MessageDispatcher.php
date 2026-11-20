<?php

namespace App\Services\Messaging;

use App\Models\Forms\SigningReminderPublication;
use App\Models\Messaging\AccountMessagingConsent;
use App\Models\Messaging\MessagingConsent;
use App\Models\Messaging\MessagingSuppression;
use App\Models\User;
use App\Models\Workspace;
use App\Service\Enterprise\EnterpriseContracts;
use App\Service\Enterprise\EnterpriseMessagingQuota;
use App\Service\Forms\Submissions\Files\SubmissionFileStripes;
use App\Service\Plans\EntitlementException;
use App\Service\Plans\EntitlementFailure;
use App\Service\Plans\MessagingCreditReceipt;
use App\Service\Plans\NativeEntitlementRoots;
use App\Service\Plans\NativeEntitlementScope;
use App\Service\Plans\PlanPolicy;
use App\Services\Messaging\Contracts\MessagingProvider;
use App\Services\Messaging\Drivers\GreenApiProvider;
use App\Services\Messaging\Drivers\LogProvider;
use App\Services\Messaging\Drivers\MetaCloudProvider;
use App\Services\Messaging\Drivers\MicropayProvider;
use App\Services\Messaging\Drivers\NullProvider;
use App\Services\Messaging\Drivers\TwilioProvider;
use App\Services\Signing\SigningReminderAttempt;
use App\Services\Signing\SigningReminderAuthority;
use App\Services\Signing\SigningReminderDiagnostics;
use App\Services\Signing\SigningReminderPublisher;
use App\Services\Signing\SigningReminderRevoked;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Log;
use LogicException;
use RuntimeException;
use Throwable;

/**
 * The one place anything in Formy sends a non-email message.
 *
 * Owns driver selection and the spend ceiling. The ceiling lives here rather
 * than in each driver because it protects against something no driver can see:
 * a public form whose recipient comes from an answer lets a stranger choose
 * who we pay to message. Email abuse costs reputation; this costs money per
 * message, so the cap is much tighter and is checked before the provider is
 * ever called.
 */
class MessageDispatcher
{
    public function __construct(
        private readonly MessagingProvider $provider,
        private readonly ?MessagingProvider $whatsappProvider = null,
    ) {
    }

    public static function make(): self
    {
        return new self(self::resolveProvider('sms'), self::resolveProvider('whatsapp'));
    }

    public static function resolveProvider(?string $channel = null): MessagingProvider
    {
        $driver = config('messaging.driver', 'log');
        $override = $channel === null ? null : config("messaging.channels.{$channel}.driver");
        if ($override !== null) {
            $driver = $override;
            if (! in_array($driver, ['micropay', 'meta_cloud'], true)
                && ! config("messaging.channels.{$channel}.enabled", false)) {
                return new NullProvider();
            }
        }

        // An explicitly empty driver resolves to Null, not Log, and the
        // difference matters in production. LogProvider reports delivered=true;
        // if a misconfigured deployment fell back to it, every participant
        // would be marked "notified" while nothing left the building — the
        // failure this whole channel exists to avoid. NullProvider reports the
        // channel as unavailable, so callers fall back to email.
        //
        // The *unset* case is different and does mean log: config/messaging.php
        // defaults the env lookup to 'log' so a fresh checkout can exercise the
        // full path without credentials.
        return match ((string) $driver) {
            'twilio' => new TwilioProvider(),
            'green_api', 'greenapi' => new GreenApiProvider(),
            'micropay' => new MicropayProvider(),
            'meta_cloud' => new MetaCloudProvider(),
            'null', '' => new NullProvider(),
            'log' => new LogProvider(),
            default => throw new \InvalidArgumentException('Unknown messaging driver; refusing simulated delivery.'),
        };
    }

    /**
     * Is this channel usable right now?
     *
     * Callers use this to decide whether to offer SMS/WhatsApp at all, so it
     * must stay cheap and side-effect free — no network, no cache writes.
     */
    public function supports(?string $channel): bool
    {
        return OutboundMessage::isChannel($channel)
            && $this->providerFor((string) $channel)->supports((string) $channel);
    }

    public function providerName(?string $channel = null): string
    {
        if ($channel !== null) {
            return $this->providerFor($channel)->name();
        }

        return $this->whatsappProvider !== null && $this->whatsappProvider->name() !== $this->provider->name()
            ? 'mixed'
            : $this->provider->name();
    }

    /**
     * Whether `$channel` can reach a phone: for the installation, or, given a
     * workspace, for that workspace, which an enterprise contract may admit
     * past the pilot list.
     */
    public function canDeliver(string $channel, ?int $workspaceId = null): bool
    {
        if (app(EnterpriseContracts::class)->excludesChannel($workspaceId, $channel)) {
            return false;
        }

        $provider = $this->providerFor($channel);

        return ! in_array($provider->name(), ['log', 'null'], true)
            && $this->supports($channel)
            && (! $this->isManagedProvider($provider) || app(RecipientConsent::class)->rolloutConfigured($channel, $workspaceId));
    }

    /**
     * Whether `$channel` goes through a managed provider, which delivers only
     * to a recipient with a recorded consent in the sending workspace (see
     * RecipientConsent::blockedReason). A caller that records no consent
     * cannot reach anyone through it.
     */
    public function requiresRecipientConsent(string $channel): bool
    {
        return $this->isManagedProvider($this->providerFor($channel));
    }

    private function providerFor(string $channel): MessagingProvider
    {
        return $channel === OutboundMessage::CHANNEL_WHATSAPP
            ? ($this->whatsappProvider ?? $this->provider)
            : $this->provider;
    }

    private function isManagedProvider(MessagingProvider $provider): bool
    {
        return in_array($provider->name(), ['micropay', 'meta_cloud'], true);
    }

    /**
     * @param  int|null  $workspaceId  charged against the hourly ceiling; null
     *                                 skips the cap (internal/system messages)
     */
    public function send(OutboundMessage $message, ?int $workspaceId = null): MessageResult
    {
        if ($message->purpose === OutboundMessage::PURPOSE_ACCOUNT_WELCOME) {
            return $this->sendAccountWelcome($message, $workspaceId);
        }

        $provider = $this->providerFor($message->channel);
        if (app(EnterpriseContracts::class)->excludesChannel($workspaceId, $message->channel)) {
            return MessageResult::unavailable($provider->name(), 'The contract excludes this phone channel.');
        }
        if (! $this->supports($message->channel)) {
            return MessageResult::unavailable(
                $provider->name(),
                sprintf('The %s channel is not configured.', $message->channel)
            );
        }

        if (! $message->to->supportsChannel($message->channel)) {
            return MessageResult::failed($provider->name(), 'phone_not_sms_capable', 'This number cannot receive SMS.');
        }
        if ($message->expiresAt !== null && $message->expiresAt->getTimestamp() <= now()->getTimestamp()) {
            return MessageResult::failed($provider->name(), 'message_expired', 'The message expired before sending.');
        }

        $managed = $this->isManagedProvider($provider);
        if ($managed && ($reason = app(RecipientConsent::class)->blockedReason($message, $workspaceId)) !== null) {
            Log::info('messaging.recipient.blocked', [
                'workspace_id' => $workspaceId, 'channel' => $message->channel, 'reason' => $reason,
            ]);

            return MessageResult::failed($provider->name(), $reason, 'Phone delivery is not permitted for this recipient.');
        }

        if (! $this->withinAbuseCap($workspaceId)) {
            Log::warning('messaging.cap_reached', [
                'workspace_id' => $workspaceId,
                'channel' => $message->channel,
                'provider' => $provider->name(),
            ]);

            return MessageResult::failed(
                provider: $provider->name(),
                errorCode: 'rate_limited',
                errorMessage: 'Hourly outbound message cap reached for this workspace.',
                // Retryable in the literal sense — the window resets — so the
                // recipient's channel choice is not permanently downgraded by
                // a busy hour.
                retryable: true,
            );
        }

        $receipt = $this->planAllowance($workspaceId, $message);
        if ($receipt !== null && ! $receipt->allowed) {
            Log::info('messaging.quota_exhausted', [
                'workspace_id' => $workspaceId,
                'channel' => $message->channel,
            ]);

            return MessageResult::failed(
                provider: $provider->name(),
                errorCode: 'quota_exceeded',
                // Not retryable: the allowance resets next month, and a queued
                // retry would keep re-attempting a send the plan will not
                // cover. Callers fall back to email, which is unmetered.
                errorMessage: 'Monthly messaging allowance exhausted for this workspace.',
                retryable: false,
            );
        }

        // Definitive rejections refund the reservation. An ambiguous HTTP
        // outcome may already be billed, so hold it for receipt reconciliation
        // rather than automatically replaying the request.
        $result = null;
        $delivery = null;
        $attempted = false;

        try {
            if ($managed) {
                $delivery = app(DeliveryLedger::class)->begin($message, $provider->name(), $workspaceId);
                $message = $message->withCorrelationId($delivery->uuid);
            }

            $attempted = true;
            $result = $provider->send($message);
        } finally {
            $uncertain = $result?->status === 'unknown' || ($managed && $attempted && $result === null);
            if (! $uncertain && ! $result?->accepted) {
                PlanPolicy::refundMessagingCredit($this->workspaceFor($workspaceId), $receipt);
            }
            if ($delivery !== null) {
                app(DeliveryLedger::class)->complete(
                    $delivery,
                    $result ?? MessageResult::unknown($provider->name(), 'transport_exception'),
                );
            }
        }

        return $delivery === null ? $result : $result->withDeliveryId($delivery->uuid);
    }

    /**
     * Whether the welcome lane can send right now: the WhatsApp channel is a
     * ready Meta sender and the welcome template is configured. Independent of
     * the invitation template and the workspace pilot.
     */
    public function accountWelcomeReady(): bool
    {
        $provider = $this->providerFor(OutboundMessage::CHANNEL_WHATSAPP);

        return $provider instanceof MetaCloudProvider && $provider->supportsAccountWelcome();
    }

    /** Whether the WhatsApp sender itself is configured and ready, whatever its templates. */
    public function whatsappSenderReady(): bool
    {
        $provider = $this->providerFor(OutboundMessage::CHANNEL_WHATSAPP);

        return $provider instanceof MetaCloudProvider && $provider->senderReady();
    }

    /**
     * Whether the welcome's SMS fallback can send right now: SMS goes through
     * Micropay, switched on, with its token and an approved sender. The
     * workspace pilot does not apply.
     */
    public function accountWelcomeSmsReady(): bool
    {
        $provider = $this->providerFor(OutboundMessage::CHANNEL_SMS);

        return $provider instanceof MicropayProvider && $provider->supports(OutboundMessage::CHANNEL_SMS);
    }

    /**
     * Formy messaging its own account holder: the WhatsApp welcome, and its
     * SMS fallback for a number that is not on WhatsApp.
     *
     * A platform lane, separate from everything workspace-shaped above: no
     * workspace pays a plan credit for it, no workspace's pilot admits it and
     * no workspace grants its permission. What still applies is everything
     * that protects the recipient and the platform: a ready channel, a number
     * that can take the channel, that channel's opt-out list, the account's
     * own recorded consent for that channel, and one platform ceiling for
     * both channels, counted before the provider is called.
     */
    private function sendAccountWelcome(OutboundMessage $message, ?int $workspaceId): MessageResult
    {
        $provider = $this->providerFor($message->channel);

        $ready = match ($message->channel) {
            OutboundMessage::CHANNEL_WHATSAPP => $this->accountWelcomeReady(),
            OutboundMessage::CHANNEL_SMS => $this->accountWelcomeSmsReady(),
            default => false,
        };
        if (! $ready) {
            return MessageResult::unavailable($provider->name(), 'The account welcome channel is not configured.');
        }
        if ($workspaceId !== null) {
            throw new LogicException('An account welcome is a platform message; it never belongs to a workspace.');
        }
        if (! $message->to->supportsChannel($message->channel)) {
            return MessageResult::failed($provider->name(), 'phone_not_sms_capable', 'This number cannot receive this channel.');
        }
        if ($message->expiresAt !== null && $message->expiresAt->getTimestamp() <= now()->getTimestamp()) {
            return MessageResult::failed($provider->name(), 'message_expired', 'The message expired before sending.');
        }

        $userId = $message->context['user_id'] ?? null;
        $user = is_int($userId) && $userId > 0 ? User::find($userId) : null;
        if (! $user instanceof User) {
            return MessageResult::failed($provider->name(), 'account_required', 'An account welcome must name its account.');
        }

        $hash = RecipientConsent::fingerprint($message->to);
        if (MessagingSuppression::where('channel', $message->channel)->where('recipient_hash', $hash)->first()?->isActive()) {
            Log::info('messaging.account_welcome.blocked', ['reason' => 'recipient_opted_out']);

            return MessageResult::failed($provider->name(), 'recipient_opted_out', 'Phone delivery is not permitted for this recipient.');
        }
        // An admin's test send is allowed by the permission the test itself
        // recorded; a real welcome only by the account holder's own.
        $test = ($message->context['welcome_kind'] ?? null) === 'test';
        if (app(AccountConsent::class)->active($user, $message->to, AccountMessagingConsent::PURPOSE_ACCOUNT_WELCOME, $test, $message->channel) === null) {
            Log::info('messaging.account_welcome.blocked', ['reason' => 'consent_missing']);

            return MessageResult::failed($provider->name(), 'consent_missing', 'Phone delivery is not permitted for this recipient.');
        }

        $limit = (int) config('messaging.account_welcome.max_per_hour', 500);
        if ($limit > 0) {
            $key = 'messaging:platform:account_welcome:'.now()->format('YmdH');
            Cache::add($key, 0, now()->addHours(2));
            if (Cache::increment($key) > $limit) {
                Log::warning('messaging.account_welcome.cap_reached', ['limit' => $limit]);

                return MessageResult::failed($provider->name(), 'rate_limited', 'Hourly platform cap reached for account welcomes.', retryable: true);
            }
        }

        $result = null;
        $delivery = app(DeliveryLedger::class)->begin($message, $provider->name(), userId: $user->id);
        try {
            $result = $provider->send($message->withCorrelationId($delivery->uuid));
        } finally {
            app(DeliveryLedger::class)->complete($delivery, $result ?? MessageResult::unknown($provider->name(), 'transport_exception'));
        }

        return $result->withDeliveryId($delivery->uuid);
    }

    public function signingReminderProviderBinding(string $channel): string
    {
        $key = (string) config('app.key');
        if (!OutboundMessage::isChannel($channel) || $key === '') {
            throw new LogicException('A reminder provider binding requires a channel and application key.');
        }
        $provider = $this->providerFor($channel);

        return hash_hmac('sha256', json_encode([
            'channel' => $channel,
            'provider' => $provider->name(),
            'implementation' => $provider::class,
            'configuration' => config('messaging'),
        ], JSON_THROW_ON_ERROR), $key);
    }

    public function usesManagedSigningReminder(string $channel): bool
    {
        return $this->isManagedProvider($this->providerFor($channel));
    }

    public function inspectSigningReminder(OutboundMessage $message, int $workspaceId): ?MessageResult
    {
        SubmissionFileStripes::assertEntry();
        $refusal = $this->signingReminderRefusal($message, $workspaceId);
        if ($refusal !== null) {
            return $refusal;
        }
        if (!$this->withinAbuseCap($workspaceId)) {
            return MessageResult::failed(
                $this->providerName($message->channel),
                'rate_limited',
                'Hourly outbound message cap reached for this workspace.',
                true,
            );
        }

        return null;
    }

    public function lockSigningReminderConsent(
        OutboundMessage $message,
        SigningReminderPublication $publication,
        NativeEntitlementScope $scope,
    ): ?MessageResult {
        if (app(NativeEntitlementRoots::class)->active(SigningReminderAuthority::readSet($publication)) !== $scope
            || $message->channel !== $publication->channel
            || ($message->context['participant_id'] ?? null) !== $publication->participant_id
            || ($message->context['submission_id'] ?? null) !== $publication->submission_id) {
            throw new EntitlementException(EntitlementFailure::IncompatiblePrefix);
        }
        $scope->assertQuotaWorkspaces($publication->workspace_id, []);
        if ($this->usesManagedSigningReminder($message->channel)) {
            $hash = RecipientConsent::fingerprint($message->to);
            $suppression = MessagingSuppression::firstOrCreate([
                'channel' => $message->channel,
                'recipient_hash' => $hash,
            ]);
            if (!$suppression->exists || $suppression->id === null) {
                throw new RuntimeException('Reminder recipient fence save was cancelled.');
            }
            MessagingSuppression::whereKey($suppression->id)->lockForUpdate()->firstOrFail();
            MessagingConsent::where('workspace_id', $publication->workspace_id)
                ->where('channel', $message->channel)->where('recipient_hash', $hash)
                ->lockForUpdate()->get();
        }

        return $this->signingReminderRefusal($message, $publication->workspace_id);
    }

    private function signingReminderRefusal(OutboundMessage $message, int $workspaceId): ?MessageResult
    {
        $provider = $this->providerFor($message->channel);
        if (!$this->canDeliver($message->channel, $workspaceId)) {
            return MessageResult::unavailable($provider->name(), 'The reminder phone channel is not available.');
        }
        if (!$message->to->supportsChannel($message->channel)) {
            return MessageResult::failed($provider->name(), 'phone_not_sms_capable', 'This number cannot receive SMS.');
        }
        if ($message->expiresAt !== null && $message->expiresAt->getTimestamp() <= now()->getTimestamp()) {
            return MessageResult::failed($provider->name(), 'message_expired', 'The message expired before sending.');
        }
        if ($this->isManagedProvider($provider)
            && ($reason = app(RecipientConsent::class)->blockedReason($message, $workspaceId)) !== null) {
            return MessageResult::failed($provider->name(), $reason, 'Phone delivery is not permitted for this recipient.');
        }

        return null;
    }

    public function sendSigningReminderAttempt(#[\SensitiveParameter] SigningReminderAttempt $attempt): MessageResult
    {
        SubmissionFileStripes::assertEntry();
        if ($attempt->dispatcher() !== $this) {
            throw new LogicException('A reminder attempt must use its admitted dispatcher.');
        }
        $providerName = $attempt->publication()->provider;
        try {
            $message = $attempt->phoneForTransport();
        } catch (SigningReminderRevoked) {
            return MessageResult::failed($providerName, 'publication_changed', 'The reminder admission is no longer current.');
        }
        if ($message->expiresAt !== null && $message->expiresAt->getTimestamp() <= now()->getTimestamp()) {
            return MessageResult::failed($providerName, 'message_expired', 'The message expired before sending.');
        }
        $provider = $this->providerFor($message->channel);
        SigningReminderDiagnostics::registerPhone($attempt, $message);
        try {
            $result = $this->normalizeSigningReminderResult($provider->send($message), $provider->name());
        } catch (Throwable) {
            $result = MessageResult::unknown($provider->name(), 'transport_exception');
            SigningReminderPublisher::report($attempt->publication()->uuid, 'phone_transport_unknown');
        }
        $delivery = $attempt->delivery();
        if ($delivery !== null) {
            try {
                app(DeliveryLedger::class)->complete($delivery, $result);
            } catch (Throwable) {
                SigningReminderPublisher::report($attempt->publication()->uuid, 'phone_receipt_missing');
            }
            $result = $result->withDeliveryId($delivery->uuid);
        }

        return $result;
    }

    private function normalizeSigningReminderResult(MessageResult $result, string $provider): MessageResult
    {
        if ($result->provider !== $provider) {
            return MessageResult::unknown($provider, 'provider_result_mismatch');
        }
        $legacy = in_array($provider, ['twilio', 'green_api'], true);
        $observation = $result->providerResponseObservation();
        if ($result->accepted) {
            $id = $result->providerMessageId;
            $valid = (!$legacy || ($observation !== null && $observation->acknowledgementWasString
                && $observation->httpStatus >= 200 && $observation->httpStatus < 300))
                && is_string($id) && match ($provider) {
                    'twilio' => preg_match('/\ASM[0-9a-fA-F]{32}\z/', $id) === 1,
                    'green_api' => preg_match('/\A[A-Za-z0-9_-]{1,128}\z/', $id) === 1,
                    'micropay' => preg_match('/\A[1-9][0-9]{0,29}\z/', $id) === 1,
                    'meta_cloud' => DeliveryLedger::messageId($id) !== null,
                    default => false,
                };

            return $valid ? MessageResult::accepted($provider, $id)
                : MessageResult::unknown($provider, 'invalid_acknowledgement');
        }
        if ($result->status === 'unavailable') {
            return MessageResult::unavailable($provider, 'The reminder phone channel is not available.');
        }
        if ($result->status === 'unknown' || in_array($provider, ['meta_cloud', 'micropay'], true)) {
            return $result;
        }
        if ($observation === null || $observation->httpStatus === 408 || $observation->httpStatus >= 500) {
            return MessageResult::unknown($provider, 'provider_outcome_unknown');
        }
        // These are rejection evidence, unlike the legacy retryable flag.
        $rejected = match ($provider) {
            'twilio' => match ($observation->httpStatus) {
                400 => in_array($result->errorCode, [
                    '21211', '21212', '21214', '21408', '21606', '21610',
                    '21612', '21614', '63003', '63016', '63024',
                ], true),
                401, 403 => $result->errorCode === '20003',
                404 => $result->errorCode === '20404',
                429 => $result->errorCode === '20429',
                default => false,
            },
            'green_api' => $result->errorCode === (string) $observation->httpStatus
                && in_array($observation->httpStatus, [400, 401, 403, 404, 466], true),
            default => false,
        };

        return $rejected
            ? MessageResult::failed($provider, $result->errorCode, 'The provider rejected the reminder request.', $result->retryable)
            : MessageResult::unknown($provider, 'provider_outcome_unknown');
    }

    /**
     * Reserve one messaging credit from the workspace's monthly allowance.
     *
     * Separate from the hourly abuse cap and layered on top of it: the cap
     * stops a public form being used to make us pay to message strangers, this
     * stops a paying workspace from consuming more delivery than its tier sold
     * it. A system message with no workspace attached is unmetered.
     */
    private function planAllowance(?int $workspaceId, OutboundMessage $message): ?MessagingCreditReceipt
    {
        if ($workspaceId === null) {
            return null;
        }

        $workspace = $this->workspaceFor($workspaceId);

        return $workspace === null
            ? null
            : PlanPolicy::reserveMessagingCreditWithReceipt($workspace, [
                'channel' => $message->channel,
                'purpose' => $message->purpose,
                'segments' => $message->channel === OutboundMessage::CHANNEL_SMS ? EnterpriseMessagingQuota::segments($message->body) : null,
            ]);
    }

    private function workspaceFor(?int $workspaceId): ?Workspace
    {
        return $workspaceId === null ? null : Workspace::find($workspaceId);
    }

    /**
     * Mirrors SigningNotifier::withinAbuseCap: the counter is incremented
     * before the send so concurrent requests cannot each read the same value
     * and collectively overshoot the ceiling.
     */
    private function withinAbuseCap(?int $workspaceId): bool
    {
        $limit = (int) config('messaging.abuse.max_messages_per_workspace_per_hour', 100);

        if ($limit <= 0 || $workspaceId === null) {
            return true;
        }

        $key = sprintf('messaging:sent:%d:%s', $workspaceId, now()->format('YmdH'));
        Cache::add($key, 0, now()->addHours(2));

        return Cache::increment($key) <= $limit;
    }
}
