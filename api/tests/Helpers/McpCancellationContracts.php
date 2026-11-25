<?php

namespace Tests\Helpers;

use App\Service\Mcp\Auth\McpAuthorizationTarget;
use App\Service\Mcp\Auth\McpExecutionBinding;
use App\Service\Mcp\Auth\McpOperationAuthorization;
use App\Service\Mcp\Cancellation\CancellationPlan;
use App\Service\Mcp\Contracts\Grant;
use App\Service\Mcp\Operations\SemanticProposal;
use App\Service\Mcp\Schemas\Cancellation\CancellationSchemas;
use stdClass;

/** Synthetic schema/binding fixtures only, never source authority or runtime qualification. */
final class McpCancellationContracts
{
    public const TARGET = '10000000-0000-4000-8000-000000000001';
    public const KEY = '20000000-0000-4000-8000-000000000002';

    public static function input(): stdClass
    {
        return (object) ['operation_id' => self::TARGET, 'idempotency_key' => self::KEY];
    }

    public static function preview(array $overrides = []): stdClass
    {
        return (object) ($overrides + [
            'kind' => 'operation_cancellation', 'version' => 1,
            'operation_type' => 'operations.cancel', 'operation_version' => 1,
            'target_operation_id' => self::TARGET, 'target_operation_type' => 'submissions.export',
            'target_operation_version' => 1, 'source_proof_mode' => 'committed',
            'observed_state' => 'queued', 'pending_approval_included' => false,
            'planned_items' => 1, 'max_unstarted_items' => 1, 'expires_no_later_than' => '2030-01-02T03:04:05Z',
            'warnings' => CancellationSchemas::WARNINGS,
        ]);
    }

    public static function result(array $overrides = [], array $receipt = []): stdClass
    {
        return (object) ($overrides + [
            'target_operation_id' => self::TARGET, 'outcome' => 'cancellation_requested',
            'pending_approval_cancelled' => false, 'newly_cancelled_items' => 1,
            'target_receipt_at_commit' => (object) ($receipt + [
                'operation_id' => self::TARGET, 'operation_type' => 'submissions.export', 'operation_version' => 1,
                'state' => 'cancelled', 'total' => 1, 'completed' => 0, 'failed' => 0,
                'accepted' => 0, 'uncertain' => 0, 'cancel_requested' => true, 'artifact_ids' => [],
                'outcomes' => [(object) ['item_id' => 1, 'state' => 'cancelled', 'code' => 'cancelled']],
                'outcomes_truncated' => false,
            ]),
            'rollback' => 'not_performed',
        ]);
    }

    public static function proposal(): SemanticProposal
    {
        $binding = app(McpExecutionBinding::class);
        $authorization = new McpOperationAuthorization([
            McpAuthorizationTarget::fromRecorded((object) [
                'workspace_id' => 1, 'form_id' => 1, 'field_ids' => ['name'],
                'collection_kind' => null, 'collection_ids' => [],
            ]),
        ], true, true, [Grant::JobsRead]);
        $hash = str_repeat('a', 64);

        return new SemanticProposal(
            1,
            [(object) ['type' => 'form', 'id' => 1, 'workspace_id' => 1, 'revision' => 7]],
            [(object) ['form_id' => 1, 'field_ids' => ['name']]],
            [],
            [],
            null,
            null,
            new stdClass(),
            (object) [
                'profile' => 'operation_cancellation_v1', 'arguments' => self::input(),
                'source' => (object) [
                    'operation_id' => self::TARGET, 'operation_type' => 'submissions.export', 'operation_version' => 1,
                    'schema_version' => 1, 'proof_mode' => 'committed',
                    'binding_hash' => str_repeat('b', 64), 'proposal_hash' => $hash,
                    'requirements_hash' => $binding->authorizationHash($authorization),
                    'requirements' => $binding->authorization($authorization),
                    'expires_at' => '2030-01-02T03:04:05Z', 'retain_until' => '2030-01-02T04:04:05Z',
                    'effect_keys' => CancellationPlan::effectKeys(self::TARGET, $hash, 1),
                ],
                'preview' => self::preview(),
            ],
            [],
        );
    }
}
