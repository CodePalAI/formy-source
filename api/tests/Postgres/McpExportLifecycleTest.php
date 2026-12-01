<?php

namespace Tests\Postgres;

use App\Http\Controllers\Mcp\McpApprovalController;
use App\Http\Middleware\Mcp\AuthenticateMcpBrowser;
use App\Logging\RedactMcpLogs;
use App\Models\Mcp\McpArtifact;
use App\Models\Mcp\McpConnection;
use App\Models\Mcp\McpExportSource;
use App\Models\Mcp\McpOAuthPrincipal;
use App\Models\Mcp\McpOperation;
use App\Models\Mcp\McpOutboxEffect;
use App\Models\UserWorkspace;
use App\Service\Forms\DeleteFormSubmission;
use App\Service\Mcp\Artifacts\ArtifactMaintenance;
use App\Service\Mcp\Artifacts\ArtifactState;
use App\Service\Mcp\Artifacts\EncryptedArtifactStore;
use App\Service\Mcp\Artifacts\ExportLifecycleRegistration;
use App\Service\Mcp\Artifacts\ArtifactFailure;
use App\Service\Mcp\Auth\McpCredentialValidator;
use App\Service\Mcp\Auth\McpCredentialReference;
use App\Service\Mcp\Auth\McpConsentService;
use App\Service\Mcp\Auth\McpOAuthException;
use App\Service\Mcp\Auth\McpRevocationService;
use App\Service\Mcp\Auth\McpTokenService;
use App\Service\Mcp\Exports\ExportComponents;
use App\Service\Mcp\Exports\ExportFormat;
use App\Service\Mcp\Exports\ExportPlan;
use App\Service\Mcp\Contracts\Grant;
use App\Service\Mcp\Operations\EffectState;
use App\Service\Mcp\Operations\OperationException;
use App\Service\Mcp\Operations\OperationFailure;
use App\Service\Mcp\Operations\OperationLedger;
use App\Service\Mcp\Operations\OperationMaintenance;
use App\Service\Mcp\Operations\StoredOperation;
use App\Service\Mcp\Observability\McpPrivateExecutionFailure;
use App\Service\Mcp\Schemas\ContractViolation;
use App\Service\Mcp\Schemas\ErrorCode;
use App\Service\Mcp\Schemas\OperationSchemaRegistry;
use App\Service\Mcp\Schemas\ResultEnvelope;
use App\Service\Mcp\Schemas\SafeContractValidator;
use Carbon\Carbon;
use Carbon\CarbonImmutable;
use Illuminate\Contracts\Http\Kernel;
use Illuminate\Events\Dispatcher;
use Illuminate\Filesystem\Filesystem;
use Illuminate\Http\Request;
use Illuminate\Queue\WorkerOptions;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Queue;
use Monolog\Handler\TestHandler;
use Monolog\LogRecord;
use PHPUnit\Framework\Attributes\DataProvider;
use Nyholm\Psr7\ServerRequest;
use stdClass;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\Process\InputStream;
use Symfony\Component\Process\Process;
use Tests\Helpers\McpExports;
use Tests\Helpers\McpExportTestDisk;
use Tests\Helpers\McpOAuth;
use Tests\Helpers\McpOperationsPostgresTestCase;
use Tests\Helpers\McpWorkerOutput;
use Tests\Helpers\McpXlsxOracle;

final class McpExportLifecycleTest extends McpOperationsPostgresTestCase
{
    protected bool $durable = true;

    private string $root;

    private ExportComponents $components;

    private EncryptedArtifactStore $store;

    private McpExportTestDisk $disk;

    protected function setUp(): void
    {
        parent::setUp();
        $this->root = dirname(getenv('APP_CONFIG_CACHE')).'/exports-'.bin2hex(random_bytes(12));
        $this->assertTrue(mkdir($this->root, 0700));
        file_put_contents($this->root.'/.test-owner', hash('sha256', __FILE__));
        [$this->components, $this->store, $this->disk] = McpExports::configure($this->root);
        config([
            'app.debug' => false, 'queue.default' => 'database', 'queue.connections.database.connection' => 'pgsql',
            'queue.failed.database' => 'pgsql', 'mcp.formy.oauth.registration_profiles.synthetic-web.max_clients' => 100,
        ]);
        app()->forgetInstance('queue');
        Queue::clearResolvedInstance('queue');
        $this->assertInstanceOf(Dispatcher::class, Event::getFacadeRoot());
        $this->assertTrue($this->components->tool->ready(), 'The real export stack must be completely composed, not a fake adapter or event dispatcher.');
    }

    protected function tearDown(): void
    {
        try {
            foreach ($this->workers as $worker) {
                if ($worker['process']->isRunning()) {
                    $worker['process']->stop(0.2);
                }
            }
            if (isset($this->root) && is_dir($this->root)) {
                $this->assertSame(hash('sha256', __FILE__), file_get_contents($this->root.'/.test-owner'));
                $this->assertTrue((new Filesystem())->deleteDirectory($this->root));
            }
        } finally {
            parent::tearDown();
        }
    }

    #[DataProvider('exportFormats')]
    public function test_actual_approval_private_queue_and_same_connection_download_produce_exact_captured_bytes(string $format): void
    {
        $fixture = McpExports::fixture(format: $format);
        $input = McpExports::input($fixture);
        $started = $this->start($fixture, $input);
        $operation = McpOperation::findOrFail($started->receipt->operation_id);
        $sealed = ExportPlan::fromProposal(app(StoredOperation::class)->proposal($operation))->value();
        $this->assertSame('awaiting_approval', $operation->state);
        $this->assertSame(1, $operation->execution_authority_version);
        $this->assertFalse($operation->executionGrant()->exists());
        $this->assertSame([$fixture['row_id']], McpExportSource::findOrFail($operation->id)->row_ids);
        $this->assertFalse(McpArtifact::where('operation_id', $operation->id)->exists());
        $this->assertSame([], $this->disk->allFiles());
        $this->assertStringNotContainsString('PRIVATE_EXPORT_CANARY', json_encode($started, JSON_THROW_ON_ERROR));
        $this->assertStringNotContainsString('PRIVATE_EXPORT_CANARY', $operation->proposal_ciphertext);
        $this->assertSame($operation->id, $this->start($fixture, $input)->receipt->operation_id);
        $this->approveExport($fixture, $started);
        $this->assertTrue($operation->fresh()->executionGrant()->exists());
        $artifact = McpArtifact::where('operation_id', $operation->id)->firstOrFail();
        $pending = app(OperationLedger::class)->result($fixture['context'], $operation->id)->result;
        $this->assertSame('pending', $pending->state);
        $this->assertObjectNotHasProperty('artifact', $pending);
        $this->assertSame([], $this->disk->allFiles());
        $this->work($operation);
        $this->assertSame('succeeded', $operation->fresh()->state);
        $this->assertSame(1, $this->disk->writes);
        $this->assertSame(EffectState::Succeeded, $operation->effects()->sole()->state);
        $this->assertSame(ArtifactState::Available, $artifact->fresh()->state);
        $this->assertSame('private', $this->disk->getVisibility($this->disk->allFiles()[0]));
        $this->assertStringNotContainsString('PRIVATE_EXPORT_CANARY', $this->disk->get($this->disk->allFiles()[0]));
        $result = app(OperationLedger::class)->result($fixture['context'], $operation->id)->result;
        $this->assertSame('available', $result->state);
        $this->assertSame($artifact->id, $result->artifact->artifact_id);
        $beforeMetadata = $artifact->fresh()->getRawOriginal();
        $metadataInput = (object) ['artifact_id' => $artifact->id];
        $authorization = $this->components->metadata->authorize($fixture['context'], $metadataInput);
        $this->assertSame(['amount', 'name'], $authorization->targets[0]->fieldIds);
        $metadata = $this->components->metadata->read($fixture['context'], $metadataInput, $authorization);
        $schemas = app(OperationSchemaRegistry::class);
        $envelope = (new ResultEnvelope($schemas, new SafeContractValidator($schemas)))
            ->make('artifacts.redeem', 'read', $metadata->data, $metadata->fields, $metadataInput);
        $this->assertSame($artifact->id, $envelope->data->artifact_id);
        $this->assertStringNotContainsString('PRIVATE_EXPORT_CANARY', json_encode($envelope, JSON_THROW_ON_ERROR));
        $this->assertSame($beforeMetadata, $artifact->fresh()->getRawOriginal());
        $response = $this->download($fixture['tokens']['access_token'], $artifact->id);
        $this->assertSame(200, $response->getStatusCode());
        $this->assertSame($sealed->bytes, strlen($response->getContent()));
        $this->assertSame($sealed->content_hash, hash('sha256', $response->getContent()));
        if ($format === 'xlsx') {
            $table = McpXlsxOracle::read($response->getContent());
            $this->assertSame((string) $fixture['row_id'], $table['rows'][0][0]);
            $this->assertSame('PRIVATE_EXPORT_CANARY', json_decode($table['rows'][0][3], false, 32, JSON_THROW_ON_ERROR)->value->value);
            $this->assertSame('999999999999999999.999999', json_decode($table['rows'][0][4], false, 32, JSON_THROW_ON_ERROR)->value->value);
            $this->assertStringNotContainsString('source_digest', $response->getContent());
        } else {
            $document = json_decode($response->getContent(), false, 32, JSON_THROW_ON_ERROR);
            $this->assertSame('PRIVATE_EXPORT_CANARY', $document->rows[0]->fields[0]->value->value);
            $this->assertSame('999999999999999999.999999', $document->rows[0]->fields[1]->value->value);
            $this->assertObjectNotHasProperty('source_digest', $document);
        }
        $this->assertSame('nosniff', $response->headers->get('X-Content-Type-Options'));
        $this->assertStringContainsString('no-store', $response->headers->get('Cache-Control'));
        $this->assertStringContainsString('attachment;', $response->headers->get('Content-Disposition'));
        $this->assertSame('none', $response->headers->get('Accept-Ranges'));
        $this->assertSame($artifact->expires_at->getTimestamp(), $artifact->fresh()->expires_at->getTimestamp());
        $this->assertSame(401, $this->download('', $artifact->id)->getStatusCode());
        $other = McpExports::tokens($fixture['user'], $fixture['workspace'], $fixture['form'], $fixture['browser'], McpExports::grants(), ['name', 'amount']);
        $this->assertGreaterThanOrEqual(400, $this->download($other['tokens']['access_token'], $artifact->id)->getStatusCode());
    }

    #[DataProvider('exportFormats')]
    public function test_native_source_erasure_prunes_pending_captured_payload_after_commit_and_survives_disabled_exposure(string $format): void
    {
        $fixture = McpExports::fixture(format: $format);
        $started = $this->start($fixture, McpExports::input($fixture));
        $operation = McpOperation::findOrFail($started->receipt->operation_id);
        config(['mcp.formy.enabled' => false]);
        $this->assertTrue(ExportLifecycleRegistration::installed(app()));
        DB::transaction(function () use ($fixture, $operation): void {
            $this->assertSame([$fixture['row_id']], $this->deleteSource($fixture));
            $this->assertNull($operation->fresh()->payload_pruned_at);
            $this->assertTrue(McpExportSource::whereKey($operation->id)->exists());
        });
        $this->assertNotNull($operation->fresh()->payload_pruned_at);
        $this->assertNull($operation->fresh()->proposal_ciphertext);
        $this->assertFalse(McpExportSource::whereKey($operation->id)->exists());
        $this->assertSame([], $this->disk->allFiles());
    }

    #[DataProvider('exportFormats')]
    public function test_native_source_erasure_removes_completed_private_file_and_preserves_late_write_tombstone(string $format): void
    {
        $fixture = McpExports::fixture(format: $format);
        $operation = $this->completeExport($fixture);
        $artifact = McpArtifact::where('operation_id', $operation->id)->sole();
        $ciphertext = $this->disk->get($this->disk->allFiles()[0]);
        $key = $this->disk->allFiles()[0];
        $this->assertSame([$fixture['row_id']], $this->deleteSource($fixture));
        $this->assertSame(ArtifactState::Purged, $artifact->fresh()->state);
        $this->assertSame([], $this->disk->allFiles());
        $this->assertNotNull($operation->fresh()->payload_pruned_at);
        $this->disk->put($key, $ciphertext, ['visibility' => 'private']);
        app(ArtifactMaintenance::class)->purge($artifact->id);
        $this->assertSame([], $this->disk->allFiles());
        $this->assertSame(ArtifactState::Purged, $artifact->fresh()->state);
        $this->assertGreaterThanOrEqual(400, $this->download($fixture['tokens']['access_token'], $artifact->id)->getStatusCode());
    }

    #[DataProvider('exportFormats')]
    public function test_storage_acknowledgement_loss_reconciles_exact_bytes_without_a_second_write(string $format): void
    {
        $fixture = McpExports::fixture(format: $format);
        $this->disk->loseWriteAcknowledgement = true;
        $operation = $this->completeExport($fixture);
        $this->assertSame(1, $this->disk->writes);
        $this->assertGreaterThanOrEqual(1, $this->disk->reads);
        $this->assertSame('succeeded', $operation->fresh()->state);
    }

    #[DataProvider('exportFormats')]
    public function test_fresh_scheduled_process_erases_real_exports_without_a_module_or_public_exposure(string $format): void
    {
        $fixture = McpExports::fixture(format: $format);
        $operation = $this->completeExport($fixture);
        $artifact = McpArtifact::where('operation_id', $operation->id)->sole();
        $this->assertSame($this->root.'/objects', $this->disk->getConfig()['root']);
        $this->assertCount(1, $this->disk->allFiles());
        config(['mcp.formy.enabled' => false, 'mcp.formy.oauth.enabled' => false, 'mcp.formy.artifacts.enabled' => false]);
        $workers = $this->startWorkers([['maintain_without_domain', ['at' => now()->addHours(2)->toIso8601String()]]]);
        $result = $this->results($workers)[0];
        $this->assertSame(0, $result['exit_code']);
        $this->assertFalse($result['domain_bound']);
        $this->assertFalse($result['adapter_registered']);
        $this->assertTrue($result['lifecycle_installed']);
        $this->assertTrue($result['store_qualified']);
        $this->assertSame(['sources', 'artifacts'], array_keys($result['counts']));
        $this->assertIsInt($result['counts']['sources']);
        $this->assertIsInt($result['counts']['artifacts']);
        $this->assertSame(ArtifactState::Purged, $artifact->fresh()->state);
        $this->assertNotNull($operation->fresh()->payload_pruned_at);
        $this->assertFalse(McpExportSource::whereKey($operation->id)->exists());
        $this->assertSame([], $this->disk->allFiles());
    }

    public function test_missing_configured_storage_never_reports_retained_artifacts_as_cleaned(): void
    {
        $fixture = McpExports::fixture();
        $operation = $this->completeExport($fixture);
        $artifact = McpArtifact::where('operation_id', $operation->id)->sole();
        $before = $artifact->getAttributes();
        $ciphertext = $this->disk->get($this->disk->allFiles()[0]);
        app()->offsetUnset(ArtifactMaintenance::class);
        $this->assertNull(config('mcp.formy.artifacts.disk'));
        try {
            Artisan::call('mcp:artifacts:maintain');
            $this->fail('Unconfigured retained artifact storage must fail privately, not report a successful empty cleanup.');
        } catch (McpPrivateExecutionFailure $failure) {
            $this->assertStringNotContainsString($artifact->id, $failure->getMessage());
            $this->assertStringNotContainsString($this->root, $failure->getMessage());
        }
        $this->assertSame($before, $artifact->fresh()->getAttributes());
        $this->assertNull($operation->fresh()->payload_pruned_at);
        $this->assertSame($ciphertext, $this->disk->get($this->disk->allFiles()[0]));
    }

    #[DataProvider('exportFormats')]
    public function test_post_write_source_erasure_never_publishes_a_result_and_leaves_no_private_payload_or_file(string $format): void
    {
        $fixture = McpExports::fixture(format: $format);
        $started = $this->start($fixture, McpExports::input($fixture));
        $this->approveExport($fixture, $started);
        $operation = McpOperation::findOrFail($started->receipt->operation_id);
        $this->disk->afterWrite = function () use ($fixture): void {
            $this->disk->afterWrite = null;
            $this->assertSame([$fixture['row_id']], $this->deleteSource($fixture));
        };
        $this->work($operation);
        $this->assertNotSame('succeeded', $operation->fresh()->state);
        $this->assertNotNull($operation->fresh()->payload_pruned_at);
        $this->assertSame([], $this->disk->allFiles());
        $this->assertSame(ArtifactState::Purged, McpArtifact::where('operation_id', $operation->id)->sole()->state);
    }

    #[DataProvider('exportFormats')]
    public function test_changed_captured_value_is_stale_and_never_rebased_before_approval(string $format): void
    {
        $fixture = McpExports::fixture(format: $format);
        $started = $this->start($fixture, McpExports::input($fixture));
        $operation = McpOperation::findOrFail($started->receipt->operation_id);
        DB::table('form_submissions')->where('id', $fixture['row_id'])->update(['data' => '{"name":"CHANGED_PRIVATE_CANARY","amount":1}']);
        $decision = $this->decisionBody($fixture, $started);
        $response = $this->browser($fixture['browser'], '/mcp/approvals/'.$decision['approval_id'].'/decision', $decision['body']);
        $this->assertSame(409, $response['status']);
        $this->assertSame('stale_proposal', $response['body']['error']);
        $this->assertSame('stale', $operation->fresh()->state);
        $this->assertSame($started->receipt->operation_id, $operation->fresh()->id);
        $this->assertFalse($operation->executionGrant()->exists());
        $this->assertSame([], $this->disk->allFiles());
    }

    #[DataProvider('exportFormats')]
    public function test_zero_matching_rows_still_require_export_sensitive_and_query_field_grants(string $format): void
    {
        foreach (['data.export', 'operations.read', 'data.sensitive.read'] as $missing) {
            $fixture = McpExports::fixture(array_values(array_diff(McpExports::grants(), [$missing])), format: $format);
            $input = McpExports::input($fixture, [
                'selection' => (object) [
                    'kind' => 'query', 'created_at' => (object) ['from' => '2001-01-01T00:00:00Z', 'before' => '2001-01-02T00:00:00Z'],
                    'filters' => [], 'order' => [],
                ],
            ]);
            try {
                $this->start($fixture, $input);
                $this->fail('No empty-result shortcut may bypass the original disclosure/action scope.');
            } catch (McpOAuthException|ContractViolation $failure) {
                $this->assertSame(
                    $failure instanceof ContractViolation ? ErrorCode::Forbidden : 'insufficient_scope',
                    $failure instanceof ContractViolation ? $failure->errorCode : $failure->error,
                );
            }
            $this->assertFalse($this->components->tool->discoverable($fixture['context']));
        }
        $fixture = McpExports::fixture(fields: ['name'], format: $format);
        $input = McpExports::input($fixture, [
            'fields' => ['name'], 'selection' => (object) [
                'kind' => 'query', 'created_at' => (object) ['from' => '2001-01-01T00:00:00Z', 'before' => '2001-01-02T00:00:00Z'],
                'filters' => [(object) ['field_id' => 'amount', 'operator' => 'eq', 'value' => (object) ['kind' => 'decimal', 'value' => '1']]],
                'order' => [],
            ],
        ]);
        $this->expectException(ContractViolation::class);
        $this->start($fixture, $input);
    }

    #[DataProvider('exportFormats')]
    public function test_readonly_role_can_export_granted_visible_source_without_becoming_a_form_writer(string $format): void
    {
        $fixture = McpExports::fixture(role: 'readonly', format: $format);
        $operation = $this->completeExport($fixture);
        $this->assertSame('succeeded', $operation->state);
        $this->assertSame('readonly', UserWorkspace::where('user_id', $fixture['user']->id)->where('workspace_id', $fixture['workspace']->id)->value('role'));
        $this->assertFalse($fixture['user']->can('update', $fixture['form']));
    }

    #[DataProvider('exportFormats')]
    public function test_download_rechecks_revocation_after_file_read_and_before_releasing_plaintext(string $format): void
    {
        $fixture = McpExports::fixture(format: $format);
        $operation = $this->completeExport($fixture);
        $artifact = McpArtifact::where('operation_id', $operation->id)->sole();
        $this->disk->beforeRead = function () use ($fixture): void {
            $this->disk->beforeRead = null;
            app(McpRevocationService::class)->accessToken($fixture['context']->tokenId);
        };
        $response = $this->download($fixture['tokens']['access_token'], $artifact->id);
        $this->assertGreaterThanOrEqual(400, $response->getStatusCode());
        $this->assertStringNotContainsString('PRIVATE_EXPORT_CANARY', $response->getContent());
    }

    #[DataProvider('exportFormats')]
    public function test_same_scope_refresh_allows_retained_result_but_explicit_original_access_revocation_denies_it(string $format): void
    {
        $fixture = McpExports::fixture(format: $format);
        $operation = $this->completeExport($fixture);
        $artifact = McpArtifact::where('operation_id', $operation->id)->sole();
        $tokens = $this->refresh($fixture);
        $this->assertSame(200, $this->download($tokens['access_token'], $artifact->id)->getStatusCode());
        app(McpRevocationService::class)->accessToken($fixture['context']->tokenId);
        $response = $this->download($tokens['access_token'], $artifact->id);
        $this->assertGreaterThanOrEqual(400, $response->getStatusCode());
        $this->assertStringNotContainsString('PRIVATE_EXPORT_CANARY', $response->getContent());
    }

    #[DataProvider('exportFormats')]
    public function test_approval_requires_fresh_human_verification_and_idempotency_never_changes_the_captured_plan(string $format): void
    {
        $fixture = McpExports::fixture(format: $format);
        $input = McpExports::input($fixture);
        $started = $this->start($fixture, $input);
        $operation = McpOperation::findOrFail($started->receipt->operation_id);
        $decision = $this->decisionBody($fixture, $started);
        $unverified = $decision['body'];
        unset($unverified['password']);
        $response = $this->browser($fixture['browser'], '/mcp/approvals/'.$decision['approval_id'].'/decision', $unverified);
        $this->assertSame(403, $response['status']);
        $this->assertSame('reauthentication_required', $response['body']['error']);
        $this->assertFalse($operation->executionGrant()->exists());
        $this->assertFalse(McpArtifact::where('operation_id', $operation->id)->exists());
        $changed = clone $input;
        $changed->format = 'csv';
        try {
            $this->start($fixture, $changed);
            $this->fail('An idempotency replay cannot replace the original export.');
        } catch (OperationException $failure) {
            $this->assertSame(OperationFailure::IdempotencyConflict, $failure->failure);
        }
        $this->assertSame([], $this->disk->allFiles());
        $response = $this->browser($fixture['browser'], '/mcp/approvals/'.$decision['approval_id'].'/decision', $decision['body']);
        $this->assertSame(200, $response['status']);
        $this->work($operation);
        $this->assertSame('succeeded', $operation->fresh()->state);
    }

    #[DataProvider('exportFormats')]
    public function test_new_query_matches_are_excluded_and_unreferenced_value_changes_do_not_rebase_the_snapshot(string $format): void
    {
        $fixture = McpExports::fixture(format: $format);
        $input = McpExports::input($fixture, [
            'selection' => (object) ['kind' => 'query', 'filters' => [], 'order' => []],
        ]);
        $started = $this->start($fixture, $input);
        McpExports::row($fixture['form'], '{"name":"LATER_ROW_CANARY","amount":1}');
        DB::table('form_submissions')->where('id', $fixture['row_id'])->update([
            'data' => '{"name":"PRIVATE_EXPORT_CANARY","amount":999999999999999999.999999,"unselected":"UNSELECTED_CANARY"}',
        ]);
        $this->approveExport($fixture, $started);
        $operation = McpOperation::findOrFail($started->receipt->operation_id);
        $this->work($operation);
        $artifact = McpArtifact::where('operation_id', $operation->id)->sole();
        $response = $this->download($fixture['tokens']['access_token'], $artifact->id);
        $this->assertSame(200, $response->getStatusCode());
        if ($format === 'xlsx') {
            $table = McpXlsxOracle::read($response->getContent());
            $this->assertCount(1, $table['rows']);
            $this->assertSame((string) $fixture['row_id'], $table['rows'][0][0]);
        } else {
            $document = json_decode($response->getContent(), false, 32, JSON_THROW_ON_ERROR);
            $this->assertCount(1, $document->rows);
            $this->assertSame($fixture['row_id'], $document->rows[0]->submission_id);
        }
        $this->assertStringNotContainsString('LATER_ROW_CANARY', $response->getContent());
        $this->assertStringNotContainsString('UNSELECTED_CANARY', $response->getContent());
    }

    #[DataProvider('tableFormats')]
    public function test_tabular_exports_selected_historical_repeaters_as_typed_cells_without_upload_bearer_values(string $format): void
    {
        $fixture = McpExports::fixture();
        $rowId = McpExports::row(
            $fixture['form'],
            '{"lines":[{"amount":999999999999999999.999999,"old":"=HYPERLINK(private)","note":"UNSELECTED_CANARY"}],"upload":["https://private.example.test/?token=UPLOAD_CANARY"]}',
            ['repeaters' => ['version' => 1, 'groups' => ['lines' => [
                'name' => 'Historical lines', 'fields' => [
                    ['id' => 'amount', 'type' => 'number', 'name' => 'Historical amount'],
                    ['id' => 'old', 'type' => 'text', 'name' => 'Historical value'],
                ],
            ]]]],
        );
        $operation = $this->completeExport($fixture, McpExports::input($fixture, [
            'format' => $format, 'fields' => ['lines::amount', 'lines::old', 'upload'],
            'selection' => (object) ['kind' => 'ids', 'submission_ids' => [$rowId], 'order' => []],
        ]));
        $artifact = McpArtifact::where('operation_id', $operation->id)->sole();
        $response = $this->download($fixture['tokens']['access_token'], $artifact->id);
        $this->assertSame(200, $response->getStatusCode());
        $this->assertSame(ExportFormat::from($format)->mediaType().($format === 'csv' ? '; charset=UTF-8' : ''), $response->headers->get('Content-Type'));
        $this->assertStringNotContainsString('UPLOAD_CANARY', $response->getContent());
        $this->assertStringNotContainsString('UNSELECTED_CANARY', $response->getContent());
        if ($format === 'csv') {
            $this->assertStringStartsWith("\xEF\xBB\xBF", $response->getContent());
            $lines = explode("\r\n", substr($response->getContent(), 3));
            $row = str_getcsv($lines[1], escape: '');
        } else {
            $row = McpXlsxOracle::read($response->getContent())['rows'][0];
        }
        $cell = json_decode($row[3], false, 32, JSON_THROW_ON_ERROR);
        $this->assertSame('Historical lines', $cell->name);
        $this->assertSame('999999999999999999.999999', $cell->value->rows[0]->fields[0]->value->value);
        $this->assertSame('=HYPERLINK(private)', $cell->value->rows[0]->fields[1]->value->value);
        $this->assertSame('redacted', json_decode($row[4], false, 32, JSON_THROW_ON_ERROR)->value->kind);
    }

    #[DataProvider('exportFormats')]
    public function test_committed_worker_survives_natural_original_token_expiry_without_renewing_retention(string $format): void
    {
        $fixture = McpExports::fixture(format: $format);
        $started = $this->start($fixture, McpExports::input($fixture));
        $this->approveExport($fixture, $started);
        $operation = McpOperation::findOrFail($started->receipt->operation_id);
        $artifact = McpArtifact::where('operation_id', $operation->id)->sole();
        $deadline = $artifact->expires_at->getTimestamp();
        $time = CarbonImmutable::now()->addSeconds(301);
        try {
            Carbon::setTestNow($time);
            CarbonImmutable::setTestNow($time);
            try {
                app(McpCredentialValidator::class)->revalidate($fixture['context']);
                $this->fail('The original live credential must actually be expired.');
            } catch (McpOAuthException $failure) {
                $this->assertSame('invalid_token', $failure->error);
            }
            $this->work($operation);
            $this->assertSame('succeeded', $operation->fresh()->state);
            $this->assertSame($deadline, $artifact->fresh()->expires_at->getTimestamp());
        } finally {
            Carbon::setTestNow();
            CarbonImmutable::setTestNow();
        }
    }

    #[DataProvider('exportFormats')]
    public function test_pending_source_revocation_and_capture_deadline_are_enforced_by_bounded_cleanup(string $format): void
    {
        $fixture = McpExports::fixture(format: $format);
        $started = $this->start($fixture, McpExports::input($fixture));
        $operation = McpOperation::findOrFail($started->receipt->operation_id);
        app(McpRevocationService::class)->accessToken($fixture['context']->tokenId);
        McpExportSource::whereKey($operation->id)->update(['next_check_at' => now()]);
        app(ArtifactMaintenance::class)->run();
        $this->assertNotNull($operation->fresh()->payload_pruned_at);
        $this->assertFalse(McpExportSource::whereKey($operation->id)->exists());
        $fixture = McpExports::fixture(format: $format);
        $operation = $this->completeExport($fixture);
        $artifact = McpArtifact::where('operation_id', $operation->id)->sole();
        try {
            Carbon::setTestNow($artifact->expires_at);
            CarbonImmutable::setTestNow($artifact->expires_at);
            app(ArtifactMaintenance::class)->run();
            $this->assertNotNull($operation->fresh()->payload_pruned_at);
            $this->assertSame(ArtifactState::Purged, $artifact->fresh()->state);
            $this->assertSame([], $this->disk->allFiles());
        } finally {
            Carbon::setTestNow();
            CarbonImmutable::setTestNow();
        }
    }

    #[DataProvider('exportFormats')]
    public function test_native_erasure_reports_cleanup_failure_privately_and_retries_the_persisted_tombstone(string $format): void
    {
        $fixture = McpExports::fixture(format: $format);
        $operation = $this->completeExport($fixture);
        $artifact = McpArtifact::where('operation_id', $operation->id)->sole();
        $this->disk->failDeletion = true;
        $this->assertSame([$fixture['row_id']], $this->deleteSource($fixture));
        $this->assertSame(ArtifactState::Purging, $artifact->fresh()->state);
        $this->assertNotNull($operation->fresh()->payload_pruned_at);
        $this->assertCount(1, $this->disk->allFiles());
        $this->disk->failDeletion = false;
        McpArtifact::whereKey($artifact->id)->update(['next_check_at' => now()]);
        app(ArtifactMaintenance::class)->run();
        $this->assertSame(ArtifactState::Purged, $artifact->fresh()->state);
        $this->assertSame([], $this->disk->allFiles());
    }

    public function test_operation_specific_preview_controller_uses_real_browser_authentication_and_closed_contract(): void
    {
        $fixture = McpExports::fixture();
        $started = $this->start($fixture, McpExports::input($fixture));
        parse_str(parse_url($started->approval->url, PHP_URL_FRAGMENT), $fragment);
        McpOAuth::resetAuth();
        $request = Request::create('/mcp/approvals/'.$started->approval->approval_id.'/bind', 'POST', server: [
            'CONTENT_TYPE' => 'application/json', 'HTTP_ACCEPT' => 'application/json',
            'HTTP_ORIGIN' => 'https://formy.example.test', 'HTTP_AUTHORIZATION' => 'Bearer '.$fixture['browser'],
        ], content: json_encode(['handoff' => $fragment['handoff']], JSON_THROW_ON_ERROR));
        $response = app(AuthenticateMcpBrowser::class)->handle($request, fn (Request $authenticated) => app(McpApprovalController::class)->bind($authenticated, $started->approval->approval_id));
        $this->assertSame(200, $response->getStatusCode());
        $this->assertSame('submission_export_snapshot', $response->getData()->preview->kind);
    }

    #[DataProvider('exportFormats')]
    public function test_complete_empty_query_is_a_real_zero_row_file_not_a_sample_or_grant_shortcut(string $format): void
    {
        $fixture = McpExports::fixture(format: $format);
        $operation = $this->completeExport($fixture, McpExports::input($fixture, [
            'selection' => (object) [
                'kind' => 'query', 'filters' => [], 'order' => [],
                'created_at' => (object) ['from' => '2001-01-01T00:00:00Z', 'before' => '2001-01-02T00:00:00Z'],
            ],
        ]));
        $artifact = McpArtifact::where('operation_id', $operation->id)->sole();
        $this->assertSame(0, $artifact->row_count);
        $response = $this->download($fixture['tokens']['access_token'], $artifact->id);
        $this->assertSame(200, $response->getStatusCode());
        $this->assertSame([], $format === 'xlsx'
            ? McpXlsxOracle::read($response->getContent())['rows']
            : json_decode($response->getContent(), false, 32, JSON_THROW_ON_ERROR)->rows);
        $this->assertSame([], McpExportSource::findOrFail($operation->id)->row_ids);
    }

    public function test_partial_formats_secrets_and_legacy_admission_never_persist_an_unsupported_export(): void
    {
        $fixture = McpExports::fixture();
        foreach ([
            [['status' => 'partial'], ErrorCode::InvalidInput],
            [['format' => 'pdf_zip'], ErrorCode::InvalidInput],
            [['fields' => ['secret']], ErrorCode::UnsupportedContract],
        ] as [$changes, $expected]) {
            try {
                $this->start($fixture, McpExports::input($fixture, $changes));
                $this->fail('Unsupported or secret-returning export input must be rejected.');
            } catch (ContractViolation $failure) {
                $this->assertSame($expected, $failure->errorCode);
            }
        }
        $input = McpExports::input($fixture);
        try {
            app(OperationLedger::class)->start($fixture['context'], 'submissions.export', $input, $input->idempotency_key);
            $this->fail('Actual export admission requires durable v1 authority.');
        } catch (McpPrivateExecutionFailure|OperationException $failure) {
            if ($failure instanceof OperationException) {
                $this->assertSame(OperationFailure::NotConfigured, $failure->failure);
            } else {
                $this->assertNull($failure->getPrevious());
            }
        }
        $this->assertFalse(McpOperation::where('connection_id', $fixture['context']->identifiers()['connection_id'])->exists());
        $this->assertSame([], $this->disk->allFiles());
    }

    public function test_missing_privacy_hook_and_snapshot_quota_deny_new_capture_without_expanding_limits(): void
    {
        $fixture = McpExports::fixture();
        for ($index = 0; $index < 10; $index++) {
            $this->start($fixture, McpExports::input($fixture));
        }
        try {
            $this->start($fixture, McpExports::input($fixture));
            $this->fail('The retained-capture quota must be enforced under the connection mutex.');
        } catch (OperationException $failure) {
            $this->assertSame(OperationFailure::LimitExceeded, $failure->failure);
        }
        $this->assertSame(10, McpOperation::where('connection_id', $fixture['context']->identifiers()['connection_id'])->count());
        Event::forget('eloquent.deleted: '.\App\Models\Forms\FormSubmission::class);
        $this->assertFalse($this->components->tool->ready());
        $this->assertSame([], $this->disk->allFiles());
    }

    #[DataProvider('exportFormats')]
    public function test_changed_source_after_confirmation_is_stale_before_any_file_write_and_is_pruned(string $format): void
    {
        $fixture = McpExports::fixture(format: $format);
        $started = $this->start($fixture, McpExports::input($fixture));
        $this->approveExport($fixture, $started);
        $operation = McpOperation::findOrFail($started->receipt->operation_id);
        DB::table('form_submissions')->where('id', $fixture['row_id'])->update(['data' => '{"name":"CHANGED_PRIVATE_CANARY","amount":1}']);
        $this->work($operation);
        $this->assertSame('stale', $operation->fresh()->state);
        $this->assertSame(0, $this->disk->writes);
        McpExportSource::whereKey($operation->id)->update(['next_check_at' => now()]);
        app(ArtifactMaintenance::class)->run();
        $this->assertNotNull($operation->fresh()->payload_pruned_at);
        $this->assertSame([], $this->disk->allFiles());
    }

    #[DataProvider('exportFormats')]
    public function test_corrupted_storage_acknowledgment_fails_closed_and_cleans_the_exact_owned_object(string $format): void
    {
        $fixture = McpExports::fixture(format: $format);
        $started = $this->start($fixture, McpExports::input($fixture));
        $this->approveExport($fixture, $started);
        $operation = McpOperation::findOrFail($started->receipt->operation_id);
        $this->disk->afterWrite = function (): void {
            $this->disk->afterWrite = null;
            $key = $this->disk->allFiles()[0];
            $this->disk->getDriver()->write($key, 'not authenticated ciphertext', ['visibility' => 'private']);
        };
        $this->work($operation);
        $artifact = McpArtifact::where('operation_id', $operation->id)->sole();
        $this->assertSame(ArtifactState::Purged, $artifact->state);
        $this->assertSame(ArtifactFailure::StorageFailure, $artifact->failure_code);
        $this->assertNotSame('succeeded', $operation->fresh()->state);
        $this->assertSame([], $this->disk->allFiles());
    }

    #[DataProvider('exportFormats')]
    public function test_published_file_without_core_success_is_never_a_downloadable_success(string $format): void
    {
        $fixture = McpExports::fixture(format: $format);
        $started = $this->start($fixture, McpExports::input($fixture));
        $this->approveExport($fixture, $started);
        $operation = McpOperation::findOrFail($started->receipt->operation_id);
        $fenced = false;
        Event::listen('eloquent.updated: '.McpArtifact::class, function (McpArtifact $artifact) use (&$fenced): void {
            if (! $fenced && $artifact->state === ArtifactState::Available) {
                $fenced = true;
                McpOutboxEffect::whereKey($artifact->effect_id)->increment('fence');
            }
        });
        $this->work($operation);
        $artifact = McpArtifact::where('operation_id', $operation->id)->sole();
        $this->assertTrue($fenced);
        $this->assertSame(ArtifactState::Available, $artifact->state);
        $this->assertNotSame('succeeded', $operation->fresh()->state);
        $response = $this->download($fixture['tokens']['access_token'], $artifact->id);
        $this->assertSame(409, $response->getStatusCode());
        $this->assertStringNotContainsString('PRIVATE_EXPORT_CANARY', $response->getContent());
        McpOutboxEffect::where('operation_id', $operation->id)->update(['lease_until' => now()->subSecond()]);
        app(OperationMaintenance::class)->run();
        McpExportSource::whereKey($operation->id)->update(['next_check_at' => now()]);
        app(ArtifactMaintenance::class)->run();
        $this->assertSame('uncertain', $operation->fresh()->state);
        $this->assertSame(ArtifactState::Purged, $artifact->fresh()->state);
        $this->assertSame([], $this->disk->allFiles());
    }

    #[DataProvider('exportFormats')]
    public function test_real_connection_revocation_erases_pending_and_available_export_origins_after_commit(string $format): void
    {
        $fixture = McpExports::fixture(format: $format);
        $pending = $this->start($fixture, McpExports::input($fixture));
        $decision = $this->decisionBody($fixture, $pending);
        $completed = $this->completeExport($fixture, McpExports::input($fixture));
        $artifact = McpArtifact::where('operation_id', $completed->id)->sole();
        app(McpRevocationService::class)->connection($fixture['context']->identifiers()['connection_id']);
        $this->assertNotNull(McpOperation::findOrFail($pending->receipt->operation_id)->payload_pruned_at);
        $this->assertNotNull($completed->fresh()->payload_pruned_at);
        $this->assertFalse(McpExportSource::whereIn('operation_id', [$pending->receipt->operation_id, $completed->id])->exists());
        $this->assertSame(ArtifactState::Purged, $artifact->fresh()->state);
        $this->assertSame([], $this->disk->allFiles());
        $this->assertSame(401, $this->download($fixture['tokens']['access_token'], $artifact->id)->getStatusCode());
        $refused = $this->browser($fixture['browser'], '/mcp/approvals/'.$decision['approval_id'].'/decision', $decision['body']);
        $this->assertSame(409, $refused['status']);
        $this->assertSame('approval_consumed', $refused['body']['error']);
    }

    #[DataProvider('exportFormats')]
    public function test_real_consent_reduction_prunes_retired_pending_exports_after_commit_and_consumes_approval(string $format): void
    {
        $fixture = McpExports::fixture(format: $format);
        $started = $this->start($fixture, McpExports::input($fixture));
        $operation = McpOperation::findOrFail($started->receipt->operation_id);
        $decision = $this->decisionBody($fixture, $started);
        $ids = $fixture['context']->identifiers();
        DB::transaction(function () use ($fixture, $operation, $ids): void {
            $connection = app(McpConsentService::class)->reduce(
                $fixture['user'],
                $ids['connection_id'],
                $ids['consent_version'],
                ['account_grants' => [], 'workspaces' => [[
                    'workspace_id' => $fixture['workspace']->id, 'grants' => McpExports::grants(),
                    'forms' => [['form_id' => $fixture['form']->id, 'field_ids' => ['name']]],
                ]]],
            );
            $this->assertSame($ids['consent_version'] + 1, $connection->consent_version);
            $this->assertNull($connection->revoked_at);
            $this->assertNull($operation->fresh()->payload_pruned_at);
            $this->assertTrue(McpExportSource::whereKey($operation->id)->exists());
        });
        $refused = $this->browser($fixture['browser'], '/mcp/approvals/'.$decision['approval_id'].'/decision', $decision['body']);
        $this->assertSame([
            'connection_active' => true,
            'original_principal_revoked' => true,
            'original_payload_pruned' => true,
            'approval_status' => 409,
            'approval_error' => 'approval_consumed',
        ], [
            'connection_active' => McpConnection::findOrFail($ids['connection_id'])->revoked_at === null,
            'original_principal_revoked' => McpOAuthPrincipal::findOrFail($ids['principal_id'])->revoked_at !== null,
            'original_payload_pruned' => $operation->fresh()->payload_pruned_at !== null,
            'approval_status' => $refused['status'],
            'approval_error' => $refused['body']['error'],
        ]);
        $this->assertNull($operation->fresh()->proposal_ciphertext);
        $this->assertFalse(McpExportSource::whereKey($operation->id)->exists());
    }

    #[DataProvider('exportFormats')]
    public function test_actual_consent_issue_prunes_pending_queued_and_completed_origins_but_preserves_current_and_other_connections(string $format): void
    {
        $other = McpExports::fixture(format: $format);
        $otherOperation = $this->completeExport($other);
        $otherArtifact = McpArtifact::where('operation_id', $otherOperation->id)->sole();
        $fixture = McpExports::fixture(format: $format);
        $completed = $this->completeExport($fixture);
        $artifact = McpArtifact::where('operation_id', $completed->id)->sole();
        $queuedStart = $this->start($fixture, McpExports::input($fixture));
        $this->approveExport($fixture, $queuedStart);
        $queued = McpOperation::findOrFail($queuedStart->receipt->operation_id);
        $pending = McpOperation::findOrFail($this->start($fixture, McpExports::input($fixture))->receipt->operation_id);
        $original = $fixture['context']->identifiers();
        foreach ([$completed, $queued, $pending] as $operation) {
            $this->assertSame($original['consent_id'], $operation->consent_id);
            $this->assertSame($original['consent_version'], $operation->consent_version);
        }
        $this->assertSame($completed->consent_id, $completed->executionGrant->consent_id);
        $this->assertSame($queued->consent_version, $queued->executionGrant->consent_version);
        try {
            app(ArtifactMaintenance::class)->revokedConnection($original['connection_id']);
            $this->fail('Active connections must never be accepted by whole-connection cleanup.');
        } catch (OperationException $failure) {
            $this->assertSame(OperationFailure::InvalidState, $failure->failure);
        }
        $current = $this->replaceConsent($fixture);
        $this->assertSame($original['connection_id'], $current['context']->identifiers()['connection_id']);
        $this->assertSame($original['consent_version'] + 1, $current['context']->identifiers()['consent_version']);
        foreach ([$completed, $queued, $pending] as $operation) {
            $this->assertNotNull($operation->fresh()->payload_pruned_at);
            $this->assertNull($operation->fresh()->proposal_ciphertext);
            $this->assertFalse(McpExportSource::whereKey($operation->id)->exists());
        }
        $this->assertSame(ArtifactState::Purged, $artifact->fresh()->state);
        $this->assertNull($queued->executionGrant()->sole()->payload_ciphertext);
        $this->assertNotNull($queued->executionGrant()->sole()->revoked_at);
        $writes = $this->disk->writes;
        $this->work($queued);
        $this->assertSame($writes, $this->disk->writes);
        $currentOperation = $this->completeExport($current);
        $currentArtifact = McpArtifact::where('operation_id', $currentOperation->id)->sole();
        $this->assertSame(0, app(ArtifactMaintenance::class)->supersededConsent($original['connection_id']));
        foreach ([$currentOperation, $otherOperation] as $operation) {
            $this->assertNull($operation->fresh()->payload_pruned_at);
            $this->assertNull($operation->executionGrant()->sole()->revoked_at);
        }
        $this->assertSame(ArtifactState::Available, $currentArtifact->fresh()->state);
        $this->assertSame(ArtifactState::Available, $otherArtifact->fresh()->state);
        $this->assertSame(200, $this->download($current['tokens']['access_token'], $currentArtifact->id)->getStatusCode());
        $this->assertSame(200, $this->download($other['tokens']['access_token'], $otherArtifact->id)->getStatusCode());
        $this->assertCount(2, $this->disk->allFiles());
    }

    #[DataProvider('exportFormats')]
    public function test_consent_rollback_never_schedules_committed_export_cleanup(string $format): void
    {
        $fixture = McpExports::fixture(format: $format);
        $operation = $this->completeExport($fixture);
        $artifact = McpArtifact::where('operation_id', $operation->id)->sole();
        $ids = $fixture['context']->identifiers();
        DB::beginTransaction();
        try {
            app(McpConsentService::class)->reduce(
                $fixture['user'],
                $ids['connection_id'],
                $ids['consent_version'],
                $this->reducedSelection($fixture),
            );
            $this->assertNull($operation->fresh()->payload_pruned_at);
            $this->assertNotNull($operation->executionGrant()->sole()->revoked_at);
        } finally {
            DB::rollBack();
        }
        $this->assertSame($ids['consent_version'], McpConnection::findOrFail($ids['connection_id'])->consent_version);
        $this->assertNull($operation->fresh()->payload_pruned_at);
        $this->assertNull($operation->executionGrant()->sole()->revoked_at);
        $this->assertSame(ArtifactState::Available, $artifact->fresh()->state);
        $this->assertSame(200, $this->download($fixture['tokens']['access_token'], $artifact->id)->getStatusCode());
    }

    #[DataProvider('exportFormats')]
    public function test_failed_consent_cleanup_retains_tombstones_and_follows_up_in_bounded_batches_without_erasing_current_capture(string $format): void
    {
        $fixture = McpExports::fixture(format: $format);
        config(['logging.channels.exceptions' => [
            'driver' => 'monolog', 'handler' => TestHandler::class, 'tap' => [RedactMcpLogs::class],
        ]]);
        Log::forgetChannel('exceptions');
        $retired = [];
        for ($index = 0; $index < 3; $index++) {
            $retired[] = $this->completeExport($fixture);
        }
        $this->disk->failDeletion = true;
        $current = $this->replaceConsent($fixture);
        $reported = Log::channel('exceptions')->getLogger()->getHandlers()[0]->getRecords();
        $this->assertNotEmpty($reported);
        $diagnostic = json_encode(array_map(fn (LogRecord $record) => $record->toArray(), $reported), JSON_THROW_ON_ERROR);
        foreach (['PRIVATE_EXPORT_CANARY', $this->root, $fixture['tokens']['access_token'], $current['tokens']['access_token']] as $private) {
            $this->assertStringNotContainsString($private, $diagnostic);
        }
        $connectionId = $current['context']->identifiers()['connection_id'];
        $this->assertSame(1, McpOperation::whereIn('id', array_column($retired, 'id'))->whereNotNull('payload_pruned_at')->count());
        $this->assertSame(2, McpExportSource::whereIn('operation_id', array_column($retired, 'id'))->count());
        $this->assertCount(3, $this->disk->allFiles());
        $currentOperation = McpOperation::findOrFail($this->start($current, McpExports::input($current))->receipt->operation_id);
        $this->disk->failDeletion = false;
        $maintenance = app(ArtifactMaintenance::class);
        $this->assertSame(1, $maintenance->supersededConsent($connectionId, 1));
        $this->assertSame(1, McpExportSource::whereIn('operation_id', array_column($retired, 'id'))->count());
        $this->assertNull($currentOperation->fresh()->payload_pruned_at);
        McpExportSource::whereIn('operation_id', array_column($retired, 'id'))->update(['next_check_at' => now()]);
        McpArtifact::whereIn('operation_id', array_column($retired, 'id'))->update(['next_check_at' => now()]);
        $first = $maintenance->run(1);
        $this->assertSame(1, $first['sources']);
        $this->assertLessThanOrEqual(1, $first['artifacts']);
        $this->assertSame(0, $maintenance->supersededConsent($connectionId, 1));
        McpArtifact::whereIn('operation_id', array_column($retired, 'id'))->update(['next_check_at' => now()]);
        for ($index = 0; $index < 3; $index++) {
            $this->assertLessThanOrEqual(1, $maintenance->run(1)['artifacts']);
        }
        $this->assertSame([], $this->disk->allFiles());
        $this->assertNull($currentOperation->fresh()->payload_pruned_at);
        $this->assertTrue(McpExportSource::whereKey($currentOperation->id)->exists());
        foreach ($retired as $operation) {
            $this->assertSame(ArtifactState::Purged, McpArtifact::where('operation_id', $operation->id)->sole()->state);
        }
    }

    #[DataProvider('exportFormats')]
    public function test_current_consent_admission_before_the_older_after_commit_hint_is_not_erased(string $format): void
    {
        $fixture = McpExports::fixture(format: $format);
        $retired = $this->completeExport($fixture);
        $workers = $this->startWorkers([['reduce_hold_after_commit', $this->consentReductionInput($fixture)]]);
        $this->assertHolding($workers[0]);
        $this->assertNull($retired->fresh()->payload_pruned_at);
        $version = McpConnection::findOrFail($retired->connection_id)->consent_version;
        $this->assertSame($retired->consent_version + 1, $version);
        $current = $this->replaceConsent($fixture, $version);
        $currentOperation = $this->completeExport($current);
        $this->releaseWorker($workers[0]);
        $this->assertTrue($this->results($workers)[0]['connection_active']);
        $this->assertNotNull($retired->fresh()->payload_pruned_at);
        $this->assertNotSame($retired->consent_id, $currentOperation->consent_id);
        $this->assertSame($retired->connection_id, $currentOperation->connection_id);
        $this->assertNull($currentOperation->fresh()->payload_pruned_at);
        $this->assertNull($currentOperation->executionGrant()->sole()->revoked_at);
        $artifact = McpArtifact::where('operation_id', $currentOperation->id)->sole();
        $this->assertSame(ArtifactState::Available, $artifact->state);
        $this->assertSame(200, $this->download($current['tokens']['access_token'], $artifact->id)->getStatusCode());
        $this->assertCount(1, $this->disk->allFiles());
    }

    #[DataProvider('exportFormats')]
    public function test_consent_commit_denies_old_approval_before_delayed_cleanup_then_consumes_it(string $format): void
    {
        $fixture = McpExports::fixture(format: $format);
        $started = $this->start($fixture, McpExports::input($fixture));
        $decision = $this->decisionBody($fixture, $started);
        $operation = McpOperation::findOrFail($started->receipt->operation_id);
        $workers = $this->startWorkers([['reduce_hold_after_commit', $this->consentReductionInput($fixture)]]);
        $this->assertHolding($workers[0]);
        $this->assertNull($operation->fresh()->payload_pruned_at);
        $beforeCleanup = $this->browser($fixture['browser'], '/mcp/approvals/'.$decision['approval_id'].'/decision', $decision['body']);
        $this->assertSame(403, $beforeCleanup['status']);
        $this->assertSame('revoked', $beforeCleanup['body']['error']);
        $this->releaseWorker($workers[0]);
        $result = $this->results($workers)[0];
        $this->assertTrue($result['connection_active']);
        $this->assertNotNull($operation->fresh()->payload_pruned_at);
        $afterCleanup = $this->browser($fixture['browser'], '/mcp/approvals/'.$decision['approval_id'].'/decision', $decision['body']);
        $this->assertSame(409, $afterCleanup['status']);
        $this->assertSame('approval_consumed', $afterCleanup['body']['error']);
    }

    #[DataProvider('exportFormats')]
    public function test_real_approval_committing_before_consent_change_is_then_revoked_without_a_file_write(string $format): void
    {
        $fixture = McpExports::fixture(format: $format);
        $started = $this->start($fixture, McpExports::input($fixture));
        $decision = $this->decisionBody($fixture, $started);
        $operation = McpOperation::findOrFail($started->receipt->operation_id);
        $approval = $this->startWorkers([['approve_hold', [...$decision, 'operation_id' => $operation->id]]]);
        $this->assertHolding($approval[0]);
        $reduction = $this->startWorkers([['reduce', $this->consentReductionInput($fixture)]]);
        $this->assertBlocked($reduction);
        $this->releaseWorker($approval[0]);
        $approved = $this->results($approval)[0];
        $this->assertSame(200, $approved['status']);
        $this->assertNull($approved['error']);
        $this->assertTrue($this->results($reduction)[0]['connection_active']);
        $this->assertNotNull($operation->fresh()->committed_at);
        $this->assertNotNull($operation->fresh()->payload_pruned_at);
        $this->assertNotNull($operation->executionGrant()->sole()->revoked_at);
        $this->work($operation);
        $this->assertSame(0, $this->disk->writes);
        $this->assertSame([], $this->disk->allFiles());
        $retry = $this->browser($fixture['browser'], '/mcp/approvals/'.$decision['approval_id'].'/decision', $decision['body']);
        $this->assertSame(409, $retry['status']);
        $this->assertSame('approval_consumed', $retry['body']['error']);
    }

    #[DataProvider('exportFormats')]
    public function test_consent_change_during_real_worker_io_prevents_publication_and_retains_late_write_cleanup(string $format): void
    {
        $fixture = McpExports::fixture(format: $format);
        $started = $this->start($fixture, McpExports::input($fixture));
        $this->approveExport($fixture, $started);
        $operation = McpOperation::findOrFail($started->receipt->operation_id);
        $workers = $this->startWorkers([['work_hold_after_write', ['operation_id' => $operation->id]]]);
        $this->assertHolding($workers[0]);
        $this->assertCount(1, $this->disk->allFiles());
        $input = $this->consentReductionInput($fixture);
        app(McpConsentService::class)->reduce(
            $fixture['user'],
            $input['connection_id'],
            $input['consent_version'],
            $input['selection'],
        );
        $this->assertNotNull($operation->fresh()->payload_pruned_at);
        $artifact = McpArtifact::where('operation_id', $operation->id)->sole();
        $this->assertSame(ArtifactState::Purged, $artifact->state);
        $this->releaseWorker($workers[0]);
        $result = $this->results($workers)[0];
        $this->assertSame(1, $result['writes']);
        $this->assertNotSame('succeeded', $result['state']);
        $this->assertSame([], $this->disk->allFiles());
        $this->assertSame(ArtifactState::Purged, $artifact->fresh()->state);
    }

    #[DataProvider('exportFormats')]
    public function test_native_erasure_still_cleans_retired_captures_after_consent_cleanup_failure_with_oauth_disabled(string $format): void
    {
        $fixture = McpExports::fixture(format: $format);
        $first = $this->completeExport($fixture);
        $second = $this->completeExport($fixture);
        $this->disk->failDeletion = true;
        $this->replaceConsent($fixture);
        $this->assertSame(1, McpExportSource::whereIn('operation_id', [$first->id, $second->id])->count());
        $this->disk->failDeletion = false;
        config(['mcp.formy.enabled' => false, 'mcp.formy.oauth.enabled' => false, 'mcp.formy.artifacts.enabled' => false]);
        $this->assertSame([$fixture['row_id']], $this->deleteSource($fixture));
        McpArtifact::whereIn('operation_id', [$first->id, $second->id])->update(['next_check_at' => now()]);
        app(ArtifactMaintenance::class)->run();
        foreach ([$first, $second] as $operation) {
            $this->assertNotNull($operation->fresh()->payload_pruned_at);
            $this->assertFalse(McpExportSource::whereKey($operation->id)->exists());
            $this->assertSame(ArtifactState::Purged, McpArtifact::where('operation_id', $operation->id)->sole()->state);
        }
        $this->assertSame([], $this->disk->allFiles());
    }

    #[DataProvider('exportFormats')]
    public function test_real_completed_artifact_rechecks_membership_definition_and_query_only_field_witnesses(string $format): void
    {
        foreach (['membership', 'definition', 'predicate'] as $change) {
            $fixture = McpExports::fixture(format: $format);
            $operation = $this->completeExport($fixture, McpExports::input($fixture, [
                'fields' => ['name'],
                'selection' => (object) [
                    'kind' => 'query', 'order' => [],
                    'filters' => [(object) ['field_id' => 'amount', 'operator' => 'gte', 'value' => (object) ['kind' => 'decimal', 'value' => '0']]],
                ],
            ]));
            $artifact = McpArtifact::where('operation_id', $operation->id)->sole();
            $this->assertSame(200, $this->download($fixture['tokens']['access_token'], $artifact->id)->getStatusCode());
            match ($change) {
                'membership' => UserWorkspace::where('user_id', $fixture['user']->id)->where('workspace_id', $fixture['workspace']->id)->sole()->forceFill(['role' => 'readonly'])->save(),
                'definition' => DB::table('forms')->where('id', $fixture['form']->id)->increment('definition_revision'),
                'predicate' => DB::table('form_submissions')->where('id', $fixture['row_id'])->update(['data' => '{"name":"PRIVATE_EXPORT_CANARY","amount":-1}']),
            };
            $response = $this->download($fixture['tokens']['access_token'], $artifact->id);
            $this->assertGreaterThanOrEqual(400, $response->getStatusCode(), $change);
            $this->assertLessThan(500, $response->getStatusCode(), $change);
            $this->assertStringNotContainsString('PRIVATE_EXPORT_CANARY', $response->getContent());
            $this->assertSame(1, $artifact->row_count);
        }
    }

    #[DataProvider('exportFormats')]
    public function test_native_delete_committing_before_capture_index_prevents_any_persisted_private_proposal(string $format): void
    {
        $fixture = McpExports::fixture(format: $format);
        $input = McpExports::input($fixture);
        $erase = $this->startWorkers([['delete_hold', $this->deletionInput($fixture)]]);
        $this->assertHolding($erase[0]);
        $admit = $this->startWorkers([['admit', [
            'reference' => get_object_vars(McpCredentialReference::fromContext($fixture['context'])),
            'arguments' => $input,
        ]]]);
        $this->assertBlocked($admit);
        $this->releaseWorker($erase[0]);
        $this->assertSame([$fixture['row_id']], $this->results($erase)[0]['deleted']);
        // Reviewed deletion serializes on the actor before the initial export capture.
        $this->assertSame(ErrorCode::Conflict->value, $this->results($admit)[0]['failure']);
        $this->assertSame($input->expected_revision, $fixture['form']->fresh()->definition_revision);
        $this->assertFalse($fixture['form']->submissions()->whereKey($fixture['row_id'])->exists());
        try {
            $this->start($fixture, $input);
            $this->fail('An erased original selection must never be recaptured or replaced.');
        } catch (ContractViolation $failure) {
            $this->assertSame(ErrorCode::Conflict, $failure->errorCode);
        }
        $this->assertFalse(McpOperation::where('connection_id', $fixture['context']->identifiers()['connection_id'])->exists());
        $this->assertSame([], $this->disk->allFiles());
    }

    #[DataProvider('exportFormats')]
    public function test_capture_index_committing_before_native_delete_makes_pending_erasure_discoverable(string $format): void
    {
        $fixture = McpExports::fixture(format: $format);
        $admit = $this->startWorkers([['admit_hold', [
            'reference' => get_object_vars(McpCredentialReference::fromContext($fixture['context'])),
            'arguments' => McpExports::input($fixture),
        ]]]);
        $this->assertHolding($admit[0]);
        $erase = $this->startWorkers([['delete', $this->deletionInput($fixture)]]);
        $this->assertBlocked($erase);
        $this->releaseWorker($admit[0]);
        $operation = McpOperation::findOrFail($this->results($admit)[0]['operation_id']);
        $this->assertSame([$fixture['row_id']], $this->results($erase)[0]['deleted']);
        $this->assertNotNull($operation->fresh()->payload_pruned_at);
        $this->assertNull($operation->fresh()->proposal_ciphertext);
        $this->assertFalse(McpExportSource::whereKey($operation->id)->exists());
        $this->assertSame([], $this->disk->allFiles());
    }

    #[DataProvider('exportFormats')]
    public function test_separate_real_queue_worker_cannot_publish_after_native_source_erasure_during_file_io(string $format): void
    {
        $fixture = McpExports::fixture(format: $format);
        $started = $this->start($fixture, McpExports::input($fixture));
        $this->approveExport($fixture, $started);
        $operation = McpOperation::findOrFail($started->receipt->operation_id);
        $work = $this->startWorkers([['work_hold_after_write', ['operation_id' => $operation->id]]]);
        $this->assertHolding($work[0]);
        $this->assertCount(1, $this->disk->allFiles());
        $this->assertSame([$fixture['row_id']], $this->deleteSource($fixture));
        $this->assertNotNull($operation->fresh()->payload_pruned_at);
        $this->releaseWorker($work[0]);
        $result = $this->results($work)[0];
        $this->assertSame(1, $result['writes']);
        $this->assertNotSame('succeeded', $result['state']);
        $this->assertSame([], $this->disk->allFiles());
        $this->assertSame(ArtifactState::Purged, McpArtifact::where('operation_id', $operation->id)->sole()->state);
    }

    public function test_xlsx_cell_and_xml_byte_limits_refuse_before_any_new_durable_effect_while_the_snapshot_fits(): void
    {
        $inserts = 0;
        $checking = false;
        DB::listen(function (\Illuminate\Database\Events\QueryExecuted $query) use (&$inserts, &$checking): void {
            if ($checking && str_starts_with($query->sql, 'insert into "mcp_')) {
                $inserts++;
            }
        });
        foreach (['cell', 'file'] as $limit) {
            $fixture = McpExports::fixture();
            $ids = [];
            if ($limit === 'cell') {
                $ids[] = McpExports::row($fixture['form'], json_encode([
                    'lines' => array_fill(0, 9, ['old' => str_repeat('v', 3800)]),
                ], JSON_THROW_ON_ERROR), ['repeaters' => ['version' => 1, 'groups' => ['lines' => [
                    'name' => 'Historical lines', 'fields' => [['id' => 'old', 'type' => 'text', 'name' => 'Historical value']],
                ]]]]);
            } else {
                for ($index = 0; $index < 14; $index++) {
                    $ids[] = McpExports::row($fixture['form'], json_encode(['name' => str_repeat('&', 3800)], JSON_THROW_ON_ERROR));
                }
            }
            $input = McpExports::input($fixture, [
                'fields' => $limit === 'cell' ? ['lines::old'] : ['name'],
                'selection' => (object) ['kind' => 'ids', 'submission_ids' => $ids, 'order' => []],
            ]);
            $json = $this->start($fixture, $input);
            $operation = McpOperation::findOrFail($json->receipt->operation_id);
            $this->assertSame('awaiting_approval', $operation->state);
            $this->assertSame(count($ids), count(McpExportSource::findOrFail($operation->id)->row_ids));
            $counts = $this->exportCounts();
            $input->idempotency_key = (string) \Illuminate\Support\Str::uuid();
            $input->format = 'xlsx';
            $checking = true;
            try {
                $this->start($fixture, $input);
                $this->fail('The XLSX-specific '.$limit.' limit was not enforced.');
            } catch (ContractViolation $failure) {
                $this->assertSame(ErrorCode::Limit, $failure->errorCode);
            } finally {
                $checking = false;
            }
            $this->assertSame(0, $inserts);
            $this->assertSame($counts, $this->exportCounts());
            $this->assertSame(0, $this->disk->writes);
            $this->assertSame([], $this->disk->allFiles());
        }
    }

    #[DataProvider('retainedFormats')]
    public function test_real_retained_authority_reads_and_pending_committed_cancellation_survive_encoder_removal(string $format): void
    {
        $fixture = McpExports::fixture(
            grants: array_values(array_unique([...McpExports::grants(), Grant::JobsRead->value, Grant::JobsCancel->value])),
            format: $format,
        );
        $completed = $this->completeExport($fixture);
        $artifact = McpArtifact::where('operation_id', $completed->id)->sole();
        $pending = $this->start($fixture, McpExports::input($fixture));
        $queued = $this->start($fixture, McpExports::input($fixture));
        $beforeJobs = DB::table('jobs')->where('queue', 'mcp-effects')->pluck('id')->all();
        $this->approveExport($fixture, $queued);
        $queuedRecord = McpOperation::findOrFail($queued->receipt->operation_id);
        $queuedEffect = $queuedRecord->effects()->sole();
        $queuedJob = DB::table('jobs')->where('queue', 'mcp-effects')->whereNotIn('id', $beforeJobs)->sole();
        $payload = json_decode($queuedJob->payload, true, 32, JSON_THROW_ON_ERROR);
        $this->assertSame(\App\Jobs\Mcp\ExecuteMcpEffect::class, $payload['data']['commandName']);
        $this->assertSame(serialize(new \App\Jobs\Mcp\ExecuteMcpEffect($queuedEffect->id)), $payload['data']['command']);
        $this->assertSame(EffectState::Pending, $queuedEffect->state);
        $workers = $this->startWorkers([['retained_without_encoder', [
            'access_token' => $fixture['tokens']['access_token'], 'browser' => $fixture['browser'],
            'operation_id' => $completed->id, 'artifact_id' => $artifact->id,
            'arguments' => McpExports::input($fixture),
            'cancel_ids' => [$pending->receipt->operation_id, $queued->receipt->operation_id],
        ]]]);
        $result = $this->results($workers)[0];
        $this->assertSame([
            'shared_ready' => true, 'producer_ready' => false, 'discoverable' => false,
            'new_admission' => 'not_configured', 'new_admission_counts_unchanged' => true,
            'status' => 'succeeded', 'result' => 'available', 'metadata_id' => $artifact->id,
            'digest' => $artifact->content_hash,
            'mime' => ExportFormat::from($format)->mediaType().($format === 'xlsx' ? '' : '; charset=UTF-8'),
            'cancellation_ready' => true,
            'cancellations' => [
                ['outcome' => 'cancellation_requested', 'source_state' => 'cancelled', 'control_state' => 'succeeded', 'effects' => 0, 'pending' => true, 'unstarted' => 0],
                ['outcome' => 'cancellation_requested', 'source_state' => 'cancelled', 'control_state' => 'succeeded', 'effects' => 0, 'pending' => false, 'unstarted' => 1],
            ],
            'writes' => 0,
        ], $result);
        $this->assertSame(ArtifactState::Available, $artifact->fresh()->state);
        $this->assertSame('succeeded', $completed->fresh()->state);
        $this->assertCount(1, $this->disk->allFiles());
        $this->assertSame(EffectState::Cancelled, $queuedEffect->fresh()->state);
        $this->assertSame($queuedJob->payload, DB::table('jobs')->where('id', $queuedJob->id)->value('payload'));
        $writes = $this->disk->writes;
        $this->work($queuedRecord);
        $this->assertSame($writes, $this->disk->writes);
        $this->assertFalse(DB::table('jobs')->where('id', $queuedJob->id)->exists());
        $this->assertSame(0, DB::table('jobs')->where('queue', 'mcp-effects')->count());
    }

    public function test_a_real_queued_xlsx_without_its_encoder_fails_before_storage_without_format_fallback(): void
    {
        $fixture = McpExports::fixture(format: 'xlsx');
        $started = $this->start($fixture, McpExports::input($fixture));
        $this->approveExport($fixture, $started);
        $operation = McpOperation::findOrFail($started->receipt->operation_id);
        $workers = $this->startWorkers([['work_without_encoder', ['operation_id' => $operation->id]]]);
        $result = $this->results($workers)[0];
        $this->assertSame([
            'shared_ready' => true, 'producer_ready' => false, 'state' => 'failed',
            'effect_state' => 'failed', 'effect_failure' => 'payload_unavailable',
            'artifact_state' => 'purged', 'artifact_failure' => 'storage_failure', 'writes' => 0, 'files' => 0,
        ], $result);
        $this->assertSame(0, $this->disk->writes);
        $this->assertSame([], $this->disk->allFiles());
        $this->assertSame('xlsx', McpArtifact::where('operation_id', $operation->id)->sole()->format->value);
    }

    private function exportCounts(): array
    {
        return array_map(static fn (string $table): int => DB::table($table)->count(), [
            'mcp_operations', 'mcp_approvals', 'mcp_execution_grants',
            'mcp_export_sources', 'mcp_artifacts', 'mcp_outbox_effects', 'jobs',
        ]);
    }

    public static function exportFormats(): array
    {
        return [['json'], ['xlsx']];
    }

    public static function retainedFormats(): array
    {
        return [['json'], ['csv'], ['xlsx']];
    }

    public static function tableFormats(): array
    {
        return [['csv'], ['xlsx']];
    }

    private function deletionInput(array $fixture): array
    {
        return [
            'actor_id' => $fixture['user']->id, 'form_id' => $fixture['form']->id,
            'form_revision' => $fixture['form']->definition_revision,
            'selection' => [$fixture['row_id'] => $fixture['row_revision']],
        ];
    }

    private function deleteSource(array $fixture): array
    {
        $input = $this->deletionInput($fixture);

        return app(DeleteFormSubmission::class)->deleteReviewed(
            $fixture['user'],
            $fixture['form'],
            $input['form_revision'],
            $input['selection'],
        );
    }

    protected function startWorkers(array $actions): array
    {
        $workers = [];
        foreach ($actions as [$action, $payload]) {
            $input = new InputStream();
            $process = new Process([PHP_BINARY, '-d', 'memory_limit=-1', 'tests/Postgres/mcp-export-worker.php'], base_path(), timeout: 45);
            $process->setInput($input);
            $input->write(json_encode([
                'action' => $action, 'payload' => $payload, 'root' => $this->root,
                'config' => ['mcp' => config('mcp'), 'mcp-operations' => config('mcp-operations'), 'queue' => config('queue')],
            ], JSON_THROW_ON_ERROR)."\n");
            $process->start();
            $index = count($this->workers);
            $this->workers[$index] = ['process' => $process, 'input' => $input];
            $this->assertTrue(McpWorkerOutput::waitFor($process, McpWorkerOutput::READY), 'Export worker startup: '.$process->getErrorOutput());
            preg_match(McpWorkerOutput::READY, $process->getOutput(), $matches);
            $this->workers[$index]['pid'] = (int) $matches[1];
            $workers[] = $index;
        }
        foreach ($workers as $index) {
            $this->workers[$index]['input']->write("GO\n");
            $this->workers[$index]['process']->isRunning();
        }

        return $workers;
    }

    private function start(array $fixture, stdClass $input): stdClass
    {
        return app(OperationLedger::class)->startDurable($fixture['context'], 'submissions.export', $input, $input->idempotency_key);
    }

    private function reducedSelection(array $fixture): array
    {
        return ['account_grants' => [], 'workspaces' => [[
            'workspace_id' => $fixture['workspace']->id, 'grants' => McpExports::grants(),
            'forms' => [['form_id' => $fixture['form']->id, 'field_ids' => ['name']]],
        ]]];
    }

    private function consentReductionInput(array $fixture): array
    {
        $ids = $fixture['context']->identifiers();

        return [
            'actor_id' => $fixture['user']->id, 'connection_id' => $ids['connection_id'],
            'consent_version' => $ids['consent_version'], 'selection' => $this->reducedSelection($fixture),
        ];
    }

    private function replaceConsent(array $fixture, ?int $version = null): array
    {
        $ids = $fixture['context']->identifiers();
        $issued = McpExports::tokens(
            $fixture['user'],
            $fixture['workspace'],
            $fixture['form'],
            $fixture['browser'],
            McpExports::grants(),
            ['name', 'amount'],
            ['client' => $fixture['client'], 'connection_id' => $ids['connection_id'], 'consent_version' => $version ?? $ids['consent_version']],
        );

        return [...$fixture, ...$issued, 'context' => McpOAuth::context($issued['tokens']['access_token'])];
    }

    private function approveExport(array $fixture, stdClass $started): void
    {
        $decision = $this->decisionBody($fixture, $started);
        $response = $this->browser($fixture['browser'], '/mcp/approvals/'.$decision['approval_id'].'/decision', $decision['body']);
        $this->assertSame(200, $response['status'], json_encode($response['body'], JSON_THROW_ON_ERROR));
    }

    private function completeExport(array $fixture, ?stdClass $input = null): McpOperation
    {
        $started = $this->start($fixture, $input ?? McpExports::input($fixture));
        $this->approveExport($fixture, $started);
        $operation = McpOperation::findOrFail($started->receipt->operation_id);
        $this->work($operation);
        $this->assertSame('succeeded', $operation->fresh()->state);

        return $operation->fresh();
    }

    private function work(McpOperation $operation): void
    {
        $this->assertSame(1, $operation->effects()->count());
        $this->assertGreaterThanOrEqual(1, DB::table('jobs')->where('queue', 'mcp-effects')->count());
        app('queue.worker')->runNextJob('database', 'mcp-effects', new WorkerOptions(sleep: 0, maxTries: 1));
        $this->assertSame(0, DB::transactionLevel());
    }

    private function download(string $token, string $artifactId): Response
    {
        McpOAuth::resetAuth();
        $request = Request::create(str_replace('{artifact}', $artifactId, McpExports::SERVICE_DOWNLOAD_PATH), 'GET', server: [
            'HTTP_ACCEPT' => 'application/json', 'HTTP_AUTHORIZATION' => $token === '' ? '' : 'Bearer '.$token,
        ]);
        $kernel = app(Kernel::class);
        $response = $kernel->handle($request);
        $kernel->terminate($request, $response);

        return $response;
    }

    private function refresh(array $fixture): array
    {
        $response = app(McpTokenService::class)->exchange((new ServerRequest('POST', '/mcp/oauth/token'))->withParsedBody([
            'grant_type' => 'refresh_token', 'client_id' => $fixture['client']['client_id'],
            'resource' => config('mcp.formy.resource_url'), 'refresh_token' => $fixture['tokens']['refresh_token'],
        ]));

        return json_decode((string) $response->getBody(), true, 32, JSON_THROW_ON_ERROR);
    }
}
