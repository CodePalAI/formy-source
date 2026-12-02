<?php

use App\Exceptions\EmailVerificationRequiredException;
use App\Exceptions\PlanLimitException;
use App\Exceptions\UploadSecurityException;
use Illuminate\Contracts\Debug\ShouldntReport;

/**
 * Locks in the "expected business-rule exceptions must never reach error
 * monitoring" convention.
 *
 * Laravel 11's Handler::shouldReport() returns false for any throwable
 * implementing Illuminate\Contracts\Debug\ShouldntReport, so each
 * expected-outcome exception only needs to carry that marker — there is no
 * central allow/deny list to keep in sync. These assertions guard the marker
 * so a future refactor can neither silently re-introduce Sentry noise (by
 * dropping the interface) nor accidentally suppress genuinely exceptional
 * errors (by adding it where it does not belong).
 *
 * Pure reflection (class_implements) keeps this a fast unit test with no app
 * boot or database.
 */
it('marks expected business-rule exceptions as non-reportable', function (string $exception) {
    expect(class_implements($exception))->toContain(ShouldntReport::class);
})->with([
    'email-verification publish gate' => EmailVerificationRequiredException::class,
    'plan-limit denial' => PlanLimitException::class,
]);

it('keeps genuinely exceptional errors reportable', function (string $exception) {
    expect(class_implements($exception))->not->toContain(ShouldntReport::class);
})->with([
    'upload security failure' => UploadSecurityException::class,
    'unexpected runtime error' => RuntimeException::class,
]);
