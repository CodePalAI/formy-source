<?php

namespace App\Service\Mcp\Observability;

use App\Service\Mcp\Http\McpLogEvent;
use RuntimeException;
use Throwable;

final class McpPrivateExecutionFailure extends RuntimeException
{
    private function __construct(public readonly McpLogEvent $event)
    {
        parent::__construct($event->message);
    }

    public static function from(Throwable $exception, McpLogEvent $context): self
    {
        if ($exception instanceof self) {
            return $exception;
        }

        $event = McpLogEvent::executionFailure($context, $exception);
        $previous = ini_get('zend.exception_ignore_args');

        try {
            if ($previous === false || (ini_set('zend.exception_ignore_args', '1') === false
                && ini_get('zend.exception_ignore_args') !== '1')) {
                $event = McpLogEvent::executionConfigurationFailure($event);
            }
            $failure = new self($event);
        } catch (Throwable) {
            $failure = new self(McpLogEvent::executionConfigurationFailure($event));
        }

        try {
            if ($previous !== false && ini_get('zend.exception_ignore_args') !== $previous
                && ini_set('zend.exception_ignore_args', $previous) === false) {
                $failure = new self(McpLogEvent::executionConfigurationFailure($event));
            }
        } catch (Throwable) {
            $failure = new self(McpLogEvent::executionConfigurationFailure($event));
        }

        return $failure;
    }

    public static function eventFor(Throwable $exception): ?McpLogEvent
    {
        for ($depth = 0; $depth < 64; $depth++) {
            if ($exception instanceof self) {
                return $exception->event;
            }
            $exception = $exception->getPrevious();
            if ($exception === null) {
                return null;
            }
        }

        return McpLogEvent::executionFailure(McpLogEvent::executionDiagnostic(), $exception);
    }
}
