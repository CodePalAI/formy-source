<?php

namespace App\Service\Mcp\Clients;

interface McpClientAddressPolicy
{
    /** @param list<string> $addresses */
    public function assertAllowed(McpClientMetadataUrl $url, array $addresses): void;
}
