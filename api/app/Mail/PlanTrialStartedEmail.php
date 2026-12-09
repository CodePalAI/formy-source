<?php

namespace App\Mail;

use App\Models\User;
use App\Service\Plans\PlanPolicy;
use Illuminate\Bus\Queueable;
use Illuminate\Queue\SerializesModels;
use Illuminate\Support\Carbon;

/**
 * Tells the owner their signature-form trial has started: which plan, until
 * when, and that it simply ends — no card, nothing to cancel.
 *
 * When the owner started it from the offer (`$accepted`), it is the receipt
 * for that choice rather than news of a gift.
 *
 * The trial starts from a save in the editor, and the only in-app sign of it
 * is a dashboard banner, which half of our users (on phones) may not see for
 * days. Without this the reminder three days before the end would be the
 * first they hear of it.
 */
class PlanTrialStartedEmail extends OpenFormMail
{
    use Queueable;
    use SerializesModels;

    public User $user;
    public Carbon $accessEndsAt;
    public int $days;
    public string $pricingUrl;

    /** Customer-facing name of the plan being tried. */
    public string $planName;

    public string $greetingName;

    /** Started by the owner from the in-app offer, not by publishing. */
    public bool $accepted;

    public function __construct(
        User $user,
        Carbon $accessEndsAt,
        int $days,
        string $pricingUrl,
        string $tier = PlanPolicy::TIER_BASIC,
        bool $accepted = false,
    ) {
        $this->accepted = $accepted;
        $this->user = $user;
        $this->accessEndsAt = $accessEndsAt;
        $this->days = $days;
        $this->pricingUrl = $pricingUrl;
        $this->planName = PlanPolicy::tierLabel($tier);
        $this->greetingName = (string) (strtok(trim((string) $user->name), ' ') ?: '');
    }

    public function build()
    {
        return $this->subject(trans('messages.mail.subject.'.($this->accepted ? 'plan_trial_accepted' : 'plan_trial_started'), [
            'plan' => $this->planName,
            'days' => $this->days,
        ]))->markdown('mail.user.plan_trial_started', [
            'freeSigned' => (int) PlanPolicy::limit(PlanPolicy::TIER_FREE, 'signed_submissions_limit'),
        ]);
    }
}
