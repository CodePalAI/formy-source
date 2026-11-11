<?php

use App\Integrations\Data\SpreadsheetData;
use App\Integrations\Data\SpreadsheetTarget;
use App\Integrations\Google\Google;
use App\Integrations\Google\GoogleOAuthClient;
use App\Integrations\Google\Sheets\SheetsMetadataClient;
use App\Integrations\Google\Sheets\SpreadsheetDirectory;
use App\Integrations\Google\Sheets\SpreadsheetManager;
use App\Integrations\Google\Sheets\SpreadsheetTabLister;
use App\Models\Integration\FormIntegration;
use App\Models\Integration\GoogleSheetsDestination;
use App\Models\OAuthProvider;
use App\Service\Integrations\Sheets\SheetsProtocol;
use App\Service\Integrations\Sheets\SheetsReceiptWriter;
use Google\Client as GoogleClient;
use GuzzleHttp\Client;
use GuzzleHttp\Handler\MockHandler;
use GuzzleHttp\HandlerStack;
use GuzzleHttp\Middleware;
use GuzzleHttp\Psr7\Response;
use Illuminate\Routing\Middleware\ThrottleRequests;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Queue;
use Tests\Helpers\SheetsGridFake;

require_once __DIR__ . '/../../../../Helpers/SheetsProtocolFixture.php';

beforeEach(function () {
    Queue::fake();
    Http::preventStrayRequests();
    config([
        'services.google.client_id' => 'picker-test-client',
        'services.google.client_secret' => 'private-client-secret',
        'services.google.picker_api_key' => 'public-browser-key',
        'services.google.picker_app_id' => '123456789012',
    ]);
    $this->user = $this->actingAsUser();
    $this->workspace = $this->createUserWorkspace($this->user);
    $this->form = $this->createForm($this->user, $this->workspace);
    $this->provider = OAuthProvider::factory()->for($this->user)->create();
});

function pickerEndpoint(string $action, $form = null): string
{
    return route('open.forms.integrations.google-sheets.' . $action, $form ?? test()->form);
}

function pickerFile(array $overrides = []): array
{
    return array_replace([
        'id' => 'picked-spreadsheet',
        'name' => 'Annual budget',
        'mimeType' => 'application/vnd.google-apps.spreadsheet',
        'trashed' => false,
        'capabilities' => ['canEdit' => true],
    ], $overrides);
}

function fakePickerRefresh(array $body, int $status = 200): void
{
    app()->bind(GoogleOAuthClient::class, function ($app, array $parameters) use ($body, $status) {
        return new class ($parameters['provider'], $body, $status) extends GoogleOAuthClient {
            public function __construct(OAuthProvider $provider, array $body, int $status)
            {
                parent::__construct($provider);
                $this->client->setHttpClient(new Client([
                    'handler' => new MockHandler([
                        new Response($status, ['Content-Type' => 'application/json'], json_encode($body)),
                    ]),
                ]));
            }
        };
    });
}

it('reports configured Picker availability without returning any credentials in the directory', function () {
    $response = $this->getJson(pickerEndpoint('destinations') . '?oauth_id=' . $this->provider->id)
        ->assertOk()
        ->assertExactJson([
            'type' => 'success',
            'spreadsheets' => [],
            'picker' => ['available' => true, 'reason' => null],
        ]);

    expect($response->getContent())->not->toContain('ac_test', 're_test', 'private-client-secret', 'public-browser-key');
    Http::assertNothingSent();
});

it('returns only an owner access token and public Picker configuration without caching', function () {
    $this->postJson(pickerEndpoint('picker-session'), ['oauth_id' => $this->provider->id])
        ->assertOk()
        ->assertExactJson([
            'type' => 'success',
            'access_token' => 'ac_test',
            'api_key' => 'public-browser-key',
            'app_id' => '123456789012',
        ])
        ->assertHeader('Cache-Control', 'no-store, private')
        ->assertHeader('Pragma', 'no-cache');
    Http::assertNothingSent();
});

it('keeps both Picker operations separate from normal editor traffic', function () {
    $this->withMiddleware(ThrottleRequests::class);
    Http::fake(['www.googleapis.com/drive/v3/files/*' => Http::response(pickerFile())]);

    for ($request = 0; $request < 25; $request++) {
        $this->getJson(pickerEndpoint('destinations') . '?oauth_id=' . $this->provider->id)
            ->assertOk();
    }

    $this->postJson(pickerEndpoint('picker-session'), ['oauth_id' => $this->provider->id])
        ->assertOk();
    $this->postJson(pickerEndpoint('picker-selection'), [
        'oauth_id' => $this->provider->id,
        'spreadsheet_id' => 'picked-spreadsheet',
    ])->assertOk();
});

it('enforces each Picker budget independently and allows retry after expiry', function (string $action) {
    $this->withMiddleware(ThrottleRequests::class);
    Http::fake(['www.googleapis.com/drive/v3/files/*' => Http::response(pickerFile())]);
    $payloads = [
        'picker-session' => ['oauth_id' => $this->provider->id],
        'picker-selection' => ['oauth_id' => $this->provider->id, 'spreadsheet_id' => 'picked-spreadsheet'],
    ];
    $payload = $payloads[$action];
    $otherAction = $action === 'picker-session' ? 'picker-selection' : 'picker-session';

    for ($request = 0; $request < 20; $request++) {
        $this->postJson(pickerEndpoint($action), $payload)->assertOk();
    }

    $this->postJson(pickerEndpoint($action), $payload)->assertStatus(429)->assertHeader('Retry-After');
    $this->postJson(pickerEndpoint($otherAction), $payloads[$otherAction])->assertOk();
    $this->getJson(pickerEndpoint('destinations') . '?oauth_id=' . $this->provider->id)->assertOk();

    $this->travel(61)->seconds();
    $this->postJson(pickerEndpoint($action), $payload)->assertOk();
})->with(['picker-session', 'picker-selection']);

it('disables native Picker with missing or invalid deployment configuration', function (array $configuration) {
    config($configuration);
    $this->getJson(pickerEndpoint('destinations') . '?oauth_id=' . $this->provider->id)
        ->assertOk()->assertJsonPath('picker', ['available' => false, 'reason' => 'not_configured']);
    $this->postJson(pickerEndpoint('picker-session'), ['oauth_id' => $this->provider->id])
        ->assertUnprocessable()->assertJsonValidationErrors('picker');
    Http::assertNothingSent();
})->with([
    'no key' => [['services.google.picker_api_key' => '']],
    'no app ID' => [['services.google.picker_app_id' => null]],
    'textual project ID' => [['services.google.picker_app_id' => 'formy-prod']],
    'OAuth client ID' => [['services.google.picker_app_id' => '123.apps.googleusercontent.com']],
]);

it('requires explicit drive.file consent for session and selection', function ($scopes) {
    $this->provider->update(['scopes' => $scopes]);
    $this->getJson(pickerEndpoint('destinations') . '?oauth_id=' . $this->provider->id)
        ->assertOk()->assertJsonPath('picker', ['available' => false, 'reason' => 'missing_scope']);
    foreach (['picker-session', 'picker-selection'] as $action) {
        $this->postJson(pickerEndpoint($action), [
            'oauth_id' => $this->provider->id,
            ...($action === 'picker-selection' ? ['spreadsheet_id' => 'picked-spreadsheet'] : []),
        ])->assertUnprocessable()->assertJsonValidationErrors('oauth_id');
    }
    Http::assertNothingSent();
})->with([
    'sign-in only' => [['openid', 'email', 'profile']],
    'missing scopes' => [[]],
    'not inferred from broad Drive access' => [['https://www.googleapis.com/auth/drive']],
]);

it('never lets a workspace colleague mint a token or register a selection', function () {
    $colleague = $this->createUser();
    $this->workspace->users()->attach($colleague, ['role' => 'admin']);
    $provider = OAuthProvider::factory()->for($colleague)->create();

    $this->getJson(pickerEndpoint('destinations') . '?oauth_id=' . $provider->id)
        ->assertOk()->assertJsonPath('picker', ['available' => false, 'reason' => 'account_owner']);
    foreach (['picker-session', 'picker-selection'] as $action) {
        $response = $this->postJson(pickerEndpoint($action), [
            'oauth_id' => $provider->id,
            ...($action === 'picker-selection' ? ['spreadsheet_id' => 'picked-spreadsheet'] : []),
        ])->assertUnprocessable()->assertJsonValidationErrors('oauth_id');
        expect($response->getContent())->not->toContain('ac_test', 're_test');
    }
    expect(GoogleSheetsDestination::count())->toBe(0);
    Http::assertNothingSent();
});

it('requires form integration management permission before either Picker operation', function (string $actor) {
    if ($actor === 'readonly') {
        $this->workspace->users()->updateExistingPivot($this->user->id, ['role' => 'readonly']);
    } else {
        $this->actingAsGuest();
        $this->actingAsUser();
    }

    foreach (['picker-session', 'picker-selection'] as $action) {
        $this->postJson(pickerEndpoint($action), [
            'oauth_id' => $this->provider->id,
            ...($action === 'picker-selection' ? ['spreadsheet_id' => 'picked-spreadsheet'] : []),
        ])->assertForbidden();
    }
    Http::assertNothingSent();
})->with(['readonly', 'stranger']);

it('requires authentication for both Picker operations', function () {
    $this->actingAsGuest();
    foreach (['picker-session', 'picker-selection'] as $action) {
        $this->postJson(pickerEndpoint($action), [
            'oauth_id' => $this->provider->id,
            ...($action === 'picker-selection' ? ['spreadsheet_id' => 'picked-spreadsheet'] : []),
        ])->assertUnauthorized();
    }
});

it('rejects accounts outside the workspace or with a different provider', function (string $case) {
    if ($case === 'outside') {
        $provider = OAuthProvider::factory()->for($this->createUser())->create();
    } else {
        $provider = OAuthProvider::factory()->for($this->user)->create(['provider' => 'stripe']);
    }
    foreach (['picker-session', 'picker-selection'] as $action) {
        $this->postJson(pickerEndpoint($action), [
            'oauth_id' => $provider->id,
            ...($action === 'picker-selection' ? ['spreadsheet_id' => 'picked-spreadsheet'] : []),
        ])->assertUnprocessable()->assertJsonValidationErrors('oauth_id');
    }
    Http::assertNothingSent();
})->with(['outside', 'non-google']);

it('refreshes an expired token through the existing OAuth client and never returns refresh credentials', function () {
    $this->provider->update(['updated_at' => now()->subHours(2)]);
    fakePickerRefresh([
        'access_token' => 'refreshed-access',
        'refresh_token' => 'rotated-private-refresh',
        'expires_in' => 3600,
        'token_type' => 'Bearer',
    ]);

    $this->postJson(pickerEndpoint('picker-session'), ['oauth_id' => $this->provider->id])
        ->assertOk()->assertExactJson([
            'type' => 'success',
            'access_token' => 'refreshed-access',
            'api_key' => 'public-browser-key',
            'app_id' => '123456789012',
        ]);
    expect($this->provider->fresh()->access_token)->toBe('refreshed-access');
});

it('does not disclose an expired token when refresh fails or is unavailable', function (bool $hasRefreshToken) {
    $this->provider->update([
        'access_token' => 'expired-private-access',
        'refresh_token' => $hasRefreshToken ? 'private-refresh-token' : '',
        'updated_at' => now()->subHours(2),
    ]);
    fakePickerRefresh([
        'error' => 'invalid_grant',
        'error_description' => 'Private provider error with private-refresh-token',
    ], 400);

    foreach (['picker-session', 'picker-selection'] as $action) {
        $response = $this->postJson(pickerEndpoint($action), [
            'oauth_id' => $this->provider->id,
            ...($action === 'picker-selection' ? ['spreadsheet_id' => 'picked-spreadsheet'] : []),
        ])->assertUnprocessable();
        expect($response->getContent())->not->toContain('expired-private-access', 'private-refresh-token', 'invalid_grant');
    }
    expect(GoogleSheetsDestination::count())->toBe(0);
    Http::assertNothingSent();
})->with([true, false]);

it('verifies a selection with Google and persists only its trusted identity and name', function () {
    Http::fake(['www.googleapis.com/drive/v3/files/*' => Http::response(pickerFile([
        'webViewLink' => 'javascript:untrusted-url',
    ]))]);
    $payload = [
        'oauth_id' => $this->provider->id,
        'spreadsheet_id' => 'picked-spreadsheet',
        'spreadsheet_name' => 'Browser-supplied name',
        'url' => 'https://untrusted.example',
        'form_titles' => ['Untrusted form'],
        'workspace_id' => 99999,
    ];

    $expected = [
        'type' => 'success',
        'spreadsheet' => [
            'spreadsheet_id' => 'picked-spreadsheet',
            'spreadsheet_name' => 'Annual budget',
            'url' => 'https://docs.google.com/spreadsheets/d/picked-spreadsheet/edit',
            'form_titles' => [],
        ],
    ];
    $this->postJson(pickerEndpoint('picker-selection'), $payload)->assertOk()->assertExactJson($expected);
    $this->postJson(pickerEndpoint('picker-selection'), $payload)->assertOk()->assertExactJson($expected);

    Http::assertSent(fn ($request) => $request->method() === 'GET'
        && $request->hasHeader('Authorization', 'Bearer ac_test')
        && $request['fields'] === 'id,name,mimeType,trashed,capabilities(canEdit)'
        && $request['supportsAllDrives'] === 'true');
    expect(GoogleSheetsDestination::count())->toBe(1);
    $destination = GoogleSheetsDestination::sole();
    expect((int) $destination->workspace_id)->toBe($this->workspace->id)
        ->and((int) $destination->oauth_id)->toBe($this->provider->id)
        ->and($destination->spreadsheet_name)->toBe('Annual budget');
    $this->getJson(pickerEndpoint('destinations') . '?oauth_id=' . $this->provider->id)
        ->assertOk()->assertJsonPath('spreadsheets', [$expected['spreadsheet']]);
});

it('rejects a non-editable, trashed, mismatched, or malformed Google file', function (array $overrides) {
    Http::fake(['www.googleapis.com/drive/v3/files/*' => Http::response(pickerFile($overrides))]);
    $this->postJson(pickerEndpoint('picker-selection'), [
        'oauth_id' => $this->provider->id,
        'spreadsheet_id' => 'picked-spreadsheet',
    ])->assertUnprocessable()->assertJsonValidationErrors('spreadsheet_id');
    expect(GoogleSheetsDestination::count())->toBe(0);
})->with([
    'Excel upload' => [['mimeType' => 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet']],
    'shortcut' => [['mimeType' => 'application/vnd.google-apps.shortcut']],
    'trashed' => [['trashed' => true]],
    'unknown trash state' => [['trashed' => null]],
    'read-only' => [['capabilities' => ['canEdit' => false]]],
    'unknown permissions' => [['capabilities' => []]],
    'malformed permissions' => [['capabilities' => ['canEdit' => 'true']]],
    'wrong identity' => [['id' => 'another-spreadsheet']],
    'missing name' => [['name' => null]],
]);

it('sanitizes Google errors and never authorizes failed selections', function (int $status) {
    Http::fake(['www.googleapis.com/drive/v3/files/*' => Http::response([
        'error' => ['message' => 'private-provider-details'],
    ], $status)]);
    $response = $this->postJson(pickerEndpoint('picker-selection'), [
        'oauth_id' => $this->provider->id,
        'spreadsheet_id' => 'picked-spreadsheet',
    ])->assertUnprocessable()->assertJsonValidationErrors('spreadsheet_id');
    expect($response->getContent())->not->toContain('private-provider-details', 'ac_test', 're_test');
    expect(GoogleSheetsDestination::count())->toBe(0);
})->with([403, 404, 500]);

it('validates the selected ID before contacting Google', function ($id) {
    $this->postJson(pickerEndpoint('picker-selection'), [
        'oauth_id' => $this->provider->id,
        'spreadsheet_id' => $id,
    ])->assertUnprocessable()->assertJsonValidationErrors('spreadsheet_id');
    Http::assertNothingSent();
})->with([['../file'], ['https://docs.google.com/spreadsheets/d/id'], [''], [str_repeat('a', 201)], [['id']]]);

it('keeps registered selections scoped to their workspace and Google account', function () {
    GoogleSheetsDestination::create([
        'workspace_id' => $this->workspace->id,
        'oauth_id' => $this->provider->id,
        'spreadsheet_id' => 'picked-spreadsheet',
        'spreadsheet_name' => 'Selected file',
    ]);
    $otherAccount = OAuthProvider::factory()->for($this->user)->create();
    $otherWorkspace = $this->createUserWorkspace($this->user);
    $otherForm = $this->createForm($this->user, $otherWorkspace);

    foreach ([[$this->form, $otherAccount], [$otherForm, $this->provider]] as [$form, $provider]) {
        $this->getJson(pickerEndpoint('destinations', $form) . '?oauth_id=' . $provider->id)
            ->assertOk()->assertJsonPath('spreadsheets', []);
        $this->getJson(route('open.forms.integrations.google-sheets.sheets', [$form, 'picked-spreadsheet'])
            . '?oauth_id=' . $provider->id)->assertUnprocessable()->assertJsonValidationErrors('spreadsheet_id');
        $this->postJson(route('open.forms.integrations.create', $form), [
            'status' => 'active',
            'integration_id' => 'google_sheets',
            'oauth_id' => $provider->id,
            'data' => ['mode' => 'existing', 'spreadsheet_id' => 'picked-spreadsheet'],
        ])->assertUnprocessable()->assertJsonValidationErrors('data.spreadsheet_id');
    }
    Http::assertNothingSent();
});

it('allows workspace colleagues to reuse a verified selection without exposing the owner token', function () {
    $owner = $this->createUser();
    $this->workspace->users()->attach($owner, ['role' => 'admin']);
    $provider = OAuthProvider::factory()->for($owner)->create();
    GoogleSheetsDestination::create([
        'workspace_id' => $this->workspace->id,
        'oauth_id' => $provider->id,
        'spreadsheet_id' => 'owner-picked',
        'spreadsheet_name' => 'Shared destination',
    ]);
    $this->mock(SpreadsheetTabLister::class)->shouldReceive('list')->once()
        ->withArgs(fn ($account, $id) => $account->id === $provider->id && $id === 'owner-picked')
        ->andReturn(['title' => 'Shared destination', 'url' => '', 'sheets' => [['id' => 0, 'name' => 'Responses']]]);

    $this->getJson(route('open.forms.integrations.google-sheets.sheets', [$this->form, 'owner-picked'])
        . '?oauth_id=' . $provider->id)->assertOk()->assertJsonPath('sheets.0.id', 0);
    $this->postJson(route('open.forms.integrations.create', $this->form), [
        'status' => 'active',
        'integration_id' => 'google_sheets',
        'oauth_id' => $provider->id,
        'data' => [
            'mode' => 'existing',
            'spreadsheet_id' => 'owner-picked',
            'sheet_id' => 0,
            'spreadsheet_name' => 'Injected filename',
            'url' => 'https://untrusted.example',
        ],
    ])->assertSuccessful();

    $integration = $this->form->integrations()->sole();
    expect($integration->data->spreadsheet_id)->toBe('owner-picked')
        ->and($integration->data->sheet_id)->toBe(0)
        ->and($integration->data->url ?? null)->toBeNull()
        ->and($integration->data->spreadsheet_name ?? null)->toBeNull();
    Http::assertNothingSent();
});

it('deduplicates registered selections with ready active and deleted integrations without losing form titles', function () {
    foreach (['First form', 'Second form'] as $index => $title) {
        $form = $this->createForm($this->user, $this->workspace, ['title' => $title]);
        $integration = FormIntegration::factory()->for($form)->for($this->provider, 'provider')->create([
            'integration_id' => 'google_sheets',
            'data' => new SpreadsheetData(
                spreadsheet_id: 'picked-spreadsheet',
                spreadsheet_name: 'Older name',
                url: 'https://docs.google.com/spreadsheets/d/picked-spreadsheet/edit',
                columns: [],
                sheet_id: 0,
                sheet_name: 'Sheet1',
                mode: 'new',
            ),
            'updated_at' => now()->subHour(),
        ]);
        if ($index === 1) {
            $integration->delete();
        }
    }
    GoogleSheetsDestination::create([
        'workspace_id' => $this->workspace->id,
        'oauth_id' => $this->provider->id,
        'spreadsheet_id' => 'picked-spreadsheet',
        'spreadsheet_name' => 'Verified name',
    ])->forceFill(['updated_at' => now()->addMinute()])->save();

    $rows = app(SpreadsheetDirectory::class)->availableFor($this->form, $this->provider->id);
    expect($rows)->toHaveCount(1)
        ->and($rows[0]['spreadsheet_name'])->toBe('Verified name')
        ->and($rows[0]['form_titles'])->toBe(['First form', 'Second form']);
});

it('prepares a native-selected existing tab without overwriting its original headers or cells', function (bool $versioned) {
    $this->form->update([
        'language' => 'en',
        'properties' => [['id' => 'new-answer', 'name' => 'New answer', 'type' => 'text']],
    ]);
    $grid = new SheetsGridFake(['Manual status', 'Manual total']);
    $grid->columnCount = 4;
    $grid->rows = [['Approved', 125, '=SUM(B2:B8)', 'Handwritten note']];
    $originalRows = $grid->rows;
    $originalFormats = $grid->formats;
    $extra = [];
    if ($versioned) {
        config([
            'sheets.receipts_enabled' => true, 'sheets.compatible_workers' => true, 'sheets.drive_links_enabled' => true,
            'google_drive.enabled' => true, 'google_drive.delivery_receipts_enabled' => true,
        ]);
        $source = FormIntegration::factory()->for($this->form)->for($this->provider, 'provider')->create([
            'integration_id' => 'google_drive', 'status' => 'active', 'data' => ['root_folder_name' => 'Uploads'],
        ]);
        $extra = ['attachment_link_mode' => 'drive_file', 'drive_integration_id' => $source->id];
        $this->app->instance(SheetsReceiptWriter::class, new class ($grid) extends SheetsReceiptWriter {
            public function __construct(private SheetsGridFake $grid)
            {
            }

            public function client(FormIntegration $integration): SheetsMetadataClient
            {
                return $this->grid;
            }
        });
    }
    Http::fake(['www.googleapis.com/drive/v3/files/*' => Http::response(pickerFile())]);
    $this->postJson(pickerEndpoint('picker-selection'), [
        'oauth_id' => $this->provider->id, 'spreadsheet_id' => 'picked-spreadsheet',
    ])->assertOk();
    $this->postJson(route('open.forms.integrations.create', $this->form), [
        'status' => 'active', 'integration_id' => 'google_sheets', 'oauth_id' => $this->provider->id,
        'data' => ['mode' => 'existing', 'spreadsheet_id' => 'picked-spreadsheet', 'sheet_id' => 472, ...$extra],
    ])->assertOk();
    $integration = $this->form->integrations()->whereIn('integration_id', SheetsProtocol::INTEGRATION_IDS)->sole();
    expect(SheetsProtocol::isV2($integration))->toBe($versioned);

    $snapshot = [
        'spreadsheetId' => 'picked-spreadsheet',
        'spreadsheetUrl' => 'https://docs.google.com/spreadsheets/d/picked-spreadsheet/edit',
        'properties' => ['title' => 'Annual budget'],
        'sheets' => [
            ['properties' => ['sheetId' => 0, 'title' => 'Do not use', 'gridProperties' => ['columnCount' => 26]]],
            ['properties' => ['sheetId' => 472, 'title' => 'Existing records', 'gridProperties' => ['columnCount' => 4]]],
        ],
    ];
    $responses = $versioned ? [$snapshot] : [$snapshot, $snapshot, ['values' => [$grid->headers]], []];
    $transport = new MockHandler(array_map(
        fn (array $body) => new Response(200, ['Content-Type' => 'application/json'], json_encode($body)),
        $responses
    ));
    $requests = new ArrayObject();
    $stack = HandlerStack::create($transport);
    $stack->push(Middleware::history($requests));
    $client = new GoogleClient();
    $client->setHttpClient(new Client(['handler' => $stack]));
    $google = Mockery::mock(Google::class);
    $google->shouldReceive('getClient')->andReturn($client);
    (new SpreadsheetManager($google, $integration))->configure(
        SpreadsheetTarget::fromIntegrationData((array) $integration->data),
        $this->form
    );

    $current = $integration->fresh();
    expect($current->data->spreadsheet_id)->toBe('picked-spreadsheet')
        ->and($current->data->sheet_id)->toBe(472)
        ->and($current->data->setup_status)->toBe('ready')
        ->and($transport->count())->toBe(0);
    $columns = json_decode(json_encode($current->data->columns), true);
    expect(array_slice(array_column($columns, 'name'), 0, 2))->toBe(['Manual status', 'Manual total'])
        ->and($columns[0]['id'])->toBeNull()
        ->and($columns[1]['id'])->toBeNull()
        ->and(array_column($columns, 'id'))->toContain('new-answer');

    if ($versioned) {
        expect($grid->rows)->toBe($originalRows)
            ->and($grid->formats)->toBe($originalFormats)
            ->and(array_slice($grid->headers, 0, 2))->toBe(['Manual status', 'Manual total'])
            ->and($grid->headers[5])->toBe('New answer')
            ->and($current->data->protocol_setup_state)->toBe('ready')
            ->and($grid->removalCount())->toBe(0)
            ->and($grid->appendCount())->toBe(0);
        $writes = collect($grid->batches)->flatten(1)->filter(fn ($request) => isset($request['updateCells']));
        expect($writes)->toHaveCount(2);
        foreach ($writes as $write) {
            expect($write['updateCells']['start']['sheetId'])->toBe(472)
                ->and($write['updateCells']['start']['rowIndex'])->toBe(0)
                ->and($write['updateCells']['start']['columnIndex'])->toBeGreaterThanOrEqual(4)
                ->and($write['updateCells']['fields'])->toBe('userEnteredValue');
        }
    } else {
        $writes = collect($requests)->filter(fn ($entry) => $entry['request']->getMethod() !== 'GET')->values();
        expect($writes)->toHaveCount(1)
            ->and($writes[0]['request']->getUri()->getPath())->toEndWith('/values:batchUpdate');
        $body = json_decode((string) $writes[0]['request']->getBody(), true);
        expect($body['valueInputOption'])->toBe('RAW')
            ->and(array_column($body['data'], 'range'))->toBe(["'Existing records'!C1", "'Existing records'!D1"])
            ->and($body['data'][1]['values'])->toBe([['New answer']]);
    }
})->with(['default writer' => [false], 'receipt protocol' => [true]]);

it('localizes Picker failures in English and Hebrew', function (string $locale) {
    config(['app.locale' => $locale]);
    $this->app->setLocale($locale);
    config(['services.google.picker_api_key' => null]);

    $this->postJson(pickerEndpoint('picker-session'), ['oauth_id' => $this->provider->id])
        ->assertUnprocessable()
        ->assertJsonPath('errors.picker.0', trans('validation.google_sheets.picker_not_configured'));
    expect(trans('validation.google_sheets.picker_not_configured'))->not->toStartWith('validation.');
})->with(['en', 'he']);
