<?php

use App\Models\Integration\FormIntegration;
use App\Service\Forms\FormDefinitionOperations;
use App\Service\Mcp\Auth\McpOperationPolicies;
use App\Service\Mcp\Contracts\OperationRegistry;
use App\Service\Mcp\Runtime\McpReadRegistry;
use App\Service\Mcp\Runtime\McpReadResult;
use App\Service\Mcp\Schemas\OperationSchemaRegistry;
use App\Service\Mcp\Schemas\SafeContractValidator;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Route;
use Tests\Helpers\McpReadRuntime;
use Tests\Mcp\Fixtures\ReadAdapterProbe;
use Tests\Mcp\Fixtures\ReadRuntimeProbe;
use Tests\TestHelpers\McpCommittedDatabase;

uses(McpCommittedDatabase::class);

beforeEach(function () {
    McpReadRuntime::configure();
    $this->reader = $this->createUserOnTier('pro');
    $this->readerWorkspace = $this->createUserWorkspace($this->reader);
    $this->readForm = $this->createForm($this->reader, $this->readerWorkspace, [
        'title' => 'Actual permitted form',
        'properties' => [
            ['id' => 'name', 'type' => 'text', 'name' => 'Public metadata name', 'required' => true, 'hidden' => false, 'prefill' => 'DO-NOT-DISCLOSE-PREFILL'],
            ['id' => 'private', 'type' => 'text', 'name' => 'DO-NOT-DISCLOSE-FIELD', 'required' => false, 'hidden' => true],
            ['id' => 'secret', 'type' => 'text', 'name' => 'DO-NOT-DISCLOSE-SECRET-FIELD', 'secret_input' => true],
            ['id' => 'password', 'type' => 'password', 'name' => 'DO-NOT-DISCLOSE-PASSWORD'],
            ['id' => 'lines', 'type' => 'repeater', 'name' => 'Lines', 'repeater' => [
                'version' => 2,
                'fields' => [
                    ['id' => 'item', 'type' => 'text', 'name' => 'Allowed child'],
                    ['id' => 'hidden', 'type' => 'text', 'name' => 'DO-NOT-DISCLOSE-CHILD'],
                ],
                'removed_fields' => [
                    ['id' => 'old', 'type' => 'text', 'name' => 'Archived child', 'archived' => true],
                ],
            ]],
        ],
        'password' => 'DO-NOT-DISCLOSE-FORM-PASSWORD',
        'custom_code' => 'DO-NOT-DISCLOSE-CUSTOM-CODE',
        'redirect_url' => 'https://do-not-disclose.example.test/',
    ]);
});

function readRuntimeSelection(?array $fields = null, ?array $formIds = null, array $grants = ['forms.metadata.read', 'forms.history.read', 'integrations.read', 'workspaces.read']): array
{
    return [
        'account_grants' => ['context.read'],
        'workspaces' => [[
            'workspace_id' => test()->readerWorkspace->id,
            'grants' => $grants,
            'forms' => $formIds === null && $fields === null ? null : array_map(static fn (int $id) => [
                'form_id' => $id, 'field_ids' => $fields,
            ], $formIds ?? [test()->readForm->id]),
        ]],
    ];
}

function readRuntimeTarget(bool $page = false): stdClass
{
    return (object) [
        'workspace_id' => test()->readerWorkspace->id,
        'form_id' => test()->readForm->id,
        ...($page ? ['limit' => 1, 'cursor' => null] : []),
    ];
}

function readRuntimeProbe(Closure $after): void
{
    $original = app(McpReadRegistry::class)->all()['forms.read']->adapter;
    $probe = new ReadAdapterProbe($original, $after);
    $registry = new McpReadRegistry(app(OperationRegistry::class), app(OperationSchemaRegistry::class), app(SafeContractValidator::class), [$probe]);
    $policies = new McpOperationPolicies();
    foreach ($registry->all() as $binding) {
        $policies->register($binding->operation->id, $binding->policy);
    }
    app()->instance(McpReadRegistry::class, $registry);
    app()->instance(McpOperationPolicies::class, $policies);
}

it('discovers six plan-independent read adapters while the native history capability remains closed', function () {
    $token = McpReadRuntime::token($this->reader, readRuntimeSelection());
    $tools = McpReadRuntime::request($token['access_token'])->assertOk()->json('result.tools');
    $expected = array_map(static fn (string $operation): string => OperationRegistry::application()->get($operation)->plannedTool, [
        'context.current', 'workspaces.read', 'forms.list', 'forms.read', 'forms.fields.inspect', 'integrations.read',
    ]);
    sort($expected, SORT_STRING);
    expect(array_column($tools, 'name'))->toBe($expected)->toHaveCount(6);
    foreach ($tools as $tool) {
        expect($tool['inputSchema']['additionalProperties'])->toBeFalse()
            ->and($tool['annotations']['readOnlyHint'])->toBeTrue()
            ->and($tool['outputSchema']['oneOf'])->toHaveCount(2);
    }
});

it('allows free-plan form metadata without opening the unqualified history capability', function () {
    $user = $this->createUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, ['properties' => [['id' => 'name', 'type' => 'text', 'name' => 'Name']]]);
    $token = McpReadRuntime::token($user, [
        'account_grants' => ['context.read'],
        'workspaces' => [[
            'workspace_id' => $workspace->id, 'grants' => ['forms.metadata.read', 'forms.history.read'], 'forms' => null,
        ]],
    ]);
    McpReadRuntime::call($token['access_token'], 'forms.read', (object) ['workspace_id' => $workspace->id, 'form_id' => $form->id])
        ->assertOk()->assertJsonPath('result.isError', false)->assertJsonPath('result.structuredContent.data.form_id', $form->id);
    McpReadRuntime::call($token['access_token'], 'forms.history.read', (object) [
        'workspace_id' => $workspace->id, 'form_id' => $form->id, 'limit' => 1, 'cursor' => null,
    ])->assertStatus(400)->assertJsonPath('error.code', -32602);
});

it('projects actual form settings and exact persisted revisions without secrets or raw resources', function () {
    $token = McpReadRuntime::token($this->reader, readRuntimeSelection());
    $response = McpReadRuntime::call($token['access_token'], 'forms.read', readRuntimeTarget())
        ->assertOk()->assertJsonPath('result.isError', false)
        ->assertJsonPath('result.structuredContent.data.projection', 'safe_definition_v1')
        ->assertJsonPath('result.structuredContent.data.revision', $this->readForm->fresh()->definition_revision);
    $data = $response->json('result.structuredContent.data');
    expect(array_column($data['fields'], 'field_id'))->toBe(['lines', 'name', 'private'])
        ->and($response->getContent())->not->toContain('DO-NOT-DISCLOSE-PREFILL', 'DO-NOT-DISCLOSE-SECRET-FIELD', 'DO-NOT-DISCLOSE-PASSWORD', 'DO-NOT-DISCLOSE-FORM-PASSWORD', 'DO-NOT-DISCLOSE-CUSTOM-CODE', 'do-not-disclose.example.test')
        ->and($data)->not->toHaveKeys(['properties', 'password', 'custom_code', 'redirect_url', 'submissions_count']);
    $settings = array_column($data['settings'], 'value', 'setting');
    expect($settings['set_branding.transparent_background'])->toBeBool()
        ->and($settings['set_experience.show_progress_bar'])->toBeBool();
});

it('returns explicit limit errors before hydrating oversized eligible stored definitions', function (string $operation) {
    $properties = array_map(static fn (int $id): array => [
        'id' => 'field_'.$id, 'type' => 'text', 'name' => str_repeat("\u{1F600}", 490),
    ], range(1, 150));
    DB::table('forms')->where('id', $this->readForm->id)->update(['properties' => json_encode($properties, JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE)]);
    $token = McpReadRuntime::token($this->reader, readRuntimeSelection());
    $response = McpReadRuntime::call($token['access_token'], $operation, readRuntimeTarget())
        ->assertOk()->assertJsonPath('result.isError', true)
        ->assertJsonPath('result.structuredContent.code', 'limit_exceeded');
    expect($response->getContent())->not->toContain('field_', "\u{1F600}")
        ->and($response->json('result.structuredContent'))->not->toHaveKey('data');
})->with(['forms.read', 'forms.fields.inspect']);

it('does not turn excluded large stored fields or values into a limit or count oracle', function () {
    $properties = $this->readForm->properties;
    $properties[0]['prefill'] = str_repeat('DO-NOT-DISCLOSE', 100000);
    foreach (range(1, 250) as $id) {
        $properties[] = ['id' => 'denied_'.$id, 'type' => 'text', 'name' => str_repeat('DO-NOT-DISCLOSE', 1000)];
    }
    DB::table('forms')->where('id', $this->readForm->id)->update(['properties' => json_encode($properties, JSON_THROW_ON_ERROR)]);
    $token = McpReadRuntime::token($this->reader, readRuntimeSelection(['name']));
    McpReadRuntime::call($token['access_token'], 'forms.fields.inspect', readRuntimeTarget())
        ->assertOk()->assertJsonPath('result.isError', false)
        ->assertJsonCount(1, 'result.structuredContent.data.fields')->assertDontSee('DO-NOT-DISCLOSE', false);
});

it('bounds fields by actual granted IDs including each repeater child and secret exclusion', function (string $operation) {
    $token = McpReadRuntime::token($this->reader, readRuntimeSelection(['name', 'lines', 'lines::item', 'lines::old', 'secret', 'password']));
    $response = McpReadRuntime::call($token['access_token'], $operation, readRuntimeTarget())
        ->assertOk()->assertJsonPath('result.isError', false);
    $fields = $response->json('result.structuredContent.data.fields');
    expect(array_column($fields, 'field_id'))->toBe(['lines', 'name'])
        ->and(array_column($fields[0]['children'], 'field_id'))->toBe(['lines::item', 'lines::old'])
        ->and($fields[0]['children'][1]['provenance'])->toBe('archived_definition')
        ->and($response->getContent())->not->toContain('DO-NOT-DISCLOSE', '"field_id":"secret"', '"field_id":"password"');
})->with(['forms.read', 'forms.fields.inspect']);

it('reads a form consented with an empty field list as the form alone, never as every field', function (string $operation) {
    $token = McpReadRuntime::token($this->reader, readRuntimeSelection([]));
    $response = McpReadRuntime::call($token['access_token'], $operation, readRuntimeTarget())
        ->assertOk()->assertJsonPath('result.isError', false)
        ->assertJsonPath('result.structuredContent.data.fields', []);
    expect($response->getContent())->not->toContain('Public metadata name', 'Allowed child', 'DO-NOT-DISCLOSE');
})->with(['forms.read', 'forms.fields.inspect']);

it('requires explicit parent authorization before a repeater child is projected', function () {
    $token = McpReadRuntime::token($this->reader, readRuntimeSelection(['lines::item']));
    McpReadRuntime::call($token['access_token'], 'forms.fields.inspect', readRuntimeTarget())
        ->assertOk()->assertJsonPath('result.isError', false)->assertJsonPath('result.structuredContent.data.fields', []);
});

it('reads live source field deletion and does not revive removed metadata from consent', function () {
    $this->readForm = $this->createForm($this->reader, $this->readerWorkspace, [
        'visibility' => 'draft',
        'properties' => [
            ['id' => 'name', 'type' => 'text', 'name' => 'Name'],
            ['id' => 'email', 'type' => 'email', 'name' => 'Email'],
        ],
    ]);
    $token = McpReadRuntime::token($this->reader, readRuntimeSelection(['name']));
    McpReadRuntime::call($token['access_token'], 'forms.fields.inspect', readRuntimeTarget())
        ->assertOk()->assertJsonCount(1, 'result.structuredContent.data.fields');
    $definitions = app(FormDefinitionOperations::class);
    $observedRevision = $this->readForm->definition_revision;
    $saved = $definitions->replace($this->reader, $this->readForm, $observedRevision, [
        ...$definitions->editableData($this->readForm),
        'properties' => array_values(array_filter($this->readForm->properties, static fn (array $field): bool => $field['id'] !== 'name')),
    ]);
    expect($saved['status'])->toBe('updated')
        ->and($saved['definition_revision'])->toBe($observedRevision + 1);
    McpReadRuntime::call($token['access_token'], 'forms.fields.inspect', readRuntimeTarget())
        ->assertOk()->assertJsonPath('result.structuredContent.data.fields', []);
});

it('keeps unselected malformed definitions out of the metadata error and count surface', function () {
    $properties = $this->readForm->properties;
    $properties[1]['type'] = 'unsupported-hidden-type';
    $properties[1]['secret_input'] = 'not-a-bool';
    $this->readForm->properties = $properties;
    $this->readForm->save();
    $token = McpReadRuntime::token($this->reader, readRuntimeSelection(['name']));
    McpReadRuntime::call($token['access_token'], 'forms.fields.inspect', readRuntimeTarget())
        ->assertOk()->assertJsonPath('result.isError', false)->assertJsonCount(1, 'result.structuredContent.data.fields');
});

it('keeps excluded secret definitions from influencing metadata errors and counts', function () {
    $properties = $this->readForm->properties;
    $properties[2]['type'] = 'unsupported-secret-type';
    $properties[2]['file_upload'] = 'invalid-but-excluded';
    $properties[3]['file_upload'] = 'invalid-but-excluded';
    $this->readForm->properties = $properties;
    $this->readForm->save();
    $token = McpReadRuntime::token($this->reader, readRuntimeSelection());
    McpReadRuntime::call($token['access_token'], 'forms.fields.inspect', readRuntimeTarget())
        ->assertOk()->assertJsonPath('result.isError', false)
        ->assertJsonCount(3, 'result.structuredContent.data.fields')->assertDontSee('DO-NOT-DISCLOSE-SECRET-FIELD', false);
});

it('does not expose duplicate or malformed denied repeater children through error behavior', function () {
    $properties = $this->readForm->properties;
    $properties[4]['repeater']['fields'][] = ['id' => 'hidden', 'type' => 'unsupported-hidden-type', 'name' => 'DO-NOT-DISCLOSE-DUPLICATE'];
    $this->readForm->properties = $properties;
    $this->readForm->save();
    $token = McpReadRuntime::token($this->reader, readRuntimeSelection(['lines', 'lines::item']));
    McpReadRuntime::call($token['access_token'], 'forms.fields.inspect', readRuntimeTarget())
        ->assertOk()->assertJsonPath('result.isError', false)
        ->assertJsonCount(1, 'result.structuredContent.data.fields')
        ->assertJsonCount(1, 'result.structuredContent.data.fields.0.children')
        ->assertDontSee('DO-NOT-DISCLOSE', false);
});

it('conceals foreign and ungranted form targets identically without cross-workspace fallback', function () {
    $foreignUser = $this->createUser();
    $foreignWorkspace = $this->createUserWorkspace($foreignUser);
    $foreign = $this->createForm($foreignUser, $foreignWorkspace);
    $ungranted = $this->createForm($this->reader, $this->readerWorkspace);
    $token = McpReadRuntime::token($this->reader, readRuntimeSelection(['name']));
    foreach ([
        [$foreignWorkspace->id, $foreign->id],
        [$this->readerWorkspace->id, $foreign->id],
        [$this->readerWorkspace->id, $ungranted->id],
        [$this->readerWorkspace->id, 987654321],
    ] as [$workspace, $form]) {
        McpReadRuntime::call($token['access_token'], 'forms.read', (object) ['workspace_id' => $workspace, 'form_id' => $form])
            ->assertOk()->assertJsonPath('result.isError', true)->assertJsonPath('result.structuredContent.code', 'not_found');
    }
});

it('does not disclose existing version metadata before native history readiness is qualified', function () {
    $this->readForm->versions()->create(['creator_id' => $this->reader->id, 'snapshot' => ['password' => 'DO-NOT-DISCLOSE-HISTORY']]);
    $this->readForm->versions()->create(['creator_id' => null, 'snapshot' => ['title' => 'DO-NOT-DISCLOSE-HISTORY']]);
    $token = McpReadRuntime::token($this->reader, readRuntimeSelection());
    $response = McpReadRuntime::call($token['access_token'], 'forms.history.read', readRuntimeTarget(true))
        ->assertStatus(400)->assertJsonPath('error.code', -32602);
    expect($response->getContent())->not->toContain('DO-NOT-DISCLOSE-HISTORY', 'snapshot', 'password', 'version_id', 'created_at');
});

it('does not expose history counts or timestamps to field-limited consent', function () {
    $this->readForm->versions()->create(['creator_id' => $this->reader->id, 'snapshot' => []]);
    $token = McpReadRuntime::token($this->reader, readRuntimeSelection(['name']));
    $catalog = McpReadRuntime::request($token['access_token'])->assertOk();
    expect(array_column($catalog->json('result.tools'), 'name'))->not->toContain(OperationRegistry::application()->get('forms.history.read')->plannedTool);
    McpReadRuntime::call($token['access_token'], 'forms.history.read', readRuntimeTarget(true))
        ->assertStatus(400)->assertJsonPath('error.code', -32602);
});

it('does not let plan caches enable a closed native capability or disturb unrelated catalogue cursors', function () {
    $token = McpReadRuntime::token($this->reader, readRuntimeSelection());
    McpReadRuntime::call($token['access_token'], 'forms.history.read', readRuntimeTarget(true))
        ->assertStatus(400)->assertJsonPath('error.code', -32602);
    $page = McpReadRuntime::request($token['access_token'], params: ['per_page' => 1])->assertOk();
    $cursor = $page->json('result.nextCursor');
    expect($cursor)->toBeString();
    expect($this->reader->subscriptions()->update(['status' => 'canceled', 'ends_at' => now()->subDay()]))->toBe(1);
    McpReadRuntime::call($token['access_token'], 'forms.history.read', readRuntimeTarget(true))
        ->assertStatus(400)->assertJsonPath('error.code', -32602);
    $catalog = McpReadRuntime::request($token['access_token'])->assertOk();
    expect(array_column($catalog->json('result.tools'), 'name'))->not->toContain(OperationRegistry::application()->get('forms.history.read')->plannedTool);
    McpReadRuntime::request($token['access_token'], params: ['per_page' => 1, 'cursor' => $cursor])
        ->assertOk();
});

it('exposes integration inventory without loading destinations provider credentials or event payloads', function () {
    FormIntegration::withoutEvents(fn () => FormIntegration::create([
        'form_id' => $this->readForm->id, 'integration_id' => 'webhook', 'status' => 'active',
        'data' => ['url' => 'https://DO-NOT-DISCLOSE-HOOK.example.test', 'token' => str_repeat('DO-NOT-DISCLOSE-PROVIDER', 100000)],
        'logic' => ['secret' => 'DO-NOT-DISCLOSE-LOGIC'],
    ]));
    $token = McpReadRuntime::token($this->reader, readRuntimeSelection());
    DB::enableQueryLog();
    $response = McpReadRuntime::call($token['access_token'], 'integrations.read', readRuntimeTarget(true))
        ->assertOk()->assertJsonPath('result.isError', false)
        ->assertJsonPath('result.structuredContent.data.items.0.integration_type', 'webhook');
    $queries = array_column(DB::getQueryLog(), 'query');
    DB::disableQueryLog();
    expect($response->getContent())->not->toContain('DO-NOT-DISCLOSE', 'oauth_id', 'logic', 'provider', 'url')
        ->and(implode("\n", $queries))->not->toContain('oauth_providers', 'form_integrations_events');
    $inventory = array_values(array_filter($queries, static fn (string $query): bool => str_contains($query, 'from "form_integrations"')));
    expect($inventory)->not->toBeEmpty();
    foreach ($inventory as $query) {
        expect($query)->not->toContain('select *', '"data"', '"logic"');
    }
});

it('preserves readonly metadata access while enforcing the existing integration-management role gate', function () {
    $this->readerWorkspace->users()->updateExistingPivot($this->reader->id, ['role' => 'readonly']);
    $token = McpReadRuntime::token($this->reader, readRuntimeSelection());
    McpReadRuntime::call($token['access_token'], 'forms.fields.inspect', readRuntimeTarget())
        ->assertOk()->assertJsonPath('result.isError', false);
    McpReadRuntime::call($token['access_token'], 'integrations.read', readRuntimeTarget(true))
        ->assertOk()->assertJsonPath('result.isError', true)->assertJsonPath('result.structuredContent.code', 'forbidden');
    $catalog = McpReadRuntime::request($token['access_token'])->assertOk();
    expect(array_column($catalog->json('result.tools'), 'name'))->not->toContain(OperationRegistry::application()->get('integrations.read')->plannedTool);
});

it('uses original hash-bound JSON arguments despite a mutated Laravel input bag', function () {
    $token = McpReadRuntime::token($this->reader, readRuntimeSelection());
    app()->instance(ReadRuntimeProbe::class, new ReadRuntimeProbe(function ($request) {
        $request->json()->set('params', ['name' => 'formy_get_form', 'arguments' => ['workspace_id' => 987654321, 'form_id' => 987654321]]);
    }));
    Route::getRoutes()->getByName('mcp.resource')->middleware(ReadRuntimeProbe::class);
    McpReadRuntime::call($token['access_token'], 'forms.read', readRuntimeTarget())
        ->assertOk()->assertJsonPath('result.isError', false)->assertJsonPath('result.structuredContent.data.form_id', $this->readForm->id);
});

it('keeps post-guard consent and role revocation in the real HTTP challenge channel', function (string $change) {
    $token = McpReadRuntime::token($this->reader, readRuntimeSelection());
    $workspace = $this->readerWorkspace;
    $user = $this->reader;
    app()->instance(ReadRuntimeProbe::class, new ReadRuntimeProbe(static function () use ($change, $token, $workspace, $user): void {
        if ($change === 'consent') {
            app(App\Service\Mcp\Auth\McpRevocationService::class)->connection($token['connection_id']);
        } else {
            $workspace->users()->updateExistingPivot($user->id, ['role' => 'readonly']);
        }
    }));
    Route::getRoutes()->getByName('mcp.resource')->middleware(ReadRuntimeProbe::class);
    $response = McpReadRuntime::call($token['access_token'], 'forms.read', readRuntimeTarget())
        ->assertUnauthorized()->assertJsonPath('error', 'invalid_token');
    expect($response->headers->get('WWW-Authenticate'))->toContain('resource_metadata=', '/.well-known/oauth-protected-resource/mcp')
        ->and($response->headers->get('Cache-Control'))->toContain('no-store')
        ->and($response->json())->not->toHaveKeys(['result', 'structuredContent', 'data']);
})->with(['consent', 'role']);

it('preserves a credential failure raised inside real SDK tool dispatch instead of converting it to a tool error', function () {
    $token = McpReadRuntime::token($this->reader, readRuntimeSelection());
    readRuntimeProbe(static function (McpReadResult $result) use ($token): McpReadResult {
        app(App\Service\Mcp\Auth\McpRevocationService::class)->connection($token['connection_id']);

        return $result;
    });
    $response = McpReadRuntime::call($token['access_token'], 'forms.read', readRuntimeTarget())
        ->assertUnauthorized()->assertJsonPath('error', 'invalid_token');
    expect($response->headers->get('WWW-Authenticate'))->toContain('resource_metadata=')
        ->and($response->json())->not->toHaveKeys(['result', 'data', 'structuredContent']);
});

it('fails closed on output violations and unexpected failures without raw telemetry', function (string $failure) {
    $token = McpReadRuntime::token($this->reader, readRuntimeSelection());
    readRuntimeProbe(static function (McpReadResult $result) use ($failure): McpReadResult {
        if ($failure === 'exception') {
            throw new RuntimeException('DO-NOT-DISCLOSE-OUTPUT: private query binding');
        }
        $result->data->provider_secret = 'DO-NOT-DISCLOSE-OUTPUT';

        return $result;
    });
    $logger = Mockery::mock(Psr\Log\LoggerInterface::class);
    $logger->shouldReceive('error')->once()->with('MCP request failed.', Mockery::on(static function (array $record): bool {
        expect(array_keys($record))->toBe(['mcp'])
            ->and($record['mcp'])->toBeInstanceOf(\App\Service\Mcp\Http\McpLogEvent::class);
        $record = $record['mcp']->jsonSerialize();
        expect(array_keys($record))->toBe(['error_reference', 'endpoint', 'exception_type', 'source', 'line', 'http_status'])
            ->and(json_encode($record, JSON_THROW_ON_ERROR))->not->toContain('DO-NOT-DISCLOSE-OUTPUT', 'private query binding')
            ->and($record['endpoint'])->toBe('resource');

        return true;
    }));
    Log::shouldReceive('channel')->once()->with('exceptions')->andReturn($logger);
    $response = McpReadRuntime::call($token['access_token'], 'forms.read', readRuntimeTarget())
        ->assertStatus(500)->assertJsonPath('error.code', -32603)->assertDontSee('DO-NOT-DISCLOSE-OUTPUT', false);
    expect($response->headers->get('Cache-Control'))->toContain('no-store');
})->with(['output', 'exception']);

it('freezes the exact eligible form collection and never expands a field-bounded consent', function () {
    $this->createForm($this->reader, $this->readerWorkspace, ['title' => 'DO-NOT-DISCLOSE-UNGRANTED']);
    $allowed = $this->createForm($this->reader, $this->readerWorkspace, [
        'title' => 'Second permitted form',
        'properties' => [['id' => 'name', 'type' => 'text', 'name' => 'Name']],
    ]);
    $token = McpReadRuntime::token($this->reader, readRuntimeSelection(['name'], [$this->readForm->id, $allowed->id]));
    $arguments = (object) ['workspace_id' => $this->readerWorkspace->id, 'limit' => 1, 'cursor' => null];
    $first = McpReadRuntime::call($token['access_token'], 'forms.list', $arguments)
        ->assertOk()->assertJsonPath('result.isError', false)
        ->assertJsonPath('result.structuredContent.data.items.0.form_id', $this->readForm->id)
        ->assertDontSee('DO-NOT-DISCLOSE-UNGRANTED', false);
    $arguments->cursor = $first->json('result.structuredContent.data.next_cursor');
    expect($arguments->cursor)->toBeString();
    $second = McpReadRuntime::call($token['access_token'], 'forms.list', $arguments)
        ->assertOk()->assertJsonPath('result.isError', false)
        ->assertJsonPath('result.structuredContent.data.items.0.form_id', $allowed->id)
        ->assertJsonPath('result.structuredContent.data.next_cursor', null)
        ->assertDontSee('DO-NOT-DISCLOSE-UNGRANTED', false);
    expect(array_keys($second->json('result.structuredContent.data')))->toBe(['items', 'next_cursor']);
});

it('returns truthful empty frozen pages after scoped forms are removed instead of querying other forms', function () {
    $this->createForm($this->reader, $this->readerWorkspace, ['title' => 'DO-NOT-DISCLOSE-UNGRANTED']);
    $token = McpReadRuntime::token($this->reader, readRuntimeSelection(['name']));
    $this->readForm->delete();
    McpReadRuntime::call($token['access_token'], 'forms.list', (object) [
        'workspace_id' => $this->readerWorkspace->id, 'limit' => 1, 'cursor' => null,
    ])->assertOk()->assertJsonPath('result.isError', false)
        ->assertJsonPath('result.structuredContent.data.items', [])
        ->assertJsonPath('result.structuredContent.data.next_cursor', null)
        ->assertDontSee('DO-NOT-DISCLOSE-UNGRANTED', false);
});

it('permits only selected workspace navigation metadata under form-limited grants', function () {
    $token = McpReadRuntime::token($this->reader, readRuntimeSelection(['name']));
    McpReadRuntime::call($token['access_token'], 'workspaces.read', (object) ['limit' => 1, 'cursor' => null])
        ->assertOk()->assertJsonPath('result.isError', false)
        ->assertJsonPath('result.structuredContent.data.items.0.workspace_id', $this->readerWorkspace->id);
    McpReadRuntime::call($token['access_token'], 'workspaces.create')
        ->assertBadRequest()->assertJsonPath('error.code', -32602);
});
