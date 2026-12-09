<?php

namespace App\Service\Mcp\Artifacts;

use App\Events\Mcp\McpConnectionRevoked;
use App\Events\Mcp\McpOperationPayloadPruned;
use App\Models\Forms\Form;
use App\Models\Forms\FormSubmission;
use App\Models\Mcp\McpOperation;
use Illuminate\Contracts\Container\Container;
use Illuminate\Events\Dispatcher;
use LogicException;

final class ExportLifecycleRegistration
{
    /** Install at application boot, independently of resource/tool exposure. */
    public static function install(Container $container): void
    {
        $events = $container->make('events');
        if (! $events instanceof Dispatcher) {
            throw new LogicException('Export privacy requires the actual application event dispatcher.');
        }
        foreach (self::listeners() as $event => $listener) {
            if (! in_array($listener, $events->getRawListeners()[$event] ?? [], true)) {
                $events->listen($event, $listener);
            }
        }
    }

    public static function installed(Container $container): bool
    {
        $events = $container->make('events');
        if (! $events instanceof Dispatcher) {
            return false;
        }
        foreach (self::listeners() as $event => $listener) {
            if (! in_array($listener, $events->getRawListeners()[$event] ?? [], true)) {
                return false;
            }
        }

        return true;
    }

    private static function listeners(): array
    {
        return [
            'eloquent.created: '.McpOperation::class => [ExportLifecycleEvents::class, 'operationCreated'],
            'eloquent.deleted: '.FormSubmission::class => [ExportLifecycleEvents::class, 'submissionDeleted'],
            'eloquent.deleted: '.Form::class => [ExportLifecycleEvents::class, 'formDeleted'],
            McpConnectionRevoked::class => [ExportLifecycleEvents::class, 'connectionRevoked'],
            McpOperationPayloadPruned::class => [ExportLifecycleEvents::class, 'payloadPruned'],
        ];
    }
}
