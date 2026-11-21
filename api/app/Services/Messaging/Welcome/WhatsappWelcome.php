<?php

namespace App\Services\Messaging\Welcome;

use App\Models\Messaging\AccountMessagingConsent;
use App\Models\Messaging\MessagingSuppression;
use App\Models\Messaging\WhatsappWelcomeSend;
use App\Models\User;
use App\Services\Messaging\AccountConsent;
use App\Services\Messaging\MessageDispatcher;
use App\Services\Messaging\PhoneNumber;
use App\Services\Messaging\RecipientConsent;
use InvalidArgumentException;

/**
 * The WhatsApp welcome, as the rest of the app sees it: is it being sent, and
 * what will this account receive.
 *
 * Live means both halves: an operator switched it on, and the lane can send
 * (a ready Meta sender with the welcome template configured). The register
 * form, the phone step and the settings page pick the welcome notice only
 * then, so nobody is promised a video that cannot arrive.
 */
final class WhatsappWelcome
{
    public function __construct(
        private readonly WelcomeSettings $settings,
        private readonly WelcomeRules $rules,
        private readonly AccountConsent $consents,
    ) {
    }

    /** Whether a newly given number would really be sent the welcome right now. */
    public function live(): bool
    {
        // The lane first: it is configuration only, so an install without
        // Meta never reads the settings row on a feature-flags request.
        try {
            if (! MessageDispatcher::make()->accountWelcomeReady()) {
                return false;
            }
        } catch (InvalidArgumentException) {
            return false;
        }

        return $this->settings->live();
    }

    /**
     * Whether a number given now under the welcome_v2 notice would be sent the
     * tutorial by SMS if it turns out not to be on WhatsApp: the welcome is
     * live, the operator switched the fallback on, and Micropay can send. The
     * client shows the notice that mentions SMS only then.
     */
    public function smsFallbackLive(): bool
    {
        if (! $this->live() || ! $this->settings->smsFallback()) {
            return false;
        }

        try {
            return MessageDispatcher::make()->accountWelcomeSmsReady();
        } catch (InvalidArgumentException) {
            return false;
        }
    }

    /**
     * What this account's welcome will show, or null when none will be sent:
     * the welcome is not live, the account already had (or was refused) its
     * one welcome, its number opted out or is outside the allowed countries,
     * or it gave its number under a notice that granted no WhatsApp message.
     * An account that has not given a number yet sees what giving one earns.
     *
     * @return array{first_name: string, topic: string, poster_url: ?string}|null
     */
    public function preview(User $user): ?array
    {
        if (! $user->exists || ! $this->live()) {
            return null;
        }

        $send = WhatsappWelcomeSend::where('user_id', $user->id)->first();
        if ($send !== null && in_array($send->status, [WhatsappWelcomeSend::STATUS_SKIPPED, WhatsappWelcomeSend::STATUS_FAILED], true)) {
            return null;
        }

        if ($user->phone !== null) {
            $phone = PhoneNumber::parse($user->phone);
            $countries = $this->settings->all()['allowed_countries'];
            if ($phone === null
                || ($countries !== [] && ! in_array($phone->region, $countries, true))
                || MessagingSuppression::where('channel', 'whatsapp')
                    ->where('recipient_hash', RecipientConsent::fingerprint($phone))->first()?->isActive()
                || $this->consents->active($user, $phone, AccountMessagingConsent::PURPOSE_ACCOUNT_WELCOME) === null) {
                return null;
            }
        } elseif ($send !== null) {
            return null;
        }

        [$intent, $slug] = $this->rules->intentFor($user);
        $rule = $this->rules->match($intent, $slug);

        return $rule === null ? null : [
            'first_name' => WelcomeRules::firstName($user->name),
            'topic' => $rule->topic,
            'poster_url' => WelcomeRules::absoluteUrl($rule->poster_url),
        ];
    }
}
