<?php

namespace App\Service\Mcp\Runtime\Adapters;

use App\Models\User;
use App\Models\Workspace;
use App\Service\Mcp\Auth\McpAuthorizationTarget;
use App\Service\Mcp\Auth\McpCredentialContext;
use App\Service\Mcp\Auth\McpOperationAuthorization;
use App\Service\Mcp\Projections\MetadataProjector;
use App\Service\Mcp\Runtime\McpEntitledReadAdapter;
use App\Service\Mcp\Runtime\McpReadAccess;
use App\Service\Mcp\Runtime\McpReadDiscovery;
use App\Service\Mcp\Runtime\McpReadOperation;
use App\Service\Mcp\Runtime\McpReadPager;
use App\Service\Mcp\Runtime\McpReadResult;
use App\Service\Mcp\Runtime\McpRuntimeFailure;
use App\Service\Mcp\Runtime\McpStoredReadSource;
use App\Service\Mcp\Schemas\ContractViolation;
use App\Service\Mcp\Schemas\ErrorCode;
use App\Service\Plans\EntitlementLimits;
use App\Service\Plans\EntitlementProfile;
use App\Service\Plans\EntitlementReadSet;
use App\Service\Plans\NativeEntitlementCapabilities;
use App\Service\Plans\NativeEntitlementRoots;
use Illuminate\Support\Facades\Gate;
use LogicException;
use stdClass;

final readonly class FoldersReadAdapter implements McpEntitledReadAdapter
{
    public function __construct(
        private McpReadAccess $access,
        private McpReadPager $pager,
        private MetadataProjector $projector,
        private McpStoredReadSource $sources,
        private NativeEntitlementRoots $roots,
        private NativeEntitlementCapabilities $capabilities,
    ) {
    }

    public function operation(): McpReadOperation
    {
        return McpReadOperation::Folders;
    }

    public function ready(): bool
    {
        return $this->pager->ready() && $this->sources->supported();
    }

    public function readyFor(stdClass $arguments): bool
    {
        return $this->ready() && $this->capabilities->supports(EntitlementProfile::WorkspaceRead);
    }

    public function requiresNativeEntitlements(stdClass $arguments): bool
    {
        return true;
    }

    public function entitlementReadSet(stdClass $arguments): EntitlementReadSet
    {
        if (! EntitlementReadSet::identifier($arguments->workspace_id ?? null)) {
            throw new ContractViolation(ErrorCode::InvalidInput);
        }

        return new EntitlementReadSet(EntitlementProfile::WorkspaceRead, [$arguments->workspace_id]);
    }

    public function requiresNativeDiscovery(): bool
    {
        return true;
    }

    public function discoverable(McpCredentialContext $credential): bool
    {
        return $this->ready() && $this->capabilities->supports(EntitlementProfile::WorkspaceRead)
            && app(McpReadDiscovery::class)->discoverable($credential, $this);
    }

    public function discoveryWorkspaceIds(McpCredentialContext $credential): array
    {
        $ids = [];
        foreach ($credential->grants()->selection()['workspaces'] as $entry) {
            if ($entry['forms'] === null && $this->access->permits($this->operation(), $credential, $entry['workspace_id'])) {
                $ids[] = $entry['workspace_id'];
            }
        }
        if (count($ids) > app(EntitlementLimits::class)->get('max_workspace_roots')) {
            throw new ContractViolation(ErrorCode::Limit);
        }
        if ($ids === []) {
            return [];
        }

        return Workspace::query()->whereKey($ids)
            ->whereHas('users', fn ($query) => $query->whereKey($credential->actor()->id)->whereIn('user_workspace.role', User::ROLES))
            ->orderBy('id')->limit(count($ids))->pluck('id')->all();
    }

    public function discoverableIn(McpCredentialContext $credential, int $workspaceId): bool
    {
        if (! $this->access->permits($this->operation(), $credential, $workspaceId)) {
            return false;
        }
        $workspace = $this->workspace($credential, $workspaceId);

        return Gate::forUser($this->access->actor($credential))->allows('ownsWorkspace', $workspace);
    }

    public function authorize(McpCredentialContext $credential, stdClass $arguments): McpOperationAuthorization
    {
        return new McpOperationAuthorization([McpAuthorizationTarget::workspace(
            $this->authorizedWorkspace($credential, $arguments->workspace_id),
        )]);
    }

    public function read(McpCredentialContext $credential, stdClass $arguments, McpOperationAuthorization $authorization): McpReadResult
    {
        if (count($authorization->targets) !== 1
            || $authorization->targets[0]->workspaceId !== $arguments->workspace_id
            || $authorization->targets[0]->formId !== null
            || $authorization->targets[0]->fieldIds !== []
            || $authorization->targets[0]->collectionKind !== null
            || $authorization->targets[0]->collectionIds !== []) {
            throw new LogicException('Folder reads require their exact whole-workspace target.');
        }
        $workspace = $this->authorizedWorkspace($credential, $arguments->workspace_id);
        $binding = $this->pager->binding($this->operation(), $credential, $arguments);
        $after = $this->pager->after($arguments, $binding);
        $rows = $this->sources->folderMetadata($workspace, $after, $arguments->limit + 1);
        $items = [];
        $previous = $after;
        foreach ($rows as $row) {
            $folder = $this->projector->folder((array) $row);
            if ($folder->workspace_id !== $workspace->id || $folder->folder_id <= $previous) {
                throw new ContractViolation(ErrorCode::InvalidOutput);
            }
            $previous = $folder->folder_id;
            if (count($items) < $arguments->limit) {
                $items[] = $folder;
            }
        }
        $this->authorizedWorkspace($credential, $arguments->workspace_id);

        return new McpReadResult((object) [
            'items' => $items,
            'next_cursor' => $this->pager->next($binding, $items === [] ? $after : $items[array_key_last($items)]->folder_id, $rows->count() > $arguments->limit),
        ]);
    }

    private function authorizedWorkspace(McpCredentialContext $credential, int $workspaceId): Workspace
    {
        $workspace = $this->workspace($credential, $workspaceId);
        Gate::forUser($this->access->actor($credential))->authorize('ownsWorkspace', $workspace);

        return $workspace;
    }

    private function workspace(McpCredentialContext $credential, int $workspaceId): Workspace
    {
        if ($this->access->workspaceEntry($credential, $workspaceId)['forms'] !== null) {
            throw McpRuntimeFailure::notFound();
        }
        $this->access->assertPermits($this->operation(), $credential, $workspaceId);
        $scope = $this->roots->active(new EntitlementReadSet(EntitlementProfile::WorkspaceRead, [$workspaceId]));
        $scope->assertUser($credential->actor()->id);
        $workspace = $scope->workspace($workspaceId);
        $this->access->role($credential, $workspace);

        return $workspace;
    }
}
