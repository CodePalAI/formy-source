<?php

namespace App\Service\Mcp\Lifecycle;

use App\Service\Mcp\Auth\McpCredentialContext;
use App\Service\Mcp\Auth\McpOperationPolicy;
use App\Service\Mcp\Operations\OperationAdapter;
use App\Service\Mcp\Runtime\McpOperationTool;
use App\Service\Mcp\Schemas\FormsLifecycle\UnpublishPreviewContract;
use App\Service\Mcp\Schemas\ValueSchema;

final readonly class FormUnpublishTool implements McpOperationTool
{
    private FormUnpublishPolicy $operationPolicy;

    public function __construct(
        private FormUnpublishAdapter $operationAdapter,
        private FormLifecycleAccess $access,
        private UnpublishPreviewContract $preview,
        private FormLifecycleReadiness $readiness,
    ) {
        $this->operationPolicy = new FormUnpublishPolicy($operationAdapter, $access);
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
        return $this->access->canDiscoverUnpublish($credential);
    }

    public function description(): string
    {
        return 'Review and unpublish up to 25 existing forms at exact revisions with fresh approval. '
            .'Changes visibility to draft without replacing definitions or cancelling issued signing requests. '
            .'Preserves submissions, history, integrations and first-publication dates; does not recall sent messages. '
            .'Standard automated platform safety processing, including operator notifications, remains active.';
    }

    public function resultSchema(): ValueSchema
    {
        return $this->operationAdapter->resultSchema();
    }
}
