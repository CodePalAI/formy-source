<?php

namespace App\Service\Integrations;

use App\Models\User;
use App\Models\Workspace;
use Illuminate\Support\Carbon;

/**
 * A reviewed exception to the new-account email limit
 * (EmailIntegration::riskLimitReached).
 *
 * An admin who has looked at a brand-new account and judged it genuine can let
 * its email notifications reach outside recipients before the three days are
 * up. The marker lives in the account's `meta`, set and cleared only from the
 * admin console (UserEmailRiskExemptionController, audited on every toggle).
 *
 * Deliberately not an account feature flag: flags are inputs to the native
 * entitlement seal (NativeEntitlementManifest), so adding one needs a re-seal,
 * and this is a support lever, not an entitlement.
 */
final class EmailRiskExemption
{
    public const META_KEY = 'email_risk_exempt';

    /** The new-account window the limit applies in (User::getIsRiskyAttribute). */
    public const WINDOW_DAYS = 3;

    /**
     * The marker on one account: who exempted it, when and why.
     *
     * @return array{by: ?int, at: string, reason: ?string}|null
     */
    public static function forUser(User $user): ?array
    {
        $marker = data_get($user->meta, self::META_KEY);

        return is_array($marker) && is_string($marker['at'] ?? null) && $marker['at'] !== ''
            ? [
                'by' => isset($marker['by']) ? (int) $marker['by'] : null,
                'at' => $marker['at'],
                'reason' => isset($marker['reason']) ? (string) $marker['reason'] : null,
            ]
            : null;
    }

    /** Whether any owner of the workspace holds the marker. */
    public static function covers(Workspace $workspace): bool
    {
        return $workspace->owners()->get(['users.id', 'users.meta'])
            ->contains(fn (User $owner): bool => self::forUser($owner) !== null);
    }

    public static function set(User $user, bool $exempt, User $actor, ?string $reason = null): void
    {
        $meta = (array) ($user->meta ?? []);
        if ($exempt) {
            $meta[self::META_KEY] = [
                'by' => $actor->id,
                'at' => now()->toIso8601String(),
                'reason' => $reason,
            ];
        } else {
            unset($meta[self::META_KEY]);
        }

        $user->forceFill(['meta' => $meta])->save();
    }

    /** When the new-account window ends for this account, or null once it has. */
    public static function windowEndsAt(User $user): ?Carbon
    {
        $ends = $user->created_at?->copy()->addDays(self::WINDOW_DAYS);

        return $ends !== null && $ends->isFuture() ? Carbon::instance($ends) : null;
    }
}
