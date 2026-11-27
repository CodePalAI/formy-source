<?php

namespace App\Listeners\Billing;

use App\Events\Forms\FormSubmitted;
use App\Events\Payments\SubmissionAwaitingPayment;
use App\Jobs\Billing\CheckStorageQuotaThresholds;
use App\Service\Plans\StorageQuotaAlerts;

/**
 * A response to a form that stores files or signatures may just have filled
 * the workspace's storage a little more. Checks it against the alert
 * thresholds now, rather than the next morning. The check itself is queued
 * and deduplicated per workspace.
 */
class QueueStorageQuotaCheck
{
    public function handle(FormSubmitted|SubmissionAwaitingPayment $event): void
    {
        $form = $event->form;

        if (! StorageQuotaAlerts::storesFiles($form->properties, $form->signing_flow_enabled)) {
            return;
        }

        CheckStorageQuotaThresholds::queueFor($form->workspace_id !== null ? (int) $form->workspace_id : null);
    }
}
