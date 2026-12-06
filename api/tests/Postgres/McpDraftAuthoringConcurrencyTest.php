<?php

namespace Tests\Postgres;

use App\Models\AdminAlert;
use App\Models\AdminAlertDelivery;
use App\Models\Forms\Form;
use App\Models\Forms\FormVersion;
use App\Models\Mcp\McpOperation;
use App\Models\User;
use App\Models\Workspace;
use App\Service\Admin\AdminAlertNotification;
use App\Service\Admin\AdminSubscriptionService;
use App\Service\Auth\UserAuthorizationLock;
use App\Service\Forms\FormDefinitionOperations;
use App\Service\Mcp\Auth\McpAuthorizationService;
use App\Service\Mcp\Auth\McpCredentialReference;
use App\Service\Mcp\Auth\McpRevocationService;
use App\Service\Mcp\Auth\McpTokenService;
use App\Service\Mcp\Operations\OperationLedger;
use App\Service\Mcp\Operations\StoredOperation;
use App\Service\Mcp\Schemas\JsonValue;
use App\Service\Plans\EntitlementProfile;
use App\Service\Plans\NativeEntitlementCapabilities;
use App\Service\Plans\NativeEntitlementChanges;
use Illuminate\Contracts\Http\Kernel;
use Illuminate\Foundation\Application;
use Illuminate\Foundation\Bootstrap\HandleExceptions;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Str;
use Nyholm\Psr7\ServerRequest;
use PDO;
use PHPUnit\Framework\TestCase;
use PHPUnit\Framework\Attributes\DataProvider;
use Symfony\Component\Process\InputStream;
use Symfony\Component\Process\Process;
use Tests\Helpers\McpAuthoring;
use Tests\Helpers\McpDraftLogic;
use Tests\Helpers\McpDraftOptions;
use Tests\Helpers\McpOAuth;
use Tests\Helpers\McpPostgresHarness;
use Tests\Helpers\McpWorkerOutput;
use Tests\Helpers\NativeEntitlementPostgresTestCase;

final class McpDraftAuthoringConcurrencyTest extends TestCase
{
    private Application $app;

    private array $workers = [];

    protected function setUp(): void
    {
        parent::setUp();
        if (! getenv('MCP_TEST_PG_DATABASE')) {
            $this->markTestSkipped('Use the isolated authoring PostgreSQL runner.');
        }
        $this->app = McpPostgresHarness::boot();
        NativeEntitlementPostgresTestCase::nativeEvents();
        McpAuthoring::configure();
        config(['mcp.formy.oauth.registration_profiles.synthetic-web.max_clients' => 100]);
        $this->assertSame('pgsql', DB::connection()->getPdo()->getAttribute(PDO::ATTR_DRIVER_NAME));
        $this->assertSame(getenv('MCP_TEST_PG_DATABASE'), DB::selectOne('SELECT current_database() AS name')->name);
        if (! Schema::hasTable('mcp_authoring_test_sends')) {
            Schema::create('mcp_authoring_test_sends', function ($table): void {
                $table->id();
                $table->uuid('delivery_id');
            });
        }
    }

    protected function tearDown(): void
    {
        try {
            foreach ($this->workers as $worker) {
                if ($worker['process']->isRunning()) {
                    $worker['process']->stop(0.2);
                }
            }
            if (isset($this->app)) {
                while (DB::transactionLevel() > 0) {
                    DB::rollBack();
                }
                DB::disconnect();
                $this->app->flush();
                HandleExceptions::flushState($this);
            }
        } finally {
            parent::tearDown();
        }
    }

    public function test_duplicate_native_draft_requests_change_one_revision_and_one_history_record(): void
    {
        $fixture = $this->fixture();
        $history = FormVersion::where('form_id', $fixture['form']->id)->count();
        DB::beginTransaction();
        User::whereKey($fixture['user']->id)->lockForUpdate()->firstOrFail();
        $workers = $this->workers(array_fill(0, 3, ['start', $this->body($fixture)]));
        $this->blocked($workers);
        DB::commit();
        $results = $this->results($workers);
        $this->assertCount(1, array_unique(array_map(fn ($row) => $row['result']['receipt']['operation_id'], $results)));
        $this->assertSame(1, McpOperation::where('user_id', $fixture['user']->id)->count());
        $this->assertSame($fixture['form']->definition_revision + 1, $fixture['form']->fresh()->definition_revision);
        $this->assertSame($history + 1, FormVersion::where('form_id', $fixture['form']->id)->count());
    }

    public function test_changed_duplicate_payload_conflicts_without_a_second_native_write(): void
    {
        $fixture = $this->fixture();
        $first = $this->body($fixture);
        $second = $first;
        $second['arguments']['changes'][0]['patch']['name'] = 'Different requested label';
        DB::beginTransaction();
        User::whereKey($fixture['user']->id)->lockForUpdate()->firstOrFail();
        $workers = $this->workers([['start', $first], ['start', $second]]);
        $this->blocked($workers);
        DB::commit();
        $results = $this->results($workers);
        $this->assertSame(['idempotency_conflict'], array_values(array_column($results, 'error')));
        $this->assertSame($fixture['form']->definition_revision + 1, $fixture['form']->fresh()->definition_revision);
    }

    public function test_competing_revision_bound_requests_never_refresh_to_the_latest_definition(): void
    {
        $fixture = $this->fixture();
        $first = $this->body($fixture);
        $second = $this->body($fixture);
        $second['arguments']['idempotency_key'] = (string) Str::uuid();
        DB::beginTransaction();
        User::whereKey($fixture['user']->id)->lockForUpdate()->firstOrFail();
        $workers = $this->workers([['start', $first], ['start', $second]]);
        $this->blocked($workers);
        DB::commit();
        $results = $this->results($workers);
        $this->assertSame(['stale_proposal'], array_values(array_column($results, 'error')));
        $this->assertSame(1, McpOperation::where('user_id', $fixture['user']->id)->count());
    }

    public function test_real_native_writer_winning_target_locks_makes_the_waiting_operation_stale(): void
    {
        $fixture = $this->fixture();
        DB::beginTransaction();
        app(UserAuthorizationLock::class)->acquire($fixture['user']->id);
        Workspace::whereKey($fixture['form']->workspace_id)->lockForUpdate()->firstOrFail();
        Form::whereKey($fixture['form']->id)->lockForUpdate()->firstOrFail();
        $workers = $this->workers([['start', $this->body($fixture)]]);
        $this->blocked($workers);
        $definitions = app(FormDefinitionOperations::class);
        $data = $definitions->editableData($fixture['form']);
        $data['properties'][0]['name'] = 'Canonical native winner';
        $definitions->replace($fixture['user'], $fixture['form'], $fixture['form']->definition_revision, $data);
        DB::commit();
        $this->assertSame('stale_proposal', $this->results($workers)[0]['error']);
        $this->assertSame('Canonical native winner', $fixture['form']->fresh()->properties[0]['name']);
        $this->assertSame(0, McpOperation::where('user_id', $fixture['user']->id)->count());
    }

    public function test_real_handler_double_approval_consumes_once_and_commits_one_native_revision(): void
    {
        $fixture = $this->fixture();
        $payload = $this->body($fixture);
        $payload['arguments']['changes'][0]['patch'] = ['help' => 'Read https://example.test/terms'];
        $arguments = json_decode(json_encode($payload['arguments'], JSON_THROW_ON_ERROR), false, 32, JSON_THROW_ON_ERROR);
        $started = app(OperationLedger::class)->startDurable($fixture['context'], 'forms.fields.draft', $arguments, $arguments->idempotency_key);
        $decision = $this->decision($fixture, $started);
        DB::beginTransaction();
        User::whereKey($fixture['user']->id)->lockForUpdate()->firstOrFail();
        $workers = $this->workers(array_fill(0, 2, ['decision', $decision]));
        $this->blocked($workers);
        DB::commit();
        $responses = array_column($this->results($workers), 'result');
        $statuses = array_column($responses, 'status');
        sort($statuses);
        $this->assertSame([200, 409], $statuses);
        $operation = McpOperation::findOrFail($started->receipt->operation_id);
        $this->assertSame('succeeded', $operation->state);
        $this->assertNotNull($operation->approval->consumed_at);
        $this->assertSame(0, $operation->effects()->count());
        $this->assertSame($fixture['form']->definition_revision + 1, $fixture['form']->fresh()->definition_revision);
    }

    public function test_vetoed_native_save_rolls_back_real_handler_approval_and_history(): void
    {
        $fixture = $this->fixture();
        $payload = $this->body($fixture);
        $payload['arguments']['changes'][0]['patch'] = ['help' => 'Read https://example.test/terms'];
        $arguments = json_decode(json_encode($payload['arguments'], JSON_THROW_ON_ERROR), false, 32, JSON_THROW_ON_ERROR);
        $started = app(OperationLedger::class)->startDurable($fixture['context'], 'forms.fields.draft', $arguments, $arguments->idempotency_key);
        $decision = $this->decision($fixture, $started);
        $decision['form_id'] = $fixture['form']->id;
        $before = $fixture['form']->fresh()->getAttributes();
        $history = FormVersion::where('form_id', $fixture['form']->id)->count();
        $response = $this->results($this->workers([['vetoed-decision', $decision]]))[0]['result'];

        $this->assertSame(1, $response['vetoed']);
        $this->assertSame($before, $fixture['form']->fresh()->getAttributes());
        $this->assertSame(500, $response['status']);
        $this->assertTrue(Str::isUuid($response['body']['error_reference']));
        $this->assertSame([
            'error' => 'server_error',
            'error_description' => 'Internal server error.',
            'error_reference' => $response['body']['error_reference'],
        ], $response['body']);
        $operation = McpOperation::findOrFail($started->receipt->operation_id);
        $this->assertNull($operation->committed_at);
        $this->assertNull($operation->approval->consumed_at);
        $this->assertFalse($operation->executionGrant()->exists());
        $this->assertSame(0, $operation->effects()->count());
        $this->assertSame($history, FormVersion::where('form_id', $fixture['form']->id)->count());

        $retried = $this->results($this->workers([['decision', $decision]]))[0]['result'];
        $this->assertSame(200, $retried['status']);
        $this->assertSame('succeeded', $retried['body']['state']);
        $operation->refresh();
        $this->assertNotNull($operation->committed_at);
        $this->assertNotNull($operation->approval->consumed_at);
        $this->assertSame($fixture['form']->definition_revision + 1, $fixture['form']->fresh()->definition_revision);
        $this->assertSame($history + 1, FormVersion::where('form_id', $fixture['form']->id)->count());
    }

    public function test_revocation_before_serialized_native_admission_prevents_a_write(): void
    {
        $fixture = $this->fixture();
        DB::beginTransaction();
        User::whereKey($fixture['user']->id)->lockForUpdate()->firstOrFail();
        $workers = $this->workers([['start', $this->body($fixture)]]);
        $this->blocked($workers);
        app(McpRevocationService::class)->connection($fixture['context']->identifiers()['connection_id']);
        DB::commit();
        $this->assertSame('invalid_token', $this->results($workers)[0]['error']);
        $this->assertSame($fixture['form']->definition_revision, $fixture['form']->fresh()->definition_revision);
        $this->assertSame(0, McpOperation::where('user_id', $fixture['user']->id)->count());
    }

    public function test_native_edit_before_serialized_result_read_preserves_the_exact_historical_receipt(): void
    {
        $fixture = $this->fixture();
        $body = $this->body($fixture);
        $arguments = json_decode(json_encode($body['arguments'], JSON_THROW_ON_ERROR), false, 32, JSON_THROW_ON_ERROR);
        $ledger = app(OperationLedger::class);
        $started = $ledger->startDurable($fixture['context'], 'forms.fields.draft', $arguments, $arguments->idempotency_key);
        $recorded = $ledger->result($fixture['context'], $started->receipt->operation_id)->result;
        $history = FormVersion::where('form_id', $fixture['form']->id)->count();
        DB::beginTransaction();
        app(UserAuthorizationLock::class)->acquire($fixture['user']->id);
        Workspace::whereKey($fixture['form']->workspace_id)->lockForUpdate()->firstOrFail();
        $current = Form::whereKey($fixture['form']->id)->lockForUpdate()->firstOrFail();
        $workers = $this->workers([['result', [
            'reference' => $body['reference'], 'operation_id' => $started->receipt->operation_id,
        ]]]);
        $this->blocked($workers);
        $definitions = app(FormDefinitionOperations::class);
        $data = $definitions->editableData($current);
        $data['properties'][0]['name'] = 'Later native edit';
        $definitions->replace($fixture['user'], $current, $current->definition_revision, $data);
        DB::commit();

        $response = $this->results($workers)[0]['result'];
        $this->assertSame(
            json_encode($recorded, JSON_THROW_ON_ERROR),
            json_encode($response['result'], JSON_THROW_ON_ERROR),
        );
        $this->assertSame($recorded->data->revision + 1, $fixture['form']->fresh()->definition_revision);
        $this->assertSame('Later native edit', $fixture['form']->fresh()->properties[0]['name']);
        $this->assertSame($history + 1, FormVersion::where('form_id', $fixture['form']->id)->count());
        $this->assertSame(1, McpOperation::where('user_id', $fixture['user']->id)->count());
    }

    public function test_identifier_discovery_remains_lock_free_while_the_real_form_is_locked_elsewhere(): void
    {
        $fixture = $this->fixture();
        $history = FormVersion::where('form_id', $fixture['form']->id)->count();
        DB::beginTransaction();
        Form::whereKey($fixture['form']->id)->lockForUpdate()->firstOrFail();
        $workers = $this->workers([['discover', $this->body($fixture)]]);
        $response = $this->results($workers)[0]['result'];

        $this->assertSame(1, DB::transactionLevel());
        $this->assertSame('form_definition.full', $response['profile']);
        $this->assertSame([$fixture['form']->workspace_id], $response['workspace_ids']);
        $this->assertSame([$fixture['form']->id => $fixture['form']->workspace_id], $response['form_workspaces']);
        $this->assertSame($history, FormVersion::where('form_id', $fixture['form']->id)->count());
        $this->assertSame(0, McpOperation::where('user_id', $fixture['user']->id)->count());
        DB::rollBack();
    }

    public function test_revocation_before_serialized_result_read_denies_content_without_undoing_the_write(): void
    {
        $fixture = $this->fixture();
        $body = $this->body($fixture);
        $arguments = json_decode(json_encode($body['arguments'], JSON_THROW_ON_ERROR), false, 32, JSON_THROW_ON_ERROR);
        $started = app(OperationLedger::class)->startDurable($fixture['context'], 'forms.fields.draft', $arguments, $arguments->idempotency_key);
        $saved = $fixture['form']->fresh()->getAttributes();
        $history = FormVersion::where('form_id', $fixture['form']->id)->count();
        DB::beginTransaction();
        app(UserAuthorizationLock::class)->acquire($fixture['user']->id);
        $workers = $this->workers([['result', [
            'reference' => $body['reference'], 'operation_id' => $started->receipt->operation_id,
        ]]]);
        $this->blocked($workers);
        app(McpRevocationService::class)->connection($fixture['context']->identifiers()['connection_id']);
        DB::commit();

        $response = $this->results($workers)[0];
        $this->assertSame('invalid_token', $response['error']);
        $this->assertArrayNotHasKey('result', $response);
        $this->assertSame($saved, $fixture['form']->fresh()->getAttributes());
        $this->assertSame($history, FormVersion::where('form_id', $fixture['form']->id)->count());
        $this->assertSame('succeeded', McpOperation::findOrFail($started->receipt->operation_id)->state);
    }

    public function test_native_notification_intent_uniqueness_and_attempt_claim_survive_process_races(): void
    {
        $alert = AdminAlert::create([
            'type' => AdminAlert::TYPE_SPAM_FORM, 'severity' => AdminAlert::SEVERITY_CRITICAL,
            'title' => 'Synthetic operator alert', 'reason' => 'Synthetic qualification only',
        ]);
        DB::beginTransaction();
        app(AdminAlertNotification::class)->enqueue($alert);
        $workers = $this->workers([['alert-intent', ['alert_id' => $alert->id]]]);
        $this->blocked($workers);
        DB::commit();
        $this->results($workers);
        $this->assertSame(1, AdminAlertDelivery::where('alert_id', $alert->id)->count());
        $delivery = AdminAlertDelivery::where('alert_id', $alert->id)->sole();
        DB::beginTransaction();
        AdminAlertDelivery::whereKey($delivery->id)->lockForUpdate()->firstOrFail();
        $workers = $this->workers(array_fill(0, 2, ['alert-send', ['delivery_id' => $delivery->id]]));
        $this->blocked($workers);
        DB::commit();
        $this->results($workers);
        $this->assertSame('accepted', $delivery->fresh()->state);
        $this->assertSame(1, DB::table('mcp_authoring_test_sends')->where('delivery_id', $delivery->id)->count());
        $alert->delete();
        $this->assertNull($delivery->fresh()->alert_id);
        $workers = $this->workers([['alert-send', ['delivery_id' => $delivery->id]]]);
        $this->results($workers);
        $this->assertSame(1, DB::table('mcp_authoring_test_sends')->where('delivery_id', $delivery->id)->count());
    }

    #[DataProvider('projectedRootRaces')]
    public function test_real_projected_admission_and_replay_hold_owner_and_global_roots_until_commit(string $mode, string $root): void
    {
        $fixture = $this->fixture();
        $owner = User::factory()->create();
        $workspace = Workspace::findOrFail($fixture['form']->workspace_id);
        $workspace->users()->attach($owner, ['role' => 'admin']);
        app(AdminSubscriptionService::class)->grantTier($owner, 'pro', 30);
        $unrelated = User::factory()->create();
        $body = $this->body($fixture);
        $history = FormVersion::where('form_id', $fixture['form']->id)->count();
        $first = $mode === 'new' ? null : $this->results($this->workers([['start', $body]]))[0]['result'];
        $holder = $this->workers([$mode === 'result' ? ['held-result', [
            'reference' => $body['reference'], 'operation_id' => $first['receipt']['operation_id'], 'form_id' => $fixture['form']->id,
        ]] : ['held-start', $body]])[0];
        $this->holding($holder);
        $writers = $this->workers([[$root.'-entitlement', ['user_id' => $root === 'owner' ? $owner->id : $unrelated->id]]]);
        $this->blocked($writers);
        $this->assertSame($first === null ? 0 : 1, McpOperation::where('user_id', $fixture['user']->id)->count());
        $this->assertSame($fixture['form']->definition_revision + ($first === null ? 0 : 1), $fixture['form']->fresh()->definition_revision);
        $this->release($holder);
        $outcome = $this->results([$holder])[0]['result'];
        $this->results($writers);

        $operation = McpOperation::findOrFail($outcome['receipt']['operation_id']);
        $this->assertSame('succeeded', $outcome['receipt']['state']);
        $this->assertSame($fixture['form']->definition_revision + 1, $outcome['result']['data']['revision']);
        $this->assertSame($history + 1, FormVersion::where('form_id', $fixture['form']->id)->count());
        $this->assertSame(1, $operation->execution_authority_version);
        $this->assertNotNull($operation->executionGrant);
        $this->assertSame(0, $operation->effects()->count());
        $this->assertSame(EntitlementProfile::FormDefinition, app(StoredOperation::class)->proposal($operation)->entitlementWitness->profile);
        if ($first !== null) {
            $canonical = static fn (array $value): string => JsonValue::canonical(json_decode(json_encode($value, JsonValue::FLAGS), false, 32, JSON_THROW_ON_ERROR));
            $this->assertSame($canonical($first['receipt']), $canonical($outcome['receipt']));
            $this->assertSame($canonical($first['result']), $canonical($outcome['result']));
        }
        $reads = $this->results($this->workers([
            ['result', ['reference' => $body['reference'], 'operation_id' => $operation->id]],
            ['status', ['reference' => $body['reference'], 'operation_id' => $operation->id]],
        ]));
        $this->assertSame('stale_proposal', $reads[0]['error']);
        $this->assertSame('succeeded', $reads[1]['result']['state']);
        $this->assertArrayNotHasKey('result', $reads[1]['result']);
        $this->assertSame($history + 1, FormVersion::where('form_id', $fixture['form']->id)->count());
        foreach (EntitlementProfile::cases() as $profile) {
            $this->assertFalse(app(NativeEntitlementCapabilities::class)->supports($profile));
        }
    }

    public static function projectedRootRaces(): array
    {
        return [
            'new admission versus owner' => ['new', 'owner'],
            'new admission versus global' => ['new', 'global'],
            'retained replay versus owner' => ['replay', 'owner'],
            'retained replay versus global' => ['replay', 'global'],
            'retained result versus owner' => ['result', 'owner'],
            'retained result versus global' => ['result', 'global'],
        ];
    }

    public function test_real_owner_writer_winning_before_browser_approval_makes_the_frozen_native_proposal_stale(): void
    {
        $fixture = $this->fixture();
        $owner = User::factory()->create();
        Workspace::findOrFail($fixture['form']->workspace_id)->users()->attach($owner, ['role' => 'admin']);
        $body = $this->body($fixture);
        $body['arguments']['changes'][0]['patch'] = ['help' => 'Read https://example.test/terms'];
        $arguments = json_decode(json_encode($body['arguments'], JSON_THROW_ON_ERROR), false, 32, JSON_THROW_ON_ERROR);
        $started = app(OperationLedger::class)->startDurable($fixture['context'], 'forms.fields.draft', $arguments, $arguments->idempotency_key);
        $decision = $this->decision($fixture, $started);
        $operation = McpOperation::findOrFail($started->receipt->operation_id);
        $hash = $operation->proposal_hash;
        $history = FormVersion::where('form_id', $fixture['form']->id)->count();
        $workers = app(NativeEntitlementChanges::class)->run([$owner->id], [], function () use ($owner, $decision) {
            $workers = $this->workers([['decision', $decision]]);
            $this->blocked($workers);
            app(AdminSubscriptionService::class)->grantTier($owner, 'pro', 30);

            return $workers;
        });
        $response = $this->results($workers)[0]['result'];
        $this->assertSame(409, $response['status']);
        $this->assertSame('stale_proposal', $response['body']['error']);
        $this->assertSame('stale', $operation->fresh()->state);
        $this->assertSame($hash, $operation->fresh()->proposal_hash);
        $this->assertNull($operation->fresh()->committed_at);
        $this->assertNull($operation->approval->consumed_at);
        $this->assertFalse($operation->executionGrant()->exists());
        $this->assertSame($fixture['form']->definition_revision, $fixture['form']->fresh()->definition_revision);
        $this->assertSame($history, FormVersion::where('form_id', $fixture['form']->id)->count());
    }

    #[DataProvider('nativeDraftCommands')]
    public function test_each_actual_native_draft_consumer_commits_and_replays_its_rooted_v1_result(string $id, array $changes): void
    {
        $fixture = $this->fixture([
            ['id' => 'amount', 'name' => 'Amount', 'type' => 'number'],
            ['id' => 'total', 'name' => 'Total', 'type' => 'computed', 'formula' => '{amount} * 2'],
            ['id' => 'name', 'name' => 'Name', 'type' => 'text', 'logic' => [
                'conditions' => ['operatorIdentifier' => 'and', 'children' => [[
                    'identifier' => 'amount',
                    'value' => ['property_meta' => ['id' => 'amount', 'type' => 'number'], 'operator' => 'greater_than', 'value' => 10],
                ]]],
                'actions' => ['show-block'],
            ]],
        ]);
        $history = FormVersion::where('form_id', $fixture['form']->id)->count();
        $arguments = $this->body($fixture)['arguments'];
        unset($arguments['changes']);
        $arguments = json_decode(json_encode([...$arguments, ...$changes], JSON_THROW_ON_ERROR), false, 32, JSON_THROW_ON_ERROR);
        $ledger = app(OperationLedger::class);
        $first = $ledger->startDurableProjected($fixture['context'], $id, $arguments, $arguments->idempotency_key);
        $this->assertSame('succeeded', $first->receipt->state);
        $this->assertSame('saved', $first->result->state);
        $this->assertSame($id, $first->result->operation);
        $this->assertSame($arguments->expected_revision + 1, $first->result->data->revision);
        $this->assertSame($history + 1, FormVersion::where('form_id', $fixture['form']->id)->count());
        $operation = McpOperation::findOrFail($first->receipt->operation_id);
        $this->assertSame(1, $operation->execution_authority_version);
        $this->assertNotNull($operation->executionGrant);
        $this->assertSame(EntitlementProfile::FormDefinition, app(StoredOperation::class)->proposal($operation)->entitlementWitness->profile);
        $again = $ledger->startDurableProjected($fixture['context'], $id, $arguments, $arguments->idempotency_key);
        $this->assertSame(JsonValue::canonical($first->result), JsonValue::canonical($again->result));
        $this->assertSame($first->receipt->operation_id, $again->receipt->operation_id);
        $this->assertSame($history + 1, FormVersion::where('form_id', $fixture['form']->id)->count());
        $this->assertSame(0, $operation->effects()->count());
    }

    public static function nativeDraftCommands(): array
    {
        return [
            ['forms.fields.draft', ['changes' => [['kind' => 'update', 'field_id' => 'name', 'patch' => ['name' => 'Recorded name']]]]],
            ['forms.settings.draft', ['changes' => [['setting' => 'set_experience.submit_button_text', 'value' => 'Send now']]]],
            ['forms.calculations.draft', ['changes' => [['field_id' => 'total', 'formula' => '{amount} * 3']]]],
            ['forms.logic.draft', ['field_ids' => ['name']]],
            ['forms.logic.draft', ['field_ids' => ['name'], 'logic' => McpDraftLogic::rule()]],
        ];
    }

    public function test_duplicate_logic_assignments_serialize_one_native_batch_revision_and_immutable_receipt(): void
    {
        $fixture = $this->fixture([
            ['id' => 'amount', 'type' => 'number', 'name' => 'Amount'],
            ['id' => 'name', 'type' => 'text', 'name' => 'Target'],
        ]);
        $body = $this->body($fixture);
        unset($body['arguments']['changes']);
        $body['arguments'] += ['field_ids' => ['name'], 'logic' => McpDraftLogic::rule()];
        $history = FormVersion::where('form_id', $fixture['form']->id)->count();
        DB::beginTransaction();
        User::whereKey($fixture['user']->id)->lockForUpdate()->firstOrFail();
        $workers = $this->workers(array_fill(0, 3, ['logic-start', $body]));
        $this->blocked($workers);
        DB::commit();
        $results = $this->results($workers);
        $this->assertSame([], array_column($results, 'error'));
        $this->assertCount(1, array_unique(array_map(static fn ($row) => $row['result']['receipt']['operation_id'], $results)));
        $this->assertSame($results[0]['result']['result'], $results[1]['result']['result']);
        $this->assertSame($results[0]['result']['result'], $results[2]['result']['result']);
        $this->assertSame($fixture['form']->definition_revision + 1, $fixture['form']->fresh()->definition_revision);
        $this->assertSame($history + 1, FormVersion::where('form_id', $fixture['form']->id)->count());
        $this->assertSame(['hide-block'], $fixture['form']->fresh()->properties[1]['logic']['actions']);
        $this->assertSame(1, McpOperation::where('user_id', $fixture['user']->id)->count());
    }

    public function test_changed_logic_payload_cannot_reuse_an_idempotency_key_across_processes(): void
    {
        $fixture = $this->fixture([
            ['id' => 'amount', 'type' => 'number', 'name' => 'Amount'],
            ['id' => 'name', 'type' => 'text', 'name' => 'Target'],
        ]);
        $first = $this->body($fixture);
        unset($first['arguments']['changes']);
        $first['arguments'] += ['field_ids' => ['name'], 'logic' => McpDraftLogic::rule()];
        $second = $first;
        $second['arguments']['logic']['conditions']['value'] = 11;
        $history = FormVersion::where('form_id', $fixture['form']->id)->count();
        DB::beginTransaction();
        User::whereKey($fixture['user']->id)->lockForUpdate()->firstOrFail();
        $workers = $this->workers([['logic-start', $first], ['logic-start', $second]]);
        $this->blocked($workers);
        DB::commit();
        $results = $this->results($workers);
        $this->assertSame(['idempotency_conflict'], array_values(array_column($results, 'error')));
        $this->assertSame($fixture['form']->definition_revision + 1, $fixture['form']->fresh()->definition_revision);
        $this->assertSame($history + 1, FormVersion::where('form_id', $fixture['form']->id)->count());
        $this->assertSame(1, McpOperation::where('user_id', $fixture['user']->id)->count());
    }

    public function test_logic_approval_race_consumes_once_and_persists_the_exact_frozen_native_value(): void
    {
        $fixture = $this->fixture([
            ['id' => 'amount', 'type' => 'number', 'name' => 'Amount'],
            ['id' => 'name', 'type' => 'text', 'name' => 'Target'],
        ]);
        $body = $this->body($fixture)['arguments'];
        unset($body['changes']);
        $body += ['field_ids' => ['name'], 'logic' => McpDraftLogic::rule(actions: [
            ['kind' => 'set-value', 'value' => ['kind' => 'text', 'value' => 'Exactly reviewed']],
        ])];
        $arguments = json_decode(json_encode($body, JSON_THROW_ON_ERROR), false, 32, JSON_THROW_ON_ERROR);
        $started = app(OperationLedger::class)->startDurable($fixture['context'], 'forms.logic.draft', $arguments, $arguments->idempotency_key);
        $this->assertSame('awaiting_approval', $started->receipt->state);
        $history = FormVersion::where('form_id', $fixture['form']->id)->count();
        $decision = $this->decision($fixture, $started);
        DB::beginTransaction();
        User::whereKey($fixture['user']->id)->lockForUpdate()->firstOrFail();
        $workers = $this->workers(array_fill(0, 2, ['decision', $decision]));
        $this->blocked($workers);
        DB::commit();
        $results = $this->results($workers);
        $statuses = array_column(array_column($results, 'result'), 'status');
        sort($statuses);
        $this->assertSame([200, 409], $statuses);
        $this->assertSame(['approval_consumed'], array_values(array_filter(array_column(array_column(array_column($results, 'result'), 'body'), 'error'))));
        $this->assertSame(['source' => 'literal', 'value' => 'Exactly reviewed'], $fixture['form']->fresh()->properties[1]['logic']['setValue']);
        $this->assertSame($history + 1, FormVersion::where('form_id', $fixture['form']->id)->count());
        $this->assertNotNull(McpOperation::findOrFail($started->receipt->operation_id)->approval->consumed_at);
    }

    public function test_duplicate_option_replacements_serialize_one_exact_native_update_and_receipt(): void
    {
        $fixture = $this->fixture([McpDraftOptions::field()]);
        $options = array_reverse(McpDraftOptions::options(3));
        $body = $this->body($fixture);
        $body['arguments']['changes'] = [McpDraftOptions::update($options)];
        $history = FormVersion::where('form_id', $fixture['form']->id)->count();
        DB::beginTransaction();
        User::whereKey($fixture['user']->id)->lockForUpdate()->firstOrFail();
        $workers = $this->workers(array_fill(0, 3, ['start', $body]));
        $this->blocked($workers);
        DB::commit();
        $results = $this->results($workers);
        $this->assertSame([], array_column($results, 'error'));
        $this->assertCount(1, array_unique(array_map(static fn ($row) => $row['result']['receipt']['operation_id'], $results)));
        $this->assertSame($results[0]['result']['result'], $results[1]['result']['result']);
        $this->assertSame($results[0]['result']['result'], $results[2]['result']['result']);
        $this->assertSame($options, $fixture['form']->fresh()->properties[0]['select']['options']);
        $this->assertSame($fixture['form']->definition_revision + 1, $fixture['form']->fresh()->definition_revision);
        $this->assertSame($history + 1, FormVersion::where('form_id', $fixture['form']->id)->count());
        $this->assertSame(1, McpOperation::where('user_id', $fixture['user']->id)->count());
    }

    public function test_reordered_option_payloads_cannot_share_one_idempotency_identity_across_processes(): void
    {
        $fixture = $this->fixture([McpDraftOptions::field()]);
        $first = $this->body($fixture);
        $first['arguments']['changes'] = [McpDraftOptions::update(McpDraftOptions::options(3))];
        $second = $first;
        $second['arguments']['changes'][0]['patch']['options'] = array_reverse(McpDraftOptions::options(3));
        $history = FormVersion::where('form_id', $fixture['form']->id)->count();
        DB::beginTransaction();
        User::whereKey($fixture['user']->id)->lockForUpdate()->firstOrFail();
        $workers = $this->workers([['start', $first], ['start', $second]]);
        $this->blocked($workers);
        DB::commit();
        $results = $this->results($workers);
        $this->assertSame(['idempotency_conflict'], array_values(array_column($results, 'error')));
        $this->assertSame($fixture['form']->definition_revision + 1, $fixture['form']->fresh()->definition_revision);
        $this->assertSame($history + 1, FormVersion::where('form_id', $fixture['form']->id)->count());
        $this->assertSame(1, McpOperation::where('user_id', $fixture['user']->id)->count());
    }

    public function test_option_approval_race_consumes_once_and_commits_only_the_reviewed_list(): void
    {
        $fixture = $this->fixture([McpDraftOptions::field()]);
        $options = [['id' => 'reviewed', 'name' => 'Read https://example.test/reviewed']];
        $body = $this->body($fixture)['arguments'];
        $body['changes'] = [McpDraftOptions::update($options)];
        $arguments = json_decode(json_encode($body, JSON_THROW_ON_ERROR), false, 32, JSON_THROW_ON_ERROR);
        $started = app(OperationLedger::class)->startDurable($fixture['context'], 'forms.fields.draft', $arguments, $arguments->idempotency_key);
        $this->assertSame('awaiting_approval', $started->receipt->state);
        $history = FormVersion::where('form_id', $fixture['form']->id)->count();
        $decision = $this->decision($fixture, $started);
        DB::beginTransaction();
        User::whereKey($fixture['user']->id)->lockForUpdate()->firstOrFail();
        $workers = $this->workers(array_fill(0, 2, ['decision', $decision]));
        $this->blocked($workers);
        DB::commit();
        $results = $this->results($workers);
        $statuses = array_column(array_column($results, 'result'), 'status');
        sort($statuses);
        $this->assertSame([200, 409], $statuses);
        $this->assertSame(['approval_consumed'], array_values(array_filter(array_column(array_column(array_column($results, 'result'), 'body'), 'error'))));
        $this->assertSame($options, $fixture['form']->fresh()->properties[0]['select']['options']);
        $this->assertSame($history + 1, FormVersion::where('form_id', $fixture['form']->id)->count());
        $this->assertNotNull(McpOperation::findOrFail($started->receipt->operation_id)->approval->consumed_at);
    }

    private function fixture(?array $fields = null): array
    {
        $user = User::factory()->create(['password' => Hash::make('Abcd@1234')]);
        $subscription = $user->subscriptions()->create(['type' => 'default', 'paddle_id' => Str::random(), 'status' => 'active']);
        $subscription->items()->create(['product_id' => Str::random(), 'price_id' => Str::random(), 'status' => 'active', 'quantity' => 1]);
        $workspace = Workspace::create(['name' => 'Synthetic authoring workspace']);
        $user->workspaces()->attach($workspace, ['role' => 'admin']);
        $form = Form::factory()->forWorkspace($workspace)->createdBy($user)->create([
            'slug' => 'authoring-'.Str::uuid(), 'title' => 'Synthetic authoring form', 'visibility' => 'draft',
            'description' => null, 'properties' => $fields ?? [['id' => 'name', 'name' => 'Name', 'type' => 'text']],
        ]);
        $definitions = app(FormDefinitionOperations::class);
        $definitions->replace($user, $form, $form->definition_revision, $definitions->editableData($form));
        $form->refresh();
        $client = McpOAuth::client();
        $grants = ['forms.drafts.write', 'forms.metadata.read', 'operations.read'];
        $verifier = Str::random(64);
        $params = [
            'client_id' => $client['client_id'], 'redirect_uri' => $client['redirect_uris'][0],
            'response_type' => 'code', 'scope' => 'mcp:use '.implode(' ', $grants),
            'state' => Str::random(40), 'resource' => config('mcp.formy.resource_url'),
            'code_challenge_method' => 'S256',
            'code_challenge' => rtrim(strtr(base64_encode(hash('sha256', $verifier, true)), '+/', '-_'), '='),
        ];
        $service = app(McpAuthorizationService::class);
        $url = $service->begin((new ServerRequest('GET', '/mcp/oauth/authorize'))->withQueryParams($params));
        parse_str(parse_url($url, PHP_URL_QUERY), $query);
        parse_str(parse_url($url, PHP_URL_FRAGMENT), $fragment);
        McpOAuth::resetAuth();
        $browser = auth('api')->login($user);
        $browserHash = hash('sha256', $browser);
        $bound = $service->bind($user, $query['request_id'], $fragment['handoff'], $browserHash);
        $decided = $service->decide($user, $query['request_id'], $browserHash, [
            'decision' => 'approve', 'decision_token' => $bound['decision_token'],
            'authority' => ['account_grants' => [], 'workspaces' => [[
                'workspace_id' => $workspace->id, 'grants' => $grants, 'forms' => null,
            ]]],
        ]);
        parse_str(parse_url($decided['redirect_url'], PHP_URL_QUERY), $redirect);
        $tokens = json_decode((string) app(McpTokenService::class)->exchange(
            (new ServerRequest('POST', '/mcp/oauth/token'))->withParsedBody([
                'grant_type' => 'authorization_code', 'client_id' => $client['client_id'],
                'redirect_uri' => $client['redirect_uris'][0], 'resource' => config('mcp.formy.resource_url'),
                'code' => $redirect['code'], 'code_verifier' => $verifier,
            ]),
        )->getBody(), true, 32, JSON_THROW_ON_ERROR);

        return ['user' => $user, 'form' => $form, 'browser' => $browser, 'context' => McpOAuth::context($tokens['access_token'])];
    }

    private function body(array $fixture): array
    {
        return [
            'reference' => get_object_vars(McpCredentialReference::fromContext($fixture['context'])),
            'arguments' => [
                'workspace_id' => $fixture['form']->workspace_id, 'form_id' => $fixture['form']->id,
                'expected_revision' => $fixture['form']->definition_revision,
                'idempotency_key' => '4a071eef-7f18-4b14-b73b-489e0eaf9467',
                'changes' => [['kind' => 'update', 'field_id' => 'name', 'patch' => ['name' => 'Native changed name']]],
            ],
        ];
    }

    private function decision(array $fixture, \stdClass $started): array
    {
        parse_str(parse_url($started->approval->url, PHP_URL_FRAGMENT), $fragment);
        McpOAuth::resetAuth();
        $request = Request::create('/mcp/approvals/'.$started->approval->approval_id.'/bind', 'POST', [], [], [], [
            'CONTENT_TYPE' => 'application/json', 'HTTP_ACCEPT' => 'application/json',
            'HTTP_ORIGIN' => 'https://formy.example.test', 'HTTP_AUTHORIZATION' => 'Bearer '.$fixture['browser'],
        ], json_encode(['handoff' => $fragment['handoff']], JSON_THROW_ON_ERROR));
        $kernel = app(Kernel::class);
        $response = $kernel->handle($request);
        $kernel->terminate($request, $response);
        $this->assertSame(200, $response->getStatusCode(), $response->getContent());
        $bound = json_decode($response->getContent(), true, 32, JSON_THROW_ON_ERROR);

        return [
            'approval_id' => $started->approval->approval_id, 'browser' => $fixture['browser'],
            'body' => ['decision' => 'approve', 'decision_token' => $bound['decision_token'], 'password' => 'Abcd@1234'],
        ];
    }

    private function workers(array $actions): array
    {
        $indexes = [];
        foreach ($actions as [$action, $payload]) {
            $input = new InputStream();
            $process = new Process([PHP_BINARY, '-d', 'memory_limit=-1', 'tests/Postgres/mcp-authoring-worker.php'], base_path(), timeout: 25);
            $process->setInput($input);
            $input->write(json_encode(['action' => $action, 'payload' => $payload, 'config' => ['mcp' => config('mcp')]], JSON_THROW_ON_ERROR)."\n");
            $process->start();
            $index = count($this->workers);
            $this->workers[$index] = ['process' => $process, 'input' => $input, 'held' => in_array($action, ['held-start', 'held-result'], true)];
            $this->assertTrue(McpWorkerOutput::waitFor($process, McpWorkerOutput::READY), $process->getErrorOutput());
            preg_match(McpWorkerOutput::READY, $process->getOutput(), $match);
            $this->workers[$index]['pid'] = (int) $match[1];
            $indexes[] = $index;
        }
        foreach ($indexes as $index) {
            $this->workers[$index]['input']->write("GO\n");
            if (! $this->workers[$index]['held']) {
                $this->workers[$index]['input']->close();
            }
            $this->workers[$index]['process']->isRunning();
        }

        return $indexes;
    }

    private function holding(int $index): void
    {
        $process = $this->workers[$index]['process'];
        $this->assertTrue(
            McpWorkerOutput::waitFor($process, McpWorkerOutput::HELD),
            $process->getOutput().$process->getErrorOutput(),
        );
    }

    private function release(int $index): void
    {
        $this->workers[$index]['input']->write("CONTINUE\n");
        $this->workers[$index]['input']->close();
    }

    private function blocked(array $workers): void
    {
        $pids = array_map(fn ($index) => $this->workers[$index]['pid'], $workers);
        $deadline = microtime(true) + 5;
        do {
            foreach ($workers as $index) {
                $this->workers[$index]['process']->isRunning();
            }
            DB::select('SELECT pg_stat_clear_snapshot()');
            $count = DB::table('pg_stat_activity')->where('datname', getenv('MCP_TEST_PG_DATABASE'))
                ->whereIn('pid', $pids)->where('wait_event_type', 'Lock')
                ->whereRaw('cardinality(pg_blocking_pids(pid)) > 0')->count();
            if ($count === count($workers)) {
                break;
            }
            usleep(20000);
        } while (microtime(true) < $deadline);
        $this->assertSame(count($workers), $count, 'Native authoring workers must demonstrably wait on actual PostgreSQL locks.');
    }

    private function results(array $workers): array
    {
        return array_map(function ($index): array {
            $process = $this->workers[$index]['process'];
            $process->wait();
            $this->assertSame(0, $process->getExitCode(), $process->getErrorOutput());
            $lines = explode("\n", trim($process->getOutput()));

            return json_decode($lines[array_key_last($lines)], true, 32, JSON_THROW_ON_ERROR);
        }, $workers);
    }
}
