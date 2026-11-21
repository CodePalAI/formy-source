<?php

namespace App\Service\Mcp\Clients;

interface McpClientDnsResolver
{
    /** @return list<string> */
    public function resolve(McpClientMetadataUrl $url, McpMetadataDeadline $deadline): array;
}
