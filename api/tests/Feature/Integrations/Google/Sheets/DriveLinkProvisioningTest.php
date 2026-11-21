<?php

use App\Integrations\Data\SpreadsheetTarget;
use App\Integrations\Google\Google;
use App\Integrations\Google\Sheets\SheetsPreparationFailed;
use App\Integrations\Google\Sheets\SpreadsheetManager;
use App\Service\Integrations\Sheets\SheetsReceiptReconciler;
use App\Service\Integrations\Sheets\SheetsReceiptWriter;
use Google\Client;
use GuzzleHttp\Client as HttpClient;
use GuzzleHttp\Exception\ConnectException;
use GuzzleHttp\Handler\MockHandler;
use GuzzleHttp\HandlerStack;
use GuzzleHttp\Middleware;
use GuzzleHttp\Psr7\Request;
use GuzzleHttp\Psr7\Response;
use Illuminate\Support\Facades\Queue;
use Tests\Helpers\SheetsProtocolFixture;

require_once __DIR__ . '/../../../../Helpers/SheetsProtocolFixture.php';

function linkProvisioningManager(SheetsProtocolFixture $fixture, array $responses): array
{
    $history = new ArrayObject();
    $handler = new MockHandler($responses);
    $stack = HandlerStack::create($handler);
    $stack->push(Middleware::history($history));
    $client = new Client();
    $client->setHttpClient(new HttpClient(['handler' => $stack]));
    $google = Mockery::mock(Google::class);
    $google->shouldReceive('getClient')->andReturn($client);

    return [new SpreadsheetManager($google, $fixture->integration), $history];
}

beforeEach(function () {
    Queue::fake();
    config([
        'sheets.receipts_enabled' => true, 'sheets.compatible_workers' => true, 'sheets.drive_links_enabled' => true,
        'google_drive.enabled' => true, 'google_drive.delivery_receipts_enabled' => true,
    ]);
});

it('provisions a fresh opted-in destination once and owns its columns from column A', function (string $mode) {
    $fixture = new SheetsProtocolFixture($this, false);
    $fixture->integration->update([
        'integration_id' => 'google_sheets_v2',
        'data' => [
            'mode' => 'new', 'row_mode' => $mode, 'repeater_field_id' => $mode === 'items' ? 'lines' : null,
            'delivery_protocol' => 2, 'layout_generation' => 1, 'protocol_setup_state' => 'pending',
            'setup_status' => 'pending', 'attachment_link_mode' => 'drive_file', 'drive_integration_id' => 99,
        ],
    ]);
    $fixture->client->headers = [];
    $fixture->client->columnCount = 26;
    [$manager, $history] = linkProvisioningManager($fixture, [
        new Response(200, ['Content-Type' => 'application/json'], json_encode([
            'spreadsheetId' => 'synthetic-created',
            'spreadsheetUrl' => 'https://docs.google.com/spreadsheets/d/synthetic-created/edit',
            'properties' => ['title' => 'Synthetic file'],
            'sheets' => [['properties' => ['sheetId' => 0, 'title' => 'Synthetic tab']]],
        ])),
    ]);
    $manager->configure(new SpreadsheetTarget(), $fixture->form);
    $manager->configure(new SpreadsheetTarget(), $fixture->form);
    expect($history)->toHaveCount(1)
        ->and($fixture->integration->fresh()->data->spreadsheet_id)->toBe('synthetic-created')
        ->and($fixture->integration->fresh()->data->sheet_id)->toBe(0)
        ->and($fixture->integration->fresh()->data->protocol_setup_state)->toBe('ready')
        ->and($fixture->client->headers[0])->toBe('חותמת זמן')
        ->and($fixture->client->appendCount())->toBe(0);
})->with(['submission', 'items']);

it('does not create another file after an ambiguous provisioning transport outcome', function () {
    $fixture = new SheetsProtocolFixture($this, false);
    $fixture->integration->update(['integration_id' => 'google_sheets_v2', 'data' => [
        'delivery_protocol' => 2, 'layout_generation' => 1, 'protocol_setup_state' => 'pending',
        'attachment_link_mode' => 'drive_file', 'drive_integration_id' => 99,
    ]]);
    [$manager, $history] = linkProvisioningManager($fixture, [
        new ConnectException('Synthetic lost create response', new Request('POST', 'https://sheets.googleapis.com')),
        new Response(200, ['Content-Type' => 'application/json'], '{}'),
    ]);
    expect(fn () => $manager->configure(new SpreadsheetTarget(), $fixture->form))->toThrow(ConnectException::class)
        ->and(fn () => $manager->configure(new SpreadsheetTarget(), $fixture->form))->toThrow(SheetsPreparationFailed::class)
        ->and($history)->toHaveCount(1);
});

it('recovers ambiguous ownership bootstrap from its exact layout marker without appending', function () {
    $fixture = new SheetsProtocolFixture($this, false);
    $headers = $fixture->client->headers;
    $fixture->integration->update(['integration_id' => 'google_sheets_v2', 'data' => array_merge((array) $fixture->integration->data, [
        'delivery_protocol' => 2, 'protocol_setup_state' => 'pending', 'setup_status' => 'pending',
    ])]);
    $fixture->client->afterCommitFailure = new RuntimeException('Synthetic lost bootstrap acknowledgement');
    expect(fn () => app(SheetsReceiptWriter::class)->syncLayout($fixture->integration))->toThrow(SheetsPreparationFailed::class);
    $fixture->client->afterCommitFailure = null;
    app(SheetsReceiptReconciler::class)->recheckIntegration($fixture->integration->fresh());
    expect($fixture->integration->fresh()->data->protocol_setup_state)->toBe('ready')
        ->and($fixture->integration->fresh()->data->active_sender_receipt_id)->toBeNull()
        ->and($fixture->client->headers)->toBe($headers)
        ->and($fixture->client->appendCount())->toBe(0)
        ->and($fixture->client->batches)->toHaveCount(1);
});
