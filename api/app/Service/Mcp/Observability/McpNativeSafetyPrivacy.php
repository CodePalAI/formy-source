<?php

namespace App\Service\Mcp\Observability;

use App\Jobs\Admin\SendAdminAlert;
use App\Jobs\Forms\CheckFormSafety;
use Closure;

final class McpNativeSafetyPrivacy
{
    public function handle(CheckFormSafety|SendAdminAlert $job, Closure $next): void
    {
        app(McpPrivateExecution::class)->run(static function () use ($job, $next): void {
            app(McpQueuePayloadGuard::class)->assertExecution($job);
            $next($job);
        });
    }
}
