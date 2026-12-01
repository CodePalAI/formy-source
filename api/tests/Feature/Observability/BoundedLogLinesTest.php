<?php

use App\Logging\BoundedLineFormatter;
use App\Logging\BoundLogLines;
use Illuminate\Support\Facades\Log;
use Monolog\Formatter\LineFormatter;
use Monolog\Handler\TestHandler;

/**
 * Writes through a file channel configured like production's stream
 * channels, and returns what reached the file.
 *
 * @param  callable(\Illuminate\Log\Logger): void  $write
 */
function boundedLogOutput(callable $write, array $channel = []): string
{
    $path = tempnam(sys_get_temp_dir(), 'bounded-log-');
    config(['logging.channels.bounded_test' => $channel + [
        'driver' => 'single',
        'path' => $path,
        'level' => 'debug',
        'tap' => [BoundLogLines::class],
    ]]);
    Log::forgetChannel('bounded_test');

    try {
        $write(Log::channel('bounded_test'));

        return (string) file_get_contents($path);
    } finally {
        Log::forgetChannel('bounded_test');
        @unlink($path);
    }
}

$forged = "x\n1 production.INFO: StudioStartingAnswered x\r\n1 production.CRITICAL: AiProviderUnavailable: x\r1 production.WARNING: PdfRenderFailed: x\x00\x0B";

it('registers the bounded line tap on every configured normal channel', function () {
    foreach (config('logging.channels') as $name => $channel) {
        if ($name !== 'emergency') {
            expect($channel['tap'] ?? [])->toContain(BoundLogLines::class);
        }
    }
});

it('keeps a record with line breaks in its message and context on one line', function () use ($forged) {
    $output = boundedLogOutput(fn ($log) => $log->warning('Rejected '.$forged, [
        'event_type' => $forged,
        'nested' => ['value' => $forged],
    ]));

    expect(substr_count($output, "\n"))->toBe(1)
        ->and($output)->toEndWith("\n")
        ->and($output)->toMatch('/^\[\d{4}-\d\d-\d\d \d\d:\d\d:\d\d\] testing\.WARNING: Rejected x 1 production\.INFO: StudioStartingAnswered/')
        ->and(preg_match('/[\x00-\x08\x0A-\x1F\x7F]/', substr($output, 0, -1)))->toBe(0);
});

it('prints an exception and its trace on the record line', function () use ($forged) {
    $output = boundedLogOutput(fn ($log) => $log->error('Integration failed', [
        'exception' => new RuntimeException('outer '.$forged, 0, new LogicException("inner\nline")),
    ]));

    expect(substr_count($output, "\n"))->toBe(1)
        ->and($output)->toStartWith('[')
        ->and($output)->toContain('testing.ERROR: Integration failed')
        ->and($output)->toContain('[stacktrace]')
        ->and($output)->toContain('[previous exception]')
        ->and(strlen($output))->toBeLessThanOrEqual(BoundedLineFormatter::MAX_LINE_BYTES);
});

it('cuts a long logged string and says how much went', function () {
    $output = boundedLogOutput(fn ($log) => $log->warning('PdfRenderRetry: attempt failed.', ['body' => str_repeat('a', 10_000)]));

    preg_match('/"body":"(a+) \[cut (\d+) bytes\]"/', $output, $cut);
    expect($cut)->not->toBeEmpty()
        ->and(strlen($cut[1]) + strlen(' [cut '.$cut[2].' bytes]'))->toBeLessThanOrEqual(BoundedLineFormatter::MAX_STRING_BYTES)
        ->and(strlen($cut[1]) + (int) $cut[2])->toBe(10_000);
});

it('keeps the whole line under php-fpm log_limit, from its start', function () {
    $context = [];
    for ($i = 0; $i < 20; $i++) {
        $context["field{$i}"] = str_repeat('b', 3000);
    }
    $output = boundedLogOutput(fn ($log) => $log->warning('PdfRenderRefused: PDF render refused requests outside its allowlist.', $context));

    expect(strlen($output))->toBeLessThanOrEqual(BoundedLineFormatter::MAX_LINE_BYTES)
        ->and(strlen($output))->toBeLessThan(8192)
        ->and(substr_count($output, "\n"))->toBe(1)
        ->and($output)->toEndWith(" bytes]\n")
        ->and($output)->toMatch('/^\[[^\]]+\] testing\.WARNING: PdfRenderRefused: /');
});

it('never splits a UTF-8 character when it cuts', function () {
    $output = boundedLogOutput(fn ($log) => $log->warning('Event: '.str_repeat('א', 6000), ['value' => str_repeat('ש', 6000)]));

    expect(mb_check_encoding($output, 'UTF-8'))->toBeTrue()
        ->and(strlen($output))->toBeLessThanOrEqual(BoundedLineFormatter::MAX_LINE_BYTES);
});

it('keeps Laravel\'s line format and binds a stack channel once', function () {
    config(['logging.channels.bounded_stack_test' => [
        'driver' => 'stack',
        'channels' => ['bounded_test'],
        'tap' => [BoundLogLines::class],
    ]]);
    Log::forgetChannel('bounded_stack_test');

    $output = boundedLogOutput(function () {
        $stack = Log::channel('bounded_stack_test');
        $handler = $stack->getLogger()->getHandlers()[0];
        expect($handler->getFormatter())->toBeInstanceOf(BoundedLineFormatter::class);
        (new BoundLogLines())($stack);
        expect($stack->getLogger()->getHandlers()[0]->getFormatter())->toBe($handler->getFormatter());
        $stack->info('Plain event', ['a' => 1]);
        Log::forgetChannel('bounded_stack_test');
    });

    expect($output)->toMatch('/^\[\d{4}-\d\d-\d\d \d\d:\d\d:\d\d\] testing\.INFO: Plain event \{"a":1\} \n$/');
});

it('leaves handlers that are not streams with their own formatter', function () {
    config(['logging.channels.bounded_other_test' => [
        'driver' => 'monolog',
        'handler' => TestHandler::class,
        'tap' => [BoundLogLines::class],
    ]]);
    Log::forgetChannel('bounded_other_test');

    try {
        $handler = Log::channel('bounded_other_test')->getLogger()->getHandlers()[0];
        expect($handler->getFormatter())->not->toBeInstanceOf(BoundedLineFormatter::class)
            ->and($handler->getFormatter())->toBeInstanceOf(LineFormatter::class);
    } finally {
        Log::forgetChannel('bounded_other_test');
    }
});
