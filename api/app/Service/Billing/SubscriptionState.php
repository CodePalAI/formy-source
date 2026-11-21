<?php

namespace App\Service\Billing;

use App\Models\Billing\Subscription;
use Carbon\CarbonInterface;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Carbon;

/**
 * Where a subscription actually stands right now.
 *
 * `subscriptions.status` alone is not the answer. Paddle keeps a row `active`
 * while it is scheduled to cancel at period end, keeps it `canceled` through the
 * grace period the customer has already paid for, and — when a webhook is
 * missed or replayed out of order — leaves it `active` with an end date that
 * passed weeks ago. Rendering that column verbatim tells an operator a lapsed
 * subscription is live, which on a revenue screen is worse than showing nothing.
 *
 * So state is derived from the status *and* its dates, in one place, with the
 * SQL mirror of every branch sitting next to it: the status filter and the badge
 * are the same definition, which is the only way "filter by what you see" can
 * stay true across pagination.
 *
 * The {@see BillingSource} matters for the synthetic `manual_` grants, which
 * Paddle never sees. The signature-form trial is a grant that ends on a date,
 * which reads as `canceling` from the columns alone but is a trial: it derives
 * to `trialing`, and its `ends_at` is the trial's end. And a grant has no paid
 * grace period, so a `canceled` one ended when it was revoked, whatever its
 * end date still says.
 */
class SubscriptionState
{
    public const ACTIVE = 'active';
    public const TRIALING = 'trialing';
    public const TRIAL_EXPIRED = 'trial_expired';
    public const PAST_DUE = 'past_due';
    public const PAUSED = 'paused';
    public const PAUSE_SCHEDULED = 'pause_scheduled';
    public const CANCELING = 'canceling';
    public const ENDED = 'ended';

    /** Attention reasons, most urgent first. */
    public const ATTENTION_PAYMENT_FAILED = 'payment_failed';
    public const ATTENTION_TRIAL_EXPIRED = 'trial_expired';
    public const ATTENTION_TRIAL_ENDING = 'trial_ending';
    public const ATTENTION_ENDING_SOON = 'ending_soon';

    /**
     * How far ahead counts as "imminent". A week is the window in which an
     * operator can still do something about a trial or a cancellation.
     */
    public const IMMINENT_DAYS = 7;

    /**
     * Statuses that claim the subscription is still live. Combined with an end
     * date in the past they mean the local row contradicts itself.
     *
     * @var array<int, string>
     */
    private const LIVE_STATUSES = [
        Subscription::STATUS_ACTIVE,
        Subscription::STATUS_TRIALING,
        Subscription::STATUS_PAST_DUE,
    ];

    /**
     * @return array<int, string>
     */
    public static function all(): array
    {
        return [
            self::ACTIVE,
            self::TRIALING,
            self::TRIAL_EXPIRED,
            self::PAST_DUE,
            self::PAUSED,
            self::PAUSE_SCHEDULED,
            self::CANCELING,
            self::ENDED,
        ];
    }

    /**
     * Derived state, from the columns alone so it can be reasoned about (and
     * tested) without a database.
     *
     * Order is the whole design: an end date in the past beats every status,
     * a failing payment beats a scheduled cancellation, and anything left with
     * a future end date is on its way out whatever Paddle still calls it,
     * unless it is the signature-form trial, whose end date is the trial's.
     *
     * `$source` is the row's {@see BillingSource}; null derives from the
     * columns alone, as before sources existed.
     */
    public static function derive(
        ?string $status,
        ?CarbonInterface $trialEndsAt,
        ?CarbonInterface $pausedAt,
        ?CarbonInterface $endsAt,
        ?CarbonInterface $now = null,
        ?string $source = null,
    ): string {
        $now = $now ?: Carbon::now();

        if ($endsAt !== null && $endsAt->lessThanOrEqualTo($now)) {
            return self::ENDED;
        }

        $isGrant = in_array($source, [BillingSource::APP_TRIAL, BillingSource::STAFF_GRANT], true);

        if ($isGrant && $status === Subscription::STATUS_CANCELED) {
            return self::ENDED;
        }

        if ($status === Subscription::STATUS_PAST_DUE) {
            return self::PAST_DUE;
        }

        if ($source === BillingSource::APP_TRIAL && $status === Subscription::STATUS_ACTIVE) {
            return self::TRIALING;
        }

        if ($endsAt !== null) {
            return self::CANCELING;
        }

        if ($status === Subscription::STATUS_PAUSED) {
            return $pausedAt !== null && $pausedAt->greaterThan($now)
                ? self::PAUSE_SCHEDULED
                : self::PAUSED;
        }

        if ($status === Subscription::STATUS_TRIALING) {
            return $trialEndsAt !== null && $trialEndsAt->lessThanOrEqualTo($now)
                ? self::TRIAL_EXPIRED
                : self::TRIALING;
        }

        // Canceled with no end date has nothing left to run.
        if ($status === Subscription::STATUS_CANCELED) {
            return self::ENDED;
        }

        if ($status === Subscription::STATUS_ACTIVE) {
            return self::ACTIVE;
        }

        // A status Paddle grew that we do not know yet: pass it through rather
        // than mislabel it. The client humanises unknown tokens.
        return (string) $status;
    }

    public static function for(Subscription $subscription, ?CarbonInterface $now = null): string
    {
        $now = $now ?: Carbon::now();

        return self::derive(
            $subscription->status,
            $subscription->trial_ends_at,
            $subscription->paused_at,
            $subscription->ends_at,
            $now,
            self::sourceFor($subscription, $now),
        );
    }

    /**
     * The row's source, where it can change the derived state.
     *
     * Only a manual grant still inside its end date needs its offers read
     * (trial or cancellation, revoked or grace). Any other manual grant
     * derives the same from its columns, so a cursor-driven report that does
     * not eager-load `grantOffers` pays no query per row for it.
     */
    private static function sourceFor(Subscription $subscription, CarbonInterface $now): ?string
    {
        if (BillingSource::isManual($subscription)
            && ! $subscription->relationLoaded('grantOffers')
            && ($subscription->ends_at === null || $subscription->ends_at->lessThanOrEqualTo($now))) {
            return null;
        }

        return BillingSource::forSubscription($subscription);
    }

    /**
     * The one thing an operator should do about this row, or null when it is
     * healthy. Healthy rows get no badge at all — a screen where everything is
     * flagged flags nothing.
     */
    public static function attention(Subscription $subscription, ?CarbonInterface $now = null): ?string
    {
        $now = $now ?: Carbon::now();
        $state = self::for($subscription, $now);
        $imminent = $now->copy()->addDays(self::IMMINENT_DAYS);

        return match (true) {
            $state === self::PAST_DUE => self::ATTENTION_PAYMENT_FAILED,
            $state === self::TRIAL_EXPIRED => self::ATTENTION_TRIAL_EXPIRED,
            $state === self::TRIALING
                && ($trialEndsAt = self::trialEndsAt($subscription)) !== null
                && $trialEndsAt->lessThanOrEqualTo($imminent) => self::ATTENTION_TRIAL_ENDING,
            $state === self::CANCELING
                && $subscription->ends_at !== null
                && $subscription->ends_at->lessThanOrEqualTo($imminent) => self::ATTENTION_ENDING_SOON,
            default => null,
        };
    }

    /**
     * When a `trialing` row's trial ends: Paddle's `trial_ends_at`, or for the
     * signature-form trial, which has none, the grant's own end date.
     */
    public static function trialEndsAt(Subscription $subscription): ?CarbonInterface
    {
        return $subscription->trial_ends_at ?? $subscription->ends_at;
    }

    /**
     * The local row disagrees with itself: it ended, yet Paddle's status still
     * says it is running. Almost always a webhook that never landed, and worth
     * showing rather than quietly resolving — the operator is the one who can
     * go and check Paddle.
     */
    public static function isStale(Subscription $subscription, ?CarbonInterface $now = null): bool
    {
        $now = $now ?: Carbon::now();

        return $subscription->ends_at !== null
            && $subscription->ends_at->lessThanOrEqualTo($now)
            && in_array($subscription->status, self::LIVE_STATUSES, true);
    }

    /**
     * SQL mirror of {@see self::derive()}. Filtering has to happen in the
     * database — narrowing a page in PHP would make every count and every page
     * boundary a lie.
     *
     * @param  Builder<Subscription>  $query
     */
    public static function constrain(Builder $query, string $state, ?CarbonInterface $now = null): void
    {
        $now = $now ?: Carbon::now();

        match ($state) {
            // Two ways to be over: the end date has passed, or Paddle canceled
            // it outright without leaving one. `derive()` folds both into
            // `ended`, so the filter has to as well or the state you can see is
            // one you cannot filter by.
            self::ENDED => $query->where(fn ($scope) => $scope
                ->where(fn ($lapsed) => $lapsed
                    ->whereNotNull('subscriptions.ends_at')
                    ->where('subscriptions.ends_at', '<=', $now))
                ->orWhere(fn ($cut) => $cut
                    ->whereNull('subscriptions.ends_at')
                    ->where('subscriptions.status', Subscription::STATUS_CANCELED))
                ->orWhereRaw(self::revokedGrantSql())),

            self::PAST_DUE => self::whereLive($query, $now)
                ->where('subscriptions.status', Subscription::STATUS_PAST_DUE),

            self::CANCELING => $query
                ->where('subscriptions.ends_at', '>', $now)
                ->where('subscriptions.status', '!=', Subscription::STATUS_PAST_DUE)
                ->whereRaw('not ' . self::revokedGrantSql())
                ->whereRaw('not ' . self::activeAppTrialSql()),

            self::PAUSED => $query->whereNull('subscriptions.ends_at')
                ->where('subscriptions.status', Subscription::STATUS_PAUSED)
                ->where(fn ($scope) => $scope
                    ->whereNull('subscriptions.paused_at')
                    ->orWhere('subscriptions.paused_at', '<=', $now)),

            self::PAUSE_SCHEDULED => $query->whereNull('subscriptions.ends_at')
                ->where('subscriptions.status', Subscription::STATUS_PAUSED)
                ->where('subscriptions.paused_at', '>', $now),

            self::TRIALING => $query->where(fn ($either) => $either
                ->where(fn ($paddle) => $paddle
                    ->whereNull('subscriptions.ends_at')
                    ->where('subscriptions.status', Subscription::STATUS_TRIALING)
                    ->where(fn ($scope) => $scope
                        ->whereNull('subscriptions.trial_ends_at')
                        ->orWhere('subscriptions.trial_ends_at', '>', $now)))
                ->orWhere(fn ($app) => self::whereLive($app, $now)
                    ->whereRaw(self::activeAppTrialSql()))),

            self::TRIAL_EXPIRED => $query->whereNull('subscriptions.ends_at')
                ->where('subscriptions.status', Subscription::STATUS_TRIALING)
                ->whereNotNull('subscriptions.trial_ends_at')
                ->where('subscriptions.trial_ends_at', '<=', $now),

            self::ACTIVE => $query->whereNull('subscriptions.ends_at')
                ->where('subscriptions.status', Subscription::STATUS_ACTIVE)
                ->whereRaw('not ' . self::activeAppTrialSql()),

            // An unknown state token can only be a raw status we pass through —
            // and, like every non-`ended` branch, only while it is still live.
            default => self::whereLive($query, $now)->where('subscriptions.status', $state),
        };
    }

    /**
     * Rows needing an operator: the SQL mirror of {@see self::attention()}.
     *
     * @param  Builder<Subscription>  $query
     */
    public static function constrainAttention(Builder $query, ?CarbonInterface $now = null): void
    {
        $now = $now ?: Carbon::now();
        $imminent = $now->copy()->addDays(self::IMMINENT_DAYS);

        $query->where(function ($outer) use ($now, $imminent) {
            $outer
                ->where(fn ($scope) => self::constrain($scope, self::PAST_DUE, $now))
                ->orWhere(fn ($scope) => self::constrain($scope, self::TRIAL_EXPIRED, $now))
                ->orWhere(function ($scope) use ($now, $imminent) {
                    self::constrain($scope, self::TRIALING, $now);
                    // Mirrors trialEndsAt(): Paddle's trial end, else the
                    // signature-form trial's end date.
                    $scope->where(fn ($ending) => $ending
                        ->where(fn ($paddle) => $paddle
                            ->whereNotNull('subscriptions.trial_ends_at')
                            ->where('subscriptions.trial_ends_at', '<=', $imminent))
                        ->orWhere(fn ($app) => $app
                            ->whereNull('subscriptions.trial_ends_at')
                            ->whereNotNull('subscriptions.ends_at')
                            ->where('subscriptions.ends_at', '<=', $imminent)));
                })
                ->orWhere(function ($scope) use ($now, $imminent) {
                    self::constrain($scope, self::CANCELING, $now);
                    $scope->where('subscriptions.ends_at', '<=', $imminent);
                });
        });
    }

    /**
     * SQL: a revoked manual grant (`canceled`, whatever its end date says).
     * Built from constants only, so it also fits the urgency CASE.
     */
    public static function revokedGrantSql(): string
    {
        return '(' . BillingSource::manualSql() . " and subscriptions.status = '" . Subscription::STATUS_CANCELED . "')";
    }

    /**
     * SQL: the signature-form trial while its grant is still `active`. Built
     * from constants only, so it also fits the urgency CASE.
     */
    public static function activeAppTrialSql(): string
    {
        return '(' . BillingSource::appTrialSql() . " and subscriptions.status = '" . Subscription::STATUS_ACTIVE . "')";
    }

    /**
     * Not past its end date — the precondition every non-`ended` state shares.
     *
     * @param  Builder<Subscription>  $query
     */
    private static function whereLive($query, CarbonInterface $now)
    {
        return $query->where(fn ($scope) => $scope
            ->whereNull('subscriptions.ends_at')
            ->orWhere('subscriptions.ends_at', '>', $now));
    }
}
