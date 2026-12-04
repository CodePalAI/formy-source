<?php

use App\Exceptions\Handler;
use App\Logging\McpLogProcessor;
use App\Logging\RedactMcpLogs;
use App\Service\Observability\SentryUrlScrubber;
use Illuminate\Http\Request;
use Illuminate\Log\Context\ContextLogProcessor;
use Illuminate\Support\Facades\Context;
use Illuminate\Support\Facades\Log;
use Monolog\Handler\TestHandler;
use Monolog\Level;
use Monolog\Logger as Monolog;
use Monolog\LogRecord;
use Sentry\Logs\Log as SentryLog;
use Sentry\Logs\LogLevel;

it('strips raw handled service log payloads without losing severity', function (string $path) {
    app()->instance('request', Request::create($path.'?code=private'));
    $record = new LogRecord(
        new DateTimeImmutable(),
        'private',
        Level::Error,
        'Provider failed: private',
        ['exception' => new RuntimeException('private'), 'request' => ['secret' => 'private'], 'mcp' => ['trusted' => true]],
        ['trace' => 'private', 'url' => 'private'],
        'already formatted private',
    );

    $safe = (new McpLogProcessor())($record);
    $encoded = json_encode($safe->toArray(), JSON_THROW_ON_ERROR);

    expect($encoded)->not->toContain('private')
        ->and($safe->message)->toBe('MCP diagnostic.')
        ->and($safe->level)->toBe(Level::Error)
        ->and($safe->channel)->toBe('mcp')
        ->and($safe->extra)->toBe([])
        ->and($safe->formatted)->toBeNull();
})->with(['/mcp', '/api/mcp/oauth/token', '/mcp/approvals/id/decision', '/.well-known/oauth-protected-resource']);

it('never serializes untrusted context objects while removing them', function () {
    app()->instance('request', Request::create('/mcp'));
    $context = new class () implements JsonSerializable {
        public function jsonSerialize(): never
        {
            throw new LogicException('Untrusted context must not be inspected.');
        }
    };
    $record = new LogRecord(new DateTimeImmutable(), 'test', Level::Warning, 'private', ['mcp' => $context]);

    expect(json_encode((new McpLogProcessor())($record)->toArray(), JSON_THROW_ON_ERROR))->not->toContain('private');
});

it('preserves ordinary logging and resolves scope freshly for a reused logger', function () {
    $processor = new McpLogProcessor();
    $record = new LogRecord(new DateTimeImmutable(), 'ordinary', Level::Info, 'Ordinary event.', ['value' => 'ordinary']);
    app()->instance('request', Request::create('/mcp'));
    expect($processor($record)->message)->toBe('MCP diagnostic.');

    app()->instance('request', Request::create('/forms'));
    expect($processor($record))->toBe($record);
});

it('registers privacy taps on every configured normal channel', function () {
    foreach (config('logging.channels') as $name => $channel) {
        if ($name !== 'emergency') {
            $this->assertContains(RedactMcpLogs::class, $channel['tap'] ?? [], 'Missing privacy tap on '.$name);
        }
    }
});

it('suppresses direct structured Sentry logs while retaining ordinary logs', function () {
    $entry = new SentryLog(microtime(true), str_repeat('a', 32), LogLevel::error(), 'private');
    $entry->setAttribute('request', 'private');
    expect(config('sentry.before_send_log'))->toBe([SentryUrlScrubber::class, 'scrubLog']);

    app()->instance('request', Request::create('/mcp/approvals/id/decision'));
    expect(SentryUrlScrubber::scrubLog($entry))->toBeNull();

    app()->instance('request', Request::create('/forms'));
    expect(SentryUrlScrubber::scrubLog($entry))->toBe($entry);
});

it('sanitizes shared and Laravel diagnostic context through the real log manager', function () {
    app()->instance('request', Request::create('/mcp/oauth/token'));
    config(['logging.channels.mcp_privacy_test' => [
        'driver' => 'monolog',
        'handler' => TestHandler::class,
        'tap' => [RedactMcpLogs::class],
    ]]);
    Log::shareContext(['shared_secret' => 'private']);
    Context::add('diagnostic_secret', 'private');

    try {
        $logger = Log::channel('mcp_privacy_test');
        $logger->error('Handled provider response private', ['provider_body' => 'private']);
        $handler = $logger->getLogger()->getHandlers()[0];
        $record = $handler->getRecords()[0];

        expect($handler)->toBeInstanceOf(TestHandler::class)
            ->and(json_encode($record->toArray(), JSON_THROW_ON_ERROR))->not->toContain('private')
            ->and($record->message)->toBe('MCP diagnostic.');
    } finally {
        Context::forget('diagnostic_secret');
        Log::withoutContext();
        Log::flushSharedContext();
        Log::forgetChannel('mcp_privacy_test');
    }
});

it('preserves safe exception correlation across duplicated stack processors', function () {
    $request = Request::create('/mcp/oauth/token');
    app()->instance('request', $request);
    $sink = new TestHandler();
    $monolog = new Monolog('test', [$sink]);
    $monolog->pushProcessor(new McpLogProcessor());
    $monolog->pushProcessor(new McpLogProcessor());
    $monolog->pushProcessor(app(ContextLogProcessor::class));
    config(['logging.channels.exceptions' => [
        'driver' => 'custom',
        'via' => fn () => $monolog,
        'tap' => [RedactMcpLogs::class],
    ]]);
    Log::forgetChannel('exceptions');

    app(Handler::class)->report(new RuntimeException('private'));

    $record = $sink->getRecords()[0];
    $safe = $record->context['mcp']->jsonSerialize();
    expect($record->message)->toBe('MCP request failed.')
        ->and($safe['exception_type'])->toBe(RuntimeException::class)
        ->and($safe['http_status'])->toBe(500)
        ->and($safe['endpoint'])->toBe('oauth')
        ->and($safe['error_reference'])->toBe($request->attributes->get('formy.mcp.error_reference'))
        ->and(json_encode($record->toArray(), JSON_THROW_ON_ERROR))->not->toContain('private');
});
