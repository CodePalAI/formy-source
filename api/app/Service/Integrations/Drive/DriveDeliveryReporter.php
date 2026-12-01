<?php

namespace App\Service\Integrations\Drive;

use App\Jobs\Integrations\ResumeSheetsAfterDriveDeliveryJob;
use App\Models\Integration\DriveSubmissionDelivery;
use App\Models\Integration\DriveSubmissionFile;
use App\Models\Integration\FormIntegrationsEvent;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;

class DriveDeliveryReporter
{
    public function record(DriveSubmissionDelivery $delivery): void
    {
        DB::transaction(function () use ($delivery): void {
            $current = DriveSubmissionDelivery::query()->whereKey($delivery->id)->lockForUpdate()->first();
            if (!$current || $current->isWaiting()) {
                return;
            }

            $counts = $current->files()->get()->countBy('state');
            $delivered = $counts->get(DriveSubmissionFile::STATE_VERIFIED, 0);
            $attempted = $counts->sum();
            $fingerprint = hash('sha256', json_encode([$current->state, $current->error_code, $counts->all()]));
            if ($current->event_fingerprint === $fingerprint) {
                return;
            }

            $status = match ($current->state) {
                DriveSubmissionDelivery::STATE_SUCCEEDED => FormIntegrationsEvent::STATUS_SUCCESS,
                DriveSubmissionDelivery::STATE_NO_FILES, DriveSubmissionDelivery::STATE_SKIPPED => FormIntegrationsEvent::STATUS_SKIPPED,
                default => FormIntegrationsEvent::STATUS_ERROR,
            };
            $reason = $current->error_code ?? 'drive_uploaded';
            if ($current->state === DriveSubmissionDelivery::STATE_SUCCEEDED
                && ($current->destination['routing_withheld'] ?? false)) {
                $reason = 'drive_folder_routing_unavailable';
            }
            $data = [
                'reason' => $reason,
                'drive_delivery_id' => $current->id,
                'delivery_state' => $current->state,
                'delivered' => $delivered,
                'attempted' => $attempted,
            ];
            if ($status === FormIntegrationsEvent::STATUS_ERROR) {
                $data['message'] = self::message($reason);
                Log::warning('drive.delivery.unavailable', [
                    'drive_delivery_id' => $current->id,
                    'form_id' => $current->form_id,
                    'form_integration_id' => $current->form_integration_id,
                    'state' => $current->state,
                    'error_code' => $reason,
                ]);
            } elseif ($current->destination) {
                $data['folder'] = implode(' / ', array_merge(
                    [$current->destination['root_name']],
                    $current->destination['segments'],
                ));
            }

            $current->formIntegration?->events()->create(['status' => $status, 'data' => $data]);
            $current->update(['event_fingerprint' => $fingerprint]);

            // The handoff must see committed file receipts and never hold up
            // Drive settlement. The Sheets sweep remains the lost-job/race fallback.
            ResumeSheetsAfterDriveDeliveryJob::dispatch((int) $current->id)->afterCommit();
        });
    }

    public static function message(string $code): string
    {
        if (preg_match('/^drive_http_(\d{3})$/D', $code, $matches)) {
            return 'Google Drive rejected the request (HTTP ' . $matches[1] . ').';
        }

        return match ($code) {
            'drive_delivery_disabled' => 'Drive delivery receipts are paused on this installation.',
            'drive_integration_inactive' => 'The selected Drive connection is paused or deleted.',
            'drive_account_changed' => 'The selected Drive account changed. This delivery remains bound to the original account.',
            'drive_account_unavailable', 'drive_scope_missing', 'drive_account_not_in_workspace' =>
                'The original Google Drive account is unavailable or no longer has the required access.',
            'drive_files_missing', 'drive_storage_unreadable' => 'An expected file is no longer readable in Formy storage.',
            'drive_partially_delivered' => 'Only some of the expected files have verified Drive copies.',
            'drive_receipt_mismatch' => 'The Drive object does not match the recorded upload identity or destination.',
            'drive_source_changed' => 'The stored upload changed after this delivery was prepared.',
            'drive_snapshot_unavailable', 'drive_payload_version_unsupported' => 'This worker cannot read the original Drive delivery snapshot.',
            'drive_source_unavailable' => 'The original form or completed submission is no longer available.',
            default => 'The Drive upload could not be verified. The response remains saved in Formy.',
        };
    }
}
