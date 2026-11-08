<?php

namespace App\Service\Mcp\Operations;

final class EffectExecutors
{
    /** @var array<string, EffectExecutor> */
    private array $executors = [];

    public function register(string $name, EffectExecutor $executor): void
    {
        if (! preg_match('/\A[a-z][a-z0-9_.-]{0,79}\z/', $name) || isset($this->executors[$name])) {
            throw new OperationException(OperationFailure::NotConfigured);
        }
        $this->executors[$name] = $executor;
    }

    public function get(string $name): EffectExecutor
    {
        return $this->executors[$name] ?? throw new OperationException(OperationFailure::NotConfigured);
    }
}
