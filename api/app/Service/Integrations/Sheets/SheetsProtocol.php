<?php

namespace App\Service\Integrations\Sheets;

use App\Integrations\Google\Sheets\SheetsPreparationFailed;
use App\Models\Integration\FormIntegration;
use App\Models\Integration\SheetsMetadataReservation;
use Illuminate\Support\Str;

final class SheetsProtocol
{
    public const VERSION = 2;
    public const INTEGRATION_ID = 'google_sheets_v2';
    public const INTEGRATION_IDS = ['google_sheets', self::INTEGRATION_ID];

    public static function removalAvailable(): bool
    {
        return config('sheets.receipts_enabled', false)
            && config('sheets.column_removal_enabled', false)
            && config('sheets.compatible_workers', false);
    }

    public static function isV2(FormIntegration $integration): bool
    {
        return $integration->getRawOriginal('integration_id') === self::INTEGRATION_ID;
    }

    public static function fenced(FormIntegration $integration): bool
    {
        return in_array($integration->data->column_migration_state ?? null, [
            'preflight', 'deferred', 'prepared', 'sending', 'uncertain', 'review',
        ], true);
    }

    public static function assertWriter(FormIntegration $integration): void
    {
        if (self::fenced($integration)) {
            throw new SheetsPreparationFailed('Column removal is waiting for verification. No response rows were sent.', 'column_migration_pending');
        }
        if (self::isV2($integration)
            && (!config('sheets.receipts_enabled', false)
                || ($integration->data->delivery_protocol ?? null) !== self::VERSION)) {
            throw new SheetsPreparationFailed('This destination needs the version 2 Sheets writer. Delivery is paused, not replayed.', 'sheets_protocol_unavailable');
        }
    }

    public static function reserve(FormIntegration $integration, string $kind, int $generation, ?int $deliveryId = null): SheetsMetadataReservation
    {
        $data = $integration->data;
        if (empty($data->spreadsheet_id) || !isset($data->sheet_id)) {
            throw new SheetsPreparationFailed('The saved destination is not ready.', 'destination_not_ready');
        }

        for ($attempt = 0; $attempt < 8; $attempt++) {
            $reservation = SheetsMetadataReservation::firstOrCreate([
                'spreadsheet_id' => $data->spreadsheet_id,
                'metadata_id' => random_int(1, 2147483647),
            ], [
                'sheet_id' => (int) $data->sheet_id,
                'metadata_key' => match ($kind) {
                    'column' => 'f2c',
                    'migration' => 'f2m',
                    default => 'f2d',
                },
                'metadata_value' => str_replace('-', '', (string) Str::uuid()),
                'kind' => $kind,
                'layout_generation' => $generation,
                'form_integration_id' => $integration->id,
                'delivery_id' => $deliveryId,
            ]);
            if ($reservation->wasRecentlyCreated) {
                return $reservation;
            }
        }

        throw new SheetsPreparationFailed('Could not reserve a unique Sheets receipt.', 'metadata_capacity');
    }

    /**
     * Google counts characters, not bytes. The spreadsheet-level 30,000
     * allowance is separate; it cannot subsidize a full sheet.
     */
    public static function assertCapacity(string $spreadsheetId, array $remoteMetadata): void
    {
        $byId = [];
        foreach ($remoteMetadata as $metadata) {
            $byId[$metadata['metadataId']] = $metadata;
        }
        $pending = SheetsMetadataReservation::query()
            ->where('spreadsheet_id', $spreadsheetId)
            ->whereIn('state', ['reserved', 'sending', 'committed'])
            ->get();
        foreach ($pending as $reservation) {
            $byId[$reservation->metadata_id] ??= $reservation->metadata();
        }

        $characters = [];
        foreach ($byId as $metadata) {
            $scope = $metadata['location']['sheetId']
                ?? $metadata['location']['dimensionRange']['sheetId']
                ?? 'spreadsheet';
            $characters[$scope] = ($characters[$scope] ?? 0)
                + mb_strlen((string) ($metadata['metadataKey'] ?? ''), 'UTF-8')
                + mb_strlen((string) ($metadata['metadataValue'] ?? ''), 'UTF-8');
        }
        if (max([0, ...array_values($characters)]) > (int) config('sheets.metadata_character_limit', 30000)) {
            throw new SheetsPreparationFailed('Sheets metadata capacity is full. Confirm outstanding deliveries before continuing.', 'metadata_capacity');
        }
        foreach ($pending->where('kind', '!=', 'column')->groupBy('sheet_id') as $markers) {
            if ($markers->count() > (int) config('sheets.max_outstanding_markers', 100)) {
                throw new SheetsPreparationFailed('Too many unconfirmed Sheets receipts. Recheck deliveries before continuing.', 'metadata_capacity');
            }
        }
    }
}
