<?php

namespace App\Service\Mcp\Clients;

use InvalidArgumentException;

final readonly class McpClientMetadataLimits
{
    public function __construct(
        public int $documentBytes = 5120,
        public int $headerBytes = 16384,
        public int $dnsMilliseconds = 1000,
        public int $connectMilliseconds = 1000,
        public int $totalMilliseconds = 5000,
        public int $maxAddresses = 16,
        public int $maxCacheSeconds = 300,
        public int $maxConcurrent = 4,
        public int $fetchesPerMinute = 60,
        public int $cooldownSeconds = 2,
    ) {
        if ($documentBytes < 256 || $documentBytes > 5120 || $headerBytes < 1024 || $headerBytes > 16384
            || $totalMilliseconds < 100 || $totalMilliseconds > 5000
            || $dnsMilliseconds < 10 || $dnsMilliseconds > $totalMilliseconds
            || $connectMilliseconds < 10 || $connectMilliseconds > $totalMilliseconds
            || $maxAddresses < 1 || $maxAddresses > 16
            || $maxCacheSeconds < 0 || $maxCacheSeconds > 300
            || $maxConcurrent < 1 || $maxConcurrent > 8
            || $fetchesPerMinute < 1 || $fetchesPerMinute > 120
            || $cooldownSeconds < 1 || $cooldownSeconds > 30) {
            throw new InvalidArgumentException('Invalid MCP client metadata limits.');
        }
    }
}
