<?php

namespace App\Listeners\Messaging;

use App\Events\Auth\UserPhoneAdded;
use App\Models\Messaging\AccountMessagingConsent;
use App\Models\Messaging\WhatsappWelcomeSend;
use App\Models\User;
use App\Services\Messaging\AccountConsent;
use App\Services\Messaging\PhoneNumber;
use App\Services\Messaging\RecipientConsent;
use App\Services\Messaging\Welcome\WelcomeRules;
use App\Services\Messaging\Welcome\WelcomeSettings;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Support\Str;
use Throwable;

/**
 * Queues the WhatsApp welcome for an account's first number.
 *
 * Writes a row whatever happens: `pending` with its due time, or `skipped`
 * with the reason (the welcome is off, or the notice the person saw granted
 * no WhatsApp message), so the admin log can answer "why did they not get
 * it". An account is welcomed once, ever; a second number never queues a
 * second row.
 *
 * Never fails the request that saved the number. That request has already
 * committed an account; a welcome that could not be queued is reported and
 * the account carries on without it.
 */
final class QueueWhatsappWelcome
{
    public function __construct(
        private readonly WelcomeSettings $settings,
        private readonly WelcomeRules $rules,
        private readonly AccountConsent $consents,
    ) {
    }

    public function handle(UserPhoneAdded $event): void
    {
        try {
            $this->queue($event);
        } catch (UniqueConstraintViolationException) {
            // Two first numbers raced; the other request queued the welcome.
        } catch (Throwable $exception) {
            report($exception);
        }
    }

    private function queue(UserPhoneAdded $event): void
    {
        $user = User::find($event->userId);
        $phone = $user?->phone === null ? null : PhoneNumber::parse($user->phone);

        if ($phone === null || WhatsappWelcomeSend::where('user_id', $user->id)->exists()) {
            return;
        }

        [$intent, $slug] = $this->rules->intentFor($user);
        $settings = $this->settings->all();
        $reason = match (true) {
            $this->consents->active($user, $phone, AccountMessagingConsent::PURPOSE_ACCOUNT_WELCOME) === null => 'consent_missing',
            // Settings that could not be read are not an operator's "off":
            // queue it, and the runner checks the mode again when it is due.
            $this->settings->unreadable() => null,
            $settings['mode'] !== WelcomeSettings::MODE_LIVE => 'mode_off',
            default => null,
        };

        WhatsappWelcomeSend::create([
            'uuid' => (string) Str::uuid(),
            'kind' => WhatsappWelcomeSend::KIND_WELCOME,
            'user_id' => $user->id,
            'recipient_hash' => RecipientConsent::fingerprint($phone),
            'recipient_masked' => $phone->masked(),
            'source' => $event->source,
            'rule_id' => $this->rules->match($intent, $slug)?->id,
            'intent' => $intent,
            'template_slug' => $slug,
            'status' => $reason === null ? WhatsappWelcomeSend::STATUS_PENDING : WhatsappWelcomeSend::STATUS_SKIPPED,
            'skip_reason' => $reason,
            'due_at' => now()->addSeconds((int) $settings['delay_seconds']),
        ]);
    }
}
