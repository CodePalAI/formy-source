<?php

namespace App\Service\Mcp\Exports;

use App\Service\Mcp\Auth\McpCredentialContext;
use App\Service\Mcp\Auth\McpOperationPolicy;
use App\Service\Mcp\Operations\OperationAdapter;
use App\Service\Mcp\Runtime\McpOperationTool;
use App\Service\Mcp\Schemas\Exports\ExportSchemas;
use App\Service\Mcp\Schemas\ValueSchema;

final readonly class SubmissionExportTool implements McpOperationTool
{
    public function __construct(
        private SubmissionExportAdapter $operationAdapter,
        private SubmissionExportPolicy $operationPolicy,
        private ExportReadiness $readiness,
        private ExportDiscovery $discovery,
    ) {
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
        return $this->readiness->producerReady();
    }

    public function discoverable(McpCredentialContext $context): bool
    {
        return $this->ready() && $this->discovery->allowed($context);
    }

    public function description(): string
    {
        return 'Prepare a bounded immutable CSV/JSON/XLSX export of selected completed responses. Fresh approval in Formy is required. CSV and XLSX preserve typed JSON cells; XLSX uses explicit strings, not formulas. No attachments or partial responses.';
    }

    public function resultSchema(): ValueSchema
    {
        return ExportSchemas::result();
    }
}
