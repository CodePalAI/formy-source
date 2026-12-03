<?php

namespace App\Service\Mcp\Lifecycle;

use App\Models\UserWorkspace;
use App\Service\Mcp\Auth\McpAuthorityPhase;
use App\Service\Mcp\Auth\McpAuthorizationTarget;
use App\Service\Mcp\Auth\McpCredentialContext;
use App\Service\Mcp\Auth\McpEntitlementPolicy;
use App\Service\Mcp\Auth\McpExecutionPolicy;
use App\Service\Mcp\Auth\McpOAuthException;
use App\Service\Mcp\Auth\McpOperationAuthorization;
use App\Service\Mcp\Auth\McpPolicyContext;
use App\Service\Mcp\Auth\McpRetainedReadPolicy;
use App\Service\Mcp\Contracts\Grant;
use App\Service\Mcp\Contracts\OperationContract;
use App\Service\Mcp\Operations\OperationException;
use App\Service\Mcp\Operations\OperationFailure;
use App\Service\Mcp\Operations\SemanticProposal;
use App\Service\Mcp\Schemas\FormsLifecycle\UnpublishSchemas;
use App\Service\Plans\EntitlementReadSet;
use Illuminate\Support\Facades\DB;
use stdClass;

final readonly class FormUnpublishPolicy implements McpEntitlementPolicy, McpExecutionPolicy, McpRetainedReadPolicy
{
    public function __construct(private FormUnpublishAdapter $adapter, private FormLifecycleAccess $access)
    {
    }

    public function entitlementReadSet(
        OperationContract $operation,
        array $arguments,
        ?SemanticProposal $proposal,
        McpAuthorityPhase $phase,
        ?stdClass $committedResult = null,
    ): EntitlementReadSet {
        if ($operation->id !== UnpublishSchemas::OPERATION || $operation->version !== $this->adapter->version()) {
            throw new OperationException(OperationFailure::NotConfigured);
        }
        $input = $this->adapter->validate((object) $arguments);
        $this->access->assertFrozenTargets($input, $proposal);

        return $phase === McpAuthorityPhase::Status
            ? $this->access->metadataReadSet($input->workspace_id, array_column($input->targets, 'form_id'))
            : $this->access->unpublishReadSet($input->workspace_id, array_column($input->targets, 'form_id'));
    }

    public function authorize(McpPolicyContext $context, OperationContract $operation, array $arguments): McpOperationAuthorization
    {
        if ($operation->id !== UnpublishSchemas::OPERATION) {
            throw new OperationException(OperationFailure::NotConfigured);
        }
        $input = $this->adapter->validate((object) $arguments);
        $this->access->nativeScope($context, $this->access->unpublishReadSet($input->workspace_id, array_column($input->targets, 'form_id')));
        $forms = $this->access->authorizeUnpublish($context, $input->workspace_id, array_column($input->targets, 'form_id'));

        return new McpOperationAuthorization(
            $forms->map(fn ($form) => McpAuthorizationTarget::form($form, $this->access->fieldScope($form)))->all(),
            requiresApproval: true,
            additionalGrants: [Grant::JobsRead],
        );
    }

    public function lockAuthorization(McpPolicyContext $context, OperationContract $operation, array $arguments): void
    {
        if (DB::transactionLevel() < 1 || $operation->id !== UnpublishSchemas::OPERATION) {
            throw new OperationException(OperationFailure::InvalidState);
        }
        $input = $this->adapter->validate((object) $arguments);
        $this->access->nativeScope($context, $this->access->unpublishReadSet($input->workspace_id, array_column($input->targets, 'form_id')));
        $this->lockMembership($context, $input->workspace_id);
        $this->authorize($context, $operation, $arguments);
    }

    public function lockRetainedAuthorization(
        McpCredentialContext $context,
        OperationContract $operation,
        SemanticProposal $proposal,
        stdClass $committedResult,
        McpOperationAuthorization $originalRequirements,
    ): void {
        $this->access->assertRetainedTargets($proposal, $originalRequirements);
        $this->adapter->revalidateResult($context, $proposal, $committedResult);
        $this->lockMembership($context, $proposal->targets[0]->workspace_id);
    }

    public function authorizeRetained(
        McpCredentialContext $context,
        OperationContract $operation,
        array $arguments,
        SemanticProposal $proposal,
        stdClass $committedResult,
        McpOperationAuthorization $originalRequirements,
    ): McpOperationAuthorization {
        $this->access->nativeScope($context, $this->entitlementReadSet(
            $operation,
            $arguments,
            $proposal,
            McpAuthorityPhase::Result,
            $committedResult,
        ), $proposal);
        $this->access->assertRetainedTargets($proposal, $originalRequirements);
        $this->adapter->revalidateResult($context, $proposal, $committedResult);
        $forms = $this->access->authorizeUnpublish($context, $proposal->targets[0]->workspace_id, array_column($proposal->targets, 'id'));

        return new McpOperationAuthorization(
            $forms->map(fn ($form) => McpAuthorizationTarget::form($form, $this->access->fieldScope($form)))->all(),
            requiresApproval: true,
            additionalGrants: [Grant::JobsRead],
        );
    }

    private function lockMembership(McpPolicyContext $context, int $workspaceId): void
    {
        $membership = UserWorkspace::query()->where('user_id', $context->actor()->id)
            ->where('workspace_id', $workspaceId)->orderBy('id')->lockForUpdate()->first();
        if ($membership === null) {
            throw new McpOAuthException('access_denied', 403);
        }
    }
}
