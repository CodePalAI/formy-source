<?php

namespace App\Service\Mcp\Operations;

use App\Models\Forms\Form;
use App\Models\Mcp\McpOperation;
use App\Models\Workspace;
use App\Service\Mcp\Auth\McpAuthorizationTarget;
use App\Service\Mcp\Auth\McpCredentialContext;
use App\Service\Mcp\Auth\McpOperationAuthorization;
use App\Service\Mcp\Auth\McpOperationPolicy;
use App\Service\Mcp\Auth\McpPolicyContext;
use App\Service\Mcp\Contracts\OperationContract;
use App\Service\Mcp\Lifecycle\FormCreatePlan;
use App\Service\Mcp\Schemas\FormsLifecycle\CreateSchemas;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Str;

final readonly class OperationRecordPolicy implements McpOperationPolicy
{
    public function __construct(private StoredOperation $stored)
    {
    }

    public function authorize(McpPolicyContext $context, OperationContract $contract, array $arguments): McpOperationAuthorization
    {
        if (! $context instanceof McpCredentialContext) {
            throw new OperationException(OperationFailure::Forbidden);
        }
        $id = $arguments['operation_id'] ?? null;
        if (! in_array($contract->id, ['operations.status', 'operations.result', 'operations.cancel'], true)
            || ! is_string($id) || ! Str::isUuid($id)) {
            throw new OperationException(OperationFailure::NotFound);
        }
        $operation = McpOperation::query()->find($id) ?? throw new OperationException(OperationFailure::NotFound);
        $this->stored->assertOwner($context, $operation);
        if ($operation->payload_pruned_at !== null) {
            throw new OperationException(OperationFailure::NotFound);
        }
        $proposal = $this->stored->proposal($operation);
        $targets = [];
        foreach ($proposal->targets as $target) {
            if ($target->type === 'account') {
                if ($target->id !== $context->actor()->id) {
                    throw new OperationException(OperationFailure::NotFound);
                }
                $targets[] = McpAuthorizationTarget::account();
            } elseif ($target->type === 'workspace') {
                $workspace = Workspace::query()->find($target->id) ?? throw new OperationException(OperationFailure::NotFound);
                Gate::forUser($context->actor())->authorize('view', $workspace);
                $targets[] = McpAuthorizationTarget::workspace($workspace);
            } elseif ($target->type === 'form_initialization') {
                if ($operation->operation_type !== CreateSchemas::OPERATION
                    || $operation->schema_version !== CreateSchemas::PROPOSAL_VERSION) {
                    throw new OperationException(OperationFailure::NotFound);
                }
                $plan = FormCreatePlan::fromProposal($proposal);
                $workspace = Workspace::query()->find($plan->workspaceId())
                    ?? throw new OperationException(OperationFailure::NotFound);
                Gate::forUser($context->actor())->authorize('view', $workspace);
                $targets[] = McpAuthorizationTarget::workspace($workspace);
            } else {
                $form = Form::withTrashed()->find($target->id);
                if ($form === null || $form->workspace_id !== $target->workspace_id) {
                    throw new OperationException(OperationFailure::NotFound);
                }
                Gate::forUser($context->actor())->authorize('view', $form);
                $targets[] = McpAuthorizationTarget::form($form);
            }
        }

        return new McpOperationAuthorization($targets);
    }
}
