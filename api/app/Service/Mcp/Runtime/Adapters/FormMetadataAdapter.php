<?php

namespace App\Service\Mcp\Runtime\Adapters;

use App\Models\Forms\Form;
use App\Service\Mcp\Auth\McpAuthorizationTarget;
use App\Service\Mcp\Auth\McpCredentialContext;
use App\Service\Mcp\Auth\McpOperationAuthorization;
use App\Service\Mcp\Projections\MetadataProjector;
use App\Service\Mcp\Projections\FieldSelection;
use App\Service\Mcp\Runtime\McpFormReadAccess;
use App\Service\Mcp\Runtime\McpReadAccess;
use App\Service\Mcp\Runtime\McpReadAdapter;
use App\Service\Mcp\Runtime\McpReadFields;
use App\Service\Mcp\Runtime\McpReadResult;
use App\Service\Mcp\Runtime\McpReadSnapshots;
use App\Service\Mcp\Runtime\McpStoredReadSource;
use App\Service\Mcp\Schemas\SafeContractValidator;
use stdClass;

abstract readonly class FormMetadataAdapter implements McpReadAdapter
{
    public function __construct(
        protected McpReadAccess $access,
        protected McpFormReadAccess $forms,
        protected McpReadFields $fields,
        protected McpReadSnapshots $snapshots,
        protected MetadataProjector $projector,
        protected SafeContractValidator $contracts,
        protected McpStoredReadSource $sources,
    ) {
    }

    public function ready(): bool
    {
        return $this->sources->supported();
    }

    public function discoverable(McpCredentialContext $credential): bool
    {
        return $this->forms->discoverable($this->operation(), $credential);
    }

    public function authorize(McpCredentialContext $credential, stdClass $arguments): McpOperationAuthorization
    {
        $form = $this->access->form($credential, $arguments->workspace_id, $arguments->form_id);
        $this->forms->authorize($this->operation(), $credential, $form);
        $selection = $this->fields->selection($this->operation(), $credential, $form);
        $this->contracts->input($this->operation()->value, $arguments, $selection);

        return new McpOperationAuthorization([McpAuthorizationTarget::form($form, $selection->ids())]);
    }

    public function read(McpCredentialContext $credential, stdClass $arguments, McpOperationAuthorization $authorization): McpReadResult
    {
        $target = $this->access->formTarget($authorization, $arguments->workspace_id, $arguments->form_id);
        $form = $this->access->authorizedForm($credential, $authorization, $arguments->workspace_id, $arguments->form_id);
        $selection = $this->fields->selection($this->operation(), $credential, $form, $target->fieldIds);
        $this->contracts->input($this->operation()->value, $arguments, $selection);

        return new McpReadResult($this->project($form, $selection), $selection);
    }

    abstract protected function project(Form $form, FieldSelection $selection): stdClass;
}
