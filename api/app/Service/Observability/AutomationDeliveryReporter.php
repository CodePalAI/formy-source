<?php

namespace App\Service\Observability;

use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\RequestException;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;
use Sentry\Severity;
use Sentry\State\Scope;
use Throwable;

/**
 * Reports a response that could not be delivered to an automation platform
 * (Make, n8n, Pabbly, Albato, Activepieces) as its own Sentry issue.
 *
 * That delivery is the first hop of every no-code workflow built on Formy,
 * including the monday.com guide's Make scenario. When it fails, the owner's
 * board, CRM or sheet stops filling while the response itself sits safely in
 * Formy. The owner gets an email and an error row in the integration history,
 * but Sentry used to see only the one "Integration failed" line every
 * integration type shares. A Make outage, an expired Make webhook and a revoked
 * Slack token were all the same issue, which made none of them actionable.
 *
 * Now each platform and failure kind (an HTTP status, a connection failure)
 * gets its own issue, tagged for filtering. The webhook URL is a bearer
 * capability and the payload holds respondents' answers, so neither leaves:
 * the event carries the host, the status and a short excerpt of the platform's
 * reply, and URLs in the failure message are cut down to their host.
 */
final class AutomationDeliveryReporter
{
    private const EXCERPT_LIMIT = 300;

    /**
     * @param  string  $platform  The integration id (`make`, `n8n`, ...).
     * @param  array<string, mixed>  $context  Identifiers only: never the
     *                                         webhook URL or the payload.
     */
    public static function report(Throwable $exception, string $platform, array $context = []): void
    {
        $failure = self::failureKind($exception);
        $details = array_filter([
            'platform' => $platform,
            'failure' => $failure,
            'status' => $exception instanceof RequestException ? $exception->response->status() : null,
            'reply' => self::replyExcerpt($exception),
            'reason' => self::redactUrls($exception->getMessage()),
        ], static fn ($value) => $value !== null && $value !== '');

        // A warning stays out of Sentry's log leg, so the capture below is the
        // only Sentry event for this failure, as AbstractIntegrationHandler
        // requires of an override.
        Log::warning('Automation delivery failed', array_merge($context, $details));

        try {
            \Sentry\withScope(function (Scope $scope) use ($platform, $failure, $context, $details): void {
                $scope->setFingerprint(['automation-delivery', $platform, $failure]);
                $scope->setTag('integration_platform', $platform);
                $scope->setTag('delivery_failure', $failure);
                $scope->setContext('automation_delivery', array_merge($context, $details));
                $scope->setLevel(Severity::error());

                // A fresh exception rather than the original: the transport's
                // message can quote the full webhook URL, and a chained cause
                // would carry it into the event regardless of the context above.
                \Sentry\captureException(new AutomationDeliveryFailed(sprintf(
                    '%s delivery failed (%s): %s',
                    Str::headline($platform),
                    $failure,
                    $details['reason'] ?? 'no reason given',
                )));
            });
        } catch (Throwable) {
            // Reporting a failed delivery must never fail the job that is
            // recording it. Without a DSN the SDK is inert anyway.
        }
    }

    /** A stable, low-cardinality name for what went wrong. */
    public static function failureKind(Throwable $exception): string
    {
        return match (true) {
            $exception instanceof RequestException => 'http_' . $exception->response->status(),
            $exception instanceof ConnectionException => 'connection',
            default => Str::snake(class_basename($exception)),
        };
    }

    /**
     * Every URL reduced to its scheme and host: no credentials before the
     * host, and no path, query or fragment after it.
     */
    public static function redactUrls(string $text): string
    {
        return (string) preg_replace('~\b(https?://)(?:[^/?#\s"\'<>@]*@)?([^/?#\s"\'<>]+)[^\s"\'<>]*~i', '$1$2/[redacted]', $text);
    }

    private static function replyExcerpt(Throwable $exception): ?string
    {
        if (! $exception instanceof RequestException) {
            return null;
        }

        $body = trim((string) $exception->response->body());

        return $body === '' ? null : Str::limit(self::redactUrls($body), self::EXCERPT_LIMIT);
    }
}
