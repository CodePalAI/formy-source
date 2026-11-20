<?php

namespace App\Service\Auth;

use App\Models\User;
use Illuminate\Support\Facades\Cache;

/**
 * RegistrationPolicy
 *
 * Single answer to "may a brand-new account be created right now?".
 *
 * This used to be decided twice, independently: RegisterController answered it
 * for the email/password form, and OAuthUserService answered it for the social
 * buttons. The two drifted, and the drift was invisible because each half only
 * looked correct next to itself.
 *
 * The hosted formy.co.il runs SELF_HOSTED=true with
 * FORMY_ALLOW_PUBLIC_REGISTRATION=true (see config/formy.php — the self-hosted
 * flag also controls ~15 unrelated behaviors, so it is deliberately left on).
 * RegisterController honored the public-registration override; the OAuth path
 * only looked at `app.self_hosted` and so answered "no" to every social sign-up
 * in production. Anyone clicking "continue with Google" as a new user got a 422.
 * That is the exact class of bug a shared policy exists to prevent, so both
 * callers now ask this object instead of re-deriving the rules.
 */
class RegistrationPolicy
{
    /**
     * Whether a new account may be created.
     *
     * @param bool $hasInvite Whether the request carries a non-empty workspace
     *                        invite token. Callers must pass the *validated*
     *                        presence, not merely that the key was sent —
     *                        see allowsFromRegistrationPayload().
     */
    public function allowsNewAccount(bool $hasInvite = false): bool
    {
        // Explicit operator opt-in always wins. This is what makes the hosted
        // deployment work without flipping `app.self_hosted`.
        if (config('formy.allow_public_registration', false)) {
            return true;
        }

        // A managed/cloud install is open by default.
        if (! config('app.self_hosted', true)) {
            return true;
        }

        // An existing member vouched for this person by inviting them, so a
        // closed instance still accepts them.
        if ($hasInvite) {
            return true;
        }

        // Nobody has claimed this instance yet: this is the setup admin.
        return ! $this->instanceHasAnyUser();
    }

    /**
     * Convenience wrapper for the email/password registration payload.
     *
     * Deliberately `! empty()` rather than `array_key_exists()`. The controller
     * previously keyed off mere presence, so a request carrying
     * `invite_token: null` satisfied the check while WorkspaceInviteService
     * — which treats an empty token as "no invite" — happily provisioned a
     * personal workspace. That combination let anyone register on an instance
     * whose operator had closed registration, by sending one null field.
     * Everywhere else in the codebase an invite means a *usable* token, and now
     * so does this.
     */
    public function allowsFromRegistrationPayload(array $data): bool
    {
        return $this->allowsNewAccount(! empty($data['invite_token']));
    }

    /**
     * Whether terms-of-service consent must be recorded at registration.
     *
     * Consent is a cloud/multi-tenant concern: it is required exactly when the
     * deployment is signing up members of the public. A genuinely closed
     * self-hosted instance provisioning its own staff does not need it.
     */
    public function requiresTermsConsent(): bool
    {
        return $this->signsUpThePublic();
    }

    public const PHONE_OFF = 'off';

    public const PHONE_OPTIONAL = 'optional';

    public const PHONE_REQUIRED = 'required';

    /**
     * How a new account's mobile number is treated: `off`, `optional` or
     * `required` (`formy.registration_phone`).
     *
     * Always `off` on an instance that does not sign up the public. That is
     * what "self-hosted" means here, and not `app.self_hosted` alone: the
     * hosted formy.co.il runs with that flag on and public registration opted
     * in, so reading the flag by itself would switch the feature off exactly
     * where it is meant to run. An unknown value also reads as `off`, so a
     * typo in the environment can never hold sign-ups at a phone step.
     */
    public function phoneMode(): string
    {
        if (! $this->signsUpThePublic()) {
            return self::PHONE_OFF;
        }

        $mode = strtolower(trim((string) config('formy.registration_phone', self::PHONE_OFF)));

        return in_array($mode, [self::PHONE_OPTIONAL, self::PHONE_REQUIRED], true) ? $mode : self::PHONE_OFF;
    }

    /**
     * Whether this deployment creates accounts for members of the public, as
     * opposed to a closed self-hosted instance provisioning its own staff.
     */
    private function signsUpThePublic(): bool
    {
        return (bool) config('formy.allow_public_registration', false)
            || ! config('app.self_hosted', true);
    }

    /**
     * Whether this instance has any user at all.
     *
     * Cached forever on the positive result, matching FeatureFlagsController:
     * the answer flips exactly once in an instance's life and never reverts, so
     * re-querying forever would turn a transient database blip into a failed
     * sign-up on an otherwise healthy path.
     */
    private function instanceHasAnyUser(): bool
    {
        if (Cache::get('formy:setup_done', false)) {
            return true;
        }

        if (! User::max('id')) {
            return false;
        }

        Cache::forever('formy:setup_done', true);

        return true;
    }
}
