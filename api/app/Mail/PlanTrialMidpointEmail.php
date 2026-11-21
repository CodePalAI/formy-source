<?php

namespace App\Mail;

use App\Models\User;
use App\Service\Admin\AdminSubscriptionService;
use App\Service\Plans\PlanPolicy;
use Illuminate\Bus\Queueable;
use Illuminate\Queue\SerializesModels;
use Illuminate\Support\Carbon;

/**
 * Halfway through the no-card trial: what the account has done on it so far,
 * the date it ends, and what is still open until then.
 *
 * Between the start receipt and the reminder three days out there was
 * silence, so an owner who had not sent their form yet heard nothing until
 * the trial was nearly gone. This is a check-in, not a sales email: its button
 * goes back to the forms, and the checkout is a quiet link for someone who
 * has already decided.
 */
class PlanTrialMidpointEmail extends OpenFormMail
{
    use Queueable;
    use SerializesModels;

    public User $user;
    public Carbon $accessEndsAt;
    public string $formsUrl;

    /** Customer-facing name of the plan being tried. */
    public string $planName;

    public string $greetingName;

    /**
     * {@see \App\Service\Plans\TrialUsageSummary::for()}: what the trial has
     * been used for so far and the plan that fits it. Null while unused.
     */
    public ?array $trialSummary;

    public function __construct(
        User $user,
        Carbon $accessEndsAt,
        string $formsUrl,
        string $tier = PlanPolicy::TIER_BASIC,
        ?array $trialSummary = null,
    ) {
        $this->user = $user;
        $this->accessEndsAt = $accessEndsAt;
        $this->formsUrl = $formsUrl;
        $this->planName = PlanPolicy::tierLabel($tier);
        $this->greetingName = (string) (strtok(trim((string) $user->name), ' ') ?: '');
        $this->trialSummary = $trialSummary;
    }

    /** Resolved under the mail's own locale. */
    public function checkoutPlanName(): ?string
    {
        $tier = $this->trialSummary['checkout_tier'] ?? null;

        return is_string($tier) ? PlanPolicy::tierLabel($tier) : null;
    }

    public function build()
    {
        return $this->subject(trans('messages.mail.subject.plan_trial_midpoint', [
            'plan' => $this->planName,
        ]))->markdown('mail.user.plan_trial_midpoint', [
            'checkoutPlan' => $this->checkoutPlanName(),
            'endsAt' => $this->accessEndsAt->copy()
                ->setTimezone(config('email.send_window.timezone', 'Asia/Jerusalem'))
                ->isoFormat('LL'),
            'reminderDays' => AdminSubscriptionService::REMINDER_DAYS,
        ]);
    }
}
