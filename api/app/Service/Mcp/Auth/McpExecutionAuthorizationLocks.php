<?php

namespace App\Service\Mcp\Auth;

use App\Models\UserWorkspace;
use App\Service\Mcp\Contracts\OperationRegistry;
use App\Service\Mcp\Cancellation\CancellationPolicy;
use App\Service\Mcp\Control\McpCancellationFrame;
use App\Service\Mcp\Operations\OperationException;
use App\Service\Mcp\Operations\OperationFailure;
use App\Service\Mcp\Operations\SemanticProposal;
use Illuminate\Support\Facades\DB;
use stdClass;

final readonly class McpExecutionAuthorizationLocks
{
    public function __construct(private McpOperationPolicies $policies)
    {
    }

    /** Caller holds User, Connection, Client and the adapter's sorted target roots. */
    public function acquire(McpPolicyContext $context, string $operationId, array $arguments, ?McpCancellationFrame $frame = null): void
    {
        if (DB::transactionLevel() < 1) {
            throw new OperationException(OperationFailure::InvalidState);
        }
        $policy = $this->policies->forOperation($operationId);
        if (! $policy instanceof McpExecutionPolicy) {
            throw new OperationException(OperationFailure::NotConfigured);
        }
        if ($policy instanceof CancellationPolicy) {
            if ($frame === null) {
                throw new OperationException(OperationFailure::InvalidState);
            }
            $policy = $policy->forPhase($frame);
        }
        $this->common($context);
        $policy->lockAuthorization($context, OperationRegistry::application()->get($operationId), $arguments);
    }

    public function retained(
        McpCredentialContext $context,
        string $operationId,
        SemanticProposal $proposal,
        stdClass $committedResult,
        McpOperationAuthorization $originalRequirements,
        ?McpCancellationFrame $frame = null,
    ): void {
        if (DB::transactionLevel() < 1) {
            throw new OperationException(OperationFailure::InvalidState);
        }
        $policy = $this->policies->forOperation($operationId);
        if (! $policy instanceof McpExecutionPolicy || ! $policy instanceof McpRetainedReadPolicy) {
            throw new OperationException(OperationFailure::NotConfigured);
        }
        if ($policy instanceof CancellationPolicy) {
            if ($frame === null) {
                throw new OperationException(OperationFailure::InvalidState);
            }
            $policy = $policy->forPhase($frame);
        }
        $this->common($context);
        $policy->lockRetainedAuthorization($context, OperationRegistry::application()->get($operationId), $proposal, $committedResult, $originalRequirements);
    }

    public function common(McpPolicyContext $context): void
    {
        if (DB::transactionLevel() < 1) {
            throw new OperationException(OperationFailure::InvalidState);
        }
        UserWorkspace::query()->where('user_id', $context->identifiers()['user_id'])
            ->whereIn('workspace_id', array_column($context->grants()->selection()['workspaces'], 'workspace_id'))
            ->orderBy('workspace_id')->orderBy('id')->lockForUpdate()->get(['id']);
        $context->actor()->twoFactorAuth()->lockForUpdate()->first();
    }
}
