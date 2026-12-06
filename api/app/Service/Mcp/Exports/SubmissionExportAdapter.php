<?php

namespace App\Service\Mcp\Exports;

use App\Models\Mcp\McpOperation;
use App\Service\Mcp\Artifacts\ArtifactRecords;
use App\Service\Mcp\Artifacts\McpArtifactAccess;
use App\Service\Mcp\Auth\McpCredentialContext;
use App\Service\Mcp\Auth\McpExecutionContext;
use App\Service\Mcp\Auth\McpPolicyContext;
use App\Service\Mcp\Operations\DurableOperationAdapter;
use App\Service\Mcp\Operations\OperationException;
use App\Service\Mcp\Operations\OperationFailure;
use App\Service\Mcp\Operations\SemanticProposal;
use App\Service\Mcp\Schemas\ErrorCode;
use App\Service\Mcp\Schemas\Exports\ExportSchemas;
use App\Service\Mcp\Schemas\SafeContractValidator;
use App\Service\Mcp\Schemas\SchemaValidator;
use stdClass;

final readonly class SubmissionExportAdapter implements DurableOperationAdapter
{
    public function __construct(
        private SafeContractValidator $contracts,
        private ExportScope $scope,
        private ExportQuota $quota,
        private ExportReadiness $readiness,
        private ArtifactRecords $records,
        private McpArtifactAccess $access,
    ) {
    }

    public function operationId(): string
    {
        return 'submissions.export';
    }

    public function version(): int
    {
        return 1;
    }

    public function validate(stdClass $arguments): stdClass
    {
        return $this->contracts->inputShape($this->operationId(), $arguments);
    }

    public function lockTargets(McpPolicyContext $context, stdClass $arguments, ?SemanticProposal $proposal): void
    {
        $this->scope->lock($context, $arguments, $proposal);
    }

    public function prepare(McpCredentialContext $context, stdClass $arguments): SemanticProposal
    {
        $this->readiness->assertProducerReady();
        $this->quota->assertCapacity($context);

        return $this->scope->capture($context, $arguments)->proposal();
    }

    public function refresh(McpCredentialContext $context, SemanticProposal $proposal): SemanticProposal
    {
        $this->readiness->assert();
        $plan = ExportPlan::fromProposal($proposal);
        $this->scope->restore($context, $plan);

        return $plan->proposal();
    }

    public function preview(McpCredentialContext $context, SemanticProposal $proposal): stdClass
    {
        return ExportPlan::fromProposal($proposal)->value()->preview;
    }

    public function commit(McpCredentialContext $context, SemanticProposal $proposal, string $operationId): stdClass
    {
        $this->readiness->assert();
        $plan = ExportPlan::fromProposal($proposal);
        $this->scope->restore($context, $plan);
        $this->quota->assertCapacity($context, $operationId);
        $operation = McpOperation::query()->find($operationId) ?? throw new OperationException(OperationFailure::NotFound);
        $artifact = $this->records->create($operation, $plan);

        return (new SchemaValidator())->validate(ExportSchemas::committed(), (object) [
            'operation_id' => $operationId, 'artifact_id' => $artifact->id,
        ], ErrorCode::InvalidOutput);
    }

    public function revalidateDispatch(McpPolicyContext $context, SemanticProposal $proposal, stdClass $committedResult): void
    {
        $this->readiness->assert();
        $result = (new SchemaValidator())->validate(ExportSchemas::committed(), $committedResult, ErrorCode::InvalidOutput);
        $operation = McpOperation::query()->find($result->operation_id) ?? throw new OperationException(OperationFailure::NotFound);
        if ($operation->execution_authority_version !== 1
            || ($context instanceof McpExecutionContext && $context->operationId !== $operation->id)
            || ($context instanceof McpCredentialContext && $context->identifiers()['connection_id'] !== $operation->connection_id)
            || ! ($context instanceof McpExecutionContext || $context instanceof McpCredentialContext)) {
            throw new OperationException(OperationFailure::Forbidden);
        }
        $plan = ExportPlan::fromProposal($proposal);
        $this->scope->restore($context, $plan);
        $this->records->bound($operation, $plan, $result->artifact_id);
    }

    public function projectResult(McpCredentialContext $context, SemanticProposal $proposal, stdClass $result): stdClass
    {
        ExportPlan::fromProposal($proposal);

        return $this->access->result($context, $result);
    }
}
