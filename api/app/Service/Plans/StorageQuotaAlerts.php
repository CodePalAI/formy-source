<?php

namespace App\Service\Plans;

use App\Mail\SalesDigestMail;
use App\Mail\StorageQuotaWarningMail;
use App\Models\Forms\Form;
use App\Models\StorageQuotaNotification;
use App\Models\User;
use App\Models\Workspace;
use App\Service\Storage\WorkspaceStorageService;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Mail;

/**
 * Tells an account owner when a workspace's file storage crosses an alert
 * threshold (`plans.storage_alert_thresholds`, 80% and 100% by default).
 *
 * The storage counterpart of {@see SignatureQuotaAlerts}: checked after a
 * response that stores files or a signature
 * ({@see \App\Jobs\Billing\CheckStorageQuotaThresholds}), with the daily
 * `formy:notify-storage-quota` run as the backstop. Crossing several
 * thresholds at once sends one email, for the most severe, and records every
 * lower one as covered, so the 80% email never arrives after the 100% one.
 *
 * Two differences from the signed documents. Storage belongs to a workspace
 * rather than to the account, so each workspace is warned on its own. And it
 * has no counting window: a warning stays on record until usage drops back
 * below its threshold (files deleted, or a bigger plan), which lets it fire
 * again the next time usage climbs past it.
 */
final class StorageQuotaAlerts
{
    public const GATE_WARNING = 'storage_warning_email';

    public const GATE_EXHAUSTED = 'storage_exhausted_email';

    /** Live forms named in the 100% email before "and N more". */
    public const LIVE_FORMS_LISTED = 5;

    /**
     * Descending, so the first match is the most severe threshold crossed.
     *
     * @return array<int, int>
     */
    public static function thresholds(): array
    {
        $configured = config('plans.storage_alert_thresholds', [100, 80]);

        return collect(is_array($configured) ? $configured : [])
            ->map(fn ($value): int => (int) $value)
            ->filter(fn (int $value): bool => $value > 0 && $value <= 100)
            ->unique()
            ->sortDesc()
            ->values()
            ->all();
    }

    /**
     * Whether a form stores files or signatures: a file question, an upload
     * link question, a signature field or a signing flow. Responses to any
     * other form never add to the workspace's storage.
     */
    public static function storesFiles(mixed $properties, mixed $signingFlowEnabled): bool
    {
        if ((bool) $signingFlowEnabled) {
            return true;
        }

        foreach ((array) $properties as $property) {
            if (! is_array($property)) {
                continue;
            }
            $type = $property['type'] ?? null;
            if ($type === 'files' || $type === 'signature' || ($type === 'url' && ($property['file_upload'] ?? false))) {
                return true;
            }
        }

        return false;
    }

    /**
     * Mail the workspace's account owner if its storage crossed a threshold
     * they have not been told about. Returns what was (or, on a dry run,
     * would be) sent, or null when there is nothing to say.
     *
     * @return array{workspace_id: int, user_id: int, used: int, limit: int, percent: int, threshold: int}|null
     */
    public function evaluateWorkspace(Workspace $workspace, bool $dryRun = false): ?array
    {
        $thresholds = self::thresholds();
        if ($thresholds === []) {
            return null;
        }

        $limit = PlanPolicy::workspaceLimit($workspace, 'workspace_storage_bytes');

        // Unlimited, or billing switched off: there is nothing to run out of,
        // and anything said about an earlier limit no longer holds.
        if ($limit === null || (int) $limit <= 0) {
            if (! $dryRun) {
                StorageQuotaNotification::query()->where('workspace_id', $workspace->id)->delete();
            }

            return null;
        }

        $limit = (int) $limit;
        $used = WorkspaceStorageService::usedBytes($workspace);
        $percent = (int) floor($used * 100 / $limit);

        // Usage that dropped back below a threshold re-arms it.
        if (! $dryRun) {
            StorageQuotaNotification::query()
                ->where('workspace_id', $workspace->id)
                ->where('threshold', '>', $percent)
                ->delete();
        }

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

        $owner = PlanPolicy::quotaOwner($workspace);
        if (! $owner instanceof User || blank($owner->email)) {
            return null;
        }

        $result = [
            'workspace_id' => (int) $workspace->id,
            'user_id' => (int) $owner->id,
            'used' => $used,
            'limit' => $limit,
            'percent' => $percent,
            'threshold' => $crossed,
        ];

        if ($dryRun) {
            $told = StorageQuotaNotification::query()
                ->where('workspace_id', $workspace->id)
                ->where('threshold', $crossed)
                ->exists();

            return $told ? null : $result;
        }

        // The insert *is* the idempotency check, as for the signed documents:
        // two overlapping runs cannot both win the unique index.
        if (! $this->record($workspace, $owner, $crossed, $used, $limit)) {
            return null;
        }

        foreach ($thresholds as $lower) {
            if ($lower < $crossed) {
                $this->record($workspace, $owner, $lower, $used, $limit);
            }
        }

        try {
            Mail::to($owner->email)->send($this->mail($owner, $workspace, $used, $limit, $crossed));
        } catch (\Throwable $e) {
            // The row stays: re-sending a warning that may already have gone
            // out is worse than missing one.
            Log::error('storage_quota.mail_failed', [
                'workspace_id' => $workspace->id,
                'user_id' => $owner->id,
                'threshold' => $crossed,
                'error' => $e->getMessage(),
            ]);

            return null;
        }

        return $result;
    }

    /**
     * False when this threshold is already on record for the workspace.
     * Deliberately the narrow exception, so a genuine database fault is not
     * reported as "nothing to do".
     */
    private function record(Workspace $workspace, User $owner, int $threshold, int $used, int $limit): bool
    {
        try {
            StorageQuotaNotification::create([
                'workspace_id' => $workspace->id,
                'user_id' => $owner->id,
                'threshold' => $threshold,
                'used_bytes' => $used,
                'limit_bytes' => $limit,
            ]);
        } catch (UniqueConstraintViolationException) {
            return false;
        }

        return true;
    }

    private function mail(User $owner, Workspace $workspace, int $used, int $limit, int $threshold): StorageQuotaWarningMail
    {
        $exhausted = $used >= $limit;
        $gate = $exhausted ? self::GATE_EXHAUSTED : self::GATE_WARNING;
        $tier = PlanPolicy::tierForWorkspace($workspace);
        // The cheapest plan that holds everything stored now and then some.
        $target = PlanPolicy::minimumTierForLimit('workspace_storage_bytes', max($used, $limit) + 1, $tier);
        $link = SignedAllowance::upgradeLink($owner, $workspace, $target, $gate);
        $targetStorage = $target !== null ? PlanPolicy::limit($target, 'workspace_storage_bytes') : null;
        [$liveForms, $moreLiveForms] = $exhausted ? $this->liveStorageForms($workspace) : [[], 0];

        return new StorageQuotaWarningMail(
            owner: $owner,
            workspaceName: (string) $workspace->name,
            usedBytes: $used,
            limitBytes: $limit,
            threshold: $threshold,
            manageUrl: $link['url'],
            targetTier: $link['kind'] === 'pricing' ? null : $target,
            linkKind: $link['kind'],
            // The no-card trial, only for a Free owner who can still take it
            // and only when its plan stores at least as much as the target.
            trialOffer: $target !== null && $tier === PlanPolicy::TIER_FREE
                ? app(PlanTrialService::class)->reofferForStorage(
                    $owner,
                    $gate,
                    is_numeric($targetStorage) ? (int) $targetStorage : PHP_INT_MAX,
                )
                : null,
            targetStorageBytes: is_numeric($targetStorage) ? (int) $targetStorage : null,
            liveForms: $liveForms,
            moreLiveForms: $moreLiveForms,
        );
    }

    /**
     * The workspace's public forms that store files or signatures, newest
     * first: the ones respondents are being turned away from right now.
     *
     * @return array{0: list<string>, 1: int} titles, and how many more there are
     */
    private function liveStorageForms(Workspace $workspace): array
    {
        $titles = [];
        $total = 0;

        $forms = Form::query()
            ->where('workspace_id', $workspace->id)
            ->where('visibility', 'public')
            ->orderByDesc('published_at')
            ->orderByDesc('id')
            ->select(['id', 'title', 'properties', 'signing_flow_enabled']);

        foreach ($forms->cursor() as $form) {
            if (! self::storesFiles($form->properties, $form->signing_flow_enabled)) {
                continue;
            }
            $total++;
            if (count($titles) < self::LIVE_FORMS_LISTED) {
                $titles[] = SalesDigestMail::md((string) $form->title);
            }
        }

        return [$titles, max(0, $total - count($titles))];
    }
}
