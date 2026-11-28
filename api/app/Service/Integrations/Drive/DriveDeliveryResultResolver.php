<?php

namespace App\Service\Integrations\Drive;

use App\Integrations\Google\Drive\DriveClient;
use App\Models\Integration\DriveSubmissionDelivery;
use App\Models\Integration\DriveSubmissionFile;

class DriveDeliveryResultResolver
{
    /** A database-only read. Never waits, uploads, or guesses a current folder. */
    public function resolve(DriveSubmissionDelivery $delivery): DriveDeliveryOutcome
    {
        $delivery = DriveSubmissionDelivery::find($delivery->id);
        if (!$delivery) {
            return new DriveDeliveryOutcome(DriveDeliveryOutcome::UNAVAILABLE, 'drive_delivery_missing');
        }
        if ($delivery->payload_version !== DriveSubmissionDelivery::PAYLOAD_VERSION) {
            return new DriveDeliveryOutcome(DriveDeliveryOutcome::UNAVAILABLE, 'drive_payload_version_unsupported');
        }
        if (!DriveDeliveryGuard::enabled() && $delivery->isWaiting()) {
            return new DriveDeliveryOutcome(DriveDeliveryOutcome::UNAVAILABLE, 'drive_delivery_disabled');
        }
        if ($delivery->isWaiting()) {
            return new DriveDeliveryOutcome(DriveDeliveryOutcome::PENDING, $delivery->error_code);
        }
        if (!in_array($delivery->state, [
            DriveSubmissionDelivery::STATE_SUCCEEDED, DriveSubmissionDelivery::STATE_NO_FILES,
        ], true)) {
            return new DriveDeliveryOutcome(DriveDeliveryOutcome::UNAVAILABLE, $delivery->error_code ?: $delivery->state);
        }

        $files = $delivery->files()->get()->keyBy('file_key');
        if (!is_array($delivery->manifest)
            || ($delivery->state === DriveSubmissionDelivery::STATE_NO_FILES && $files->isNotEmpty())
            || ($delivery->state === DriveSubmissionDelivery::STATE_SUCCEEDED && $files->isEmpty())
            || $files->contains(fn ($file) => $file->state !== DriveSubmissionFile::STATE_VERIFIED)) {
            return new DriveDeliveryOutcome(DriveDeliveryOutcome::UNAVAILABLE, 'drive_receipt_invalid');
        }
        $fields = [];
        $indexes = [];
        $used = [];
        foreach ($delivery->manifest as $field) {
            if (!is_array($field) || !is_string($field['field_id'] ?? null)
                || isset($fields[$field['field_id']])
                || !is_array($field['file_keys'] ?? null)
                || !is_array($field['source_indexes'] ?? null)
                || !array_is_list($field['file_keys']) || !array_is_list($field['source_indexes'])
                || count($field['file_keys']) !== count($field['source_indexes'])
                || collect($field['file_keys'])->contains(fn ($key) => !is_string($key))
                || collect($field['source_indexes'])->contains(fn ($index) => !is_int($index) || $index < 0)) {
                return new DriveDeliveryOutcome(DriveDeliveryOutcome::UNAVAILABLE, 'drive_receipt_invalid');
            }
            $fields[$field['field_id']] = [];
            $indexes[$field['field_id']] = $field['source_indexes'];
            foreach ($field['file_keys'] as $key) {
                $used[$key] = true;
                $file = $files->get($key);
                if (!$file || $file->state !== DriveSubmissionFile::STATE_VERIFIED || !$file->verified_at
                    || !DriveClient::validId($file->google_file_id)
                    || !DriveClient::validId($file->folder_id)
                    || !DriveClient::validFileLink($file->file_link, $file->google_file_id)
                    || $file->folder_link !== DriveClient::folderLink($file->folder_id)) {
                    return new DriveDeliveryOutcome(DriveDeliveryOutcome::UNAVAILABLE, 'drive_receipt_invalid');
                }
                $fields[$field['field_id']][] = [
                    'source_key' => $file->file_key,
                    'id' => $file->google_file_id,
                    'link' => $file->file_link,
                    'folder_id' => $file->folder_id,
                    'folder_link' => $file->folder_link,
                ];
            }
        }
        if (count($used) !== $files->count()) {
            return new DriveDeliveryOutcome(DriveDeliveryOutcome::UNAVAILABLE, 'drive_receipt_invalid');
        }

        return new DriveDeliveryOutcome(DriveDeliveryOutcome::READY, null, $fields, $indexes);
    }
}
