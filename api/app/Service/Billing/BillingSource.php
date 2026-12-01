<?php

namespace App\Service\Billing;

use App\Models\Billing\ProGrantOffer;
use App\Models\Billing\Subscription;
use App\Models\User;
use App\Service\Admin\AdminSubscriptionService;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Collection;

/**
 * Where a subscription, or an account's current plan, actually comes from.
 *
 * A `subscriptions` row with `status = active` can be four different things:
 * a customer paying us through Paddle, a Paddle trial with a card on file, the
 * cardless signature-form trial, or a plan a staff member gave away. All four
 * render the same tier, and before this class the backoffice counted all four
 * as "paying".
 *
 * - `paid`: a real Paddle subscription that is past (or never had) a trial.
 * - `paddle_trial`: a Paddle subscription still `trialing`. A card is on file
 *   and Paddle charges it when `trial_ends_at` arrives unless it is cancelled.
 * - `app_trial`: the signature-form trial. A synthetic `manual_` grant tracked
 *   by a {@see ProGrantOffer::SOURCE_TRIAL} offer. No card; it never charges.
 * - `staff_grant`: any other synthetic `manual_` grant, including a trial that
 *   a staff member later extended.
 * - `license`: a lifetime licence. Account-level only; it has no row here.
 *
 * Same discipline as {@see SubscriptionState}: the PHP derivation and its SQL
 * mirror sit next to each other, so a badge, a filter and a count can never
 * disagree about which bucket a row is in.
 */
class BillingSource
{
    public const PAID = 'paid';
    public const PADDLE_TRIAL = 'paddle_trial';
    public const APP_TRIAL = 'app_trial';
    public const STAFF_GRANT = 'staff_grant';
    public const LICENSE = 'license';

    /** Filter-only: both trial kinds together. */
    public const TRIAL = 'trial';

    /**
     * Sources a subscription row can have.
     *
     * @return array<int, string>
     */
    public static function subscriptionSources(): array
    {
        return [self::PAID, self::PADDLE_TRIAL, self::APP_TRIAL, self::STAFF_GRANT];
    }

    /**
     * Sources an account can have, in precedence order. When an account holds
     * more than one, the first one it holds wins, so every account sits in
     * exactly one bucket and the buckets add up.
     *
     * @return array<int, string>
     */
    public static function userSources(): array
    {
        return [self::PAID, self::LICENSE, self::PADDLE_TRIAL, self::APP_TRIAL, self::STAFF_GRANT];
    }

    public static function isManual(Subscription $subscription): bool
    {
        return str_starts_with((string) $subscription->paddle_id, AdminSubscriptionService::MANUAL_PREFIX);
    }

    public static function forSubscription(Subscription $subscription): string
    {
        if (! self::isManual($subscription)) {
            return $subscription->status === Subscription::STATUS_TRIALING ? self::PADDLE_TRIAL : self::PAID;
        }

        return self::isAppTrialGrant($subscription) ? self::APP_TRIAL : self::STAFF_GRANT;
    }

    /**
     * Whether a manual grant is still exactly the signature-form trial.
     *
     * The same rule as {@see AdminSubscriptionService::grantSource()}, made to
     * hold after the grant ends too: a trial offer sits on it, no staff offer
     * does, and nothing pushed its end date past the trial's own. A staff gift
     * during a trial extends the same row, and from then on it is a grant.
     * Reads the eager-loaded `grantOffers` when they are there.
     */
    public static function isAppTrialGrant(Subscription $subscription): bool
    {
        if (! self::isManual($subscription)) {
            return false;
        }

        $offers = $subscription->relationLoaded('grantOffers')
            ? $subscription->grantOffers
            : $subscription->grantOffers()->get();

        if ($offers->contains(fn (ProGrantOffer $offer) => $offer->source !== ProGrantOffer::SOURCE_TRIAL)) {
            return false;
        }

        return $offers->contains(fn (ProGrantOffer $offer) => $offer->source === ProGrantOffer::SOURCE_TRIAL
            && ($subscription->ends_at === null
                || $offer->access_ends_at === null
                || $subscription->ends_at->lessThanOrEqualTo($offer->access_ends_at)));
    }

    /**
     * Where the account's current plan comes from, or null on Free.
     *
     * Only rows that grant access count, which is the `active`, `trialing`
     * and `past_due` statuses {@see User::activeDefaultSubscription()} reads.
     * A past_due plan is still the paid plan the customer is being dunned
     * for, so it reports as paid. Reads the
     * eager-loaded `subscriptions` (and their `grantOffers`) when present.
     */
    public static function forUser(User $user): ?string
    {
        $live = self::liveSubscriptions($user);
        $paddle = $live->reject(fn (Subscription $subscription) => self::isManual($subscription));
        $grants = $live->filter(fn (Subscription $subscription) => self::isManual($subscription)
            && $subscription->status === Subscription::STATUS_ACTIVE);

        return match (true) {
            $paddle->contains(fn (Subscription $subscription) => in_array($subscription->status, [
                Subscription::STATUS_ACTIVE,
                Subscription::STATUS_PAST_DUE,
            ], true)) => self::PAID,
            $user->activeLicense() !== null => self::LICENSE,
            $paddle->contains('status', Subscription::STATUS_TRIALING) => self::PADDLE_TRIAL,
            $grants->contains(fn (Subscription $grant) => self::isAppTrialGrant($grant)) => self::APP_TRIAL,
            $grants->isNotEmpty() => self::STAFF_GRANT,
            default => null,
        };
    }

    /**
     * @return Collection<int, Subscription>
     */
    private static function liveSubscriptions(User $user): Collection
    {
        $statuses = [Subscription::STATUS_ACTIVE, Subscription::STATUS_TRIALING, Subscription::STATUS_PAST_DUE];

        if ($user->relationLoaded('subscriptions')) {
            return $user->subscriptions->whereIn('status', $statuses)->values();
        }

        return $user->subscriptions()->whereIn('status', $statuses)->with('grantOffers')->get();
    }

    /**
     * SQL: the row is a synthetic `manual_` grant. Built from constants only.
     */
    public static function manualSql(): string
    {
        return "(subscriptions.paddle_id like '" . AdminSubscriptionService::MANUAL_PREFIX . "%')";
    }

    /**
     * SQL mirror of {@see self::isAppTrialGrant()}. Built from constants only,
     * so it can sit inside a CASE as well as a WHERE.
     */
    public static function appTrialSql(): string
    {
        $trial = ProGrantOffer::SOURCE_TRIAL;
        $statuses = "'" . ProGrantOffer::STATUS_ACCEPTED . "', '" . ProGrantOffer::STATUS_ENDED . "'";

        return '(' . self::manualSql()
            . ' and exists (select 1 from pro_grant_offers as trial_offers'
            . ' where trial_offers.subscription_id = subscriptions.id'
            . " and trial_offers.source = '{$trial}'"
            . " and trial_offers.status in ({$statuses})"
            . ' and (subscriptions.ends_at is null or trial_offers.access_ends_at is null'
            . ' or subscriptions.ends_at <= trial_offers.access_ends_at))'
            . ' and not exists (select 1 from pro_grant_offers as gift_offers'
            . ' where gift_offers.subscription_id = subscriptions.id'
            . " and gift_offers.source <> '{$trial}'"
            . " and gift_offers.status in ({$statuses})))";
    }

    /**
     * SQL mirror of {@see self::forSubscription()} as a single expression
     * that yields the source name, for grouping. Built from constants only.
     */
    public static function caseSql(): string
    {
        $trialing = Subscription::STATUS_TRIALING;

        return 'case when not ' . self::manualSql()
            . " then (case when subscriptions.status = '{$trialing}' then '" . self::PADDLE_TRIAL . "' else '" . self::PAID . "' end)"
            . ' when ' . self::appTrialSql() . " then '" . self::APP_TRIAL . "'"
            . " else '" . self::STAFF_GRANT . "' end";
    }

    /**
     * SQL: a customer paying through Paddle right now. The `paid` rung of
     * {@see self::forUser()}, for callers that add their own constraints.
     *
     * @param  Builder<Subscription>  $subscriptions
     * @return Builder<Subscription>
     */
    public static function constrainPaying(Builder $subscriptions): Builder
    {
        return $subscriptions->whereRaw('not ' . self::manualSql())
            ->where('subscriptions.status', Subscription::STATUS_ACTIVE);
    }

    /**
     * SQL mirror of {@see self::forSubscription()}. Accepts {@see self::TRIAL}
     * for both trial kinds; anything unknown matches nothing.
     *
     * @param  Builder<Subscription>  $query
     */
    public static function constrain(Builder $query, string $source): void
    {
        match ($source) {
            self::PAID => $query->whereRaw('not ' . self::manualSql())
                ->where('subscriptions.status', '!=', Subscription::STATUS_TRIALING),
            self::PADDLE_TRIAL => $query->whereRaw('not ' . self::manualSql())
                ->where('subscriptions.status', Subscription::STATUS_TRIALING),
            self::APP_TRIAL => $query->whereRaw(self::appTrialSql()),
            self::STAFF_GRANT => $query->whereRaw(self::manualSql())
                ->whereRaw('not ' . self::appTrialSql()),
            self::TRIAL => $query->where(fn ($scope) => $scope
                ->where(fn ($paddle) => self::constrain($paddle, self::PADDLE_TRIAL))
                ->orWhere(fn ($app) => self::constrain($app, self::APP_TRIAL))),
            default => $query->whereRaw('1 = 0'),
        };
    }

    /**
     * SQL mirror of {@see self::forUser()}: accounts whose current plan comes
     * from `$source`. Every source above it in the precedence order is
     * excluded, which is what keeps the buckets disjoint. Accepts
     * {@see self::TRIAL} for both trial kinds.
     *
     * @param  Builder<User>  $users
     */
    public static function constrainUsers(Builder $users, string $source): void
    {
        $ladder = self::userLadder();

        if ($source === self::TRIAL) {
            foreach ([self::PAID, self::LICENSE] as $above) {
                $users->whereDoesntHave(...$ladder[$above]);
            }

            $users->where(fn ($scope) => $scope
                ->whereHas(...$ladder[self::PADDLE_TRIAL])
                ->orWhereHas(...$ladder[self::APP_TRIAL]));

            return;
        }

        if (! isset($ladder[$source])) {
            $users->whereRaw('1 = 0');

            return;
        }

        foreach ($ladder as $key => $predicate) {
            if ($key === $source) {
                $users->whereHas(...$predicate);

                return;
            }

            $users->whereDoesntHave(...$predicate);
        }
    }

    /**
     * Each account-level source as a `[relation, constraint]` pair, in
     * precedence order.
     *
     * @return array<string, array{0: string, 1: \Closure}>
     */
    private static function userLadder(): array
    {
        $paddle = fn ($subscriptions) => $subscriptions->whereRaw('not ' . self::manualSql());
        $grant = fn ($subscriptions) => $subscriptions->whereRaw(self::manualSql())
            ->where('subscriptions.status', Subscription::STATUS_ACTIVE);

        return [
            self::PAID => ['subscriptions', fn ($subscriptions) => self::constrainPaying($subscriptions)],
            self::LICENSE => ['licenses', fn ($licenses) => $licenses->active()],
            self::PADDLE_TRIAL => ['subscriptions', fn ($subscriptions) => $paddle($subscriptions)
                ->where('subscriptions.status', Subscription::STATUS_TRIALING)],
            self::APP_TRIAL => ['subscriptions', fn ($subscriptions) => $grant($subscriptions)
                ->whereRaw(self::appTrialSql())],
            self::STAFF_GRANT => ['subscriptions', fn ($subscriptions) => $grant($subscriptions)
                ->whereRaw('not ' . self::appTrialSql())],
        ];
    }
}
