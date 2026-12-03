<?php

namespace App\Events\Mcp;

use Illuminate\Contracts\Events\ShouldDispatchAfterCommit;

final readonly class McpOperationPayloadPruned implements ShouldDispatchAfterCommit
{
    public function __construct(public string $operationId)
    {
    }
}
