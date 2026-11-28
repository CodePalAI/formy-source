<?php

namespace App\Service\Integrations\Sheets;

use App\Integrations\Data\SpreadsheetData;
use App\Integrations\Google\Sheets\SheetsLinkCell;
use App\Integrations\Google\Sheets\SheetsPreparationFailed;
use App\Models\Integration\DriveSubmissionDelivery;
use App\Models\Integration\FormIntegration;
use App\Models\Integration\SheetsSubmissionDelivery;
use App\Service\Integrations\Drive\DriveDeliveryGuard;
use App\Service\Integrations\Drive\DriveDeliveryOutcome;
use App\Service\Integrations\Drive\DriveDeliveryRegistrar;
use App\Service\Integrations\Drive\DriveDeliveryResultResolver;
use Illuminate\Support\Facades\DB;

final class SheetsAttachmentProjection
{
    public const WAITING = 'sheets_drive_waiting';
    public const DISABLED = 'sheets_drive_disabled';

    /** DB-only, before a sender claim or connection reservation is taken. */
    public function prepare(SheetsSubmissionDelivery $delivery): bool
    {
        return DB::transaction(function () use ($delivery): bool {
            $integration = FormIntegration::query()->whereKey($delivery->form_integration_id)
                ->with('form.workspace')->lockForUpdate()->first();
            $current = SheetsSubmissionDelivery::query()->whereKey($delivery->id)->lockForUpdate()->first();
            if (!$current || $current->state !== SheetsSubmissionDelivery::STATE_PENDING) {
                return false;
            }
            $policy = $current->payload['attachments'] ?? null;
            if (!$policy && !SheetsProtocol::isV2($integration ?? new FormIntegration())) {
                return true;
            }
            try {
                if (($policy !== null && !is_array($policy))
                    || (($current->payload['version'] ?? null) === SheetsSubmissionDelivery::ATTACHMENT_PAYLOAD_VERSION && $policy === null)) {
                    throw new SheetsPreparationFailed('The saved attachment policy is unreadable.', 'sheets_drive_projection_invalid');
                }
                if ($policy !== null) {
                    $this->assertPolicy($current, $policy);
                }
                if (!$integration || $integration->trashed() || !$integration->form) {
                    throw new SheetsPreparationFailed('The connection or form was removed.', 'connection_removed');
                }
                SheetsProtocol::assertWriter($integration);
                if ($integration->status !== FormIntegration::STATUS_ACTIVE) {
                    throw new SheetsPreparationFailed('The Sheets connection is paused.', 'connection_paused');
                }
                if (!SpreadsheetData::isReady($integration->data)
                    || ($integration->data->protocol_setup_state ?? 'ready') !== 'ready') {
                    throw new SheetsPreparationFailed('The saved spreadsheet is still being prepared.', 'destination_not_ready');
                }
                $this->prepareDestination($current, $integration);
                if ($policy !== null) {
                    $this->source($current, $integration, $policy);
                    if (!$current->attachment_projection) {
                        $current->attachment_projection = $this->projection($current, $integration, $policy);
                        $current->attachment_projection_prepared_at = now();
                        $current->save();
                    }
                    $this->cells($current);
                }
                $delivery->setRawAttributes($current->getAttributes(), true);

                return true;
            } catch (SheetsPreparationFailed $error) {
                $current->update([
                    'state' => SheetsSubmissionDelivery::STATE_BLOCKED,
                    'error_code' => $error->reasonCode,
                    'error_message' => $error->getMessage(),
                    'review_reason' => null,
                ]);
                $delivery->setRawAttributes($current->getAttributes(), true);

                return false;
            }
        });
    }

    /** Poll only local verified evidence, without queue attempts or owner-error spam. */
    public function canResume(SheetsSubmissionDelivery $delivery): bool
    {
        if (!str_starts_with((string) $delivery->error_code, 'sheets_drive_')) {
            return true;
        }
        $policy = $delivery->payload['attachments'] ?? null;
        $integration = $delivery->formIntegration()->with('form.workspace')->first();
        if (!is_array($policy) || !$integration?->form || $integration->trashed()) {
            return false;
        }
        try {
            $this->assertPolicy($delivery, $policy);
            $receipt = $this->source($delivery, $integration, $policy);
            $status = $receipt ? app(DriveDeliveryResultResolver::class)->resolve($receipt)->status : DriveDeliveryOutcome::READY;
            $nextReason = match ($status) {
                DriveDeliveryOutcome::READY => null,
                DriveDeliveryOutcome::PENDING => self::WAITING,
                default => 'sheets_drive_files_unavailable',
            };

            return $nextReason === null || $nextReason !== $delivery->error_code;
        } catch (SheetsPreparationFailed $error) {
            return $error->reasonCode !== $delivery->error_code;
        }
    }

    /** Rechecked immediately before the one-shot send permission is consumed. */
    public function assertSendable(SheetsSubmissionDelivery $delivery, FormIntegration $integration): void
    {
        $policy = $delivery->payload['attachments'] ?? null;
        if ($policy === null) {
            return;
        }
        $this->assertPolicy($delivery, $policy);
        $this->source($delivery, $integration, $policy);
        $this->cells($delivery);
    }

    public function cells(SheetsSubmissionDelivery $delivery): array
    {
        $policy = $delivery->payload['attachments'] ?? null;
        if ($policy === null) {
            return [];
        }
        $projection = $delivery->attachment_projection;
        if (!is_array($projection) || ($projection['version'] ?? null) !== 1
            || ($projection['policy_hash'] ?? null) !== hash('sha256', json_encode($policy))
            || !is_array($projection['cells'] ?? null)) {
            throw new SheetsPreparationFailed('Verified Drive links have not been prepared for this response.', 'sheets_drive_projection_invalid');
        }

        return array_map(SheetsLinkCell::restore(...), $projection['cells']);
    }

    private function assertPolicy(SheetsSubmissionDelivery $delivery, array $policy): void
    {
        if (!SheetsAttachmentLinks::available()) {
            throw new SheetsPreparationFailed('Drive-linked Sheets delivery is paused by this installation. The response is retained.', self::DISABLED);
        }
        if (($delivery->payload['version'] ?? null) !== SheetsSubmissionDelivery::ATTACHMENT_PAYLOAD_VERSION
            || ($policy['version'] ?? null) !== 1
            || !in_array($policy['mode'] ?? null, [SheetsAttachmentLinks::DRIVE_FILE, SheetsAttachmentLinks::DRIVE_FOLDER], true)
            || ($policy['source_hash'] ?? null) !== DriveDeliveryRegistrar::sourceHash($delivery->frozenAnswers() ?? [])
            || !is_array($policy['file_sources'] ?? null)) {
            throw new SheetsPreparationFailed('This attachment policy needs a compatible reader. No rows were sent.', 'sheets_drive_projection_invalid');
        }
    }

    private function prepareDestination(SheetsSubmissionDelivery $delivery, FormIntegration $integration): void
    {
        if (!is_array($delivery->payload['schema']['properties'] ?? null)) {
            throw new SheetsPreparationFailed('An older response has no compatible frozen schema. It was not replayed.', 'legacy_payload_unprojectable');
        }
        if ($delivery->receipt_id !== null) {
            $receipt = $delivery->receipt_id ? $delivery->getConnection()->table('sheets_metadata_reservations')
                ->where('id', $delivery->receipt_id)->first() : null;
            if (!$receipt || $receipt->state !== 'rejected') {
                throw new SheetsPreparationFailed('An earlier sender already owns this response.', 'sender_fenced');
            }
        }
        if ($delivery->destination_spreadsheet_id
            && $delivery->destination_spreadsheet_id !== $integration->data->spreadsheet_id) {
            throw new SheetsPreparationFailed('The original spreadsheet binding changed.', 'delivery_projection_required');
        }
        if ($delivery->destination_sheet_id !== null
            && $delivery->destination_sheet_id !== (int) $integration->data->sheet_id) {
            throw new SheetsPreparationFailed('The original tab binding changed.', 'delivery_projection_required');
        }
        if ($delivery->protocol_version === 1) {
            $payload = $delivery->payload;
            $payload['version'] = isset($payload['attachments'])
                ? SheetsSubmissionDelivery::ATTACHMENT_PAYLOAD_VERSION
                : SheetsSubmissionDelivery::RECEIPT_PAYLOAD_VERSION;
            $delivery->payload = $payload;
            $delivery->protocol_version = SheetsProtocol::VERSION;
            $delivery->layout_generation = (int) $integration->data->layout_generation;
        }
        if ($delivery->layout_generation !== (int) $integration->data->layout_generation) {
            throw new SheetsPreparationFailed('The original layout needs an explicit projection.', 'delivery_projection_required');
        }
        $delivery->destination_spreadsheet_id = $integration->data->spreadsheet_id;
        $delivery->destination_sheet_id = (int) $integration->data->sheet_id;
        $delivery->save();
    }

    private function source(SheetsSubmissionDelivery $delivery, FormIntegration $integration, array $policy): ?DriveSubmissionDelivery
    {
        // Empty optional uploads do not depend on a file, folder, or Drive job.
        if (collect($policy['file_sources'])->every(fn ($sources) => $sources === [])) {
            return null;
        }
        if (($policy['needs_configuration'] ?? true) || empty($policy['integration_id'])) {
            throw new SheetsPreparationFailed('Choose an active Google Drive connection on this form.', 'sheets_drive_source_required');
        }
        $source = $integration->form->integrations()->where('integration_id', 'google_drive')
            ->with('provider')->find($policy['integration_id']);
        $receipt = DriveSubmissionDelivery::find($policy['delivery_id'] ?? 0);
        if (!$source || app(DriveDeliveryGuard::class)->integrationError($integration->form, $source) !== null) {
            throw new SheetsPreparationFailed('Restore the selected Google Drive connection and its access.', 'sheets_drive_source_unavailable');
        }
        if (!$source->provider || (int) $source->oauth_id !== (int) ($policy['oauth_id'] ?? 0)
            || DriveDeliveryGuard::accountHash($source->provider) !== ($policy['account_hash'] ?? null)) {
            throw new SheetsPreparationFailed('The selected Drive account changed. The original response was not redirected.', 'sheets_drive_account_changed');
        }
        if (!$receipt || (int) $receipt->form_id !== (int) $integration->form_id
            || (int) $receipt->workspace_id !== (int) $delivery->workspace_id
            || (int) $receipt->form_submission_id !== (int) $delivery->form_submission_id
            || (int) $receipt->form_integration_id !== (int) $policy['integration_id']
            || $receipt->source_hash !== $policy['source_hash']
            || $receipt->oauth_id !== (int) $policy['oauth_id']
            || $receipt->account_hash !== $policy['account_hash']) {
            throw new SheetsPreparationFailed('The exact Drive receipt for this response is unavailable. No other response or upload was substituted.', 'sheets_drive_receipt_missing');
        }

        return $receipt;
    }

    private function projection(SheetsSubmissionDelivery $delivery, FormIntegration $integration, array $policy): array
    {
        $receipt = $this->source($delivery, $integration, $policy);
        $outcome = $receipt ? app(DriveDeliveryResultResolver::class)->resolve($receipt) : null;
        if ($outcome?->status === DriveDeliveryOutcome::PENDING) {
            throw new SheetsPreparationFailed('Waiting for the selected Drive connection to verify every uploaded file.', self::WAITING);
        }
        if ($outcome !== null && $outcome->status !== DriveDeliveryOutcome::READY) {
            throw new SheetsPreparationFailed('Drive did not verify all required files. Check the selected connection, conditions and delivery history.', 'sheets_drive_files_unavailable');
        }
        $answers = $delivery->frozenAnswers();
        $cells = [];
        foreach ($policy['file_sources'] as $fieldId => $sources) {
            $raw = $answers[$fieldId] ?? [];
            $values = is_array($raw) ? array_values($raw) : [$raw];
            $files = $outcome?->filesByField[$fieldId] ?? [];
            $indexes = $outcome?->sourceIndexesByField[$fieldId] ?? [];
            if (count($files) !== count($sources) || count($indexes) !== count($sources)) {
                $this->mismatch();
            }
            $substitutions = [];
            foreach ($sources as $position => $source) {
                $index = $source['index'] ?? null;
                if (!is_int($index) || !array_key_exists($index, $values) || isset($substitutions[$index])
                    || $indexes[$position] !== $index || ($files[$position]['source_key'] ?? null) !== ($source['key'] ?? null)) {
                    $this->mismatch();
                }
                $substitutions[$index] = $files[$position];
            }
            $parts = [];
            $folders = [];
            foreach ($values as $index => $value) {
                $file = $substitutions[$index] ?? null;
                if ($file) {
                    $folderMode = $policy['mode'] === SheetsAttachmentLinks::DRIVE_FOLDER;
                    $url = $file[$folderMode ? 'folder_link' : 'link'];
                    if ($folderMode && isset($folders[$file['folder_id']])) {
                        continue;
                    }
                    $folders[$file['folder_id']] = true;
                    $parts[] = ['text' => $url, 'uri' => $url];
                } else {
                    $parts[] = ['text' => $value, 'uri' => is_string($value) ? $value : null];
                }
            }
            $cells[$fieldId] = SheetsLinkCell::fromParts($parts)->projection();
        }

        return ['version' => 1, 'policy_hash' => hash('sha256', json_encode($policy)), 'cells' => $cells];
    }

    private function mismatch(): never
    {
        throw new SheetsPreparationFailed('The verified Drive files do not match the saved attachment positions. No links were guessed.', 'sheets_drive_receipt_mismatch');
    }
}
