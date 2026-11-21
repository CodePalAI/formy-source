<?php

namespace App\Services\Messaging\Welcome;

use App\Models\Messaging\AccountMessagingConsent;
use App\Models\Messaging\MessagingDelivery;
use App\Models\Messaging\MessagingSuppression;
use App\Models\Messaging\WhatsappWelcomeRule;
use App\Models\Messaging\WhatsappWelcomeSend;
use App\Models\User;
use App\Services\Messaging\AccountConsent;
use App\Services\Messaging\MessageDispatcher;
use App\Services\Messaging\MessageResult;
use App\Services\Messaging\OutboundMessage;
use App\Services\Messaging\PhoneNumber;
use App\Services\Messaging\RecipientConsent;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;
use Throwable;

/**
 * Sends the WhatsApp welcomes that are due.
 *
 * Every condition is checked again at send time, in order, because minutes
 * or hours can pass between queueing and sending: the mode, the account, its
 * number, its permission, the country, the opt-out list, a recent welcome to
 * the same number, the caps, the channel, the rule and its video, and, for a
 * late send, quiet hours. A row that fails a check is skipped with the reason
 * or deferred, never silently dropped.
 *
 * A connection error or a 5xx may hide a message Meta accepted. Before trying
 * again the runner reads the ledger, which Meta's callbacks keep current, so a
 * welcome that did arrive is recorded as sent rather than sent twice.
 *
 * A number that is not on WhatsApp (131026, in the response or on the
 * callback) queues the SMS fallback on the same row. It goes out once, at
 * most: only while the operator has it switched on, only under the welcome_v2
 * notice, and never again after an outcome that may have reached the phone.
 */
final class WelcomeRunner
{
    /** Waits before each retry of a transient failure; a fourth failure ends it. */
    public const BACKOFF_SECONDS = [60, 600, 3600];

    /** Meta's "this number is not on WhatsApp". */
    public const NOT_ON_WHATSAPP = '131026';

    /** Meta's per-recipient frequency limit: retried once, a day later. */
    public const FREQUENCY_CAPPED = '131049';

    public const STUCK_AFTER_MINUTES = 10;

    /**
     * How long an attempt with an unknown outcome is given for Meta's
     * callback before anything is sent again. Meta reports `sent` within
     * seconds of accepting a message, so this matches the first retry.
     */
    public const DOUBT_MINUTES = 1;

    public function __construct(
        private readonly WelcomeSettings $settings,
        private readonly WelcomeRules $rules,
        private readonly WelcomeMessageBuilder $builder,
        private readonly AccountConsent $consents,
    ) {
    }

    /** @return array<string, int> how many rows ended each way */
    public function run(int $limit = 50): array
    {
        $this->recoverInterrupted();
        $this->recoverInterruptedSms();
        $this->reconcileDeliveryFailures();

        $outcomes = [];
        $ids = WhatsappWelcomeSend::query()
            ->where('kind', WhatsappWelcomeSend::KIND_WELCOME)
            ->where('status', WhatsappWelcomeSend::STATUS_PENDING)
            ->where('due_at', '<=', now())
            ->orderBy('due_at')->orderBy('id')
            ->limit($limit)
            ->pluck('id');

        foreach ($ids as $id) {
            $send = $this->claim((int) $id);
            if ($send === null) {
                continue;
            }

            try {
                $outcome = $this->process($send);
            } catch (Throwable $exception) {
                report($exception);
                $outcome = $this->retryLater($send->refresh(), 'exception', countAttempt: true);
            }

            $outcomes[$outcome] = ($outcomes[$outcome] ?? 0) + 1;
        }

        // After the WhatsApp sends, so a number found not to be on WhatsApp a
        // moment ago gets its SMS in the same run.
        $smsIds = WhatsappWelcomeSend::query()
            ->where('kind', WhatsappWelcomeSend::KIND_WELCOME)
            ->where('sms_status', WhatsappWelcomeSend::STATUS_PENDING)
            ->where('sms_due_at', '<=', now())
            ->orderBy('sms_due_at')->orderBy('id')
            ->limit($limit)
            ->pluck('id');

        foreach ($smsIds as $id) {
            $send = $this->claimSms((int) $id);
            if ($send === null) {
                continue;
            }

            try {
                $outcome = $this->processSms($send);
            } catch (Throwable $exception) {
                report($exception);
                $outcome = $this->smsInterrupted($send->refresh());
            }

            $outcomes['sms_'.$outcome] = ($outcomes['sms_'.$outcome] ?? 0) + 1;
        }

        return $outcomes;
    }

    /**
     * Send one rule to a number an admin entered, now, outside the queue.
     *
     * Skips the once-per-account and recent-number checks a test exists to
     * get past, but not the opt-out list: someone who replied "הסר" is not
     * messaged for a test either. The admin's own permission is recorded for
     * the number, so the ledger can show why it was allowed.
     */
    public function sendTest(WhatsappWelcomeRule $rule, PhoneNumber $phone, User $admin): WhatsappWelcomeSend
    {
        $this->consents->record($admin, $phone, 'welcome_v1', AccountMessagingConsent::SOURCE_ADMIN_TEST);
        $intent = $rule->intent === WhatsappWelcomeRule::DEFAULT_INTENT ? 'general' : $rule->intent;

        $send = WhatsappWelcomeSend::create([
            'uuid' => (string) Str::uuid(),
            'kind' => WhatsappWelcomeSend::KIND_TEST,
            'requested_by' => $admin->id,
            'recipient_hash' => RecipientConsent::fingerprint($phone),
            'recipient_masked' => $phone->masked(),
            'source' => AccountMessagingConsent::SOURCE_ADMIN_TEST,
            'rule_id' => $rule->id,
            'intent' => $intent,
            'template_slug' => $rule->template_slug,
            'status' => WhatsappWelcomeSend::STATUS_SENDING,
            'due_at' => now(),
        ]);

        $dispatcher = MessageDispatcher::make();
        if (! $dispatcher->accountWelcomeReady()) {
            return $this->finish($send, WhatsappWelcomeSend::STATUS_FAILED, 'channel_unavailable');
        }

        $built = $this->builder->build($rule, $phone, $admin->name, $intent, $rule->template_slug, [
            'user_id' => $admin->id, 'welcome_send' => $send->uuid, 'welcome_kind' => WhatsappWelcomeSend::KIND_TEST,
        ]);
        if ($built['message'] === null) {
            return $this->finish($send, WhatsappWelcomeSend::STATUS_FAILED, $built['reason']);
        }

        $send->forceFill(['attempts' => 1, 'rule_id' => $built['rule']->id])->save();
        $this->record($send, $dispatcher->send($built['message']), test: true);

        return $send->refresh();
    }

    private function process(WhatsappWelcomeSend $send): string
    {
        $settings = $this->settings->all();

        // Settings that could not be read are not an operator's "off": put
        // the row back unchanged and ask again on the next run.
        if ($this->settings->unreadable()) {
            return $this->defer($send, now()->addMinute(), $send->skip_reason);
        }

        if ($settings['mode'] !== WelcomeSettings::MODE_LIVE) {
            return $this->skip($send, 'mode_off');
        }

        $user = $send->user;
        if (! $user instanceof User) {
            return $this->skip($send, 'user_deleted');
        }
        if ($user->blocked_at !== null) {
            return $this->skip($send, 'user_blocked');
        }

        $phone = $user->phone === null ? null : PhoneNumber::parse($user->phone);
        if ($phone === null || ! hash_equals($send->recipient_hash, RecipientConsent::fingerprint($phone))) {
            return $this->skip($send, 'phone_changed');
        }
        if ($this->consents->active($user, $phone, AccountMessagingConsent::PURPOSE_ACCOUNT_WELCOME) === null) {
            return $this->skip($send, 'consent_missing');
        }
        if ($settings['allowed_countries'] !== [] && ! in_array($phone->region, $settings['allowed_countries'], true)) {
            return $this->skip($send, 'country_not_allowed');
        }
        if ($this->suppressed($send->recipient_hash)) {
            return $this->skip($send, 'opted_out');
        }
        if ($this->welcomedRecently($send, (int) $settings['dedupe_days'])) {
            return $this->skip($send, 'duplicate_phone');
        }
        if (($window = $this->capWindow($settings)) !== null) {
            return $this->defer($send, $window, 'capped');
        }

        $dispatcher = MessageDispatcher::make();
        if (! $dispatcher->accountWelcomeReady()) {
            return $this->retryLater($send, 'channel_unavailable', countAttempt: true);
        }

        // An earlier attempt whose outcome was unknown may have arrived. The
        // ledger knows if Meta said so; an attempt still in doubt is given
        // time for Meta's callback before anything is sent again.
        $earlier = $this->earlierAttempt($send);
        if ($earlier['delivered'] !== null) {
            $send->messaging_delivery_id = $earlier['delivered']->id;

            return $this->finish($send, WhatsappWelcomeSend::STATUS_SENT, null, sentAt: now())->status;
        }
        if ($earlier['in_doubt'] !== null) {
            return $this->defer($send, $earlier['in_doubt']->created_at->addMinutes(self::DOUBT_MINUTES), $send->skip_reason);
        }

        [$intent, $slug] = $this->rules->intentFor($user);
        $rule = $this->rules->match($intent, $slug);
        if ($rule === null) {
            return $this->retryLater($send, 'no_rule', countAttempt: true);
        }

        // Late is measured from when the welcome was first due, not from the
        // due time a cap or a retry moved it to: every deferral rewrites
        // due_at, and a held welcome is exactly the one quiet hours protect.
        $firstDue = $send->created_at->toImmutable()->addSeconds((int) $settings['delay_seconds']);
        if ($firstDue->diffInMinutes(now()) > WelcomeQuietHours::LATE_AFTER_MINUTES
            && ($until = WelcomeQuietHours::until(now(), $settings['quiet_hours'])) !== null) {
            return $this->defer($send, $until, 'quiet_hours');
        }

        $built = $this->builder->build($rule, $phone, $user->name, $intent, $slug, [
            'user_id' => $user->id, 'welcome_send' => $send->uuid,
        ]);
        if ($built['message'] === null) {
            return $built['reason'] === 'video_unavailable'
                ? $this->retryLater($send, 'video_unavailable', countAttempt: true)
                : $this->finish($send, WhatsappWelcomeSend::STATUS_FAILED, 'template_error')->status;
        }

        $send->forceFill([
            'rule_id' => $built['rule']->id,
            'intent' => $intent,
            'template_slug' => $slug,
            'attempts' => $send->attempts + 1,
        ])->save();

        return $this->record($send, $dispatcher->send($built['message']));
    }

    private function record(WhatsappWelcomeSend $send, MessageResult $result, bool $test = false): string
    {
        if ($result->deliveryId !== null) {
            $send->messaging_delivery_id = MessagingDelivery::where('uuid', $result->deliveryId)->value('id')
                ?? $send->messaging_delivery_id;
        }

        if ($result->accepted) {
            return $this->finish($send, WhatsappWelcomeSend::STATUS_SENT, null, sentAt: now())->status;
        }

        $code = $result->errorCode;
        $retry = fn (string $reason) => $test
            ? $this->finish($send, WhatsappWelcomeSend::STATUS_FAILED, $reason, $code)->status
            : $this->retryLater($send, $code ?? $reason);

        if ($result->status === 'unavailable') {
            return $retry('channel_unavailable');
        }
        if ($result->status === 'unknown') {
            return $retry('rejected');
        }

        return match (true) {
            $code === 'recipient_opted_out' => $this->skip($send, 'opted_out'),
            $code === 'consent_missing' => $this->skip($send, 'consent_missing'),
            $code === 'rate_limited' => $test
                ? $this->finish($send, WhatsappWelcomeSend::STATUS_FAILED, 'capped', $code)->status
                : $this->defer($send, now()->addMinutes(10), 'capped'),
            $code === self::NOT_ON_WHATSAPP => $this->notOnWhatsapp($send, $code, $test),
            $code === self::FREQUENCY_CAPPED => $this->frequencyCapped($send, $test),
            is_string($code) && str_starts_with($code, '132') => $this->templateError($send, $code),
            $result->retryable => $retry('rejected'),
            default => $this->finish($send, WhatsappWelcomeSend::STATUS_FAILED, 'rejected', $code)->status,
        };
    }

    /**
     * A definitive failure for WhatsApp, and the one case the SMS fallback is
     * for. The SMS is queued on the row, at most once, and decides for itself
     * whether it may go: a test never falls back.
     */
    private function notOnWhatsapp(WhatsappWelcomeSend $send, string $code, bool $test = false): string
    {
        $this->finish($send, WhatsappWelcomeSend::STATUS_FAILED, 'not_on_whatsapp', $code);

        // Conditional on the row itself, not this copy of it: an overlapping
        // run holding an older copy must not put a sent SMS back in the queue.
        if (! $test && $send->kind === WhatsappWelcomeSend::KIND_WELCOME) {
            WhatsappWelcomeSend::whereKey($send->id)
                ->whereNull('sms_status')
                ->update([
                    'sms_status' => WhatsappWelcomeSend::STATUS_PENDING,
                    'sms_due_at' => now(),
                    'sms_reason' => null,
                    'updated_at' => now(),
                ]);
        }

        return $send->status;
    }

    private function frequencyCapped(WhatsappWelcomeSend $send, bool $test, ?CarbonImmutable $failedAt = null): string
    {
        if ($test || $send->frequency_retried_at !== null) {
            return $this->finish($send, WhatsappWelcomeSend::STATUS_FAILED, 'rejected', self::FREQUENCY_CAPPED)->status;
        }

        $send->forceFill([
            'status' => WhatsappWelcomeSend::STATUS_PENDING,
            'due_at' => ($failedAt ?? CarbonImmutable::now())->addDay(),
            'error_code' => self::FREQUENCY_CAPPED,
            'skip_reason' => null,
            'frequency_retried_at' => now(),
        ])->save();

        return 'deferred';
    }

    private function templateError(WhatsappWelcomeSend $send, string $code): string
    {
        Log::error('messaging.welcome.template_rejected', ['error_code' => $code]);

        return $this->finish($send, WhatsappWelcomeSend::STATUS_FAILED, 'template_error', $code)->status;
    }

    private function skip(WhatsappWelcomeSend $send, string $reason): string
    {
        return $this->finish($send, WhatsappWelcomeSend::STATUS_SKIPPED, $reason)->status;
    }

    private function defer(WhatsappWelcomeSend $send, \DateTimeInterface $until, string $reason): string
    {
        $send->forceFill([
            'status' => WhatsappWelcomeSend::STATUS_PENDING,
            'due_at' => $until,
            'skip_reason' => $reason,
        ])->save();

        return 'deferred';
    }

    private function retryLater(WhatsappWelcomeSend $send, string $code, bool $countAttempt = false): string
    {
        $attempts = $send->attempts + ($countAttempt ? 1 : 0);

        if ($attempts > count(self::BACKOFF_SECONDS)) {
            $send->attempts = $attempts;

            return $this->finish($send, WhatsappWelcomeSend::STATUS_FAILED, 'retries_exhausted', $code)->status;
        }

        $send->forceFill([
            'status' => WhatsappWelcomeSend::STATUS_PENDING,
            'attempts' => $attempts,
            'due_at' => now()->addSeconds(self::BACKOFF_SECONDS[max(0, $attempts - 1)]),
            'error_code' => mb_substr($code, 0, 64),
            'skip_reason' => null,
        ])->save();

        return 'retrying';
    }

    private function finish(
        WhatsappWelcomeSend $send,
        string $status,
        ?string $reason,
        ?string $code = null,
        ?\DateTimeInterface $sentAt = null,
    ): WhatsappWelcomeSend {
        $send->forceFill([
            'status' => $status,
            'skip_reason' => $reason,
            'error_code' => $code === null ? null : mb_substr($code, 0, 64),
            'sent_at' => $sentAt ?? $send->sent_at,
        ])->save();

        return $send;
    }

    private function claim(int $id): ?WhatsappWelcomeSend
    {
        // Due again at claim time, not only when listed: an overlapping run
        // may have deferred the row in between.
        $claimed = WhatsappWelcomeSend::whereKey($id)
            ->where('status', WhatsappWelcomeSend::STATUS_PENDING)
            ->where('due_at', '<=', now())
            ->update(['status' => WhatsappWelcomeSend::STATUS_SENDING, 'updated_at' => now()]);

        return $claimed === 1 ? WhatsappWelcomeSend::find($id) : null;
    }

    /** A worker that died mid-send leaves its row `sending`; put it back. */
    private function recoverInterrupted(): void
    {
        WhatsappWelcomeSend::query()
            ->where('status', WhatsappWelcomeSend::STATUS_SENDING)
            ->where('updated_at', '<', now()->subMinutes(self::STUCK_AFTER_MINUTES))
            ->limit(50)
            ->get()
            ->each(function (WhatsappWelcomeSend $send): void {
                $earlier = $this->earlierAttempt($send);
                match (true) {
                    $earlier['delivered'] !== null => $this->finish($send, WhatsappWelcomeSend::STATUS_SENT, null, sentAt: now()),
                    $send->kind === WhatsappWelcomeSend::KIND_TEST => $this->finish($send, WhatsappWelcomeSend::STATUS_FAILED, 'rejected', 'interrupted'),
                    default => $this->retryLater($send, 'interrupted'),
                };
            });
    }

    /**
     * Meta reports most delivery failures later, on the callback, after the
     * request itself was accepted. Carry those onto the welcome row: a number
     * that is not on WhatsApp is a definitive failure, a frequency cap is
     * tried once more a day later.
     */
    private function reconcileDeliveryFailures(): void
    {
        WhatsappWelcomeSend::query()
            ->where('kind', WhatsappWelcomeSend::KIND_WELCOME)
            ->where('status', WhatsappWelcomeSend::STATUS_SENT)
            ->where('sent_at', '>=', now()->subDays(7))
            ->whereHas('delivery', fn ($delivery) => $delivery->where('status', 'failed'))
            ->with('delivery')
            ->limit(100)
            ->get()
            ->each(function (WhatsappWelcomeSend $send): void {
                $code = $send->delivery?->error_code;

                match (true) {
                    $code === self::FREQUENCY_CAPPED => $this->frequencyCapped($send, false, $send->delivery->failed_at),
                    $code === self::NOT_ON_WHATSAPP => $this->notOnWhatsapp($send, $code),
                    is_string($code) && str_starts_with($code, '132') => $this->templateError($send, $code),
                    default => $this->finish($send, WhatsappWelcomeSend::STATUS_FAILED, 'rejected', $code),
                };
            });
    }

    /**
     * What every earlier attempt at this welcome left on the ledger: one
     * Meta accepted or delivered, or one whose outcome is still in doubt.
     *
     * Read from the ledger rows rather than the row's own link, which only
     * names the latest attempt and is written after the HTTP call returns:
     * two ambiguous attempts in a row, or a worker that died mid-send,
     * would otherwise hide an accepted message and send it again.
     *
     * @return array{delivered: ?MessagingDelivery, in_doubt: ?MessagingDelivery}
     */
    private function earlierAttempt(WhatsappWelcomeSend $send): array
    {
        $userId = $send->kind === WhatsappWelcomeSend::KIND_TEST ? $send->requested_by : $send->user_id;
        if ($userId === null) {
            return ['delivered' => null, 'in_doubt' => null];
        }

        $attempts = MessagingDelivery::query()
            ->where('user_id', $userId)
            ->where('purpose', OutboundMessage::PURPOSE_ACCOUNT_WELCOME)
            ->where('channel', OutboundMessage::CHANNEL_WHATSAPP)
            ->where('recipient_hash', $send->recipient_hash)
            ->where('created_at', '>=', $send->created_at)
            ->latest('id')
            ->get();

        return [
            'delivered' => $attempts->first(fn (MessagingDelivery $delivery) => in_array($delivery->status, ['accepted', 'sent', 'delivered', 'read'], true)),
            'in_doubt' => $attempts->first(fn (MessagingDelivery $delivery) => in_array($delivery->status, ['pending', 'unknown'], true)
                && $delivery->created_at->greaterThan(now()->subMinutes(self::DOUBT_MINUTES))),
        ];
    }

    private function suppressed(string $hash, string $channel = OutboundMessage::CHANNEL_WHATSAPP): bool
    {
        return MessagingSuppression::where('channel', $channel)
            ->where('recipient_hash', $hash)
            ->first()?->isActive() === true;
    }

    /** Whether another account's welcome reached this number lately, on WhatsApp or by SMS. */
    private function welcomedRecently(WhatsappWelcomeSend $send, int $days): bool
    {
        if ($days <= 0) {
            return false;
        }

        $since = now()->subDays($days);

        return WhatsappWelcomeSend::query()
            ->where('kind', WhatsappWelcomeSend::KIND_WELCOME)
            ->where('recipient_hash', $send->recipient_hash)
            ->whereKeyNot($send->id)
            ->where(fn ($reached) => $reached
                ->where(fn ($whatsapp) => $whatsapp->where('status', WhatsappWelcomeSend::STATUS_SENT)->where('sent_at', '>=', $since))
                ->orWhere(fn ($sms) => $sms->where('sms_status', WhatsappWelcomeSend::STATUS_SENT)->where('sms_sent_at', '>=', $since)))
            ->exists();
    }

    /**
     * When the next welcome may go out, or null while under both caps. A
     * welcome sent by SMS counts like one sent on WhatsApp.
     */
    private function capWindow(array $settings): ?CarbonImmutable
    {
        foreach (['hourly_cap' => 60, 'daily_cap' => 1440] as $key => $minutes) {
            $since = now()->subMinutes($minutes);
            $times = WhatsappWelcomeSend::query()
                ->where('kind', WhatsappWelcomeSend::KIND_WELCOME)
                ->where('status', WhatsappWelcomeSend::STATUS_SENT)
                ->where('sent_at', '>', $since)
                ->pluck('sent_at')
                ->merge(WhatsappWelcomeSend::query()
                    ->where('kind', WhatsappWelcomeSend::KIND_WELCOME)
                    ->where('sms_status', WhatsappWelcomeSend::STATUS_SENT)
                    ->where('sms_sent_at', '>', $since)
                    ->pluck('sms_sent_at'));

            if ($times->count() >= (int) $settings[$key]) {
                return CarbonImmutable::parse($times->min())->addMinutes($minutes)->addSecond();
            }
        }

        return null;
    }

    private function claimSms(int $id): ?WhatsappWelcomeSend
    {
        $claimed = WhatsappWelcomeSend::whereKey($id)
            ->where('sms_status', WhatsappWelcomeSend::STATUS_PENDING)
            ->where('sms_due_at', '<=', now())
            ->update(['sms_status' => WhatsappWelcomeSend::STATUS_SENDING, 'updated_at' => now()]);

        return $claimed === 1 ? WhatsappWelcomeSend::find($id) : null;
    }

    /**
     * Send the SMS fallback, checking everything again first, in order: the
     * mode and the switch, that WhatsApp really failed for being absent, the
     * account and its number, its SMS permission, the country, both opt-out
     * lists, a recent welcome to the number, the caps, the channel, the rule
     * and, for a late send, quiet hours.
     */
    private function processSms(WhatsappWelcomeSend $send): string
    {
        $settings = $this->settings->all();
        if ($this->settings->unreadable()) {
            return $this->deferSms($send, now()->addMinute(), $send->sms_reason);
        }

        if ($settings['mode'] !== WelcomeSettings::MODE_LIVE) {
            return $this->endSms($send, WhatsappWelcomeSend::STATUS_SKIPPED, 'mode_off');
        }
        if ($settings['sms_fallback'] !== true) {
            return $this->endSms($send, WhatsappWelcomeSend::STATUS_SKIPPED, 'sms_off');
        }
        // Only a welcome WhatsApp could not reach: never after a delivery, nor
        // while an admin's retry is trying WhatsApp again.
        if ($send->status !== WhatsappWelcomeSend::STATUS_FAILED || $send->skip_reason !== 'not_on_whatsapp'
            || in_array($send->delivery?->status, ['sent', 'delivered', 'read'], true)) {
            return $this->endSms($send, WhatsappWelcomeSend::STATUS_SKIPPED, 'not_needed');
        }

        $user = $send->user;
        if (! $user instanceof User) {
            return $this->endSms($send, WhatsappWelcomeSend::STATUS_SKIPPED, 'user_deleted');
        }
        if ($user->blocked_at !== null) {
            return $this->endSms($send, WhatsappWelcomeSend::STATUS_SKIPPED, 'user_blocked');
        }

        $phone = $user->phone === null ? null : PhoneNumber::parse($user->phone);
        if ($phone === null || ! hash_equals($send->recipient_hash, RecipientConsent::fingerprint($phone))) {
            return $this->endSms($send, WhatsappWelcomeSend::STATUS_SKIPPED, 'phone_changed');
        }
        // Granted only by the welcome_v2 notice, which named SMS.
        if ($this->consents->active($user, $phone, AccountMessagingConsent::PURPOSE_ACCOUNT_WELCOME, channel: OutboundMessage::CHANNEL_SMS) === null) {
            return $this->endSms($send, WhatsappWelcomeSend::STATUS_SKIPPED, 'consent_missing');
        }
        if ($settings['allowed_countries'] !== [] && ! in_array($phone->region, $settings['allowed_countries'], true)) {
            return $this->endSms($send, WhatsappWelcomeSend::STATUS_SKIPPED, 'country_not_allowed');
        }
        if ($this->suppressed($send->recipient_hash) || $this->suppressed($send->recipient_hash, OutboundMessage::CHANNEL_SMS)) {
            return $this->endSms($send, WhatsappWelcomeSend::STATUS_SKIPPED, 'opted_out');
        }
        if ($this->welcomedRecently($send, (int) $settings['dedupe_days'])) {
            return $this->endSms($send, WhatsappWelcomeSend::STATUS_SKIPPED, 'duplicate_phone');
        }
        if (! $phone->supportsChannel(OutboundMessage::CHANNEL_SMS)) {
            return $this->endSms($send, WhatsappWelcomeSend::STATUS_SKIPPED, 'sms_unsupported');
        }
        if (($window = $this->capWindow($settings)) !== null) {
            return $this->deferSms($send, $window, 'capped');
        }

        $dispatcher = MessageDispatcher::make();
        if (! $dispatcher->accountWelcomeSmsReady()) {
            return $this->endSms($send, WhatsappWelcomeSend::STATUS_SKIPPED, 'channel_unavailable');
        }

        // Whatever queued this row again, an attempt Micropay accepted, or
        // one whose outcome is unknown, means the SMS may already be there.
        $earlier = $this->earlierSms($send);
        if ($earlier !== null && $earlier->status !== 'failed') {
            $send->sms_delivery_id = $earlier->id;
            if ($earlier->status === 'pending' || $earlier->status === 'unknown') {
                return $this->endSms($send, WhatsappWelcomeSend::STATUS_FAILED, 'unknown');
            }
            $send->sms_sent_at ??= $earlier->accepted_at ?? now();

            return $this->endSms($send, WhatsappWelcomeSend::STATUS_SENT, null);
        }

        // The tutorial the WhatsApp attempt chose, so both channels promise
        // the same video; a rule deleted since then gives way to the match.
        $intent = $send->intent ?? 'general';
        $rule = $send->rule ?? $this->rules->match($intent, $send->template_slug);
        if ($rule === null) {
            return $this->endSms($send, WhatsappWelcomeSend::STATUS_SKIPPED, 'no_rule');
        }

        $firstDue = $send->created_at->toImmutable()->addSeconds((int) $settings['delay_seconds']);
        if ($firstDue->diffInMinutes(now()) > WelcomeQuietHours::LATE_AFTER_MINUTES
            && ($until = WelcomeQuietHours::until(now(), $settings['quiet_hours'])) !== null) {
            return $this->deferSms($send, $until, 'quiet_hours');
        }

        $send->forceFill(['sms_attempts' => $send->sms_attempts + 1])->save();

        return $this->recordSms($send, $dispatcher->send(WelcomeSms::message($rule, $phone, $user->name, $intent, [
            'user_id' => $user->id, 'welcome_send' => $send->uuid,
        ])));
    }

    private function recordSms(WhatsappWelcomeSend $send, MessageResult $result): string
    {
        if ($result->deliveryId !== null) {
            $send->sms_delivery_id = MessagingDelivery::where('uuid', $result->deliveryId)->value('id')
                ?? $send->sms_delivery_id;
        }

        if ($result->accepted) {
            $send->sms_sent_at = now();

            return $this->endSms($send, WhatsappWelcomeSend::STATUS_SENT, null);
        }

        $code = $result->errorCode;

        return match (true) {
            $result->status === 'unavailable' => $this->endSms($send, WhatsappWelcomeSend::STATUS_SKIPPED, 'channel_unavailable'),
            // Micropay may have sent it; at most once means never again.
            $result->status === 'unknown' => $this->endSms($send, WhatsappWelcomeSend::STATUS_FAILED, 'unknown'),
            $code === 'recipient_opted_out' => $this->endSms($send, WhatsappWelcomeSend::STATUS_SKIPPED, 'opted_out'),
            $code === 'consent_missing' => $this->endSms($send, WhatsappWelcomeSend::STATUS_SKIPPED, 'consent_missing'),
            $code === 'phone_not_sms_capable' => $this->endSms($send, WhatsappWelcomeSend::STATUS_SKIPPED, 'sms_unsupported'),
            $code === 'rate_limited' => $this->deferSms($send, now()->addMinutes(10), 'capped'),
            $code === 'insufficient_credit' => $this->insufficientCredit($send),
            $result->retryable && $send->sms_attempts <= count(self::BACKOFF_SECONDS) => $this->deferSms(
                $send, now()->addSeconds(self::BACKOFF_SECONDS[max(0, $send->sms_attempts - 1)]), 'retrying'),
            default => $this->endSms($send, WhatsappWelcomeSend::STATUS_FAILED, 'rejected'),
        };
    }

    private function insufficientCredit(WhatsappWelcomeSend $send): string
    {
        Log::error('messaging.welcome.sms_insufficient_credit');

        return $this->endSms($send, WhatsappWelcomeSend::STATUS_FAILED, 'insufficient_credit');
    }

    private function endSms(WhatsappWelcomeSend $send, string $status, ?string $reason): string
    {
        $send->forceFill(['sms_status' => $status, 'sms_reason' => $reason])->save();

        return $status;
    }

    private function deferSms(WhatsappWelcomeSend $send, \DateTimeInterface $until, ?string $reason): string
    {
        $send->forceFill([
            'sms_status' => WhatsappWelcomeSend::STATUS_PENDING,
            'sms_due_at' => $until,
            'sms_reason' => $reason,
        ])->save();

        return 'deferred';
    }

    /**
     * An SMS whose worker died, or threw, is judged by the ledger: accepted
     * means sent, any attempt at all means it may have gone, and only a row
     * that never reached Micropay is tried again.
     */
    private function smsInterrupted(WhatsappWelcomeSend $send): string
    {
        $attempt = $this->earlierSms($send);

        if ($attempt === null) {
            // Nothing reached Micropay, so trying again is safe, a few times.
            $send->sms_attempts++;

            return $send->sms_attempts > count(self::BACKOFF_SECONDS)
                ? $this->endSms($send, WhatsappWelcomeSend::STATUS_FAILED, 'interrupted')
                : $this->deferSms($send, now()->addSeconds(self::BACKOFF_SECONDS[$send->sms_attempts - 1]), 'interrupted');
        }

        $send->sms_delivery_id = $attempt->id;
        if (in_array($attempt->status, ['accepted', 'sent', 'delivered', 'read'], true)) {
            $send->sms_sent_at ??= $attempt->accepted_at ?? now();

            return $this->endSms($send, WhatsappWelcomeSend::STATUS_SENT, null);
        }

        return $this->endSms($send, WhatsappWelcomeSend::STATUS_FAILED, 'interrupted');
    }

    /** The latest SMS attempt the ledger holds for this welcome, if any. */
    private function earlierSms(WhatsappWelcomeSend $send): ?MessagingDelivery
    {
        if ($send->user_id === null) {
            return null;
        }

        return MessagingDelivery::query()
            ->where('user_id', $send->user_id)
            ->where('purpose', OutboundMessage::PURPOSE_ACCOUNT_WELCOME)
            ->where('channel', OutboundMessage::CHANNEL_SMS)
            ->where('recipient_hash', $send->recipient_hash)
            ->where('created_at', '>=', $send->created_at)
            ->latest('id')
            ->first();
    }

    private function recoverInterruptedSms(): void
    {
        WhatsappWelcomeSend::query()
            ->where('sms_status', WhatsappWelcomeSend::STATUS_SENDING)
            ->where('updated_at', '<', now()->subMinutes(self::STUCK_AFTER_MINUTES))
            ->limit(50)
            ->get()
            ->each(fn (WhatsappWelcomeSend $send) => $this->smsInterrupted($send));
    }
}
