<?php

namespace App\Service\Mcp\Operations;

use App\Service\Mcp\Contracts\Classification;
use App\Service\Mcp\Contracts\OperationRegistry;

final class OperationAdapters
{
    /** @var array<string, OperationAdapter> */
    private array $adapters = [];

    public function register(OperationAdapter $adapter): void
    {
        $contract = OperationRegistry::application()->get($adapter->operationId());
        if (isset($this->adapters[$contract->id]) || $contract->version !== $adapter->version()
            || ! in_array($contract->classification, [Classification::Direct, Classification::ApprovalGated], true)
            || ! $contract->semantics->mutates) {
            throw new OperationException(OperationFailure::NotConfigured);
        }
        $this->adapters[$contract->id] = $adapter;
    }

    public function has(string $operationId, int $version): bool
    {
        return isset($this->adapters[$operationId])
            && $this->adapters[$operationId]->version() === $version;
    }

    public function get(string $operationId, ?int $version = null): OperationAdapter
    {
        $adapter = $this->adapters[$operationId] ?? throw new OperationException(OperationFailure::NotConfigured);
        if ($version !== null && $version !== $adapter->version()) {
            throw new OperationException(OperationFailure::NotConfigured);
        }

        return $adapter;
    }
}
