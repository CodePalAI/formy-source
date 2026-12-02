<?php

use App\Events\Forms\FormSubmitted;
use App\Events\Models\FormIntegrationCreated;
use App\Integrations\Data\SpreadsheetTarget;
use App\Integrations\Google\Google;
use App\Integrations\Google\Sheets\SheetsPreparationFailed;
use App\Integrations\Google\Sheets\SpreadsheetManager;
use App\Integrations\Handlers\Events\GoogleSheetsIntegrationCreated;
use App\Integrations\Handlers\GoogleSheetsIntegration;
use App\Jobs\Form\StoreFormSubmissionJob;
use App\Jobs\Integrations\DeliverSheetsItemRowsJob;
use App\Http\Resources\FormIntegrationResource;
use App\Models\Forms\Form;
use App\Models\Forms\FormSubmission;
use App\Models\Integration\FormIntegration;
use App\Models\Integration\FormIntegrationsEvent;
use App\Models\Integration\SheetsSubmissionDelivery;
use App\Models\OAuthProvider;
use App\Service\Forms\Computed\ComputedFieldResolver;
use App\Service\Integrations\Sheets\SheetsDeliveryAlerter;
use App\Service\Integrations\Sheets\SheetsDeliveryResumer;
use App\Service\Integrations\Sheets\SheetsDeliveryTelemetry;
use App\Service\Integrations\Sheets\SheetsItemRowWriter;
use Google\Client;
use GuzzleHttp\Client as GuzzleClient;
use GuzzleHttp\Handler\MockHandler;
use GuzzleHttp\HandlerStack;
use GuzzleHttp\Middleware;
use GuzzleHttp\Psr7\Response;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\Notification;

beforeEach(fn () => Queue::fake());

function reliabilityManager(FormIntegration $integration, array $responses = []): array
{
    $transport = new MockHandler(array_map(
        fn ($response) => $response instanceof Response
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

function reliabilityForm(): Form
{
    $user = test()->createUserOnTier('pro');
    $workspace = test()->createUserWorkspace($user);

    return test()->createForm($user, $workspace, [
        'language' => 'en',
        'enable_partial_submissions' => true,
        'editable_submissions' => true,
        'properties' => [
            ['id' => 'supplier', 'name' => 'Supplier', 'type' => 'text'],
            [
                'id' => 'lines', 'name' => 'Allocations', 'type' => 'repeater',
                'repeater' => ['fields' => [
                    ['id' => 'category', 'name' => 'Category', 'type' => 'text'],
                    ['id' => 'amount', 'name' => 'Amount', 'type' => 'number'],
                ]],
            ],
        ],
    ]);
}

function reliabilityIntegration(array $data = [], ?Form $form = null): FormIntegration
{
    $form ??= reliabilityForm();
    $provider = OAuthProvider::factory()->for($form->creator)->create();
    $integration = FormIntegration::factory()->for($form)->for($provider, 'provider')->create([
        'integration_id' => 'google_sheets',
        'data' => array_merge([
            'mode' => 'existing',
            'spreadsheet_id' => 'kept-sheet',
            'url' => 'https://docs.google.com/spreadsheets/d/kept-sheet/edit',
            'sheet_id' => 7,
            'sheet_name' => 'Allocations',
            'row_mode' => 'items',
            'repeater_field_id' => 'lines',
            'columns' => [],
        ], $data),
    ]);
    [$manager] = reliabilityManager($integration);
    $integration->update(['data' => array_merge((array) $integration->data, ['columns' => $manager->buildColumns()])]);

    return $integration->fresh();
}

function reliabilityMetadata(string $title = 'Allocations'): array
{
    return [
        'spreadsheetId' => 'kept-sheet',
        'sheets' => [
            ['properties' => ['sheetId' => 0, 'title' => 'Other']],
            ['properties' => ['sheetId' => 7, 'title' => $title]],
        ],
    ];
}

function reliabilityColumns(FormIntegration $integration): array
{
    return array_map(fn ($column) => (array) $column, $integration->data->columns);
}

function reliabilityBody(ArrayObject $requests, int $index): array
{
    return json_decode((string) $requests[$index]['request']->getBody(), true);
}

it('includes the owning form id and setup state in the integration resource', function () {
    $integration = reliabilityIntegration(['setup_status' => 'pending']);

    $resource = FormIntegrationResource::make($integration)->resolve();

    expect($resource['form_id'])->toBe($integration->form_id)
        ->and($resource['data']->setup_status)->toBe('pending')
        ->and($resource['data']->spreadsheet_id)->toBe('kept-sheet');
});

it('refreshes actual file and tab labels without reconciling unchanged headers', function () {
    $integration = reliabilityIntegration();
    $columns = reliabilityColumns($integration);
    [$setup] = reliabilityManager($integration, [
        reliabilityMetadata(),
        ['values' => [array_column($columns, 'name')]],
    ]);
    $setup->configure(SpreadsheetTarget::fromIntegrationData((array) $integration->data), $integration->form);
    $integration = $integration->fresh();
    $signature = $integration->data->columns_signature;
    $metadata = reliabilityMetadata('Renamed tab');
    $metadata['properties'] = ['title' => 'Actual Google filename'];
    [$manager, $transport, $requests] = reliabilityManager($integration, [
        $metadata,
        ['values' => [array_column($columns, 'name')]],
        ['updates' => ['updatedRows' => 1]],
    ]);

    $manager->submitRows(['lines' => [['amount' => 10]]], 'R-name');

    expect($integration->fresh()->data->spreadsheet_name)->toBe('Actual Google filename')
        ->and($integration->fresh()->data->sheet_name)->toBe('Renamed tab')
        ->and($integration->fresh()->data->columns_signature)->toBe($signature)
        ->and(reliabilityColumns($integration->fresh()))->toBe($columns)
        ->and($requests)->toHaveCount(3)
        ->and(urldecode($requests[0]['request']->getUri()->getQuery()))->toContain('properties(title)')
        ->and(urldecode($requests[2]['request']->getUri()->getPath()))->toContain("'Renamed tab'!")
        ->and($transport->count())->toBe(0);
});

it('resumes setup on the same tab without discarding existing column ownership', function () {
    $integration = reliabilityIntegration(['setup_status' => 'failed', 'setup_error' => 'Old failure', 'custom_setting' => 'keep']);
    $columns = [['id' => null, 'name' => 'Review'], ...array_reverse(reliabilityColumns($integration))];
    $integration->update(['data' => array_merge((array) $integration->data, ['columns' => $columns])]);
    [$manager, $transport, $requests] = reliabilityManager($integration->fresh(), [
        reliabilityMetadata(),
        ['values' => [array_column($columns, 'name')]],
    ]);

    $manager->configure(SpreadsheetTarget::fromIntegrationData((array) $integration->data), $integration->form);

    expect($transport->count())->toBe(0)
        ->and($requests)->toHaveCount(2)
        ->and(reliabilityColumns($integration->fresh()))->toBe($columns)
        ->and($integration->fresh()->data->custom_setting)->toBe('keep')
        ->and($integration->fresh()->data->setup_status)->toBe('ready')
        ->and($integration->fresh()->data->setup_error)->toBeNull();
    foreach ($requests as $request) {
        expect($request['request']->getMethod())->toBe('GET');
    }
});

it('renames only item headers and hides only owned technical columns when requested', function () {
    $integration = reliabilityIntegration();
    $original = reliabilityColumns($integration);
    $integration->update(['data' => array_merge((array) $integration->data, [
        'item_header_style' => 'field',
        'show_technical_columns' => false,
        'setup_status' => 'pending',
    ])]);
    [$manager, $transport, $requests] = reliabilityManager($integration->fresh(), [
        reliabilityMetadata(),
        ['values' => [array_column($original, 'name')]],
        ['spreadsheetId' => 'kept-sheet'],
        ['replies' => [[], []]],
    ]);

    $manager->configure(SpreadsheetTarget::fromIntegrationData((array) $integration->data), $integration->form);

    $headerWrites = reliabilityBody($requests, 2)['data'];
    expect(array_column($headerWrites, 'range'))->toBe(["'Allocations'!E1", "'Allocations'!F1"])
        ->and(array_column($headerWrites, 'values'))->toBe([[['Category']], [['Amount']]]);
    $visibility = array_column(reliabilityBody($requests, 3)['requests'], 'updateDimensionProperties');
    expect(array_column(array_column($visibility, 'range'), 'startIndex'))->toBe([1, 2]);
    foreach ($visibility as $change) {
        expect($change['fields'])->toBe('hiddenByUser')
            ->and($change['properties']['hiddenByUser'])->toBeTrue()
            ->and($change['range']['sheetId'])->toBe(7);
    }
    expect(array_column(reliabilityColumns($integration->fresh()), 'id'))->toBe(array_column($original, 'id'))
        ->and($integration->fresh()->data->technical_columns_hidden)->toBeTrue()
        ->and($transport->count())->toBe(0);
    $rows = $manager->buildRows(['lines' => [['category' => 'A', 'amount' => '100']]], 'R-44');
    expect(array_slice($rows[0], 1, 2))->toBe(['R-44', 1]);
});

it('does not alter legacy column visibility when no display option was changed', function () {
    $integration = reliabilityIntegration();
    $columns = reliabilityColumns($integration);
    [$manager, $transport, $requests] = reliabilityManager($integration, [
        reliabilityMetadata(),
        ['values' => [array_column($columns, 'name')]],
    ]);

    $manager->configure(SpreadsheetTarget::fromIntegrationData((array) $integration->data), $integration->form);

    expect($transport->count())->toBe(0)
        ->and($requests)->toHaveCount(2)
        ->and(reliabilityColumns($integration->fresh()))->toBe($columns)
        ->and($integration->fresh()->data->technical_columns_hidden)->toBeNull();
});

it('does not mark a newer display request ready while finishing an older setup', function () {
    $integration = reliabilityIntegration(['setup_status' => 'pending']);
    $columns = reliabilityColumns($integration);
    [$manager, $transport] = reliabilityManager($integration, [reliabilityMetadata()]);
    $transport->append(function () use ($integration, $columns) {
        $integration->update(['data' => array_merge((array) $integration->data, [
            'item_header_style' => 'field',
            'show_technical_columns' => false,
            'setup_status' => 'pending',
        ])]);

        return new Response(200, ['Content-Type' => 'application/json'], json_encode([
            'values' => [array_column($columns, 'name')],
        ]));
    });

    $manager->configure(SpreadsheetTarget::fromIntegrationData((array) $integration->data), $integration->form);

    expect($integration->fresh()->data->setup_status)->toBe('pending')
        ->and($integration->fresh()->data->item_header_style)->toBe('field')
        ->and($integration->fresh()->data->show_technical_columns)->toBeFalse()
        ->and(reliabilityColumns($integration->fresh()))->toBe($columns);
});

it('can show technical columns again without unhiding any customer columns', function () {
    $integration = reliabilityIntegration(['technical_columns_hidden' => true]);
    $columns = reliabilityColumns($integration);
    array_splice($columns, 2, 0, [['id' => null, 'name' => 'Private review']]);
    $integration->update(['data' => array_merge((array) $integration->data, ['columns' => $columns])]);
    [$manager, $transport, $requests] = reliabilityManager($integration->fresh(), [
        reliabilityMetadata(),
        ['values' => [array_column($columns, 'name')]],
        ['replies' => [[], []]],
    ]);

    $manager->configure(SpreadsheetTarget::fromIntegrationData((array) $integration->data), $integration->form);

    $visibility = array_column(reliabilityBody($requests, 2)['requests'], 'updateDimensionProperties');
    expect(array_column(array_column($visibility, 'range'), 'startIndex'))->toBe([1, 3]);
    foreach ($visibility as $change) {
        expect($change['properties']['hiddenByUser'])->toBeFalse()
            ->and($change['fields'])->toBe('hiddenByUser');
    }
    expect(reliabilityColumns($integration->fresh()))->toBe($columns)
        ->and($integration->fresh()->data->technical_columns_hidden)->toBeFalse()
        ->and($transport->count())->toBe(0);
});

it('refuses to recreate tracking columns when their identity was manually changed', function () {
    $integration = reliabilityIntegration(['technical_columns_hidden' => true, 'show_technical_columns' => false]);
    $headers = array_column(reliabilityColumns($integration), 'name');
    $headers[1] = 'Customer reference';
    [$manager, $transport, $requests] = reliabilityManager($integration, [
        reliabilityMetadata(),
        ['values' => [$headers]],
    ]);

    expect(fn () => $manager->configure(SpreadsheetTarget::fromIntegrationData((array) $integration->data), $integration->form))
        ->toThrow(SheetsPreparationFailed::class)
        ->and($requests)->toHaveCount(2)
        ->and($integration->fresh()->data->technical_columns_hidden)->toBeTrue()
        ->and(reliabilityColumns($integration->fresh())[1]['id'])->toBe(SpreadsheetManager::RESPONSE_REF_COLUMN)
        ->and($transport->count())->toBe(0);
    foreach ($requests as $request) {
        expect($request['request']->getMethod())->toBe('GET');
    }
});

it('preserves foreign header formulas and skips their cells when appending answers', function () {
    $integration = reliabilityIntegration();
    $columns = [
        ['id' => null, 'name' => '="Review"'],
        ...reliabilityColumns($integration),
        ['id' => null, 'name' => 'My formula'],
    ];
    $integration->update(['data' => array_merge((array) $integration->data, ['columns' => $columns])]);
    $properties = $integration->form->properties;
    $properties[0]['name'] = 'Customer';
    $integration->form->update(['properties' => $properties]);
    [$manager, $transport, $requests] = reliabilityManager($integration->fresh(), [
        reliabilityMetadata(),
        ['values' => [array_column($columns, 'name')]],
        ['spreadsheetId' => 'kept-sheet'],
        ['updates' => ['updatedRows' => 1]],
    ]);

    $manager->submitRows(['supplier' => '=1+1', 'lines' => [['amount' => '100']]], 'R-5');

    expect(reliabilityBody($requests, 2)['data'])->toBe([
        ['range' => "'Allocations'!E1", 'values' => [['Customer']]],
    ]);
    $row = reliabilityBody($requests, 3)['values'][0];
    expect($row[0])->toBeNull()
        ->and($row[4])->toBe('=1+1')
        ->and($row[6])->toBe(100)
        ->and($row[7])->toBeNull()
        ->and($transport->count())->toBe(0);
    expect(urldecode($requests[1]['request']->getUri()->getQuery()))->toContain('valueRenderOption=FORMULA');
});

it('follows the selected gid when another tab reuses its old title', function () {
    $integration = reliabilityIntegration();
    $metadata = reliabilityMetadata('Renamed allocations');
    $metadata['sheets'][0]['properties']['title'] = 'Allocations';
    [$manager, $transport, $requests] = reliabilityManager($integration, [
        $metadata,
        ['values' => [array_column(reliabilityColumns($integration), 'name')]],
        ['updates' => ['updatedRows' => 1]],
    ]);

    $manager->submitRows(['lines' => [['amount' => 10]]], 'R-2');

    expect(urldecode($requests[1]['request']->getUri()->getPath()))->toContain("'Renamed allocations'!1:1")
        ->and(urldecode($requests[2]['request']->getUri()->getPath()))->toContain("'Renamed allocations'!A1:")
        ->and($integration->fresh()->data->sheet_id)->toBe(7)
        ->and($integration->fresh()->data->sheet_name)->toBe('Renamed allocations')
        ->and($transport->count())->toBe(0);
});

it('does not fall back to a surviving tab when the selected gid was deleted', function () {
    $integration = reliabilityIntegration();
    [$manager, $transport, $requests] = reliabilityManager($integration, [
        ['sheets' => [['properties' => ['sheetId' => 0, 'title' => 'Allocations']]]],
    ]);

    expect(fn () => $manager->submitRows(['lines' => [['amount' => 10]]], 'R-2'))
        ->toThrow(SheetsPreparationFailed::class, 'selected tab no longer exists');
    expect($requests)->toHaveCount(1)->and($transport->count())->toBe(0);
});

it('uses the selected gid table even when another table has its former tab title', function () {
    $integration = reliabilityIntegration();
    $metadata = reliabilityMetadata('Renamed allocations');
    $metadata['sheets'][0]['properties']['title'] = 'Allocations';
    $metadata['sheets'][0]['tables'] = [
        ['tableId' => 'wrong-table', 'range' => ['endColumnIndex' => 6, 'endRowIndex' => 8]],
    ];
    $metadata['sheets'][1]['tables'] = [
        ['tableId' => 'chosen-table', 'range' => ['sheetId' => 7, 'endColumnIndex' => 6, 'endRowIndex' => 8]],
    ];
    [$manager, $transport, $requests] = reliabilityManager($integration, [
        $metadata,
        ['values' => [array_column(reliabilityColumns($integration), 'name')]],
        ['replies' => [[]]],
    ]);

    $manager->submitRows(['lines' => [['amount' => 10]]], 'R-13');

    expect(reliabilityBody($requests, 2)['requests'][0]['appendCells']['tableId'])->toBe('chosen-table')
        ->and($integration->fresh()->data->sheet_name)->toBe('Renamed allocations')
        ->and($requests)->toHaveCount(3)
        ->and($transport->count())->toBe(0);
});

it('detects moved headers on a later submission even when the form fingerprint did not change', function () {
    $integration = reliabilityIntegration();
    $columns = reliabilityColumns($integration);
    [$setup] = reliabilityManager($integration, [
        reliabilityMetadata(),
        ['values' => [array_column($columns, 'name')]],
    ]);
    $setup->configure(SpreadsheetTarget::fromIntegrationData((array) $integration->data), $integration->form);
    $integration = $integration->fresh();
    $signature = $integration->data->columns_signature;
    [$columns[4], $columns[5]] = [$columns[5], $columns[4]];
    $headers = ['values' => [array_column($columns, 'name')]];
    [$manager, $transport, $requests] = reliabilityManager($integration, [
        reliabilityMetadata(), $headers, $headers,
        ['updates' => ['updatedRows' => 1]],
    ]);

    $manager->submitRows(['supplier' => 'A', 'lines' => [['category' => 'B', 'amount' => '100']]], 'R-14');

    expect(reliabilityColumns($integration->fresh()))->toBe($columns)
        ->and($integration->fresh()->data->columns_signature)->toBe($signature)
        ->and(array_slice(reliabilityBody($requests, 3)['values'][0], 1))->toBe(['R-14', 1, 'A', 100, 'B'])
        ->and($transport->count())->toBe(0);
});

it('stops if the connection is paused while the headers are being prepared', function () {
    $integration = reliabilityIntegration();
    $headers = array_column(reliabilityColumns($integration), 'name');
    [$manager, $transport, $requests] = reliabilityManager($integration, [reliabilityMetadata()]);
    $transport->append(function () use ($integration, $headers) {
        $integration->update(['status' => FormIntegration::STATUS_INACTIVE]);

        return new Response(200, ['Content-Type' => 'application/json'], json_encode(['values' => [$headers]]));
    });

    expect(fn () => $manager->submitRows(['lines' => [['amount' => 10]]], 'R-15'))
        ->toThrow(SheetsPreparationFailed::class, 'connection is paused');
    expect($requests)->toHaveCount(2)->and($transport->count())->toBe(0);
});

it('does not append with a Google client whose account was disconnected', function (string $when) {
    $integration = reliabilityIntegration();
    $headers = array_column(reliabilityColumns($integration), 'name');
    [$manager, $transport, $requests] = reliabilityManager($integration, [reliabilityMetadata()]);
    $transport->append(function () use ($integration, $headers, $when) {
        if ($when === 'during preparation') {
            $integration->update(['oauth_id' => null]);
        }

        return new Response(200, ['Content-Type' => 'application/json'], json_encode(['values' => [$headers]]));
    });
    $transport->append(new Response(200, ['Content-Type' => 'application/json'], json_encode([
        'updates' => ['updatedRows' => 1],
    ])));
    if ($when === 'before preparation') {
        $integration->update(['oauth_id' => null]);
    }

    expect(fn () => $manager->submitRows(['lines' => [['amount' => 10]]], 'R-disconnected'))
        ->toThrow(SheetsPreparationFailed::class, 'Google connection changed');
    expect($requests)->toHaveCount($when === 'before preparation' ? 0 : 2);
})->with(['before preparation', 'during preparation']);

it('rechecks the live connection after table widening and before appending answers', function (string $change) {
    $integration = reliabilityIntegration();
    $headers = array_column(reliabilityColumns($integration), 'name');
    $metadata = reliabilityMetadata();
    $metadata['sheets'][1]['tables'] = [[
        'tableId' => 'allocations-table',
        'range' => ['sheetId' => 7, 'endRowIndex' => 10, 'endColumnIndex' => count($headers) - 1],
    ]];
    [$manager, $transport, $requests] = reliabilityManager($integration, [
        $metadata,
        ['values' => [$headers]],
        $metadata,
    ]);
    $transport->append(function () use ($integration, $change) {
        match ($change) {
            'disconnected' => $integration->update(['oauth_id' => null]),
            'paused' => $integration->update(['status' => FormIntegration::STATUS_INACTIVE]),
            'deleted' => $integration->delete(),
        };

        return new Response(200, ['Content-Type' => 'application/json'], '{"replies":[{}]}');
    });
    $transport->append(new Response(200, ['Content-Type' => 'application/json'], '{"replies":[{}]}'));

    expect(fn () => $manager->submitRows(['lines' => [['amount' => 10]]], 'R-table-preparation'))
        ->toThrow(SheetsPreparationFailed::class);
    expect($requests)->toHaveCount(4)
        ->and($transport->count())->toBe(1)
        ->and(reliabilityBody($requests, 3)['requests'][0])->toHaveKey('updateTable');
})->with(['disconnected', 'paused', 'deleted']);

it('stamps first completion on each item row rather than when its partial draft began', function () {
    $integration = reliabilityIntegration();
    $submission = $integration->form->submissions()->create([
        'status' => FormSubmission::STATUS_COMPLETED,
        'data' => ['lines' => [['amount' => 10], ['amount' => 20]]],
    ]);
    DB::table('form_submissions')->where('id', $submission->id)->update([
        'created_at' => '2026-08-31 09:00:00',
        'completed_at' => '2026-09-01 10:30:00',
    ]);
    $submission->refresh();
    [$manager] = reliabilityManager($integration);

    $answers = [...$submission->data, 'submission_id' => $submission->id];
    $rows = $manager->buildRows($answers, 'R-' . $submission->id);

    expect(array_column($rows, 0))->toBe(['2026-09-01 13:30', '2026-09-01 13:30'])
        ->and($manager->buildRow($answers)[0])->toBe('2026-09-01 13:30');
});

it('does not trust an integration relation loaded before the connection changed', function (string $change, string $state, string $reason) {
    $integration = reliabilityIntegration();
    $delivery = SheetsSubmissionDelivery::create([
        'form_integration_id' => $integration->id,
        'workspace_id' => $integration->form->workspace_id,
        'response_ref' => 'R-16',
        'payload' => ['version' => 1, 'answers' => ['lines' => [['amount' => 10]]]],
    ]);
    $delivery->load('formIntegration.form', 'formIntegration.provider');
    match ($change) {
        'paused' => $integration->update(['status' => FormIntegration::STATUS_INACTIVE]),
        'removed' => $integration->delete(),
        'replaced' => $integration->update(['integration_id' => 'webhook']),
    };
    $writer = Mockery::mock(SheetsItemRowWriter::class)->makePartial();
    $writer->shouldAllowMockingProtectedMethods()->shouldNotReceive('manager');

    $outcome = $writer->write($delivery);

    expect($outcome->state)->toBe($state)->and($outcome->errorCode)->toBe($reason);
})->with([
    ['paused', SheetsSubmissionDelivery::STATE_BLOCKED, 'connection_paused'],
    ['removed', SheetsSubmissionDelivery::STATE_CANCELLED, 'connection_removed'],
    ['replaced', SheetsSubmissionDelivery::STATE_CANCELLED, 'connection_changed'],
]);

it('blocks a missing item list before writing even when one row was expected', function () {
    $integration = reliabilityIntegration();
    $schema = ['properties' => $integration->form->properties, 'removed_properties' => [], 'language' => 'en'];
    $integration->form->update(['properties' => [$integration->form->properties[0]]]);
    $integration = $integration->fresh();
    [$manager, $transport, $requests] = reliabilityManager($integration);
    $delivery = SheetsSubmissionDelivery::create([
        'form_integration_id' => $integration->id,
        'workspace_id' => $integration->form->workspace_id,
        'response_ref' => 'R-9',
        'expected_rows' => 1,
        'payload' => ['version' => 1, 'schema' => $schema, 'answers' => ['supplier' => 'Kept answer', 'lines' => []]],
    ]);
    $writer = new class ($manager) extends SheetsItemRowWriter {
        public function __construct(private SpreadsheetManager $testManager)
        {
        }
        protected function manager(FormIntegration $integration): SpreadsheetManager
        {
            return $this->testManager;
        }
    };

    (new DeliverSheetsItemRowsJob($delivery->id))->handle(
        $writer,
        app(SheetsDeliveryTelemetry::class),
        app(SheetsDeliveryAlerter::class)
    );

    expect($delivery->fresh()->state)->toBe(SheetsSubmissionDelivery::STATE_BLOCKED)
        ->and($delivery->fresh()->error_code)->toBe('repeater_missing')
        ->and($delivery->fresh()->payload)->not->toBeNull()
        ->and($requests)->toHaveCount(0)
        ->and($transport->count())->toBe(0);
    $event = $integration->events()->latest('id')->firstOrFail();
    expect($event->status)->toBe(FormIntegrationsEvent::STATUS_ERROR)
        ->and($event->data->source)->toBe('sheets_delivery')
        ->and((array) $event->data)->not->toHaveKey('answers');
});

it('keeps one recognizable row for an empty or omitted item list with hidden technical columns', function () {
    $integration = reliabilityIntegration(['show_technical_columns' => false, 'item_header_style' => 'field']);
    [$manager] = reliabilityManager($integration);
    foreach ([['supplier' => 'A'], ['supplier' => 'A', 'lines' => []]] as $answers) {
        $rows = $manager->buildRows($answers, 'R-10');
        expect($rows)->toHaveCount(1)
            ->and(array_slice($rows[0], 1))->toBe(['R-10', 1, 'A', '', '']);
    }
});

it('blocks a changed item schema rather than quietly dropping frozen child answers', function () {
    $integration = reliabilityIntegration();
    $properties = $integration->form->properties;
    array_pop($properties[1]['repeater']['fields']);
    $integration->form->update(['properties' => $properties]);
    [$manager, , $requests] = reliabilityManager($integration->fresh());

    expect(fn () => $manager->buildRows([
        'lines' => [['category' => 'A', 'amount' => 100]],
    ], 'R-frozen'))->toThrow(SheetsPreparationFailed::class, 'field with saved item answers was removed');
    expect($requests)->toHaveCount(0);
});

it('keeps hidden and formatted calculations numeric in per-item exports', function () {
    config(['formy.computed_fields' => true]);
    $integration = reliabilityIntegration();
    $properties = $integration->form->properties;
    $computed = [
        ['id' => 'double', 'name' => 'Double amount', 'type' => 'computed', 'mode' => 'number', 'formula' => '{amount} * 2', 'hidden' => true],
        ['id' => 'label', 'name' => 'Label', 'type' => 'computed', 'mode' => 'number', 'formula' => '{amount}', 'display_template' => 'Total: {value}'],
        ['id' => 'duration', 'name' => 'Duration', 'type' => 'computed', 'mode' => 'time_difference', 'formula' => '{amount} * 60'],
    ];
    $properties[1]['repeater']['fields'] = [...$properties[1]['repeater']['fields'], ...$computed];
    $integration->form->update(['properties' => $properties]);
    $integration = $integration->fresh();
    [$projection] = reliabilityManager($integration);
    $integration->update(['data' => array_merge((array) $integration->data, ['columns' => $projection->buildColumns()])]);
    $answers = ['lines' => [
        ['amount' => '10', 'double' => 999],
        ['amount' => '25', 'double' => 999],
        ['amount' => 0, 'double' => 999],
        ['category' => 'Filled row', 'amount' => null, 'double' => 999],
    ]];
    $resolved = app(ComputedFieldResolver::class)->resolveRepeaterValuesForForm($integration->form, $answers);
    [$manager] = reliabilityManager($integration->fresh());

    $rows = $manager->buildRows(array_replace($answers, $resolved), 'R-computed');

    expect($rows)->toHaveCount(4)
        ->and($rows[0][6])->toBeFloat()->toBe(20.0)
        ->and($rows[1][6])->toBeFloat()->toBe(50.0)
        ->and($rows[0][7])->toBeFloat()->toBe(10.0)
        ->and($rows[1][7])->toBeFloat()->toBe(25.0)
        ->and($rows[0][8])->toBeFloat()->toBe(600.0)
        ->and($rows[1][8])->toBeFloat()->toBe(1500.0)
        ->and(array_slice($rows[2], 6))->toBe([0.0, 0.0, 0.0])
        ->and(array_slice($rows[3], 6))->toBe(['', '', '']);
});

it('does not run a queued setup restored from a soft-deleted connection', function () {
    $integration = reliabilityIntegration();
    $serialized = serialize(new FormIntegrationCreated($integration));
    $integration->delete();
    $restored = unserialize($serialized);
    expect($restored->formIntegration->trashed())->toBeTrue();
    $handler = Mockery::mock(GoogleSheetsIntegrationCreated::class, [$restored->formIntegration])->makePartial();
    $handler->shouldAllowMockingProtectedMethods()->shouldNotReceive('manager');

    $handler->handle();

    expect($integration->fresh()->trashed())->toBeTrue();
});

it('records provisioning failures and retries the existing destination instead of silently succeeding', function () {
    $integration = reliabilityIntegration(['setup_status' => 'pending']);
    $manager = Mockery::mock(SpreadsheetManager::class);
    $manager->shouldReceive('configure')->once()->andThrow(new RuntimeException('Synthetic access denied'));
    $handler = Mockery::mock(GoogleSheetsIntegrationCreated::class, [$integration])->makePartial();
    $handler->shouldAllowMockingProtectedMethods()->shouldReceive('manager')->andReturn($manager);

    expect(fn () => $handler->handle())->toThrow(RuntimeException::class, 'Synthetic access denied');
    expect($integration->fresh()->data->setup_status)->toBe('failed')
        ->and($integration->fresh()->data->setup_error)->toBe('Synthetic access denied')
        ->and($integration->events()->latest('id')->first()->status)->toBe('error')
        ->and($integration->fresh()->data->spreadsheet_id)->toBe('kept-sheet');
});

it('does not treat a partial setup checkpoint as a ready destination', function () {
    $integration = reliabilityIntegration(['setup_status' => 'pending']);
    [$manager, , $requests] = reliabilityManager($integration);

    expect(fn () => $manager->submitRows(['lines' => []], 'R-11'))
        ->toThrow(SheetsPreparationFailed::class, 'setup is not complete');
    expect($requests)->toHaveCount(0);
});

it('retains and requeues temporary failures from the real metadata preflight without appending', function (int $status, string $code) {
    Notification::fake();
    $integration = reliabilityIntegration();
    [$manager, $transport, $requests] = reliabilityManager($integration, [
        new Response($status, ['Content-Type' => 'application/json'], json_encode([
            'error' => ['code' => $status, 'message' => 'Synthetic temporary failure'],
        ])),
    ]);
    $delivery = SheetsSubmissionDelivery::create([
        'form_integration_id' => $integration->id,
        'workspace_id' => $integration->form->workspace_id,
        'response_ref' => 'R-preflight',
        'expected_rows' => 1,
        'payload' => [
            'version' => 1,
            'schema' => ['properties' => $integration->form->properties, 'removed_properties' => [], 'language' => 'en'],
            'answers' => ['lines' => [['amount' => 100]]],
        ],
    ]);
    $writer = new class ($manager) extends SheetsItemRowWriter {
        public function __construct(private SpreadsheetManager $testManager)
        {
        }
        protected function manager(FormIntegration $integration): SpreadsheetManager
        {
            return $this->testManager;
        }
    };

    (new DeliverSheetsItemRowsJob($delivery->id))->handle(
        $writer,
        app(SheetsDeliveryTelemetry::class),
        app(SheetsDeliveryAlerter::class),
    );

    expect($delivery->fresh()->error_code)->toBe($code)
        ->and($delivery->fresh()->payload)->not->toBeNull()
        ->and($requests)->toHaveCount(1)
        ->and($requests[0]['request']->getMethod())->toBe('GET')
        ->and($transport->count())->toBe(0)
        ->and(app(SheetsDeliveryResumer::class)->resumeSelfHealing())->toBe(1)
        ->and($delivery->fresh()->state)->toBe(SheetsSubmissionDelivery::STATE_PENDING);
    Notification::assertNothingSent();
})->with([
    [429, 'google_rate_limited'],
    [503, 'google_preparation_unavailable'],
]);

it('delivers a partial response first completed after the connection was created', function () {
    Event::fake([FormSubmitted::class]);

    try {
        $this->travelTo(now()->startOfSecond());
        $form = reliabilityForm();
        $partial = new StoreFormSubmissionJob($form, ['supplier' => 'Draft', 'is_partial' => true]);
        $partial->handle();
        $submission = $form->submissions()->findOrFail($partial->submissionId);
        $startedAt = $submission->created_at;

        expect($submission->status)->toBe(FormSubmission::STATUS_PARTIAL)
            ->and($submission->completed_at)->toBeNull();
        Event::assertNotDispatched(FormSubmitted::class);

        $this->travel(1)->minutes();
        $integration = reliabilityIntegration(['row_mode' => 'submission'], $form);

        $this->travel(1)->minutes();
        $completion = new StoreFormSubmissionJob($form, [
            'submission_id' => $submission->public_id,
            'expected_submission_revision' => $submission->submission_revision,
            'supplier' => 'Completed',
        ]);
        $completion->handle();
        $submission->refresh();

        expect($completion->submissionId)->toBe($submission->id)
            ->and($submission->status)->toBe(FormSubmission::STATUS_COMPLETED)
            ->and($submission->created_at->eq($startedAt))->toBeTrue()
            ->and($submission->created_at->lt($integration->created_at))->toBeTrue()
            ->and($submission->completed_at->gt($integration->created_at))->toBeTrue();

        [$manager, $transport, $requests] = reliabilityManager($integration, [
            reliabilityMetadata(),
            ['values' => [array_column(reliabilityColumns($integration), 'name')]],
            ['updates' => ['updatedRows' => 1]],
        ]);
        $handler = Mockery::mock(GoogleSheetsIntegration::class, [
            Event::dispatched(FormSubmitted::class)->sole()[0],
            $integration,
            FormIntegration::getIntegration('google_sheets'),
        ])->makePartial()->shouldAllowMockingProtectedMethods();
        $handler->shouldReceive('manager')->once()->andReturn($manager);

        $handler->run();

        expect($integration->events()->latest('id')->first()->status)->toBe(FormIntegrationsEvent::STATUS_SUCCESS)
            ->and($requests)->toHaveCount(3)
            ->and($transport->count())->toBe(0)
            ->and(reliabilityBody($requests, 2)['values'])->toHaveCount(1)
            ->and(reliabilityBody($requests, 2)['values'][0][1])->toBe('Completed');
    } finally {
        $this->travelBack();
    }
});

it('does not send an old queued response or its edit into a connection created afterwards', function (bool $legacy) {
    Event::fake([FormSubmitted::class]);

    try {
        $this->travelTo(now()->startOfSecond());
        $form = reliabilityForm();
        $completion = new StoreFormSubmissionJob($form, ['supplier' => 'Earlier']);
        $completion->handle();
        $submission = $form->submissions()->findOrFail($completion->submissionId);
        if ($legacy) {
            DB::table('form_submissions')->where('id', $submission->id)->update(['completed_at' => null]);
            $submission->refresh();
        }
        $completedAt = $submission->completed_at;

        $this->travel(1)->minutes();
        $integration = reliabilityIntegration(['row_mode' => 'submission'], $form);

        $this->travel(1)->minutes();
        $edit = new StoreFormSubmissionJob($form, [
            'submission_id' => $submission->public_id,
            'expected_submission_revision' => $submission->submission_revision,
            'supplier' => 'Edited',
        ]);
        $edit->allowCompletedUpdate = true;
        $edit->handle();
        $submission->refresh();

        expect($submission->status)->toBe(FormSubmission::STATUS_COMPLETED)
            ->and($submission->completed_at?->toDateTimeString())->toBe($completedAt?->toDateTimeString())
            ->and($submission->updated_at->gt($integration->created_at))->toBeTrue()
            ->and($submission->data['supplier'])->toBe('Edited');
        Event::assertDispatchedTimes(FormSubmitted::class, 2);

        foreach (Event::dispatched(FormSubmitted::class) as [$event]) {
            $handler = Mockery::mock(GoogleSheetsIntegration::class, [
                $event,
                $integration,
                FormIntegration::getIntegration('google_sheets'),
            ])->makePartial()->shouldAllowMockingProtectedMethods();
            $handler->shouldNotReceive('manager');
            $handler->run();

            $result = $integration->events()->latest('id')->first();
            expect($result->status)->toBe(FormIntegrationsEvent::STATUS_SKIPPED)
                ->and($result->data->reason)->toBe('integration_created_after_submission');
        }
    } finally {
        $this->travelBack();
    }
})->with([
    'first-completion timestamp' => false,
    'legacy completed response' => true,
]);

it('does not report success when Google did not confirm every appended row', function () {
    $integration = reliabilityIntegration();
    [$manager, $transport, $requests] = reliabilityManager($integration, [
        reliabilityMetadata(),
        ['values' => [array_column(reliabilityColumns($integration), 'name')]],
        ['updates' => ['updatedRows' => 1]],
    ]);

    expect(fn () => $manager->submitRows(['lines' => [['amount' => 10], ['amount' => 20]]], 'R-12'))
        ->toThrow(RuntimeException::class, 'did not confirm');
    expect($requests)->toHaveCount(3)->and($transport->count())->toBe(0);
});
