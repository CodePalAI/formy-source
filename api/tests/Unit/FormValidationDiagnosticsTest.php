<?php

use App\Logging\SlackLoggerFactory;
use Monolog\Handler\NullHandler;

// tests/Pest.php binds the Laravel TestCase to `Feature` only, and these
// assertions read the container's config and paths.
uses(\Tests\TestCase::class);

/**
 * Why this file exists.
 *
 * `UserFormRequest::failedValidation()` records which fields rejected a form
 * definition. That record is the only account of *why* a save was refused, and
 * on 2026-09-23 one author was refused forty consecutive times on the
 * create-from-template path with no surviving trace of the reason: the warning
 * was addressed solely to the `slack_errors` channel, production configures no
 * Slack token, and the factory below answers a tokenless configuration with a
 * handler that discards its input. The diagnostic was written into nothing.
 *
 * These tests hold both halves of that in place: the discard is real, so the
 * mirror to the default stack is load-bearing rather than redundant.
 */
it('discards records when no Slack token is configured', function () {
    config(['logging.slack.token' => null]);

    $logger = (new SlackLoggerFactory())(['channel' => '#errors-opnform']);
    $handlers = $logger->getHandlers();

    expect($handlers)->toHaveCount(1)
        ->and($handlers[0])->toBeInstanceOf(NullHandler::class);
});

it('keeps form validation diagnostics on a channel that survives a tokenless install', function () {
    // The default channel is what `Log::warning()` writes to. In production it
    // stacks onto stderr (LOG_STACK=stderr), which is what reaches CloudWatch,
    // and it is not the Slack channel that silently discards.
    expect(config('logging.default'))->not->toBe('slack_errors');

    $stack = config('logging.channels.stack.channels');
    expect($stack)->toBeArray()
        ->and($stack)->not->toContain('slack_errors');
});

it('still addresses the Slack channel so a configured install keeps receiving it', function () {
    $source = file_get_contents(app_path('Http/Requests/UserFormRequest.php'));

    // Both destinations, or the mirror has quietly replaced Slack rather than
    // supplementing it.
    expect($source)->toContain("Log::warning('Form definition validation failed'")
        ->and($source)->toContain("Log::channel('slack_errors')->warning('Form definition validation failed'");

    // Field keys only. Submitted values must never enter a log line.
    expect($source)->toContain("'fields' => \$validator->errors()->keys()")
        ->and($source)->not->toContain('$validator->getData()');
});
