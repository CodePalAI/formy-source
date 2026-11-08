<?php

namespace App\Service\Mcp\Runtime\Adapters;

use App\Models\Forms\Form;
use App\Service\Mcp\Auth\McpCredentialContext;
use App\Service\Mcp\Runtime\McpEntitledReadAdapter;
use App\Service\Mcp\Runtime\McpLiveEntitlements;
use App\Service\Mcp\Runtime\McpReadOperation;
use App\Service\Plans\EntitlementReadSet;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Collection;
use stdClass;

final readonly class HistoryReadAdapter extends FormInventoryAdapter implements McpEntitledReadAdapter
{
    public function operation(): McpReadOperation
    {
        return McpReadOperation::History;
    }

    public function requiresNativeEntitlements(stdClass $arguments): bool
    {
        return true;
    }

    public function readyFor(stdClass $arguments): bool
    {
        return $this->ready() && app(McpLiveEntitlements::class)->available();
    }

    public function entitlementReadSet(stdClass $arguments): EntitlementReadSet
    {
        return app(McpLiveEntitlements::class)->readSet($arguments);
    }

    public function requiresNativeDiscovery(): bool
    {
        return true;
    }

    public function discoveryWorkspaceIds(McpCredentialContext $credential): array
    {
        return app(McpLiveEntitlements::class)->discoveryWorkspaceIds($this->operation(), $credential, $this->access);
    }

    public function discoverableIn(McpCredentialContext $credential, int $workspaceId): bool
    {
        return $this->forms->discoverable($this->operation(), $credential, $workspaceId);
    }

    protected function rows(Form $form, int $after, int $limit): Collection
    {
        return $form->versions()->reorder()->where('id', '>', $after)->orderBy('id')
            ->limit($limit)->get(['id', 'form_id', 'created_at', 'creator_id']);
    }

    protected function project(Model $row): stdClass
    {
        return $this->projector->history([
            'id' => $row->id,
            'form_id' => $row->form_id,
            'created_at' => $this->snapshots->timestamp($row->created_at),
            'creator_id' => $row->creator_id,
        ]);
    }
}
