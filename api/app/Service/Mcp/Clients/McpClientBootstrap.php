<?php

namespace App\Service\Mcp\Clients;

use Illuminate\Cache\Repository;
use Illuminate\Contracts\Cache\Factory;
use Illuminate\Contracts\Container\Container;
use Illuminate\Support\Facades\DB;
use LogicException;

final class McpClientBootstrap
{
    private ?string $signature = null;

    /** @var array<class-string, object> */
    private array $canonical = [];

    private bool $authResolutionStarted = false;

    private bool $installing = false;

    public function __construct(private Container $container, private McpClientConfiguration $configuration)
    {
    }

    public function beforeAuthResolution(): void
    {
        if ($this->signature !== null || $this->configuration->configured()) {
            $this->register();
        }
        $this->authResolutionStarted = true;
    }

    public function installed(): bool
    {
        return $this->signature !== null;
    }

    public function register(): void
    {
        if ($this->installing) {
            throw new LogicException('MCP managed client installation cannot resolve Auth or reenter itself.');
        }
        if ($this->signature !== null) {
            if (! $this->configuration->configured() || $this->configuration->signature() !== $this->signature) {
                throw new LogicException('MCP managed client configuration changed after installation.');
            }
            foreach ($this->canonical as $class => $instance) {
                if (! $this->container->bound($class) || $this->container->make($class) !== $instance) {
                    throw new LogicException('MCP managed client installation lost a canonical binding.');
                }
            }
            if (! $this->container->bound(McpCimdResolver::class)) {
                throw new LogicException('MCP managed client installation lost its resolver binding.');
            }

            return;
        }
        if (! $this->configuration->configured()) {
            if ($this->configuration->required()) {
                throw new LogicException('MCP exposure and operation modules require explicit managed client configuration.');
            }

            return;
        }
        if ($this->authResolutionStarted || DB::transactionLevel() !== 0) {
            throw new LogicException('MCP managed clients must be installed before Auth resolution and database authority scopes.');
        }
        $this->assertUninstalled();
        $profiles = $this->configuration->profiles();
        $limits = $this->configuration->limits();
        $signature = $this->configuration->signature();
        $this->installing = true;
        try {
            $cache = $this->container->make(Factory::class)->store($this->configuration->cacheStore());
            if (! $cache instanceof Repository || $signature !== $this->configuration->signature()
                || DB::transactionLevel() !== 0) {
                throw new LogicException('MCP managed client cache, configuration or transaction changed during installation.');
            }
            $this->assertUninstalled();
            McpClientsRegistration::register($this->container, $profiles, $limits, $cache);
            $this->canonical = [McpClientProfiles::class => $profiles, McpClientMetadataLimits::class => $limits];
            $this->signature = $signature;
        } finally {
            $this->installing = false;
        }
    }

    private function assertUninstalled(): void
    {
        if ($this->authResolutionStarted) {
            throw new LogicException('Auth was resolved while managed clients were being installed.');
        }
        foreach ([McpClientProfiles::class, McpClientMetadataLimits::class, McpCimdResolver::class] as $class) {
            if ($this->container->bound($class) || $this->container->resolved($class)) {
                throw new LogicException('MCP managed client bindings were already resolved or registered.');
            }
        }
    }
}
