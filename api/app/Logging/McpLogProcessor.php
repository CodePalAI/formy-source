<?php

namespace App\Logging;

use App\Service\Mcp\Http\McpLogEvent;
use App\Service\Mcp\Http\McpRequestScope;
use App\Service\Mcp\Observability\McpPrivateExecution;
use App\Service\Mcp\Observability\McpPrivateExecutionFailure;
use Illuminate\Container\Container;
use Illuminate\Http\Request;
use Monolog\LogRecord;
use Monolog\Processor\ProcessorInterface;
use Throwable;

final class McpLogProcessor implements ProcessorInterface
{
    public function __invoke(LogRecord $record): LogRecord
    {
        $event = $record->context['mcp'] ?? null;
        if (! $event instanceof McpLogEvent) {
            $exception = $record->context['exception'] ?? null;
            $event = $exception instanceof Throwable ? McpPrivateExecutionFailure::eventFor($exception) : null;
            $event ??= McpPrivateExecution::currentEvent();
        }
        if ($event === null) {
            $container = Container::getInstance();
            $request = $container->bound('request') ? $container->make('request') : null;
            if (! $request instanceof Request || McpRequestScope::endpoint($request) === null) {
                return $record;
            }
            $event = McpLogEvent::diagnostic($request);
        }

        return $record->with(
            message: $event->message,
            channel: 'mcp',
            context: ['mcp' => $event],
            extra: [],
            formatted: null,
        );
    }
}
