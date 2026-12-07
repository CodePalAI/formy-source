<?php

namespace Tests\Postgres;

use App\Http\Middleware\Mcp\AuthenticateMcp;
use App\Mcp\FormyMcpResource;
use App\Models\Forms\Form;
use App\Models\User;
use App\Models\Workspace;
use App\Service\Database\SchemaPresence;
use App\Service\Forms\FormDefinitionOperations;
use App\Service\FeatureFlags\FeatureFlags;
use App\Service\Forms\Submissions\ScopedSubmissionReader;
use App\Service\Forms\Submissions\SubmissionDefinitionProjection;
use App\Service\Forms\Submissions\SubmissionReadBudget;
use App\Service\Forms\Submissions\SubmissionSqlField;
use App\Service\Forms\Submissions\SubmissionSqlProjection;
use App\Service\Mcp\Projections\FieldDefinition;
use App\Service\Mcp\Projections\FieldSelection;
use App\Service\Mcp\Projections\SubmissionProjector;
use App\Service\Mcp\Auth\McpAuthorizationService;
use App\Service\Mcp\Auth\McpOAuthException;
use App\Service\Mcp\Auth\McpRevocationService;
use App\Service\Mcp\Auth\McpTokenService;
use App\Service\Mcp\Contracts\OperationRegistry;
use App\Service\Mcp\Exports\ExportFormat;
use App\Service\Mcp\Exports\ExportRenderer;
use App\Service\Mcp\Exports\ExportSnapshot;
use App\Service\Mcp\Runtime\McpRuntimeRegistration;
use App\Service\Mcp\Runtime\McpRuntimeFailure;
use App\Service\Mcp\Schemas\ContractViolation;
use App\Service\Mcp\Schemas\CursorBinding;
use App\Service\Mcp\Schemas\CursorCodec;
use App\Service\Mcp\Schemas\ErrorCode;
use App\Service\Mcp\Schemas\OperationSchemaRegistry;
use App\Service\Mcp\Schemas\ResultEnvelope;
use App\Service\Mcp\Schemas\SafeContractValidator;
use App\Service\Mcp\Submissions\SubmissionReadFields;
use App\Service\Mcp\Submissions\SubmissionReadModule;
use App\Service\Mcp\Transport\McpTransportLimits;
use App\Service\Mcp\Transport\McpTransportPolicy;
use Illuminate\Database\DatabaseManager;
use Illuminate\Foundation\Application;
use Illuminate\Foundation\Testing\TestCase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Route;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;
use Nyholm\Psr7\ServerRequest;
use PDO;
use stdClass;
use Tests\Helpers\McpPostgresHarness;
use Tests\Helpers\McpEntitledReads;
use Tests\Helpers\McpOAuth;
use Tests\Helpers\McpSafeFixtures as F;
use Tests\Helpers\NativeEntitlementPostgresTestCase;

final class McpSubmissionRuntimeTest extends TestCase
{
    private OperationSchemaRegistry $schemas;

    private SafeContractValidator $contracts;

    private CursorCodec $cursors;

    public function createApplication(): Application
    {
        return McpPostgresHarness::boot();
    }

    protected function setUp(): void
    {
        if (! getenv('MCP_TEST_PG_DATABASE')) {
            $this->markTestSkipped('Run scripts/test-mcp-oauth-postgres.php --suite=submissions.');
        }
        parent::setUp();
        $this->assertSame('pgsql', DB::connection()->getDriverName());
        $this->assertSame('pgsql', DB::connection()->getPdo()->getAttribute(PDO::ATTR_DRIVER_NAME));
        $this->assertSame(getenv('MCP_TEST_PG_DATABASE'), DB::selectOne('SELECT current_database() AS name')->name);
        $this->assertTrue(DB::getSchemaBuilder()->hasColumn('forms', 'definition_revision'));
        $this->schemas = OperationSchemaRegistry::application();
        $this->contracts = new SafeContractValidator($this->schemas);
        $this->cursors = new CursorCodec(random_bytes(32), fn () => time());
    }

    protected function tearDown(): void
    {
        try {
            if (isset($this->app)) {
                while (DB::transactionLevel() > 0) {
                    DB::rollBack();
                }
                Mail::assertNothingOutgoing();
                DB::disconnect();
            }
        } finally {
            parent::tearDown();
        }
    }

    public function test_real_postgresql_keeps_decimal_lexemes_and_boolean_values_exact(): void
    {
        foreach ([
            ['number', '{"value":999999999999999999.999999}', 'decimal', '999999999999999999.999999'],
            ['number', '{"value":"999999999999999999.000001"}', 'decimal', '999999999999999999.000001'],
            ['number', '{"value":-0.000000000000}', 'decimal', '0'],
            ['number', '{"value":"12.340000000"}', 'decimal', '12.34'],
            ['checkbox', '{"value":false}', 'boolean', 'false'],
            ['toggle_switch', '{"value":true}', 'boolean', 'true'],
            ['text', '{"value":""}', 'text', ''],
            ['text', '{"value":"  "}', 'text', '  '],
        ] as [$type, $data, $kind, $text]) {
            $row = $this->scalar($type, $data);
            $this->assertTrue($row->valid);
            $this->assertSame(2, $row->rank);
            $this->assertSame($kind, $row->kind);
            $this->assertSame($text, $row->text);
        }
        $this->assertSame(['missing', 0], [$this->scalar('text', '{}')->kind, $this->scalar('text', '{}')->rank]);
        $this->assertSame(['missing', 0], [$this->scalar('text', '[]')->kind, $this->scalar('text', '[]')->rank]);
        $this->assertSame(['null', 1], [$this->scalar('text', '{"value":null}')->kind, $this->scalar('text', '{"value":null}')->rank]);
    }

    public function test_actual_sql_comparison_guards_match_the_declared_value_boundaries(): void
    {
        foreach ([
            ['number', '{"value":"01"}'], ['number', '{"value":"1e3"}'],
            ['number', '{"value":0.0000001}'], ['number', '{"value":1000000000000000000}'],
            ['number', '{"value":true}'], ['number', '{"value":"12\\n"}'],
            ['checkbox', '{"value":"false"}'], ['text', '{"value":1}'],
            ['text', json_encode(['value' => str_repeat('x', 4097)], JSON_THROW_ON_ERROR)],
            ['date', '{"value":"2026-02-29"}'], ['date', '{"value":"0000-01-01"}'],
            ['date', '{"value":"2026-09-20T04:30:10.001Z"}'],
            ['date', '{"value":"2026-09-20T04:30:10-00:00"}'],
            ['date', '{"value":"0001-01-01T00:00:00+14:00"}'],
            ['date', '{"value":"9999-12-31T23:59:59-14:00"}'],
        ] as [$type, $data]) {
            $this->assertNotSame(true, $this->scalar($type, $data)->valid, 'Invalid stored data acquired SQL comparison semantics.');
        }
        foreach ([
            ['2024-02-29', 'date', '2024-02-29'],
            ['2026-09-20T04:30:10+03:00', 'timestamp', '2026-09-20T01:30:10Z'],
            ['2026-09-20T04:30:10.000000Z', 'timestamp', '2026-09-20T04:30:10Z'],
        ] as [$source, $kind, $expected]) {
            $row = $this->scalar('date', json_encode(['value' => $source], JSON_THROW_ON_ERROR));
            $this->assertTrue($row->valid);
            $this->assertSame($kind, $row->kind);
            $this->assertSame($expected, $row->text);
        }
    }

    public function test_definition_sql_selects_only_referenced_metadata_and_preserves_missing_flags(): void
    {
        $properties = [
            F::field('name') + ['prefill' => 'SOURCE_SECRET_CANARY', 'secret_input' => false],
            F::field('excluded') + ['name' => 'UNSELECTED_CANARY'],
            F::field('lines', 'repeater') + ['repeater' => [
                'fields' => [F::field('amount', 'number') + ['display_template' => 'SOURCE_SECRET_CANARY']],
                'removed_fields' => [F::field('old') + ['prefill' => 'SOURCE_SECRET_CANARY']],
                'unknown' => 'SOURCE_SECRET_CANARY',
            ]],
        ];
        foreach (['properties', 'removed_properties'] as $column) {
            [$sql, $bindings] = SubmissionDefinitionProjection::properties($column, ['name', 'lines', 'lines::old']);
            $row = DB::selectOne("SELECT {$sql} AS payload FROM (SELECT ?::jsonb AS {$column}) AS source", [
                ...$bindings, json_encode($properties, JSON_THROW_ON_ERROR),
            ]);
            $projected = json_decode($row->payload, true, 16, JSON_THROW_ON_ERROR);
            $this->assertSame(['name', 'lines'], array_column($projected, 'id'));
            $this->assertFalse($projected[0]['secret_input']);
            $this->assertArrayNotHasKey('file_upload', $projected[0]);
            $this->assertSame([], $projected[1]['repeater']['fields']);
            $this->assertSame(['old'], array_column($projected[1]['repeater']['removed_fields'], 'id'));
            $this->assertStringNotContainsString('CANARY', $row->payload);
            $this->assertStringNotContainsString('prefill', $row->payload);
        }
    }

    public function test_snapshot_sql_returns_only_requested_captured_labels_not_raw_snapshot_settings(): void
    {
        $meta = ['repeaters' => ['version' => 1, 'groups' => [
            'lines' => ['name' => 'Original group', 'fields' => [
                ['id' => 'old', 'name' => 'Original label', 'type' => 'text', 'select' => ['CANARY']],
                ['id' => 'unselected', 'name' => 'CANARY', 'type' => 'text'],
            ], 'total_label' => 'CANARY'],
            'unselected' => ['name' => 'CANARY', 'fields' => []],
        ]], 'signature_evidence' => 'CANARY', 'ip' => 'CANARY'];
        [$sql, $bindings] = SubmissionDefinitionProjection::snapshot(F::selection(['lines', 'lines::old']), ['lines::old']);
        $row = DB::selectOne("SELECT {$sql} AS payload FROM (SELECT ?::jsonb AS meta) AS source", [
            ...$bindings, json_encode($meta, JSON_THROW_ON_ERROR),
        ]);
        $projected = json_decode($row->payload, true, 16, JSON_THROW_ON_ERROR);
        $this->assertSame(['repeaters'], array_keys($projected));
        $this->assertSame(['lines'], array_keys($projected['repeaters']['groups']));
        $this->assertSame('Original label', $projected['repeaters']['groups']['lines']['fields'][0]['name']);
        $this->assertSame(['id', 'name', 'type'], array_keys($projected['repeaters']['groups']['lines']['fields'][0]));
        $this->assertStringNotContainsString('CANARY', $row->payload);
        $this->assertStringNotContainsString('select', $row->payload);
    }

    public function test_row_projection_preserves_empty_maps_and_exact_historical_repeated_values(): void
    {
        $selection = F::selection(['lines', 'lines::amount']);
        $atoms = $this->atoms($selection, ['lines::amount'], '{"lines":[[],{},{"amount":null},{"amount":999999999999999999.999999}]}');
        $this->assertSame(
            ['lines' => [[], [], ['amount' => null], ['amount' => '999999999999999999.999999']]],
            SubmissionSqlProjection::decode($atoms, $selection)
        );
        $this->expectException(ContractViolation::class);
        SubmissionSqlProjection::decode($this->atoms($selection, ['lines::amount'], '{"lines":[["not a map"]]}'), $selection);
    }

    public function test_upload_projection_transfers_presence_only_and_never_a_bearer_reference(): void
    {
        $selection = new FieldSelection(12, 42, 1, [FieldDefinition::fromStored(F::field('upload', 'files'))]);
        $atoms = $this->atoms($selection, ['upload'], '{"upload":["https://example.invalid/file?credential=CANARY"]}');
        $this->assertTrue($atoms->upload->present);
        $this->assertSame('array', $atoms->upload->kind);
        $this->assertSame('', $atoms->upload->text);
        $this->assertStringNotContainsString('CANARY', json_encode($atoms, JSON_THROW_ON_ERROR));
        $this->assertSame(['upload' => ''], SubmissionSqlProjection::decode($atoms, $selection));
    }

    public function test_actual_postgresql_supports_one_hundred_selected_fields_without_function_argument_overflow(): void
    {
        $fields = array_map(fn (int $id) => FieldDefinition::fromStored(F::field('field-'.$id, 'number')), range(1, 100));
        $selection = new FieldSelection(12, 42, 1, $fields);
        $data = array_fill_keys($selection->ids(), '999999999999999999.999999');
        $atoms = $this->atoms($selection, $selection->ids(), json_encode($data, JSON_THROW_ON_ERROR));
        $decoded = SubmissionSqlProjection::decode($atoms, $selection);
        ksort($data, SORT_STRING);
        ksort($decoded, SORT_STRING);
        $this->assertSame($data, $decoded);
    }

    public function test_real_scoped_pages_and_details_use_persisted_revisions_and_exact_completion_status(): void
    {
        $form = $this->form();
        $first = $this->row($form, '{"name":"","amount":0,"accepted":false}');
        $second = $this->row($form, '{"name":null,"amount":999999999999999999.999999}');
        $third = $this->row($form, '[]');
        $partial = $this->row($form, '{"name":"partial"}', 'partial');
        $foreign = $this->form();
        $this->row($foreign, '{"name":"FOREIGN_CANARY"}');
        $input = $this->query($form, ['fields' => ['name', 'amount', 'accepted'], 'limit' => 2]);
        $data = $this->domain($form, 'submissions.query', $input);
        $this->assertSame([$first, $second], array_column($data->items, 'submission_id'));
        $this->assertSame(['kind' => 'text', 'value' => ''], get_object_vars($data->items[0]->fields[0]->value));
        $this->assertSame('0', $data->items[0]->fields[1]->value->value);
        $this->assertFalse($data->items[0]->fields[2]->value->value);
        $this->assertSame('999999999999999999.999999', $data->items[1]->fields[1]->value->value);
        $this->assertNotNull($data->next_cursor);
        $input->cursor = $data->next_cursor;
        $last = $this->domain($form, 'submissions.query', $input);
        $this->assertSame([$third], array_column($last->items, 'submission_id'));
        $this->assertNull($last->next_cursor);
        $this->assertSame('missing', $last->items[0]->fields[0]->value->kind);
        $input->cursor = null;
        $input->status = 'partial';
        $this->assertSame([$partial], array_column($this->domain($form, 'submissions.query', $input)->items, 'submission_id'));
        $detail = (object) ['workspace_id' => (int) $form->workspace_id, 'form_id' => (int) $form->id, 'submission_id' => $second, 'fields' => ['amount']];
        $this->assertSame('999999999999999999.999999', $this->domain($form, 'submissions.detail', $detail)->fields[0]->value->value);
        $this->assertSame(1, $form->definition_revision);
        $this->assertSame('"form-'.$form->id.'-v1"', $form->definitionEtag());
    }

    public function test_every_declared_filter_operator_preserves_missing_null_and_false_semantics(): void
    {
        $form = $this->form();
        $ids = [
            'missing' => $this->row($form, '{}'),
            'null' => $this->row($form, '{"amount":null}'),
            'zero' => $this->row($form, '{"amount":0}'),
            'one' => $this->row($form, '{"amount":1}'),
            'two' => $this->row($form, '{"amount":2}'),
        ];
        foreach ([
            ['eq', 'decimal', '1', ['one']], ['neq', 'decimal', '1', ['zero', 'two']],
            ['lt', 'decimal', '1', ['zero']], ['lte', 'decimal', '1', ['zero', 'one']],
            ['gt', 'decimal', '1', ['two']], ['gte', 'decimal', '1', ['one', 'two']],
            ['is_null', null, null, ['null']], ['is_missing', null, null, ['missing']],
            ['eq', 'null', null, ['null']], ['neq', 'null', null, ['zero', 'one', 'two']],
        ] as [$operator, $kind, $value, $expected]) {
            $filter = (object) ['field_id' => 'amount', 'operator' => $operator];
            if ($kind !== null) {
                $filter->value = $kind === 'null' ? (object) ['kind' => 'null'] : (object) ['kind' => $kind, 'value' => $value];
            }
            $data = $this->domain($form, 'submissions.query', $this->query($form, ['fields' => ['amount'], 'filters' => [$filter]]));
            $this->assertSame(array_map(fn ($key) => $ids[$key], $expected), array_column($data->items, 'submission_id'), $operator);
        }
        $canary = "' OR true; SELECT pg_sleep(10); --";
        $literal = $this->row($form, json_encode(['name' => $canary, 'accepted' => false], JSON_THROW_ON_ERROR));
        $data = $this->domain($form, 'submissions.query', $this->query($form, ['fields' => ['name'], 'filters' => [
            (object) ['field_id' => 'name', 'operator' => 'eq', 'value' => (object) ['kind' => 'text', 'value' => $canary]],
            (object) ['field_id' => 'accepted', 'operator' => 'eq', 'value' => (object) ['kind' => 'boolean', 'value' => false]],
        ]]));
        $this->assertSame([$literal], array_column($data->items, 'submission_id'));
    }

    public function test_export_snapshot_freezes_complete_membership_order_and_predicate_values_in_one_statement(): void
    {
        $form = $this->form();
        $this->row($form, '{"name":"not selected","amount":1}');
        $second = $this->row($form, '{"name":"second","amount":2,"unselected":"UNSELECTED_CANARY"}');
        $third = $this->row($form, '{"name":"third","amount":3}');
        $this->row($form, '{"name":"partial","amount":4}', status: 'partial');
        $input = $this->query($form, [
            'fields' => ['name'], 'limit' => 1,
            'filters' => [(object) ['field_id' => 'amount', 'operator' => 'gt', 'value' => (object) ['kind' => 'decimal', 'value' => '1']]],
            'order' => [(object) ['field_id' => 'amount', 'direction' => 'desc']],
        ]);
        $snapshot = $this->freeze($form, $input);
        $this->assertSame([$third, $second], $snapshot->rowIds());
        $this->assertSame(2, $snapshot->rowCount);
        $this->row($form, '{"name":"new later match","amount":5}');
        $frozen = $this->freeze($form, $input, $snapshot->rowIds());
        $this->assertSame($snapshot->dataDigest, $frozen->dataDigest);
        $this->assertSame(3, $this->freeze($form, $input)->rowCount);
        DB::table('form_submissions')->where('id', $second)->update(['data' => '{"name":"second","amount":2,"unselected":"changed outside authorized references"}']);
        $this->assertSame($snapshot->dataDigest, $this->freeze($form, $input, $snapshot->rowIds())->dataDigest);
        DB::table('form_submissions')->where('id', $second)->update(['data' => '{"name":"second","amount":2.5}']);
        $changedPredicate = $this->freeze($form, $input, $snapshot->rowIds());
        $this->assertSame($snapshot->rowIds(), $changedPredicate->rowIds());
        $this->assertNotSame($snapshot->dataDigest, $changedPredicate->dataDigest);
        $file = (new ExportRenderer())->render($snapshot, ExportFormat::Json);
        $this->assertStringNotContainsString('source_digest', $file->content);
        $this->assertStringNotContainsString('CANARY', $file->content);
        $this->assertStringNotContainsString('"field_id":"amount"', $file->content);
    }

    public function test_export_snapshot_empty_ids_never_expand_and_original_predicate_or_erasure_invalidates(): void
    {
        $form = $this->form();
        $id = $this->row($form, '{"name":"one","amount":2}');
        $input = $this->query($form, [
            'fields' => ['name'],
            'filters' => [(object) ['field_id' => 'amount', 'operator' => 'gt', 'value' => (object) ['kind' => 'decimal', 'value' => '1']]],
        ]);
        $this->assertSame([], $this->freeze($form, $input, [])->rowIds());
        $this->assertSame([$id], $this->freeze($form, $input, [$id])->rowIds());
        DB::table('form_submissions')->where('id', $id)->update(['data' => '{"name":"one","amount":0}']);
        $this->assertDomainError(ErrorCode::Conflict, fn () => $this->freeze($form, $input, [$id]));
        DB::table('form_submissions')->where('id', $id)->delete();
        $this->assertDomainError(ErrorCode::Conflict, fn () => $this->freeze($form, $input, [$id]));
        $this->assertSame(0, $this->freeze($form, $input)->rowCount);
    }

    public function test_export_snapshot_rejects_row_byte_duplicate_and_cross_form_selection_overflow(): void
    {
        $form = $this->form();
        $id = $this->row($form, '{"name":"one","amount":1}');
        $this->row($form, '{"name":"two","amount":2}');
        $input = $this->query($form, ['fields' => ['name']]);
        $this->assertDomainError(ErrorCode::Limit, fn () => $this->freeze($form, $input, maxRows: 1));
        $this->assertDomainError(ErrorCode::Limit, fn () => $this->freeze($form, $input, maxBytes: 100));
        $this->assertDomainError(ErrorCode::InvalidInput, fn () => $this->freeze($form, $input, [$id, $id]));
        $foreign = $this->row($this->form(), '{"name":"FOREIGN_CANARY"}');
        $this->assertDomainError(ErrorCode::Conflict, fn () => $this->freeze($form, $input, [$id, $foreign]));
    }

    public function test_export_snapshot_preserves_exact_historical_repeaters_and_explicit_time_bounds(): void
    {
        $form = $this->form(F::properties());
        $meta = ['repeaters' => ['version' => 1, 'groups' => ['lines' => [
            'name' => 'Captured group', 'fields' => [
                F::field('amount', 'number', ['name' => 'Original exact amount']),
                F::field('old', 'text', ['name' => 'Original archived label']),
            ],
        ]]]];
        $id = $this->row($form, '{"lines":[{"amount":999999999999999999.999999,"old":"historical"}]}', created: '2026-09-20 01:30:10', meta: $meta);
        $this->row($form, '{"lines":[]}', created: '2026-09-20 01:30:11');
        $input = $this->query($form, [
            'fields' => ['lines::amount', 'lines::old'],
            'created_at' => (object) ['from' => '2026-09-20T04:30:10+03:00', 'before' => '2026-09-20T01:30:11Z'],
        ]);
        $snapshot = $this->freeze($form, $input);
        $this->assertSame([$id], $snapshot->rowIds());
        $this->assertSame('999999999999999999.999999', $snapshot->value()->rows[0]->fields[0]->value->rows[0]->fields[0]->value->value);
        $this->assertSame('Original archived label', $snapshot->value()->rows[0]->fields[0]->value->rows[0]->fields[1]->name);
        $meta['repeaters']['groups']['lines']['fields'][1]['name'] = 'Changed archived label';
        DB::table('form_submissions')->where('id', $id)->update(['meta' => json_encode($meta, JSON_THROW_ON_ERROR)]);
        $this->assertNotSame($snapshot->dataDigest, $this->freeze($form, $input, [$id])->dataDigest);
    }

    public function test_real_aggregates_preserve_complete_denominators_and_explicit_empty_sets(): void
    {
        $form = $this->form();
        foreach (['{}', '{"amount":null}', '{"amount":0}', '{"amount":1.250000000}', '{"amount":2.75}'] as $data) {
            $this->row($form, $data);
        }
        $input = $this->summary($form, ['metrics' => array_map(
            fn ($kind) => (object) ['kind' => $kind, 'field_id' => 'amount'],
            ['count', 'missing', 'null', 'sum', 'min', 'max']
        )]);
        $data = $this->domain($form, 'submissions.analytics', $input);
        $this->assertSame(['3', '1', '1', '4', '0', '2.75'], array_column($data->groups[0]->metrics, 'value'));
        $this->assertSame([5, 5, 5, 5, 5, 5], array_column($data->groups[0]->metrics, 'denominator'));
        $input->filters = [(object) ['field_id' => 'amount', 'operator' => 'gt', 'value' => (object) ['kind' => 'decimal', 'value' => '100']]];
        $empty = $this->domain($form, 'submissions.analytics', $input);
        $this->assertSame(['0', '0', '0', null, null, null], array_column($empty->groups[0]->metrics, 'value'));
        $this->assertSame([0, 0, 0, 0, 0, 0], array_column($empty->groups[0]->metrics, 'denominator'));
        $input->group_by = ['name'];
        $this->assertSame([], $this->domain($form, 'submissions.analytics', $input)->groups);
    }

    public function test_created_at_windows_bound_pages_and_aggregates_identically_without_implicit_clipping(): void
    {
        $form = $this->form();
        $this->row($form, '{"amount":100}', created: '2026-09-19 21:59:59');
        $inside = $this->row($form, '{"amount":2}', created: '2026-09-19 22:00:00');
        $this->row($form, '{"amount":100}', created: '2026-09-19 22:00:01');
        $this->row($form, '{"amount":100}', 'partial', '2026-09-19 22:00:00');
        $range = (object) ['from' => '2026-09-20T01:00:00+03:00', 'before' => '2026-09-20T01:00:01+03:00'];
        $query = $this->query($form, ['created_at' => $range]);
        $this->assertSame([$inside], array_column($this->domain($form, 'submissions.query', $query)->items, 'submission_id'));
        $summary = $this->summary($form, ['created_at' => $range]);
        $this->assertSame('1', $this->domain($form, 'submissions.analytics', $summary)->groups[0]->metrics[0]->value);
        $summary->metrics = [(object) ['kind' => 'sum', 'field_id' => 'amount']];
        $this->assertSame('2', $this->domain($form, 'submissions.analytics', $summary)->groups[0]->metrics[0]->value);
        $summary->metrics = [(object) ['kind' => 'records']];
        $this->assertSame('1', $this->domain($form, 'submissions.analytics', $summary)->groups[0]->metrics[0]->value);
        unset($summary->created_at);
        $this->assertSame('3', $this->domain($form, 'submissions.analytics', $summary)->groups[0]->metrics[0]->value);
    }

    public function test_three_key_cursor_pages_keep_missing_null_boolean_directions_and_id_ties_stable(): void
    {
        $form = $this->form();
        $missing = $this->row($form, '{}');
        $null = $this->row($form, '{"name":null}');
        $emptyFalse = $this->row($form, '{"name":"","accepted":false,"amount":2}');
        $emptyTrue = $this->row($form, '{"name":"","accepted":true,"amount":0}');
        $tieFirst = $this->row($form, '{"name":"x","accepted":false,"amount":1}');
        $tieSecond = $this->row($form, '{"name":"x","accepted":false,"amount":1}');
        $larger = $this->row($form, '{"name":"x","accepted":false,"amount":2}');
        $alpha = $this->row($form, '{"name":"a","accepted":false,"amount":0}');
        $input = $this->query($form, ['fields' => ['name'], 'limit' => 2, 'order' => [
            (object) ['field_id' => 'name', 'direction' => 'asc'],
            (object) ['field_id' => 'accepted', 'direction' => 'desc'],
            (object) ['field_id' => 'amount', 'direction' => 'desc'],
        ]]);
        $actual = [];
        do {
            $page = $this->domain($form, 'submissions.query', $input);
            array_push($actual, ...array_column($page->items, 'submission_id'));
            $input->cursor = $page->next_cursor;
            $this->assertLessThanOrEqual(8, count($actual), 'The keyset repeated rows instead of advancing.');
        } while ($input->cursor !== null);
        $this->assertSame([$missing, $null, $emptyTrue, $emptyFalse, $alpha, $larger, $tieFirst, $tieSecond], $actual);
        $input->order = [(object) ['field_id' => 'name', 'direction' => 'desc']];
        $input->limit = 10;
        $this->assertSame(
            [$tieFirst, $tieSecond, $larger, $alpha, $emptyFalse, $emptyTrue, $null, $missing],
            array_column($this->domain($form, 'submissions.query', $input)->items, 'submission_id')
        );
    }

    public function test_groups_use_complete_denominators_and_only_group_omission_is_truncated(): void
    {
        $form = $this->form();
        foreach ([
            '{"amount":1}', '{"amount":1}', '{"name":null,"amount":1}',
            '{"name":"","amount":1}', '{"name":"","amount":1}',
            '{"name":"x","amount":1}', '{"name":"x","amount":1}', '{"name":"x","amount":1}',
        ] as $data) {
            $this->row($form, $data);
        }
        $input = $this->summary($form, ['group_by' => ['name'], 'limit' => 2]);
        $limited = $this->domain($form, 'submissions.analytics', $input);
        $this->assertTrue($limited->truncated);
        $this->assertSame(['missing', 'null'], array_map(fn ($group) => $group->keys[0]->value->kind, $limited->groups));
        $this->assertSame([2, 1], array_map(fn ($group) => $group->metrics[0]->denominator, $limited->groups));
        $input->limit = 50;
        $complete = $this->domain($form, 'submissions.analytics', $input);
        $this->assertFalse($complete->truncated);
        $this->assertSame(['2', '1', '2', '3'], array_map(fn ($group) => $group->metrics[0]->value, $complete->groups));
        $this->assertSame(8, array_sum(array_map(fn ($group) => $group->metrics[0]->denominator, $complete->groups)));
        $input->group_by = ['name', 'accepted', 'day'];
        $this->assertCount(3, $this->domain($form, 'submissions.analytics', $input)->groups[0]->keys);
        $this->assertDomainError(ErrorCode::Limit, fn () => $this->domain($form, 'submissions.analytics', $input, new SubmissionReadBudget(groups: 2)));
    }

    public function test_exact_maximum_decimal_sum_and_large_indexed_pages_never_become_sampled_aggregates(): void
    {
        $form = $this->form();
        $maximum = str_repeat('9', 18).'.999999';
        DB::insert("INSERT INTO form_submissions (form_id, status, data, created_at, updated_at)
            SELECT ?, 'completed', jsonb_build_object('amount', ?::numeric),
                TIMESTAMP '2026-09-20 00:00:00', TIMESTAMP '2026-09-20 00:00:00'
            FROM generate_series(1, 10000)", [$form->id, $maximum]);
        $input = $this->summary($form, ['metrics' => [(object) ['kind' => 'sum', 'field_id' => 'amount']]]);
        $sum = $this->domain($form, 'submissions.analytics', $input)->groups[0]->metrics[0];
        $this->assertSame(str_repeat('9', 22).'.99', $sum->value);
        $this->assertSame(10000, $sum->denominator);
        $this->row($form, '{"amount":1}');
        $this->assertDomainError(ErrorCode::Limit, fn () => $this->domain($form, 'submissions.analytics', $input));
        $windowed = clone $input;
        $windowed->created_at = (object) ['from' => '2026-09-20T00:00:00Z', 'before' => '2026-09-20T00:00:01Z'];
        $this->assertSame($sum->value, $this->domain($form, 'submissions.analytics', $windowed)->groups[0]->metrics[0]->value);
        $input->metrics = [(object) ['kind' => 'records']];
        $this->assertSame('10001', $this->domain($form, 'submissions.analytics', $input)->groups[0]->metrics[0]->value);
        $page = $this->domain($form, 'submissions.query', $this->query($form, ['fields' => ['amount'], 'limit' => 2]));
        $this->assertCount(2, $page->items);
        $this->assertNotNull($page->next_cursor);
    }

    public function test_historical_snapshot_and_archived_fields_keep_actual_labels_without_unselected_metadata(): void
    {
        $group = F::field('lines', 'repeater') + ['repeater' => [
            'fields' => [F::field('amount', 'number')],
            'removed_fields' => [F::field('old')],
        ]];
        $form = $this->form([$group], [['id' => 'former', 'name' => 'Archived question', 'type' => 'text']]);
        $id = $this->row($form, '{"former":"Historical answer","lines":[{"amount":123456789012345678.123456,"old":"Old answer","unselected":"CANARY"}]}', meta: [
            'repeaters' => ['version' => 1, 'groups' => [
                'lines' => ['name' => 'Captured group', 'fields' => [
                    ['id' => 'amount', 'name' => 'Captured amount', 'type' => 'number', 'display_template' => 'CANARY'],
                    ['id' => 'old', 'name' => 'Captured old question', 'type' => 'text', 'select' => ['CANARY']],
                ]],
            ]],
            'signature_evidence' => ['secret' => 'CANARY'],
        ]);
        $input = (object) ['workspace_id' => (int) $form->workspace_id, 'form_id' => (int) $form->id,
            'submission_id' => $id, 'fields' => ['former', 'lines::old', 'lines::amount']];
        $data = $this->domain($form, 'submissions.detail', $input);
        $this->assertSame('archived_definition', $data->fields[0]->provenance);
        $this->assertSame('Archived question', $data->fields[0]->name);
        $this->assertSame('Captured group', $data->fields[1]->name);
        $this->assertSame('Captured old question', $data->fields[1]->value->rows[0]->fields[0]->name);
        $this->assertSame('123456789012345678.123456', $data->fields[1]->value->rows[0]->fields[1]->value->value);
        $this->assertStringNotContainsString('CANARY', json_encode($data, JSON_THROW_ON_ERROR));
    }

    public function test_invalid_comparable_values_are_not_hidden_by_zero_matches_or_aggregate_defaults(): void
    {
        $form = $this->form();
        $this->row($form, '{"amount":"not a number","name":"present"}');
        $input = $this->query($form, ['fields' => ['name'], 'filters' => [
            (object) ['field_id' => 'amount', 'operator' => 'gt', 'value' => (object) ['kind' => 'decimal', 'value' => '100']],
        ]]);
        $this->assertDomainError(ErrorCode::UnsupportedContract, fn () => $this->domain($form, 'submissions.query', $input));
        $summary = $this->summary($form, ['metrics' => [(object) ['kind' => 'sum', 'field_id' => 'amount']]]);
        $this->assertDomainError(ErrorCode::UnsupportedContract, fn () => $this->domain($form, 'submissions.analytics', $summary));
        $this->assertDomainError(ErrorCode::UnsupportedContract, fn () => $this->domain($form, 'submissions.query', $this->query($form, ['fields' => ['amount']])));
        $summary->metrics = [(object) ['kind' => 'records']];
        $this->assertSame('1', $this->domain($form, 'submissions.analytics', $summary)->groups[0]->metrics[0]->value);
    }

    public function test_source_and_output_budgets_fail_before_decoding_unbounded_payloads(): void
    {
        $form = $this->form();
        $this->row($form, json_encode(['name' => str_repeat('x', 2048)], JSON_THROW_ON_ERROR));
        $this->assertDomainError(ErrorCode::Limit, fn () => $this->domain($form, 'submissions.query', $this->query($form, ['fields' => ['name']]), new SubmissionReadBudget(sourceBytes: 1024)));
        $fields = array_map(fn ($index) => F::field('field-'.$index), range(1, 100));
        $wide = $this->form($fields);
        $ids = array_column($fields, 'id');
        $this->row($wide, json_encode(array_fill_keys($ids, str_repeat('x', 4096)), JSON_THROW_ON_ERROR));
        $this->assertDomainError(ErrorCode::Limit, fn () => $this->domain($wide, 'submissions.query', $this->query($wide, ['fields' => $ids, 'limit' => 1])));
        $this->assertSame('20s', DB::selectOne("SELECT current_setting('statement_timeout') AS value")->value);
        $this->assertSame(1, DB::selectOne('SELECT 1 AS alive')->alive);
    }

    public function test_scope_indices_are_selective_and_page_query_count_is_independent_of_returned_rows(): void
    {
        $form = $this->form();
        $other = $this->form();
        foreach ([[$form, 5000], [$other, 20000]] as [$target, $size]) {
            DB::insert("INSERT INTO form_submissions (form_id, status, data, created_at, updated_at)
                SELECT ?, 'completed', jsonb_build_object('amount', n),
                    TIMESTAMP '2026-09-20 00:00:00' + make_interval(secs => n),
                    TIMESTAMP '2026-09-20 00:00:00' FROM generate_series(1, ?) AS n", [$target->id, $size]);
        }
        DB::statement('VACUUM (ANALYZE) form_submissions');
        $minimum = DB::table('form_submissions')->where('form_id', $form->id)->min('id');
        $plans = [
            ['form_submissions_scoped_read_index',
                "SELECT id FROM form_submissions WHERE form_id = ? AND status = 'completed' AND id > ? ORDER BY id LIMIT 3",
                [$form->id, $minimum + 1000]],
            ['form_submissions_time_read_index',
                "SELECT count(id) FROM form_submissions WHERE form_id = ? AND status = 'completed' AND created_at >= TIMESTAMP '2026-09-20 00:00:00' AND created_at < TIMESTAMP '2026-09-20 00:01:00'",
                [$form->id]],
        ];
        foreach ($plans as [$index, $sql, $bindings]) {
            $raw = DB::selectOne('EXPLAIN (ANALYZE, FORMAT JSON) '.$sql, $bindings)->{'QUERY PLAN'};
            $plan = json_decode($raw, true, 32, JSON_THROW_ON_ERROR);
            $this->assertStringContainsString($index, $raw);
            $this->assertLessThan(100, $plan[0]['Plan']['Actual Rows']);
        }
        $connection = DB::connection();
        $connection->enableQueryLog();
        try {
            // Each call is its own request in production, so neither reuses the
            // other's schema answers.
            app()->forgetInstance(SchemaPresence::class);
            $connection->flushQueryLog();
            $this->domain($form, 'submissions.query', $this->query($form, ['fields' => ['amount'], 'limit' => 1]));
            $one = count($connection->getQueryLog());
            app()->forgetInstance(SchemaPresence::class);
            $connection->flushQueryLog();
            $page = $this->domain($form, 'submissions.query', $this->query($form, ['fields' => ['amount'], 'limit' => 50]));
            $fifty = count($connection->getQueryLog());
        } finally {
            $connection->disableQueryLog();
            $connection->flushQueryLog();
        }
        $this->assertCount(50, $page->items);
        $this->assertSame($one, $fifty);
        $this->assertLessThanOrEqual(20, $fifty);
        fwrite(STDOUT, "\nSubmission source proof: {$one}/{$fifty} SQL calls for 1/50 rows; both scoped indices selected by actual EXPLAIN ANALYZE.\n");
    }

    public function test_real_oauth_http_keeps_independent_reads_and_rooted_summary_preserves_raw_values(): void
    {
        $this->runtime();
        $form = $this->form();
        $id = $this->row($form, '{"name":"  ","amount":12.5}');
        $this->row($form, '{"name":"","amount":0}');
        $token = $this->token($form, ['submissions.read', 'submissions.aggregate', 'data.sensitive.read'], ['name', 'amount']);
        $tools = $this->rpc($token, 'tools/list', [])->assertOk()->json('result.tools');
        $names = array_column($tools, 'name');
        foreach (['submissions.query', 'submissions.detail'] as $operation) {
            $this->assertContains(OperationRegistry::application()->get($operation)->plannedTool, $names);
        }
        $this->assertNotContains(OperationRegistry::application()->get('submissions.analytics')->plannedTool, $names);
        $input = $this->query($form, ['fields' => ['name'], 'filters' => [
            (object) ['field_id' => 'name', 'operator' => 'eq', 'value' => (object) ['kind' => 'text', 'value' => '  ']],
        ]]);
        $response = $this->tool($token, 'submissions.query', $input)->assertOk()->assertJsonPath('result.isError', false)
            ->assertJsonPath('result.structuredContent.data.items.0.submission_id', $id)
            ->assertJsonPath('result.structuredContent.data.items.0.fields.0.value.value', '  ');
        $this->assertSame($response->json('result.structuredContent'), json_decode($response->json('result.content.0.text'), true, 32, JSON_THROW_ON_ERROR));
        $this->tool($token, 'submissions.detail', (object) [
            'workspace_id' => (int) $form->workspace_id, 'form_id' => (int) $form->id, 'submission_id' => $id, 'fields' => ['amount'],
        ])->assertOk()->assertJsonPath('result.isError', false)->assertJsonPath('result.structuredContent.data.fields.0.value.value', '12.5');
        $summary = $this->summary($form, ['metrics' => [(object) ['kind' => 'sum', 'field_id' => 'amount']]]);
        $this->assertSame('12.5', $this->rooted($token, 'submissions.analytics', $summary)->data->groups[0]->metrics[0]->value);
        $this->tool($token, 'submissions.analytics', $summary)->assertStatus(400)->assertJsonPath('error.code', -32602);
        $this->assertSame(0, DB::transactionLevel());
    }

    public function test_real_http_separates_content_free_counts_from_sensitive_outputs_filters_sorts_and_metrics(): void
    {
        $this->runtime();
        $form = $this->form();
        $this->row($form, '{"name":"private","amount":1}');
        $countOnly = $this->token($form, ['submissions.aggregate'], ['name', 'amount']);
        $records = $this->summary($form, ['metrics' => [(object) ['kind' => 'records']]]);
        $this->assertSame('1', $this->rooted($countOnly, 'submissions.analytics', $records)->data->groups[0]->metrics[0]->value);
        $this->assertRootedDenied(fn () => $this->rooted($countOnly, 'submissions.analytics', $this->summary($form)));
        $dataOnly = $this->token($form, ['submissions.read'], ['name', 'amount']);
        foreach ([
            ['fields' => ['name']],
            ['fields' => ['name'], 'filters' => [(object) ['field_id' => 'amount', 'operator' => 'gt', 'value' => (object) ['kind' => 'decimal', 'value' => '100']]]],
            ['fields' => ['name'], 'order' => [(object) ['field_id' => 'amount', 'direction' => 'asc']]],
        ] as $overrides) {
            $this->tool($dataOnly, 'submissions.query', $this->query($form, $overrides))->assertOk()
                ->assertJsonPath('result.isError', true)->assertJsonPath('result.structuredContent.code', 'forbidden');
        }
    }

    public function test_real_http_conceals_other_tenants_forms_and_submissions_and_rejects_unselected_query_fields(): void
    {
        $this->runtime();
        $form = $this->form();
        $foreign = $this->form();
        $foreignId = $this->row($foreign, '{"name":"FOREIGN_RESPONSE_CANARY"}');
        $token = $this->token($form, ['submissions.read', 'submissions.aggregate', 'data.sensitive.read'], ['name']);
        foreach ([
            $this->query($foreign),
            $this->query($form, ['form_id' => (int) $foreign->id]),
            $this->query($form, ['workspace_id' => (int) $foreign->workspace_id]),
        ] as $input) {
            $this->tool($token, 'submissions.query', $input)->assertOk()->assertJsonPath('result.isError', true)
                ->assertJsonPath('result.structuredContent.code', 'not_found');
        }
        $this->tool($token, 'submissions.detail', (object) [
            'workspace_id' => (int) $form->workspace_id, 'form_id' => (int) $form->id,
            'submission_id' => $foreignId, 'fields' => ['name'],
        ])->assertOk()->assertJsonPath('result.isError', true)->assertJsonPath('result.structuredContent.code', 'not_found');
        foreach ([
            ['fields' => ['amount']],
            ['fields' => ['name'], 'filters' => [(object) ['field_id' => 'amount', 'operator' => 'is_null']]],
            ['fields' => ['name'], 'order' => [(object) ['field_id' => 'amount', 'direction' => 'desc']]],
        ] as $overrides) {
            $this->tool($token, 'submissions.query', $this->query($form, $overrides))->assertOk()
                ->assertJsonPath('result.isError', true)->assertJsonPath('result.structuredContent.code', 'forbidden');
        }
        foreach ([
            ['metrics' => [(object) ['kind' => 'count', 'field_id' => 'amount']]],
            ['group_by' => ['amount']],
        ] as $overrides) {
            $this->assertRootedDenied(fn () => $this->rooted($token, 'submissions.analytics', $this->summary($form, $overrides)));
        }
        $this->tool($token, 'submissions.query', $this->query($form, ['fields' => ['name']]))->assertOk()
            ->assertJsonPath('result.isError', false)->assertJsonPath('result.structuredContent.data.items', []);
    }

    public function test_real_http_cursors_bind_authority_query_window_and_real_definition_revision_and_expire(): void
    {
        $now = time();
        $this->cursors = new CursorCodec(random_bytes(32), function () use (&$now) {
            return $now;
        });
        $this->runtime();
        $form = $this->form();
        $first = $this->row($form, '{"name":"a","amount":1}');
        $second = $this->row($form, '{"name":"b","amount":2}');
        $token = $this->token($form, ['submissions.read', 'data.sensitive.read'], ['name', 'amount']);
        $base = $this->query($form, ['fields' => ['name'], 'limit' => 1, 'created_at' => (object) ['from' => '2025-12-31T21:00:00-03:00']]);
        $response = $this->tool($token, 'submissions.query', $base)->assertOk()->assertJsonPath('result.isError', false)
            ->assertJsonPath('result.structuredContent.data.items.0.submission_id', $first);
        $cursor = $response->json('result.structuredContent.data.next_cursor');
        $this->assertIsString($cursor);
        $next = (object) [...get_object_vars($base), 'cursor' => $cursor, 'created_at' => (object) ['from' => '2026-01-01T00:00:00Z']];
        $this->tool($token, 'submissions.query', $next)->assertOk()->assertJsonPath('result.isError', false)
            ->assertJsonPath('result.structuredContent.data.items.0.submission_id', $second)
            ->assertJsonPath('result.structuredContent.data.next_cursor', null);
        foreach ([
            ['fields' => ['amount']],
            ['limit' => 2],
            ['created_at' => (object) ['from' => '2026-01-01T00:00:00.000001Z']],
            ['order' => [(object) ['field_id' => 'name', 'direction' => 'desc']]],
            ['cursor' => substr($cursor, 0, 8).($cursor[8] === 'A' ? 'B' : 'A').substr($cursor, 9)],
        ] as $changes) {
            $this->tool($token, 'submissions.query', (object) [...get_object_vars($next), ...$changes])->assertOk()
                ->assertJsonPath('result.isError', true)->assertJsonPath('result.structuredContent.code', 'invalid_cursor');
        }
        $narrowed = $this->token($form, ['submissions.read', 'data.sensitive.read'], ['name']);
        $this->tool($narrowed, 'submissions.query', $next)->assertOk()->assertJsonPath('result.structuredContent.code', 'invalid_cursor');
        $now += 301;
        $this->tool($token, 'submissions.query', $next)->assertOk()->assertJsonPath('result.structuredContent.code', 'expired_cursor');
        $now -= 301;
        $revision = $form->definition_revision;
        app(FormDefinitionOperations::class)->locked(
            User::query()->findOrFail($form->creator_id),
            $form,
            $revision,
            fn (Form $locked) => $locked->forceFill(['title' => 'A real intervening owner edit'])->save(),
        );
        $this->assertSame($revision + 1, $form->fresh()->definition_revision);
        $this->tool($token, 'submissions.query', $next)->assertOk()->assertJsonPath('result.structuredContent.code', 'invalid_cursor');
    }

    public function test_real_http_readonly_membership_is_live_and_revoked_connections_cannot_read(): void
    {
        $this->runtime();
        $form = $this->form();
        $this->row($form, '{"name":"owner data"}');
        $viewer = User::factory()->create();
        $workspace = Workspace::query()->findOrFail($form->workspace_id);
        $workspace->users()->attach($viewer->id, ['role' => 'readonly']);
        $viewerToken = $this->token($form, ['submissions.read', 'data.sensitive.read'], ['name'], $viewer);
        $input = $this->query($form, ['fields' => ['name']]);
        $this->tool($viewerToken, 'submissions.query', $input)->assertOk()->assertJsonPath('result.isError', false);
        $workspace->users()->detach($viewer->id);
        $this->tool($viewerToken, 'submissions.query', $input)->assertStatus(401)->assertHeader('WWW-Authenticate');
        $ownerToken = $this->token($form, ['submissions.read', 'data.sensitive.read'], ['name']);
        $this->tool($ownerToken, 'submissions.query', $input)->assertOk()->assertJsonPath('result.isError', false);
        $credential = McpOAuth::context($ownerToken);
        app(McpRevocationService::class)->connection($credential->identifiers()['connection_id']);
        $this->tool($ownerToken, 'submissions.query', $input)->assertStatus(401)->assertHeader('WWW-Authenticate');
    }

    public function test_absent_cursor_key_keeps_detail_and_does_not_change_native_summary_readiness(): void
    {
        $this->runtime(cursor: false);
        $form = $this->form();
        $token = $this->token($form, ['submissions.read', 'submissions.aggregate', 'data.sensitive.read'], ['name']);
        $names = array_column($this->rpc($token, 'tools/list', [])->assertOk()->json('result.tools'), 'name');
        $this->assertNotContains(OperationRegistry::application()->get('submissions.query')->plannedTool, $names);
        $this->assertContains(OperationRegistry::application()->get('submissions.detail')->plannedTool, $names);
        $this->assertNotContains(OperationRegistry::application()->get('submissions.analytics')->plannedTool, $names);
        $this->tool($token, 'submissions.query', $this->query($form))->assertStatus(400)->assertJsonPath('error.code', -32602);
        $this->assertSame('0', $this->rooted($token, 'submissions.analytics', $this->summary($form, [
            'metrics' => [(object) ['kind' => 'records']],
        ]))->data->groups[0]->metrics[0]->value);
    }

    public function test_real_http_limits_and_unexpected_sql_errors_never_disclose_bindings_or_credentials(): void
    {
        $this->runtime(budget: new SubmissionReadBudget(candidateRows: 1));
        $form = $this->form();
        $this->row($form, '{"name":"SQL_PRIVATE_VALUE_CANARY"}');
        $this->row($form, '{"name":"SQL_PRIVATE_VALUE_CANARY"}');
        $token = $this->token($form, ['submissions.read', 'data.sensitive.read'], ['name']);
        $query = $this->query($form, ['fields' => ['name'], 'filters' => [(object) [
            'field_id' => 'name', 'operator' => 'eq', 'value' => (object) ['kind' => 'text', 'value' => 'SQL_PRIVATE_VALUE_CANARY'],
        ]]]);
        $this->tool($token, 'submissions.query', $query)->assertOk()
            ->assertJsonPath('result.isError', true)->assertJsonPath('result.structuredContent.code', 'limit_exceeded');
        DB::beginTransaction();
        try {
            DB::statement('ALTER TABLE form_submissions RENAME TO mcp_test_unavailable_submissions');
            $response = $this->tool($token, 'submissions.query', $query);
            $this->assertSame(-32603, $response->json('error.code'));
            foreach (['SQL_PRIVATE_VALUE_CANARY', 'form_submissions', 'SQLSTATE', 'bindings', $token] as $private) {
                $this->assertStringNotContainsString($private, $response->getContent());
            }
        } finally {
            DB::rollBack();
        }
        $this->assertSame(0, DB::transactionLevel());
    }

    public function test_live_partial_entitlement_does_not_paywall_previously_collected_detail_or_free_response_counts(): void
    {
        config(['formy.pricing_enabled' => true, 'feature-flags.enabled' => true, 'feature-flags.flags.morning_integration.plan_feature' => 'partial_submissions']);
        $this->runtime();
        $form = $this->form();
        $id = $this->row($form, '{"name":"a partial answer"}', status: 'partial');
        $owner = User::query()->findOrFail($form->creator_id);
        $token = $this->token($form, ['submissions.read', 'submissions.aggregate', 'data.sensitive.read'], ['name']);
        $query = $this->query($form, ['fields' => ['name'], 'status' => 'partial']);
        $summary = $this->summary($form, ['status' => 'partial', 'metrics' => [(object) ['kind' => 'records']]]);
        $this->tool($token, 'submissions.query', $query)->assertOk()->assertJsonPath('result.structuredContent.code', 'operation_unavailable');
        try {
            $this->rooted($token, 'submissions.query', $query);
            $this->fail('Partial rows were disclosed without the native feature.');
        } catch (McpRuntimeFailure $exception) {
            $this->assertSame('entitlement_required', $exception->reason);
        }
        FeatureFlags::set($owner, 'morning_integration', true);
        $this->assertSame($id, $this->rooted($token, 'submissions.query', $query)->data->items[0]->submission_id);
        $this->assertSame('1', $this->rooted($token, 'submissions.analytics', $summary)->data->groups[0]->metrics[0]->value);
        FeatureFlags::set($owner, 'morning_integration', false);
        foreach (['submissions.query' => $query, 'submissions.analytics' => $summary] as $operation => $arguments) {
            try {
                $this->rooted($token, $operation, $arguments);
                $this->fail('A removed partial entitlement remained active.');
            } catch (McpRuntimeFailure $exception) {
                $this->assertSame('entitlement_required', $exception->reason);
            }
        }
        $this->tool($token, 'submissions.detail', (object) [
            'workspace_id' => (int) $form->workspace_id, 'form_id' => (int) $form->id, 'submission_id' => $id, 'fields' => ['name'],
        ])->assertOk()->assertJsonPath('result.isError', false)->assertJsonPath('result.structuredContent.data.status', 'partial');
        $summary->status = 'completed';
        $this->assertSame('0', $this->rooted($token, 'submissions.analytics', $summary)->data->groups[0]->metrics[0]->value);
    }

    public function test_real_sql_deadline_restores_the_outer_transaction_and_previous_timeout(): void
    {
        $form = $this->form();
        $this->row($form, '{"name":"a"}');
        config(['database.connections.mcp_submission_blocker' => config('database.connections.'.DB::getDefaultConnection())]);
        $blocker = DB::connection('mcp_submission_blocker');
        $this->assertSame(getenv('MCP_TEST_PG_DATABASE'), $blocker->selectOne('SELECT current_database() AS name')->name);
        $blocker->beginTransaction();
        DB::beginTransaction();
        try {
            $blocker->statement('LOCK TABLE form_submissions IN ACCESS EXCLUSIVE MODE');
            DB::statement("SET LOCAL statement_timeout = '1500ms'");
            try {
                $this->domain($form, 'submissions.query', $this->query($form), new SubmissionReadBudget(statementMilliseconds: 25));
                $this->fail('Expected the real locked SQL statement to time out.');
            } catch (ContractViolation $exception) {
                $this->assertSame(ErrorCode::Limit, $exception->errorCode);
            }
            $this->assertSame(1, DB::transactionLevel());
            $this->assertSame('1500ms', DB::selectOne("SELECT current_setting('statement_timeout') AS timeout")->timeout);
            $this->assertSame(1, DB::selectOne('SELECT 1 AS usable')->usable);
        } finally {
            DB::rollBack();
            $blocker->rollBack();
            DB::purge('mcp_submission_blocker');
        }
        $this->assertSame(1, count($this->domain($form, 'submissions.query', $this->query($form))->items));
    }

    public function test_real_http_historical_repeaters_and_uploads_use_only_selected_safe_metadata(): void
    {
        $this->runtime();
        $form = $this->form(F::properties());
        $id = $this->row(
            $form,
            '{"lines":[{"amount":999999999999999999.999999,"old":"Original response","note":"UNSELECTED_VALUE_CANARY"}],"upload":["https://storage.invalid/private?token=UPLOAD_CANARY"]}',
            meta: ['repeaters' => ['version' => 1, 'groups' => ['lines' => [
                'name' => 'Captured group', 'fields' => [
                    F::field('amount', 'number', ['name' => 'Captured amount']),
                    F::field('old', 'text', ['name' => 'Captured old label']),
                    F::field('note', 'text', ['name' => 'UNSELECTED_METADATA_CANARY']),
                ],
            ]]], 'ip' => 'PRIVATE_IP_CANARY']
        );
        $token = $this->token($form, ['submissions.read', 'data.sensitive.read'], ['lines', 'lines::amount', 'lines::old', 'upload']);
        $response = $this->tool($token, 'submissions.detail', (object) [
            'workspace_id' => (int) $form->workspace_id, 'form_id' => (int) $form->id, 'submission_id' => $id,
            'fields' => ['lines::amount', 'lines::old', 'upload'],
        ])->assertOk()->assertJsonPath('result.isError', false)
            ->assertJsonPath('result.structuredContent.data.fields.0.name', 'Captured group')
            ->assertJsonPath('result.structuredContent.data.fields.0.provenance', 'submission_snapshot')
            ->assertJsonPath('result.structuredContent.data.fields.0.value.rows.0.fields.0.value.value', '999999999999999999.999999')
            ->assertJsonPath('result.structuredContent.data.fields.0.value.rows.0.fields.1.name', 'Captured old label')
            ->assertJsonPath('result.structuredContent.data.fields.1.value.kind', 'redacted')
            ->assertJsonPath('result.structuredContent.data.fields.1.value.reason', 'artifact_reference_unavailable');
        $this->assertStringNotContainsString('CANARY', $response->getContent());
        $childOnly = $this->token($form, ['submissions.read', 'data.sensitive.read'], ['lines::amount']);
        $this->tool($childOnly, 'submissions.query', $this->query($form, ['fields' => ['lines::amount']]))->assertOk()
            ->assertJsonPath('result.structuredContent.code', 'forbidden');
    }

    public function test_corrupt_historical_metadata_fails_closed_without_fabricated_output_or_private_details(): void
    {
        $this->runtime();
        $form = $this->form(F::properties());
        $token = $this->token($form, ['submissions.read', 'data.sensitive.read'], ['lines', 'lines::amount']);
        foreach ([
            ['version' => 2, 'field' => F::field('amount', 'number')],
            ['version' => 1, 'field' => F::field('amount', 'number', ['secret_input' => null])],
            ['version' => 1, 'field' => F::field('amount', 'text')],
        ] as $snapshot) {
            $id = $this->row($form, '{"lines":[{"amount":1}]}', meta: ['repeaters' => [
                'version' => $snapshot['version'],
                'groups' => ['lines' => ['name' => 'PRIVATE_SNAPSHOT_CANARY', 'fields' => [$snapshot['field']]]],
            ]]);
            $response = $this->tool($token, 'submissions.detail', (object) [
                'workspace_id' => (int) $form->workspace_id, 'form_id' => (int) $form->id, 'submission_id' => $id,
                'fields' => ['lines::amount'],
            ]);
            $this->assertSame(-32603, $response->json('error.code'));
            $this->assertArrayNotHasKey('result', $response->json());
            $this->assertStringNotContainsString('CANARY', $response->getContent());
        }
    }

    private function runtime(bool $cursor = true, ?SubmissionReadBudget $budget = null): void
    {
        config(['app.debug' => false, 'mcp.formy.enabled' => true, 'native-entitlements.authority_generation' => 1]);
        NativeEntitlementPostgresTestCase::nativeEvents();
        McpEntitledReads::adoptConfiguration();
        app()->instance(OperationRegistry::class, OperationRegistry::application());
        app()->instance(OperationSchemaRegistry::class, $this->schemas);
        app()->instance(McpTransportPolicy::class, new McpTransportPolicy(allowedOrigins: ['https://client.example.test']));
        app()->instance(McpTransportLimits::class, new McpTransportLimits());
        if ($cursor) {
            app()->instance(CursorCodec::class, $this->cursors);
        }
        if ($budget !== null) {
            app()->instance(SubmissionReadBudget::class, $budget);
        }
        McpRuntimeRegistration::register(app(), SubmissionReadModule::adapters(app()));
        Route::match(['GET', 'HEAD', 'POST', 'DELETE'], '/mcp', FormyMcpResource::class)
            ->middleware(AuthenticateMcp::class)->name('mcp.resource');
        Route::getRoutes()->refreshNameLookups();
    }

    private function token(Form $form, array $grants, ?array $fieldIds = null, ?User $actor = null): string
    {
        $actor ??= User::query()->findOrFail($form->creator_id);
        $client = McpOAuth::client();
        $verifier = Str::random(64);
        $authorization = app(McpAuthorizationService::class);
        $redirect = $authorization->begin((new ServerRequest('GET', '/mcp/oauth/authorize'))->withQueryParams([
            'client_id' => $client['client_id'], 'redirect_uri' => $client['redirect_uris'][0],
            'response_type' => 'code', 'scope' => 'mcp:use '.implode(' ', $grants), 'state' => Str::random(40),
            'resource' => config('mcp.formy.resource_url'), 'code_challenge_method' => 'S256',
            'code_challenge' => rtrim(strtr(base64_encode(hash('sha256', $verifier, true)), '+/', '-_'), '='),
        ]));
        parse_str(parse_url($redirect, PHP_URL_QUERY), $query);
        parse_str(parse_url($redirect, PHP_URL_FRAGMENT), $fragment);
        $browserHash = hash('sha256', Str::random(64));
        $bound = $authorization->bind($actor, $query['request_id'], $fragment['handoff'], $browserHash);
        $decision = $authorization->decide($actor, $query['request_id'], $browserHash, [
            'decision' => 'approve', 'decision_token' => $bound['decision_token'],
            'authority' => ['account_grants' => [], 'workspaces' => [[
                'workspace_id' => (int) $form->workspace_id, 'grants' => $grants,
                'forms' => [['form_id' => (int) $form->id, 'field_ids' => $fieldIds]],
            ]]],
        ]);
        parse_str(parse_url($decision['redirect_url'], PHP_URL_QUERY), $callback);
        $issued = app(McpTokenService::class)->exchange((new ServerRequest('POST', '/mcp/oauth/token'))->withParsedBody([
            'client_id' => $client['client_id'], 'grant_type' => 'authorization_code', 'resource' => config('mcp.formy.resource_url'),
            'code' => $callback['code'], 'code_verifier' => $verifier, 'redirect_uri' => $client['redirect_uris'][0],
        ]));

        return json_decode((string) $issued->getBody(), true, 32, JSON_THROW_ON_ERROR)['access_token'];
    }

    private function tool(string $token, string $operation, stdClass $arguments): TestResponse
    {
        return $this->rpc($token, 'tools/call', ['name' => OperationRegistry::application()->get($operation)->plannedTool, 'arguments' => $arguments]);
    }

    private function rooted(string $token, string $operation, stdClass $arguments): stdClass
    {
        return McpEntitledReads::read(McpOAuth::context($token), $operation, $arguments);
    }

    private function assertRootedDenied(\Closure $read): void
    {
        try {
            $read();
            $this->fail('Sensitive or unselected data was authorized.');
        } catch (McpOAuthException $exception) {
            $this->assertSame('insufficient_scope', $exception->error);
        } catch (McpRuntimeFailure $exception) {
            $this->assertSame('access_denied', $exception->reason);
        } catch (ContractViolation $exception) {
            $this->assertSame(ErrorCode::Forbidden, $exception->errorCode);
        }
    }

    private function rpc(string $token, string $method, array $parameters): TestResponse
    {
        McpOAuth::resetAuth();
        $parameters['_meta'] = (object) [
            'io.modelcontextprotocol/protocolVersion' => '2026-07-28',
            'io.modelcontextprotocol/clientInfo' => (object) ['name' => 'PostgreSQL submission qualification', 'version' => '1'],
            'io.modelcontextprotocol/clientCapabilities' => new stdClass(),
        ];
        $headers = [
            'CONTENT_TYPE' => 'application/json', 'HTTP_ACCEPT' => 'application/json, text/event-stream',
            'HTTP_AUTHORIZATION' => 'Bearer '.$token, 'HTTP_MCP_PROTOCOL_VERSION' => '2026-07-28', 'HTTP_MCP_METHOD' => $method,
        ];
        if ($method === 'tools/call') {
            $headers['HTTP_MCP_NAME'] = $parameters['name'];
        }

        return $this->call('POST', '/mcp', server: $headers, content: json_encode([
            'jsonrpc' => '2.0', 'id' => 1, 'method' => $method, 'params' => (object) $parameters,
        ], JSON_THROW_ON_ERROR));
    }

    private function assertDomainError(ErrorCode $code, \Closure $operation): void
    {
        try {
            $operation();
            $this->fail('Expected the bounded domain read to be rejected.');
        } catch (ContractViolation $exception) {
            $this->assertSame($code, $exception->errorCode);
        }
        $this->assertSame(0, DB::transactionLevel());
    }

    private function form(?array $properties = null, array $removed = []): Form
    {
        $user = User::factory()->create();
        $workspace = Workspace::factory()->create();
        $workspace->users()->attach($user, ['role' => 'admin']);

        return Form::factory()->forWorkspace($workspace)->createdBy($user)->create([
            'slug' => 'submissions-'.Str::uuid(),
            'properties' => $properties ?? [F::field('name'), F::field('amount', 'number'), F::field('accepted', 'checkbox'), F::field('day', 'date')],
            'removed_properties' => $removed,
        ])->fresh();
    }

    private function row(Form $form, string $data, string $status = 'completed', string $created = '2026-09-20 01:30:10', ?array $meta = null): int
    {
        return DB::table('form_submissions')->insertGetId([
            'form_id' => $form->id, 'status' => $status, 'data' => $data,
            'meta' => $meta === null ? null : json_encode($meta, JSON_THROW_ON_ERROR),
            'created_at' => $created, 'updated_at' => $created,
        ]);
    }

    private function query(Form $form, array $overrides = []): stdClass
    {
        return F::query($overrides + ['workspace_id' => (int) $form->workspace_id, 'form_id' => (int) $form->id]);
    }

    private function summary(Form $form, array $overrides = []): stdClass
    {
        return (object) ($overrides + [
            'workspace_id' => (int) $form->workspace_id, 'form_id' => (int) $form->id, 'status' => 'completed',
            'filters' => [], 'group_by' => [], 'metrics' => [(object) ['kind' => 'count', 'field_id' => 'amount']], 'limit' => 10,
        ]);
    }

    private function domain(Form $fixture, string $operation, stdClass $arguments, ?SubmissionReadBudget $budget = null): stdClass
    {
        return DB::transaction(function () use ($fixture, $operation, $arguments, $budget) {
            $form = Form::query()->select(['id', 'workspace_id', 'definition_revision'])->whereKey($fixture->id)->lockForUpdate()->firstOrFail();
            $this->assertSame(['id', 'workspace_id', 'definition_revision'], array_keys($form->getAttributes()));
            $reader = new ScopedSubmissionReader(app(DatabaseManager::class), $this->contracts, new SubmissionProjector($this->schemas), $budget ?? new SubmissionReadBudget());
            $this->assertTrue($reader->available());
            $input = $this->contracts->inputShape($operation, $arguments);
            $references = SubmissionReadFields::references($input);
            $definitions = $reader->definitions($form, $references);
            $available = (new SubmissionReadFields($this->contracts))->definitions($definitions);
            $selection = new FieldSelection(
                (int) $form->workspace_id,
                (int) $form->id,
                $form->definition_revision,
                array_map(fn ($id) => $available[$id], $references),
                sensitiveReadAllowed: $references !== []
            );
            $input = $this->contracts->input($operation, $input, $selection);
            if ($operation === 'submissions.query') {
                $query = clone $input;
                unset($query->cursor);
                $binding = new CursorBinding($operation, 1, str_repeat('a', 64), $query, $selection);
                $position = $input->cursor === null ? null : $this->cursors->decode($input->cursor, $binding);
                $page = $reader->page($form, $selection, $input, $definitions, $position);
                $data = (object) ['items' => $page->items, 'next_cursor' => $page->nextPosition === null ? null : $this->cursors->encode($binding, $page->nextPosition)];
            } else {
                $data = match ($operation) {
                    'submissions.detail' => $reader->detail($form, $selection, $input, $definitions),
                    'submissions.analytics' => $reader->analytics($form, $selection, $input, $definitions),
                };
            }

            return (new ResultEnvelope($this->schemas, $this->contracts))->make($operation, 'read', $data, $selection, $input)->data;
        });
    }

    private function freeze(Form $fixture, stdClass $input, ?array $rowIds = null, int $maxRows = 500, int $maxBytes = 65536): ExportSnapshot
    {
        return DB::transaction(function () use ($fixture, $input, $rowIds, $maxRows, $maxBytes): ExportSnapshot {
            $form = Form::query()->select(['id', 'workspace_id', 'definition_revision'])->whereKey($fixture->id)->lockForUpdate()->firstOrFail();
            $reader = new ScopedSubmissionReader(app(DatabaseManager::class), $this->contracts, new SubmissionProjector($this->schemas));
            $references = SubmissionReadFields::references($input);
            $definitions = $reader->definitions($form, $references);
            $available = (new SubmissionReadFields($this->contracts))->definitions($definitions);
            $selection = new FieldSelection(
                (int) $form->workspace_id,
                (int) $form->id,
                $form->definition_revision,
                array_map(fn (string $id) => $available[$id], $references),
                sensitiveReadAllowed: true,
            );
            $read = $reader->snapshot($form, $selection, $input, $definitions, $rowIds, $maxRows, $maxBytes);

            return ExportSnapshot::capture($read, $selection, $input->fields, $this->contracts);
        });
    }

    private function scalar(string $type, string $data): stdClass
    {
        $field = new SubmissionSqlField(FieldDefinition::fromStored(F::field('value', $type)), 0);
        [$sql, $bindings] = $field->select();

        return DB::selectOne("SELECT {$field->validValue()} AS valid, {$field->rank()} AS rank,
            {$field->groupKind()} AS kind, {$field->scalarText()} AS text
            FROM (SELECT {$sql} FROM (SELECT ?::jsonb AS data) AS source) AS extracted", [...$bindings, $data]);
    }

    private function atoms(FieldSelection $selection, array $ids, string $data): stdClass
    {
        [$sql, $bindings] = SubmissionSqlProjection::select($selection, $ids);
        $row = DB::selectOne("SELECT {$sql} AS payload FROM (SELECT ?::jsonb AS data) AS source", [...$bindings, $data]);

        return json_decode($row->payload, false, 16, JSON_THROW_ON_ERROR);
    }
}
