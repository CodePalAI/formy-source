<?php

namespace App\Service\Mcp\Runtime;

use InvalidArgumentException;

final readonly class McpRuntimeLimits
{
    public function __construct(
        public int $maxResponseBytes = 262_144,
        public int $cursorTtlSeconds = 300,
        public int $maxSourceBytes = 262_144,
    ) {
        if ($maxResponseBytes < 1024 || $maxResponseBytes > 262_144 || $cursorTtlSeconds < 1 || $cursorTtlSeconds > 900
            || $maxSourceBytes < 1024 || $maxSourceBytes > 262_144) {
            throw new InvalidArgumentException('MCP runtime limits exceed the qualified response, source or cursor bounds.');
        }
    }
}
