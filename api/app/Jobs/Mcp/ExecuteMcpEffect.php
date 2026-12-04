<?php

namespace App\Jobs\Mcp;

use App\Service\Mcp\Operations\OperationLimits;
use App\Service\Mcp\Operations\OutboxWorker;
use App\Service\Mcp\Operations\OperationException;
use App\Service\Mcp\Operations\OperationFailure;
use App\Service\Mcp\Observability\McpPrivateExecution;
use App\Service\Mcp\Observability\McpQueuePayloadGuard;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Queue\Queueable;
use Illuminate\Support\Str;

final class ExecuteMcpEffect implements ShouldQueue
{
    use Queueable;

    public int $tries = 1;

    public int $timeout = 45;

    public bool $failOnTimeout = true;

    public function __construct(public readonly string $effectId)
    {
        if (! Str::isUuid($effectId)) {
            throw new OperationException(OperationFailure::InvalidInput);
        }
        $this->onQueue(app(OperationLimits::class)->queue());
    }

    public function handle(McpPrivateExecution $privacy): void
    {
        $privacy->run(function (): void {
            app(McpQueuePayloadGuard::class)->assertExecution($this);
            app(OutboxWorker::class)->run($this->effectId);
        });
    }
}
