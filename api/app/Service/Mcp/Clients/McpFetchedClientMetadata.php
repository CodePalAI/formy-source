<?php

namespace App\Service\Mcp\Clients;

final readonly class McpFetchedClientMetadata
{
    /** @param array<string,list<string>> $headers */
    public function __construct(public string $body, public array $headers, public int $receivedAt)
    {
    }
}
