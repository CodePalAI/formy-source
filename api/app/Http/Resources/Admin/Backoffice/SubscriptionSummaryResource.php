<?php

namespace App\Http\Resources\Admin\Backoffice;

use App\Models\Billing\ProGrantOffer;
use App\Models\User;
use App\Service\Auth\AccountPhone;
use App\Service\Billing\BillingSource;
use App\Service\Billing\SubscriptionPriceBook;
use App\Service\Billing\SubscriptionState;
use App\Service\Billing\TrialHistory;
use App\Service\BillingHelper;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * Backoffice subscription row — joins the local `subscriptions` table
 * (kept in sync by Paddle webhooks) with the owning user so operators
 * can audit churn, trial expiry, and per-plan distribution.
 *
 * Three things here are deliberate. `state` is derived rather than the raw
 * status column, because Paddle's status alone still says "active" for a
 * subscription that lapsed a month ago. `price` is integer minor units with its
 * currency attached, so nothing downstream has to guess whether 4900 means 49
 * or 4,900. And `user` is always present — null for an orphaned row rather than
 * absent — so a deleted customer reads as a stated fact, not a blank cell.
 */
class SubscriptionSummaryResource extends JsonResource
{
    public function toArray($request): array
    {
        $owner = $this->billable instanceof User ? $this->billable : null;
        $source = $this->isPartnerTrialGrant() ? ProGrantOffer::SOURCE_PARTNER_TRIAL : BillingSource::forSubscription($this->resource);
        $state = SubscriptionState::for($this->resource);

        return [
            'id' => $this->id,
            'paddle_id' => $this->paddle_id,
            'type' => $this->type,
            'plan_family' => $this->resolvePlanFamily(),
            // The raw Paddle column, kept so an operator comparing this screen
            // with the Paddle dashboard sees exactly what we store.
            'status' => $this->status,
            'state' => $state,
            'attention' => SubscriptionState::attention($this->resource),
            // The row contradicts itself: past its end date, yet still flagged
            // live by Paddle's status. Usually a webhook that never landed.
            'is_stale' => SubscriptionState::isStale($this->resource),
            // Paid, a Paddle trial, the signature-form trial or a staff grant.
            // The same definition the `source` filter runs in SQL.
            'source' => $source,
            'partners' => $owner?->backoffice_partner_connections ?? [],
            'trial' => $this->resolveTrial($source),
            'price' => SubscriptionPriceBook::forSubscription($this->resource),
            'created_at' => optional($this->created_at)?->toIso8601String(),
            'trial_ends_at' => optional($this->trial_ends_at)?->toIso8601String(),
            'paused_at' => optional($this->paused_at)?->toIso8601String(),
            'ends_at' => optional($this->ends_at)?->toIso8601String(),
            // When an ended row stopped. A revoked local grant keeps its
            // planned, possibly future, `ends_at`; this is when it really ended.
            'ended_at' => $state === SubscriptionState::ENDED
                ? optional(BillingSource::isManual($this->resource)
                    ? TrialHistory::grantEndedAt($this->resource)
                    : $this->ends_at)?->toIso8601String()
                : null,
            // Kept even when the owner is gone, so an orphaned row stays
            // traceable to the account it was written for.
            'billable_id' => $this->billable_id,
            'user' => $owner ? [
                'id' => $owner->id,
                'name' => $owner->name,
                'email' => $owner->email,
                ...AccountPhone::fields($owner->phone),
            ] : null,
            'workspaces' => $this->resolveWorkspaces($owner),
        ];
    }

    private function isPartnerTrialGrant(): bool
    {
        if (! $this->relationLoaded('grantOffers')) {
            return $this->grantOffers()->where('source', ProGrantOffer::SOURCE_PARTNER_TRIAL)->exists();
        }

        return $this->grantOffers->contains(fn (ProGrantOffer $offer) => $offer->source === ProGrantOffer::SOURCE_PARTNER_TRIAL);
    }

    /**
     * The trial this row is, or began as. Null for paid rows and staff grants.
     *
     * A Paddle trial ends on `trial_ends_at` and Paddle does its own emailing.
     * The signature-form trial ends on its grant's end date, and we send the
     * reminder and the "trial ended" emails ourselves, so both are reported.
     *
     * @return array<string, mixed>|null
     */
    private function resolveTrial(string $source): ?array
    {
        if ($source === BillingSource::PADDLE_TRIAL) {
            return [
                'kind' => $source,
                'started_at' => optional($this->created_at)?->toIso8601String(),
                'ends_at' => optional($this->trial_ends_at)?->toIso8601String(),
                'reminder_sent_at' => null,
                'ended_email_sent_at' => null,
            ];
        }

        if ($source !== BillingSource::APP_TRIAL) {
            return null;
        }

        $offer = TrialHistory::trialOffer($this->resource);

        return [
            'kind' => $source,
            'started_at' => optional($offer?->accepted_at ?? $this->created_at)?->toIso8601String(),
            'ends_at' => optional(TrialHistory::grantEndedAt($this->resource, $this->ends_at ?? $offer?->access_ends_at))?->toIso8601String(),
            'reminder_sent_at' => optional($offer?->reminder_sent_at)?->toIso8601String(),
            'ended_email_sent_at' => $offer
                ? optional(TrialHistory::endedEmailSentAt($offer, $this->resource))?->toIso8601String()
                : null,
        ];
    }

    /**
     * The specific plan tier (lite / basic / pro / enterprise) backing this
     * subscription, resolved from its line items without an extra query when
     * `items` is eager-loaded. Enterprise contracts carry no self-serve plan
     * product, and the legacy single-tier Pro product grandfathers to the
     * Unlimited (enterprise) tier. Returns null when no plan product is found.
     */
    private function resolvePlanFamily(): ?string
    {
        if ($this->type === 'enterprise') {
            return 'enterprise';
        }
        if (!$this->relationLoaded('items')) {
            return null;
        }
        foreach ($this->items as $item) {
            $tier = BillingHelper::tierForProductId($item->product_id);
            if ($tier !== null) {
                return $tier;
            }
        }
        return null;
    }

    /**
     * Which workspace the money is really for. Billing hangs off the user, but
     * the thing an operator opens next is the workspace — so the row carries
     * the first one plus a count instead of making them pivot through the
     * lookup page to discover there are three.
     *
     * Only rendered when the relation was eager-loaded; resolving it lazily
     * would be one extra query per row.
     *
     * @return array{primary: array{id: mixed, name: string}|null, total: int}|null
     */
    private function resolveWorkspaces(?User $owner): ?array
    {
        if (!$owner || !$owner->relationLoaded('workspaces')) {
            return null;
        }

        $workspaces = $owner->workspaces;
        $primary = $workspaces->first();

        return [
            'primary' => $primary ? [
                'id' => $primary->id,
                'name' => $primary->name,
            ] : null,
            'total' => $workspaces->count(),
        ];
    }
}
