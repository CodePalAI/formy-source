<?php

namespace App\Service\Mcp\Cancellation;

use App\Models\Mcp\McpOperation;
use App\Service\Mcp\Auth\McpExecutionBinding;
use App\Service\Mcp\Auth\McpOperationAuthorization;
use App\Service\Mcp\Control\CancellationProofMode;
use App\Service\Mcp\Control\McpCancellationTarget;
use App\Service\Mcp\Operations\OperationException;
use App\Service\Mcp\Operations\OperationFailure;
use App\Service\Mcp\Operations\OperationLimits;
use App\Service\Mcp\Operations\SemanticProposal;
use App\Service\Mcp\Schemas\Cancellation\CancellationSchemas;
use App\Service\Mcp\Schemas\ContractLimits;
use App\Service\Mcp\Schemas\ErrorCode;
use App\Service\Mcp\Schemas\JsonValue;
use App\Service\Mcp\Schemas\SchemaValidator;
use Carbon\CarbonImmutable;
use App\Service\Plans\EntitlementWitness;
use stdClass;

final readonly class CancellationPlan
{
    private function __construct(private string $canonical)
    {
    }

    public static function capture(
        stdClass $arguments,
        McpCancellationTarget $target,
        McpOperation $origin,
        SemanticProposal $source,
        McpOperationAuthorization $requirements,
        int $maximum,
        ?EntitlementWitness $witness,
    ): self {
        $pending = $target->mode === CancellationProofMode::Pending;
        $preview = (object) [
            'kind' => 'operation_cancellation', 'version' => 1,
            'operation_type' => CancellationSchemas::OPERATION, 'operation_version' => 1,
            'target_operation_id' => $origin->id, 'target_operation_type' => $origin->operation_type,
            'target_operation_version' => $origin->operation_version,
            'source_proof_mode' => $target->mode->value, 'observed_state' => $origin->state,
            'pending_approval_included' => $pending, 'planned_items' => count($source->effects),
            'max_unstarted_items' => $maximum,
            'expires_no_later_than' => $target->expiresAt->utc()->format('Y-m-d\TH:i:s\Z'),
            'warnings' => CancellationSchemas::WARNINGS,
        ];
        $binding = app(McpExecutionBinding::class);
        $changes = (object) [
            'profile' => 'operation_cancellation_v1',
            'arguments' => $arguments,
            'source' => (object) [
                'operation_id' => $target->operationId, 'operation_type' => $target->operationType,
                'operation_version' => $target->operationVersion, 'schema_version' => $target->schemaVersion,
                'proof_mode' => $target->mode->value, 'binding_hash' => $target->bindingHash,
                'proposal_hash' => $target->proposalHash, 'requirements_hash' => $target->requirementsHash,
                'requirements' => $binding->authorization($requirements),
                'expires_at' => $preview->expires_no_later_than,
                'retain_until' => $target->retainUntil->utc()->format('Y-m-d\TH:i:s\Z'),
                'effect_keys' => self::effectKeys($origin->id, $origin->proposal_hash, count($source->effects)),
            ],
            'preview' => $preview,
        ];

        return self::fromProposal(new SemanticProposal(
            1,
            $source->targets,
            $source->fields,
            [],
            [],
            null,
            null,
            new stdClass(),
            $changes,
            [],
            $witness,
        ));
    }

    public static function fromProposal(SemanticProposal $proposal): self
    {
        $changes = (new SchemaValidator())->validate(CancellationSchemas::plan(), $proposal->changes, ErrorCode::InvalidOutput, self::budget());
        $source = $changes->source;
        $preview = $changes->preview;
        $pending = $source->proof_mode === CancellationProofMode::Pending->value;
        $requirements = app(McpExecutionBinding::class)->restoreAuthorization($source->requirements);
        if ($proposal->schemaVersion !== 1 || $proposal->rowIds !== [] || $proposal->recipientIds !== []
            || $proposal->effects !== [] || $proposal->cost !== null || $proposal->destination !== null
            || get_object_vars($proposal->quota) !== []
            || $source->operation_id !== $changes->arguments->operation_id
            || $preview->target_operation_id !== $source->operation_id
            || $preview->target_operation_type !== $source->operation_type
            || $preview->target_operation_version !== $source->operation_version
            || $preview->source_proof_mode !== $source->proof_mode
            || $preview->pending_approval_included !== $pending
            || ($pending ? $preview->observed_state !== 'awaiting_approval' || $preview->max_unstarted_items !== 0
                : ! in_array($preview->observed_state, ['queued', 'running'], true))
            || $preview->planned_items !== count($source->effect_keys)
            || $preview->max_unstarted_items > $preview->planned_items
            || $preview->expires_no_later_than !== $source->expires_at
            || $preview->warnings !== CancellationSchemas::WARNINGS
            || CarbonImmutable::parse($source->expires_at)->gt(CarbonImmutable::parse($source->retain_until))
            || ! hash_equals($source->requirements_hash, app(McpExecutionBinding::class)->authorizationHash($requirements))
            || $source->effect_keys !== self::effectKeys($source->operation_id, $source->proposal_hash, $preview->planned_items)) {
            throw new OperationException(OperationFailure::StaleProposal);
        }
        $targets = array_column($proposal->targets, null, 'id');
        $fields = array_column($proposal->fields, 'field_ids', 'form_id');
        if (count($targets) !== count($requirements->targets) || count($fields) !== count($targets)
            || count($targets) !== count($proposal->targets) || count($fields) !== count($proposal->fields)) {
            throw new OperationException(OperationFailure::StaleProposal);
        }
        foreach ($requirements->targets as $required) {
            $target = $targets[$required->formId] ?? null;
            $selected = $fields[$required->formId] ?? null;
            if ($target === null || $target->type !== 'form' || $target->workspace_id !== $required->workspaceId
                || $required->collectionKind !== null || $required->collectionIds !== [] || $selected === null) {
                throw new OperationException(OperationFailure::StaleProposal);
            }
            sort($selected, SORT_STRING);
            if ($selected !== $required->fieldIds) {
                throw new OperationException(OperationFailure::StaleProposal);
            }
        }

        return new self(JsonValue::canonical($proposal->value(), self::budget()));
    }

    public function proposal(): SemanticProposal
    {
        return SemanticProposal::fromValue(json_decode($this->canonical, false, 64, JSON_THROW_ON_ERROR));
    }

    public function source(): stdClass
    {
        return $this->proposal()->changes->source;
    }

    public function preview(): stdClass
    {
        return $this->proposal()->changes->preview;
    }

    public function assertTarget(McpCancellationTarget $target): void
    {
        $source = $this->source();
        if ($source->operation_id !== $target->operationId || $source->operation_type !== $target->operationType
            || $source->operation_version !== $target->operationVersion || $source->schema_version !== $target->schemaVersion
            || $source->proof_mode !== $target->mode->value || $source->binding_hash !== $target->bindingHash
            || $source->proposal_hash !== $target->proposalHash || $source->requirements_hash !== $target->requirementsHash
            || $source->expires_at !== $target->expiresAt->utc()->format('Y-m-d\TH:i:s\Z')
            || $source->retain_until !== $target->retainUntil->utc()->format('Y-m-d\TH:i:s\Z')) {
            throw new OperationException(OperationFailure::StaleProposal);
        }
    }

    public function result(stdClass $value): stdClass
    {
        $result = (new SchemaValidator())->validate(CancellationSchemas::result(), $value, ErrorCode::InvalidOutput);
        $preview = $this->preview();
        $receipt = $result->target_receipt_at_commit;
        $requested = $result->outcome === 'cancellation_requested';
        if ($result->target_operation_id !== $preview->target_operation_id
            || $receipt->operation_id !== $result->target_operation_id
            || $receipt->operation_type !== $preview->target_operation_type
            || $receipt->operation_version !== $preview->target_operation_version
            || $result->newly_cancelled_items > $preview->max_unstarted_items
            || (! $requested && ($result->pending_approval_cancelled || $result->newly_cancelled_items !== 0))
            || $receipt->cancel_requested !== ($result->outcome !== 'no_unstarted_work')
            || ($result->pending_approval_cancelled && (! $preview->pending_approval_included || ! $requested
                || $receipt->state !== 'cancelled' || $receipt->total !== 0))
            || $receipt->total !== ($preview->source_proof_mode === 'pending' ? 0 : $preview->planned_items)
            || $receipt->completed + $receipt->failed + $receipt->accepted + $receipt->uncertain > $receipt->total
            || count($receipt->outcomes) !== min(100, $receipt->total)
            || $receipt->outcomes_truncated !== ($receipt->total > 100)
            || $receipt->artifact_ids !== []) {
            throw new OperationException(OperationFailure::StaleProposal);
        }

        return $result;
    }

    /** @return list<string> */
    public static function effectKeys(string $id, string $proposalHash, int $count): array
    {
        $keys = [];
        for ($position = 1; $position <= $count; $position++) {
            $keys[] = hash('sha256', $id.':'.$position.':'.$proposalHash);
        }

        return $keys;
    }

    private static function budget(): ContractLimits
    {
        return new ContractLimits(bytes: app(OperationLimits::class)->get('proposal_bytes'));
    }
}
