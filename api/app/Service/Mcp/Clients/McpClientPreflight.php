<?php

namespace App\Service\Mcp\Clients;

use App\Service\Mcp\Auth\McpOAuthException;
use App\Service\Mcp\Auth\McpOAuthPolicy;
use Illuminate\Contracts\Container\Container;
use Illuminate\Support\Str;

final readonly class McpClientPreflight
{
    public function __construct(private Container $container, private McpClientIdentifiers $identifiers, private McpOAuthPolicy $policy)
    {
    }

    public function resolve(string $protocolId): McpClientBinding
    {
        $this->policy->assertActive();
        if (Str::isUuid($protocolId)) {
            $client = $this->identifiers->findActiveProtocol($protocolId);
        } else {
            if (! $this->container->bound(McpCimdResolver::class)) {
                throw new McpOAuthException('invalid_client', 401);
            }
            $client = $this->container->make(McpCimdResolver::class)->resolve($protocolId);
        }
        if ($client === null) {
            throw new McpOAuthException('invalid_client', 401);
        }

        return $this->identifiers->binding($client);
    }
}
