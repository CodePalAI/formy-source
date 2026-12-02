<?php

namespace App\Service\Mcp\Runtime\Adapters;

use App\Models\Forms\Form;
use App\Service\Mcp\Auth\McpAuthorizationTarget;
use App\Service\Mcp\Auth\McpCredentialContext;
use App\Service\Mcp\Auth\McpOperationAuthorization;
use App\Service\Mcp\Projections\MetadataProjector;
use App\Service\Mcp\Runtime\McpFormReadAccess;
use App\Service\Mcp\Runtime\McpReadAccess;
use App\Service\Mcp\Runtime\McpReadAdapter;
use App\Service\Mcp\Runtime\McpReadOperation;
use App\Service\Mcp\Runtime\McpReadPager;
use App\Service\Mcp\Runtime\McpReadResult;
use App\Service\Mcp\Runtime\McpReadSnapshots;
use App\Service\Mcp\Runtime\McpRuntimeFailure;
use App\Service\Mcp\Runtime\McpStoredReadSource;
use App\Service\Mcp\Schemas\ContractViolation;
use App\Service\Mcp\Schemas\ErrorCode;
use Illuminate\Support\Facades\Gate;
use stdClass;

final readonly class FormsListAdapter implements McpReadAdapter
{
    public function __construct(
        private McpReadAccess $access,
        private McpFormReadAccess $forms,
        private McpReadPager $pager,
        private McpReadSnapshots $snapshots,
        private MetadataProjector $projector,
        private McpStoredReadSource $sources,
    ) {
    }

    public function operation(): McpReadOperation
    {
        return McpReadOperation::Forms;
    }

    public function ready(): bool
    {
        return $this->pager->ready() && $this->sources->supported();
    }

    public function discoverable(McpCredentialContext $credential): bool
    {
        return $this->forms->discoverable($this->operation(), $credential);
    }

    public function authorize(McpCredentialContext $credential, stdClass $arguments): McpOperationAuthorization
    {
        $workspace = $this->access->workspace($credential, $arguments->workspace_id);
        $entry = $this->access->workspaceEntry($credential, $workspace->id);
        $binding = $this->pager->binding($this->operation(), $credential, $arguments);
        $after = $this->pager->after($arguments, $binding);
        $query = $workspace->forms()->orderBy('id');
        if ($entry['forms'] === null) {
            $this->access->assertPermits($this->operation(), $credential, $workspace->id);
        } else {
            $ids = [];
            foreach ($entry['forms'] as $bound) {
                if ($this->access->permits($this->operation(), $credential, $workspace->id, $bound['form_id'])) {
                    $ids[] = $bound['form_id'];
                }
            }
            if ($ids === []) {
                throw McpRuntimeFailure::denied();
            }
            $query->whereKey($ids);
        }
        Gate::forUser($this->access->actor($credential))->authorize('viewAny', Form::class);
        $rows = $query->where('id', '>', $after)->limit($arguments->limit + 1)->lockForUpdate()->get(['id', 'workspace_id']);
        foreach ($rows as $form) {
            Gate::forUser($this->access->actor($credential))->authorize('view', $form);
        }

        return new McpOperationAuthorization([McpAuthorizationTarget::formCollection($workspace, $rows->modelKeys())]);
    }

    public function read(McpCredentialContext $credential, stdClass $arguments, McpOperationAuthorization $authorization): McpReadResult
    {
        $binding = $this->pager->binding($this->operation(), $credential, $arguments);
        $after = $this->pager->after($arguments, $binding);
        $ids = $this->access->collectionIds($authorization, 'form_collection', $arguments->workspace_id);
        $rows = $this->sources->formSummaries($arguments->workspace_id, $ids);
        if ($rows->modelKeys() !== $ids) {
            throw new ContractViolation(ErrorCode::InvalidOutput);
        }
        $items = [];
        $lastId = $after;
        foreach ($rows->take($arguments->limit) as $form) {
            $items[] = $this->projector->formSummary($this->snapshots->form($form));
            $lastId = $form->id;
        }

        return new McpReadResult((object) [
            'items' => $items,
            'next_cursor' => $this->pager->next($binding, $lastId, $rows->count() > $arguments->limit),
        ]);
    }
}
