<?php

use App\Integrations\Data\SpreadsheetData;
use App\Integrations\Data\SpreadsheetTarget;
use App\Integrations\Google\Sheets\SheetsPreparationFailed;
use App\Integrations\Google\Sheets\SpreadsheetManager;
use App\Models\Forms\Form;
use Google\Client;
use Google\Service\Sheets;
use GuzzleHttp\Client as GuzzleClient;
use GuzzleHttp\Handler\MockHandler;
use GuzzleHttp\HandlerStack;
use GuzzleHttp\Psr7\Response;

/**
 * Joining an existing spreadsheet is an access check, and Google answers a
 * failed one with an API error.
 *
 * The setup handler stores whatever message it catches as `setup_error`, and
 * the integration screen renders that string verbatim. So an owner who picked
 * a file Formy cannot open was shown Google's raw JSON error object:
 *
 *   { "error": { "code": 404, "message": "Requested entity was not found.", …
 *
 * Both outcomes are ordinary and the owner can act on both — a deleted file, or
 * one never granted through the picker, since `drive.file` reaches only what
 * the app created or the owner selected. They belong in the same vocabulary as
 * every other preparation failure, with a reason code and a sentence a person
 * can act on.
 */
function joinFailureDriver(int $status, string $googleMessage, string $reason): Sheets
{
    $body = json_encode([
        'error' => [
            'code' => $status,
            'message' => $googleMessage,
            'errors' => [['message' => $googleMessage, 'domain' => 'global', 'reason' => $reason]],
            'status' => $status === 404 ? 'NOT_FOUND' : 'PERMISSION_DENIED',
        ],
    ], JSON_THROW_ON_ERROR);

    $stack = HandlerStack::create(new MockHandler([
        new Response($status, ['Content-Type' => 'application/json'], $body),
    ]));

    $client = new Client();
    $client->setAccessToken([
        'access_token' => 'test-token',
        'created' => time(),
        'expires_in' => 3600,
    ]);
    $client->setHttpClient(new GuzzleClient(['handler' => $stack]));

    return new Sheets($client);
}

function joinExistingSpreadsheet(Sheets $driver): void
{
    $manager = Mockery::mock(SpreadsheetManager::class)->makePartial();

    $driverProperty = new ReflectionProperty(SpreadsheetManager::class, 'driver');
    $driverProperty->setAccessible(true);
    $driverProperty->setValue($manager, $driver);

    $dataProperty = new ReflectionProperty(SpreadsheetManager::class, 'data');
    $dataProperty->setAccessible(true);
    $dataProperty->setValue($manager, new SpreadsheetData(spreadsheet_id: 'sp_missing'));

    $join = new ReflectionMethod(SpreadsheetManager::class, 'join');
    $join->setAccessible(true);
    $join->invoke(
        $manager,
        new SpreadsheetTarget(SpreadsheetTarget::MODE_EXISTING, 'sp_missing'),
        new Form(['title' => 'טופס בדיקה']),
    );
}

test('a spreadsheet Formy cannot find is reported in words the owner can act on', function () {
    $driver = joinFailureDriver(404, 'Requested entity was not found.', 'notFound');

    try {
        joinExistingSpreadsheet($driver);
        $this->fail('Expected joining a missing spreadsheet to fail.');
    } catch (SheetsPreparationFailed $failure) {
        expect($failure->reasonCode)->toBe('sheets_target_not_found')
            // The message reaches the owner verbatim through `setup_error`, so
            // it must not carry Google's JSON envelope.
            ->and($failure->getMessage())->not->toContain('{')
            ->and($failure->getMessage())->toContain('could not be opened')
            // The provider's own error is kept for the report, just not shown.
            ->and($failure->getPrevious())->toBeInstanceOf(\Google\Service\Exception::class);
    }
});

test('a spreadsheet the account may not open is told apart from one that is gone', function () {
    $driver = joinFailureDriver(403, 'The caller does not have permission', 'forbidden');

    try {
        joinExistingSpreadsheet($driver);
        $this->fail('Expected joining a forbidden spreadsheet to fail.');
    } catch (SheetsPreparationFailed $failure) {
        expect($failure->reasonCode)->toBe('sheets_target_forbidden')
            ->and($failure->getMessage())->not->toContain('{')
            ->and($failure->getMessage())->toContain('not allowed to open');
    }
});

test('an unexpected Google failure is not dressed up as an owner mistake', function () {
    // A 500 is not something the owner chose or can fix by picking another
    // file. Rewriting it into setup advice would send them looking for a
    // problem on their side that is not there, so it is left as it was.
    $driver = joinFailureDriver(500, 'Internal error encountered.', 'backendError');

    expect(fn () => joinExistingSpreadsheet($driver))
        ->toThrow(\Google\Service\Exception::class);
});
