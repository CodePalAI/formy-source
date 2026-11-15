<?php

namespace App\Service\Fireberry\Billing;

use App\Models\Billing\ProGrantOffer;
use App\Models\Partners\PartnerConnection;
use App\Models\Partners\PartnerTrial;
use App\Models\User;
use App\Service\Admin\AdminSubscriptionService;
use App\Service\Admin\GrantDuration;
use App\Service\Audit\AuditLogger;
use App\Service\Partners\Connections\PartnerConnections;
use App\Service\Plans\NativeEntitlementChanges;
use App\Service\Plans\PlanPolicy;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

/**
 * The Fireberry trial: 14 days of Basic, started by the first real send.
 *
 * Not at install: a business with nobody to send to for three weeks would
 * otherwise burn its trial before seeing anything. One trial per Fireberry
 * organization, ever (the ledger survives an uninstall), and — because an
 * organization id is a claim nobody can verify — one per Formy account and
 * per email on top. A past signature-form trial does not count against it.
 *
 * It runs through the same grant lifecycle as the signature-form trial
 * (`grantTier`, a tracking offer, the hourly wind-down), under its own
 * source, which keeps phone delivery on with a small SMS allowance.
 */
final class PartnerTrialService
{
    public function __construct(private readonly AdminSubscriptionService $grants)
    {
    }

    public static function make(): self
    {
        return app(self::class);
    }

    public function trialFor(PartnerConnection $connection): ?PartnerTrial
    {
        return PartnerTrial::query()
            ->where('partner', $connection->partner)
            ->where('external_org_id', $connection->external_org_id)
            ->first();
    }

    /** Whether this organization and its owner may still start the trial. */
    public function eligible(PartnerConnection $connection, ?User $owner = null): bool
    {
        $owner ??= $connection->owner;

        if ($owner === null || $owner->admin || $owner->moderator) {
            return false;
        }

        if ($this->trialFor($connection) !== null) {
            return false;
        }

        // Only an account on Free: a paid plan, a staff gift or a running
        // trial already decides what the workspace can do.
        if (PlanPolicy::resolveUserTier($owner) !== PlanPolicy::TIER_FREE || $owner->hasActivePaidDefaultSubscription()) {
            return false;
        }

        if ($owner->proGrantOffers()->where('source', ProGrantOffer::SOURCE_PARTNER_TRIAL)->exists()) {
            return false;
        }

        return ! PartnerTrial::query()
            ->where('partner', $connection->partner)
            ->where('email_hash', PartnerTrial::hashEmail((string) $owner->email))
            ->exists();
    }

    /**
     * Start the trial now, or return null when this organization or its
     * owner is not eligible. Idempotent under the owner's lock.
     */
    public function start(PartnerConnection $connection, array $meta = []): ?PartnerTrial
    {
        $owner = $connection->owner;

        if ($owner === null) {
            return null;
        }

        $days = max(1, (int) config('fireberry.trial.days', 14));

        $trial = app(NativeEntitlementChanges::class)->run([$owner->id], [], function () use ($connection, $owner, $days) {
            User::query()->whereKey($owner->id)->lockForUpdate()->first();
            PartnerConnection::query()->whereKey($connection->id)->lockForUpdate()->first();

            if (! $this->eligible($connection, $owner)) {
                return null;
            }

            $duration = GrantDuration::days($days);
            $subscription = $this->grants->grantTier($owner, PlanPolicy::TIER_BASIC, $duration);
            $now = Carbon::now();

            $offer = $owner->proGrantOffers()->create([
                'granted_by_id' => null,
                'source' => ProGrantOffer::SOURCE_PARTNER_TRIAL,
                'partner_connection_id' => $connection->id,
                'tier' => PlanPolicy::TIER_BASIC,
                'number_of_days' => $days,
                'duration_amount' => $duration->amount,
                'duration_unit' => $duration->unit,
                'token' => ProGrantOffer::generateToken(),
                'status' => ProGrantOffer::STATUS_ACCEPTED,
                'offer_expires_at' => $now,
                'accepted_at' => $now,
                'access_ends_at' => $subscription->ends_at,
                'subscription_id' => $subscription->id,
            ]);

            return PartnerTrial::query()->create([
                'partner' => $connection->partner,
                'external_org_id' => $connection->external_org_id,
                'partner_connection_id' => $connection->id,
                'workspace_id' => $connection->workspace_id,
                'user_id' => $owner->id,
                'email_hash' => PartnerTrial::hashEmail((string) $owner->email),
                'pro_grant_offer_id' => $offer->id,
                'started_at' => $now,
                'ends_at' => $subscription->ends_at ?? $now->copy()->addDays($days),
                'sms_allowance' => max(0, (int) config('fireberry.trial.sms_allowance', 20)),
                'sms_used' => 0,
            ]);
        });

        if (! $trial instanceof PartnerTrial) {
            return null;
        }

        $owner->forget('active_plan_grant');
        PartnerConnections::make()->markFirst($connection, 'first_real_send_at');

        DB::afterCommit(fn () => AuditLogger::record('plan.partner_trial_started', [
            'actor' => null,
            'target' => $owner,
            'summary' => 'Started the Fireberry trial on the first real send.',
            'meta' => array_merge([
                'partner' => $connection->partner,
                'partner_connection_id' => $connection->id,
                'ends_at' => $trial->ends_at?->toIso8601String(),
                'sms_allowance' => $trial->sms_allowance,
            ], $meta),
        ]));

        return $trial;
    }

    /** Count one trial SMS; false when the allowance is spent. */
    public function spendSms(PartnerTrial $trial): bool
    {
        return PartnerTrial::query()->whereKey($trial->id)
            ->whereColumn('sms_used', '<', 'sms_allowance')
            ->increment('sms_used') > 0;
    }

    public function refundSms(PartnerTrial $trial): void
    {
        PartnerTrial::query()->whereKey($trial->id)->where('sms_used', '>', 0)->decrement('sms_used');
    }
}
