<?php

namespace App\Service\Mcp\Lifecycle;

use App\Models\Forms\Form;
use App\Models\Workspace;
use App\Service\Mcp\Auth\McpCredentialContext;
use App\Service\Mcp\Auth\McpOAuthException;
use App\Service\Mcp\Auth\McpOperationAuthorization;
use App\Service\Mcp\Operations\OperationException;
use App\Service\Mcp\Operations\OperationFailure;
use App\Service\Mcp\Operations\SemanticProposal;
use Illuminate\Support\Facades\Gate;
use stdClass;

final readonly class FormCreateAccess
{
    public function __construct(private FormLifecycleAccess $native)
    {
    }

    public function authorize(McpCredentialContext $context, FormCreationDiscoveryFrame $frame, ?SemanticProposal $proposal = null, ?stdClass $result = null): Workspace
    {
        $frame->assertCredential($context);
        $readSet = $frame->readSet($result);
        $this->native->nativeScope($context, $readSet, $proposal);
        $actor = $context->actor();
        $actor->unsetRelation('workspaces');
        $workspace = Workspace::query()->find($frame->input()->workspace_id);
        if ($workspace === null || Gate::forUser($actor)->denies('view', $workspace)
            || Gate::forUser($actor)->denies('ownsWorkspace', $workspace)
            || Gate::forUser($actor)->denies('create', [Form::class, $workspace])) {
            throw new McpOAuthException('access_denied', 403);
        }
        foreach (FormCreatePlan::GRANTS as $grant) {
            if (! in_array($grant->value, $context->scopeCeiling(), true)
                || ! $context->grants()->allowsWorkspace($grant, $workspace->id)) {
                throw new McpOAuthException('insufficient_scope', 403);
            }
        }
        foreach (array_keys($readSet->formWorkspaces) as $formId) {
            $this->form($context, $workspace, $formId);
        }

        return $workspace;
    }

    public function form(McpCredentialContext $context, Workspace $workspace, int $formId): Form
    {
        $form = Form::query()->where('workspace_id', $workspace->id)->find($formId);
        if ($form === null || Gate::forUser($context->actor())->denies('view', $form)) {
            throw new OperationException(OperationFailure::NotFound);
        }

        return $form;
    }

    public function assertOriginalRequirements(FormCreatePlan $plan, McpOperationAuthorization $requirements): void
    {
        $target = $requirements->targets[0] ?? null;
        if (count($requirements->targets) !== 1 || $target === null || $target->workspaceId !== $plan->workspaceId()
            || $target->formId !== null || $target->fieldIds !== [] || $target->collectionKind !== null
            || $target->collectionIds !== [] || $requirements->usesSensitiveData || $requirements->requiresApproval
            || $requirements->additionalGrants !== [\App\Service\Mcp\Contracts\Grant::JobsRead]) {
            throw new OperationException(OperationFailure::StaleProposal);
        }
    }

    public function canDiscover(McpCredentialContext $context): bool
    {
        $required = array_column(FormCreatePlan::GRANTS, 'value');
        if (array_diff($required, $context->scopeCeiling()) !== []) {
            return false;
        }
        $actor = $context->actor();
        $actor->unsetRelation('workspaces');
        foreach ($context->grants()->selection()['workspaces'] as $entry) {
            if ($entry['forms'] !== null || array_diff($required, $entry['grants']) !== []) {
                continue;
            }
            $workspace = Workspace::query()->find($entry['workspace_id']);
            if ($workspace !== null && Gate::forUser($actor)->allows('view', $workspace)
                && Gate::forUser($actor)->allows('ownsWorkspace', $workspace)
                && Gate::forUser($actor)->allows('create', [Form::class, $workspace])) {
                return true;
            }
        }

        return false;
    }
}
