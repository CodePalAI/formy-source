<?php

namespace App\Service\Mcp\Operations;

use App\Models\Mcp\McpOutboxEffect;
use App\Service\Mcp\Observability\McpPrivateExecution;
use App\Service\Mcp\Observability\McpPrivateQueueDispatch;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Throwable;

final readonly class OutboxDispatcher
{
    public function __construct(
        private OperationLimits $limits,
        private McpPrivateExecution $privacy,
        private McpPrivateQueueDispatch $queue,
    ) {
    }

    public function dispatchOperation(string $operationId): int
    {
        return $this->dispatch(500, $operationId);
    }

    public function dispatch(int $limit = 100, ?string $operationId = null): int
    {
        $sent = 0;
        $this->privacy->run(function () use ($limit, $operationId, &$sent): void {
            $sent = $this->dispatchPrivate($limit, $operationId);
        });

        return $sent;
    }

    private function dispatchPrivate(int $limit, ?string $operationId): int
    {
        if (DB::transactionLevel() !== 0 || $limit < 1 || $limit > 500) {
            throw new OperationException(OperationFailure::InvalidState);
        }
        $ids = McpOutboxEffect::query()->where('state', EffectState::Pending->value)
            ->where('available_at', '<=', now())
            ->where(fn ($query) => $query->whereNull('last_dispatched_at')->orWhere('last_dispatched_at', '<=', now()->subSeconds($this->limits->get('dispatch_interval_seconds'))))
            ->when($operationId !== null, fn ($query) => $query->where('operation_id', $operationId))
            ->orderBy('available_at')->orderBy('id')->limit($limit)->pluck('id');
        $sent = 0;
        foreach ($ids as $id) {
            $claimed = DB::transaction(function () use ($id): bool {
                $effect = McpOutboxEffect::query()->whereKey($id)->lockForUpdate()->firstOrFail();
                if ($effect->state !== EffectState::Pending || $effect->available_at->isFuture()
                    || ($effect->last_dispatched_at !== null && $effect->last_dispatched_at->gt(now()->subSeconds($this->limits->get('dispatch_interval_seconds'))))) {
                    return false;
                }
                $effect->last_dispatched_at = now();
                $effect->save();

                return true;
            });
            if (! $claimed) {
                continue;
            }
            try {
                $this->queue->dispatch($id);
                $sent++;
            } catch (Throwable) {
                Log::channel('exceptions')->error('MCP outbox dispatch delayed.', [
                    'effect_id' => $id,
                    'failure_code' => OperationFailure::QueueUnavailable->value,
                ]);
            }
        }

        return $sent;
    }
}
