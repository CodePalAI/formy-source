<?php

namespace App\Service\Mcp\Transport;

use InvalidArgumentException;

final readonly class McpTransportLimits
{
    public function __construct(
        public int $maxBodyBytes = 262_144,
        public int $maxJsonDepth = 32,
        public int $maxIdBytes = 128,
        public int $maxMethodBytes = 128,
        public int $maxNameBytes = 2_048,
        public int $maxHeaderBytes = 4_096,
        public int $maxCursorBytes = 256,
        public int $defaultPageSize = 15,
        public int $maxPageSize = 50,
        public int $maxCatalogItems = 1_000,
    ) {
        foreach (get_object_vars($this) as $name => $value) {
            if ($value < 1) {
                throw new InvalidArgumentException("MCP transport limit [{$name}] must be positive.");
            }
        }

        if ($maxJsonDepth > 128 || $defaultPageSize > $maxPageSize || $maxPageSize > $maxCatalogItems) {
            throw new InvalidArgumentException('MCP depth must be at most 128 and catalogue limits must be ordered.');
        }
    }
}
