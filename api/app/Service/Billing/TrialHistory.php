<?php

namespace App\Service\Billing;

use App\Models\AdminAuditLog;
use App\Models\Billing\ProGrantOffer;
use App\Models\Billing\Subscription;
use App\Models\Forms\Form;
use App\Models\User;
use App\Service\BillingHelper;
use Carbon\CarbonInterface;
use Illuminate\Support\Carbon;
use Illuminate\Support\Collection;

/**
 * An account's trial, current or past, and how it turned out.
 *
 * An account gets at most one trial of either kind ({@see PaddleTrialOffer}
 * and {@see \App\Service\Plans\PlanTrialService} share their eligibility
 * rule), so this answers with one trial or none.
 *
 * Everything is read from rows the list already eager-loads (`subscriptions`
 * with `items` and `grantOffers`), so the directory can show it on every row
 * without a query per row.
 */
class TrialHistory
{
    public const OUTCOME_ACTIVE = 'active';

    /** A paid Paddle subscription followed the trial. */
    public const OUTCOME_CONVERTED = 'converted';

    /** A staff member extended the trial grant, so it is no longer a trial. */
    public const OUTCOME_EXTENDED = 'extended';

    /** The trial ended and nothing followed it. */
    public const OUTCOME_LAPSED = 'lapsed';

    /** A Paddle trial ran out and its first charge failed. */
    public const OUTCOME_PAYMENT_FAILED = 'payment_failed';

    /** The audit action {@see \App\Service\Plans\PlanTrialService} records. */
    public const STARTED_ACTION = 'plan.trial_started';

    /** The backoffice reads dates in Israel time, like OverviewController. */
    private const TIMEZONE = 'Asia/Jerusalem';

    /**
     * @return array<string, mixed>|null
     */
    public static function forUser(User $user, ?CarbonInterface $now = null): ?array
    {
        $now ??= Carbon::now();
        $subscriptions = $user->relationLoaded('subscriptions')
            ? $user->subscriptions
            : $user->subscriptions()->with(['items', 'grantOffers'])->get();

        return self::appTrial($subscriptions, $now) ?? self::paddleTrial($subscriptions, $now);
    }

    /**
     * {@see self::forUser()} as the backoffice renders it: the internal offer
     * id dropped, and the starting form named when `$withForm` is set. That
     * costs an audit lookup, so a list leaves it off and a single-user view
     * turns it on.
     *
     * @return array<string, mixed>|null
     */
    public static function present(User $user, bool $withForm = false, ?CarbonInterface $now = null): ?array
    {
        $trial = self::forUser($user, $now);
        if ($trial === null) {
            return null;
        }

        $trial['form'] = $withForm ? self::startingForm($user, $trial) : null;
        unset($trial['offer_id']);

        return $trial;
    }

    /**
     * The form whose publication started a signature-form trial, from the
     * audit row {@see \App\Service\Plans\PlanTrialService::startForForm()}
     * writes. One indexed lookup and one find, so it is for the single-user
     * detail view rather than the list. Soft-deleted forms are still named.
     *
     * @param  array<string, mixed>  $trial
     * @return array{id: int, slug: string|null, title: string|null, deleted: bool}|null
     */
    public static function startingForm(User $user, array $trial): ?array
    {
        if (($trial['kind'] ?? null) !== BillingSource::APP_TRIAL) {
            return null;
        }

        $logs = AdminAuditLog::query()
            ->forAction(self::STARTED_ACTION)
            ->forTarget(User::class, $user->id)
            ->orderByDesc('id')
            ->limit(5)
            ->get(['id', 'meta']);

        $log = $logs->first(fn (AdminAuditLog $log) => (int) ($log->meta['offer_id'] ?? 0) === (int) ($trial['offer_id'] ?? 0))
            ?? $logs->first();
        $formId = $log?->meta['form_id'] ?? null;

        if (! is_numeric($formId)) {
            return null;
        }

        $form = Form::withTrashed()->find((int) $formId, ['id', 'slug', 'title', 'deleted_at']);

        return [
            'id' => (int) $formId,
            'slug' => $form?->slug,
            'title' => $form?->title,
            'deleted' => $form === null || $form->trashed(),
        ];
    }

    /**
     * @param  Collection<int, Subscription>  $subscriptions
     * @return array<string, mixed>|null
     */
    private static function appTrial(Collection $subscriptions, CarbonInterface $now): ?array
    {
        $grant = null;
        $offer = null;

        foreach ($subscriptions as $subscription) {
            if (! BillingSource::isManual($subscription)) {
                continue;
            }

            $offer = self::trialOffer($subscription);

            if ($offer !== null) {
                $grant = $subscription;
                break;
            }
        }

        if ($offer === null || $grant === null) {
            return null;
        }

        $startedAt = $offer->accepted_at ?? $offer->created_at;

        // Eligibility needs an account with no subscription of any kind, so a
        // Paddle subscription on it can only have come after the trial.
        $paid = $subscriptions
            ->reject(fn (Subscription $subscription) => BillingSource::isManual($subscription))
            ->sortBy(fn (Subscription $subscription) => [$subscription->created_at?->timestamp ?? 0, $subscription->id])
            ->first();

        $outcome = match (true) {
            $paid !== null => self::OUTCOME_CONVERTED,
            ! BillingSource::isAppTrialGrant($grant) => self::OUTCOME_EXTENDED,
            $grant->status === Subscription::STATUS_ACTIVE => self::OUTCOME_ACTIVE,
            default => self::OUTCOME_LAPSED,
        };

        // An extended trial ran its course and the grant carried on past it,
        // so its end is the planned one. Otherwise a revoked grant ended early.
        $endsAt = $offer->access_ends_at ?? $grant->ends_at;
        if ($outcome !== self::OUTCOME_EXTENDED) {
            $endsAt = self::grantEndedAt($grant, $endsAt);
        }

        return [
            'kind' => BillingSource::APP_TRIAL,
            'tier' => $offer->tier,
            'started_at' => $startedAt?->toIso8601String(),
            'ends_at' => $endsAt?->toIso8601String(),
            'days_left' => $outcome === self::OUTCOME_ACTIVE ? self::daysLeft($endsAt, $now) : null,
            'reminder_sent_at' => $offer->reminder_sent_at?->toIso8601String(),
            'ended_email_sent_at' => self::endedEmailSentAt($offer, $grant)?->toIso8601String(),
            'outcome' => $outcome,
            'converted_at' => $paid?->created_at?->toIso8601String(),
            'offer_id' => $offer->id,
        ];
    }

    /**
     * When a local grant stopped, or will stop, giving access.
     *
     * `ends_at` is the planned end. A grant revoked early, by a staff member
     * or by a paid checkout superseding it, only flips to `canceled` and keeps
     * that future date. The revocation time is stamped on its offers'
     * `ended_email_sent_at`, or failing an offer, on the row's `updated_at`.
     */
    public static function grantEndedAt(Subscription $grant, ?CarbonInterface $planned = null): ?CarbonInterface
    {
        $planned ??= $grant->ends_at;

        if ($planned === null || $grant->status === Subscription::STATUS_ACTIVE) {
            return $planned;
        }

        // The latest stamp: an offer that ended before the grant was extended
        // keeps its own, earlier stamp.
        $revokedAt = self::offersOf($grant)
            ->map(fn (ProGrantOffer $offer) => $offer->ended_email_sent_at)
            ->filter()
            ->sortByDesc(fn (CarbonInterface $at) => $at->getTimestamp())
            ->first() ?? $grant->updated_at;

        return $revokedAt !== null && $revokedAt->lessThan($planned) ? $revokedAt : $planned;
    }

    /**
     * When the "your trial ended" email actually went out, or null.
     *
     * `ended_email_sent_at` is also stamped when the email is *suppressed*:
     * a grant revoked early, by a staff member or by a paid checkout, is
     * marked with the revocation time so the lifecycle command leaves it
     * alone. Only a grant that ran to its end date was emailed, and that is
     * the one stamped at or after that date.
     */
    public static function endedEmailSentAt(ProGrantOffer $offer, Subscription $grant): ?CarbonInterface
    {
        $stamped = $offer->ended_email_sent_at;

        if ($stamped === null || $grant->ends_at === null || $stamped->lessThan($grant->ends_at)) {
            return null;
        }

        return $stamped;
    }

    /**
     * A Paddle subscription that started on a trial. Paddle drops
     * `trial_ends_at` once the trial is over, but the trial copy of the price
     * stays on the line item for life (see {@see BillingHelper::trialPriceIds()}).
     *
     * @param  Collection<int, Subscription>  $subscriptions
     * @return array<string, mixed>|null
     */
    private static function paddleTrial(Collection $subscriptions, CarbonInterface $now): ?array
    {
        $trialPrices = array_values(BillingHelper::trialPriceIds());

        $trial = $subscriptions
            ->reject(fn (Subscription $subscription) => BillingSource::isManual($subscription))
            ->filter(fn (Subscription $subscription) => $subscription->status === Subscription::STATUS_TRIALING
                || $subscription->trial_ends_at !== null
                || ($subscription->relationLoaded('items') && $subscription->items
                    ->contains(fn ($item) => in_array($item->price_id, $trialPrices, true))))
            ->sortByDesc(fn (Subscription $subscription) => [$subscription->created_at?->timestamp ?? 0, $subscription->id])
            ->first();

        if (! $trial instanceof Subscription) {
            return null;
        }

        $endsAt = $trial->trial_ends_at ?? $trial->created_at?->copy()->addDays(PaddleTrialOffer::days());
        $state = SubscriptionState::for($trial, $now);

        $outcome = match (true) {
            $state === SubscriptionState::ENDED => self::endedDuringTrial($trial, $endsAt)
                ? self::OUTCOME_LAPSED
                : self::OUTCOME_CONVERTED,
            $trial->status === Subscription::STATUS_TRIALING => self::OUTCOME_ACTIVE,
            $trial->status === Subscription::STATUS_PAST_DUE => self::OUTCOME_PAYMENT_FAILED,
            default => self::OUTCOME_CONVERTED,
        };

        return [
            'kind' => BillingSource::PADDLE_TRIAL,
            'tier' => self::tierOf($trial),
            'started_at' => $trial->created_at?->toIso8601String(),
            'ends_at' => $endsAt?->toIso8601String(),
            'days_left' => $outcome === self::OUTCOME_ACTIVE && $trial->trial_ends_at !== null
                ? self::daysLeft($trial->trial_ends_at, $now)
                : null,
            // Paddle sends its own trial emails; we keep no record of them.
            'reminder_sent_at' => null,
            'ended_email_sent_at' => null,
            'outcome' => $outcome,
            'converted_at' => null,
            'offer_id' => null,
        ];
    }

    /**
     * Whether a cancelled Paddle trial stopped before its first charge. We do
     * not store whether that charge happened, so this is read from the end
     * date: on or before the trial's end (a day's grace for webhook timing)
     * means it never reached billing.
     */
    private static function endedDuringTrial(Subscription $trial, ?CarbonInterface $trialEndsAt): bool
    {
        if ($trial->ends_at === null || $trialEndsAt === null) {
            return true;
        }

        return $trial->ends_at->lessThanOrEqualTo($trialEndsAt->copy()->addDay());
    }

    /**
     * The tier a subscription's line items map to, from the loaded items.
     */
    private static function tierOf(Subscription $subscription): ?string
    {
        $items = $subscription->relationLoaded('items') ? $subscription->items : $subscription->items()->get();

        foreach ($items as $item) {
            if (($tier = BillingHelper::tierForProductId($item->product_id)) !== null) {
                return $tier;
            }
        }

        return null;
    }

    /**
     * The signature-form trial offer behind a manual grant, if it began as one.
     */
    public static function trialOffer(Subscription $subscription): ?ProGrantOffer
    {
        if (! BillingSource::isManual($subscription)) {
            return null;
        }

        return self::offersOf($subscription)
            ->where('source', ProGrantOffer::SOURCE_TRIAL)
            ->sortByDesc(fn (ProGrantOffer $offer) => [$offer->accepted_at?->timestamp ?? 0, $offer->id])
            ->first();
    }

    /**
     * @return Collection<int, ProGrantOffer>
     */
    private static function offersOf(Subscription $subscription): Collection
    {
        return $subscription->relationLoaded('grantOffers')
            ? $subscription->grantOffers
            : $subscription->grantOffers()->get();
    }

    /**
     * Calendar days until the end, in Israel time: the count the console's
     * relative dates use, so "2 days left" sits beside "ends in 2 days".
     * Zero on the last day, and for a trial past its end that the hourly
     * command has not closed yet.
     */
    private static function daysLeft(?CarbonInterface $endsAt, CarbonInterface $now): ?int
    {
        if ($endsAt === null) {
            return null;
        }

        $end = $endsAt->toImmutable()->setTimezone(self::TIMEZONE)->startOfDay();
        $today = $now->toImmutable()->setTimezone(self::TIMEZONE)->startOfDay();

        // Rounded: a day either side of a DST change is 23 or 25 hours long.
        return max(0, (int) round($today->diffInDays($end, false)));
    }
}
