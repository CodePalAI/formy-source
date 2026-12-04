<?php

namespace App\Service\Mcp\Cancellation;

use App\Models\Mcp\McpOperation;
use App\Service\Mcp\Auth\McpAuthorityPhase;
use App\Service\Mcp\Auth\McpCredentialContext;
use App\Service\Mcp\Auth\McpPolicyContext;
use App\Service\Mcp\Control\McpCancellationAuthority;
use App\Service\Mcp\Control\McpCancellationFrame;
use App\Service\Mcp\Operations\DurableOperationAdapter;
use App\Service\Mcp\Operations\OperationException;
use App\Service\Mcp\Operations\OperationFailure;
use App\Service\Mcp\Operations\RetainedResultAdapter;
use App\Service\Mcp\Operations\SemanticProposal;
use App\Service\Mcp\Schemas\Cancellation\CancellationSchemas;
use App\Service\Mcp\Schemas\JsonValue;
use App\Service\Mcp\Schemas\SchemaValidator;
use stdClass;

final readonly class CancellationAdapter implements DurableOperationAdapter, RetainedResultAdapter
{
    public function __construct(
        private McpCancellationAuthority $authority,
        private ?McpCancellationFrame $frame = null,
        private ?self $registered = null,
    ) {
    }

    public function forPhase(McpCancellationFrame $frame): self
    {
        if ($this->frame !== null) {
            throw new OperationException(OperationFailure::InvalidState);
        }

        return new self($this->authority, $frame, $this);
    }

    public function canonical(): self
    {
        return $this->registered ?? $this;
    }

    public function operationId(): string
    {
        return CancellationSchemas::OPERATION;
    }

    public function version(): int
    {
        return 1;
    }

    public function validate(stdClass $arguments): stdClass
    {
        return (new SchemaValidator())->validate(CancellationSchemas::input(), $arguments);
    }

    public function lockTargets(McpPolicyContext $context, stdClass $arguments, ?SemanticProposal $proposal): void
    {
        $frame = $this->phase($context);
        $arguments = $this->validate($arguments);
        if ($arguments->operation_id !== $frame->target($context)->operationId
            || ($proposal !== null && JsonValue::canonical($arguments) !== JsonValue::canonical(CancellationPlan::fromProposal($proposal)->proposal()->changes->arguments))) {
            throw new OperationException(OperationFailure::StaleProposal);
        }
        $this->authority->assertWitness($context, $frame->target($context), $frame->phase, $proposal);
    }

    public function prepare(McpCredentialContext $context, stdClass $arguments): SemanticProposal
    {
        return $this->authority->capture($context, $this->phase($context), $this->validate($arguments));
    }

    public function refresh(McpCredentialContext $context, SemanticProposal $proposal): SemanticProposal
    {
        $frame = $this->phase($context);
        $plan = CancellationPlan::fromProposal($proposal);
        $plan->assertTarget($frame->target($context));
        $this->authority->authorize($context, $frame->target($context), $frame->phase, $proposal);

        return $plan->proposal();
    }

    public function preview(McpCredentialContext $context, SemanticProposal $proposal): stdClass
    {
        $this->refresh($context, $proposal);

        return CancellationPlan::fromProposal($proposal)->preview();
    }

    public function commit(McpCredentialContext $context, SemanticProposal $proposal, string $operationId): stdClass
    {
        $frame = $this->phase($context);
        if ($frame->phase !== McpAuthorityPhase::Approval) {
            throw new OperationException(OperationFailure::InvalidApproval);
        }
        $operation = McpOperation::find($operationId) ?? throw new OperationException(OperationFailure::NotFound);
        $frame->assertCommand($context, $operation);

        return $this->authority->stop($context, $frame, $proposal);
    }

    public function revalidateDispatch(McpPolicyContext $context, SemanticProposal $proposal, stdClass $committedResult): void
    {
        throw new OperationException(OperationFailure::NotConfigured);
    }

    public function lockResultTargets(McpCredentialContext $context, SemanticProposal $proposal, stdClass $committedResult): void
    {
        $this->revalidateResult($context, $proposal, $committedResult);
    }

    public function revalidateResult(McpCredentialContext $context, SemanticProposal $proposal, stdClass $committedResult): void
    {
        $frame = $this->phase($context);
        if ($frame->phase !== McpAuthorityPhase::Result) {
            throw new OperationException(OperationFailure::InvalidState);
        }
        $this->authority->authorize($context, $frame->target($context), $frame->phase, $proposal, $committedResult);
    }

    public function projectResult(McpCredentialContext $context, SemanticProposal $proposal, stdClass $result): stdClass
    {
        $this->revalidateResult($context, $proposal, $result);

        return CancellationPlan::fromProposal($proposal)->result($result);
    }

    public function phase(McpPolicyContext $context): McpCancellationFrame
    {
        if (! $context instanceof McpCredentialContext || $this->frame === null) {
            throw new OperationException(OperationFailure::InvalidState);
        }
        $this->frame->assertActive($context);

        return $this->frame;
    }
}
