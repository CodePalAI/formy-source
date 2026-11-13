<?php

namespace App\Service\Mcp\Runtime;

use App\Models\Forms\Form;
use App\Models\Workspace;
use App\Service\Mcp\Auth\McpCredentialContext;
use Illuminate\Support\Facades\Gate;

final readonly class McpFormReadAccess
{
    public function __construct(private McpReadAccess $access, private McpLiveEntitlements $entitlements)
    {
    }

    public function discoverable(McpReadOperation $operation, McpCredentialContext $credential, ?int $workspaceId = null): bool
    {
        $actor = $this->access->actor($credential);
        if ($operation === McpReadOperation::Forms && !Gate::forUser($actor)->allows('viewAny', Form::class)) {
            return false;
        }
        foreach ($credential->grants()->selection()['workspaces'] as $entry) {
            if ($workspaceId !== null && $entry['workspace_id'] !== $workspaceId) {
                continue;
            }
            $formIds = null;
            if ($entry['forms'] !== null) {
                $formIds = [];
                foreach ($entry['forms'] as $bound) {
                    if ($operation === McpReadOperation::History && $bound['field_ids'] !== null) {
                        continue;
                    }
                    if ($this->access->permits($operation, $credential, $entry['workspace_id'], $bound['form_id'])) {
                        $formIds[] = $bound['form_id'];
                    }
                }
                if ($formIds === []) {
                    continue;
                }
            } elseif (!$this->access->permits($operation, $credential, $entry['workspace_id'])) {
                continue;
            }
            $workspace = Workspace::query()->whereKey($entry['workspace_id'])
                ->whereHas('users', fn ($query) => $query->whereKey($actor->id))->first(['id']);
            if ($workspace === null || !Gate::forUser($actor)->allows('view', $workspace)) {
                continue;
            }
            if ($operation === McpReadOperation::Forms) {
                return true;
            }
            $query = $workspace->forms()->orderBy('id');
            if ($formIds !== null) {
                $query->whereKey($formIds);
            }
            $form = $query->first(['id', 'workspace_id']);
            if ($form === null) {
                continue;
            }
            $form->setRelation('workspace', $workspace);
            $ability = $operation === McpReadOperation::Integrations ? 'manageIntegrations' : 'view';
            if (Gate::forUser($actor)->allows($ability, $form)
                && ($operation !== McpReadOperation::History || $this->entitlements->canReadHistory($workspace))) {
                return true;
            }
        }

        return false;
    }

    public function authorize(McpReadOperation $operation, McpCredentialContext $credential, Form $form): void
    {
        $this->access->assertPermits($operation, $credential, $form->workspace_id, $form->id);
        if ($operation === McpReadOperation::Integrations) {
            Gate::forUser($this->access->actor($credential))->authorize('manageIntegrations', $form);
        }
        if ($operation === McpReadOperation::History) {
            if (!$this->access->wholeForm($credential, $form)) {
                throw McpRuntimeFailure::denied();
            }
            if (!$this->entitlements->canReadHistory($form->workspace)) {
                throw McpRuntimeFailure::entitlementRequired();
            }
        }
    }
}
