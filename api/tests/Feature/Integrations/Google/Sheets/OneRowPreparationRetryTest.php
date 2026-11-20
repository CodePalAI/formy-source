<?php

use App\Events\Forms\FormSubmitted;
use App\Integrations\Google\Google;
use App\Integrations\Google\Sheets\SpreadsheetManager;
use App\Integrations\Handlers\GoogleSheetsIntegration;
use App\Models\Integration\FormIntegration;
use App\Models\Integration\FormIntegrationsEvent;
use App\Models\OAuthProvider;
use App\Service\Observability\GoogleSheetsDeliveryFailed;
use Google\Client;
use GuzzleHttp\Client as GuzzleClient;
use GuzzleHttp\Exception\ConnectException;
use GuzzleHttp\Exception\RequestException;
use GuzzleHttp\Handler\MockHandler;
use GuzzleHttp\HandlerStack;
use GuzzleHttp\Middleware;
use GuzzleHttp\Psr7\Request;
use GuzzleHttp\Psr7\Response;
use Illuminate\Log\Events\MessageLogged;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Sleep;
use Sentry\ClientBuilder;
use Sentry\Event as SentryEvent;
use Sentry\State\Hub;
use Sentry\Transport\Result;
use Sentry\Transport\ResultStatus;
use Sentry\Transport\TransportInterface;

/*
 * A one-row connection appends inline from the submission listener, once, with
 * no durable delivery behind it. SheetsTransport turns the SDK's retries off
 * for every Sheets call so a lost append acknowledgement can never file a row
 * twice, and that made a single 503 while preparing the sheet the end of the
 * response's row. Everything before the append is safe to repeat; the append
 * itself still gets exactly one attempt.
 */

beforeEach(function () {
    // Creating the connection queues its setup, which would call Google for real.
    Queue::fake();
    Sleep::fake();
    $this->originalSentryHub = \Sentry\SentrySdk::getCurrentHub();
});

afterEach(function () {
    \Sentry\SentrySdk::setCurrentHub($this->originalSentryHub);
});

function prepareRetryConnection(): FormIntegration
{
    $user = test()->createUserOnTier('pro');
    $workspace = test()->createUserWorkspace($user);
    $form = test()->createForm($user, $workspace, [
        'language' => 'en',
        'properties' => [['id' => 'company', 'name' => 'Company', 'type' => 'text']],
    ]);
    $provider = OAuthProvider::factory()->for($user)->create();
    $integration = FormIntegration::factory()->for($form)->for($provider, 'provider')->create([
        'integration_id' => 'google_sheets',
        'data' => [
            'mode' => 'existing',
            'spreadsheet_id' => 'kept-sheet',
            'url' => 'https://docs.google.com/spreadsheets/d/kept-sheet/edit',
            'sheet_id' => 7,
            'sheet_name' => 'Responses',
            'row_mode' => 'submission',
            'columns' => [],
        ],
    ]);
    [$manager] = prepareRetryManager($integration);
    $integration->update(['data' => array_merge((array) $integration->data, ['columns' => $manager->buildColumns()])]);

    return $integration->fresh();
}

function prepareRetryManager(FormIntegration $integration, array $responses = []): array
{
    $transport = new MockHandler(array_map(
        fn ($response) => $response instanceof Response || $response instanceof Throwable || $response instanceof Closure
            ? $response
            : new Response(200, ['Content-Type' => 'application/json'], json_encode($response)),
        $responses
    ));
    $requests = new ArrayObject();
    $stack = HandlerStack::create($transport);
    $stack->push(Middleware::history($requests));
    $client = new Client();
    $client->setHttpClient(new GuzzleClient(['handler' => $stack]));
    $google = Mockery::mock(Google::class);
    $google->shouldReceive('getClient')->andReturn($client);

    return [new SpreadsheetManager($google, $integration), $transport, $requests];
}

/** The submission listener's call, with the Google client swapped for the queue above. */
function prepareRetryRun(FormIntegration $integration, SpreadsheetManager $manager): FormIntegrationsEvent
{
    $handler = Mockery::mock(GoogleSheetsIntegration::class, [
        new FormSubmitted($integration->form, ['company' => 'Acme Ltd']),
        $integration,
        FormIntegration::getIntegration('google_sheets'),
    ])->makePartial()->shouldAllowMockingProtectedMethods();
    $handler->shouldReceive('manager')->once()->andReturn($manager);

    $handler->run();

    return $integration->events()->latest('id')->sole();
}

function prepareRetryMetadata(array $tables = []): array
{
    $sheet = ['properties' => ['sheetId' => 7, 'title' => 'Responses']];
    if ($tables !== []) {
        $sheet['tables'] = $tables;
    }

    return ['spreadsheetId' => 'kept-sheet', 'sheets' => [$sheet]];
}

function prepareRetryHeaders(FormIntegration $integration): array
{
    return ['values' => [array_column(array_map(fn ($column) => (array) $column, $integration->data->columns), 'name')]];
}

function prepareRetryGoogleError(int $status, string $reason, string $state): Response
{
    return new Response($status, ['Content-Type' => 'application/json'], json_encode(['error' => [
        'code' => $status,
        'message' => 'Synthetic ' . $state,
        'errors' => [['message' => 'Synthetic ' . $state, 'domain' => 'global', 'reason' => $reason]],
        'status' => $state,
    ]]));
}

/** What Google answered on 11 November, and what it often answers healthy requests with. */
function prepareRetryUnavailable(): Response
{
    return prepareRetryGoogleError(503, 'backendError', 'UNAVAILABLE');
}

function prepareRetryTransient(string $kind): mixed
{
    $request = new Request('GET', 'https://sheets.googleapis.com/v4/spreadsheets/kept-sheet');

    return match ($kind) {
        'unavailable' => prepareRetryUnavailable(),
        'rate limited' => prepareRetryGoogleError(429, 'rateLimitExceeded', 'RESOURCE_EXHAUSTED'),
        'connection refused' => new ConnectException('cURL error 7: Failed to connect to sheets.googleapis.com', $request),
        'connection reset' => new RequestException('cURL error 56: Recv failure: Connection reset by peer', $request),
    };
}

/** @return list<array{request: \Psr\Http\Message\RequestInterface}> */
function prepareRetryAppends(ArrayObject $requests): array
{
    return array_values(array_filter(
        $requests->getArrayCopy(),
        fn (array $entry) => str_ends_with($entry['request']->getUri()->getPath(), ':append')
    ));
}

it('lands the row exactly once when Google fails transiently while the spreadsheet is read', function (string $kind) {
    $integration = prepareRetryConnection();
    [$manager, $transport, $requests] = prepareRetryManager($integration, [
        prepareRetryTransient($kind),
        prepareRetryMetadata(),
        prepareRetryHeaders($integration),
        ['updates' => ['updatedRows' => 1]],
    ]);

    $event = prepareRetryRun($integration, $manager);

    $appends = prepareRetryAppends($requests);
    expect($event->status)->toBe(FormIntegrationsEvent::STATUS_SUCCESS)
        ->and($appends)->toHaveCount(1)
        ->and(json_decode((string) $appends[0]['request']->getBody(), true)['values'][0])->toContain('Acme Ltd')
        ->and($requests)->toHaveCount(4)
        ->and($transport->count())->toBe(0);
    Sleep::assertSequence([Sleep::for(1)->second()]);
})->with([
    'a 503 backendError' => 'unavailable',
    'a 429 rate limit' => 'rate limited',
    'a refused connection' => 'connection refused',
    'a reset connection' => 'connection reset',
]);

it('starts preparation over when Google fails on the header row after the spreadsheet read', function () {
    $integration = prepareRetryConnection();
    [$manager, $transport, $requests] = prepareRetryManager($integration, [
        prepareRetryMetadata(),
        prepareRetryUnavailable(),
        prepareRetryMetadata(),
        prepareRetryHeaders($integration),
        ['updates' => ['updatedRows' => 1]],
    ]);

    $event = prepareRetryRun($integration, $manager);

    expect($event->status)->toBe(FormIntegrationsEvent::STATUS_SUCCESS)
        ->and(prepareRetryAppends($requests))->toHaveCount(1)
        ->and($requests)->toHaveCount(5)
        ->and($transport->count())->toBe(0);
    Sleep::assertSleptTimes(1);
});

it('repeats a table border that could not be widened before any answer was sent', function () {
    $integration = prepareRetryConnection();
    $width = count(prepareRetryHeaders($integration)['values'][0]);
    $narrowTable = prepareRetryMetadata([
        ['tableId' => 'responses-table', 'range' => ['sheetId' => 7, 'endRowIndex' => 4, 'endColumnIndex' => $width - 1]],
    ]);
    [$manager, $transport, $requests] = prepareRetryManager($integration, [
        $narrowTable,
        prepareRetryHeaders($integration),
        prepareRetryUnavailable(),
        $narrowTable,
        prepareRetryHeaders($integration),
        $narrowTable,
        ['spreadsheetId' => 'kept-sheet', 'replies' => [[]]],
        ['spreadsheetId' => 'kept-sheet', 'replies' => [[]]],
    ]);

    $event = prepareRetryRun($integration, $manager);

    $batches = array_map(
        fn (array $entry) => json_decode((string) $entry['request']->getBody(), true)['requests'][0] ?? [],
        array_values(array_filter(
            $requests->getArrayCopy(),
            fn (array $entry) => str_ends_with($entry['request']->getUri()->getPath(), ':batchUpdate')
        ))
    );
    expect($event->status)->toBe(FormIntegrationsEvent::STATUS_SUCCESS)
        ->and(array_keys($batches[0]))->toBe(['updateTable'])
        ->and(array_keys($batches[1]))->toBe(['appendCells'])
        ->and($batches)->toHaveCount(2)
        ->and($transport->count())->toBe(0);
    Sleep::assertSleptTimes(1);
});

it('never repeats the append itself', function (string $kind) {
    $integration = prepareRetryConnection();
    [$manager, $transport, $requests] = prepareRetryManager($integration, [
        prepareRetryMetadata(),
        prepareRetryHeaders($integration),
        $kind === 'unavailable'
            ? prepareRetryUnavailable()
            : new ConnectException('cURL error 28: Operation timed out', new Request('POST', 'https://sheets.googleapis.com/')),
        ['updates' => ['updatedRows' => 1]],
    ]);

    $event = prepareRetryRun($integration, $manager);

    // The append may have landed with only the reply lost; sending it again
    // could file the response twice.
    expect($event->status)->toBe(FormIntegrationsEvent::STATUS_ERROR)
        ->and(prepareRetryAppends($requests))->toHaveCount(1)
        ->and($transport->count())->toBe(1);
    Sleep::assertNeverSlept();
})->with([
    'a 503 on the append' => 'unavailable',
    'a timed-out append' => 'timeout',
]);

it('does not repeat preparation Google refused', function (int $status, string $reason, string $state) {
    $integration = prepareRetryConnection();
    [$manager, $transport, $requests] = prepareRetryManager($integration, [
        prepareRetryGoogleError($status, $reason, $state),
        prepareRetryMetadata(),
        prepareRetryHeaders($integration),
        ['updates' => ['updatedRows' => 1]],
    ]);

    $event = prepareRetryRun($integration, $manager);

    expect($event->status)->toBe(FormIntegrationsEvent::STATUS_ERROR)
        ->and($requests)->toHaveCount(1)
        ->and($transport->count())->toBe(3);
    Sleep::assertNeverSlept();
})->with([
    'access revoked' => [403, 'forbidden', 'PERMISSION_DENIED'],
    'spreadsheet deleted' => [404, 'notFound', 'NOT_FOUND'],
    'bad request' => [400, 'badRequest', 'INVALID_ARGUMENT'],
]);

it('gives up after three retries and sends nothing', function () {
    $integration = prepareRetryConnection();
    [$manager, $transport, $requests] = prepareRetryManager($integration, [
        prepareRetryUnavailable(),
        prepareRetryUnavailable(),
        prepareRetryUnavailable(),
        prepareRetryUnavailable(),
        prepareRetryMetadata(),
    ]);

    $event = prepareRetryRun($integration, $manager);

    expect($event->status)->toBe(FormIntegrationsEvent::STATUS_ERROR)
        ->and($event->data->reason)->toContain('No submission rows were sent')
        ->and($requests)->toHaveCount(4)
        ->and(prepareRetryAppends($requests))->toBeEmpty()
        ->and($transport->count())->toBe(1);
    Sleep::assertSequence([Sleep::for(1)->second(), Sleep::for(2)->seconds(), Sleep::for(4)->seconds()]);
});

it('does not start a retry once its time budget is spent', function () {
    $integration = prepareRetryConnection();
    [$manager, $transport, $requests] = prepareRetryManager($integration, [
        function () {
            // A request that hung until it timed out, rather than failing fast.
            test()->travel(14500)->milliseconds();

            return prepareRetryUnavailable();
        },
        prepareRetryMetadata(),
        prepareRetryHeaders($integration),
        ['updates' => ['updatedRows' => 1]],
    ]);

    $event = prepareRetryRun($integration, $manager);

    expect($event->status)->toBe(FormIntegrationsEvent::STATUS_ERROR)
        ->and($requests)->toHaveCount(1)
        ->and($transport->count())->toBe(3);
    Sleep::assertNeverSlept();
});

/** A Sentry hub whose transport records events. Uniquely named: Pest shares one process. */
function prepareRetrySentryEvents(): ArrayObject
{
    $captured = new ArrayObject();
    $transport = new class ($captured) implements TransportInterface {
        public function __construct(private ArrayObject $captured)
        {
        }

        public function send(SentryEvent $event): Result
        {
            $this->captured[] = $event;

            return new Result(ResultStatus::success());
        }

        public function close(?int $timeout = null): Result
        {
            return new Result(ResultStatus::success());
        }
    };
    $client = (new ClientBuilder(new \Sentry\Options(['dsn' => 'https://public@example.test/1'])))
        ->setTransport($transport)
        ->getClient();
    \Sentry\SentrySdk::setCurrentHub(new Hub($client));

    return $captured;
}

it('reports a row that still did not land as its own Sentry issue, by where it failed', function (string $where, string $failure) {
    $logged = [];
    Event::listen(MessageLogged::class, function (MessageLogged $event) use (&$logged) {
        $logged[] = [$event->level, $event->message];
    });
    $integration = prepareRetryConnection();
    [$manager] = prepareRetryManager($integration, $where === 'preparation'
        ? [prepareRetryUnavailable(), prepareRetryUnavailable(), prepareRetryUnavailable(), prepareRetryUnavailable()]
        : [prepareRetryMetadata(), prepareRetryHeaders($integration), prepareRetryUnavailable()]);
    $captured = prepareRetrySentryEvents();

    $event = prepareRetryRun($integration, $manager);

    expect($event->status)->toBe(FormIntegrationsEvent::STATUS_ERROR)
        ->and($captured)->toHaveCount(1);
    $report = $captured[0];
    expect($report->getFingerprint())->toBe(['google-sheets-delivery', $failure])
        ->and($report->getTags())->toMatchArray([
            'integration_platform' => 'google_sheets',
            'delivery_failure' => $failure,
        ])
        ->and($report->getExceptions())->toHaveCount(1)
        ->and($report->getExceptions()[0]->getType())->toBe(GoogleSheetsDeliveryFailed::class)
        ->and($report->getContexts()['google_sheets_delivery'])->toMatchArray([
            'form_id' => $integration->form_id,
            'form_integration_id' => $integration->id,
        ])
        ->and(json_encode($report->getContexts()))->not->toContain('Acme Ltd');
    // One issue for this failure, not this one plus the shared line.
    expect($logged)->toContain(['warning', 'Google Sheets delivery failed'])
        ->not->toContain(['error', 'Integration failed']);
})->with([
    'Google unavailable through every retry of the preparation' => ['preparation', 'preparation_google_503'],
    'Google unavailable on the append' => ['append', 'google_503'],
]);
