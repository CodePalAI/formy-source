<?php

namespace App\Service\Mcp\Operations;

final readonly class OperationLimits
{
    public function get(string $key): int
    {
        $ceiling = match ($key) {
            'request_bytes', 'result_bytes' => 65536,
            'proposal_bytes' => 131072,
            'effect_bytes' => 32768,
            'max_items' => 500,
            'approval_seconds' => 900,
            'decision_seconds' => 300,
            'lease_seconds' => 90,
            'max_attempts' => 3,
            'retention_seconds', 'lifetime_seconds', 'execution_seconds' => 604800,
            'dispatch_interval_seconds' => 60,
            default => throw new OperationException(OperationFailure::NotConfigured),
        };
        $value = config('mcp-operations.'.$key);
        if (! is_int($value) || $value < 1 || $value > $ceiling
            || ($key === 'lease_seconds' && $value < 60)) {
            throw new OperationException(OperationFailure::NotConfigured);
        }

        return $value;
    }

    public function backoff(int $attempt): int
    {
        $values = config('mcp-operations.backoff_seconds');
        if (! is_array($values) || ! array_is_list($values) || count($values) !== 3) {
            throw new OperationException(OperationFailure::NotConfigured);
        }
        foreach ($values as $value) {
            if (! is_int($value) || $value < 1 || $value > 3600) {
                throw new OperationException(OperationFailure::NotConfigured);
            }
        }

        return $values[min(max($attempt - 1, 0), 2)];
    }

    public function queue(): string
    {
        $queue = config('mcp-operations.queue');
        if (! is_string($queue) || ! preg_match('/\A[a-z][a-z0-9-]{0,63}\z/', $queue)) {
            throw new OperationException(OperationFailure::NotConfigured);
        }

        return $queue;
    }
}
