<?php

namespace App\Jobs\Admin;

use App\Service\Admin\AdminAlertNotification;
use App\Service\Mcp\Observability\McpNativeSafetyPrivacy;
use App\Service\Mcp\Observability\McpPrivateExecution;
use App\Service\Mcp\Observability\McpQueuePayloadGuard;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Queue\Queueable;
use Illuminate\Support\Str;
use InvalidArgumentException;

final class SendAdminAlert implements ShouldQueue
{
    use Queueable;

    public const TIMEOUT_SECONDS = 60;

    public int $tries = 1;

    public int $timeout = self::TIMEOUT_SECONDS;

    public bool $failOnTimeout = true;

    public function __construct(public readonly string $deliveryId)
    {
        if (! Str::isUuid($deliveryId)) {
            throw new InvalidArgumentException('The native alert delivery reference is invalid.');
        }
    }

    public function handle(McpPrivateExecution $privacy): void
    {
        $privacy->run(function (): void {
            app(McpQueuePayloadGuard::class)->assertExecution($this);
            app(AdminAlertNotification::class)->send($this->deliveryId);
        });
    }

    public function middleware(): array
    {
        return [McpNativeSafetyPrivacy::class];
    }
}
