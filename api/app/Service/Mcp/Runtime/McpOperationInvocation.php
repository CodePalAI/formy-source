<?php

namespace App\Service\Mcp\Runtime;

use stdClass;

/** Detached validated arguments, not execution authority. */
final readonly class McpOperationInvocation
{
    public function __construct(public McpOperationBinding $binding, public stdClass $arguments)
    {
    }
}
