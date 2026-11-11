<?php

require dirname(__DIR__, 3).'/vendor/autoload.php';

use App\Logging\McpLogProcessor;
use App\Service\Mcp\Observability\McpPrivateExecution;
use App\Service\Mcp\Observability\McpPrivateExecutionFailure;
use App\Service\Observability\SentryUrlScrubber;
use Illuminate\Container\Container;
use Monolog\Level;
use Monolog\LogRecord;
use Sentry\Event;
use Sentry\ExceptionDataBag;

$container = new Container();
Container::setInstance($container);
$container->scoped(McpPrivateExecution::class);
$called = false;

try {
    $container->make(McpPrivateExecution::class)->run(function () use (&$called): void {
        $called = true;
    });
    throw new LogicException('Expected unavailable trace protection to prevent execution.');
} catch (McpPrivateExecutionFailure $failure) {
    $record = new LogRecord(
        new DateTimeImmutable(),
        'test',
        Level::Error,
        'synthetic-private-execution-secret',
        ['exception' => $failure],
    );
    $encoded = json_encode((new McpLogProcessor())($record)->toArray(), JSON_THROW_ON_ERROR);
    $event = Event::createEvent()->setExceptions([new ExceptionDataBag($failure)]);
    echo json_encode([
        'called' => $called,
        'configuration_failure' => ($failure->event->jsonSerialize()['privacy_configuration'] ?? null) === 'trace_arguments',
        'redacted' => ! str_contains($encoded, 'synthetic-private-execution-secret'),
        'sentry_suppressed' => SentryUrlScrubber::scrubEvent($event) === null,
    ], JSON_THROW_ON_ERROR);
}
