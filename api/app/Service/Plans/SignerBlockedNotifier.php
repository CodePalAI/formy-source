<?php

namespace App\Service\Plans;

use App\Exceptions\PlanLimitException;
use App\Mail\SignerBlockedByQuotaMail;
use App\Models\Forms\Form;
use App\Models\User;
use App\Models\Workspace;
use App\Service\Audit\AuditLogger;
use App\Service\Audit\RequestContext;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Mail;

/**
 * Tells an owner the moment a respondent's signature is refused by the plan.
 *
 * The respondent is shown a neutral "unavailable" page, and before this the
 * owner learnt nothing until the next morning's quota digest, which goes out
 * once a month per threshold. A refused signer is the clearest evidence an
 * account has outgrown its plan, and the answers are already gone, so waiting
 * a day only loses the next one too.
 *
 * The form's creator hears about it too when they are not the quota owner: a
 * co-admin or member who published a signature form would otherwise never
 * learn that it is turning people away. They get no billing button, because
 * only the quota owner's purchase raises the allowance; they are asked to tell
 * the account owner instead.
 *
 * Never allowed to change what the respondent gets: the refusal is answered by
 * the caller whatever happens here.
 */
final class SignerBlockedNotifier
{
    /**
     * One message per person per day, however many signers arrive and on
     * however many forms: the quota that refused them is the account's.
     */
    public const THROTTLE_HOURS = 24;

    public const SOURCE_SURFACE = 'email';

    public const GATE = 'signer_blocked_email';

    public function notify(Form $form, PlanLimitException $refusal): void
    {
        if ($refusal->limitCode !== 'signed_submissions') {
            return;
        }

        $workspace = null;
        $owner = null;

        try {
            $workspace = $form->workspace;
            $owner = $workspace ? PlanPolicy::quotaOwner($workspace) : null;
            if ($owner !== null && ! blank($owner->email)) {
                $this->notifyOwner($form, $workspace, $owner, $refusal);
            }
        } catch (\Throwable $e) {
            Log::error('signer_blocked.notify_failed', ['form_id' => $form->id, 'error' => $e->getMessage()]);
        }

        try {
            if ($workspace instanceof Workspace) {
                $this->notifyPublisher($form, $workspace, $owner, $refusal);
            }
        } catch (\Throwable $e) {
            Log::error('signer_blocked.publisher_notify_failed', ['form_id' => $form->id, 'error' => $e->getMessage()]);
        }
    }

    private function notifyOwner(Form $form, Workspace $workspace, User $owner, PlanLimitException $refusal): void
    {
        if (! DurableThrottle::claim('signer-blocked:owner:'.$owner->id, now()->addHours(self::THROTTLE_HOURS))) {
            return;
        }

        $target = $refusal->targetPlan;
        $link = SignedAllowance::upgradeLink($owner, $workspace, $target, self::GATE);
        $targetAllowance = in_array($target, SignedAllowance::SELLABLE_TIERS, true)
            ? PlanPolicy::limit($target, 'signed_submissions_limit')
            : null;
        // An owner who never took the signature-form trial is offered it
        // first: it unblocks the form today and asks for nothing.
        $trial = PlanPolicy::tierForWorkspace($workspace) === PlanPolicy::TIER_FREE
            ? app(PlanTrialService::class)->reofferFor($owner, self::GATE)
            : null;

        $running = PlanPolicy::signedSubmissionsShownWindow($workspace)['trial'];

        Mail::to($owner)->queue(new SignerBlockedByQuotaMail(
            owner: $owner,
            formTitle: (string) $form->title,
            allowance: (int) ($refusal->limit ?? 0),
            window: PlanPolicy::signedSubmissionsWindow($workspace),
            targetTier: $link['kind'] === 'pricing' ? null : $target,
            planAllowance: is_numeric($targetAllowance) ? (int) $targetAllowance : null,
            upgradeUrl: $link['url'],
            trialOffer: $trial,
            linkKind: $link['kind'],
            trialEndsAt: $running['ends_at'] ?? null,
            freeAllowance: $running['free_limit'] ?? null,
        ));

        AuditLogger::record('plan.signer_blocked', [
            'actor' => null,
            'target' => $owner,
            // Raised inside a respondent's request: the event is about the
            // owner, and nothing about the person filling the form belongs
            // in a billing record kept for two years.
            'context' => RequestContext::empty(),
            'summary' => 'A respondent signature was refused by the signed-document quota.',
            'meta' => [
                'form_id' => $form->id,
                'workspace_id' => $workspace->id,
                'limit' => $refusal->limit,
                'current' => $refusal->current,
                'target_plan' => $refusal->targetPlan,
            ],
        ]);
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

        if (! DurableThrottle::claim('signer-blocked:publisher:'.$creator->id, now()->addHours(self::THROTTLE_HOURS))) {
            return;
        }

        $running = PlanPolicy::signedSubmissionsShownWindow($workspace)['trial'];

        Mail::to($creator)->queue(new SignerBlockedByQuotaMail(
            owner: $creator,
            formTitle: (string) $form->title,
            allowance: (int) ($refusal->limit ?? 0),
            window: PlanPolicy::signedSubmissionsWindow($workspace),
            targetTier: null,
            planAllowance: null,
            upgradeUrl: front_url('/forms/'.$form->slug.'/show/share'),
            audience: SignerBlockedByQuotaMail::AUDIENCE_PUBLISHER,
            trialEndsAt: $running['ends_at'] ?? null,
            freeAllowance: $running['free_limit'] ?? null,
        ));
    }
}
