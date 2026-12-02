<?php

namespace App\Service\Integrations\Sheets;

use App\Integrations\Data\SpreadsheetData;
use App\Integrations\Google\Sheets\SheetsMetadataClient;
use App\Integrations\Google\Sheets\SheetsPreparationFailed;
use App\Integrations\Google\Sheets\SpreadsheetManager;
use App\Jobs\Integrations\DeliverSheetsItemRowsJob;
use App\Models\Integration\FormIntegration;
use App\Models\Integration\SheetsColumnMigration;
use App\Models\Integration\SheetsMetadataReservation;
use App\Models\Integration\SheetsSubmissionDelivery;
use Google\Service\Exception as GoogleServiceException;
use Illuminate\Support\Facades\DB;
use Illuminate\Database\Eloquent\Collection;
use Illuminate\Support\Str;

class SheetsColumnRemoval
{
    private const TECHNICAL = [SpreadsheetManager::RESPONSE_REF_COLUMN, SpreadsheetManager::ITEM_NUMBER_COLUMN];

    public function client(FormIntegration $integration): SheetsMetadataClient
    {
        return app(SheetsReceiptWriter::class)->client($integration);
    }

    public function sharingConnections(FormIntegration $integration): Collection
    {
        $data = $integration->data;

        return FormIntegration::query()->whereIn('integration_id', SheetsProtocol::INTEGRATION_IDS)
            ->whereKeyNot($integration->id)->get()->filter(fn ($other) =>
                ($other->data->spreadsheet_id ?? null) === $data->spreadsheet_id
                && (($other->data->sheet_id ?? null) === null || (int) $other->data->sheet_id === (int) $data->sheet_id));
    }

    /** Entirely read-only. It never repairs missing headers. */
    public function preflight(FormIntegration $integration): array
    {
        if (!SheetsProtocol::removalAvailable()) {
            throw new SheetsPreparationFailed('Column removal has not passed this installation’s release gates.', 'column_removal_unavailable');
        }
        $data = SpreadsheetData::from((array) $integration->data);
        if (!$data->writesItemRows() || !SpreadsheetData::isReady($integration->data)
            || $data->sheet_id === null || $data->technical_columns_removed) {
            throw new SheetsPreparationFailed('This action needs an existing, ready item-row destination with tracking columns.', 'column_removal_not_applicable');
        }
        if (!$integration->oauth_id || !$integration->provider) {
            throw new SheetsPreparationFailed('Reconnect the saved Google account first.', 'google_disconnected');
        }
        if ($this->sharingConnections($integration)->isNotEmpty()) {
            throw new SheetsPreparationFailed('Another Formy connection uses this tab. Its columns cannot be removed here.', 'shared_tab');
        }

        $client = $this->client($integration);
        $snapshot = $client->snapshot($data->spreadsheet_id, $data->sheet_id);
        if ($snapshot['sheet_type'] !== 'GRID' || $snapshot['tables'] !== [] || $snapshot['protected_ranges'] !== []) {
            throw new SheetsPreparationFailed('Removal needs an unprotected plain-grid tab. No table, protection or formatting was changed.', 'unsupported_sheet_layout');
        }
        if ($snapshot['row_count'] > (int) config('sheets.migration_row_limit', 20000)) {
            throw new SheetsPreparationFailed('This tab exceeds the bounded self-service verification size. No columns were changed.', 'migration_size_limit');
        }
        $stored = json_decode(json_encode($data->columns ?? []), true);
        $ownership = json_decode(json_encode($data->column_ownership), true);
        if ($ownership !== [] || ($integration->data->protocol_setup_state ?? null) === 'ready') {
            $byIndex = [];
            foreach ($stored as $column) {
                $fieldId = $column['id'] ?? $column['retired_id'] ?? null;
                if ($fieldId === null) {
                    continue;
                }
                $owner = SheetsMetadataReservation::find($ownership[$fieldId]['reservation_id'] ?? 0);
                $metadata = $owner ? collect($snapshot['metadata'])->firstWhere('metadataId', $owner->metadata_id) : null;
                $range = $metadata['location']['dimensionRange'] ?? [];
                $index = $range['startIndex'] ?? 0;
                if (!$owner || $owner->kind !== 'column' || $owner->state !== 'committed'
                    || (int) $owner->form_integration_id !== (int) $integration->id
                    || $owner->spreadsheet_id !== $data->spreadsheet_id || (int) $owner->sheet_id !== $data->sheet_id
                    || !$metadata || !$owner->matches($metadata)
                    || !is_int($index) || $index < 0 || ($range['dimension'] ?? null) !== 'COLUMNS'
                    || ($range['endIndex'] ?? null) !== $index + 1
                    || !array_key_exists($index, $snapshot['headers']) || isset($byIndex[$index])) {
                    throw new SheetsPreparationFailed('An owned column no longer matches its permanent marker. No columns were removed.', 'column_ownership_changed');
                }
                $column['name'] = $snapshot['headers'][$index];
                $byIndex[$index] = $column;
            }
            $stored = [];
            foreach ($snapshot['headers'] as $index => $name) {
                $stored[] = $byIndex[$index] ?? ['id' => null, 'name' => $name];
            }
        } elseif (array_slice($snapshot['headers'], 0, count($stored)) !== array_column($stored, 'name')) {
            throw new SheetsPreparationFailed('The saved column ownership no longer matches the tab. Do not recreate tracking columns; review the structure first.', 'sheet_structure_changed');
        }
        $technical = [];
        foreach (self::TECHNICAL as $id) {
            $matches = array_keys(array_column($stored, 'id'), $id, true);
            if (count($matches) !== 1) {
                throw new SheetsPreparationFailed('A tracking column is missing or ambiguous. Only read-only review is safe.', 'technical_columns_missing');
            }
            $index = $matches[0];
            $name = $stored[$index]['name'];
            if (count(array_keys($snapshot['headers'], $name, true)) !== 1) {
                throw new SheetsPreparationFailed('A tracking header is missing or duplicated. No columns were recreated.', 'technical_columns_missing');
            }
            $technical[] = [
                'id' => $id, 'index' => $index, 'name' => $name,
                'letter' => SheetsMetadataClient::columnLetter($index),
            ];
        }
        $tracking = [];
        foreach ($technical as $column) {
            $letter = $column['letter'];
            $tracking[] = $client->values(
                $data->spreadsheet_id,
                SpreadsheetManager::quoteSheetTitle($snapshot['sheet_name']) . "!{$letter}2:{$letter}" . max(2, $snapshot['row_count'])
            );
        }
        $this->assertOwnedContents($integration, $tracking);
        SheetsProtocol::assertCapacity($data->spreadsheet_id, $snapshot['metadata']);
        $snapshot['tracking_hash'] = hash('sha256', json_encode($tracking));
        $snapshot['confirmation'] = hash('sha256', json_encode([
            $integration->id, $data->spreadsheet_id, $data->sheet_id,
            $snapshot['structure_hash'], $snapshot['tracking_hash'], $data->layout_generation,
        ]));
        $snapshot['technical'] = $technical;
        $snapshot['stored_columns'] = $stored;

        return $snapshot;
    }

    public function summary(array $preflight): array
    {
        return array_intersect_key($preflight, array_flip([
            'spreadsheet_id', 'spreadsheet_name', 'sheet_id', 'sheet_name', 'technical', 'confirmation',
        ]));
    }

    private function assertOwnedContents(FormIntegration $integration, array $tracking): void
    {
        $groups = [];
        $count = max(count($tracking[0]), count($tracking[1]));
        for ($index = 0; $index < $count; $index++) {
            $reference = $tracking[0][$index][0] ?? '';
            $item = $tracking[1][$index][0] ?? '';
            if ($reference === '' && $item === '') {
                continue;
            }
            if (!is_string($reference) || !preg_match('/^R-[1-9][0-9]*$/D', $reference)
                || !is_numeric($item) || (float) $item !== (float) (int) $item || (int) $item < 1) {
                throw new SheetsPreparationFailed('The tracking columns contain unrecognized values or formulas. They were not removed.', 'technical_columns_modified');
            }
            $groups[$reference][] = (int) $item;
        }
        if ($groups === []) {
            return;
        }
        $deliveries = SheetsSubmissionDelivery::query()->where('form_integration_id', $integration->id)
            ->whereIn('response_ref', array_keys($groups))->get()->keyBy('response_ref');
        foreach ($groups as $reference => $items) {
            sort($items);
            $delivery = $deliveries->get($reference);
            if (!$delivery || !$delivery->expected_rows || $items !== range(1, $delivery->expected_rows)) {
                throw new SheetsPreparationFailed('Tracking values do not match the recorded delivery counts. Review them before removal.', 'technical_columns_modified');
            }
        }
    }

    public function remove(FormIntegration $integration, int $userId, string $confirmation): SheetsColumnMigration
    {
        $source = $this->preflight($integration);
        if (!hash_equals($source['confirmation'], $confirmation)) {
            throw new SheetsPreparationFailed('The file or columns changed after confirmation. Review the current destination again.', 'sheet_structure_changed');
        }
        $migration = DB::transaction(function () use ($integration, $userId): SheetsColumnMigration {
            $current = FormIntegration::query()->whereKey($integration->id)->lockForUpdate()->firstOrFail();
            $previous = SheetsColumnMigration::query()->where('form_integration_id', $current->id)->first();
            if ($previous && !in_array($previous->state, ['deferred', 'cancelled'], true)) {
                throw new SheetsPreparationFailed('An existing removal must be rechecked, not sent again.', 'column_migration_pending');
            }
            if (!empty($current->data->active_sender_receipt_id)) {
                throw new SheetsPreparationFailed('An earlier write still needs confirmation.', 'sheets_sender_busy');
            }
            $migration = SheetsColumnMigration::updateOrCreate(['form_integration_id' => $current->id], [
                'generation' => max((int) ($current->data->layout_generation ?? 1), $previous?->generation ?? 0) + 1,
                'state' => 'preflight', 'error_code' => null,
                'plan' => ['source_protocol' => SheetsProtocol::fenced($current)
                    ? ($previous?->plan['source_protocol'] ?? 1)
                    : (SheetsProtocol::isV2($current) ? SheetsProtocol::VERSION : 1)],
                'receipt_id' => null,
                'requested_by' => $userId,
            ]);
            // A legacy binary cannot resolve this identity, even if it has a
            // queued setup job. Outwardly the connection remains Google Sheets.
            $current->update([
                'integration_id' => SheetsProtocol::INTEGRATION_ID,
                'data' => array_merge((array) $current->data, [
                    'delivery_protocol' => SheetsProtocol::VERSION,
                    'column_migration_state' => 'preflight',
                    'column_migration_error' => null,
                ]),
            ]);

            return $migration;
        });
        $integration->refresh();

        try {
            $this->assertSettled($integration);
            $latest = $this->preflight($integration);
            if ($source['confirmation'] !== $latest['confirmation']) {
                throw new SheetsPreparationFailed('Someone changed the tab during preflight. Review it before trying again.', 'sheet_structure_changed');
            }
            [$receipt, $requests] = $this->prepare($integration, $migration, $latest);
            $verified = $this->preflight($integration);
            if ($latest['confirmation'] !== $verified['confirmation']) {
                throw new SheetsPreparationFailed('Someone changed the tab before removal. Nothing was deleted.', 'sheet_structure_changed');
            }
            $this->dispatch($integration, $migration, $receipt, $requests);
        } catch (\Throwable $error) {
            $this->recordFailure($migration, $error);

            return $migration->fresh();
        }

        return $this->recover($integration);
    }

    private function assertSettled(FormIntegration $integration): void
    {
        $deliveries = SheetsSubmissionDelivery::query()->where('form_integration_id', $integration->id)->get();
        foreach ($deliveries as $delivery) {
            if (in_array($delivery->state, [SheetsSubmissionDelivery::STATE_PROCESSING, SheetsSubmissionDelivery::STATE_UNCERTAIN], true)) {
                throw new SheetsPreparationFailed('An older delivery may still be writing. Removal is deferred; no responses will be replayed. Recheck it or cancel removal to keep the original layout.', 'legacy_delivery_unsettled');
            }
            if (in_array($delivery->state, [
                SheetsSubmissionDelivery::STATE_PENDING, SheetsSubmissionDelivery::STATE_BLOCKED, SheetsSubmissionDelivery::STATE_FAILED_SAFE,
            ], true) && $delivery->canStillDeliver()
                && (!is_array($delivery->payload['schema']['properties'] ?? null) || $delivery->frozenAnswers() === null)) {
                throw new SheetsPreparationFailed('An older queued response has no compatible frozen schema. Cancel removal and resolve that delivery first; it will not be rebuilt from today’s form.', 'legacy_payload_unprojectable');
            }
        }
    }

    private function prepare(FormIntegration $integration, SheetsColumnMigration $migration, array $source): array
    {
        return DB::transaction(function () use ($integration, $migration, $source): array {
            $current = FormIntegration::query()->whereKey($integration->id)->lockForUpdate()->firstOrFail();
            $active = SheetsColumnMigration::query()->whereKey($migration->id)->lockForUpdate()->firstOrFail();
            if ($active->generation !== $migration->generation || $active->state !== 'preflight'
                || ($current->data->column_migration_state ?? null) !== 'preflight') {
                throw new SheetsPreparationFailed('This preparation was cancelled or replaced.', 'sender_fenced');
            }
            $this->assertSettled($current);
            $receipt = SheetsProtocol::reserve($current, 'migration', $migration->generation);
            $removed = array_column($source['technical'], 'index');
            rsort($removed);
            $requests = array_map(fn (int $index) => ['deleteDimension' => ['range' => [
                'sheetId' => $source['sheet_id'], 'dimension' => 'COLUMNS',
                'startIndex' => $index, 'endIndex' => $index + 1,
            ]]], $removed);
            $columns = [];
            $ownership = [];
            $created = [];
            $previousOwnership = json_decode(json_encode($current->data->column_ownership ?? []), true);
            $retired = [];
            foreach (self::TECHNICAL as $fieldId) {
                if (isset($previousOwnership[$fieldId]['reservation_id'])) {
                    $retired[] = $previousOwnership[$fieldId]['reservation_id'];
                }
            }
            foreach ($source['headers'] as $index => $name) {
                if (in_array($index, $removed, true)) {
                    continue;
                }
                $column = $source['stored_columns'][$index] ?? ['id' => null, 'name' => $name];
                $targetIndex = count($columns);
                $columns[] = $column;
                $fieldId = $column['id'] ?? $column['retired_id'] ?? null;
                if ($fieldId !== null) {
                    if (isset($previousOwnership[$fieldId])) {
                        $ownership[$fieldId] = $previousOwnership[$fieldId];

                        continue;
                    }
                    $owner = SheetsProtocol::reserve($current, 'column', $migration->generation);
                    $created[] = $owner->id;
                    $ownership[$fieldId] = ['reservation_id' => $owner->id, 'field_name' => $name];
                    $requests[] = ['createDeveloperMetadata' => ['developerMetadata' => $owner->metadata($targetIndex)]];
                }
            }
            $requests[] = ['createDeveloperMetadata' => ['developerMetadata' => $receipt->metadata()]];
            SheetsProtocol::assertCapacity($source['spreadsheet_id'], $source['metadata']);
            $plan = [
                ...$this->summary($source),
                'source_generation' => (int) ($current->data->layout_generation ?? 1),
                'source_protocol' => $active->plan['source_protocol'] ?? 1,
                'columns' => $columns,
                'column_ownership' => $ownership,
                'created_columns' => $created,
                'retired_columns' => $retired,
                'column_count' => $source['column_count'] - 2,
            ];
            $receipt->update(['projection' => $plan, 'request_hash' => hash('sha256', json_encode($requests))]);
            $migration->update(['plan' => $plan, 'receipt_id' => $receipt->id, 'state' => 'prepared']);
            $current->update(['data' => array_merge((array) $current->data, ['column_migration_state' => 'prepared'])]);

            return [$receipt, $requests];
        });
    }

    private function dispatch(FormIntegration $integration, SheetsColumnMigration $migration, SheetsMetadataReservation $receipt, array $requests): void
    {
        $client = $this->client($integration);
        DB::transaction(function () use ($integration, $migration, $receipt): void {
            $current = FormIntegration::query()->whereKey($integration->id)->lockForUpdate()->firstOrFail();
            $this->assertSettled($current);
            if (($current->data->column_migration_state ?? null) !== 'prepared'
                || SheetsColumnMigration::query()->whereKey($migration->id)->where('state', 'prepared')
                    ->where('generation', $migration->generation)->where('receipt_id', $receipt->id)
                    ->update(['state' => 'sending']) !== 1
                || SheetsMetadataReservation::query()->whereKey($receipt->id)->where('state', 'reserved')->whereNull('sent_at')
                    ->update(['state' => 'sending', 'sender_token' => (string) Str::uuid(), 'sent_at' => now()]) !== 1) {
                throw new SheetsPreparationFailed('The migration sender has already been consumed.', 'sender_fenced');
            }
            $current->update(['data' => array_merge((array) $current->data, ['column_migration_state' => 'sending'])]);
        });
        $client->batch($receipt->spreadsheet_id, $requests);
    }

    /** Missing evidence never grants permission to repeat DeleteDimension. */
    public function recover(FormIntegration $integration): SheetsColumnMigration
    {
        $migration = SheetsColumnMigration::query()->where('form_integration_id', $integration->id)->firstOrFail();
        if (!in_array($migration->state, ['sending', 'uncertain', 'review'], true)) {
            return $migration;
        }
        $receipt = SheetsMetadataReservation::findOrFail($migration->receipt_id);
        try {
            $snapshot = $this->client($integration)->snapshot($receipt->spreadsheet_id, $receipt->sheet_id);
            $marker = collect($snapshot['metadata'])->firstWhere('metadataId', $receipt->metadata_id);
            if (!$marker || !$receipt->matches($marker)) {
                return $this->setState($migration, 'uncertain', $marker ? 'metadata_collision' : 'migration_marker_absent');
            }
            $plan = $migration->plan;
            if ($snapshot['headers'] !== array_column($plan['columns'], 'name')
                || $snapshot['column_count'] !== $plan['column_count']) {
                return $this->setState($migration, 'review', 'sheet_structure_changed');
            }
            $metadata = collect($snapshot['metadata'])->keyBy('metadataId');
            foreach ($plan['columns'] as $index => $column) {
                $fieldId = $column['id'] ?? $column['retired_id'] ?? null;
                if ($fieldId === null) {
                    continue;
                }
                $owner = SheetsMetadataReservation::findOrFail($plan['column_ownership'][$fieldId]['reservation_id']);
                $remote = $metadata->get($owner->metadata_id);
                $range = $remote['location']['dimensionRange'] ?? [];
                if (!$remote || !$owner->matches($remote) || ($range['startIndex'] ?? 0) !== $index
                    || ($range['endIndex'] ?? null) !== $index + 1 || ($range['dimension'] ?? null) !== 'COLUMNS') {
                    return $this->setState($migration, 'review', 'column_ownership_changed');
                }
            }
            $this->activate($integration, $migration, $receipt);
        } catch (\Throwable $error) {
            return $this->setState($migration, 'uncertain', 'migration_verification_unavailable');
        }
        $integration->refresh();
        app(SheetsDeliveryResumer::class)->resumeIntegration($integration);
        SheetsSubmissionDelivery::query()->where('form_integration_id', $integration->id)
            ->where('state', SheetsSubmissionDelivery::STATE_PENDING)->where('protocol_version', SheetsProtocol::VERSION)
            ->orderBy('id')->limit(200)->get()->each(fn ($delivery) => DeliverSheetsItemRowsJob::dispatch($delivery->id));

        return $migration->fresh();
    }

    private function activate(FormIntegration $integration, SheetsColumnMigration $migration, SheetsMetadataReservation $receipt): void
    {
        DB::transaction(function () use ($integration, $migration, $receipt): void {
            $current = FormIntegration::query()->whereKey($integration->id)->lockForUpdate()->firstOrFail();
            $locked = SheetsColumnMigration::query()->whereKey($migration->id)->lockForUpdate()->firstOrFail();
            if ($locked->state === 'completed') {
                return;
            }
            if (!in_array($locked->state, ['sending', 'uncertain', 'review'], true)
                || $locked->generation !== $migration->generation || $locked->receipt_id !== $receipt->id
                || !$receipt->sent_at || !$receipt->sender_token
                || (int) ($current->data->layout_generation ?? 1) !== $locked->plan['source_generation']) {
                throw new \RuntimeException('The migration generation or sender evidence changed.');
            }
            $this->assertSettled($current);
            $queued = SheetsSubmissionDelivery::query()->where('form_integration_id', $current->id)
                ->whereIn('state', [
                    SheetsSubmissionDelivery::STATE_PENDING, SheetsSubmissionDelivery::STATE_BLOCKED, SheetsSubmissionDelivery::STATE_FAILED_SAFE,
                ])->whereNotNull('payload')->lockForUpdate()->get();
            foreach ($queued as $delivery) {
                $payload = $delivery->payload;
                $payload['version'] = isset($payload['attachments'])
                    ? SheetsSubmissionDelivery::ATTACHMENT_PAYLOAD_VERSION : SheetsSubmissionDelivery::RECEIPT_PAYLOAD_VERSION;
                $delivery->update([
                    'payload' => $payload, 'protocol_version' => SheetsProtocol::VERSION,
                    'layout_generation' => $locked->generation,
                    'destination_spreadsheet_id' => $receipt->spreadsheet_id,
                    'destination_sheet_id' => $receipt->sheet_id,
                ]);
            }
            $plan = $locked->plan;
            $current->update(['data' => array_merge((array) $current->data, [
                'delivery_protocol' => SheetsProtocol::VERSION,
                'layout_generation' => $locked->generation,
                'technical_columns_removed' => true,
                'technical_columns_hidden' => null,
                'columns' => $plan['columns'],
                'column_ownership' => $plan['column_ownership'],
                'spreadsheet_name' => $plan['spreadsheet_name'],
                'sheet_name' => $plan['sheet_name'],
                'column_migration_state' => 'completed',
                'column_migration_error' => null,
                'setup_status' => 'ready',
                'setup_error' => null,
            ])]);
            SheetsMetadataReservation::query()->whereIn('id', [$receipt->id, ...$plan['created_columns']])
                ->update(['state' => 'committed', 'confirmed_at' => now()]);
            SheetsMetadataReservation::query()->whereIn('id', $plan['retired_columns'] ?? [])
                ->where('form_integration_id', $current->id)->where('kind', 'column')->where('state', 'committed')
                ->update(['state' => 'retired', 'confirmed_at' => now()]);
            $locked->update(['state' => 'completed', 'error_code' => null, 'confirmed_at' => now()]);
        });
    }

    /** Cancellation is available only before a remote mutation could exist. */
    public function cancel(FormIntegration $integration): SheetsColumnMigration
    {
        return DB::transaction(function () use ($integration): SheetsColumnMigration {
            $current = FormIntegration::query()->whereKey($integration->id)->lockForUpdate()->firstOrFail();
            $migration = SheetsColumnMigration::query()->where('form_integration_id', $current->id)->lockForUpdate()->firstOrFail();
            $receipt = $migration->receipt_id ? SheetsMetadataReservation::find($migration->receipt_id) : null;
            if (!in_array($migration->state, ['preflight', 'prepared', 'deferred'], true)
                || ($receipt && !in_array($receipt->state, ['reserved', 'rejected'], true))) {
                throw new SheetsPreparationFailed('A possibly applied removal cannot be cancelled. Recheck it instead.', 'column_migration_pending');
            }
            if ($receipt) {
                app(SheetsReceiptWriter::class)->reject($receipt);
            }
            $migration->update(['state' => 'cancelled', 'error_code' => null]);
            if (($migration->plan['source_protocol'] ?? 1) === SheetsProtocol::VERSION) {
                $current->update(['data' => array_merge((array) $current->data, [
                    'column_migration_state' => null, 'column_migration_error' => null,
                ])]);

                return $migration;
            }
            // Keep the new discriminator while waiting responses use v2
            // envelopes. An explicit cancellation restores only the legacy
            // protocol and envelope, with the original answers/schema intact.
            foreach (SheetsSubmissionDelivery::query()->where('form_integration_id', $current->id)
                ->where('protocol_version', SheetsProtocol::VERSION)->whereNotNull('payload')
                ->whereIn('state', ['pending', 'blocked', 'failed_safe'])->get() as $delivery) {
                $payload = $delivery->payload;
                $payload['version'] = SheetsSubmissionDelivery::PAYLOAD_VERSION;
                $delivery->update(['protocol_version' => 1, 'payload' => $payload]);
            }
            $current->update([
                'integration_id' => 'google_sheets',
                'data' => array_merge((array) $current->data, [
                    'delivery_protocol' => 1, 'column_migration_state' => null, 'column_migration_error' => null,
                ]),
            ]);

            return $migration;
        });
    }

    private function recordFailure(SheetsColumnMigration $migration, \Throwable $error): void
    {
        $generation = $migration->generation;
        $migration->refresh();
        if ($migration->generation !== $generation || in_array($migration->state, ['completed', 'cancelled'], true)) {
            return;
        }
        $receipt = $migration->receipt_id ? SheetsMetadataReservation::find($migration->receipt_id) : null;
        $definiteRejection = $error instanceof GoogleServiceException
            && in_array((int) $error->getCode(), [400, 401, 403, 404, 429], true);
        $sent = $receipt?->sent_at !== null;
        if ($receipt && (!$sent || $definiteRejection)) {
            app(SheetsReceiptWriter::class)->reject($receipt);
        }
        $this->setState(
            $migration,
            $sent && !$definiteRejection ? 'uncertain' : 'deferred',
            $error instanceof SheetsPreparationFailed ? $error->reasonCode : ($sent ? 'migration_receipt_unconfirmed' : 'migration_preflight_failed')
        );
    }

    private function setState(SheetsColumnMigration $migration, string $state, string $code): SheetsColumnMigration
    {
        DB::transaction(function () use ($migration, $state, $code): void {
            $integration = FormIntegration::query()->whereKey($migration->form_integration_id)->lockForUpdate()->firstOrFail();
            $current = SheetsColumnMigration::query()->whereKey($migration->id)->lockForUpdate()->firstOrFail();
            if ($current->generation !== $migration->generation || in_array($current->state, ['completed', 'cancelled'], true)) {
                return;
            }
            $current->update(['state' => $state, 'error_code' => $code]);
            $integration->update(['data' => array_merge((array) $integration->data, [
                'column_migration_state' => $state, 'column_migration_error' => $code,
            ])]);
        });

        return $migration->fresh();
    }
}
