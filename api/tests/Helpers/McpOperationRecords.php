<?php

namespace Tests\Helpers;

use App\Service\Mcp\Approvals\ApprovalPreviewContracts;
use App\Service\Mcp\Auth\McpExecutionPolicy;
use App\Service\Mcp\Auth\McpOperationPolicies;
use App\Service\Mcp\Exports\ExportApprovalPreviewContract;
use App\Service\Mcp\Operations\DurableOperationAdapter;
use App\Service\Mcp\Operations\OperationAdapters;
use App\Service\Mcp\Runtime\McpApprovalContinuation;
use App\Service\Mcp\Runtime\McpOperationRecordContract;
use App\Service\Mcp\Runtime\McpOperationTool;
use App\Service\Mcp\Runtime\McpOperationToolRegistry;
use App\Service\Mcp\Schemas\Authoring\AuthoringPreviewContract;
use App\Service\Mcp\Schemas\Cancellation\CancellationPreviewContract;
use App\Service\Mcp\Schemas\Cancellation\CancellationSchemas;
use App\Service\Mcp\Schemas\Exports\ExportSchemas;
use App\Service\Mcp\Schemas\FormsLifecycle\TrashPreviewContract;
use App\Service\Mcp\Schemas\FormsLifecycle\TrashSchemas;
use App\Service\Mcp\Schemas\FormsLifecycle\UnpublishPreviewContract;
use App\Service\Mcp\Schemas\FormsLifecycle\UnpublishSchemas;
use App\Service\Mcp\Schemas\FormsLifecycle\CreateSchemas;
use App\Service\Mcp\Schemas\FormsLifecycle\CreatePreviewContract;
use Mockery;
use stdClass;

/** Synthetic DTO/schema fixtures, never admission, authority, or runtime composition evidence. */
final class McpOperationRecords
{
    public const ORIGINS = [
        'forms.calculations.draft',
        'forms.fields.draft',
        'forms.logic.draft',
        'forms.settings.draft',
        'forms.trash',
        'forms.visibility',
        CancellationSchemas::OPERATION,
        'submissions.export',
    ];

    public static function fixture(array $ids = self::ORIGINS, ?array $registered = null): stdClass
    {
        $metadata = McpContractSources::registry();
        $schemas = McpSafeFixtures::registry();
        $adapters = new OperationAdapters();
        $policies = new McpOperationPolicies();
        $previews = new ApprovalPreviewContracts();
        $tools = $states = [];
        foreach ($ids as $id) {
            $state = (object) [
                'id' => $id,
                'version' => 1,
                'description' => 'Synthetic registered record contract for '.$id.'.',
                'schema' => match ($id) {
                    'forms.create' => CreateSchemas::result(),
                    'forms.trash' => TrashSchemas::result(),
                    'forms.visibility' => UnpublishSchemas::result(),
                    CancellationSchemas::OPERATION => CancellationSchemas::result(),
                    'submissions.export' => ExportSchemas::result(),
                    default => $schemas->get($id)->output,
                },
                'ready' => false,
                'ready_calls' => 0,
            ];
            $state->adapter = Mockery::mock(DurableOperationAdapter::class);
            $state->adapter->shouldReceive('operationId')->andReturnUsing(fn () => $state->id);
            $state->adapter->shouldReceive('version')->andReturnUsing(fn () => $state->version);
            $state->policy = Mockery::mock(McpExecutionPolicy::class);
            $tool = Mockery::mock(McpOperationTool::class);
            $tool->shouldReceive('adapter')->andReturnUsing(fn () => $state->adapter);
            $tool->shouldReceive('policy')->andReturnUsing(fn () => $state->policy);
            $tool->shouldReceive('description')->andReturnUsing(fn () => $state->description);
            $tool->shouldReceive('resultSchema')->andReturnUsing(fn () => $state->schema);
            $tool->shouldReceive('ready')->andReturnUsing(function () use ($state): bool {
                $state->ready_calls++;

                return $state->ready;
            });
            if ($registered === null || in_array($id, $registered, true)) {
                $adapters->register($state->adapter);
                $policies->register($id, $state->policy);
                $previews->register(match ($id) {
                    'forms.create' => new CreatePreviewContract(),
                    'forms.trash' => new TrashPreviewContract(),
                    'forms.visibility' => new UnpublishPreviewContract(),
                    CancellationSchemas::OPERATION => new CancellationPreviewContract(),
                    'submissions.export' => new ExportApprovalPreviewContract(),
                    default => new AuthoringPreviewContract($id),
                });
            }
            $tools[] = $tool;
            $states[$id] = $state;
        }
        $origins = new McpOperationToolRegistry(
            $metadata,
            $schemas,
            $adapters,
            $policies,
            $previews,
            new McpApprovalContinuation(
                'https://forms.example.test',
                'https://forms.example.test',
                static fn (): int => 1775131200,
            ),
            $tools,
        );

        return (object) [
            'metadata' => $metadata, 'schemas' => $schemas, 'origins' => $origins,
            'states' => $states, 'adapters' => $adapters, 'policies' => $policies, 'previews' => $previews,
        ];
    }

    public static function contract(stdClass $fixture, string $operation): McpOperationRecordContract
    {
        return new McpOperationRecordContract(
            $fixture->metadata->get($operation),
            $fixture->schemas->get($operation),
            $fixture->origins,
        );
    }

    public static function input(): stdClass
    {
        return (object) ['operation_id' => McpSafeFixtures::UUID];
    }

    public static function formOrigins(): array
    {
        return array_values(array_diff(self::ORIGINS, [CancellationSchemas::OPERATION, 'submissions.export']));
    }

    public static function receipt(string $operation, string $state = 'succeeded'): stdClass
    {
        $receipt = McpSafeFixtures::job();
        $receipt->operation_type = $operation;
        $receipt->state = $state;
        $receipt->artifact_ids = [];
        $receipt->completed = $receipt->failed = $receipt->accepted = $receipt->uncertain = 0;
        $receipt->outcomes = [];
        if ($operation === CancellationSchemas::OPERATION
            || in_array($state, ['awaiting_approval', 'denied', 'stale'], true)
            || ($state === 'succeeded' && $operation !== 'submissions.export')) {
            $receipt->total = 0;

            return $receipt;
        }
        $effect = match ($state) {
            'partially_succeeded' => 'succeeded',
            'expired', 'revoked' => 'cancelled',
            default => $state,
        };
        $code = match ($state) {
            'failed' => 'provider_failure',
            'uncertain' => 'unknown_effect',
            'cancelled', 'expired', 'revoked' => $state,
            default => null,
        };
        $receipt->outcomes = [(object) ['item_id' => 1, 'state' => $effect, 'code' => $code]];
        match ($state) {
            'succeeded', 'delivered', 'partially_succeeded' => $receipt->completed = 1,
            'accepted' => $receipt->accepted = 1,
            'uncertain' => $receipt->uncertain = 1,
            'failed' => $receipt->failed = 1,
            'cancelled' => $receipt->cancel_requested = true,
            default => null,
        };
        if ($state === 'partially_succeeded') {
            $receipt->total = 2;
            $receipt->failed = 1;
            $receipt->outcomes[] = (object) ['item_id' => 2, 'state' => 'failed', 'code' => 'provider_failure'];
        }

        return $receipt;
    }

    public static function nativeResult(string $operation, string $state = 'saved'): stdClass
    {
        if ($operation === CancellationSchemas::OPERATION) {
            return self::cancellationResult($state);
        }
        if ($operation === 'submissions.export') {
            return self::exportResult($state === 'saved' ? 'available' : $state);
        }
        $unchanged = $state === 'unchanged';
        if ($operation === 'forms.create') {
            return (object) [
                'kind' => 'form_creation_result', 'version' => 1,
                'operation_type' => $operation, 'operation_version' => 1, 'variant' => 'blank',
                'observation' => 'recorded', 'workspace_id' => 12, 'form_id' => 42,
                'initial_revision' => 1, 'initial_etag' => '"form-42-v1"', 'visibility' => 'draft',
                'outcome' => $unchanged ? 'recovered' : 'created',
                'effect' => $unchanged ? 'not_reexecuted' : 'committed',
            ];
        }
        if (in_array($operation, ['forms.trash', 'forms.visibility'], true)) {
            $unpublish = $operation === 'forms.visibility';
            $revision = $unchanged ? 7 : 8;

            return (object) [
                'kind' => 'form_lifecycle_result', 'version' => 1,
                'operation_type' => $operation, 'operation_version' => 1,
                'variant' => $unpublish ? 'draft' : 'single',
                ...($unpublish ? ['observation' => 'recorded'] : []),
                'items' => [(object) [
                    'workspace_id' => 12, 'form_id' => 42, 'previous_revision' => 7,
                    'revision' => $revision, 'etag' => '"form-42-v'.$revision.'"',
                    'outcome' => $unpublish
                        ? ($unchanged ? 'already_draft' : 'unpublished')
                        : ($unchanged ? 'already_trashed' : 'trashed'),
                ]],
                'counts' => (object) ['targets' => 1, 'changes' => (int) ! $unchanged, 'unchanged' => (int) $unchanged],
                'effect' => 'committed',
            ];
        }
        $result = McpSafeFixtures::saved();
        if ($unchanged) {
            $result->revision = $result->previous_revision;
            $result->etag = '"form-42-v7"';
            $result->changed_field_ids = [];
            $result->status = 'no_op';
        }

        return McpSafeFixtures::envelope($operation, $result, $state);
    }

    public static function record(string $operation, string $nativeState = 'saved', string $jobState = 'succeeded'): stdClass
    {
        return (object) [
            'receipt' => self::receipt($operation, $jobState),
            'result' => self::nativeResult($operation, $nativeState),
        ];
    }

    public static function cancellationShapeDefects(): array
    {
        return [
            'malformed target UUID' => static fn ($result) => $result->target_operation_id = 'not-a-uuid',
            'target UUID newline' => static fn ($result) => $result->target_operation_id .= "\n",
            'malformed receipt UUID' => static fn ($result) => $result->target_receipt_at_commit->operation_id = 'not-a-uuid',
            'recursive target origin' => static fn ($result) => $result->target_receipt_at_commit->operation_type = CancellationSchemas::OPERATION,
            'unknown target origin' => static fn ($result) => $result->target_receipt_at_commit->operation_type = 'forms.create',
            'future target version' => static fn ($result) => $result->target_receipt_at_commit->operation_version = 2,
            'null target receipt' => static fn ($result) => $result->target_receipt_at_commit = null,
            'list target receipt' => static fn ($result) => $result->target_receipt_at_commit = [],
            'nested private field' => static fn ($result) => $result->target_receipt_at_commit->private = 'synthetic-private-canary',
            'nested unknown state' => static fn ($result) => $result->target_receipt_at_commit->state = 'recalled',
            'nested counter overflow' => static fn ($result) => $result->target_receipt_at_commit->total = 501,
            'nested outcome overflow' => static fn ($result) => $result->target_receipt_at_commit->outcomes = array_fill(0, 101, $result->target_receipt_at_commit->outcomes[0]),
            'nested outcome private field' => static fn ($result) => $result->target_receipt_at_commit->outcomes[0]->private = 'synthetic-private-canary',
            'nested unknown outcome code' => static fn ($result) => $result->target_receipt_at_commit->outcomes[0]->code = 'recalled',
            'rollback claim' => static fn ($result) => $result->rollback = 'performed',
            'unknown outcome' => static fn ($result) => $result->outcome = 'all_effects_stopped',
            'stopped count overflow' => static fn ($result) => $result->newly_cancelled_items = 501,
            'stopped count coercion' => static fn ($result) => $result->newly_cancelled_items = '1',
            'pending flag coercion' => static fn ($result) => $result->pending_approval_cancelled = 1,
            'invented current observation' => static fn ($result) => $result->observation = 'current',
        ];
    }

    /** Shape-valid counterexamples: the pure reader has no source plan or preview binding. */
    public static function cancellationBindingCounterexamples(): array
    {
        return [
            'target UUID differs from nested receipt' => static fn ($result) => $result->target_operation_id = McpSafeFixtures::OTHER_UUID,
            'command UUID reused as target' => static function ($result): void {
                $result->target_operation_id = $result->target_receipt_at_commit->operation_id = McpSafeFixtures::UUID;
            },
            'supported target origin substitution' => static fn ($result) => $result->target_receipt_at_commit->operation_type = 'forms.trash',
            'nested counter sum exceeds total' => static fn ($result) => $result->target_receipt_at_commit->completed = 2,
            'nested duplicate outcome' => static fn ($result) => $result->target_receipt_at_commit->outcomes[] = clone $result->target_receipt_at_commit->outcomes[0],
            'nested outcome index exceeds total' => static fn ($result) => $result->target_receipt_at_commit->outcomes[0]->item_id = 2,
            'requested outcome without target flag' => static fn ($result) => $result->target_receipt_at_commit->cancel_requested = false,
            'already requested with new transitions' => static fn ($result) => $result->outcome = 'already_requested',
            'pending cancelled with persisted effects' => static fn ($result) => $result->pending_approval_cancelled = true,
            'stopped count exceeds recorded total' => static fn ($result) => $result->newly_cancelled_items = 2,
        ];
    }

    private static function cancellationResult(string $state): stdClass
    {
        return match ($state) {
            'saved' => McpCancellationContracts::result(),
            'already_requested' => McpCancellationContracts::result([
                'outcome' => 'already_requested', 'newly_cancelled_items' => 0,
            ]),
            'no_unstarted_work' => McpCancellationContracts::result([
                'outcome' => 'no_unstarted_work', 'newly_cancelled_items' => 0,
            ], [
                'state' => 'succeeded', 'completed' => 1, 'cancel_requested' => false,
                'artifact_ids' => [McpSafeFixtures::OTHER_UUID],
                'outcomes' => [(object) ['item_id' => 1, 'state' => 'succeeded', 'code' => null]],
            ]),
            'pending_approval_cancelled' => McpCancellationContracts::result([
                'pending_approval_cancelled' => true, 'newly_cancelled_items' => 0,
            ], ['operation_type' => 'forms.trash', 'total' => 0, 'outcomes' => []]),
            'running', 'accepted', 'uncertain' => McpCancellationContracts::result([
                'newly_cancelled_items' => 0,
            ], [
                'state' => $state, 'accepted' => (int) ($state === 'accepted'), 'uncertain' => (int) ($state === 'uncertain'),
                'outcomes' => [(object) [
                    'item_id' => 1, 'state' => $state, 'code' => $state === 'uncertain' ? 'unknown_effect' : null,
                ]],
            ]),
            default => throw new \InvalidArgumentException('Unknown synthetic cancellation record state.'),
        };
    }

    private static function exportResult(string $state): stdClass
    {
        $result = (object) [
            'kind' => 'submission_export', 'version' => 1, 'format' => 'csv', 'renderer_version' => 1,
            'row_count' => 0, 'captured_at' => McpSafeFixtures::TIME, 'field_ids' => ['name', 'lines::old'],
            'state' => $state,
        ];
        if ($state === 'available') {
            $result->artifact = (object) [
                'artifact_id' => McpSafeFixtures::OTHER_UUID, 'workspace_id' => 12, 'form_id' => 42,
                'media_type' => 'text/csv', 'bytes' => 123,
                'created_at' => McpSafeFixtures::TIME, 'expires_at' => '2026-04-02T13:00:00Z',
                'status' => 'available',
            ];
        } elseif ($state === 'unavailable') {
            $result->reason = 'expired';
        }

        return $result;
    }
}
