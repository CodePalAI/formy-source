<?php

namespace App\Events\Mcp;

use Illuminate\Contracts\Events\ShouldDispatchAfterCommit;

final readonly class McpConnectionRevoked implements ShouldDispatchAfterCommit
{
    public function __construct(
        public string $connectionId,
        public int $userId,
        public string $reason,
    ) {
    }
}
