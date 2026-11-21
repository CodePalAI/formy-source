<?php

use App\Integrations\Data\SpreadsheetData;
use App\Integrations\Google\Sheets\SpreadsheetManager;
use Google\Client;
use Google\Service\Sheets;
use GuzzleHttp\Client as GuzzleClient;
use GuzzleHttp\Handler\MockHandler;
use GuzzleHttp\HandlerStack;
use GuzzleHttp\Middleware;
use GuzzleHttp\Psr7\Response;

/**
 * A tab is only as wide as its grid.
 *
 * An owner who trimmed their spreadsheet, or started from a narrow template,
 * leaves it with fewer columns than the form has fields. The legacy writer
 * addressed the header row by column letter and never checked, so Google
 * rejected the *entire* batch:
 *
 *   Invalid data[3]: Range ('גיליון1'!X1) exceeds grid limits.
 *   Max rows: 1008, max columns: 23
 *
 * That surfaces as `SheetsPreparationFailed` — "Could not prepare the
 * spreadsheet headers. No submission rows were sent." — so the response is
 * never delivered to a spreadsheet the owner is entitled to have in that shape.
 *
 * The V2 writer already appends the missing columns first
 * (`SheetsOwnedColumns`). These assert the legacy writer now does too, against
 * the real `Google\Service\Sheets` deserializer so a wrong reading of
 * `gridProperties` fails here rather than on a customer's submission.
 */

/** @param array<int, array<string, mixed>> $payloads */
function gridDriverRecording(array &$recorded, array ...$payloads): Sheets
{
    $responses = array_map(
        fn (array $payload) => new Response(200, ['Content-Type' => 'application/json'], json_encode($payload)),
        $payloads
    );

    $stack = HandlerStack::create(new MockHandler($responses));
    $stack->push(Middleware::history($recorded));

    $client = new Client();
    $client->setAccessToken([
        'access_token' => 'test-token',
        'created' => time(),
        'expires_in' => 3600,
    ]);
    $client->setHttpClient(new GuzzleClient(['handler' => $stack]));

    return new Sheets($client);
}

/** The payload Google returns for the fields mask `get()` asks for. */
function gridSpreadsheetPayload(?int $columnCount): array
{
    $properties = ['sheetId' => 0, 'title' => 'גיליון1'];
    if ($columnCount !== null) {
        $properties['gridProperties'] = ['columnCount' => $columnCount];
    }

    return [
        'spreadsheetId' => 'sp_test',
        'spreadsheetUrl' => 'https://docs.google.com/spreadsheets/d/sp_test/edit',
        'properties' => ['title' => 'Leads'],
        'sheets' => [['properties' => $properties]],
    ];
}

function gridManager(Sheets $driver): SpreadsheetManager
{
    $manager = Mockery::mock(SpreadsheetManager::class)->makePartial();

    $driverProperty = new ReflectionProperty(SpreadsheetManager::class, 'driver');
    $driverProperty->setAccessible(true);
    $driverProperty->setValue($manager, $driver);

    $dataProperty = new ReflectionProperty(SpreadsheetManager::class, 'data');
    $dataProperty->setAccessible(true);
    $dataProperty->setValue($manager, new SpreadsheetData(
        spreadsheet_id: 'sp_test',
        sheet_id: 0,
        sheet_name: 'גיליון1',
    ));

    return $manager;
}

function ensureGridCapacity(SpreadsheetManager $manager, int $needed): void
{
    $method = new ReflectionMethod(SpreadsheetManager::class, 'ensureColumnCapacity');
    $method->setAccessible(true);
    $method->invoke($manager, $needed);
}

/** @return list<array<string, mixed>> */
function gridBatchUpdateRequests(array $recorded): array
{
    $sent = [];
    foreach ($recorded as $transaction) {
        $request = $transaction['request'];
        if ($request->getMethod() !== 'POST') {
            continue;
        }
        $body = json_decode((string) $request->getBody(), true);
        foreach ($body['requests'] ?? [] as $entry) {
            $sent[] = $entry;
        }
    }

    return $sent;
}

test('it widens a tab that is narrower than the header row needs', function () {
    // The production failure: 23 columns, a form needing column X (the 24th).
    $recorded = [];
    $driver = gridDriverRecording(
        $recorded,
        gridSpreadsheetPayload(23),
        ['spreadsheetId' => 'sp_test', 'replies' => [[]]],
    );

    ensureGridCapacity(gridManager($driver), 24);

    expect(gridBatchUpdateRequests($recorded))->toEqual([
        ['appendDimension' => ['sheetId' => 0, 'dimension' => 'COLUMNS', 'length' => 1]],
    ]);
});

test('it adds exactly the shortfall, not a fixed block', function () {
    $recorded = [];
    $driver = gridDriverRecording(
        $recorded,
        gridSpreadsheetPayload(5),
        ['spreadsheetId' => 'sp_test', 'replies' => [[]]],
    );

    ensureGridCapacity(gridManager($driver), 31);

    expect(gridBatchUpdateRequests($recorded))->toEqual([
        ['appendDimension' => ['sheetId' => 0, 'dimension' => 'COLUMNS', 'length' => 26]],
    ]);
});

test('it leaves a tab that already fits completely alone', function () {
    // Every avoidable write to somebody's spreadsheet is a chance to damage it.
    $recorded = [];
    $driver = gridDriverRecording($recorded, gridSpreadsheetPayload(26));

    ensureGridCapacity(gridManager($driver), 26);

    expect(gridBatchUpdateRequests($recorded))->toBe([]);
});

test('it does not widen a tab whose width Google did not report', function () {
    // Guessing would append columns to a tab that may not need them.
    $recorded = [];
    $driver = gridDriverRecording($recorded, gridSpreadsheetPayload(null));

    ensureGridCapacity(gridManager($driver), 40);

    expect(gridBatchUpdateRequests($recorded))->toBe([]);
});

test('it asks Google for the column count it depends on', function () {
    // The fields mask is the whole reason `gridProperties` is readable here; a
    // mask that stops requesting it would silently disable the widening above.
    $recorded = [];
    $driver = gridDriverRecording($recorded, gridSpreadsheetPayload(26));

    ensureGridCapacity(gridManager($driver), 10);

    $uri = (string) $recorded[0]['request']->getUri();
    expect(urldecode($uri))->toContain('gridProperties(columnCount)');
});

test('it appends the columns before the header values are written', function () {
    // Ordering is the point: the values batch is what Google rejects, so the
    // grid has to be wide by the time it arrives.
    $source = file_get_contents(
        base_path('app/Integrations/Google/Sheets/SpreadsheetManager.php')
    );

    $capacity = strpos($source, '$this->ensureColumnCapacity(count($headers));');
    $valuesWrite = strpos($source, 'new BatchUpdateValuesRequest([');

    expect($capacity)->not->toBeFalse()
        ->and($valuesWrite)->not->toBeFalse()
        ->and($capacity)->toBeLessThan($valuesWrite);
});
