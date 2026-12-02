<?php

namespace Tests\Helpers;

use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Queue\Queueable;
use Illuminate\Support\Facades\Context;
use Illuminate\Support\Facades\Log;

final class McpOrdinaryQueueTestJob implements ShouldQueue
{
    use Queueable;

    public function __construct(public ?string $label = null, public bool $observe = false)
    {
        $this->onQueue('ordinary-test');
    }

    public function displayName(): string
    {
        return $this->label ?? self::class;
    }

    public function handle(): void
    {
        if ($this->observe) {
            Log::channel('mcp_queue_privacy')->info('Ordinary queue body.', [
                'visible' => Context::all(),
                'hidden' => Context::allHidden(),
            ]);
        }
    }
}
