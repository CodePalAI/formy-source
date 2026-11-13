<?php

namespace App\Service\Plans;

use App\Exceptions\PlanLimitException;
use App\Mail\StorageBlockedMail;
use App\Models\Forms\Form;
use App\Models\User;
use App\Models\Workspace;
use App\Service\Audit\AuditLogger;
use App\Service\Audit\RequestContext;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Mail;

/**
 * Tells an owner the moment a respondent is refused because the workspace's
 * file storage is full.
 *
 * The respondent learns only that the form cannot take files right now
 * ({@see RespondentPlanRefusal}); before this nobody else learnt anything.
 * On Free the files are mostly signatures, so a full workspace quietly stops
 * a signature form from being signed. The answers are already gone, so the
 * owner is told while it still matters, with the plan that has room.
 *
 * The form's creator hears about it too when they are not the quota owner,
 * without a billing button: only the account owner's purchase lifts the
 * workspace's storage.
 *
 * Never allowed to change what the respondent gets: the refusal is answered
 * by the caller whatever happens here.
 */
final class StorageBlockedNotifier
{
    /** One message per person per day, however many respondents arrive. */
    public const THROTTLE_HOURS = 24;

    public const GATE = 'storage_blocked_email';

    public function notify(Form $form, PlanLimitException $refusal, string $moment = RespondentPlanRefusal::SUBMIT): void
    {
        if ($refusal->limitCode !== 'workspace_storage') {
            return;
        }

        $workspace = null;
        $owner = null;

        try {
            $workspace = $form->workspace;
            $owner = $workspace ? PlanPolicy::quotaOwner($workspace) : null;
            if ($owner !== null && ! blank($owner->email)) {
                $this->notifyOwner($form, $workspace, $owner, $refusal, $moment);
            }
        } catch (\Throwable $e) {
            Log::error('storage_blocked.notify_failed', ['form_id' => $form->id, 'error' => $e->getMessage()]);
        }

        try {
            if ($workspace instanceof Workspace) {
                $this->notifyPublisher($form, $workspace, $owner, $refusal);
            }
        } catch (\Throwable $e) {
            Log::error('storage_blocked.publisher_notify_failed', ['form_id' => $form->id, 'error' => $e->getMessage()]);
        }
    }

    private function notifyOwner(Form $form, Workspace $workspace, User $owner, PlanLimitException $refusal, string $moment): void
    {
        if (! DurableThrottle::claim('storage-blocked:owner:'.$owner->id, now()->addHours(self::THROTTLE_HOURS))) {
            return;
        }

        // The cheapest plan that holds what is stored plus what was refused.
        $target = $refusal->targetPlan;
        $link = SignedAllowance::upgradeLink($owner, $workspace, $target, self::GATE);
        $targetStorage = in_array($target, SignedAllowance::SELLABLE_TIERS, true)
            ? PlanPolicy::limit($target, 'workspace_storage_bytes')
            : null;

        Mail::to($owner)->queue(new StorageBlockedMail(
            owner: $owner,
            formTitle: (string) $form->title,
            workspaceName: (string) $workspace->name,
            usedBytes: (int) ($refusal->current ?? 0),
            limitBytes: (int) ($refusal->limit ?? 0),
            targetTier: $link['kind'] === 'pricing' ? null : $target,
            targetStorageBytes: is_numeric($targetStorage) ? (int) $targetStorage : null,
            upgradeUrl: $link['url'],
            trialOffer: $this->trialOffer($workspace, $owner, $target),
            linkKind: $link['kind'],
        ));

        AuditLogger::record('plan.storage_blocked', [
            'actor' => null,
            'target' => $owner,
            // Raised inside a respondent's request: the event is about the
            // owner, and nothing about the person filling the form belongs
            // in a billing record kept for two years.
            'context' => RequestContext::empty(),
            'summary' => 'A respondent was refused because the workspace storage is full.',
            'meta' => [
                'form_id' => $form->id,
                'workspace_id' => $workspace->id,
                'limit' => $refusal->limit,
                'current' => $refusal->current,
                'target_plan' => $refusal->targetPlan,
                'moment' => $moment,
            ],
        ]);
    }

    /**
     * The no-card trial, for a Free owner who can still take it, and only
     * when its plan stores at least as much as the plan the refusal points
     * at: that one is the cheapest that holds what was refused.
     */
    private function trialOffer(Workspace $workspace, User $owner, ?string $target): ?array
    {
        if ($target === null || PlanPolicy::tierForWorkspace($workspace) !== PlanPolicy::TIER_FREE) {
            return null;
        }

        $needed = PlanPolicy::limit($target, 'workspace_storage_bytes');

        return app(PlanTrialService::class)->reofferForStorage(
            $owner,
            self::GATE,
            is_numeric($needed) ? (int) $needed : PHP_INT_MAX,
        );
    }

    /**
     * The form's creator, when that is somebody other than the quota owner
     * and they still belong to the workspace. Throttled per person, like the
     * owner's message.
     */
    private function notifyPublisher(Form $form, Workspace $workspace, ?User $owner, PlanLimitException $refusal): void
    {
        $creatorId = (int) ($form->creator_id ?? 0);
        if ($creatorId === 0 || ($owner !== null && (int) $owner->id === $creatorId)) {
            return;
        }

        $creator = $workspace->users()->whereKey($creatorId)->first();
        if (! $creator instanceof User || blank($creator->email)) {
            return;
        }

        if (! DurableThrottle::claim('storage-blocked:publisher:'.$creator->id, now()->addHours(self::THROTTLE_HOURS))) {
            return;
        }

        Mail::to($creator)->queue(new StorageBlockedMail(
            owner: $creator,
            formTitle: (string) $form->title,
            workspaceName: (string) $workspace->name,
            usedBytes: (int) ($refusal->current ?? 0),
            limitBytes: (int) ($refusal->limit ?? 0),
            targetTier: null,
            targetStorageBytes: null,
            upgradeUrl: front_url('/forms/'.$form->slug.'/show/submissions'),
            audience: StorageBlockedMail::AUDIENCE_PUBLISHER,
        ));
    }
}
