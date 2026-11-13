<?php

use App\Integrations\Google\Sheets\SpreadsheetManager;
use App\Integrations\Google\Sheets\SpreadsheetTabLister;
use App\Models\OAuthProvider;
use GuzzleHttp\Client as GuzzleClient;
use GuzzleHttp\Handler\MockHandler;
use GuzzleHttp\HandlerStack;
use GuzzleHttp\Psr7\Response;
use Google\Client;
use Google\Service\Sheets;
use Google\Service\Sheets\Spreadsheet;

/**
 * Everything else in this suite hands our code Google objects we built
 * ourselves, which proves our logic and nothing about our reading of Google's
 * API. These tests hand the *real* `Google\Service\Sheets` client the JSON
 * Google actually returns and let its own deserializer produce the objects, so
 * a wrong assumption about the response shape fails here rather than on a
 * customer's first submission.
 *
 * The payloads are taken from Google's Sheets API v4 reference. The important
 * detail they capture is that Google omits fields at their default value: a
 * spreadsheet's first tab has `sheetId` 0, and so the key is simply absent.
 */
function sheetsDriverReturning(array ...$payloads): Sheets
{
    $responses = array_map(
        fn (array $payload) => new Response(200, ['Content-Type' => 'application/json'], json_encode($payload)),
        $payloads
    );

    $handler = HandlerStack::create(new MockHandler($responses));

    $client = new Client();
    $client->setAccessToken([
        'access_token' => 'test-token',
        'created' => time(),
        'expires_in' => 3600,
    ]);
    $client->setHttpClient(new GuzzleClient(['handler' => $handler]));

    return new Sheets($client);
}

test('it reads back the tab Google says it just created', function () {
    // https://developers.google.com/sheets/api/reference/rest/v4/spreadsheets/request#addsheetresponse
    $driver = sheetsDriverReturning([
        'spreadsheetId' => 'sp_test',
        'replies' => [
            [
                'addSheet' => [
                    'properties' => [
                        'sheetId' => 1836123456,
                        'title' => 'Contact form',
                        'index' => 1,
                        'sheetType' => 'GRID',
                        'gridProperties' => ['rowCount' => 1000, 'columnCount' => 26],
                    ],
                ],
            ],
        ],
    ]);

    $manager = Mockery::mock(SpreadsheetManager::class)->makePartial();

    $driverProperty = new ReflectionProperty(SpreadsheetManager::class, 'driver');
    $driverProperty->setAccessible(true);
    $driverProperty->setValue($manager, $driver);

    $spreadsheet = new Spreadsheet(['spreadsheetId' => 'sp_test', 'sheets' => []]);

    $addSheet = new ReflectionMethod(SpreadsheetManager::class, 'addSheet');
    $addSheet->setAccessible(true);

    expect($addSheet->invoke($manager, $spreadsheet, 'Contact form'))
        ->toBe([1836123456, 'Contact form']);
});

test('it fails loudly when Google replies without the sheet it created', function () {
    // A batchUpdate that succeeds with an empty `replies` is what a changed API
    // or a partially applied request looks like. Reading `[0]` blindly would
    // hand a null sheet id straight into the stored destination.
    $driver = sheetsDriverReturning(['spreadsheetId' => 'sp_test', 'replies' => []]);

    $manager = Mockery::mock(SpreadsheetManager::class)->makePartial();

    $driverProperty = new ReflectionProperty(SpreadsheetManager::class, 'driver');
    $driverProperty->setAccessible(true);
    $driverProperty->setValue($manager, $driver);

    $addSheet = new ReflectionMethod(SpreadsheetManager::class, 'addSheet');
    $addSheet->setAccessible(true);

    expect(fn () => $addSheet->invoke($manager, new Spreadsheet(['spreadsheetId' => 'sp_test']), 'Tab'))
        ->toThrow(\Exception::class, 'Google did not return the sheet it just created');
});

test('it lists tabs from a real spreadsheets.get payload, including the gid-0 first tab', function () {
    $user = $this->createUser();
    $provider = OAuthProvider::factory()->for($user)->create();

    // https://developers.google.com/sheets/api/reference/rest/v4/spreadsheets#Spreadsheet
    // Note the deliberate absence of `sheetId` on the first sheet: Google omits
    // it because its value is 0, and 0 is the gid every spreadsheet starts on.
    $driver = sheetsDriverReturning([
        'spreadsheetId' => 'sp_test',
        'properties' => ['title' => 'Leads 2026', 'locale' => 'he_IL', 'timeZone' => 'Asia/Jerusalem'],
        'sheets' => [
            ['properties' => ['title' => 'גיליון1', 'index' => 0, 'sheetType' => 'GRID']],
            ['properties' => ['sheetId' => 1836123456, 'title' => 'Contact form', 'index' => 1, 'sheetType' => 'GRID']],
        ],
        'spreadsheetUrl' => 'https://docs.google.com/spreadsheets/d/sp_test/edit',
    ]);

    $lister = new class ($driver) extends SpreadsheetTabLister {
        public function __construct(private Sheets $stub)
        {
        }

        protected function driverFor(OAuthProvider $provider): Sheets
        {
            return $this->stub;
        }
    };

    expect($lister->list($provider, 'sp_test'))->toBe([
        'title' => 'Leads 2026',
        'url' => 'https://docs.google.com/spreadsheets/d/sp_test/edit',
        'sheets' => [
            ['id' => 0, 'name' => 'גיליון1'],
            ['id' => 1836123456, 'name' => 'Contact form'],
        ],
    ]);
});

test('it survives a spreadsheet Google reports with no tabs at all', function () {
    $user = $this->createUser();
    $provider = OAuthProvider::factory()->for($user)->create();

    $driver = sheetsDriverReturning([
        'spreadsheetId' => 'sp_test',
        'properties' => ['title' => 'Empty'],
        'spreadsheetUrl' => 'https://docs.google.com/spreadsheets/d/sp_test/edit',
    ]);

    $lister = new class ($driver) extends SpreadsheetTabLister {
        public function __construct(private Sheets $stub)
        {
        }

        protected function driverFor(OAuthProvider $provider): Sheets
        {
            return $this->stub;
        }
    };

    expect($lister->list($provider, 'sp_test')['sheets'])->toBe([]);
});
