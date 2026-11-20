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
        return 'Review, then publish or unpublish up to 25 existing forms in one workspace at exact revisions; '
            .'the person approves in Formy before anything changes, and every form changes or none does. '
            .'variant publish makes draft or closed forms public: their links and embeds start working, '
            .'new responses run the form\'s integrations and notifications, and each form counts toward the plan\'s active-form limit. '
            .'It needs a verified account email and room in the plan for another active form and for the form\'s questions; '
            .'Formy checks both before asking and again when the person approves. '
            .'When either is missing it returns entitlement_required (formy_get_account shows whether the email is verified), '
            .'and the person resolves it in Formy. A first publication is handled exactly like publishing in Formy. '
            .'variant draft unpublishes without replacing definitions or cancelling issued signing requests; '
            .'it preserves submissions, history, integrations and first-publication dates and does not recall sent messages. '
            .'Standard automated platform safety processing, including operator notifications, remains active.';
    }

    public function resultSchema(): ValueSchema
    {
        return $this->operationAdapter->resultSchema();
    }
}
