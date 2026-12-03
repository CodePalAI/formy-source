<?php

namespace App\Service\Admin;

use App\Service\FeatureFlags\FeatureFlags;
use Illuminate\Database\Eloquent\Builder;

class UserDirectoryFilters
{
    public static function status(Builder $query, string $status): Builder
    {
        return match ($status) {
            'blocked' => $query->whereNotNull('blocked_at'),
            'active' => $query->whereNull('blocked_at')->whereNotNull('email_verified_at'),
            'verified' => $query->whereNotNull('email_verified_at'),
            'unverified' => $query->whereNull('email_verified_at'),
            default => $query,
        };
    }

    public static function partner(Builder $query, string $partner): Builder
    {
        if ($partner === '' || $partner === 'all') {
            return $query;
        }

        if (! in_array($partner, PartnerConnectionPresenter::PARTNER_FILTERS, true)) {
            return $query;
        }

        PartnerConnectionPresenter::constrainUser($query, $partner);

        return $query;
    }

    public static function signup(Builder $query, string $signup): Builder
    {
        $since = match ($signup) {
            '24h' => now()->subDay(),
            '7d' => now()->subDays(7),
            '30d' => now()->subDays(30),
            '90d' => now()->subDays(90),
            '1y' => now()->subYear(),
            default => null,
        };

        return $since === null ? $query : $query->where('created_at', '>=', $since);
    }

    public static function role(Builder $query, string $role): Builder
    {
        // Roles are exact configured email matches, not workspace roles.
        $admins = (array) config('opnform.admin_emails', []);
        $moderators = (array) config('opnform.moderator_emails', []);
        $staff = array_values(array_unique(array_merge($admins, $moderators)));

        return match ($role) {
            'admin' => $query->whereIn('email', $admins),
            'moderator' => $query->whereIn('email', $moderators)->whereNotIn('email', $admins),
            'user' => $query->whereNotIn('email', $staff),
            'staff' => $query->whereIn('email', $staff),
            default => $query,
        };
    }

    public static function twoFactor(Builder $query, string $state): Builder
    {
        return match ($state) {
            'enabled' => $query->whereHas('twoFactorAuth', self::enabledTwoFactor(...)),
            'disabled' => $query->whereDoesntHave('twoFactorAuth', self::enabledTwoFactor(...)),
            default => $query,
        };
    }

    public static function enabledTwoFactor(Builder $query): Builder
    {
        // An unconfirmed setup has a secret, but does not enable 2FA.
        return $query->whereNotNull('enabled_at');
    }

    public static function featureFlag(Builder $query, string $flag): Builder
    {
        if ($flag === 'all' || $flag === '') {
            return $query;
        }

        return $query->whereHas('featureFlags', function (Builder $flags) use ($flag): void {
            self::enabledFeatureFlags($flags);

            if ($flag !== 'any') {
                $flags->where('flag', $flag);
            }
        });
    }

    public static function enabledFeatureFlags(Builder $query): Builder
    {
        return $query->where('enabled', true)->whereIn('flag', FeatureFlags::knownKeys());
    }
}
