<?php

namespace App\Service\Mcp\Runtime;

use App\Service\Mcp\Auth\McpOperationPolicy;
use App\Service\Mcp\Contracts\OperationContract;
use App\Service\Mcp\Schemas\OperationSchema;

final readonly class McpReadBinding
{
    public function __construct(
        public OperationContract $operation,
        public OperationSchema $schema,
        public McpReadAdapter $adapter,
        public McpOperationPolicy $policy,
    ) {
    }
}
