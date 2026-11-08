<?php

namespace App\Service\Mcp\Runtime;

use App\Models\Workspace;
use App\Service\Mcp\Auth\McpCredentialContext;
use App\Service\Mcp\Schemas\ContractViolation;
use App\Service\Mcp\Schemas\ErrorCode;
use App\Service\Plans\EntitlementProfile;
use App\Service\Plans\EntitlementReadSet;
use App\Service\Plans\EntitlementLimits;
use App\Service\Plans\NativeEntitlementCapabilities;
use App\Service\Plans\NativeEntitlementRoots;
use App\Service\Plans\PlanPolicy;
use Illuminate\Support\Facades\DB;
use LogicException;
use stdClass;

final class McpLiveEntitlements
{
    public function canReadHistory(Workspace $workspace): bool
    {
        return PlanPolicy::workspaceHasFeature($this->refresh($workspace), 'analytics');
    }

    public function refresh(Workspace $workspace): Workspace
    {
        return app(NativeEntitlementRoots::class)
            ->active(new EntitlementReadSet(EntitlementProfile::WorkspaceRead, [(int) $workspace->id]))
            ->workspace((int) $workspace->id);
    }

    public function available(): bool
    {
        return app(NativeEntitlementCapabilities::class)->supports(EntitlementProfile::WorkspaceRead);
    }

    public function readSet(stdClass $arguments): EntitlementReadSet
    {
        if (! isset($arguments->workspace_id, $arguments->form_id)
            || ! is_int($arguments->workspace_id) || $arguments->workspace_id < 1
            || ! is_int($arguments->form_id) || $arguments->form_id < 1) {
            throw new ContractViolation(ErrorCode::InvalidInput);
        }
        $form = DB::table('forms')->where('id', $arguments->form_id)
            ->where('workspace_id', $arguments->workspace_id)->whereNull('deleted_at')
            ->first(['id', 'workspace_id']) ?? throw McpRuntimeFailure::notFound();

        return new EntitlementReadSet(EntitlementProfile::WorkspaceRead, [$form->workspace_id], [$form->id => $form->workspace_id]);
    }

    /** No native facts or Eloquent callbacks are read before the canonical roots. */
    public function discoveryWorkspaceIds(McpReadOperation $operation, McpCredentialContext $credential, McpReadAccess $access): array
    {
        if (! in_array($operation, [McpReadOperation::History, McpReadOperation::Analytics], true)) {
            throw new LogicException('Only fixed workspace entitlement readers need native catalogue discovery.');
        }
        $candidates = [];
        foreach ($credential->grants()->selection()['workspaces'] as $entry) {
            $formIds = null;
            if ($entry['forms'] !== null) {
                $formIds = [];
                foreach ($entry['forms'] as $form) {
                    if (($operation !== McpReadOperation::History || $form['field_ids'] === null)
                        && $access->permits($operation, $credential, $entry['workspace_id'], $form['form_id'])) {
                        $formIds[] = $form['form_id'];
                    }
                }
                if ($formIds === []) {
                    continue;
                }
            } elseif (! $access->permits($operation, $credential, $entry['workspace_id'])) {
                continue;
            }
            $candidates[$entry['workspace_id']] = $formIds;
        }
        if (count($candidates) > app(EntitlementLimits::class)->get('max_workspace_roots')) {
            throw new ContractViolation(ErrorCode::Limit);
        }
        $ids = [];
        foreach ($candidates as $workspaceId => $formIds) {
            $query = DB::table('forms')->where('workspace_id', $workspaceId)->whereNull('deleted_at')
                ->whereExists(fn ($membership) => $membership->selectRaw('1')->from('user_workspace')
                    ->whereColumn('user_workspace.workspace_id', 'forms.workspace_id')
                    ->where('user_workspace.user_id', $credential->actor()->id));
            if ($formIds !== null) {
                $query->whereIn('id', $formIds);
            }
            if ($query->exists()) {
                $ids[] = $workspaceId;
            }
        }
        sort($ids, SORT_NUMERIC);

        return $ids;
    }
}
