<?php

namespace App\Integrations\Google\Sheets;

use App\Integrations\Data\SpreadsheetTarget;
use App\Models\Integration\FormIntegration;

/**
 * Keeps the client out of the fields that describe where rows actually land.
 *
 * The integration endpoint stores whatever `data` it is handed, so every key
 * the UI round-trips is a key an attacker can rewrite. Most of this object is
 * *not* user input — `url`, `columns`, `sheet_name` and the header fingerprint
 * are written by Formy from Google's own responses — and letting a request set
 * them directly would repoint a live integration at another spreadsheet, or
 * corrupt the column map so answers land under the wrong headers.
 *
 * The destination is also deliberately immutable after setup. Re-pointing an
 * integration would strand every row already written under headers that no
 * longer describe them, and there is no honest way to migrate them; deleting
 * the integration and adding it again is the truthful operation, and it is what
 * the UI offers.
 */
class SpreadsheetDestinationGuard
{
    /**
     * Set by Formy from Google's responses — never accepted from a request.
     */
    private const SERVER_OWNED = [
        'url',
        'columns',
        'sheet_name',
        'spreadsheet_name',
        'columns_signature',
        'timestamp_backfill_declined',
        'technical_columns_hidden',
        'setup_status',
        'setup_error',
        'delivery_protocol',
        'layout_generation',
        'technical_columns_removed',
        'column_ownership',
        'column_migration_state',
        'column_migration_error',
        'active_sender_receipt_id',
        'protocol_setup_state',
        'protocol_destination_state',
        'protocol_new_tab',
        'drive_source_needs_configuration',
    ];

    /**
     * Chosen by the owner, but only while the integration is being created.
     */
    private const DESTINATION = [
        'mode',
        'spreadsheet_id',
        'sheet_id',
        // How many rows one response becomes, and which group drives them.
        // Fixed at creation for the same reason the tab is: a sheet whose
        // earlier rows are one-per-response cannot start receiving
        // one-per-entry rows without its history becoming unreadable, and
        // there is no honest way to migrate the rows already there.
        //
        // Reverted here as a floor, not as the user-facing answer. A request
        // that tries to change either is rejected outright by the update rules
        // in `GoogleSheetsIntegration`, because an owner who believes they
        // switched their sheet to item rows and silently did not is worse off
        // than one who is told they cannot.
        'row_mode',
        'repeater_field_id',
    ];

    /**
     * @param  array<string, mixed> $integrationData
     * @return array<string, mixed>
     */
    public function protectClientWrite(array $integrationData, ?FormIntegration $existing = null): array
    {
        if (($integrationData['integration_id'] ?? null) !== SpreadsheetDirectory::INTEGRATION_ID) {
            return $integrationData;
        }

        $data = (array) ($integrationData['data'] ?? []);

        foreach (self::SERVER_OWNED as $key) {
            unset($data[$key]);
        }

        $configuringCopy = $existing && \App\Service\Integrations\Sheets\SheetsAttachmentLinks::canConfigureCopy($existing);
        if ($existing === null || $configuringCopy) {
            // A client payload is a new intent, not a stored legacy destination.
            // Old OAuth drafts must never infer "existing" from a leftover id.
            $data['mode'] = ($data['mode'] ?? null) === SpreadsheetTarget::MODE_EXISTING
                ? SpreadsheetTarget::MODE_EXISTING
                : SpreadsheetTarget::MODE_NEW;
            if ($data['mode'] === SpreadsheetTarget::MODE_NEW) {
                unset($data['spreadsheet_id'], $data['sheet_id']);
            }
            $data['setup_status'] = 'pending';
            if ($configuringCopy) {
                $integrationData['integration_id'] = \App\Service\Integrations\Sheets\SheetsProtocol::INTEGRATION_ID;
                $data['delivery_protocol'] = \App\Service\Integrations\Sheets\SheetsProtocol::VERSION;
                $data['layout_generation'] = 1;
                $data['protocol_setup_state'] = 'pending';
                $data['column_ownership'] = [];
                foreach (['attachment_link_mode', 'drive_integration_id', 'row_mode', 'repeater_field_id', 'item_header_style', 'show_technical_columns'] as $key) {
                    if (!array_key_exists($key, $data) && isset($existing->data->$key)) {
                        $data[$key] = $existing->data->$key;
                    }
                }
                if (($data['row_mode'] ?? null) !== SpreadsheetTarget::ROW_MODE_ITEMS) {
                    unset($data['repeater_field_id']);
                }
            }
            $integrationData['data'] = $data;

            return $integrationData;
        }

        $stored = (array) ($existing->data ?? []);
        if (\App\Service\Integrations\Sheets\SheetsProtocol::isV2($existing)) {
            $integrationData['integration_id'] = \App\Service\Integrations\Sheets\SheetsProtocol::INTEGRATION_ID;
        }

        foreach (array_merge(self::SERVER_OWNED, self::DESTINATION) as $key) {
            unset($data[$key]);

            if (array_key_exists($key, $stored)) {
                $data[$key] = $stored[$key];
            }

        }

        // Updating logic from an older client must not reset a deliberate layout choice.
        foreach (['item_header_style', 'show_technical_columns', 'attachment_link_mode', 'drive_integration_id'] as $key) {
            if (!array_key_exists($key, $data) && array_key_exists($key, $stored)) {
                $data[$key] = $stored[$key];
            }
        }

        $integrationData['data'] = $data;

        // The connected account is part of the destination too. `drive.file`
        // only reaches files the app created *for that account*, so swapping it
        // on a live integration leaves a row that saves cleanly and then 404s on
        // every submission. The UI never offers this; only a direct API call
        // can reach it.
        $integrationData['oauth_id'] = $existing->oauth_id;

        return $integrationData;
    }
}
