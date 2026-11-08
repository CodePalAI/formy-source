<?php

namespace App\Service\Mcp\Runtime;

use App\Service\Mcp\Auth\McpCredentialContext;
use App\Service\Mcp\Auth\McpOperationPolicy;
use App\Service\Mcp\Operations\OperationAdapter;
use App\Service\Mcp\Schemas\ValueSchema;

interface McpOperationTool
{
    public function adapter(): OperationAdapter;

    public function policy(): McpOperationPolicy;

    public function ready(): bool;

    /** Live visibility only; this does not authorize admission or an effect. */
    public function discoverable(McpCredentialContext $credential): bool;

    public function description(): string;

    /** The exact closed value returned by the adapter's projectResult method. */
    public function resultSchema(): ValueSchema;
}
