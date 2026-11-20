<?php

use Illuminate\Support\Facades\Log;

/**
 * Handled failures (a blocked checkout, an unsellable plan) never reach the
 * exception handler, so without a Sentry log channel they were only ever
 * visible in a log file. The default stack must keep routing them to Sentry.
 */
it('routes the default log stack to Sentry', function () {
    expect(config('logging.channels.stack.channels'))->toContain('sentry')
        ->and(config('logging.channels.sentry.driver'))->toBe('sentry');
});

it('only escalates errors and worse into Sentry issues', function () {
    expect(config('logging.channels.sentry.level'))->toBe('error')
        ->and(config('logging.channels.sentry.report_exceptions'))->toBeTrue();
});

it('builds the sentry channel without a DSN configured', function () {
    // Self-hosted installs run with no DSN; resolving the channel must not
    // break logging for them.
    config(['sentry.dsn' => null]);

    expect(fn () => Log::channel('sentry')->error('probe'))->not->toThrow(Exception::class);
});

it('keeps logging through the stack when Sentry is part of it', function () {
    expect(fn () => Log::stack(['single', 'sentry'])->error('probe'))->not->toThrow(Exception::class);
});

it('keeps the Sentry leg when the stack logs to stderr', function () {
    // Production runs LOG_STACK=stderr because containers log to stdout/stderr
    // rather than to a file. The regression this guards against is pointing
    // LOG_CHANNEL straight at `stderr`, which bypasses the stack entirely and
    // drops Sentry without any test noticing.
    expect(config('logging.channels.stack.channels'))
        ->toBe([env('LOG_STACK', 'single'), 'sentry']);

    config(['logging.channels.stack.channels' => ['stderr', 'sentry']]);

    expect(fn () => Log::stack(['stderr', 'sentry'])->error('probe'))
        ->not->toThrow(Exception::class);
});

it('routes the terraform-configured production log channel through the stack', function () {
    // The deployed task definition must name a channel that includes Sentry.
    // `stderr` on its own is a plain single-channel and cannot.
    $terraform = file_get_contents(base_path('../infra/terraform/service_common.tf'));

    expect($terraform)->toContain('{ name = "LOG_CHANNEL", value = "stack" }')
        ->and($terraform)->toContain('{ name = "LOG_STACK", value = "stderr" }');
});
