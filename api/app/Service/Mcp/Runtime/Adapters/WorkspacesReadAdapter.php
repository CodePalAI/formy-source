<?php

namespace App\Service\Mcp\Runtime\Adapters;

use App\Models\Workspace;
use App\Service\Mcp\Auth\McpAuthorizationTarget;
use App\Service\Mcp\Auth\McpCredentialContext;
use App\Service\Mcp\Auth\McpOperationAuthorization;
use App\Service\Mcp\Projections\MetadataProjector;
use App\Service\Mcp\Runtime\McpReadAccess;
use App\Service\Mcp\Runtime\McpReadAdapter;
use App\Service\Mcp\Runtime\McpReadOperation;
use App\Service\Mcp\Runtime\McpReadPager;
use App\Service\Mcp\Runtime\McpReadResult;
use App\Service\Mcp\Runtime\McpRuntimeFailure;
use App\Service\Mcp\Runtime\McpStoredReadSource;
use App\Service\Mcp\Schemas\ContractViolation;
use App\Service\Mcp\Schemas\ErrorCode;
use Illuminate\Support\Facades\Gate;
use stdClass;

final readonly class WorkspacesReadAdapter implements McpReadAdapter
{
    public function __construct(private McpReadAccess $access, private McpReadPager $pager, private MetadataProjector $projector, private McpStoredReadSource $sources)
    {
    }

    public function operation(): McpReadOperation
    {
        return McpReadOperation::Workspaces;
    }

    public function ready(): bool
    {
        return $this->pager->ready() && $this->sources->supported();
    }

    public function discoverable(McpCredentialContext $credential): bool
    {
        $actor = $this->access->actor($credential);
        if (!Gate::forUser($actor)->allows('viewAny', Workspace::class)) {
            return false;
        }

        return Workspace::query()
            ->whereKey($this->access->navigationWorkspaceIds($credential))
            ->whereHas('users', fn ($query) => $query->whereKey($actor->id))
            ->get(['id'])
            ->contains(static fn (Workspace $workspace): bool => Gate::forUser($actor)->allows('view', $workspace));
    }

    public function authorize(McpCredentialContext $credential, stdClass $arguments): McpOperationAuthorization
    {
        $allowed = $this->access->navigationWorkspaceIds($credential);
        if ($allowed === []) {
            throw McpRuntimeFailure::denied();
        }
        $binding = $this->pager->binding($this->operation(), $credential, $arguments);
        $after = $this->pager->after($arguments, $binding);
        $actor = $this->access->actor($credential);
        Gate::forUser($actor)->authorize('viewAny', Workspace::class);
        $rows = Workspace::query()->whereKey($allowed)
            ->whereHas('users', fn ($query) => $query->whereKey($actor->id))
            ->where('id', '>', $after)->orderBy('id')->limit($arguments->limit + 1)->lockForUpdate()->get(['id']);
        foreach ($rows as $workspace) {
            Gate::forUser($actor)->authorize('view', $workspace);
        }

        return new McpOperationAuthorization([McpAuthorizationTarget::workspaceNavigation($rows->modelKeys())]);
    }

    public function read(McpCredentialContext $credential, stdClass $arguments, McpOperationAuthorization $authorization): McpReadResult
    {
        $binding = $this->pager->binding($this->operation(), $credential, $arguments);
        $after = $this->pager->after($arguments, $binding);
        $ids = $this->access->collectionIds($authorization, 'workspace_navigation');
        $rows = $this->sources->workspaceNames($ids);
        if ($rows->modelKeys() !== $ids) {
            throw new ContractViolation(ErrorCode::InvalidOutput);
        }
        $items = [];
        $lastId = $after;
        foreach ($rows->take($arguments->limit) as $workspace) {
            $items[] = $this->projector->workspace([
                'id' => $workspace->id,
                'name' => $workspace->name,
                'role' => $this->access->role($credential, $workspace),
            ]);
            $lastId = $workspace->id;
        }

        return new McpReadResult((object) [
            'items' => $items,
            'next_cursor' => $this->pager->next($binding, $lastId, $rows->count() > $arguments->limit),
        ]);
    }
}
