<?php

use App\Integrations\Google\Sheets\SpreadsheetManager;
use App\Integrations\Google\Sheets\TableRowWriteFailed;
use App\Integrations\Google\Sheets\TableWriter;
use App\Integrations\Google\Sheets\SheetsPreparationFailed;
use GuzzleHttp\Client as GuzzleClient;
use GuzzleHttp\Handler\MockHandler;
use GuzzleHttp\HandlerStack;
use GuzzleHttp\Middleware;
use GuzzleHttp\Psr7\Response;
use Google\Client;
use Google\Service\Sheets;
use Illuminate\Support\Facades\Cache;

/**
 * "Convert to table" is a single click in Google Sheets, and it silently breaks
 * the thing customers connected the integration for: a range append lands under
 * the table's border, so the table an owner reads looks empty while the answers
 * sit just outside it.
 *
 * These tests drive the *real* `Google\Service\Sheets` client over the JSON
 * Google actually returns and assert the request that goes back out, because
 * both halves are assumptions — that `sheets.tables` deserialises the way we
 * read it, and that our `appendCells` is shaped the way Google accepts.
 *
 * Every "and nothing else was sent" assertion is made against the *unconsumed*
 * mock queue rather than the recorded history. An unexpected request throws out
 * of `MockHandler` before the history middleware ever sees it, and this class
 * swallows throwables by design — so counting recorded requests would pass no
 * matter what the code did.
 */

/**
 * @param  array<int, array|Response> $payloads decoded JSON for a 200, or a ready-made response
 * @return array{0: Sheets, 1: MockHandler, 2: ArrayObject}
 */
function tableQueue(array|Response ...$payloads): array
{
    $responses = array_map(
        fn (array|Response $payload) => $payload instanceof Response
            ? $payload
            : new Response(200, ['Content-Type' => 'application/json'], json_encode($payload)),
        $payloads
    );

    // One more than any test expects. Whatever is left over at the end is the
    // proof that no further call was made.
    $responses[] = new Response(200, ['Content-Type' => 'application/json'], '{}');

    $mock = new MockHandler($responses);

    // An ArrayObject rather than an array: the history middleware holds the
    // container it was given, and a plain array would be copied out of this
    // function before a single request had been recorded into it.
    $sent = new ArrayObject();

    $stack = HandlerStack::create($mock);
    $stack->push(Middleware::history($sent));

    $client = new Client();
    $client->setAccessToken([
        'access_token' => 'test-token',
        'created' => time(),
        'expires_in' => 3600,
    ]);
    $client->setHttpClient(new GuzzleClient(['handler' => $stack]));

    return [new Sheets($client), $mock, $sent];
}

/**
 * A spreadsheets.get payload for one tab carrying one table.
 *
 * Mirrors Google's own omissions: `startRowIndex` and `startColumnIndex` are
 * absent because they are 0, which is exactly the anchor we look for.
 *
 * https://developers.google.com/sheets/api/reference/rest/v4/spreadsheets#Table
 */
function sheetWithTable(array $range, int $sheetId = 0, string $title = 'גיליון1'): array
{
    $properties = ['title' => $title];

    if ($sheetId !== 0) {
        $properties['sheetId'] = $sheetId;
    }

    return [
        'sheets' => [
            [
                'properties' => $properties,
                'tables' => [
                    ['tableId' => 'tbl_responses', 'range' => $range],
                ],
            ],
        ],
    ];
}

function sentBody(ArrayObject $sent, int $index): array
{
    return json_decode((string) $sent[$index]['request']->getBody(), true) ?? [];
}

beforeEach(function () {
    Cache::flush();
});

test('it appends the row into the table body, as literal text', function () {
    [$driver, $mock, $sent] = tableQueue(
        sheetWithTable(['endRowIndex' => 11, 'endColumnIndex' => 2]),
        ['spreadsheetId' => 'sp_test', 'replies' => [[]]],
    );

    expect((new TableWriter($driver))->write('sp_test', 'גיליון1', 0, [['2026-08-20 10:00', 'דנה']]))
        ->toBeTrue();

    $append = sentBody($sent, 1)['requests'][0]['appendCells'];

    // Addressed by table, never by sheet: this is what puts the row inside the
    // border instead of under it.
    expect($append['tableId'])->toBe('tbl_responses');
    expect($append['fields'])->toBe('userEnteredValue');
    // stringValue is the batchUpdate equivalent of the RAW input option the
    // append path uses — an answer beginning with '=' stays text.
    expect($append['rows'][0]['values'][1]['userEnteredValue']['stringValue'])->toBe('דנה');
    expect($mock->count())->toBe(1);
});

test('it sends a whole response as one batch, with amounts as real numbers', function () {
    [$driver, $mock, $sent] = tableQueue(
        sheetWithTable(['endRowIndex' => 11, 'endColumnIndex' => 3]),
        ['spreadsheetId' => 'sp_test', 'replies' => [[]]],
    );

    expect((new TableWriter($driver))->write('sp_test', 'גיליון1', 0, [
        ['R-8', 1, 100],
        ['R-8', 2, 99.5],
        ['R-8', 3, '0041'],
    ]))->toBeTrue();

    $append = sentBody($sent, 1)['requests'][0]['appendCells'];

    // One request for all three rows. Google applies it atomically, which is
    // what makes an invoice split three ways either fully filed or not filed —
    // never two lines out of three, which no owner can safely fix by hand.
    expect($append['rows'])->toHaveCount(3);
    expect($mock->count())->toBe(1);

    // The amounts are numbers, because a column of text sums to zero and
    // totalling it is the entire reason for splitting the response.
    expect($append['rows'][0]['values'][2]['userEnteredValue']['numberValue'])->toBe(100);
    expect($append['rows'][1]['values'][2]['userEnteredValue']['numberValue'])->toBe(99.5);

    // And the reference stays text, as does anything a number would mangle.
    expect($append['rows'][0]['values'][0]['userEnteredValue']['stringValue'])->toBe('R-8');
    expect($append['rows'][2]['values'][2]['userEnteredValue']['stringValue'])->toBe('0041');
});

test('foreign table cells keep their position without receiving a value', function () {
    [$driver, $mock, $sent] = tableQueue(
        sheetWithTable(['endRowIndex' => 11, 'endColumnIndex' => 4]),
        ['replies' => [[]]],
    );

    (new TableWriter($driver))->write('sp_test', 'גיליון1', 0, [[null, 100, '0041', null]]);

    $cells = sentBody($sent, 1)['requests'][0]['appendCells']['rows'][0]['values'];
    expect($cells)->toHaveCount(4)
        ->and($cells[0])->not->toHaveKey('userEnteredValue')
        ->and($cells[1]['userEnteredValue']['numberValue'])->toBe(100)
        ->and($cells[2]['userEnteredValue']['stringValue'])->toBe('0041')
        ->and($cells[3])->not->toHaveKey('userEnteredValue')
        ->and($mock->count())->toBe(1);
});

test('it asks Google only for the tables, not for every cell in the file', function () {
    [$driver, , $sent] = tableQueue(['sheets' => [['properties' => ['title' => 'Sheet1']]]]);

    (new TableWriter($driver))->write('sp_test', 'Sheet1', 0, [['a', 'b']]);

    // Without a mask this is a full spreadsheet read on every submission.
    expect(urldecode($sent[0]['request']->getUri()->getQuery()))
        ->toContain('fields=sheets(properties(sheetId,title),tables(tableId,range))');
});

test('it checks again rather than caching the absence of a table', function () {
    [$driver, $mock] = tableQueue(
        ['sheets' => [['properties' => ['title' => 'Sheet1']]]],
        ['sheets' => [['properties' => ['title' => 'Sheet1']]]],
    );

    $writer = new TableWriter($driver);

    expect($writer->write('sp_plain', 'Sheet1', 0, [['a']]))->toBeFalse();
    // A conversion to a table takes effect on the next submission, not after a TTL.
    expect($writer->write('sp_plain', 'Sheet1', 0, [['b']]))->toBeFalse();

    expect($mock->count())->toBe(1);
});

test('it ignores a table the owner drew somewhere else on the tab', function () {
    [$driver, $mock] = tableQueue(
        // A summary table parked at H1. Writing submissions into it, or
        // reshaping it, would wreck a part of the sheet Formy never wrote to.
        sheetWithTable(['startRowIndex' => 0, 'startColumnIndex' => 7, 'endRowIndex' => 4, 'endColumnIndex' => 9]),
    );

    expect((new TableWriter($driver))->write('sp_test', 'גיליון1', 0, [['a', 'b']]))->toBeFalse();

    expect($mock->count())->toBe(1);
});

test('it widens a table narrower than the form before writing into it', function () {
    [$driver, $mock, $sent] = tableQueue(
        // A field was added after the table was drawn, so row 1 is now wider.
        sheetWithTable(['endRowIndex' => 12, 'endColumnIndex' => 4]),
        sheetWithTable(['endRowIndex' => 12, 'endColumnIndex' => 4]),
        ['spreadsheetId' => 'sp_test', 'replies' => [[]]],
        ['spreadsheetId' => 'sp_test', 'replies' => [[]]],
    );

    expect((new TableWriter($driver))->write('sp_test', 'גיליון1', 0, [['a', 'b', 'c', 'd', 'e', 'f']]))
        ->toBeTrue();

    $widen = sentBody($sent, 2)['requests'][0]['updateTable'];

    expect($widen['fields'])->toBe('range.endColumnIndex');
    expect($widen['table']['range']['endColumnIndex'])->toBe(6);
    // The bottom edge is carried through untouched. Recomputing it here would
    // be a blind last-writer-wins update against a value another submission
    // may have just moved.
    expect($widen['table']['range'])->not->toHaveKey('endRowIndex');

    expect(sentBody($sent, 3)['requests'][0])->toHaveKey('appendCells');
    expect($mock->count())->toBe(1);
});

test('it does not touch a table already wide enough', function () {
    [$driver, $mock, $sent] = tableQueue(
        sheetWithTable(['endRowIndex' => 12, 'endColumnIndex' => 6]),
        ['spreadsheetId' => 'sp_test', 'replies' => [[]]],
    );

    (new TableWriter($driver))->write('sp_test', 'גיליון1', 0, [['a', 'b']]);

    expect(sentBody($sent, 1)['requests'][0])->toHaveKey('appendCells');
    expect($mock->count())->toBe(1);
});

test('a stale width never shrinks a table another writer already expanded', function () {
    [$driver, $mock, $sent] = tableQueue(
        sheetWithTable(['endRowIndex' => 12, 'endColumnIndex' => 2]),
        sheetWithTable(['endRowIndex' => 15, 'endColumnIndex' => 6]),
        ['replies' => [[]]],
    );

    (new TableWriter($driver))->write('sp_test', 'גיליון1', 0, [['a', 'b', 'c', 'd']]);

    expect(sentBody($sent, 2)['requests'][0])->toHaveKey('appendCells')
        ->and($sent)->toHaveCount(3)
        ->and($mock->count())->toBe(1);
});

test('it leaves the response waiting when the table cannot be widened', function () {
    [$driver, $mock] = tableQueue(
        sheetWithTable(['endRowIndex' => 12, 'endColumnIndex' => 2]),
        sheetWithTable(['endRowIndex' => 12, 'endColumnIndex' => 2]),
        new Response(400, ['Content-Type' => 'application/json'], json_encode([
            'error' => ['code' => 400, 'message' => 'Invalid table range'],
        ])),
    );

    expect(fn () => (new TableWriter($driver))->write('sp_test', 'גיליון1', 0, [['a', 'b', 'c', 'd']]))
        ->toThrow(SheetsPreparationFailed::class);

    expect($mock->count())->toBe(1);
});

test('it resolves a recorded gid even when its title was not stored', function () {
    [$driver, , $sent] = tableQueue(
        [
            'sheets' => [
                // Google omits `sheetId` on the first tab because its gid is 0.
                ['properties' => ['title' => 'גיליון1'], 'tables' => [
                    ['tableId' => 'tbl_first', 'range' => ['endRowIndex' => 9, 'endColumnIndex' => 2]],
                ]],
                ['properties' => ['sheetId' => 77, 'title' => 'Other'], 'tables' => [
                    ['tableId' => 'tbl_other', 'range' => ['sheetId' => 77, 'endRowIndex' => 9, 'endColumnIndex' => 2]],
                ]],
            ],
        ],
        ['spreadsheetId' => 'sp_test', 'replies' => [[]]],
    );

    (new TableWriter($driver))->write('sp_test', '', 77, [['a', 'b']]);

    expect(sentBody($sent, 1)['requests'][0]['appendCells']['tableId'])->toBe('tbl_other');
});

test('it addresses a table on a tab that is not the first one', function () {
    [$driver, , $sent] = tableQueue(
        sheetWithTable(
            ['sheetId' => 1836123456, 'endRowIndex' => 11, 'endColumnIndex' => 2],
            1836123456,
            'Contact form'
        ),
        ['spreadsheetId' => 'sp_test', 'replies' => [[]]],
    );

    (new TableWriter($driver))->write('sp_test', 'Contact form', 1836123456, [['a', 'b']]);

    expect(sentBody($sent, 1)['requests'][0]['appendCells']['tableId'])->toBe('tbl_responses');
});

test('it hands the row back when the tab it writes to is gone', function () {
    [$driver, $mock] = tableQueue(
        ['sheets' => [['properties' => ['title' => 'Renamed by the owner']]]],
    );

    expect((new TableWriter($driver))->write('sp_test', 'גיליון1', 0, [['a']]))->toBeFalse();

    expect($mock->count())->toBe(1);
});

test('it refuses to guess when Google cannot be asked about the table', function () {
    [$driver, $mock] = tableQueue(
        new Response(500, ['Content-Type' => 'application/json'], json_encode([
            'error' => ['code' => 500, 'message' => 'Backend error'],
        ])),
    );

    expect(fn () => (new TableWriter($driver))->write('sp_test', 'Sheet1', 0, [['a']]))
        ->toThrow(SheetsPreparationFailed::class);

    expect($mock->count())->toBe(1);
});

test('it asks again after a failed read rather than assuming there is no table', function () {
    [$driver, $mock] = tableQueue(
        new Response(500, [], json_encode(['error' => ['code' => 500, 'message' => 'Backend error']])),
        ['sheets' => [['properties' => ['title' => 'Sheet1']]]],
    );

    $writer = new TableWriter($driver);

    expect(fn () => $writer->write('sp_test', 'Sheet1', 0, [['a']]))
        ->toThrow(SheetsPreparationFailed::class);
    // Caching "no table" off a failed read would send rows under the border for
    // the next five minutes on the strength of an answer nobody gave.
    $writer->write('sp_test', 'Sheet1', 0, [['b']]);

    expect($mock->count())->toBe(1);
});

test('a cache outage decides nothing about how the row is stored', function () {
    [$driver, , $sent] = tableQueue(
        sheetWithTable(['endRowIndex' => 11, 'endColumnIndex' => 2]),
        ['spreadsheetId' => 'sp_test', 'replies' => [[]]],
    );

    Cache::shouldReceive('get')->andThrow(new RuntimeException('Connection refused [tcp://redis:6379]'));
    Cache::shouldReceive('put')->andThrow(new RuntimeException('Connection refused [tcp://redis:6379]'));

    // The submission is mid-flight. An unreachable cache must not surface as a
    // failed integration run, and must not change where the answers go.
    expect((new TableWriter($driver))->write('sp_test', 'גיליון1', 0, [['a', 'b']]))->toBeTrue();

    expect(sentBody($sent, 1)['requests'][0])->toHaveKey('appendCells');
});

test('it lets a failed append surface instead of writing the row twice', function () {
    [$driver] = tableQueue(
        sheetWithTable(['endRowIndex' => 11, 'endColumnIndex' => 2]),
        new Response(503, ['Content-Type' => 'application/json'], json_encode([
            'error' => ['code' => 503, 'message' => 'The service is currently unavailable.'],
        ])),
    );

    // A timeout on the write cannot be distinguished from a write that landed,
    // so falling back to the ordinary append here would duplicate the row
    // every time only the response was lost.
    expect(fn () => (new TableWriter($driver))->write('sp_test', 'גיליון1', 0, [['a', 'b']]))
        ->toThrow(TableRowWriteFailed::class);
});

test('the submission path does not replay a failed table write', function () {
    $manager = Mockery::mock(SpreadsheetManager::class)->makePartial();
    $manager->shouldAllowMockingProtectedMethods();

    // A renamed tab is the one thing that earns a retry, and it is true here —
    // but it cannot be what broke a write addressed by table id.
    $manager->shouldReceive('refreshSheetName')->andReturn(true);

    $attempts = 0;
    $manager->shouldReceive('write')->andReturnUsing(function () use (&$attempts) {
        $attempts++;

        throw TableRowWriteFailed::from(new Exception('Backend error'));
    });

    expect(fn () => $manager->submit([]))->toThrow(TableRowWriteFailed::class);
    expect($attempts)->toBe(1);
});
