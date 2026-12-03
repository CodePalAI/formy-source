<?php

namespace App\Service\Observability;

use App\Service\Mcp\Http\McpRequestScope;
use App\Service\Mcp\Observability\McpPrivateExecution;
use App\Service\Mcp\Observability\McpPrivateExecutionFailure;
use App\Services\Messaging\Drivers\GreenApiProvider;
use Sentry\Breadcrumb;
use Sentry\Event;
use Sentry\EventHint;
use Sentry\Logs\Log;

/**
 * Strips outbound-request credentials out of anything on its way to Sentry.
 *
 * Most of this codebase authenticates outbound calls with a header, which
 * Sentry never records. GREEN-API does not: its token is a *path segment* of
 * every request URL
 * (`{host}/waInstance{id}/{method}/{token}`).
 *
 * Sentry's Laravel HTTP-client integration listens to the framework's own
 * `ResponseReceived` / `ConnectionFailed` events and records the URL itself, so
 * the redaction {@see GreenApiProvider} applies
 * to its own logs and audit rows does not reach it. Its `getPartialUri()` drops
 * the query string and userinfo but keeps the path — which is exactly where the
 * token is. Without this hook a live WhatsApp credential is written to Sentry
 * as a breadcrumb on every send, and as a span on sampled transactions, with no
 * exception required.
 *
 * Deliberately a targeted rewrite rather than a blanket URL scrub: leaving the
 * host and method visible is what makes the breadcrumb worth recording at all.
 */
class SentryUrlScrubber
{
    private const REDACTED = '[redacted]';

    /**
     * `/waInstance<digits>/<method>/<token>` — replace only the last segment.
     */
    private const GREEN_API_PATH = '#(/waInstance\d+/[^/?\s]+/)[^/?\s]+#i';

    /**
     * A Make (formerly Integromat) webhook: the path segment after the host is
     * the credential. Anyone holding it can post into the owner's scenario,
     * and the Make card delivers to one on every response, so every delivery
     * would otherwise leave it in an HTTP breadcrumb.
     */
    private const MAKE_HOOK_PATH = '~(https?://hook\.(?:[a-z0-9-]+\.)*(?:make|integromat)\.com/)[^/?\s#]+~i';

    /** Browser/API bearer links whose first path segment after the prefix is a credential. */
    private const CREDENTIAL_PATH = '~((?:https?://[^/\s?#]+)?/(?:api/)?(?:password/reset|pro-offer|pro-offers|email/verify|signing|annual-report|annual-report-signing|evidence/copies|bulk-invites|morning/partner/callback|cashcow/link-requests|cashcow/events|k|employee-portal)/)[^/?\s]+~i';

    public static function scrubUrl(?string $url): ?string
    {
        if (! is_string($url) || $url === '') {
            return $url;
        }

        $url = (string) preg_replace(self::GREEN_API_PATH, '$1'.self::REDACTED, $url);
        $url = (string) preg_replace(self::MAKE_HOOK_PATH, '$1'.self::REDACTED, $url);
        $url = (string) preg_replace(self::CREDENTIAL_PATH, '$1'.self::REDACTED, $url);

        return preg_replace_callback(
            '/\S+/',
            static fn (array $match): string => match (true) {
                McpRequestScope::endpointForUrl($match[0]) !== null => '[redacted-mcp-url]',
                self::isMetaWebhookUrl($match[0]) => substr($match[0], 0, strcspn($match[0], '?#')),
                default => $match[0],
            },
            $url,
        );
    }

    /**
     * Morning's approval callback carries a single-use token in its path and,
     * in its body, the API key Morning just created for a customer's business.
     */
    private static function isMorningPartnerCallbackUrl(string $url): bool
    {
        $path = parse_url($url, PHP_URL_PATH);

        return is_string($path)
            && preg_match('~^/(?:api/)?morning/partner/callback(?:/|$)~', rawurldecode($path)) === 1;
    }

    private static function isMetaWebhookUrl(string $url): bool
    {
        $path = parse_url($url, PHP_URL_PATH);

        return is_string($path)
            && in_array(rtrim(rawurldecode($path), '/'), ['/webhooks/meta/whatsapp', '/api/webhooks/meta/whatsapp'], true);
    }

    /**
     * Meta callback bodies contain private messages and verification uses a
     * query secret; Morning's approval callback body carries a live API key.
     * Neither request's body or query ever leaves for Sentry.
     */
    public static function scrubEvent(Event $event, ?EventHint $hint = null): ?Event
    {
        if (McpPrivateExecution::currentEvent() !== null
            || ($event->getTags()[McpPrivateExecution::SENTRY_TAG] ?? null) === '1'
            || ($hint?->exception !== null && McpPrivateExecutionFailure::eventFor($hint->exception) !== null)) {
            return null;
        }
        $exceptions = $event->getExceptions();
        if (count($exceptions) > 64) {
            return null;
        }
        foreach ($exceptions as $exception) {
            if ($exception->getType() === McpPrivateExecutionFailure::class) {
                return null;
            }
        }
        self::dropFrameVariables($event);

        $request = $event->getRequest();
        $url = $request['url'] ?? null;
        if (McpRequestScope::currentEndpoint() !== null || (is_string($url) && McpRequestScope::endpointForUrl($url) !== null)) {
            return null;
        }
        if (self::isJourneyUrl((string) $url)) {
            return null;
        }
        if (is_string($url) && ! self::isMetaWebhookUrl($url)) {
            $request['url'] = self::scrubUrl($url);
        }
        if ($request !== []) {
            $event->setRequest(self::scrubSecretHeaders(self::scrubRefererHeader($request)));
        }
        if (is_string($url) && (self::isMetaWebhookUrl($url) || self::isMorningPartnerCallbackUrl($url))) {
            $event->setRequest([
                'url' => self::scrubUrl($url),
                'method' => $request['method'] ?? null,
                'data' => self::REDACTED,
                'query_string' => self::REDACTED,
            ]);
        }

        return $event;
    }

    public static function scrubLog(Log $log): ?Log
    {
        return McpRequestScope::currentEndpoint() !== null || McpPrivateExecution::currentEvent() !== null ? null : $log;
    }

    /**
     * The SDK copies each frame's arguments into its `vars`: a respondent's
     * answers, an ID number, a signature data URL, an email or a password.
     * The runtime records no arguments (`zend.exception_ignore_args = On` in
     * docker/php-fpm-entrypoint); this keeps them out of Sentry wherever it
     * does. File, line and function stay.
     */
    private static function dropFrameVariables(Event $event): void
    {
        $stacktraces = [$event->getStacktrace()];
        foreach ($event->getExceptions() as $exception) {
            $stacktraces[] = $exception->getStacktrace();
        }

        foreach ($stacktraces as $stacktrace) {
            foreach ($stacktrace?->getFrames() ?? [] as $frame) {
                $frame->setVars([]);
            }
        }
    }

    /**
     * The request integration sends every header except a short PII list, and
     * the Referer is the page that made the call: a public form opened with
     * answers in its query string (a prefill or bulk-send link), or a signing
     * page whose path is its credential. Its origin and path say which page
     * failed; the query and fragment add nothing worth that.
     *
     * @param  array<string, mixed>  $request
     * @return array<string, mixed>
     */
    /**
     * Headers that are credentials of their own. Sentry strips Authorization
     * and cookies by itself; it does not know a guest's converter capability
     * opens a result as surely as a bearer token opens an account, or that the
     * device id is the key the guest's limits are counted under.
     */
    private const SECRET_HEADERS = ['x-formy-guest-capability', 'x-formy-guest-device'];

    private static function scrubSecretHeaders(array $request): array
    {
        if (! is_array($request['headers'] ?? null)) {
            return $request;
        }

        foreach (array_keys($request['headers']) as $name) {
            if (in_array(strtolower((string) $name), self::SECRET_HEADERS, true)) {
                $request['headers'][$name] = [self::REDACTED];
            }
        }

        return $request;
    }

    private static function scrubRefererHeader(array $request): array
    {
        if (! is_array($request['headers'] ?? null)) {
            return $request;
        }

        foreach ($request['headers'] as $name => $values) {
            if (strtolower((string) $name) !== 'referer') {
                continue;
            }

            $request['headers'][$name] = array_map(
                static fn ($value) => is_string($value)
                    ? self::scrubUrl(substr($value, 0, strcspn($value, '?#')))
                    : self::REDACTED,
                is_array($values) ? $values : [$values],
            );
        }

        return $request;
    }

    /** Breadcrumb hook: `Sentry\Breadcrumb` carries the URL in its metadata. */
    public static function scrubBreadcrumb(Breadcrumb $breadcrumb): ?Breadcrumb
    {
        if (McpRequestScope::currentEndpoint() !== null || McpPrivateExecution::currentEvent() !== null) {
            return null;
        }

        $url = $breadcrumb->getMetadata()['url'] ?? null;

        if (! is_string($url)) {
            return $breadcrumb;
        }

        $scrubbed = self::scrubUrl($url);

        return $scrubbed === $url ? $breadcrumb : $breadcrumb->withMetadata('url', $scrubbed);
    }

    /**
     * Transaction hook: the same URL rides along as span data and, for HTTP
     * spans, as the span description.
     */
    public static function scrubTransaction(Event $transaction): ?Event
    {
        if (self::scrubEvent($transaction) === null) {
            return null;
        }
        $spans = $transaction->getSpans();

        if ($spans === []) {
            return $transaction;
        }

        foreach ($spans as $span) {
            $data = $span->getData();

            if (isset($data['url']) && is_string($data['url'])) {
                $data['url'] = self::scrubUrl($data['url']);
                $span->setData($data);
            }

            $description = $span->getDescription();

            if (is_string($description)) {
                $span->setDescription(self::scrubUrl($description));
            }
        }

        $transaction->setSpans($spans);

        return $transaction;
    }

    private static function isJourneyUrl(string $url): bool
    {
        return preg_match('~^/(?:api/)?(?:journey(?:/|$)|admin/users/[^/]+/journey(?:/|$))~', (string) parse_url($url, PHP_URL_PATH)) === 1;
    }
}
