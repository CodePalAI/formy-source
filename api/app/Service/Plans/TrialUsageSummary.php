<?php

namespace App\Service\Plans;

use App\Models\Billing\ProGrantOffer;
use App\Models\Forms\Form;
use App\Models\Forms\FormSubmission;
use App\Service\UserHelper;
use Illuminate\Support\Carbon;

/**
 * Read-only: what a trial was used for, for the trial's reminder and closing
 * emails. Kept out of the grants job so the job stays a writer of grants only.
 */
final class TrialUsageSummary
{
    /** The checkout gate of the reminder and the closing email. */
    public const GATE = 'trial_email';

    /**
     * What the account did on the trial, and the smallest plan that covers a
     * month of it. Someone who signed eight documents in two weeks is offered
     * Lite, not the Basic they were trying; the checkout opens on that plan.
     *
     * Null when the trial was not used at all: "0 signed documents and 0
     * responses" beside a checkout button reads as a reproach, not a reason,
     * so those emails keep their plain ending.
     *
     * `$gate` names the email the checkout link sits in, so the checkout
     * funnel can tell the halfway check-in, the reminders and the closing
     * email apart.
     *
     * @return array{forms: int, signed: int, responses: int, free_signed: int, checkout_tier: string, checkout_signed: int|null, checkout_url: string}|null
     */
    public static function for(ProGrantOffer $offer, string $gate = self::GATE): ?array
    {
        if (! $offer->user || ! $offer->accepted_at) {
            return null;
        }

        $since = $offer->accepted_at;
        $until = min(Carbon::now(), $offer->access_ends_at ?? Carbon::now());
        $formIds = Form::query()
            ->whereIn('workspace_id', $offer->user->workspaces()->wherePivot('role', 'admin')->select('workspaces.id'))
            ->select('id');
        $inTrial = fn () => FormSubmission::query()
            ->whereIn('form_id', $formIds)
            ->whereBetween('created_at', [$since, $until]);

        // Counted the way the meter counts a document, so the plan offered is
        // one the account will not be refused on: signed and completed, or out
        // for signature on a routed chain.
        $signed = $inTrial()
            ->where(fn ($query) => $query
                ->where(fn ($done) => $done->where('status', FormSubmission::STATUS_COMPLETED)->where('is_signed', true))
                ->orWhereHas('participants', fn ($participants) => $participants->consumingQuota()))
            ->count();
        $responses = $inTrial()->where('status', FormSubmission::STATUS_COMPLETED)->count();
        // The forms that did the work: each one that received a response.
        $forms = $responses === 0 ? 0 : $inTrial()
            ->where('status', FormSubmission::STATUS_COMPLETED)
            ->distinct()
            ->count('form_id');
        if ($signed === 0 && $responses === 0) {
            return null;
        }

        $days = max(1, (int) ceil($since->floatDiffInDays($until)));
        $monthly = (int) ceil($signed * 30 / $days);
        $tier = PlanPolicy::minimumTierForLimit('signed_submissions_limit', max(1, $monthly), PlanPolicy::TIER_FREE);
        // Beyond every self-serve allowance: the largest plan, never a smaller
        // one that would refuse them.
        if (! in_array($tier, [PlanPolicy::TIER_LITE, PlanPolicy::TIER_BASIC, PlanPolicy::TIER_PRO], true)) {
            $tier = PlanPolicy::TIER_PRO;
        }
        // An account with teammates needs a plan that keeps them: on one
        // without team invites they are removed, or billed as extra seats.
        $teamTier = PlanPolicy::minimumTierForFeature('team_invites');
        if ($teamTier !== null && (new UserHelper($offer->user))->getActiveMembersCount() > 1
            && PlanPolicy::tierRank($tier) < PlanPolicy::tierRank($teamTier)) {
            $tier = $teamTier;
        }

        return [
            'forms' => $forms,
            'signed' => $signed,
            'responses' => $responses,
            'free_signed' => (int) PlanPolicy::limit(PlanPolicy::TIER_FREE, 'signed_submissions_limit'),
            'checkout_tier' => $tier,
            'checkout_signed' => is_numeric($allowance = PlanPolicy::limit($tier, 'signed_submissions_limit')) ? (int) $allowance : null,
            'checkout_url' => front_url('/redirect/checkout?'.http_build_query([
                'plan' => $tier,
                'source_surface' => 'email',
                'gate' => $gate,
            ])),
        ];
    }
}
