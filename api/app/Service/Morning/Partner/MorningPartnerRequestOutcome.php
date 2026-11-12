<?php

namespace App\Service\Morning\Partner;

/**
 * Every way a request to connect a Morning user can end.
 *
 * Morning answers `POST /partners/users/connection` with a provider error
 * code (Hebrew text in the spec's Errors section). Each one a customer can
 * act on gets its own case and its own Hebrew next step; the partner-side
 * failures (inactive partner account, a missing or rejected partner code)
 * are Formy's problem, raise error-level telemetry, and read to the customer
 * as "Morning is unavailable right now".
 */
enum MorningPartnerRequestOutcome: string
{
    case SENT = 'sent';
    /** 2003 — no Morning user with this email. */
    case NOT_A_MORNING_USER = 'not_a_morning_user';
    /** 2000 — the Morning account is not active yet. */
    case ACCOUNT_NOT_ACTIVE = 'account_not_active';
    /** 2001 — the Morning user is blocked. */
    case USER_BLOCKED = 'user_blocked';
    /** 1010 — an identical request already exists. */
    case ALREADY_PENDING = 'already_pending';
    /** 3007 — Formy's daily partner-connection quota is spent. */
    case DAILY_QUOTA = 'daily_quota';
    /**
     * 3008 — Morning cannot activate a connection for this account. The live
     * sandbox test showed this is also what an email with no Morning account
     * gets (not 2003), so the owner is first told to check the address.
     */
    case CANNOT_ACTIVATE = 'cannot_activate';
    /** 1006 — the Morning subscription must be renewed. */
    case SUBSCRIPTION_RENEWAL = 'subscription_renewal';
    /** 1015 — there is a debt on the Morning account. */
    case ACCOUNT_DEBT = 'account_debt';
    /** 1012 — the Morning plan does not allow this. */
    case PLAN_TOO_LOW = 'plan_too_low';
    /** 1003 — no active business on the Morning account. */
    case NO_ACTIVE_BUSINESS = 'no_active_business';
    /** 1102 / 1120 — Morning rejected the email address itself. */
    case INVALID_EMAIL = 'invalid_email';
    /** 403 without a known code — Formy's partner account is inactive. */
    case PARTNER_UNAVAILABLE = 'partner_unavailable';
    /** 401, or a partner code / callback URL Formy cannot use. */
    case PARTNER_MISCONFIGURED = 'partner_misconfigured';
    /** 429 from Morning. */
    case RATE_LIMITED = 'rate_limited';
    /** 5xx, a timeout, or no connection at all. */
    case MORNING_UNAVAILABLE = 'morning_unavailable';
    /** Any other refusal; Morning's own (Hebrew) message is shown. */
    case REJECTED = 'rejected';
    /** Formy is still asking Morning to remove a previous connection. */
    case DISCONNECT_IN_PROGRESS = 'disconnect_in_progress';

    /**
     * Morning refused a duplicate (1010) and the request already waiting for
     * this email was sent from another workspace. Approving it would connect
     * that workspace, so the owner is told not to.
     */
    case REQUESTED_ELSEWHERE = 'requested_elsewhere';

    /**
     * This workspace already has a working connection for this Morning
     * account. Morning sends an approval email for a second request but its
     * link does not work while a key is active (live sandbox test), so Formy
     * does not ask.
     */
    case ALREADY_CONNECTED_HERE = 'already_connected_here';

    /** As above, but the working connection belongs to another workspace. */
    case ALREADY_CONNECTED_ELSEWHERE = 'already_connected_elsewhere';

    public static function fromProviderCode(?int $code): ?self
    {
        return match ($code) {
            2003 => self::NOT_A_MORNING_USER,
            2000 => self::ACCOUNT_NOT_ACTIVE,
            2001 => self::USER_BLOCKED,
            1010 => self::ALREADY_PENDING,
            3007 => self::DAILY_QUOTA,
            3008 => self::CANNOT_ACTIVATE,
            1006 => self::SUBSCRIPTION_RENEWAL,
            1015 => self::ACCOUNT_DEBT,
            1012 => self::PLAN_TOO_LOW,
            1003 => self::NO_ACTIVE_BUSINESS,
            1102, 1120 => self::INVALID_EMAIL,
            default => null,
        };
    }

    public function isSent(): bool
    {
        return $this === self::SENT;
    }

    /**
     * No answer, or a server error: Morning may have accepted the request and
     * emailed the owner before the answer was lost, so the request stays open
     * for an approval — it is just never reported as sent.
     */
    public function deliveryUncertain(): bool
    {
        return $this === self::MORNING_UNAVAILABLE;
    }

    /**
     * Failures that are Formy's to fix, not the customer's.
     */
    public function isPartnerSide(): bool
    {
        return in_array($this, [self::PARTNER_UNAVAILABLE, self::PARTNER_MISCONFIGURED], true);
    }

    public function messageKey(): string
    {
        return 'messages.morning.partner.outcomes.' . $this->value;
    }

    /**
     * The status the owner-facing endpoint answers with. The client branches
     * on `outcome`, never on this, but a meaningful status keeps logs and
     * proxies honest.
     */
    public function httpStatus(): int
    {
        return match ($this) {
            self::SENT => 201,
            self::ALREADY_PENDING, self::DISCONNECT_IN_PROGRESS, self::REQUESTED_ELSEWHERE,
            self::ALREADY_CONNECTED_HERE, self::ALREADY_CONNECTED_ELSEWHERE => 409,
            self::DAILY_QUOTA, self::RATE_LIMITED => 429,
            self::PARTNER_UNAVAILABLE, self::PARTNER_MISCONFIGURED, self::MORNING_UNAVAILABLE => 503,
            default => 422,
        };
    }
}
