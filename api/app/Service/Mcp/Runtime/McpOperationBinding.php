<?php

namespace App\Service\Mcp\Runtime;

use App\Service\Mcp\Auth\McpOperationPolicy;
use App\Service\Mcp\Contracts\OperationContract;
use App\Service\Mcp\Operations\OperationAdapter;
use App\Service\Mcp\Schemas\OperationSchema;

final readonly class McpOperationBinding
{
    public function __construct(
        public OperationContract $operation,
        public OperationSchema $schema,
        public McpOperationTool $tool,
        public OperationAdapter $adapter,
        public McpOperationPolicy $policy,
        public McpOperationOutputContract $output,
        public string $description,
        public string $resultSchemaFingerprint,
    ) {
    }
}
