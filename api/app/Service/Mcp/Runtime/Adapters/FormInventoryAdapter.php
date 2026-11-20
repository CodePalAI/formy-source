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
use App\Service\Mcp\Runtime\McpReadPager;
use App\Service\Mcp\Runtime\McpReadResult;
use App\Service\Mcp\Runtime\McpReadSnapshots;
use App\Service\Mcp\Schemas\ContractViolation;
use App\Service\Mcp\Schemas\ErrorCode;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Collection;
use stdClass;

abstract readonly class FormInventoryAdapter implements McpReadAdapter
{
    public function __construct(
        protected McpReadAccess $access,
        protected McpFormReadAccess $forms,
        protected McpReadPager $pager,
        protected McpReadSnapshots $snapshots,
        protected MetadataProjector $projector,
    ) {
    }

    public function ready(): bool
    {
        return $this->pager->ready();
    }

    public function discoverable(McpCredentialContext $credential): bool
    {
        return $this->forms->discoverable($this->operation(), $credential);
    }

    public function authorize(McpCredentialContext $credential, stdClass $arguments): McpOperationAuthorization
    {
        $form = $this->access->form($credential, $arguments->workspace_id, $arguments->form_id);
        $this->forms->authorize($this->operation(), $credential, $form);

        return new McpOperationAuthorization([McpAuthorizationTarget::form($form)]);
    }

    public function read(McpCredentialContext $credential, stdClass $arguments, McpOperationAuthorization $authorization): McpReadResult
    {
        $form = $this->access->authorizedForm($credential, $authorization, $arguments->workspace_id, $arguments->form_id);
        if (!is_int($form->definition_revision)) {
            throw new ContractViolation(ErrorCode::InvalidOutput);
        }
        $binding = $this->pager->binding($this->operation(), $credential, $arguments, $form->definition_revision);
        $after = $this->pager->after($arguments, $binding);
        $rows = $this->rows($form, $after, $arguments->limit + 1);
        $items = [];
        $lastId = $after;
        foreach ($rows->take($arguments->limit) as $row) {
            $items[] = $this->project($row);
            $lastId = $row->id;
        }

        return new McpReadResult((object) [
            'items' => $items,
            'next_cursor' => $this->pager->next($binding, $lastId, $rows->count() > $arguments->limit),
        ]);
    }

    abstract protected function rows(Form $form, int $after, int $limit): Collection;

    abstract protected function project(Model $row): stdClass;
}
