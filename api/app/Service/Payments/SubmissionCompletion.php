<?php

namespace App\Service\Payments;

use App\Events\Forms\FormSubmitted;
use App\Jobs\Integrations\DeliverDriveSubmissionJob;
use App\Jobs\Integrations\DeliverSheetsItemRowsJob;
use App\Models\Forms\Form;
use App\Models\Forms\FormSubmission;
use App\Models\Payments\FormPayment;
use App\Service\Integrations\Drive\DriveDeliveryRegistrar;
use App\Service\Integrations\Sheets\SheetsDeliveryRegistrar;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;

/**
 * The tail of a response's submission, run once its payment is verified.
 *
 * StoreFormSubmissionJob held these back when the response owed money: the
 * Drive and Sheets intents, and FormSubmitted with everything that listens to
 * it (the owner's email, webhooks and automations, Morning). This sends them
 * as that job would have, rebuilt from the stored response as it stands when
 * this runs: the data it stored plus its id, and its stored meta. A
 * respondent cannot edit a payment form's response or match an existing one
 * (PaymentFormConflicts), and an edit made before this runs, such as an
 * owner's correction, is held as well and announces nothing. So this is
 * always a first, unmatched completion, and it carries those corrections.
 *
 * At most once per payment: the conditional update of
 * completion_dispatched_at lets one caller through, before anything is sent.
 * A worker that dies between the claim and the sending loses the
 * notifications; the payment itself is already recorded.
 */
class SubmissionCompletion
{
    public function __construct(
        private readonly DriveDeliveryRegistrar $drive,
        private readonly SheetsDeliveryRegistrar $sheets,
    ) {
    }

    /** True when this call completed the response. */
    public function complete(FormPayment $payment): bool
    {
        $form = Form::query()->find($payment->form_id);
        $submission = FormSubmission::query()->find($payment->form_submission_id);
        if ($form === null || $submission === null) {
            // The response was deleted, or its form was moved to the trash:
            // there is nothing left to tell anyone about. The claim is still
            // taken, so the reconcile sweep stops sending it back here.
            if ($this->claim($payment)) {
                Log::warning('payments.completion_skipped', [
                    'payment' => $payment->public_id,
                    'reason' => $form === null ? 'form_missing' : 'submission_missing',
                ]);
            }

            return false;
        }

        $data = is_array($submission->data) ? $submission->data : [];
        $data['submission_id'] = $submission->id;
        $meta = is_array($submission->meta) ? $submission->meta : [];

        $deliveries = DB::transaction(function () use ($payment, $form, $submission, $data, $meta): ?array {
            if (!$this->claim($payment)) {
                return null;
            }

            return [
                'drive' => $this->drive->register($form, $data, $submission->id, false, false, $meta),
                'sheets' => $this->sheets->register($form, $data, $submission->id, false, false, $meta),
            ];
        });

        if ($deliveries === null) {
            return false;
        }

        FormSubmitted::dispatch($form, $data, $meta, [
            'version' => 1,
            'drive_delivery_ids' => $deliveries['drive'],
            'payment' => ['public_id' => $payment->public_id],
        ], false, false);

        foreach ($deliveries['drive'] as $deliveryId) {
            DeliverDriveSubmissionJob::dispatch($deliveryId)->afterCommit();
        }
        foreach ($deliveries['sheets'] as $deliveryId) {
            DeliverSheetsItemRowsJob::dispatch($deliveryId);
        }

        return true;
    }

    /** Lets exactly one caller through for a paid response. */
    private function claim(FormPayment $payment): bool
    {
        return FormPayment::query()
            ->whereKey($payment->id)
            ->where('status', FormPayment::STATUS_PAID)
            ->whereNull('completion_dispatched_at')
            ->update(['completion_dispatched_at' => now()]) === 1;
    }
}
