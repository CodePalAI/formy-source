<?php

namespace App\Service\Observability;

use Illuminate\Support\Facades\Log;
use Sentry\Severity;
use Sentry\State\Scope;
use Throwable;

/**
 * Reports a failure that was deliberately swallowed to keep a user's path
 * working — a "fail open".
 *
 * Several paths in this codebase catch a Throwable and carry on by design,
 * because the alternative is worse for whoever is on the other end: a rule the
 * logic checker cannot read must not cost a respondent the answers they just
 * typed, and a failed audit insert must not 500 an admin action that otherwise
 * succeeded. Failing open is the right call and this class does not change it.
 *
 * Staying silent about it is not. In production `SENTRY_LOG_LEVEL=error`
 * (infra/terraform/service_common.tf), so the `Log::warning()` these call sites
 * used raised nothing in Sentry: `config/sentry.php` enables `logs` only under
 * `breadcrumbs`, which attaches the line to *other* events rather than raising
 * one. The warning scrolled past in CloudWatch and the owner was never told
 * their validation rule had stopped being enforced.
 *
 * That failure mode is not hypothetical here. `PaddleFailureReporter` exists
 * because the production Paddle key expired on 2026-08-02 and every call failed
 * for nine days behind exactly this pattern — a catch plus a warning — with the
 * billing portal broken the entire time and nobody notified. This class is that
 * same remedy applied to the rest of the fail-open paths.
 *
 * Use this only where the swallow is deliberate and the caller continues. Code
 * that should abort must still throw and let App\Exceptions\Handler report it.
 *
 * @see PaddleFailureReporter for the provider-outage flavour of the same idea.
 */
class FailOpenReporter
{
    /**
     * @param  string  $operation  Stable identifier for the call site, e.g.
     *                             `form.custom_validation`. Used as the Sentry
     *                             fingerprint, so keep it stable across
     *                             releases.
     * @param  string  $impact     What silently did not happen, in one line,
     *                             written for whoever is woken by the alert.
     * @param  array<string, mixed>  $context
     */
    public static function report(
        Throwable $exception,
        string $operation,
        string $impact,
        array $context = []
    ): void {
        // Keep the CloudWatch line: it is the cheapest place to read the full
        // sequence around the failure, and it still costs nothing in Sentry.
        Log::warning('Fail-open: ' . $operation, array_merge($context, [
            'impact' => $impact,
            'exception' => $exception::class,
            'message' => $exception->getMessage(),
        ]));

        try {
            \Sentry\withScope(function (Scope $scope) use ($exception, $operation, $impact, $context): void {
                // One issue per call site rather than per exception class. Two
                // different bugs in the same rule evaluator are the same alert
                // to whoever has to fix it, and grouping by class would split
                // them across issues that each look too rare to matter.
                $scope->setFingerprint(['fail-open', $operation]);
                $scope->setTag('fail_open_operation', $operation);

                $scope->setContext('fail_open', array_merge($context, [
                    'operation' => $operation,
                    'impact' => $impact,
                ]));

                // Error, not warning: the user's request succeeded, so this is
                // the only signal that anything went wrong at all. Anything
                // lower is filtered out before it reaches an alert rule.
                $scope->setLevel(Severity::error());

                \Sentry\captureException($exception);
            });
        } catch (Throwable) {
            // Reporting a degradation must never become the outage. With no DSN
            // configured the SDK is inert anyway, which keeps local runs and CI
            // quiet.
        }
    }
}
