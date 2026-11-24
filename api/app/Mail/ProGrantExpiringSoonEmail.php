<?php

namespace App\Mail;

use App\Models\User;
use App\Service\Plans\PlanPolicy;
use Illuminate\Bus\Queueable;
use Illuminate\Queue\SerializesModels;
use Illuminate\Support\Carbon;

/**
 * Gentle heads-up sent a few days before the user's gifted plan access ends,
 * or before the signature-form trial does.
 */
class ProGrantExpiringSoonEmail extends OpenFormMail
{
    use Queueable;
    use SerializesModels;

    public User $user;
    public Carbon $accessEndsAt;
    public int $daysLeft;
    public string $pricingUrl;

    /** Customer-facing name of the plan that is about to lapse. */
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

    /** Copy namespace: `plan_trial_expiring_soon` for the trial, `plan_grant_expiring_soon` for a gift. */
    public string $copy;

    public function __construct(
        User $user,
        Carbon $accessEndsAt,
        int $daysLeft,
        string $pricingUrl,
        string $tier = PlanPolicy::TIER_PRO,
        bool $trial = false,
        ?array $trialSummary = null,
    ) {
        $this->trialSummary = $trial ? $trialSummary : null;
        $this->user = $user;
        $this->accessEndsAt = $accessEndsAt;
        $this->daysLeft = $daysLeft;
        $this->pricingUrl = $pricingUrl;
        $this->planName = PlanPolicy::tierLabel($tier);
        $this->greetingName = (string) (strtok(trim((string) $user->name), ' ') ?: '');
        $this->copy = $trial ? 'plan_trial_expiring_soon' : 'plan_grant_expiring_soon';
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
        ]))->markdown('mail.user.pro_grant_expiring_soon', [
            'checkoutPlan' => $this->checkoutPlanName(),
            // What Free allows, for the trial's "what changes" line.
            'freeSigned' => (int) PlanPolicy::limit(PlanPolicy::TIER_FREE, 'signed_submissions_limit'),
        ]);
    }
}
