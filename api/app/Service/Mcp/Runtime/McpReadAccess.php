<?php

namespace App\Service\Mcp\Runtime;

use App\Models\Forms\Form;
use App\Models\User;
use App\Models\Workspace;
use App\Service\Mcp\Auth\McpAuthorizationTarget;
use App\Service\Mcp\Auth\McpOAuthException;
use App\Service\Mcp\Auth\McpOperationAuthorization;
use App\Service\Mcp\Auth\McpPolicyContext;
use App\Service\Mcp\Contracts\Grant;
use App\Service\Mcp\Contracts\OperationRegistry;
use Illuminate\Support\Facades\Gate;
use LogicException;

final readonly class McpReadAccess
{
    public function __construct(private OperationRegistry $operations)
    {
    }

    public function actor(McpPolicyContext $credential): User
    {
        $actor = $credential->actor();
        $actor->unsetRelation('workspaces');

        return $actor;
    }

    public function permits(
        McpReadOperation $operation,
        McpPolicyContext $credential,
        ?int $workspaceId = null,
        ?int $formId = null,
        array $fieldIds = [],
    ): bool {
        $requirements = $this->operations->get($operation->value)->authorization;
        foreach ([...$requirements->grants, ...$requirements->disclosureGrants] as $grant) {
            if (!in_array($grant->value, $credential->scopeCeiling(), true)) {
                return false;
            }
            $allowed = $workspaceId === null
                ? $credential->grants()->allowsAccount($grant)
                : $credential->grants()->allowsWorkspace($grant, $workspaceId, $formId, $fieldIds);
            if (!$allowed) {
                return false;
            }
        }

        return true;
    }

    public function assertPermits(
        McpReadOperation $operation,
        McpPolicyContext $credential,
        ?int $workspaceId = null,
        ?int $formId = null,
        array $fieldIds = [],
    ): void {
        if (!$this->permits($operation, $credential, $workspaceId, $formId, $fieldIds)) {
            throw new McpOAuthException('insufficient_scope', 403);
        }
    }

    public function workspaceEntry(McpPolicyContext $credential, int $workspaceId): array
    {
        foreach ($credential->grants()->selection()['workspaces'] as $entry) {
            if ($entry['workspace_id'] === $workspaceId) {
                return $entry;
            }
        }

        throw McpRuntimeFailure::notFound();
    }

    public function formBounds(McpPolicyContext $credential, int $workspaceId, int $formId): ?array
    {
        $entry = $this->workspaceEntry($credential, $workspaceId);
        if ($entry['forms'] === null) {
            return null;
        }
        foreach ($entry['forms'] as $form) {
            if ($form['form_id'] === $formId) {
                return $form['field_ids'];
            }
        }

        throw McpRuntimeFailure::notFound();
    }

    public function workspace(McpPolicyContext $credential, int $workspaceId): Workspace
    {
        $this->workspaceEntry($credential, $workspaceId);
        $actor = $this->actor($credential);
        $workspace = Workspace::query()
            ->whereKey($workspaceId)
            ->whereHas('users', fn ($query) => $query->whereKey($actor->id))
            ->lockForUpdate()
            ->first(['id']);
        if ($workspace === null) {
            throw McpRuntimeFailure::notFound();
        }
        Gate::forUser($actor)->authorize('view', $workspace);

        return $workspace;
    }

    public function form(McpPolicyContext $credential, int $workspaceId, int $formId): Form
    {
        $this->formBounds($credential, $workspaceId, $formId);
        $workspace = $this->workspace($credential, $workspaceId);
        $form = $workspace->forms()->whereKey($formId)->lockForUpdate()->first(['id', 'workspace_id', 'definition_revision']);
        if ($form === null) {
            throw McpRuntimeFailure::notFound();
        }
        $form->setRelation('workspace', $workspace);
        Gate::forUser($this->actor($credential))->authorize('view', $form);

        return $form;
    }

    public function authorizedForm(McpPolicyContext $credential, McpOperationAuthorization $authorization, int $workspaceId, int $formId): Form
    {
        $this->formTarget($authorization, $workspaceId, $formId);

        return $this->form($credential, $workspaceId, $formId);
    }

    public function formTarget(McpOperationAuthorization $authorization, int $workspaceId, int $formId): McpAuthorizationTarget
    {
        foreach ($authorization->targets as $target) {
            if ($target->workspaceId === $workspaceId && $target->formId === $formId) {
                return $target;
            }
        }

        throw new LogicException('MCP read scope does not contain the requested form.');
    }

    /** @return list<int> */
    public function navigationWorkspaceIds(McpPolicyContext $credential): array
    {
        if (!in_array(Grant::WorkspacesRead->value, $credential->scopeCeiling(), true)) {
            return [];
        }
        $ids = $credential->grants()->workspaceNavigationIds();
        sort($ids, SORT_NUMERIC);

        return $ids;
    }

    public function collectionIds(McpOperationAuthorization $authorization, string $kind, ?int $workspaceId = null): array
    {
        if (count($authorization->targets) !== 1
            || $authorization->targets[0]->collectionKind !== $kind
            || $authorization->targets[0]->workspaceId !== $workspaceId) {
            throw new LogicException('MCP read scope does not contain the required frozen collection.');
        }

        return $authorization->targets[0]->collectionIds;
    }

    public function role(McpPolicyContext $credential, Workspace $workspace): string
    {
        $role = $workspace->users()->whereKey($credential->identifiers()['user_id'])->value('user_workspace.role');
        if (!in_array($role, ['admin', 'user', 'readonly'], true)) {
            throw McpRuntimeFailure::notFound();
        }

        return $role;
    }

    public function wholeForm(McpPolicyContext $credential, Form $form): bool
    {
        return $this->formBounds($credential, $form->workspace_id, $form->id) === null;
    }
}
