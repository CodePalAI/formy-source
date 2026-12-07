<?php

namespace App\Service\Fireberry\Billing;

use App\Models\Forms\FillLink;
use App\Models\Partners\PartnerConnection;
use App\Models\Partners\PartnerTrial;
use App\Service\Fireberry\Send\FireberrySms;
use App\Service\Plans\PlanPolicy;

/**
 * What a Fireberry organization's workspace may do right now.
 *
 *  - `pre_trial`: connected, on Free, never had the Fireberry trial. Free
 *    tests work (a QR to try on your own phone, a form to yourself, capped
 *    at five completions); the first real send starts the trial.
 *  - `trial`: the Fireberry trial supplies Basic. Everything works; SMS has
 *    its own small allowance.
 *  - `active`: Basic or above, or an account flag. Everything works.
 *  - `locked`: the trial ended (or cannot start) and the plan is below
 *    Basic. A soft lock: history, statuses, templates and mapping stay;
 *    forms already sent still complete and write back; only new sends wait
 *    for an upgrade.
 */
final class FireberryEntitlement
{
    public const PRE_TRIAL = 'pre_trial';
    public const TRIAL = 'trial';
    public const ACTIVE = 'active';
    public const LOCKED = 'locked';

    public function __construct(private readonly PartnerTrialService $trials)
    {
    }

    public static function make(): self
    {
        return app(self::class);
    }

    public function state(PartnerConnection $connection): string
    {
        $workspace = $connection->workspace;

        if ($workspace === null) {
            return self::LOCKED;
        }

        $trial = $this->trials->trialFor($connection);

        if ($trial !== null && $trial->isRunning() && PlanPolicy::partnerTrialSuppliesPlan($workspace)) {
            return self::TRIAL;
        }

        if (PlanPolicy::workspaceHasFeature($workspace, 'fireberry_integration')) {
            return self::ACTIVE;
        }

        if ($trial !== null) {
            return self::LOCKED;
        }

        return $this->trials->eligible($connection) ? self::PRE_TRIAL : self::LOCKED;
    }

    /**
     * Everything a component shows about the plan, in one payload.
     *
     * @return array<string, mixed>
     */
    public function summary(PartnerConnection $connection): array
    {
        $state = $this->state($connection);
        $trial = $this->trials->trialFor($connection);
        $workspace = $connection->workspace;
        $limit = $workspace !== null ? PlanPolicy::signedSubmissionsAllowance($workspace) : null;
        $tier = $workspace !== null ? PlanPolicy::tierForWorkspace($workspace) : PlanPolicy::TIER_FREE;
        $basic = (array) config('plans.tiers.basic.price', []);

        return [
            'state' => $state,
            'reason' => $state === self::LOCKED ? ($trial !== null ? 'trial_ended' : 'upgrade_required') : null,
            'trial' => $trial === null ? null : [
                'started_at' => $trial->started_at?->toIso8601String(),
                'ends_at' => $trial->ends_at?->toIso8601String(),
                'days_left' => $trial->isRunning() ? max(0, (int) ceil(now()->floatDiffInDays($trial->ends_at))) : 0,
                'day' => $trial->started_at !== null ? min(15, (int) floor($trial->started_at->floatDiffInDays(now())) + 1) : null,
                'sms_allowance' => (int) $trial->sms_allowance,
                'sms_used' => (int) $trial->sms_used,
            ],
            // Whether the components may offer SMS and mention the trial's
            // SMS at all (FireberrySms).
            'sms_available' => FireberrySms::available($workspace?->id),
            'tests' => [
                'used' => $this->testsUsed($connection),
                'cap' => self::testCap(),
            ],
            'plan' => [
                'tier' => $tier,
                // The name people see ("Unlimited"), never the tier key ("enterprise").
                'name' => (string) config("plans.tiers.{$tier}.name", ucfirst($tier)),
                'signed_used' => $workspace !== null ? PlanPolicy::signedSubmissionsUsed($workspace) : 0,
                'signed_limit' => $limit,
                // When the count starts again: the next calendar month on Free, the
                // end of the billing period (a month or a pooled year) on paid plans,
                // and the trial's end during the signature-form trial, when a fresh
                // Free month starts.
                'signed_resets_at' => $workspace !== null && $limit !== null
                    ? PlanPolicy::signedSubmissionsShownWindow($workspace)['resets_at']?->toIso8601String()
                    : null,
            ],
            'price' => [
                'plan' => (string) config('plans.tiers.basic.name', 'Basic'),
                'currency' => (string) config('plans.currency', 'ILS'),
                'monthly' => isset($basic['monthly']) ? (float) $basic['monthly'] : null,
                'yearly_monthly' => isset($basic['yearly']) ? (float) $basic['yearly'] : null,
            ],
        ];
    }

    /** Sends that need the plan: anything but a free test. */
    public function canSendReal(string $state): bool
    {
        return in_array($state, [self::TRIAL, self::ACTIVE], true);
    }

    /** Free tests: before the trial only, within the cap. */
    public function canSendTest(PartnerConnection $connection, string $state): bool
    {
        return $state === self::PRE_TRIAL && $this->testsUsed($connection) < self::testCap();
    }

    /**
     * Free tests spent: those completed and the test links still open, so
     * the cap holds however many are sent before any comes back. Expired and
     * cancelled ones give their place back.
     */
    public function testsUsed(PartnerConnection $connection): int
    {
        $open = FillLink::query()
            ->where('partner_connection_id', $connection->id)
            ->where('is_test', true)
            ->whereIn('status', [FillLink::STATUS_CREATED, FillLink::STATUS_SENT, FillLink::STATUS_OPENED])
            ->where('expires_at', '>', now())
            ->count();

        return (int) $connection->test_completions + $open;
    }

    public static function testCap(): int
    {
        return (int) config('fireberry.trial.test_completions_cap', 5);
    }

    /**
     * The signed-document check made at send time: documents already
     * reserved by open links count, so a link that goes out is a promise
     * the workspace can keep when the customer answers.
     */
    public function hasRoomToSend(PartnerConnection $connection): bool
    {
        $workspace = $connection->workspace;
        $limit = $workspace !== null ? PlanPolicy::signedSubmissionsAllowance($workspace) : 0;

        if ($limit === null) {
            return true;
        }

        $reserved = FillLink::query()
            ->where('workspace_id', $workspace->id)
            ->where('entitled_at_send', true)
            ->whereIn('status', [FillLink::STATUS_CREATED, FillLink::STATUS_SENT, FillLink::STATUS_OPENED])
            ->where('expires_at', '>', now())
            ->count();

        return PlanPolicy::signedSubmissionsUsed($workspace) + $reserved < $limit;
    }

    public function runningTrial(PartnerConnection $connection): ?PartnerTrial
    {
        $trial = $this->trials->trialFor($connection);

        return $trial?->isRunning() ? $trial : null;
    }
}
