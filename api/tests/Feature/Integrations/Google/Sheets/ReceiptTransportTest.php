<?php

use App\Integrations\Google\Google;
use App\Integrations\Google\Sheets\SheetsMetadataClient;
use App\Integrations\Google\Sheets\SheetsLinkCell;
use App\Integrations\Google\Sheets\SheetsPreparationFailed;
use App\Integrations\Google\Sheets\SpreadsheetManager;
use App\Models\Integration\SheetsMetadataReservation;
use Google\Client;
use Google\Service\Exception as GoogleServiceException;
use GuzzleHttp\Client as HttpClient;
use GuzzleHttp\Exception\ConnectException;
use GuzzleHttp\Handler\MockHandler;
use GuzzleHttp\HandlerStack;
use GuzzleHttp\Middleware;
use GuzzleHttp\Psr7\Response;
use GuzzleHttp\Psr7\Request;
use Illuminate\Support\Facades\Queue;
use Tests\Helpers\SheetsProtocolFixture;

require_once __DIR__ . '/../../../../Helpers/SheetsProtocolFixture.php';

beforeEach(fn () => Queue::fake());

function receiptTransport(array $responses): array
{
    $history = new ArrayObject();
    $handler = new MockHandler($responses);
    $stack = HandlerStack::create($handler);
    $stack->push(Middleware::history($history));
    // Mirrors the production OAuth client: its default policy retries three
    // times. Each actual Sheets adapter must override it, not just a test fake.
    $client = new Client(['retry' => ['retries' => 3]]);
    $client->setHttpClient(new HttpClient(['handler' => $stack]));
    $google = Mockery::mock(Google::class);
    $google->shouldReceive('getClient')->andReturn($client);

    return [$google, $handler, $history];
}

it('reads column metadata through search and preserves omitted zero sheet identities', function () {
    $fixture = new SheetsProtocolFixture($this);
    $column = [
        'metadataId' => 11, 'metadataKey' => 'f2c', 'metadataValue' => 'owned-column', 'visibility' => 'DOCUMENT',
        'location' => ['locationType' => 'COLUMN', 'dimensionRange' => [
            'dimension' => 'COLUMNS', 'startIndex' => 0, 'endIndex' => 1,
        ]],
    ];
    $receipt = [
        'metadataId' => 12, 'metadataKey' => 'f2d', 'metadataValue' => 'delivery-marker', 'visibility' => 'DOCUMENT',
        'location' => ['locationType' => 'SHEET'],
    ];
    $spreadsheetMarker = [
        ...$receipt, 'metadataId' => 13,
        'location' => ['locationType' => 'SPREADSHEET', 'spreadsheet' => true],
    ];
    [$google, $handler, $history] = receiptTransport([
        new Response(200, ['Content-Type' => 'application/json'], json_encode([
            'spreadsheetId' => 'synthetic-only', 'properties' => ['title' => 'Synthetic'],
            'developerMetadata' => [$spreadsheetMarker],
            'sheets' => [['properties' => ['title' => 'First', 'gridProperties' => ['columnCount' => 26, 'rowCount' => 1000]]]],
        ])),
        new Response(200, ['Content-Type' => 'application/json'], json_encode([
            'matchedDeveloperMetadata' => array_map(fn ($metadata) => ['developerMetadata' => $metadata], [
                $column, $receipt, $spreadsheetMarker,
                [...$column, 'metadataId' => 14, 'visibility' => 'PROJECT'],
                [...$column, 'metadataId' => 15, 'location' => ['dimensionRange' => [
                    'sheetId' => 7, 'dimension' => 'COLUMNS', 'startIndex' => 1, 'endIndex' => 2,
                ]]],
                [...$receipt, 'metadataId' => 16, 'location' => []],
            ]),
        ])),
        new Response(200, ['Content-Type' => 'application/json'], '{"values":[["Name"]]}'),
    ]);
    $snapshot = (new SheetsMetadataClient($fixture->integration, $google))->snapshot('synthetic-only', 0);
    $metadata = collect($snapshot['metadata'])->keyBy('metadataId');
    $owner = new SheetsMetadataReservation([
        'kind' => 'column', 'metadata_id' => 11, 'metadata_key' => 'f2c',
        'metadata_value' => 'owned-column', 'sheet_id' => 0,
    ]);
    $marker = new SheetsMetadataReservation([
        'kind' => 'delivery', 'metadata_id' => 12, 'metadata_key' => 'f2d',
        'metadata_value' => 'delivery-marker', 'sheet_id' => 0,
    ]);

    expect($handler->count())->toBe(0)
        ->and($history)->toHaveCount(3)
        ->and($snapshot['headers'])->toBe(['Name'])
        ->and($snapshot['sheet_id'])->toBe(0)
        ->and($metadata)->toHaveCount(6)
        ->and($owner->matches($metadata[11]))->toBeTrue()
        ->and($marker->matches($metadata[12]))->toBeTrue()
        ->and($metadata[13]['location']['sheetId'] ?? null)->toBeNull()
        ->and($metadata[14]['visibility'])->toBe('PROJECT')
        ->and($metadata[15]['location']['dimensionRange']['sheetId'])->toBe(7)
        ->and($history[1]['request']->getMethod())->toBe('POST')
        ->and($history[1]['request']->getUri()->getPath())->toEndWith('/synthetic-only/developerMetadata:search');

    $marker->metadata_id = 13;
    expect($marker->matches($metadata[13]))->toBeFalse()
        ->and(json_decode((string) $history[1]['request']->getBody(), true))->toBe([
            'dataFilters' => [
                ['developerMetadataLookup' => ['visibility' => 'DOCUMENT']],
                ['developerMetadataLookup' => ['visibility' => 'PROJECT']],
            ],
        ]);
    $marker->metadata_id = 16;
    $owner->metadata_id = 15;
    expect($marker->matches($metadata[16]))->toBeFalse()
        ->and($owner->matches($metadata[15]))->toBeFalse();
    $owner->sheet_id = 7;
    expect($owner->matches($metadata[15]))->toBeTrue();
});

it('fails the snapshot rather than treating a failed metadata search as missing ownership', function () {
    $fixture = new SheetsProtocolFixture($this);
    [$google, $handler, $history] = receiptTransport([
        new Response(200, ['Content-Type' => 'application/json'], '{"sheets":[{"properties":{"sheetId":0,"title":"First"}}]}'),
        new Response(403, ['Content-Type' => 'application/json'], '{"error":{"code":403,"message":"Synthetic permission failure"}}'),
        new Response(200, ['Content-Type' => 'application/json'], '{"values":[["Name"]]}'),
    ]);
    $client = new SheetsMetadataClient($fixture->integration, $google);
    expect(fn () => $client->snapshot('synthetic-only', 0))->toThrow(GoogleServiceException::class)
        ->and($history)->toHaveCount(2)
        ->and($handler->count())->toBe(1);
});

it('sends the actual SDK batch with typed values and explicit sheet-level metadata in one request', function () {
    $fixture = new SheetsProtocolFixture($this);
    [$google, $handler, $history] = receiptTransport([
        new Response(200, ['Content-Type' => 'application/json'], '{"spreadsheetId":"synthetic-only","replies":[{},{}]}'),
    ]);
    $client = new SheetsMetadataClient($fixture->integration, $google);
    $client->batch('synthetic-only', [
        SheetsMetadataClient::append(0, [['=1+1', -100, 0, null]]),
        ['createDeveloperMetadata' => ['developerMetadata' => [
            'metadataId' => 2147483647, 'metadataKey' => 'f2d', 'metadataValue' => 'opaque',
            'location' => ['sheetId' => 0], 'visibility' => 'DOCUMENT',
        ]]],
    ]);
    $body = json_decode((string) $history[0]['request']->getBody(), true);
    expect($history)->toHaveCount(1)
        ->and($handler->count())->toBe(0)
        ->and($history[0]['request']->getUri()->getPath())->toEndWith('/synthetic-only:batchUpdate')
        ->and($body['requests'][0]['appendCells']['sheetId'])->toBe(0)
        ->and($body['requests'][0]['appendCells']['rows'][0]['values'][0]['userEnteredValue'])->toBe(['stringValue' => '=1+1'])
        ->and($body['requests'][0]['appendCells']['rows'][0]['values'][1]['userEnteredValue'])->toBe(['numberValue' => -100])
        ->and($body['requests'][0]['appendCells']['rows'][0]['values'][2]['userEnteredValue'])->toBe(['numberValue' => 0])
        ->and($body['requests'][0]['appendCells']['rows'][0]['values'])->toHaveCount(4)
        ->and($body['requests'][1]['createDeveloperMetadata']['developerMetadata']['metadataId'])->toBe(2147483647);
});

it('does not follow or count a redirect response as a successful batch', function () {
    $fixture = new SheetsProtocolFixture($this);
    [$google, $handler, $history] = receiptTransport([
        new Response(307, ['Location' => 'https://sheets.googleapis.com/redirected'], '{}'),
        new Response(200, ['Content-Type' => 'application/json'], '{}'),
    ]);
    $client = new SheetsMetadataClient($fixture->integration, $google);
    expect(fn () => $client->batch('synthetic-only', [SheetsMetadataClient::append(0, [[100]])]))
        ->toThrow(RuntimeException::class)
        ->and($history)->toHaveCount(1)
        ->and($handler->count())->toBe(1);
});

it('sends separate rich-text hyperlinks and numeric cells in the same atomic SDK request', function () {
    $fixture = new SheetsProtocolFixture($this);
    [$google, , $history] = receiptTransport([
        new Response(200, ['Content-Type' => 'application/json'], '{"replies":[{},{}]}'),
    ]);
    $client = new SheetsMetadataClient($fixture->integration, $google);
    $client->batch('synthetic-only', [
        SheetsMetadataClient::append(0, [[SheetsLinkCell::fromParts([
            ['text' => '📄 ראשון', 'uri' => 'https://drive.google.com/file/d/synthetic-a/view'],
            ['text' => 'שני', 'uri' => 'https://docs.google.com/document/d/synthetic-b/edit'],
        ]), 0, -10, null]]),
        ['createDeveloperMetadata' => ['developerMetadata' => [
            'metadataId' => 12345, 'metadataKey' => 'f2d', 'metadataValue' => 'synthetic-commit',
            'location' => ['sheetId' => 0], 'visibility' => 'DOCUMENT',
        ]]],
    ]);
    $body = json_decode((string) $history[0]['request']->getBody());
    $append = $body->requests[0]->appendCells;
    $cells = $append->rows[0]->values;
    expect($history)->toHaveCount(1)
        ->and($append->fields)->toBe('userEnteredValue,textFormatRuns')
        ->and($cells[0]->textFormatRuns[0]->format->link->uri)->toContain('synthetic-a')
        ->and($cells[0]->textFormatRuns[1]->format)->toBeInstanceOf(stdClass::class)
        ->and($cells[0]->textFormatRuns[2]->format->link->uri)->toContain('synthetic-b')
        ->and($cells[1]->userEnteredValue->numberValue)->toBe(0)
        ->and($cells[2]->userEnteredValue->numberValue)->toBe(-10)
        ->and($body->requests[1]->createDeveloperMetadata->developerMetadata->metadataId)->toBe(12345);
});

it('never retries an ambiguous transport timeout through the actual SDK', function () {
    $fixture = new SheetsProtocolFixture($this);
    [$google, $handler, $history] = receiptTransport([
        new ConnectException('Synthetic timeout', new Request('POST', 'https://sheets.googleapis.com/'), null, ['errno' => 28]),
        new Response(200, ['Content-Type' => 'application/json'], '{}'),
    ]);
    $client = new SheetsMetadataClient($fixture->integration, $google);
    expect(fn () => $client->batch('synthetic-only', [SheetsMetadataClient::append(0, [[100]])]))
        ->toThrow(ConnectException::class)
        ->and($history)->toHaveCount(1)
        ->and($handler->count())->toBe(1);
});

it('disables real SDK retries for ambiguous 503 batch results', function () {
    $fixture = new SheetsProtocolFixture($this);
    [$google, $handler, $history] = receiptTransport([
        new Response(503, ['Content-Type' => 'application/json'], '{"error":{"code":503,"message":"Synthetic ambiguous commit"}}'),
        new Response(200, ['Content-Type' => 'application/json'], '{}'),
    ]);
    $client = new SheetsMetadataClient($fixture->integration, $google);
    expect(fn () => $client->batch('synthetic-only', [SheetsMetadataClient::append(0, [[100]])]))
        ->toThrow(GoogleServiceException::class)
        ->and($history)->toHaveCount(1)
        ->and($handler->count())->toBe(1);
});

it('also removes inherited retries from the legacy values append path', function () {
    $fixture = new SheetsProtocolFixture($this, false);
    [$google, $handler, $history] = receiptTransport([
        new Response(503, ['Content-Type' => 'application/json'], '{"error":{"code":503,"message":"Synthetic ambiguous commit"}}'),
        new Response(200, ['Content-Type' => 'application/json'], '{}'),
    ]);
    $manager = new class ($google, $fixture->integration) extends SpreadsheetManager {
        protected function writeIntoTable(string $id, array $rows): bool
        {
            return false;
        }
    };
    expect(fn () => $manager->addRows('synthetic-only', [[100]]))->toThrow(GoogleServiceException::class)
        ->and($history)->toHaveCount(1)->and($handler->count())->toBe(1);
});

it('refuses direct legacy writes to a converted destination before touching the transport', function () {
    $fixture = new SheetsProtocolFixture($this);
    [$google, $handler, $history] = receiptTransport([
        new Response(200, ['Content-Type' => 'application/json'], '{}'),
    ]);
    $manager = new SpreadsheetManager($google, $fixture->integration);
    expect(fn () => $manager->addRows('synthetic-only', [[100]]))->toThrow(SheetsPreparationFailed::class)
        ->and($history)->toHaveCount(0)
        ->and($handler->count())->toBe(1);
});
