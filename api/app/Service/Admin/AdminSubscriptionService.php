<?php

namespace App\Service\Admin;

use App\Models\Billing\ProGrantOffer;
use App\Models\Billing\Subscription;
use App\Models\User;
use App\Service\BillingHelper;
use App\Service\Plans\NativeEntitlementChanges;
use Carbon\CarbonInterface;
use Illuminate\Database\Eloquent\Collection;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * Offers, activates and expires "manual" plan subscriptions that are created
 * directly by moderators from the backoffice without going through Paddle.
 *
 * The flow is consent-based:
 *   1. A moderator creates a {@see ProGrantOffer} (status `pending`) naming a
 *      paid tier and a duration. No access is granted yet.
 *   2. The user accepts the offer through an emailed token link before the
 *      offer's own deadline ({@see ProGrantOffer::$offer_expires_at}, always
 *      {@see ProGrantOffer::OFFER_VALID_DAYS} days out).
 *   3. On acceptance a normal `default` subscription row is created whose
 *      `paddle_id` carries the {@see self::MANUAL_PREFIX} marker, whose line
 *      item carries the granted tier's synthetic product id, and whose
 *      `ends_at` holds the date the free access should lapse.
 *   4. A scheduled command ({@see \App\Console\Commands\ProcessProGrants})
 *      reminds the user before access ends, then flips lapsed grants to
 *      `canceled` and emails the user to gently invite them to subscribe.
 *
 * Because the app determines entitlement purely from the subscription `status`
 * (`active`/`trialing`) and its line item's product id, expiring a grant
 * cleanly returns the user to whatever they had before.
 */
class AdminSubscriptionService
{
    /**
     * Marker prefix for the synthetic `paddle_id` of admin-granted
     * subscriptions. Real Paddle ids never start with this, so it lets us
     * distinguish manual grants from genuine Paddle subscriptions.
     */
    public const MANUAL_PREFIX = 'manual_';

    /**
     * How many days before access ends the "expiring soon" reminder is sent.
     */
    public const REMINDER_DAYS = 3;

    /**
     * Create a pending offer of free access at `$tier` for `$duration`.
     *
     * No subscription is created here — the user must accept the offer first
     * (see {@see self::acceptOffer()}). Any earlier still-pending offer for
     * the same user is superseded (marked declined) so only one offer is live.
     *
     * @throws \InvalidArgumentException when the tier cannot be granted
     */
    public function createOffer(
        User $user,
        string $tier,
        GrantDuration $duration,
        ?User $grantedBy = null,
    ): ProGrantOffer {
        if (BillingHelper::manualProductIdForTier($tier) === null) {
            throw new \InvalidArgumentException("Cannot grant the [$tier] tier.");
        }

        $user->proGrantOffers()
            ->where('status', ProGrantOffer::STATUS_PENDING)
            ->update(['status' => ProGrantOffer::STATUS_DECLINED]);

        return $user->proGrantOffers()->create([
            'granted_by_id' => $grantedBy?->id,
            'source' => ProGrantOffer::SOURCE_ADMIN,
            'tier' => $tier,
            // Kept in sync for the callers that still count days. The end date
            // itself is computed from the amount/unit pair at acceptance time.
            'number_of_days' => $duration->inDays(),
            'duration_amount' => $duration->amount,
            'duration_unit' => $duration->unit,
            'token' => ProGrantOffer::generateToken(),
            'status' => ProGrantOffer::STATUS_PENDING,
            'offer_expires_at' => Carbon::now()->addDays(ProGrantOffer::OFFER_VALID_DAYS),
        ]);
    }

    /**
     * Accept a pending offer: create (or extend) the manual Pro subscription
     * and mark the offer accepted. Returns the offer with the linked
     * subscription. Caller must ensure the offer is acceptable first.
     */
    public function acceptOffer(ProGrantOffer $offer): ProGrantOffer
    {
        return app(NativeEntitlementChanges::class)->run([$offer->user_id], [], function () use ($offer) {
            $offer = ProGrantOffer::whereKey($offer->getKey())->where('user_id', $offer->user_id)
                ->where('token', $offer->token)->lockForUpdate()->firstOrFail();
            if (! $offer->isAcceptable()) {
                if ($offer->status === ProGrantOffer::STATUS_PENDING) {
                    $offer->forceFill(['status' => ProGrantOffer::STATUS_EXPIRED])->save();
                }

                return $offer;
            }

            $subscription = $this->grantTier($offer->user, $offer->tier(), $offer->duration());

            if (! $offer->forceFill([
                'status' => ProGrantOffer::STATUS_ACCEPTED,
                'accepted_at' => Carbon::now(),
                'access_ends_at' => $subscription->ends_at,
                'subscription_id' => $subscription->id,
            ])->save()) {
                throw new \RuntimeException('Manual grant acceptance was cancelled.');
            }

            return $offer->refresh();
        });
    }

    /**
     * Mark every pending offer whose acceptance deadline has passed as
     * `expired`. Returns the expired offers.
     */
    public function expireStalePendingOffers(?CarbonInterface $now = null): Collection
    {
        $now = $now ?? Carbon::now();

        $stale = ProGrantOffer::query()
            ->where('status', ProGrantOffer::STATUS_PENDING)
            ->where('offer_expires_at', '<=', $now)
            ->get();

        return $stale->filter(function (ProGrantOffer $offer) use ($now): bool {
            if (ProGrantOffer::whereKey($offer->id)->where('status', ProGrantOffer::STATUS_PENDING)
                ->where('offer_expires_at', '<=', $now)->update(['status' => ProGrantOffer::STATUS_EXPIRED]) !== 1) {
                return false;
            }
            $offer->refresh();

            return true;
        })->values();
    }

    /**
     * Accepted offers whose access is about to end within {@see self::REMINDER_DAYS}
     * and that have not yet received the "expiring soon" reminder.
     */
    public function offersNeedingReminder(?CarbonInterface $now = null): Collection
    {
        $now = $now ?? Carbon::now();

        return ProGrantOffer::query()
            ->with('user')
            ->where('status', ProGrantOffer::STATUS_ACCEPTED)
            ->whereNull('reminder_sent_at')
            // A trial whose last-day reminder already went (it came due while
            // this one was still held) needs no earlier one after it.
            ->whereNull('last_day_sent_at')
            ->whereNotNull('access_ends_at')
            ->where('access_ends_at', '>', $now)
            ->where('access_ends_at', '<=', $now->copy()->addDays(self::REMINDER_DAYS))
            // Not when a later offer has extended the same grant (a staff gift
            // during the trial, a second gift): access is not ending, and the
            // later offer sends its own reminder when it does.
            ->where(function ($query): void {
                $query->whereNull('subscription_id')
                    ->orWhereHas('subscription', fn ($subscription) => $subscription->where(fn ($ends) => $ends
                        ->whereNull('subscriptions.ends_at')
                        ->orWhereColumn('subscriptions.ends_at', '<=', 'pro_grant_offers.access_ends_at')));
            })
            ->get();
    }

    /**
     * Accepted offers whose access end date has passed and that have not yet
     * been wound down (subscription canceled + ended email sent).
     */
    public function offersNeedingEnding(?CarbonInterface $now = null): Collection
    {
        $now = $now ?? Carbon::now();

        return ProGrantOffer::query()
            ->with(['user', 'subscription'])
            ->where('status', ProGrantOffer::STATUS_ACCEPTED)
            ->whereNotNull('access_ends_at')
            ->where('access_ends_at', '<=', $now)
            ->get();
    }

    /**
     * Wind down an accepted offer whose access window has ended.
     *
     * Cancels the linked manual subscription and marks the offer `ended`, but
     * only if access has genuinely lapsed. A later offer may have extended the
     * same subscription beyond now — in that case the subscription is left
     * untouched and the offer is marked ended silently (superseded).
     *
     * Returns true when access actually ended (so the caller should email the
     * user), false when the offer was merely superseded.
     */
    public function endGrant(ProGrantOffer $offer): bool
    {
        return app(NativeEntitlementChanges::class)->run([$offer->user_id], [], fn () => $this->endGrantLocked($offer));
    }

    private function endGrantLocked(ProGrantOffer $offer): bool
    {
        $offer = ProGrantOffer::whereKey($offer->id)->where('user_id', $offer->user_id)->lockForUpdate()->firstOrFail();
        if ($offer->status !== ProGrantOffer::STATUS_ACCEPTED || $offer->access_ends_at === null
            || $offer->access_ends_at->isFuture()) {
            return false;
        }
        $offer->unsetRelation('subscription');
        $subscription = $offer->subscription;
        if ($subscription !== null && ($subscription->billable_type !== (new User())->getMorphClass()
            || $subscription->billable_id !== $offer->user_id
            || ! str_starts_with($subscription->paddle_id, self::MANUAL_PREFIX))) {
            throw new \LogicException('A manual offer cannot control an unrelated subscription.');
        }
        $accessEnded = true;

        if ($subscription) {
            if ($subscription->ends_at && $subscription->ends_at->isFuture()) {
                // Superseded by a later offer that extended the same grant.
                $accessEnded = false;
            } elseif ($subscription->status === 'active') {
                $subscription->forceFill(['status' => 'canceled'])->save();
            }
        }

        if (! $offer->forceFill([
            'status' => ProGrantOffer::STATUS_ENDED,
            'ended_email_sent_at' => $accessEnded ? Carbon::now() : null,
        ])->save()) {
            throw new \RuntimeException('Manual grant ending was cancelled.');
        }

        return $accessEnded;
    }

    /**
     * Grant (or extend) free Pro access for the given user.
     *
     * Thin wrapper over {@see self::grantTier()} kept for the Pro-only callers
     * (the `pro-grant:activate` command, tests).
     */
    public function grantPro(User $user, GrantDuration|int $duration): Subscription
    {
        return $this->grantTier($user, \App\Service\Plans\PlanPolicy::TIER_PRO, $duration);
    }

    /**
     * Grant (or extend) free access at an arbitrary paid tier.
     *
     * If the user already has an active manual grant, its end date is extended
     * and its line item is re-stamped with the requested tier's synthetic
     * product id — so switching tiers never stacks a second grant. Genuine
     * Paddle subscriptions are never touched.
     *
     * @param  GrantDuration|int  $duration  A duration, or a plain day count.
     *
     * @throws \InvalidArgumentException when the tier cannot be granted
     */
    public function grantTier(User $user, string $tier, GrantDuration|int $duration): Subscription
    {
        $duration = GrantDuration::wrap($duration);
        $productId = BillingHelper::manualProductIdForTier($tier);

        if ($productId === null) {
            throw new \InvalidArgumentException("Cannot grant the [$tier] tier.");
        }

        return app(NativeEntitlementChanges::class)->run([$user->id], [], fn () => $this->grantTierLocked($user, $productId, $duration));
    }

    private function grantTierLocked(User $user, string $productId, GrantDuration $duration): Subscription
    {
        $existing = $this->activeManualGrant($user);

        if ($existing) {
            $base = $existing->ends_at && $existing->ends_at->isFuture()
                ? $existing->ends_at
                : Carbon::now();

            $this->stampGrantTier($existing, $productId);

            // Saved last so the billable cache flush in the Subscription
            // `saved` hook happens after the item re-stamp.
            $existing->forceFill([
                'status' => 'active',
                'ends_at' => $duration->addTo($base),
            ])->save();

            return $existing->refresh();
        }

        /** @var Subscription $subscription */
        $subscription = $user->subscriptions()->create([
            'type' => 'default',
            'paddle_id' => self::MANUAL_PREFIX . Str::uuid()->toString(),
            'status' => 'active',
            'trial_ends_at' => null,
            'ends_at' => $duration->addTo(Carbon::now()),
        ]);

        $subscription->items()->create([
            'product_id' => $productId,
            'price_id' => $productId,
            'status' => 'active',
            'quantity' => 1,
        ]);

        return $subscription;
    }

    /**
     * Point a manual grant's line item at the given synthetic product id,
     * creating the item when an older grant somehow has none.
     */
    private function stampGrantTier(Subscription $subscription, string $productId): void
    {
        $item = $subscription->items()->first();

        if (!$item) {
            $subscription->items()->create([
                'product_id' => $productId,
                'price_id' => $productId,
                'status' => 'active',
                'quantity' => 1,
            ]);

            return;
        }

        $item->forceFill([
            'product_id' => $productId,
            'price_id' => $productId,
            'status' => 'active',
        ])->save();

        $subscription->unsetRelation('items');
    }

    /**
     * Flip every manual grant whose end date has passed to `canceled` so
     * the user loses Pro access. Returns the number of expired grants.
     */
    public function expireOverdueGrants(?CarbonInterface $now = null): int
    {
        $now = $now ?? Carbon::now();

        $expired = Subscription::query()
            ->where('billable_type', (new User())->getMorphClass())
            ->where('type', 'default')
            ->where('status', 'active')
            ->where('paddle_id', 'like', self::MANUAL_PREFIX . '%')
            ->whereNotNull('ends_at')
            ->where('ends_at', '<=', $now)
            ->get();

        $count = 0;
        foreach ($expired as $subscription) {
            $count += app(NativeEntitlementChanges::class)->forModel($subscription, function () use ($subscription, $now): int {
                $current = Subscription::whereKey($subscription->id)->lockForUpdate()->firstOrFail();
                if ($current->type === 'default' && str_starts_with($current->paddle_id, self::MANUAL_PREFIX)
                    && $current->status === 'active' && $current->ends_at !== null && $current->ends_at->lte($now)) {
                    $current->forceFill(['status' => 'canceled'])->save();

                    return 1;
                }

                return 0;
            });
        }

        return $count;
    }

    /**
     * Return the user's current active manual grant, if any.
     */
    public function activeManualGrant(User $user): ?Subscription
    {
        return $user->subscriptions()
            ->where('type', 'default')
            ->where('status', 'active')
            ->where('paddle_id', 'like', self::MANUAL_PREFIX . '%')
            ->orderByDesc('id')
            ->first();
    }

    /**
     * A compact description of the gift the user is currently enjoying, for
     * the API payload that drives the in-app "you have X free until Y" banner.
     * Null when the user holds no active manual grant.
     *
     * `source` is `trial` for the signature-form trial and `admin` for a gift,
     * so the banner can say which one it is.
     *
     * @return array{tier: string, ends_at: string|null, days_left: int, accepted_at: string|null, source: string, ending_soon: bool, usage: array<string, mixed>|null, free_signed: int|null, collects_signatures?: bool, long_forms?: int, free_fields?: int}|null
     */
    public function activeGrantSummary(User $user): ?array
    {
        $grant = $this->activeManualGrant($user);

        if (!$grant) {
            return null;
        }

        $tier = BillingHelper::tierForProductId($grant->items()->first()?->product_id);
        $endsAt = $grant->ends_at;

        // A grant with no end date is not a gift with a deadline — it is an
        // open-ended manual entitlement, and telling the user it "ends soon"
        // would be a lie. Only dated grants are surfaced.
        if (!$endsAt) {
            return null;
        }

        $offer = $this->latestAcceptedOffer($grant);
        $source = $this->grantSource($grant, $offer);
        // The same window as the reminder email, so the app and the inbox
        // start talking about the end on the same day.
        $endingSoon = $endsAt->lte(Carbon::now()->addDays(self::REMINDER_DAYS));

        $isTrial = $source === ProGrantOffer::SOURCE_TRIAL;

        return [
            'tier' => $tier ?? \App\Service\Plans\PlanPolicy::TIER_PRO,
            'ends_at' => $endsAt->toIso8601String(),
            'days_left' => max(0, (int) ceil(Carbon::now()->diffInDays($endsAt, false))),
            'accepted_at' => $offer?->accepted_at?->toIso8601String(),
            'source' => $source,
            'ending_soon' => $endingSoon,
            // What the trial was used for, so the ending notice can say what
            // Free will mean for this account. Only in the last days of a
            // trial: everyone else is spared the two counts.
            'usage' => $endingSoon && $source === ProGrantOffer::SOURCE_TRIAL && $offer
                ? \App\Service\Plans\PlanTrialService::usageFor($offer)
                : null,
            // What Free allows once a trial lapses, so the app can say it
            // rather than "nothing changes". A config read, trials only.
            'free_signed' => $isTrial
                ? (int) \App\Service\Plans\PlanPolicy::limit(\App\Service\Plans\PlanPolicy::TIER_FREE, 'signed_submissions_limit')
                : null,
            // Most trials now start at a plan wall, not from a signature form,
            // so the copy says Free's signing allowance only to an account it
            // concerns, and the ending counts the long forms the trial let it
            // publish. Trials only; the form scan waits for the last days.
            ...($isTrial
                ? app(\App\Service\Plans\PlanTrialService::class)->formFacts($user, $endingSoon)
                : []),
        ];
    }

    /**
     * Who supplied an active manual grant: `trial` while it is still exactly
     * the signature-form trial, `admin` once anything else has granted or
     * extended it.
     *
     * Offers stay open for days, so a gift offered before the trial and
     * accepted during it is newer by acceptance, not by id. And an extension
     * that came with no offer of its own (`pro-grant:activate`) shows only as
     * an end date past the trial's.
     */
    public function grantSource(Subscription $grant, ?ProGrantOffer $offer = null): string
    {
        $offer ??= $this->latestAcceptedOffer($grant);

        if (! in_array($offer?->source, [ProGrantOffer::SOURCE_TRIAL, ProGrantOffer::SOURCE_PARTNER_TRIAL], true)) {
            return ProGrantOffer::SOURCE_ADMIN;
        }

        return $grant->ends_at !== null && $offer->access_ends_at !== null && $grant->ends_at->gt($offer->access_ends_at)
            ? ProGrantOffer::SOURCE_ADMIN
            : $offer->source;
    }

    private function latestAcceptedOffer(Subscription $grant): ?ProGrantOffer
    {
        return ProGrantOffer::query()
            ->where('subscription_id', $grant->id)
            ->where('status', ProGrantOffer::STATUS_ACCEPTED)
            ->orderByDesc('accepted_at')
            ->orderByDesc('id')
            ->first();
    }

    /**
     * End the free grants a paid subscription replaces.
     *
     * Checkout is open to someone on a staff gift or the signature-form trial,
     * so they can buy before it runs out. Their entitlement already follows
     * the newer, paid subscription, but the grant would otherwise keep running
     * and the lifecycle command would later send a paying customer "your
     * trial has ended". Revoking marks the tracking offer ended with that
     * email suppressed.
     *
     * Runs from {@see \App\Listeners\Billing\HandleSubscriptionCreated}, in the
     * job it already queues, so a paid subscription still queues exactly one
     * callback. Returns the number of grants ended.
     */
    public function endGrantsSupersededBy(Subscription $subscription): int
    {
        $subscription = $subscription->fresh();

        if ($subscription === null
            || $subscription->type !== 'default'
            || str_starts_with((string) $subscription->paddle_id, self::MANUAL_PREFIX)
            || ! in_array($subscription->status, ['active', 'trialing'], true)) {
            return 0;
        }

        $user = $subscription->user;
        if (! $user instanceof User || $this->activeManualGrant($user) === null) {
            return 0;
        }

        $revoked = $this->revokeManualGrants($user);

        \Illuminate\Support\Facades\Log::info('billing.manual_grant_superseded', [
            'user_id' => $user->id,
            'subscription_id' => $subscription->id,
            'revoked' => $revoked,
        ]);

        return $revoked;
    }

    /**
     * Immediately revoke every active manual grant for the user, dropping
     * them back to whatever entitlement remains (usually Free).
     *
     * Only the synthetic {@see self::MANUAL_PREFIX} grants created by
     * {@see self::grantTier()} are canceled — genuine Paddle subscriptions,
     * lifetime licenses and enterprise contracts are never touched, so this is
     * safe to run against any account. Any accepted {@see ProGrantOffer}
     * tracking a revoked grant is marked `ended` (with its "invite to
     * subscribe" email suppressed) so the hourly lifecycle command and admin
     * views stay consistent.
     *
     * Returns the number of grants revoked (0 when the user had none).
     */
    public function revokeManualGrants(User $user): int
    {
        return app(NativeEntitlementChanges::class)->run([$user->id], [], fn () => $this->revokeManualGrantsLocked($user));
    }

    private function revokeManualGrantsLocked(User $user): int
    {
        $grants = $user->subscriptions()
            ->where('type', 'default')
            ->where('status', 'active')
            ->where('paddle_id', 'like', self::MANUAL_PREFIX . '%')
            ->get();

        foreach ($grants as $subscription) {
            // Save through the model (not a bulk update) so the billable
            // cache is flushed via the Subscription `saved` hook.
            $subscription->forceFill(['status' => 'canceled'])->save();

            ProGrantOffer::query()
                ->where('subscription_id', $subscription->id)
                ->where('status', ProGrantOffer::STATUS_ACCEPTED)
                ->update([
                    'status' => ProGrantOffer::STATUS_ENDED,
                    'ended_email_sent_at' => Carbon::now(),
                ]);
        }

        return $grants->count();
    }
}
