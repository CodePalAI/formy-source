<?php

namespace App\Mail;

use App\Models\User;
use App\Service\Plans\PlanPolicy;
use Illuminate\Bus\Queueable;
use Illuminate\Queue\SerializesModels;

/**
 * Sent when the user's gifted plan access has ended, gently inviting them to
 * subscribe so they keep the features they have been using. The same mail
 * closes the signature-form trial, worded as a trial.
 */
class ProGrantEndedEmail extends OpenFormMail
{
    use Queueable;
    use SerializesModels;

    public User $user;
    public string $pricingUrl;

    /** Customer-facing name of the plan that just lapsed. */
    public string $planName;

    public string $greetingName;

    /**
     * What the account did during the trial and the plan that fits it:
     * `{signed, responses, checkout_url, checkout_tier}`. Trial only.
     *
     * The generic "see the plans" ending gave someone who had just used a paid
     * plan for two weeks nothing to weigh. Their own numbers against what Free
     * keeps, and one click to the plan that covers them, do.
     */
    public ?array $trialSummary = null;

    /** Copy namespace: `plan_trial_ended` for the trial, `plan_grant_ended` for a gift. */
    public string $copy;

    public function __construct(
        User $user,
        string $pricingUrl,
        string $tier = PlanPolicy::TIER_PRO,
        bool $trial = false,
        ?array $trialSummary = null,
    ) {
        $this->trialSummary = $trial ? $trialSummary : null;
        $this->user = $user;
        $this->pricingUrl = $pricingUrl;
        $this->planName = PlanPolicy::tierLabel($tier);
        $this->greetingName = (string) (strtok(trim((string) $user->name), ' ') ?: '');
        $this->copy = $trial ? 'plan_trial_ended' : 'plan_grant_ended';
    }

    /** Resolved under the mail's own locale. */
    public function checkoutPlanName(): ?string
    {
        $tier = $this->trialSummary['checkout_tier'] ?? null;

        return is_string($tier) ? PlanPolicy::tierLabel($tier) : null;
    }

    public function build()
    {
        return $this->subject(trans('messages.mail.subject.' . $this->copy, [
            'plan' => $this->planName,
        ]))->markdown('mail.user.pro_grant_ended', [
            'checkoutPlan' => $this->checkoutPlanName(),
            // What Free allows, for the trial's "what changes" line.
            'freeSigned' => (int) PlanPolicy::limit(PlanPolicy::TIER_FREE, 'signed_submissions_limit'),
        ]);
    }
}
