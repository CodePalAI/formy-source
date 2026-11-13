<?php

namespace App\Observers\Audit;

use App\Models\AdminAuditLog;
use App\Models\User;
use App\Service\Audit\AuditLogger;

/**
 * Account changes that are not sign-ins: the email address moving, the account
 * being blocked, the account going away.
 *
 * The credential columns are the point of the filter here. `password`,
 * `two_factor_secret` and the remember token are reported as *having changed*
 * and never by value — the fact of a password change is the security event,
 * and the value would be a liability sitting in a widely-read table.
 */
class UserAuditObserver
{
    /** Changes worth their own action rather than a line in `changed`. */
    private const CREDENTIAL_ATTRIBUTES = ['password', 'two_factor_secret', 'two_factor_recovery_codes'];

    private const NOISE = ['updated_at', 'last_seen_at', 'remember_token', 'stripe_id', 'trial_ends_at'];

    /**
     * Every action here passes an explicit category, including the ones whose
     * prefix would seem to be enough.
     *
     * `user.` resolves to `admin` by prefix, because the established `user.*`
     * actions (`user.block`, `user.offer_plan`) are things a staff member does
     * *to* an account. These are the opposite — things the account holder does
     * to their own account — and letting them inherit that default files
     * ordinary signups into the administrative trail, where a reviewer counting
     * staff activity would find one row per registration.
     */
    public function created(User $user): void
    {
        AuditLogger::recordAfterCommit('user.account_created', [
            'actor' => $user,
            'target' => $user,
            'category' => AdminAuditLog::CATEGORY_AUTH,
            'summary' => 'User account created.',
            'meta' => array_filter([
                'email' => $user->email,
                'name' => $user->name,
            ], static fn ($value) => $value !== null),
        ]);
    }

    public function updated(User $user): void
    {
        $changed = array_keys($user->getChanges());

        if (array_intersect($changed, self::CREDENTIAL_ATTRIBUTES) !== []) {
            AuditLogger::recordAfterCommit('security.credentials_changed', [
                'target' => $user,
                'category' => AdminAuditLog::CATEGORY_SECURITY,
                'summary' => 'Account credentials changed.',
                'meta' => [
                    // Names only — never the values.
                    'changed' => array_values(array_intersect($changed, self::CREDENTIAL_ATTRIBUTES)),
                ],
            ]);
        }

        if ($user->wasChanged('email')) {
            AuditLogger::recordAfterCommit('user.email_changed', [
                'target' => $user,
                'category' => AdminAuditLog::CATEGORY_AUTH,
                'summary' => 'Email address changed.',
                'meta' => array_filter([
                    'from' => $user->getOriginal('email'),
                    'to' => $user->email,
                ], static fn ($value) => $value !== null),
            ]);
        }

        $rest = array_values(array_diff($changed, self::NOISE, self::CREDENTIAL_ATTRIBUTES, ['email']));
        if ($rest === []) {
            return;
        }

        AuditLogger::recordAfterCommit('user.profile_updated', [
            'target' => $user,
            'category' => AdminAuditLog::CATEGORY_AUTH,
            'summary' => 'User profile updated.',
            'meta' => ['changed' => $rest],
        ]);
    }

    public function deleted(User $user): void
    {
        /*
         * The acting user is resolved from the guard, which on a self-delete is
         * the account that has just been removed — possibly as a different
         * instance than the one deleted here, so the `exists` check inside the
         * logger cannot be relied on to notice on its own.
         *
         * Passing the deleted instance is what makes it safe: it is
         * unambiguously `exists = false`, so the logger drops the foreign key
         * while still recording that a *user* did this and snapshotting who
         * they were. A plain `null` would file an account's own deletion as a
         * guest action.
         */
        $actor = auth('api')->user();
        $isSelfDelete = $actor instanceof User && (int) $actor->id === (int) $user->id;

        AuditLogger::recordAfterCommit('user.account_deleted', array_merge([
            'target' => $user,
            'category' => AdminAuditLog::CATEGORY_AUTH,
            'summary' => 'User account deleted.',
            'meta' => array_filter([
                'email' => $user->email,
                'name' => $user->name,
            ], static fn ($value) => $value !== null),
        ], $isSelfDelete ? ['actor' => $user] : []));
    }
}
