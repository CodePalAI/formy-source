<?php

/**
 * Guards the exception types deliberately kept out of Sentry.
 *
 * The list is a signal-quality control, not a convenience: everything on it is
 * something that cannot represent a production failure, and anything else on it
 * would be a silent blind spot. `php artisan tinker` is the case in point — the
 * REPL filed a production issue ("PHP Parse error: Syntax error, unexpected '<'
 * on line 1") because an operator pasted a `<?php` opening tag, which is a typo
 * in a shell, not a defect in the app.
 */

use App\Exceptions\Handler;

/** Reach the private predicate the report path uses to decide. */
function sentryShouldReport(Throwable $e): bool
{
    $handler = new Handler(app());
    $method = new ReflectionMethod(Handler::class, 'sentryShouldReport');
    $method->setAccessible(true);

    return $method->invoke($handler, $e);
}

describe('sentry exception filtering', function () {
    it('does not report a psysh REPL parse error', function () {
        // The exact shape of the issue this closes.
        $e = new Psy\Exception\ParseErrorException("Syntax error, unexpected '<' on line 1");

        expect(sentryShouldReport($e))->toBeFalse();
    });

    it('covers every psysh exception, not just parse errors', function () {
        // The list entry is the interface, so a REPL runtime error is filtered
        // too. If it were narrowed to a concrete class this would fail.
        expect(new Psy\Exception\RuntimeException('nope'))
            ->toBeInstanceOf(Psy\Exception\Exception::class);

        expect(sentryShouldReport(new Psy\Exception\RuntimeException('nope')))->toBeFalse();
    });

    it('still reports an application exception thrown from a tinker session', function () {
        // Code run *through* tinker throws its own types, which must keep
        // reaching Sentry -- the filter must not become a blanket console mute.
        expect(sentryShouldReport(new RuntimeException('a real failure')))->toBeTrue();
        expect(sentryShouldReport(new LogicException('a real failure')))->toBeTrue();
    });
});
