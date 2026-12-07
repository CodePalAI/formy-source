<?php

namespace App\Service\Mcp\Clients;

use App\Service\Mcp\Auth\McpOAuthException;
use InvalidArgumentException;

final readonly class McpMetadataDeadline
{
    private float $expiresAt;

    public function __construct(int $milliseconds)
    {
        if ($milliseconds < 1 || $milliseconds > 10000) {
            throw new InvalidArgumentException('Invalid MCP metadata deadline.');
        }
        $this->expiresAt = hrtime(true) / 1e6 + $milliseconds;
    }

    public function remainingMilliseconds(?int $maximum = null): int
    {
        $remaining = (int) floor($this->expiresAt - hrtime(true) / 1e6);
        if ($remaining < 1) {
            throw new McpOAuthException('server_error', 503);
        }

        return $maximum === null ? $remaining : min($remaining, $maximum);
    }
}
