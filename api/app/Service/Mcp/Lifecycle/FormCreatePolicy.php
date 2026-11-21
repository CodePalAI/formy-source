<?php

namespace App\Service\Mcp\Lifecycle;

use App\Models\UserWorkspace;
use App\Service\Mcp\Auth\McpAuthorityPhase;
use App\Service\Mcp\Auth\McpAuthorizationTarget;
use App\Service\Mcp\Auth\McpCredentialContext;
use App\Service\Mcp\Auth\McpEntitlementPolicy;
use App\Service\Mcp\Auth\McpExecutionPolicy;
use App\Service\Mcp\Auth\McpOperationAuthorization;
use App\Service\Mcp\Auth\McpPolicyContext;
use App\Service\Mcp\Auth\McpRetainedReadPolicy;
use App\Service\Mcp\Contracts\Grant;
use App\Service\Mcp\Contracts\OperationContract;
use App\Service\Mcp\Operations\OperationException;
use App\Service\Mcp\Operations\OperationFailure;
use App\Service\Mcp\Operations\SemanticProposal;
use App\Service\Mcp\Schemas\FormsLifecycle\CreateSchemas;
use App\Service\Plans\EntitlementReadSet;
use Illuminate\Support\Facades\DB;
use stdClass;

final readonly class FormCreatePolicy implements McpEntitlementPolicy, McpExecutionPolicy, McpRetainedReadPolicy
{
    public function __construct(
        private FormCreateAdapter $adapter,
        private FormCreateAccess $access,
        private FormCreationDiscovery $discovery,
    ) {
    }

    public function entitlementReadSet(
        OperationContract $operation,
        array $arguments,
        ?SemanticProposal $proposal,
        McpAuthorityPhase $phase,
        ?stdClass $committedResult = null,
    ): EntitlementReadSet {
        $this->operation($operation);
        $input = CreateSchemas::validateInput((object) $arguments);
        $frame = $this->discovery->forArguments($input);
        if ($proposal !== null) {
            FormCreatePlan::fromProposal($proposal)->assertInput($input);
            if ($proposal->changes->claim_id !== $frame->claimId) {
                throw new OperationException(OperationFailure::StaleProposal);
            }
        }
        if (in_array($phase, [McpAuthorityPhase::Approval, McpAuthorityPhase::Execution], true)) {
            throw new OperationException(OperationFailure::NotConfigured);
        }

        return $frame->readSet($phase === McpAuthorityPhase::Result ? $committedResult : null);
    }

    public function authorize(McpPolicyContext $context, OperationContract $operation, array $arguments): McpOperationAuthorization
    {
        $this->operation($operation);
        if (! $context instanceof McpCredentialContext) {
            throw new OperationException(OperationFailure::NotConfigured);
        }
        $frame = $this->discovery->forArguments(CreateSchemas::validateInput((object) $arguments), $context);
        $workspace = $this->access->authorize($context, $frame);

        return new McpOperationAuthorization([McpAuthorizationTarget::workspace($workspace)], additionalGrants: [Grant::JobsRead]);
    }

    public function lockAuthorization(McpPolicyContext $context, OperationContract $operation, array $arguments): void
    {
        $this->authorize($context, $operation, $arguments);
        $this->lockMembership($context, $arguments['workspace_id']);
    }

    public function lockRetainedAuthorization(
        McpCredentialContext $context,
        OperationContract $operation,
        SemanticProposal $proposal,
        stdClass $committedResult,
        McpOperationAuthorization $originalRequirements,
    ): void {
        $this->operation($operation);
        $plan = FormCreatePlan::fromProposal($proposal);
        $this->access->assertOriginalRequirements($plan, $originalRequirements);
        $this->adapter->revalidateResult($context, $proposal, $committedResult);
        $this->lockMembership($context, $plan->workspaceId());
    }

    public function authorizeRetained(
        McpCredentialContext $context,
        OperationContract $operation,
        array $arguments,
        SemanticProposal $proposal,
        stdClass $committedResult,
        McpOperationAuthorization $originalRequirements,
    ): McpOperationAuthorization {
        $this->operation($operation);
        $plan = FormCreatePlan::fromProposal($proposal);
        $plan->assertInput(CreateSchemas::validateInput((object) $arguments));
        $this->access->assertOriginalRequirements($plan, $originalRequirements);
        $this->adapter->revalidateResult($context, $proposal, $committedResult);
        $frame = $this->adapter->frame($context, $plan);
        $workspace = $this->access->authorize($context, $frame, $proposal, $committedResult);
        $form = $this->access->form($context, $workspace, $committedResult->form_id);

        return new McpOperationAuthorization([
            McpAuthorizationTarget::workspace($workspace),
            McpAuthorizationTarget::form($form),
        ], additionalGrants: [Grant::JobsRead]);
    }

    private function operation(OperationContract $operation): void
    {
        if ($operation->id !== CreateSchemas::OPERATION || $operation->version !== 1) {
            throw new OperationException(OperationFailure::NotConfigured);
        }
    }

    private function lockMembership(McpPolicyContext $context, int $workspaceId): void
    {
        if (DB::transactionLevel() < 1 || UserWorkspace::query()->where('user_id', $context->actor()->id)
            ->where('workspace_id', $workspaceId)->orderBy('id')->lockForUpdate()->first() === null) {
            throw new OperationException(OperationFailure::Forbidden);
        }
    }
}
