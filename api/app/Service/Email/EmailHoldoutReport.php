<?php

namespace App\Service\Email;

use App\Models\Email\EmailHoldoutAssignment;
use App\Models\Email\EmailMessage;
use App\Models\Email\EmailSuppression;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

/**
 * What the holdout actually proved, and whether it cost more than it was worth.
 *
 * Two halves that must be read together. The comparison says whether the
 * onboarding journey causes activation. The guardrails say whether we bought
 * that activation with our sending reputation and our customers' patience —
 * and those are release-blocking, not dashboard decoration. A journey that
 * lifts activation by two points while tripling the complaint rate has not
 * succeeded at anything.
 *
 * Every number here refuses to be more confident than the data allows. Rates
 * are null rather than zero when nothing was measured, the lift carries a
 * significance test rather than a difference somebody can squint at, and
 * revenue per account is reported as unavailable because the prices live at
 * Paddle and are not stored locally. A plausible-looking invented number is
 * the failure mode this whole exercise exists to avoid.
 */
class EmailHoldoutReport
{
    /**
     * Below this many accounts per arm, a difference is noise. Reported
     * anyway, but never called a result.
     */
    private const MINIMUM_PER_ARM = 100;

    /** Two-sided 95%. */
    private const Z_CRITICAL = 1.96;

    public function __construct(
        private readonly EmailHoldout $holdout,
    ) {
    }

    /**
     * @return array<string, mixed>
     */
    public function build(?string $experimentKey = null, int $activationDays = 7, int $paidDays = 30): array
    {
        $key = $experimentKey ?? $this->holdout->experimentKey();

        $arms = [
            EmailHoldoutAssignment::COHORT_TREATMENT => $this->arm($key, EmailHoldoutAssignment::COHORT_TREATMENT, $activationDays, $paidDays),
            EmailHoldoutAssignment::COHORT_HOLDOUT => $this->arm($key, EmailHoldoutAssignment::COHORT_HOLDOUT, $activationDays, $paidDays),
        ];

        $guardrails = $this->guardrails($key);

        return [
            'experiment_key' => $key,
            'enabled' => $this->holdout->enabled(),
            'activation_days' => $activationDays,
            'paid_days' => $paidDays,
            'arms' => $arms,
            'lift' => [
                'activation' => $this->compare(
                    $arms[EmailHoldoutAssignment::COHORT_TREATMENT]['activated'],
                    $arms[EmailHoldoutAssignment::COHORT_TREATMENT]['accounts'],
                    $arms[EmailHoldoutAssignment::COHORT_HOLDOUT]['activated'],
                    $arms[EmailHoldoutAssignment::COHORT_HOLDOUT]['accounts'],
                ),
                'paid' => $this->compare(
                    $arms[EmailHoldoutAssignment::COHORT_TREATMENT]['paid'],
                    $arms[EmailHoldoutAssignment::COHORT_TREATMENT]['accounts'],
                    $arms[EmailHoldoutAssignment::COHORT_HOLDOUT]['paid'],
                    $arms[EmailHoldoutAssignment::COHORT_HOLDOUT]['accounts'],
                ),
            ],
            'guardrails' => $guardrails,
            'guardrails_breached' => collect($guardrails)
                ->contains(fn (array $rail) => $rail['breached'] === true),
            // Stated rather than omitted. An absent field reads as an
            // oversight; this is a limitation somebody should know about
            // before they ask why the revenue column is missing.
            'revenue_per_account' => [
                'available' => false,
                'reason' => 'Subscription prices are held at Paddle and are not stored locally, so revenue per assigned account cannot be computed here without inventing it.',
            ],
        ];
    }

    /**
     * One arm's accounts and what became of them.
     *
     * @return array<string, mixed>
     */
    private function arm(string $key, string $cohort, int $activationDays, int $paidDays): array
    {
        $accounts = $this->accountsIn($key, $cohort);

        if ($accounts->isEmpty()) {
            return [
                'cohort' => $cohort,
                'workspaces' => 0,
                'accounts' => 0,
                'activated' => 0,
                'activation_rate' => null,
                'paid' => 0,
                'paid_rate' => null,
            ];
        }

        $userIds = $accounts->keys()->all();
        $published = $this->firstPublishedAt($userIds);
        $subscribed = $this->firstSubscribedAt($userIds);

        $activated = 0;
        $paid = 0;

        foreach ($accounts as $userId => $assignedAt) {
            // Measured from assignment, not from registration. The question is
            // what the journey changed, and it cannot have changed anything
            // that happened before the coin was flipped.
            if ($this->happenedWithin($published[$userId] ?? null, $assignedAt, $activationDays)) {
                $activated++;
            }

            if ($this->happenedWithin($subscribed[$userId] ?? null, $assignedAt, $paidDays)) {
                $paid++;
            }
        }

        $total = $accounts->count();

        return [
            'cohort' => $cohort,
            'workspaces' => $this->workspaceCount($key, $cohort),
            'accounts' => $total,
            'activated' => $activated,
            'activation_rate' => $this->rate($activated, $total),
            'paid' => $paid,
            'paid_rate' => $this->rate($paid, $total),
        ];
    }

    /**
     * Every account in one arm, mapped to when its workspace was assigned.
     *
     * A person in two assigned workspaces is counted once, under the earlier
     * assignment: they entered the experiment then, and counting them twice
     * would weight one household's outcome above everyone else's.
     *
     * @param  array<int, int>  $userIds
     * @return \Illuminate\Support\Collection<int, Carbon>
     */
    private function accountsIn(string $key, string $cohort)
    {
        return DB::table('email_holdout_assignments as a')
            ->join('user_workspace as uw', 'uw.workspace_id', '=', 'a.workspace_id')
            ->where('a.experiment_key', $key)
            ->where('a.cohort', $cohort)
            ->select(['uw.user_id', 'a.assigned_at'])
            ->get()
            ->groupBy('user_id')
            ->map(fn ($rows) => $rows
                ->map(fn ($row) => Carbon::parse($row->assigned_at))
                ->sort()
                ->first());
    }

    private function workspaceCount(string $key, string $cohort): int
    {
        return EmailHoldoutAssignment::query()
            ->where('experiment_key', $key)
            ->where('cohort', $cohort)
            ->count();
    }

    /**
     * Activation is a *published* form.
     *
     * Deliberately not a draft. `user.activated` fires when somebody creates
     * one, which is a useful automation trigger and a poor definition of
     * success: a draft nobody can answer has not done the job Formy exists to
     * do. Publishing is the first moment the product has worked.
     *
     * @param  array<int, int>  $userIds
     * @return array<int, Carbon>
     */
    private function firstPublishedAt(array $userIds): array
    {
        return DB::table('forms')
            ->whereIn('creator_id', $userIds)
            ->where(function ($query) {
                $query->whereNotNull('published_at')
                    ->orWhere('visibility', 'public');
            })
            ->get(['creator_id', 'published_at', 'created_at'])
            ->groupBy('creator_id')
            ->map(fn ($rows) => $rows
                ->map(fn ($row) => Carbon::parse($row->published_at ?? $row->created_at))
                ->sort()
                ->first())
            ->all();
    }

    /**
     * @param  array<int, int>  $userIds
     * @return array<int, Carbon>
     */
    private function firstSubscribedAt(array $userIds): array
    {
        return DB::table('subscriptions')
            ->where('billable_type', 'user')
            ->whereIn('billable_id', $userIds)
            ->get(['billable_id', 'created_at'])
            ->groupBy('billable_id')
            ->map(fn ($rows) => $rows
                ->map(fn ($row) => Carbon::parse($row->created_at))
                ->sort()
                ->first())
            ->all();
    }

    private function happenedWithin(?Carbon $at, Carbon $assignedAt, int $days): bool
    {
        if ($at === null) {
            return false;
        }

        return $at->gte($assignedAt) && $at->lte($assignedAt->copy()->addDays($days));
    }

    /**
     * The guardrails, measured on the arm that actually received mail.
     *
     * Not a formality. The holdout arm's accounts contribute nothing to the
     * denominator — their messages are shadow records and were never sent —
     * while they can still contribute to the numerator, because a holdout
     * customer can unsubscribe from a preferences page or have opted out
     * years ago. Including them inflates the one rate the guardrail exists to
     * read honestly, in the direction that stops a good journey.
     *
     * @return array<string, array<string, mixed>>
     */
    private function guardrails(string $key): array
    {
        $accounts = $this->accountsIn($key, EmailHoldoutAssignment::COHORT_TREATMENT);

        if ($accounts->isEmpty()) {
            return [
                'complaint' => $this->rail('complaint', 0, 0, (float) config('email.holdout.guardrails.complaint_rate', 0.1)),
                'unsubscribe' => $this->rail('unsubscribe', 0, 0, (float) config('email.holdout.guardrails.unsubscribe_rate', 0.5)),
            ];
        }

        $userIds = $accounts->keys()->all();
        $earliest = $accounts->min();

        $sent = EmailMessage::query()
            ->whereIn('user_id', $userIds)
            ->whereIn('category', [EmailMessage::CATEGORY_LIFECYCLE, EmailMessage::CATEGORY_MARKETING])
            ->whereNotNull('sent_at')
            ->count();

        $complaints = EmailMessage::query()
            ->whereIn('user_id', $userIds)
            ->where('status', EmailMessage::STATUS_COMPLAINED)
            ->count();

        // Counted from the suppression ledger rather than from message status,
        // because an unsubscribe is an act against the programme, not an
        // outcome of one particular email. Scoped to the experiment's window so
        // an opt-out from two years ago is not laid at this journey's door.
        $unsubscribes = EmailSuppression::query()
            ->whereIn('reason', [EmailSuppression::REASON_UNSUBSCRIBE, EmailSuppression::REASON_COMPLAINT])
            ->where('created_at', '>=', $earliest)
            ->whereIn('email', DB::table('users')->whereIn('id', $userIds)->pluck('email'))
            ->count();

        return [
            'complaint' => $this->rail(
                'complaint',
                $complaints,
                $sent,
                (float) config('email.holdout.guardrails.complaint_rate', 0.1),
            ),
            'unsubscribe' => $this->rail(
                'unsubscribe',
                $unsubscribes,
                $sent,
                (float) config('email.holdout.guardrails.unsubscribe_rate', 0.5),
            ),
        ];
    }

    /**
     * @return array<string, mixed>
     */
    private function rail(string $name, int $events, int $sent, float $threshold): array
    {
        $rate = $this->rate($events, $sent);

        return [
            'name' => $name,
            'events' => $events,
            'sent' => $sent,
            'rate' => $rate,
            'threshold' => $threshold,
            // Null is not a pass. A guardrail with no data has not been
            // checked, and saying "false" would let a release through on the
            // strength of a measurement nobody made.
            'breached' => $rate === null ? null : $rate > $threshold,
        ];
    }

    /**
     * Treatment against holdout, with enough statistics to stop somebody
     * reading a result into three accounts.
     *
     * @return array<string, mixed>
     */
    private function compare(int $treatmentHits, int $treatmentTotal, int $holdoutHits, int $holdoutTotal): array
    {
        $treatmentRate = $this->rate($treatmentHits, $treatmentTotal);
        $holdoutRate = $this->rate($holdoutHits, $holdoutTotal);

        $conclusive = $treatmentTotal >= self::MINIMUM_PER_ARM
            && $holdoutTotal >= self::MINIMUM_PER_ARM;

        $absolute = ($treatmentRate === null || $holdoutRate === null)
            ? null
            : round($treatmentRate - $holdoutRate, 2);

        return [
            'treatment_rate' => $treatmentRate,
            'holdout_rate' => $holdoutRate,
            'absolute_points' => $absolute,
            'relative_percent' => ($absolute === null || $holdoutRate === null || $holdoutRate <= 0.0)
                ? null
                : round(($absolute / $holdoutRate) * 100, 1),
            'conclusive' => $conclusive,
            'minimum_per_arm' => self::MINIMUM_PER_ARM,
            'significant' => $conclusive
                ? $this->significant($treatmentHits, $treatmentTotal, $holdoutHits, $holdoutTotal)
                : null,
        ];
    }

    /**
     * Two-proportion z-test at 95%, two-sided.
     *
     * Present because a bare percentage difference invites a decision it
     * cannot support. Not presented as a licence to stop early: this answers
     * "could this difference be chance?", not "have we collected enough".
     */
    private function significant(int $aHits, int $aTotal, int $bHits, int $bTotal): ?bool
    {
        if ($aTotal <= 0 || $bTotal <= 0) {
            return null;
        }

        $pooled = ($aHits + $bHits) / ($aTotal + $bTotal);

        if ($pooled <= 0.0 || $pooled >= 1.0) {
            return false;
        }

        $standardError = sqrt($pooled * (1 - $pooled) * ((1 / $aTotal) + (1 / $bTotal)));

        if ($standardError <= 0.0) {
            return false;
        }

        $z = (($aHits / $aTotal) - ($bHits / $bTotal)) / $standardError;

        return abs($z) >= self::Z_CRITICAL;
    }

    /** Null, never zero, when nothing was measured. */
    private function rate(int $part, int $whole): ?float
    {
        return $whole > 0 ? round(($part / $whole) * 100, 2) : null;
    }
}
