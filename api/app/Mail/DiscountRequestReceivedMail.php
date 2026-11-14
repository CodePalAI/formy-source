<?php

namespace App\Mail;

use App\Models\Billing\DiscountEligibilityRequest;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Queue\SerializesModels;

/**
 * Tells the sales mailbox that a nonprofit or student asked for the discount.
 *
 * Deliberately carries no proof: the document is personal data that must stay
 * in the private bucket, where it is deleted on schedule. A copy in a mailbox
 * would outlive every retention promise. The email links to the backoffice
 * queue instead, where opening the file is audited.
 */
class DiscountRequestReceivedMail extends OpenFormMail implements ShouldQueue
{
    use Queueable;
    use SerializesModels;

    public function __construct(public DiscountEligibilityRequest $discountRequest)
    {
    }

    public function build(): self
    {
        $request = $this->discountRequest;
        $user = $request->user;

        $mail = $this
            ->subject(trans('messages.discount_request.mail_subject', [
                'type' => trans('messages.discount_request.types.'.$request->type),
                'name' => $request->organization_name,
            ]))
            ->markdown('mail.billing.discount-request-received', [
                'discountRequest' => $request,
                'user' => $user,
                'typeLabel' => trans('messages.discount_request.types.'.$request->type),
                'reviewUrl' => front_url('/admin/discount-requests?request='.$request->id),
                'lookupUrl' => front_url('/admin/lookup?user_id='.$request->user_id),
            ]);

        if ($user !== null && is_string($user->email) && $user->email !== '') {
            $mail->replyTo($user->email, $user->name);
        }

        return $mail;
    }
}
