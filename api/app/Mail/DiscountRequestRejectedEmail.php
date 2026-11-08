<?php

namespace App\Mail;

use App\Models\Billing\DiscountEligibilityRequest;
use App\Models\User;
use Illuminate\Bus\Queueable;
use Illuminate\Queue\SerializesModels;

/**
 * The discount request was not approved, with the moderator's reason and a
 * way to send a corrected request.
 */
class DiscountRequestRejectedEmail extends OpenFormMail
{
    use Queueable;
    use SerializesModels;

    public function __construct(
        public User $user,
        public DiscountEligibilityRequest $discountRequest,
        public string $actionUrl,
    ) {
    }

    public function build(): self
    {
        return $this->subject(trans('messages.mail.subject.discount_request_rejected'))
            ->markdown('mail.user.discount_request_rejected', [
                'greetingName' => (string) (strtok(trim((string) $this->user->name), ' ') ?: ''),
                'reason' => (string) $this->discountRequest->reason,
            ]);
    }
}
