<?php

namespace App\Service\Integrations\Sheets;

use App\Integrations\Google\Sheets\SheetsMetadataClient;
use App\Integrations\Google\Sheets\SheetsPreparationFailed;
use App\Models\Integration\FormIntegration;
use App\Models\Integration\SheetsMetadataReservation;

final class SheetsOwnedColumns
{
    /**
     * Stable column metadata, never titles, decides where a v2 answer belongs.
     * Deleted fields keep their historical ownership. A moved field has a new
     * scoped identity and cannot adopt the old column, even with the same name.
     */
    public function plan(FormIntegration $integration, array $snapshot, array $fields, array $rows): array
    {
        if ($snapshot['sheet_type'] !== 'GRID' || $snapshot['tables'] !== []) {
            throw new SheetsPreparationFailed('This Sheets layout needs a plain grid tab, not a Google table.', 'unsupported_sheet_layout');
        }

        $ownership = json_decode(json_encode($integration->data->column_ownership ?? []), true);
        $remote = collect($snapshot['metadata'])->keyBy('metadataId');
        $columns = array_map(fn ($name) => ['id' => null, 'name' => $name], $snapshot['headers']);
        $positions = [];
        $claimed = [];
        $requests = [];
        $created = [];
        $bootstrapping = $ownership === [] && ($integration->data->protocol_setup_state ?? null) === 'pending';
        if ($bootstrapping) {
            $stored = json_decode(json_encode($integration->data->columns ?? []), true);
            if (array_slice($snapshot['headers'], 0, count($stored)) !== array_column($stored, 'name')) {
                throw new SheetsPreparationFailed('The existing column inventory changed before protocol setup. No headers were adopted or overwritten.', 'sheet_structure_changed');
            }
            foreach ($stored as $index => $column) {
                $fieldId = $column['id'] ?? null;
                if ($fieldId === null) {
                    continue;
                }
                if (isset($positions[$fieldId])) {
                    throw new SheetsPreparationFailed('An existing field has ambiguous column ownership.', 'column_ownership_changed');
                }
                $reservation = SheetsProtocol::reserve($integration, 'column', (int) $integration->data->layout_generation);
                $created[] = $reservation->id;
                $ownership[$fieldId] = ['reservation_id' => $reservation->id, 'field_name' => $column['name']];
                $positions[$fieldId] = $index;
                $claimed[$index] = true;
                $columns[$index]['id'] = $fieldId;
                $requests[] = ['createDeveloperMetadata' => ['developerMetadata' => $reservation->metadata($index)]];
            }
        }
        foreach ($ownership as $fieldId => $owner) {
            if ($bootstrapping) {
                continue;
            }
            $reservation = SheetsMetadataReservation::find($owner['reservation_id'] ?? 0);
            $metadata = $reservation ? $remote->get($reservation->metadata_id) : null;
            $range = $metadata['location']['dimensionRange'] ?? [];
            $index = $range['startIndex'] ?? 0;
            if (!$reservation || $reservation->kind !== 'column' || !$metadata || !$reservation->matches($metadata)
                || ($range['dimension'] ?? null) !== 'COLUMNS'
                || ($range['endIndex'] ?? null) !== $index + 1 || isset($claimed[$index])) {
                throw new SheetsPreparationFailed('An owned column was deleted or changed ambiguously. No replacement column or response rows were written.', 'column_ownership_changed');
            }
            $claimed[$index] = true;
            $positions[$fieldId] = $index;
            while (count($columns) <= $index) {
                $columns[] = ['id' => null, 'name' => ''];
            }
            $columns[$index]['id'] = $fieldId;
        }

        $next = $bootstrapping && ($integration->data->protocol_new_tab ?? false) && $snapshot['headers'] === []
            ? 0 : max(count($columns), $snapshot['column_count']);
        foreach ($fields as $field) {
            $fieldId = $field['id'];
            $index = $positions[$fieldId] ?? null;
            if ($field['historical'] ?? false) {
                if ($index === null) {
                    throw new SheetsPreparationFailed(
                        'A saved archived answer has no original owned column. No historical header or response rows were created.',
                        'column_ownership_changed'
                    );
                }
                continue;
            }
            if ($index === null) {
                $index = $next++;
                $reservation = SheetsProtocol::reserve(
                    $integration,
                    'column',
                    (int) $integration->data->layout_generation
                );
                $created[] = $reservation->id;
                $ownership[$fieldId] = [
                    'reservation_id' => $reservation->id,
                    'field_name' => $field['name'],
                ];
                $requests[] = ['createDeveloperMetadata' => ['developerMetadata' => $reservation->metadata($index)]];
                $positions[$fieldId] = $index;
                while (count($columns) <= $index) {
                    $columns[] = ['id' => null, 'name' => ''];
                }
                $columns[$index] = ['id' => $fieldId, 'name' => ''];
            }

            // A manual header rename remains intact until the owner actually
            // changes that field's label/style in Formy.
            if (($ownership[$fieldId]['field_name'] ?? '') !== $field['name']
                || $columns[$index]['name'] === '') {
                $columns[$index]['name'] = $field['name'];
                $ownership[$fieldId]['field_name'] = $field['name'];
                $requests[] = ['updateCells' => [
                    'start' => ['sheetId' => $snapshot['sheet_id'], 'rowIndex' => 0, 'columnIndex' => $index],
                    'rows' => [['values' => [SheetsMetadataClient::cell($field['name'])]]],
                    'fields' => 'userEnteredValue',
                ]];
            }
        }
        if ($next > $snapshot['column_count']) {
            array_unshift($requests, ['appendDimension' => [
                'sheetId' => $snapshot['sheet_id'],
                'dimension' => 'COLUMNS',
                'length' => $next - $snapshot['column_count'],
            ]]);
        }
        $hidden = $integration->data->technical_columns_hidden ?? null;
        if (($integration->data->row_mode ?? 'submission') === 'items'
            && !($integration->data->technical_columns_removed ?? false)
            && $hidden !== !($integration->data->show_technical_columns ?? true)) {
            $hidden = !($integration->data->show_technical_columns ?? true);
            foreach ([\App\Integrations\Google\Sheets\SpreadsheetManager::RESPONSE_REF_COLUMN,
                \App\Integrations\Google\Sheets\SpreadsheetManager::ITEM_NUMBER_COLUMN] as $fieldId) {
                if (isset($positions[$fieldId])) {
                    $requests[] = ['updateDimensionProperties' => [
                        'range' => ['sheetId' => $snapshot['sheet_id'], 'dimension' => 'COLUMNS',
                            'startIndex' => $positions[$fieldId], 'endIndex' => $positions[$fieldId] + 1],
                        'properties' => ['hiddenByUser' => $hidden], 'fields' => 'hiddenByUser',
                    ]];
                }
            }
        }
        $fieldIndexes = array_flip(array_column($fields, 'id'));
        $projectedRows = array_map(function (array $row) use ($columns, $fieldIndexes): array {
            return array_map(fn (array $column) => isset($fieldIndexes[$column['id'] ?? ''])
                ? $row[$fieldIndexes[$column['id']]] ?? null
                : null, $columns);
        }, $rows);

        return [
            'requests' => $requests,
            'rows' => $projectedRows,
            'columns' => $columns,
            'column_ownership' => $ownership,
            'created_columns' => $created,
            'technical_columns_hidden' => $hidden,
        ];
    }
}
