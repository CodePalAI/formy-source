<?php

namespace App\Service\Mcp\Clients;

use App\Service\Mcp\Auth\McpOAuthConfig;
use Illuminate\Cache\DatabaseStore;
use Illuminate\Cache\MemcachedStore;
use Illuminate\Cache\RedisStore;
use Illuminate\Cache\Repository;
use Illuminate\Contracts\Container\Container;
use LogicException;

final class McpClientsRegistration
{
    public static function register(
        Container $container,
        McpClientProfiles $profiles,
        McpClientMetadataLimits $limits,
        Repository $cache,
        ?string $dnsServer = null,
    ): void {
        if (! in_array($cache->getStore()::class, [DatabaseStore::class, RedisStore::class, MemcachedStore::class], true)) {
            throw new LogicException('MCP client metadata requires a shared atomic cache store.');
        }
        if ($container->bound(McpCimdResolver::class)) {
            throw new LogicException('MCP client metadata is already registered.');
        }
        $container->instance(McpClientProfiles::class, $profiles);
        $container->instance(McpClientMetadataLimits::class, $limits);
        $container->bind(McpClientDnsResolver::class, static fn () => $dnsServer === null
            ? McpReactClientDnsResolver::system($limits) : new McpReactClientDnsResolver($dnsServer, $limits));
        $container->bind(McpClientAddressPolicy::class, McpPublicClientAddresses::class);
        $container->bind(McpClientFetchBudget::class, static fn (Container $app) => new McpClientFetchBudget(
            $cache,
            $limits,
            $app->make(McpOAuthConfig::class)
        ));
        $container->bind(McpCimdResolver::class, McpCimdResolver::class);
    }
}
