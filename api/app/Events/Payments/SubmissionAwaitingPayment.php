<?php

namespace App\Events\Payments;

use App\Models\Forms\Form;
use App\Models\Forms\FormSubmission;
use App\Models\Payments\FormPayment;
use Illuminate\Foundation\Events\Dispatchable;
use Illuminate\Queue\SerializesModels;

/**
 * A response was stored and owes a payment.
 *
 * Dispatched instead of FormSubmitted: the owner's notifications,
 * integrations and deliveries wait until the payment is verified
 * (SubmissionCompletion dispatches FormSubmitted then). Also dispatched for
 * an edit of a response still waiting for its payment, which is held the same
 * way. Only what the stored response itself changes listens here: the
 * submission caches, and the storage and signature quota checks, since the
 * response already uses both.
 */
class SubmissionAwaitingPayment
{
    use Dispatchable;
    use SerializesModels;

    public function __construct(
        public Form $form,
        public FormSubmission $submission,
        public FormPayment $payment,
    ) {
    }
}
