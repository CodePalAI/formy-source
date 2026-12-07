<?php

namespace App\Service\Plans;

use App\Mail\SalesDigestMail;
use App\Mail\SignatureQuotaWarningMail;
use App\Models\Forms\Form;
use App\Models\SignatureQuotaNotification;
use App\Models\User;
use App\Models\Workspace;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Mail;

/**
 * Tells an account when its signed-document balance crosses an alert
 * threshold (`plans.quota_alert_thresholds`, 80% and 100% by default).
 *
 * Checked at the write that consumed a document
 * ({@see \App\Jobs\Billing\CheckSignatureQuotaThresholds}), so a small
 * allowance that goes from three to five in an afternoon hears about 80% and
 * then 100% as each happens. The daily `formy:notify-signature-quota` run is
 * the backstop for anything a write-time check missed.
 *
 * Each threshold is mailed at most once per account per counting window: the
 * unique index on (user, threshold, window_start) is the idempotency check,
 * shared by both paths, so they can never send the same warning twice.
 *
 * Crossing several thresholds at once (a bulk send that jumps from 70% to
 * 100%) sends one email, for the most severe threshold. Every lower threshold
 * is recorded as covered in the same window, so the 80% email can never
 * arrive after the 100% one, for instance when a declined chain hands a unit
 * back and usage drops below 100% again.
 */
final class SignatureQuotaAlerts
{
    public const GATE_WARNING = 'quota_warning_email';

    public const GATE_EXHAUSTED = 'quota_exhausted_email';

    /** Live signature forms named in the exhausted email before "and N more". */
    public const LIVE_FORMS_LISTED = 5;

    /**
     * Descending, so the first match is the most severe threshold crossed.
     *
     * @return array<int, int>
     */
    public static function thresholds(): array
    {
        $configured = config('plans.quota_alert_thresholds', [100, 80]);

        return collect(is_array($configured) ? $configured : [])
            ->map(fn ($value): int => (int) $value)
            ->filter(fn (int $value): bool => $value > 0 && $value <= 100)
            ->unique()
            ->sortDesc()
            ->values()
            ->all();
    }

    /**
     * The write-time entry point: the balance a workspace draws on belongs to
     * its quota owner, so that is who is told.
     */
    public function evaluateWorkspace(Workspace $workspace): ?array
    {
        $owner = PlanPolicy::quotaOwner($workspace);

        return $owner instanceof User ? $this->evaluate($owner, $workspace) : null;
    }

    /**
     * Mail the owner if their balance crossed a threshold they have not been
     * told about in this window. Returns what was (or, on a dry run, would
     * be) sent, or null when there is nothing to say.
     *
     * @return array{user_id: int, used: int, allowance: int, percent: int, threshold: int}|null
     */
    public function evaluate(User $owner, Workspace $workspace, bool $dryRun = false): ?array
    {
        $thresholds = self::thresholds();
        if ($thresholds === []) {
            return null;
        }

        $allowance = PlanPolicy::signedSubmissionsAllowance($workspace);

        // Unlimited, or a tier with no meter: there is no balance to run out.
        if ($allowance === null || $allowance <= 0) {
            return null;
        }

        $used = PlanPolicy::signedSubmissionsUsed($workspace);
        $percent = (int) floor(($used / $allowance) * 100);

        $crossed = null;
        foreach ($thresholds as $threshold) {
            if ($percent >= $threshold) {
                $crossed = $threshold;
                break;
            }
        }

        if ($crossed === null) {
            return null;
        }

        $result = [
            'user_id' => (int) $owner->id,
            'used' => $used,
            'allowance' => $allowance,
            'percent' => $percent,
            'threshold' => $crossed,
        ];

        if ($dryRun) {
            return $result;
        }

        // A `total` (lifetime) window has no start. Anchored to the epoch so
        // the unique key still has something stable to bite on: a lifetime
        // allowance is warned about exactly once, which is correct.
        $windowStart = PlanPolicy::signedSubmissionsWindowStart($workspace) ?? now()->setTimestamp(0);

        // The insert *is* the idempotency check. Testing for an existing row
        // first and then inserting leaves a race that two overlapping runs
        // would resolve by mailing twice, so the unique index decides instead
        // and a duplicate is a no-op.
        if (! $this->record($owner, $workspace, $crossed, $windowStart, $used, $allowance)) {
            return null;
        }

        foreach ($thresholds as $lower) {
            if ($lower < $crossed) {
                $this->record($owner, $workspace, $lower, $windowStart, $used, $allowance);
            }
        }

        try {
            Mail::to($owner->email)->send($this->mail($owner, $workspace, $used, $allowance, $crossed));
        } catch (\Throwable $e) {
            // The row stays. Re-sending a warning that may already have gone
            // out is worse than missing one, and the next threshold, or the
            // next window, is another chance to tell them.
            Log::error('signature_quota.mail_failed', [
                'user_id' => $owner->id,
                'threshold' => $crossed,
                'error' => $e->getMessage(),
            ]);

            return null;
        }

        return $result;
    }

    /**
     * False when this threshold is already on record for the window.
     * Deliberately the *narrow* exception: catching QueryException would
     * swallow a genuine database fault and report it as "nothing to do",
     * which is how a broken alerting job stays broken unnoticed.
     */
    private function record(User $owner, Workspace $workspace, int $threshold, Carbon $windowStart, int $used, int $allowance): bool
    {
        try {
            SignatureQuotaNotification::create([
                'user_id' => $owner->id,
                'workspace_id' => $workspace->id,
                'threshold' => $threshold,
                'window_start' => $windowStart,
                'used' => $used,
                'allowance' => $allowance,
            ]);
        } catch (UniqueConstraintViolationException) {
            return false;
        }

        return true;
    }

    private function mail(User $owner, Workspace $workspace, int $used, int $allowance, int $threshold): SignatureQuotaWarningMail
    {
        $exhausted = $used >= $allowance;
        $gate = $exhausted ? self::GATE_EXHAUSTED : self::GATE_WARNING;
        $target = PlanPolicy::minimumTierForSignedSubmissions($workspace, max($used, $allowance) + 1);
        $link = SignedAllowance::upgradeLink($owner, $workspace, $target, $gate);
        $targetAllowance = $target !== null ? PlanPolicy::limit($target, 'signed_submissions_limit') : null;
        [$liveForms, $moreLiveForms] = $exhausted ? $this->liveSignatureForms($workspace) : [[], 0];
        $shown = PlanPolicy::signedSubmissionsShownWindow($workspace);
        $trial = $shown['trial'];

        return new SignatureQuotaWarningMail(
            owner: $owner,
            used: $used,
            allowance: $allowance,
            threshold: $threshold,
            periodLabel: trans('messages.mail.signature_quota.period.'.PlanPolicy::signedSubmissionsWindow($workspace)),
            manageUrl: $link['url'],
            targetTier: $link['kind'] === 'pricing' ? null : $target,
            linkKind: $link['kind'],
            trialOffer: PlanPolicy::tierForWorkspace($workspace) === PlanPolicy::TIER_FREE
                ? app(PlanTrialService::class)->reofferFor($owner, $gate)
                : null,
            targetAllowance: is_numeric($targetAllowance) ? (int) $targetAllowance : null,
            resetsAt: $exhausted ? $shown['resets_at'] : null,
            liveForms: $liveForms,
            moreLiveForms: $moreLiveForms,
            trialEndsAt: $trial['ends_at'] ?? null,
            freeAllowance: $trial['free_limit'] ?? null,
        );
    }

    /**
     * The account's public forms that collect signatures, newest first: the
     * ones respondents are being turned away from right now.
     *
     * @return array{0: list<string>, 1: int} titles, and how many more there are
     */
    private function liveSignatureForms(Workspace $workspace): array
    {
        $query = Form::query()
            ->whereIn('workspace_id', PlanPolicy::quotaWorkspaceIds($workspace))
            ->where('visibility', 'public')
            ->collectingSignatures();

        $total = (clone $query)->count();
        $titles = $query
            ->orderByDesc('published_at')
            ->orderByDesc('id')
            ->limit(self::LIVE_FORMS_LISTED)
            ->pluck('title')
            ->map(fn ($title): string => SalesDigestMail::md((string) $title))
            ->all();

        return [$titles, max(0, $total - count($titles))];
    }
}
