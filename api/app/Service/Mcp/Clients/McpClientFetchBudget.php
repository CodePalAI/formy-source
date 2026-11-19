<?php

namespace App\Service\Mcp\Clients;

use App\Service\Mcp\Auth\McpOAuthConfig;
use App\Service\Mcp\Auth\McpOAuthException;
use Closure;
use Illuminate\Cache\Lock;
use Illuminate\Cache\RateLimiter;
use Illuminate\Cache\Repository;
use Illuminate\Contracts\Cache\LockProvider;

final readonly class McpClientFetchBudget
{
    public function __construct(
        private Repository $cache,
        private McpClientMetadataLimits $limits,
        private McpOAuthConfig $config,
    ) {
    }

    public function run(string $identityKey, Closure $callback): mixed
    {
        if (preg_match('/\A[a-f0-9]{64}\z/D', $identityKey) !== 1 || ! $this->cache->getStore() instanceof LockProvider) {
            throw new McpOAuthException('server_error', 503);
        }
        $deadline = new McpMetadataDeadline($this->limits->totalMilliseconds);
        $prefix = 'mcp-client-metadata:'.hash('sha256', $this->config->issuer()).':';
        $rateLock = $this->lock($prefix.'admission');
        if (! $rateLock->get()) {
            throw new McpOAuthException('request_limit_exceeded', 429);
        }
        try {
            $deadline->remainingMilliseconds();
            $rate = new RateLimiter($this->cache);
            if ($rate->tooManyAttempts($prefix.'rate', $this->limits->fetchesPerMinute)) {
                throw new McpOAuthException('request_limit_exceeded', 429);
            }
            $rate->hit($prefix.'rate', 60);
        } finally {
            $rateLock->release();
        }
        $identity = $this->lock($prefix.'identity:'.$identityKey);
        if (! $identity->get()) {
            throw new McpOAuthException('request_limit_exceeded', 429);
        }
        $slot = null;
        try {
            $failureKey = $prefix.'cooldown:'.$identityKey;
            if ($this->cache->has($failureKey)) {
                throw new McpOAuthException('request_limit_exceeded', 429);
            }
            for ($index = 0; $index < $this->limits->maxConcurrent; $index++) {
                $candidate = $this->lock($prefix.'slot:'.$index);
                if ($candidate->get()) {
                    $slot = $candidate;
                    break;
                }
            }
            if ($slot === null) {
                throw new McpOAuthException('request_limit_exceeded', 429);
            }
            $assertLease = static function () use ($identity, $slot, $deadline): void {
                $deadline->remainingMilliseconds();
                if (! $identity->isOwnedByCurrentProcess() || ! $slot->isOwnedByCurrentProcess()) {
                    throw new McpOAuthException('server_error', 503);
                }
            };
            $assertLease();
            try {
                return $callback($deadline, $assertLease);
            } catch (McpOAuthException $exception) {
                if (in_array($exception->error, ['invalid_client_metadata', 'server_error'], true)) {
                    // Admission state only: never cache an error body or invalid client document.
                    $this->cache->put($failureKey, 1, $this->limits->cooldownSeconds);
                }
                throw $exception;
            }
        } finally {
            $slot?->release();
            $identity->release();
        }
    }

    private function lock(string $key): Lock
    {
        $lock = $this->cache->getStore()->lock($key, (int) ceil($this->limits->totalMilliseconds / 1000) + 2);
        if (! $lock instanceof Lock) {
            throw new McpOAuthException('server_error', 503);
        }

        return $lock;
    }
}
