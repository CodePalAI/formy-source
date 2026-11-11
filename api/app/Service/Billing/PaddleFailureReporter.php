<?php

namespace App\Service\Billing;

use Illuminate\Support\Facades\Log;
use Laravel\Paddle\Exceptions\PaddleException;
use Sentry\State\Scope;
use Throwable;

/**
 * Reports a *handled* Paddle API failure to Sentry.
 *
 * Nearly every Paddle call in this codebase is wrapped in a try/catch so that a
 * provider outage degrades gracefully instead of 500ing. The price of that is
 * silence: a caught PaddleException plus a Log::warning() produced nothing in
 * Sentry at all, because `config/sentry.php` enables `logs` only under
 * `breadcrumbs` — which attaches log lines to *other* events rather than
 * raising one.
 *
 * `config/logging.php` now carries a `sentry` channel in the default stack, but
 * it is deliberately scoped to `error` and above, so the `Log::warning()` below
 * still would not raise an issue on its own — and it carries none of the
 * fingerprinting this class exists to apply. Report handled Paddle failures
 * through here rather than relying on the log channel.
 *
 * That is not theoretical. The production API key expired on 2026-08-02 and
 * every Paddle call failed for the next nine days. The only reason anyone
 * noticed was the two paths that happened to throw uncaught; the billing portal
 * — the page a past_due customer needs in order to fix their card — failed
 * silently the entire time, as did invoice downloads and seat sync.
 */
class PaddleFailureReporter
{
    /**
     * Paddle error codes that mean "the credential itself is broken", i.e. every
     * Paddle call is failing right now, not just this one. These are escalated
     * to `fatal` and fingerprinted on their own so a total billing outage never
     * hides inside the noise of one endpoint misbehaving.
     *
     * @see https://developer.paddle.com/errors/shared/forbidden
     * @see https://developer.paddle.com/errors/shared/invalid_token
     */
    private const CREDENTIAL_ERROR_CODES = [
        'forbidden',
        'invalid_token',
        'authentication_malformed',
        'authentication_missing',
        'paddle_billing_not_enabled',
    ];

    /**
     * @param  string  $operation  Stable identifier for the call site, e.g.
     *                             `checkout.create_customer`. Used as the Sentry
     *                             fingerprint, so keep it stable across releases.
     * @param  array<string, mixed>  $context
     */
    public static function report(Throwable $exception, string $operation, array $context = []): void
    {
        $code = self::paddleErrorCode($exception);
        $credentialFailure = $code !== null && in_array($code, self::CREDENTIAL_ERROR_CODES, true);

        Log::warning('Paddle API call failed', array_merge($context, [
            'operation' => $operation,
            'paddle_error_code' => $code,
            'credential_failure' => $credentialFailure,
            'exception' => $exception::class,
            'message' => $exception->getMessage(),
        ]));

        try {
            \Sentry\withScope(function (Scope $scope) use ($exception, $operation, $context, $code, $credentialFailure): void {
                // A broken credential breaks *every* operation at once, so group
                // it by the code alone. Grouping by operation there would file
                // one issue per endpoint and bury the single real cause.
                $scope->setFingerprint($credentialFailure
                    ? ['paddle-credential-failure', $code]
                    : ['paddle-api-failure', $operation, $code ?? 'unknown']);

                $scope->setTag('paddle_operation', $operation);
                $scope->setTag('paddle_error_code', $code ?? 'unknown');
                $scope->setTag('paddle_credential_failure', $credentialFailure ? 'yes' : 'no');

                if ($credentialFailure) {
                    $scope->setLevel(\Sentry\Severity::fatal());
                }

                $scope->setContext('paddle', array_merge($context, [
                    'operation' => $operation,
                    'error_code' => $code,
                    // Paddle's own remediation hint, when it sends one.
                    'error_detail' => self::paddleErrorDetail($exception),
                ]));

                \Sentry\captureException($exception);
            });
        } catch (Throwable) {
            // Reporting must never turn a handled provider failure into a 500.
            // With no DSN configured the SDK is inert anyway, which keeps local
            // runs and CI quiet.
        }
    }

    /**
     * Paddle's machine-readable error code (`forbidden`, `not_found`, ...), when
     * the failure came back as a Paddle error body rather than, say, a timeout.
     */
    private static function paddleErrorCode(Throwable $exception): ?string
    {
        if (! $exception instanceof PaddleException) {
            return null;
        }

        $code = $exception->getError()['code'] ?? null;

        return is_string($code) && $code !== '' ? $code : null;
    }

    private static function paddleErrorDetail(Throwable $exception): ?string
    {
        if (! $exception instanceof PaddleException) {
            return null;
        }

        $detail = $exception->getError()['detail'] ?? null;

        return is_string($detail) && $detail !== '' ? $detail : null;
    }
}
