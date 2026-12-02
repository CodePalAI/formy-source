<?php

namespace App\Integrations\Google\Sheets;

use App\Integrations\Google\Google;
use App\Models\Integration\FormIntegration;
use Google\Service\Sheets;
use Google\Service\Sheets\BatchUpdateSpreadsheetRequest;
use Google\Service\Sheets\SearchDeveloperMetadataRequest;

class SheetsMetadataClient
{
    private Sheets $driver;

    public function __construct(FormIntegration $integration, ?Google $google = null)
    {
        $this->driver = new Sheets(SheetsTransport::client($google ?? new Google($integration)));
    }

    public function snapshot(string $spreadsheetId, int $sheetId): array
    {
        $result = $this->driver->spreadsheets->get($spreadsheetId, [
            'fields' => 'spreadsheetId,properties(title),developerMetadata,sheets(properties,developerMetadata,tables,protectedRanges)',
        ]);
        $file = json_decode(json_encode($result), true);
        $sheet = collect($file['sheets'] ?? [])->first(
            fn (array $sheet) => ($sheet['properties']['sheetId'] ?? 0) === $sheetId
        );
        if (!$sheet) {
            throw new SheetsPreparationFailed('The saved spreadsheet tab no longer exists.', 'destination_missing');
        }

        $metadata = $file['developerMetadata'] ?? [];
        foreach ($file['sheets'] ?? [] as $tab) {
            $metadata = array_merge($metadata, $tab['developerMetadata'] ?? []);
        }
        // Spreadsheet/sheet metadata does not include column-scoped markers.
        // Search both visible scopes so ownership and capacity see the same inventory.
        $search = $this->driver->spreadsheets_developerMetadata->search($spreadsheetId, new SearchDeveloperMetadataRequest([
            'dataFilters' => [
                ['developerMetadataLookup' => ['visibility' => 'DOCUMENT']],
                ['developerMetadataLookup' => ['visibility' => 'PROJECT']],
            ],
        ]));
        foreach ($search->getMatchedDeveloperMetadata() ?? [] as $match) {
            $metadata[] = json_decode(json_encode($match->getDeveloperMetadata()), true);
        }
        $metadata = array_values(collect($metadata)->keyBy('metadataId')->map(self::normalizeMetadata(...))->all());
        $headers = $this->values($spreadsheetId, SpreadsheetManager::quoteSheetTitle($sheet['properties']['title']) . '!1:1')[0] ?? [];
        $headers = array_map(fn ($cell) => (string) $cell, $headers);
        $ownedMetadata = array_values(array_filter($metadata, fn (array $item) =>
            ($item['location']['dimensionRange']['sheetId'] ?? $item['location']['sheetId'] ?? null) === $sheetId
            && in_array($item['metadataKey'] ?? null, ['f2c', 'f2m'], true)));
        usort($ownedMetadata, fn ($a, $b) => $a['metadataId'] <=> $b['metadataId']);

        return [
            'spreadsheet_id' => $spreadsheetId,
            'spreadsheet_name' => (string) ($file['properties']['title'] ?? ''),
            'sheet_id' => $sheetId,
            'sheet_name' => (string) $sheet['properties']['title'],
            'sheet_type' => $sheet['properties']['sheetType'] ?? 'GRID',
            'row_count' => (int) ($sheet['properties']['gridProperties']['rowCount'] ?? 0),
            'column_count' => (int) ($sheet['properties']['gridProperties']['columnCount'] ?? 0),
            'headers' => $headers,
            'metadata' => $metadata,
            'tables' => $sheet['tables'] ?? [],
            'protected_ranges' => $sheet['protectedRanges'] ?? [],
            'structure_hash' => hash('sha256', json_encode([
                $headers, $ownedMetadata, $sheet['properties']['gridProperties']['columnCount'] ?? null,
                $sheet['tables'] ?? [], $sheet['protectedRanges'] ?? [],
            ])),
        ];
    }

    public function values(string $spreadsheetId, string $range): array
    {
        return $this->driver->spreadsheets_values->get($spreadsheetId, $range, [
            'valueRenderOption' => 'FORMULA',
        ])->getValues() ?? [];
    }

    private static function normalizeMetadata(array $metadata): array
    {
        $location = $metadata['location'] ?? [];
        // Google omits protobuf defaults, including sheetId=0. Preserve the
        // location kind: a spreadsheet-level marker must never become a sheet receipt.
        if (!($location['spreadsheet'] ?? false)) {
            if (in_array($location['dimensionRange']['dimension'] ?? null, ['COLUMNS', 'ROWS'], true)) {
                $metadata['location']['dimensionRange']['sheetId'] ??= 0;
            } elseif (($location['locationType'] ?? null) === 'SHEET' && !isset($location['dimensionRange'])) {
                $metadata['location']['sheetId'] ??= 0;
            }
        }

        return $metadata;
    }

    public function batch(string $spreadsheetId, array $requests): void
    {
        $this->driver->spreadsheets->batchUpdate($spreadsheetId, new BatchUpdateSpreadsheetRequest([
            'requests' => $requests,
            'includeSpreadsheetInResponse' => false,
        ]));
    }

    public static function cell(mixed $value): array
    {
        if ($value instanceof SheetsLinkCell) {
            return $value->cell();
        }
        if ($value === null) {
            return [];
        }
        if ((is_int($value) || is_float($value)) && is_finite((float) $value)) {
            return ['userEnteredValue' => ['numberValue' => $value]];
        }

        return ['userEnteredValue' => ['stringValue' => SheetValue::asText($value)]];
    }

    public static function append(int $sheetId, array $rows): array
    {
        $richText = collect($rows)->contains(fn ($row) => collect($row)->contains(fn ($value) => $value instanceof SheetsLinkCell));
        return ['appendCells' => [
            'sheetId' => $sheetId,
            'rows' => array_map(fn (array $row) => [
                'values' => array_map(self::cell(...), $row),
            ], $rows),
            'fields' => $richText ? 'userEnteredValue,textFormatRuns' : 'userEnteredValue',
        ]];
    }

    public static function columnLetter(int $index): string
    {
        $label = '';
        for ($index++; $index > 0; $index = intdiv($index - 1, 26)) {
            $label = chr(65 + ($index - 1) % 26) . $label;
        }

        return $label;
    }
}
