<?php

namespace Tests\Feature\Observability;

use App\Exceptions\Handler;
use Illuminate\Support\Facades\Log;

/**
 * Every reportable exception must reach Sentry exactly once.
 *
 * It used to reach Sentry twice. `Handler::report()` captures explicitly — so
 * it can attach the authenticated user and honour `$sentryDontReport` — and
 * then calls `parent::report()`, whose log record travels the default `stack`
 * channel. `stack` contains `sentry`, and that channel sets
 * `report_exceptions`, which turns any record carrying an `exception` in its
 * context into a full stack-traced issue of its own.
 *
 * The result was two issues per error with the same fingerprint and the same 91
 * frames, differing only in that the manual copy carried a `user` tag and the
 * logged copy carried Monolog's context. Quota and every issue's event count
 * were inflated 2x, which is also why `too_large` outcome counts only ever
 * appeared as even numbers.
 */
it('does not log exceptions through a channel that reports to sentry', function () {
    $channel = (new \ReflectionMethod(Handler::class, 'newLogger'))
        ->invoke(app(Handler::class));

    // Resolve whatever the handler logs through down to concrete driver names,
    // rather than asserting on the channel's name — the point is that no leg of
    // it can reach Sentry, however the stack is composed.
    $drivers = [];

    $collect = function ($logger) use (&$collect, &$drivers) {
        $monolog = method_exists($logger, 'getLogger') ? $logger->getLogger() : $logger;

        foreach ($monolog->getHandlers() as $handler) {
            $drivers[] = $handler::class;
        }
    };

    $collect($channel);

    expect($drivers)->not->toBeEmpty();

    foreach ($drivers as $driver) {
        expect($driver)->not->toContain('Sentry');
    }
});

it('still reports handled operational errors to sentry', function () {
    // The reason the fix diverts the handler's logger instead of removing
    // `sentry` from the default stack: an error the app catches and logs itself
    // never reaches the exception handler, and must still be reported.
    $handlers = [];

    foreach (Log::channel('stack')->getLogger()->getHandlers() as $handler) {
        $handlers[] = $handler::class;
    }

    expect(implode(',', $handlers))->toContain('Sentry');
});

it('keeps exceptions in the ordinary log output', function () {
    // Diverting away from `sentry` must not cost us stderr or the file log.
    $handlers = [];

    foreach (Log::channel('exceptions')->getLogger()->getHandlers() as $handler) {
        $handlers[] = $handler::class;
    }

    expect($handlers)->not->toBeEmpty();
});
