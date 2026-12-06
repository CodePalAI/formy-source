<?php

namespace App\Mail;

use App\Models\Billing\DiscountEligibilityRequest;
use App\Models\Billing\Subscription;
use App\Models\User;
use Illuminate\Bus\Queueable;
use Illuminate\Queue\SerializesModels;

/**
 * The discount was approved. What happens next depends on where the user
 * stands, and the email says exactly that:
 *
 * - no subscription yet: the checkout now opens with the discount, from the
 *   first charge;
 * - on the card trial: the first charge after the trial is already reduced;
 * - already paying: the discount starts at the next charge.
 */
class DiscountRequestApprovedEmail extends OpenFormMail
{
    use Queueable;
    use SerializesModels;

    public function __construct(
        public User $user,
        public DiscountEligibilityRequest $discountRequest,
        public ?Subscription $subscription,
        public string $actionUrl,
    ) {
    }

    public function build(): self
    {
        $state = match ($this->subscription?->status) {
            'trialing' => 'trialing',
            'active' => 'active',
            default => 'none',
        };

        return $this->subject(trans('messages.mail.subject.discount_request_approved'))
            ->markdown('mail.user.discount_request_approved', [
                'state' => $state,
                'percent' => \App\Service\Billing\DiscountEligibility::PERCENT,
                'greetingName' => (string) (strtok(trim((string) $this->user->name), ' ') ?: ''),
                'trialEndsAt' => $state === 'trialing' ? $this->subscription?->trial_ends_at : null,
            ]);
    }
}
