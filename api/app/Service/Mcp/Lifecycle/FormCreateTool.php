<?php

namespace App\Service\Mcp\Lifecycle;

use App\Service\Mcp\Auth\McpCredentialContext;
use App\Service\Mcp\Auth\McpOperationPolicy;
use App\Service\Mcp\Operations\OperationAdapter;
use App\Service\Mcp\Runtime\McpOperationTool;
use App\Service\Mcp\Schemas\FormsLifecycle\CreatePreviewContract;
use App\Service\Mcp\Schemas\ValueSchema;

final readonly class FormCreateTool implements McpOperationTool
{
    private FormCreatePolicy $operationPolicy;

    public function __construct(
        private FormCreateAdapter $operationAdapter,
        private FormCreateAccess $access,
        FormCreationDiscovery $discovery,
        private CreatePreviewContract $preview,
        private FormLifecycleReadiness $readiness,
    ) {
        $this->operationPolicy = new FormCreatePolicy($operationAdapter, $access, $discovery);
    }

    public function adapter(): OperationAdapter
    {
        return $this->operationAdapter;
    }

    public function policy(): McpOperationPolicy
    {
        return $this->operationPolicy;
    }

    public function ready(): bool
    {
        return $this->readiness->ready($this, $this->preview);
    }

    public function discoverable(McpCredentialContext $credential): bool
    {
        return $this->access->canDiscover($credential);
    }

    public function description(): string
    {
        return 'Create one unpublished blank form using native defaults in an existing fully granted workspace. '
            .'No structure, template, publication, integration or customer-delivery inputs. '
            .'Reuse the UUID for lost replies; changed payloads conflict. Authorized recovery never creates again. '
            .'This creation suppresses optional creation journeys and marketing; ordinary audit and mandatory platform safety processing remain active. '
            .'No browser approval workflow is supported.';
    }

    public function resultSchema(): ValueSchema
    {
        return $this->operationAdapter->resultSchema();
    }
}
