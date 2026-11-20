<?php

namespace App\Service\Mcp\Control;

use App\Service\Mcp\Auth\McpEntitlementPolicy;
use App\Service\Mcp\Operations\DurableOperationAdapter;
use App\Service\Plans\EntitlementReadSet;

final readonly class NativeCancellationRoot
{
    public function __construct(
        public EntitlementReadSet $readSet,
        public McpEntitlementPolicy $policy,
        public DurableOperationAdapter $adapter,
    ) {
    }
}
