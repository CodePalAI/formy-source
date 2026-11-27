<?php

namespace App\Service\Mcp\Observability;

use App\Service\Mcp\Http\McpLogEvent;
use Closure;
use Illuminate\Container\Container;
use Illuminate\Http\Request;
use LogicException;
use Sentry\SentrySdk;
use Sentry\State\Scope;
use Throwable;

final class McpPrivateExecution
{
    public const SENTRY_TAG = 'formy.mcp.private_execution';

    private ?McpLogEvent $current = null;

    /** @param Closure(): void $work */
    public function run(Closure $work): void
    {
        $container = Container::getInstance();
        $request = $container->bound('request') ? $container->make('request') : null;
        $previous = $this->current;
        $this->current ??= McpLogEvent::executionDiagnostic($request instanceof Request ? $request : null);

        try {
            if (! $container->bound(self::class) || $container->make(self::class) !== $this) {
                throw new LogicException('MCP private execution requires its registered scoped instance.');
            }
            $this->ensureTraceConfiguration();

            $hub = SentrySdk::getCurrentHub();
            $hub->withScope(function (Scope $scope) use ($hub, $work): void {
                $scope->setTag(self::SENTRY_TAG, '1');
                $hub->getTransaction()?->setTags([self::SENTRY_TAG => '1']);

                try {
                    if ($work() !== null) {
                        throw new LogicException('MCP private execution must finish synchronously without returning a value.');
                    }
                } finally {
                    // Queue tracing can finish after the private callback and its scope.
                    $hub->getTransaction()?->setTags([self::SENTRY_TAG => '1']);
                }
            });
        } catch (Throwable $exception) {
            throw McpPrivateExecutionFailure::from($exception, $this->current);
        } finally {
            $this->current = $previous;
        }
    }

    public static function currentEvent(): ?McpLogEvent
    {
        $container = Container::getInstance();
        if (! $container->bound(self::class) || ! $container->resolved(self::class)) {
            return null;
        }

        return $container->make(self::class)->current;
    }

    private function ensureTraceConfiguration(): void
    {
        $previous = ini_get('zend.exception_ignore_args');
        try {
            if ($previous === false || (ini_set('zend.exception_ignore_args', '1') === false
                && ini_get('zend.exception_ignore_args') !== '1')) {
                throw new LogicException('MCP private exception trace protection is unavailable.');
            }
        } finally {
            if ($previous !== false && ini_get('zend.exception_ignore_args') !== $previous
                && ini_set('zend.exception_ignore_args', $previous) === false) {
                throw new LogicException('MCP private exception trace configuration could not be restored.');
            }
        }
    }
}
