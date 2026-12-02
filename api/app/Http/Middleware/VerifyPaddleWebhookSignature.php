<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Log;
use Laravel\Paddle\Http\Middleware\VerifyWebhookSignature;
use Sentry\Severity;
use Sentry\State\Scope;
use Symfony\Component\HttpKernel\Exception\AccessDeniedHttpException;
use Throwable;

/**
 * Cashier's signature check, made observable and fail-closed.
 *
 * Two problems with using Laravel\Paddle\Http\Middleware\VerifyWebhookSignature
 * directly, both of which we hit for real:
 *
 * 1. A rejection throws AccessDeniedHttpException, which Laravel treats as
 *    non-reportable (it extends HttpException). Paddle sees a 403, we see
 *    nothing. If the webhook secret ever drifted from the destination's, every
 *    Paddle webhook would be silently dropped and subscription state would rot
 *    with no alert — the same class of blind failure that let an expired API
 *    key break billing for nine days.
 *
 * 2. `Invalid webhook signature.` is returned for four very different causes:
 *    a missing header, a malformed header, a timestamp outside the replay
 *    window, and an actual hash mismatch. Only the last one means "wrong
 *    secret". Without separating them you cannot tell a misconfiguration from
 *    ordinary latency, which is exactly the ambiguity that made a failed
 *    Paddle simulation impossible to diagnose from the response alone.
 *
 * It also closes a fail-open: Cashier registers signature verification only
 * when `cashier.webhook_secret` is non-empty, so an unset secret silently turns
 * this route into an unauthenticated way to forge subscription and transaction
 * events. We always register, and refuse the request if the secret is missing.
 */
class VerifyPaddleWebhookSignature extends VerifyWebhookSignature
{
    /** Paddle's event names, e.g. "subscription.updated". */
    private const EVENT_TYPE = '/^[a-z_.]{1,64}$/D';

    /** Paddle's notification ids, e.g. "ntf_01h8..." (a lower-case ULID). */
    private const NOTIFICATION_ID = '/^ntf_[a-z0-9]{1,64}$/D';

    public function handle(Request $request, Closure $next)
    {
        $secret = (string) config('cashier.webhook_secret');

        if ($secret === '') {
            // The test suite drives this route directly with unsigned payloads,
            // so keep that path open. Anywhere else a missing secret is a
            // critical misconfiguration, not a reason to trust the caller.
            if (app()->environment('testing')) {
                return $next($request);
            }

            $this->reportRejection('secret_missing', $request);

            throw new AccessDeniedHttpException('Invalid webhook signature.');
        }

        $signature = $request->header(self::SIGNATURE_HEADER);

        // Verify here rather than delegating to parent::handle() so that a
        // 403 thrown further down the stack by the controller can never be
        // misattributed to a signature failure.
        if ($this->isInvalidSignature($request, $signature)) {
            $this->reportRejection($this->diagnose($signature), $request);

            throw new AccessDeniedHttpException('Invalid webhook signature.');
        }

        return $next($request);
    }

    /**
     * Work out which of the four rejection causes actually fired.
     *
     * Mirrors the order of checks in the parent's isInvalidSignature() so the
     * reason we report is the reason it rejected.
     */
    private function diagnose(?string $signature): string
    {
        if (empty($signature)) {
            return 'header_missing';
        }

        [$timestamp, $hashes] = $this->parseSignature($signature);

        if ($timestamp <= 0 || $hashes === []) {
            return 'header_malformed';
        }

        if ($this->maximumVariance > 0 && time() > $timestamp + $this->maximumVariance) {
            return 'timestamp_expired';
        }

        return 'hash_mismatch';
    }

    /**
     * Raise the rejection in Sentry.
     *
     * Never records the secret, the expected hash, or the received hashes —
     * only the shape of the failure and how stale the signature was.
     */
    private function reportRejection(string $reason, Request $request): void
    {
        $signature = $request->header(self::SIGNATURE_HEADER);
        $age = null;

        if (! empty($signature)) {
            [$timestamp] = $this->parseSignature($signature);
            if ($timestamp > 0) {
                $age = time() - $timestamp;
            }
        }

        $context = [
            'reason' => $reason,
            // Paddle re-signs every delivery attempt, so a large age points at
            // latency or clock skew rather than a replay.
            'signature_age_seconds' => $age,
            'maximum_variance_seconds' => $this->maximumVariance,
            // Whoever posts here, signed or not, writes these two fields. Only
            // values shaped like Paddle's own are logged as they came; a line
            // break in one would write a log line of the sender's choosing.
            'event_type' => self::loggable($request->input('event_type'), self::EVENT_TYPE),
            'notification_id' => self::loggable($request->input('notification_id'), self::NOTIFICATION_ID),
            'secret_configured' => config('cashier.webhook_secret') !== null
                && config('cashier.webhook_secret') !== '',
        ];

        Log::warning('Paddle webhook signature rejected', $context);

        try {
            \Sentry\withScope(function (Scope $scope) use ($reason, $context): void {
                // One issue per cause. A burst of stale timestamps must not
                // collapse into the same issue as a wrong secret, because the
                // remedies are completely different.
                $scope->setFingerprint(['paddle-webhook-signature', $reason]);
                $scope->setTag('paddle_webhook_signature_reason', $reason);
                // Deliberately not named *_secret / *_key / *_token: Sentry's
                // server-side scrubber nulls an entire context whose name looks
                // like a credential, which would silently empty this payload.
                $scope->setContext('paddle_webhook', $context);
                $scope->setLevel($this->severityFor($reason));

                \Sentry\captureMessage($this->messageFor($reason));
            });
        } catch (Throwable) {
            // Reporting a rejection must never turn a 403 into a 500.
        }
    }

    /**
     * The value itself when it has the expected shape, otherwise only what it
     * was: its type and, for a string or a list, its length.
     *
     * @return string|array{type: string, length?: int}|null
     */
    private static function loggable(mixed $value, string $pattern): string|array|null
    {
        if ($value === null) {
            return null;
        }
        if (is_string($value) && preg_match($pattern, $value) === 1) {
            return $value;
        }

        return array_filter([
            'type' => get_debug_type($value),
            'length' => match (true) {
                is_string($value) => strlen($value),
                is_array($value) => count($value),
                default => null,
            },
        ], static fn ($part) => $part !== null);
    }

    private function severityFor(string $reason): Severity
    {
        return match ($reason) {
            // Every Paddle webhook is being dropped. Billing state is drifting.
            'hash_mismatch', 'secret_missing' => Severity::fatal(),
            // Genuine Paddle traffic arriving too late to verify.
            'timestamp_expired' => Severity::error(),
            // Almost always an unrelated scanner rather than Paddle.
            default => Severity::warning(),
        };
    }

    private function messageFor(string $reason): string
    {
        return match ($reason) {
            'hash_mismatch' => 'Paddle webhook signature mismatch — the webhook secret does not match the Paddle destination, so every webhook is being dropped',
            'secret_missing' => 'Paddle webhook secret is not configured — webhooks cannot be verified and are being refused',
            'timestamp_expired' => 'Paddle webhook rejected as stale — signature older than the allowed variance, check latency and clock skew',
            'header_malformed' => 'Paddle webhook rejected — malformed Paddle-Signature header',
            default => 'Paddle webhook rejected — no Paddle-Signature header',
        };
    }
}
