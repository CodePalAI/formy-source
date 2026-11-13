<?php

namespace App\Service\Integrations\Sheets;

use App\Integrations\Google\Sheets\SpreadsheetManager;
use App\Integrations\Google\Sheets\SheetsMetadataClient;
use App\Models\Integration\FormIntegration;
use App\Models\Integration\SheetsColumnMigration;
use App\Models\Integration\SheetsMetadataReservation;
use App\Models\Integration\SheetsSubmissionDelivery;
use Illuminate\Support\Facades\DB;

class SheetsReceiptReconciler
{
    /** No append, header repair, or marker deletion is permitted on this path. */
    public function recheck(SheetsSubmissionDelivery $delivery): bool
    {
        if ($delivery->protocol_version !== SheetsProtocol::VERSION) {
            return $this->observeLegacy($delivery);
        }
        $receipt = $delivery->receipt_id ? SheetsMetadataReservation::find($delivery->receipt_id) : null;
        if (!$receipt || $receipt->kind !== 'delivery'
            || $receipt->delivery_id !== $delivery->id
            || $receipt->protocol_version !== SheetsProtocol::VERSION
            || !$receipt->sender_token || !$receipt->sent_at
            || $delivery->request_hash !== $receipt->request_hash
            || (int) ($receipt->projection['expected_rows'] ?? 0) !== $delivery->expected_rows) {
            return false;
        }
        if (!in_array($receipt->state, ['committed', 'cleaned'], true)) {
            $integration = $delivery->formIntegration()->with('provider', 'form')->first();
            if (!$integration || $integration->trashed()) {
                return false;
            }
            $client = app(SheetsReceiptWriter::class)->client($integration);
            $snapshot = $client->snapshot($receipt->spreadsheet_id, $receipt->sheet_id);
            $marker = collect($snapshot['metadata'])->firstWhere('metadataId', $receipt->metadata_id);
            if (!$marker || !$receipt->matches($marker)) {
                // Absence is not negative proof. The original HTTP request
                // can still arrive after this read.
                return false;
            }
            app(SheetsReceiptWriter::class)->confirm($receipt);
        }

        return DB::transaction(function () use ($delivery, $receipt): bool {
            FormIntegration::query()->whereKey($delivery->form_integration_id)->lockForUpdate()->first();
            return SheetsSubmissionDelivery::query()->whereKey($delivery->id)
                ->where('receipt_id', $receipt->id)
                ->whereIn('state', [SheetsSubmissionDelivery::STATE_UNCERTAIN, SheetsSubmissionDelivery::STATE_PROCESSING])
                ->update([
                    'state' => SheetsSubmissionDelivery::STATE_SUCCEEDED,
                    'claim_token' => null, 'confirmed_rows' => $delivery->expected_rows,
                    'delivered_at' => now(), 'error_code' => null, 'error_message' => null, 'review_reason' => null,
                    'payload' => null, 'attachment_projection' => null, 'payload_cleared_at' => now(), 'updated_at' => now(),
                ]) === 1;
        });
    }

    private function observeLegacy(SheetsSubmissionDelivery $delivery): bool
    {
        if ($delivery->state !== SheetsSubmissionDelivery::STATE_UNCERTAIN) {
            return false;
        }
        $integration = $delivery->formIntegration()->with('provider')->first();
        if (!$integration || $integration->trashed() || empty($integration->data->spreadsheet_id)
            || !isset($integration->data->sheet_id)) {
            return false;
        }
        $client = app(SheetsReceiptWriter::class)->client($integration);
        $snapshot = $client->snapshot($integration->data->spreadsheet_id, (int) $integration->data->sheet_id);
        $columns = json_decode(json_encode($integration->data->columns ?? []), true);
        $indices = [];
        foreach ([SpreadsheetManager::RESPONSE_REF_COLUMN, SpreadsheetManager::ITEM_NUMBER_COLUMN] as $id) {
            $owned = array_keys(array_column($columns, 'id'), $id, true);
            if (count($owned) !== 1 || ($snapshot['headers'][$owned[0]] ?? null) !== $columns[$owned[0]]['name']) {
                return false;
            }
            $indices[] = $owned[0];
        }
        if ($snapshot['row_count'] > (int) config('sheets.migration_row_limit', 20000)) {
            return false;
        }
        $values = [];
        foreach ($indices as $index) {
            $letter = SheetsMetadataClient::columnLetter($index);
            $values[] = $client->values(
                $snapshot['spreadsheet_id'],
                SpreadsheetManager::quoteSheetTitle($snapshot['sheet_name']) . "!{$letter}2:{$letter}" . max(2, $snapshot['row_count'])
            );
        }
        $observed = [];
        foreach ($values[0] as $index => $row) {
            if (($row[0] ?? null) === $delivery->response_ref) {
                $observed[] = $values[1][$index][0] ?? null;
            }
        }
        sort($observed);
        if (array_map('strval', $observed) === array_map('strval', range(1, max(1, $delivery->expected_rows)))) {
            SheetsSubmissionDelivery::query()->whereKey($delivery->id)->where('state', SheetsSubmissionDelivery::STATE_UNCERTAIN)
                ->update(['review_reason' => 'legacy_rows_observed_sender_unproven']);
        }
        // Old SDKs retried writes: seeing rows does not prove that a legacy
        // sender has stopped. Preserve both the uncertainty and its columns.
        return false;
    }

    public function recheckIntegration(FormIntegration $integration, int $limit = 50): int
    {
        $confirmed = 0;
        $deliveries = SheetsSubmissionDelivery::query()->where('form_integration_id', $integration->id)
            ->whereIn('state', ['uncertain', 'processing'])->orderBy('id')->limit(min(50, $limit))->get();
        foreach ($deliveries as $delivery) {
            $confirmed += (int) $this->recheck($delivery);
        }
        $senderId = $integration->fresh()->data->active_sender_receipt_id ?? null;
        if ($senderId) {
            $receipt = SheetsMetadataReservation::find($senderId);
            if ($receipt?->kind === 'layout' && $receipt->state === 'reserved') {
                app(SheetsReceiptWriter::class)->revokeUnsentLayout($receipt);
            }
            if ($receipt?->kind === 'layout' && $receipt->state === 'sending') {
                $snapshot = app(SheetsReceiptWriter::class)->client($integration)->snapshot($receipt->spreadsheet_id, $receipt->sheet_id);
                $marker = collect($snapshot['metadata'])->firstWhere('metadataId', $receipt->metadata_id);
                if ($marker && $receipt->matches($marker)) {
                    app(SheetsReceiptWriter::class)->confirm($receipt);
                    $confirmed++;
                }
            }
        }

        return $confirmed;
    }

    /** Bounded, idempotent maintenance, never part of read-only rechecking. */
    public function cleanup(int $limit = 25): int
    {
        $cleaned = 0;
        $receipts = SheetsMetadataReservation::query()->where('state', 'committed')
            ->whereIn('kind', ['delivery', 'layout', 'migration'])
            ->whereNotNull('sender_token')->whereNotNull('sent_at')->whereNotNull('confirmed_at')
            ->orderByRaw('CASE WHEN cleanup_checked_at IS NULL THEN 0 ELSE 1 END')
            ->orderBy('cleanup_checked_at')
            ->orderBy('id')->limit(max(1, min($limit, 25)))->get();
        foreach ($receipts as $receipt) {
            // Rotate skipped/failed candidates without changing durable evidence or retention timestamps.
            if (SheetsMetadataReservation::query()->whereKey($receipt->id)->where('state', 'committed')
                ->toBase()->update(['cleanup_checked_at' => now()]) !== 1) {
                continue;
            }
            if ($receipt->protocol_version !== SheetsProtocol::VERSION) {
                continue;
            }
            if ($receipt->kind === 'delivery' && !SheetsSubmissionDelivery::query()
                ->whereKey($receipt->delivery_id)->where('receipt_id', $receipt->id)->where('state', 'succeeded')->exists()) {
                continue;
            }
            if ($receipt->kind === 'migration' && !SheetsColumnMigration::query()
                ->where('receipt_id', $receipt->id)->where('state', 'completed')->exists()) {
                continue;
            }
            $integration = FormIntegration::query()->with('provider')->find($receipt->form_integration_id);
            if (!$integration || ($integration->data->active_sender_receipt_id ?? null) === $receipt->id) {
                continue;
            }
            try {
                $client = app(SheetsReceiptWriter::class)->client($integration);
                $snapshot = $client->snapshot($receipt->spreadsheet_id, $receipt->sheet_id);
                $marker = collect($snapshot['metadata'])->firstWhere('metadataId', $receipt->metadata_id);
                if ($marker && !$receipt->matches($marker)) {
                    continue;
                }
                if ($marker) {
                    $client->batch($receipt->spreadsheet_id, [['deleteDeveloperMetadata' => ['dataFilter' => [
                        'developerMetadataLookup' => [
                            'metadataId' => $receipt->metadata_id,
                            'metadataKey' => $receipt->metadata_key,
                            'metadataValue' => $receipt->metadata_value,
                            'visibility' => 'DOCUMENT',
                            'metadataLocation' => ['sheetId' => $receipt->sheet_id],
                            'locationMatchingStrategy' => 'EXACT_LOCATION',
                        ],
                    ]]]]);
                }
                $receipt->update(['state' => 'cleaned', 'cleaned_at' => now()]);
                $cleaned++;
            } catch (\Throwable) {
                // A lost cleanup acknowledgement can be re-read next pass.
                // The durable committed evidence and reserved ID are retained.
            }
        }

        return $cleaned;
    }
}
