<?php

namespace App\Mail;

use App\Models\User;
use App\Service\Plans\PlanPolicy;
use Illuminate\Support\Carbon;

/**
 * The no-card trial's last reminder, sent in its final 24 hours.
 *
 * The reminder three days out is easy to set aside; the change it describes
 * lands the moment the trial ends, and for an account that signs more than
 * Free's monthly allowance that is the moment signers start being turned
 * away. This says when, to the hour, with the same numbers and the same
 * checkout as the reminder, and that doing nothing costs nothing.
 *
 * Same template as {@see ProGrantExpiringSoonEmail}, its own copy and class,
 * so the email log and the checkout funnel can tell the two apart.
 */
class PlanTrialLastDayEmail extends ProGrantExpiringSoonEmail
{
    /** 0 when the trial ends later today, 1 when it ends tomorrow (Israel time). */
    public int $endsTomorrow;

    public string $endsAtTime;

    public function __construct(
        User $user,
        Carbon $accessEndsAt,
        string $pricingUrl,
        string $tier = PlanPolicy::TIER_BASIC,
        ?array $trialSummary = null,
    ) {
        $timezone = config('email.send_window.timezone', 'Asia/Jerusalem');
        $local = $accessEndsAt->copy()->setTimezone($timezone);
        $this->endsTomorrow = $local->isSameDay(Carbon::now($timezone)) ? 0 : 1;
        $this->endsAtTime = $local->format('H:i');

        parent::__construct($user, $accessEndsAt, $this->endsTomorrow, $pricingUrl, $tier, true, $trialSummary);
        $this->copy = 'plan_trial_last_day';
    }

    public function build()
    {
        return $this->subject(trans_choice('messages.mail.subject.plan_trial_last_day', $this->endsTomorrow, [
            'plan' => $this->planName,
        ]))->markdown('mail.user.pro_grant_expiring_soon', [
            'checkoutPlan' => $this->checkoutPlanName(),
            'freeSigned' => (int) PlanPolicy::limit(PlanPolicy::TIER_FREE, 'signed_submissions_limit'),
        ]);
    }
}
