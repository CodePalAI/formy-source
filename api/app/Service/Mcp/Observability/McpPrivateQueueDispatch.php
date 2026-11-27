<?php

namespace App\Service\Mcp\Observability;

use App\Jobs\Admin\SendAdminAlert;
use App\Jobs\Forms\CheckFormSafety;
use App\Jobs\Mcp\ExecuteMcpEffect;
use Closure;
use Illuminate\Database\Connection;
use Illuminate\Support\Facades\Bus;
use Illuminate\Support\Facades\Context;
use Sentry\SentrySdk;
use Sentry\State\Scope;
use Sentry\Tracing\DynamicSamplingContext;
use Sentry\Tracing\PropagationContext;

final readonly class McpPrivateQueueDispatch
{
    public function __construct(private McpPrivateExecution $privacy)
    {
    }

    public function dispatch(string $effectId): void
    {
        $this->isolated(static function () use ($effectId): void {
            Bus::dispatch(new ExecuteMcpEffect($effectId));
        });
    }

    public function dispatchFormSafety(int $formId): void
    {
        $this->isolated(function () use ($formId): void {
            app(McpQueuePayloadGuard::class)->assertFormSafetyConnection(config('queue.default'));
            Bus::dispatch(new CheckFormSafety($formId));
        });
    }

    public function dispatchAdminAlert(string $deliveryId): void
    {
        $this->isolated(static function () use ($deliveryId): void {
            app(McpQueuePayloadGuard::class)->assertNativeConnection(config('queue.default'), SendAdminAlert::TIMEOUT_SECONDS);
            Bus::dispatch(new SendAdminAlert($deliveryId));
        });
    }

    public function afterCommitFormSafety(Connection $connection, int $formId): void
    {
        $this->privacy->run(static function () use ($connection, $formId): void {
            app(McpQueuePayloadGuard::class)->assertFormSafetyConnection(config('queue.default'));
            $connection->afterCommit(static function () use ($formId): void {
                app(McpPrivateExecution::class)->run(static function () use ($formId): void {
                    app(self::class)->dispatchFormSafety($formId);
                });
            });
        });
    }

    private function isolated(Closure $dispatch): void
    {
        $this->privacy->run(function () use ($dispatch): void {
            Context::scope(function () use ($dispatch): void {
                Context::flush();
                SentrySdk::getCurrentHub()->withScope(function (Scope $scope) use ($dispatch): void {
                    $scope->clear()->setTag(McpPrivateExecution::SENTRY_TAG, '1');
                    $scope->setPropagationContext(PropagationContext::fromDefaults()
                        ->setDynamicSamplingContext(DynamicSamplingContext::fromHeader('')->freeze()));

                    $dispatch();
                });
            });
        });
    }
}
