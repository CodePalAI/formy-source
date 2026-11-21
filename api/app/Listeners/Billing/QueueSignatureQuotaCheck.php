<?php

namespace App\Listeners\Billing;

use App\Events\Forms\FormSubmitted;
use App\Events\Payments\SubmissionAwaitingPayment;
use App\Jobs\Billing\CheckSignatureQuotaThresholds;
use App\Service\Plans\SignedAllowance;

/**
 * A response to a form that collects signatures may just have consumed a
 * signed document, by being signed or by going out for signature. Checks the
 * account's balance against the alert thresholds now, rather than the next
 * morning. The check itself is queued and deduplicated per workspace.
 */
class QueueSignatureQuotaCheck
{
    public function handle(FormSubmitted|SubmissionAwaitingPayment $event): void
    {
        $form = $event->form;

        if (! SignedAllowance::collectsSignatures($form)) {
            return;
        }

        CheckSignatureQuotaThresholds::queueFor($form->workspace_id !== null ? (int) $form->workspace_id : null);
    }
}
