<?php

namespace App\Service\Mcp\Lifecycle;

use App\Service\Mcp\Auth\McpCredentialContext;
use App\Service\Mcp\Auth\McpOperationPolicy;
use App\Service\Mcp\Operations\OperationAdapter;
use App\Service\Mcp\Runtime\McpOperationTool;
use App\Service\Mcp\Schemas\FormsLifecycle\TrashPreviewContract;
use App\Service\Mcp\Schemas\ValueSchema;

final readonly class FormTrashTool implements McpOperationTool
{
    private FormTrashPolicy $operationPolicy;

    public function __construct(
        private FormTrashAdapter $operationAdapter,
        private FormLifecycleAccess $access,
        private TrashPreviewContract $preview,
        private FormLifecycleReadiness $readiness,
    ) {
        $this->operationPolicy = new FormTrashPolicy($operationAdapter, $access);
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
        return $this->access->canDiscoverTrash($credential);
    }

    public function description(): string
    {
        return 'Review and trash up to 25 explicitly selected forms with exact revisions and fresh approval. '
            .'Preserves submissions and versions; does not recall prior deliveries. '
            .'Integration, signing and journey dependencies are not supported.';
    }

    public function resultSchema(): ValueSchema
    {
        return $this->operationAdapter->resultSchema();
    }
}
