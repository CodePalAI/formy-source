<?php

namespace Tests\Helpers;

use App\Integrations\Google\Sheets\SheetsMetadataClient;
use App\Integrations\Google\Sheets\SpreadsheetManager;
use App\Jobs\Integrations\DeliverSheetsItemRowsJob;
use App\Models\Integration\FormIntegration;
use App\Models\Integration\SheetsSubmissionDelivery;
use App\Models\OAuthProvider;
use App\Service\Integrations\Sheets\SheetsDeliveryAlerter;
use App\Service\Integrations\Sheets\SheetsDeliveryRegistrar;
use App\Service\Integrations\Sheets\SheetsDeliveryTelemetry;
use App\Service\Integrations\Sheets\SheetsItemRowWriter;
use App\Service\Integrations\Sheets\SheetsProtocol;
use App\Service\Integrations\Sheets\SheetsReceiptWriter;
use Google\Service\Exception as GoogleServiceException;

final class SheetsProtocolFixture
{
    public $user;
    public $form;
    public FormIntegration $integration;
    public SheetsGridFake $client;

    public function __construct($test, bool $converted = true)
    {
        $this->user = $test->createUser();
        $workspace = $test->createUserWorkspace($this->user);
        $this->form = $test->createForm($this->user, $workspace, [
            'language' => 'he',
            'properties' => [
                ['id' => 'supplier', 'type' => 'text', 'name' => 'ספק'],
                ['id' => 'total', 'type' => 'number', 'name' => 'סכום החשבונית'],
                ['id' => 'lines', 'type' => 'repeater', 'name' => 'רשימת פריטים', 'repeater' => [
                    'fields' => [
                        ['id' => 'budget', 'type' => 'text', 'name' => 'סעיף'],
                        ['id' => 'amount', 'type' => 'number', 'name' => 'סכום'],
                        ['id' => 'report', 'type' => 'computed', 'name' => 'סכום לדוח', 'hidden' => true],
                    ],
                ]],
            ],
        ]);
        $provider = OAuthProvider::factory()->for($this->user)->create();
        $columns = [
            ['id' => SpreadsheetManager::SUBMITTED_AT_COLUMN, 'name' => 'חותמת זמן'],
            ['id' => SpreadsheetManager::RESPONSE_REF_COLUMN, 'name' => 'מזהה תגובה'],
            ['id' => SpreadsheetManager::ITEM_NUMBER_COLUMN, 'name' => 'מספר פריט'],
            ['id' => 'supplier', 'name' => 'ספק'],
            ['id' => 'total', 'name' => 'סכום החשבונית'],
            ['id' => 'repeater:lines:budget', 'name' => 'סעיף'],
            ['id' => 'repeater:lines:amount', 'name' => 'סכום'],
            ['id' => 'repeater:lines:report', 'name' => 'סכום לדוח'],
            ['id' => null, 'name' => 'הערה ידנית'],
        ];
        if ($converted) {
            $columns = array_values(array_filter($columns, fn ($column) =>
                !in_array($column['id'], [SpreadsheetManager::RESPONSE_REF_COLUMN, SpreadsheetManager::ITEM_NUMBER_COLUMN], true)));
        }
        $this->integration = FormIntegration::factory()->for($this->form)->for($provider, 'provider')->create([
            'integration_id' => $converted ? SheetsProtocol::INTEGRATION_ID : 'google_sheets',
            'status' => 'active',
            'data' => [
                'spreadsheet_id' => 'synthetic-only',
                'url' => 'https://docs.google.com/spreadsheets/d/synthetic-only/edit',
                'spreadsheet_name' => 'בדיקת קובץ',
                'sheet_id' => 0, 'sheet_name' => 'בדיקת פריטים',
                'columns' => $columns, 'row_mode' => 'items', 'repeater_field_id' => 'lines',
                'setup_status' => 'ready', 'item_header_style' => 'field', 'show_technical_columns' => false,
                'delivery_protocol' => $converted ? 2 : 1,
                'layout_generation' => $converted ? 2 : 1,
                'technical_columns_removed' => $converted,
            ],
        ]);
        $this->client = new SheetsGridFake(array_column($columns, 'name'));
        if ($converted) {
            $ownership = [];
            foreach ($columns as $index => $column) {
                if ($column['id'] === null) {
                    continue;
                }
                $owner = SheetsProtocol::reserve($this->integration, 'column', 2);
                $owner->update(['state' => 'committed', 'confirmed_at' => now()]);
                $ownership[$column['id']] = ['reservation_id' => $owner->id, 'field_name' => $column['name']];
                $this->client->metadata[$owner->metadata_id] = $owner->metadata($index);
            }
            $this->integration->update(['data' => array_merge((array) $this->integration->data, ['column_ownership' => $ownership])]);
        }
        $client = $this->client;
        app()->instance(SheetsReceiptWriter::class, new class ($client) extends SheetsReceiptWriter {
            public function __construct(private SheetsGridFake $fake)
            {
            }
            public function client(FormIntegration $integration): SheetsMetadataClient
            {
                return $this->fake;
            }
        });
    }

    public function answers(): array
    {
        return [
            'supplier' => '=1+1', 'total' => '300',
            'lines' => [
                ['budget' => 'א', 'amount' => '100', 'report' => '-100'],
                ['budget' => 'ב', 'amount' => '100', 'report' => '-100'],
                ['budget' => 'ג', 'amount' => '100', 'report' => '-100'],
            ],
        ];
    }

    public function delivery(?array $answers = null): SheetsSubmissionDelivery
    {
        $answers ??= $this->answers();
        $submission = $this->form->submissions()->create(['status' => 'completed', 'data' => $answers]);
        app(SheetsDeliveryRegistrar::class)->register($this->form->fresh(), $answers, $submission->id, false, false);

        return SheetsSubmissionDelivery::query()->where('form_submission_id', $submission->id)->firstOrFail();
    }

    public function deliver(SheetsSubmissionDelivery $delivery): void
    {
        (new DeliverSheetsItemRowsJob($delivery->id))->handle(
            app(SheetsItemRowWriter::class),
            app(SheetsDeliveryTelemetry::class),
            app(SheetsDeliveryAlerter::class)
        );
    }
}

/**
 * Synthetic, transactional Google grid. Failure validates the whole batch
 * before changing anything. No credentials or real resources are accessed.
 */
class SheetsGridFake extends SheetsMetadataClient
{
    public array $headers;
    public array $rows = [];
    public array $metadata = [];
    public array $batches = [];
    public array $formats = [];
    public array $tables = [];
    public int $columnCount;
    public int $snapshotCount = 0;
    public ?\Throwable $beforeCommitFailure = null;
    public ?\Throwable $afterCommitFailure = null;
    public mixed $onSnapshot = null;
    public mixed $beforeBatch = null;
    public mixed $afterCommit = null;

    public function __construct(array $headers)
    {
        $this->headers = $headers;
        $this->columnCount = count($headers);
        $this->formats = array_fill(0, count($headers), ['numberFormat' => 'UNCHANGED']);
    }

    public function snapshot(string $spreadsheetId, int $sheetId): array
    {
        $this->snapshotCount++;
        if ($this->onSnapshot) {
            ($this->onSnapshot)($this, $this->snapshotCount);
        }
        $structural = array_values(array_filter($this->metadata, fn ($item) => in_array($item['metadataKey'], ['f2c', 'f2m'])));
        usort($structural, fn ($a, $b) => $a['metadataId'] <=> $b['metadataId']);

        return [
            'spreadsheet_id' => $spreadsheetId, 'sheet_id' => $sheetId,
            'spreadsheet_name' => 'בדיקת קובץ', 'sheet_name' => 'בדיקת פריטים',
            'sheet_type' => 'GRID', 'row_count' => max(100, count($this->rows) + 1),
            'column_count' => $this->columnCount, 'headers' => $this->headers,
            'metadata' => array_values($this->metadata), 'tables' => $this->tables, 'protected_ranges' => [],
            'structure_hash' => hash('sha256', json_encode([$this->headers, $structural, $this->columnCount, $this->tables])),
        ];
    }

    public function values(string $spreadsheetId, string $range): array
    {
        preg_match('/!([A-Z]+)2:/', $range, $matches);
        $index = 0;
        foreach (str_split($matches[1]) as $letter) {
            $index = $index * 26 + ord($letter) - 64;
        }

        return array_map(fn ($row) => [$row[$index - 1] ?? ''], $this->rows);
    }

    public function batch(string $spreadsheetId, array $requests): void
    {
        $this->batches[] = $requests;
        if ($this->beforeBatch) {
            $callback = $this->beforeBatch;
            $this->beforeBatch = null;
            $callback($this, $requests);
        }
        if ($this->beforeCommitFailure) {
            $error = $this->beforeCommitFailure;
            $this->beforeCommitFailure = null;
            throw $error;
        }
        $seen = array_keys($this->metadata);
        foreach ($requests as $request) {
            if (isset($request['createDeveloperMetadata'])) {
                $id = $request['createDeveloperMetadata']['developerMetadata']['metadataId'];
                if ($id < 1 || $id > 2147483647 || in_array($id, $seen, true)) {
                    throw new GoogleServiceException('Synthetic duplicate metadata ID: atomic rejection', 400);
                }
                $seen[] = $id;
            }
        }
        foreach ($requests as $request) {
            if (isset($request['deleteDimension'])) {
                $range = $request['deleteDimension']['range'];
                $index = $range['startIndex'];
                $length = $range['endIndex'] - $index;
                array_splice($this->headers, $index, $length);
                array_splice($this->formats, $index, $length);
                foreach ($this->rows as &$row) {
                    array_splice($row, $index, $length);
                }
                unset($row);
                foreach ($this->metadata as $metadataId => &$metadata) {
                    if (isset($metadata['location']['dimensionRange'])) {
                        $column = $metadata['location']['dimensionRange']['startIndex'] ?? 0;
                        if ($column >= $index && $column < $index + $length) {
                            unset($this->metadata[$metadataId]);

                            continue;
                        }
                        if ($column > $index) {
                            $metadata['location']['dimensionRange']['startIndex'] -= $length;
                            $metadata['location']['dimensionRange']['endIndex'] -= $length;
                        }
                    }
                }
                unset($metadata);
                $this->columnCount -= $length;
            } elseif (isset($request['appendDimension'])) {
                $this->columnCount += $request['appendDimension']['length'];
            } elseif (isset($request['updateCells'])) {
                $update = $request['updateCells'];
                $index = $update['start']['columnIndex'];
                while (count($this->headers) <= $index) {
                    $this->headers[] = '';
                }
                $this->headers[$index] = $update['rows'][0]['values'][0]['userEnteredValue']['stringValue'];
            } elseif (isset($request['createDeveloperMetadata'])) {
                $metadata = $request['createDeveloperMetadata']['developerMetadata'];
                $this->metadata[$metadata['metadataId']] = $metadata;
            } elseif (isset($request['appendCells'])) {
                foreach ($request['appendCells']['rows'] as $row) {
                    $this->rows[] = array_map(fn ($cell) => $cell['userEnteredValue']['numberValue']
                        ?? $cell['userEnteredValue']['stringValue'] ?? null, $row['values']);
                }
            } elseif (isset($request['deleteDeveloperMetadata'])) {
                $lookup = $request['deleteDeveloperMetadata']['dataFilter']['developerMetadataLookup'];
                $metadata = $this->metadata[$lookup['metadataId']] ?? null;
                if ($metadata && $metadata['metadataKey'] === $lookup['metadataKey'] && $metadata['metadataValue'] === $lookup['metadataValue']) {
                    unset($this->metadata[$lookup['metadataId']]);
                }
            }
        }
        if ($this->afterCommit) {
            $callback = $this->afterCommit;
            $this->afterCommit = null;
            $callback($this);
        }
        if ($this->afterCommitFailure) {
            $error = $this->afterCommitFailure;
            $this->afterCommitFailure = null;
            throw $error;
        }
    }

    public function appendCount(): int
    {
        return count(array_filter($this->batches, fn ($batch) => collect($batch)->contains(fn ($request) => isset($request['appendCells']))));
    }

    public function removalCount(): int
    {
        return count(array_filter($this->batches, fn ($batch) => collect($batch)->contains(fn ($request) => isset($request['deleteDimension']))));
    }
}
