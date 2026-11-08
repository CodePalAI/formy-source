<?php

namespace App\Service\Mcp\Cancellation;

use App\Service\Mcp\Auth\McpAuthorityPhase;
use App\Service\Mcp\Auth\McpCredentialContext;
use App\Service\Mcp\Auth\McpExecutionPolicy;
use App\Service\Mcp\Auth\McpOperationAuthorization;
use App\Service\Mcp\Auth\McpPolicyContext;
use App\Service\Mcp\Auth\McpRetainedReadPolicy;
use App\Service\Mcp\Contracts\OperationContract;
use App\Service\Mcp\Control\McpCancellationAuthority;
use App\Service\Mcp\Control\McpCancellationFrame;
use App\Service\Mcp\Operations\OperationException;
use App\Service\Mcp\Operations\OperationFailure;
use App\Service\Mcp\Operations\SemanticProposal;
use App\Service\Mcp\Schemas\Cancellation\CancellationSchemas;
use stdClass;

final readonly class CancellationPolicy implements McpExecutionPolicy, McpRetainedReadPolicy
{
    public function __construct(private McpCancellationAuthority $source, private ?McpCancellationFrame $frame = null)
    {
    }

    public function authority(): McpCancellationAuthority
    {
        return $this->source;
    }

    public function forPhase(McpCancellationFrame $frame): self
    {
        if ($this->frame !== null) {
            throw new OperationException(OperationFailure::InvalidState);
        }

        return new self($this->source, $frame);
    }

    public function assertScope(McpCredentialContext $context, McpAuthorityPhase $phase, ?SemanticProposal $proposal = null): void
    {
        $frame = $this->phase($context);
        $target = $frame->target($context);
        if ($phase === McpAuthorityPhase::Status) {
            $this->source->authorize($context, $target, $phase);

            return;
        }
        $this->source->assertWitness($context, $target, $frame->phase, $proposal ?? $frame->proposal($context));
    }

    public function authorize(McpPolicyContext $context, OperationContract $operation, array $arguments): McpOperationAuthorization
    {
        $frame = $this->phase($context);
        $target = $frame->target($context);
        if ($operation->id !== CancellationSchemas::OPERATION || $operation->version !== 1
            || ($arguments['operation_id'] ?? null) !== $target->operationId) {
            throw new OperationException(OperationFailure::StaleProposal);
        }

        return $this->source->authorize($context, $target, $frame->phase, $frame->proposal($context), $frame->result($context));
    }

    public function lockAuthorization(McpPolicyContext $context, OperationContract $operation, array $arguments): void
    {
        $this->authorize($context, $operation, $arguments);
    }

    public function lockRetainedAuthorization(
        McpCredentialContext $context,
        OperationContract $operation,
        SemanticProposal $proposal,
        stdClass $committedResult,
        McpOperationAuthorization $originalRequirements,
    ): void {
        $this->authorizeRetained($context, $operation, get_object_vars($proposal->changes->arguments), $proposal, $committedResult, $originalRequirements);
    }

    public function authorizeRetained(
        McpCredentialContext $context,
        OperationContract $operation,
        array $arguments,
        SemanticProposal $proposal,
        stdClass $committedResult,
        McpOperationAuthorization $originalRequirements,
    ): McpOperationAuthorization {
        $frame = $this->phase($context);
        if ($operation->id !== CancellationSchemas::OPERATION || $operation->version !== 1
            || $frame->phase !== McpAuthorityPhase::Result || ($arguments['operation_id'] ?? null) !== $frame->target($context)->operationId) {
            throw new OperationException(OperationFailure::InvalidState);
        }

        return $this->source->authorize($context, $frame->target($context), $frame->phase, $proposal, $committedResult);
    }

    private function phase(McpPolicyContext $context): McpCancellationFrame
    {
        if (! $context instanceof McpCredentialContext || $this->frame === null) {
            throw new OperationException(OperationFailure::InvalidState);
        }
        $this->frame->assertActive($context);

        return $this->frame;
    }
}
