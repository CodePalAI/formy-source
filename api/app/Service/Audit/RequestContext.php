<?php

namespace App\Service\Audit;

use Illuminate\Http\Request;
use Illuminate\Support\Str;

/**
 * Everything about *where* an event happened, pulled out of the current
 * request once so the writers never have to think about it.
 *
 * This is deliberately a value object rather than inline code in the logger:
 * the parts that are easy to get subtly wrong — URL redaction, user-agent
 * classification, the visitor id — are then testable on their own, and a
 * caller outside an HTTP request (a queue worker, a console command) gets an
 * empty context rather than a fatal.
 */
class RequestContext
{
    private function __construct(
        public readonly ?string $ip = null,
        public readonly ?string $userAgent = null,
        public readonly ?string $url = null,
        public readonly ?string $route = null,
        public readonly ?string $method = null,
        public readonly ?string $referrer = null,
        public readonly ?string $sessionId = null,
        public readonly ?string $country = null,
        public readonly ?string $device = null,
        public readonly ?string $browser = null,
        public readonly ?string $platform = null,
    ) {
    }

    /** Console commands and queue jobs have no request; they get nothing. */
    public static function empty(): self
    {
        return new self();
    }

    public static function fromRequest(?Request $request = null): self
    {
        if (!$request instanceof Request) {
            $candidate = request();
            $request = $candidate instanceof Request ? $candidate : null;
        }

        if (!$request instanceof Request) {
            return self::empty();
        }

        $agent = (string) $request->userAgent();

        return new self(
            ip: $request->ip(),
            userAgent: $agent === '' ? null : Str::limit($agent, 512, ''),
            url: self::redactUrl($request->fullUrl()),
            route: Str::limit((string) ($request->route()?->getName() ?: $request->path()), 160, ''),
            method: $request->method(),
            referrer: self::redactUrl($request->headers->get('referer')),
            sessionId: self::visitorId($request),
            country: self::country($request),
            device: self::device($agent),
            browser: self::browser($agent),
            platform: self::platform($agent),
        );
    }

    /**
     * Strip credentials out of a URL before it is stored.
     *
     * Signed links, password-reset tokens and OAuth codes all end up in URLs,
     * and an audit log is a table many people can read for a long time — the
     * last place a live credential should come to rest.
     *
     * Two shapes have to be handled, and only handling the first is the easy
     * mistake: a token in the *query string* (`?token=…`), and a token that is
     * itself a *path segment* (`/password/reset/<token>`). This app does both,
     * and the path form is the more dangerous one — the visitor is on that page
     * precisely while the token is still live. The key or segment is kept with
     * its value replaced, so the row still records that a token was present
     * rather than pretending the link was clean.
     *
     * Fragments are dropped outright: they never reach the server on a normal
     * request, so anything in one arrived via the client beacon, and some
     * OAuth flows return tokens there.
     */
    public static function redactUrl(?string $url): ?string
    {
        $raw = trim((string) $url);
        if ($raw === '') {
            return null;
        }

        $limit = (int) config('audit.limits.url_chars', 2048);
        $parts = parse_url($raw);

        if ($parts === false) {
            return Str::limit($raw, $limit, '');
        }

        $path = self::redactPath($parts['path'] ?? '');
        $query = [];
        $hasQuery = isset($parts['query']);

        if ($hasQuery) {
            parse_str((string) $parts['query'], $query);
            $redactKeys = array_map(
                'strtolower',
                (array) config('audit.tracking.redact_query_keys', []),
            );
            $publicForm = self::isPublicFormPath($parts['path'] ?? '');

            foreach ($query as $key => $value) {
                if (in_array(strtolower((string) $key), $redactKeys, true)
                    || ($publicForm && preg_match(self::KEPT_PUBLIC_FORM_QUERY_KEY, (string) $key) !== 1)) {
                    $query[$key] = '[redacted]';
                }
            }
        }

        $rebuilt = isset($parts['scheme']) ? $parts['scheme'] . '://' : '';
        $rebuilt .= $parts['host'] ?? '';
        $rebuilt .= isset($parts['port']) ? ':' . $parts['port'] : '';
        $rebuilt .= $path;
        $rebuilt .= $query === [] ? '' : '?' . http_build_query($query);

        return Str::limit($rebuilt, $limit, '');
    }

    /**
     * A public form page (`/forms/<slug>`) takes its answers in the query
     * string: a prefill or bulk-send link carries them there, and so does a
     * submit pressed before the page hydrated. That page is the referrer of the
     * respondent's submission, so `submission.created` would otherwise keep the
     * answers in a row that outlives the submission. Only the campaign and
     * routing keys the browser's Sentry scrub also keeps survive.
     */
    private const KEPT_PUBLIC_FORM_QUERY_KEY = '/^(?:utm_[a-z_]+|ref|template|embed|iframe)$/i';

    private static function isPublicFormPath(string $path): bool
    {
        return preg_match('~^(?:/api)?/forms/[A-Za-z0-9_-]+/?$~', $path) === 1;
    }

    /**
     * Replace the secret-bearing segment of a path with a placeholder.
     *
     * Matched on the prefix rather than on the shape of the value, because a
     * reset token and a blog slug are both just opaque strings — only the route
     * says which one is a credential.
     */
    private static function redactPath(string $path): string
    {
        if ($path === '') {
            return '';
        }

        // The browser router serves a differently cased credential link as the
        // same page, so the prefix is compared case-insensitively; the path's
        // own spelling is kept in the output. ASCII folding keeps byte offsets
        // identical between the two strings.
        $lowered = strtolower($path);

        foreach ((array) config('audit.tracking.redact_path_prefixes', []) as $prefix) {
            $prefix = '/' . trim(strtolower((string) $prefix), '/') . '/';
            $matchedLength = Str::startsWith($lowered, $prefix)
                ? strlen($prefix)
                : (Str::startsWith($lowered, '/api' . $prefix) ? strlen('/api' . $prefix) : 0);

            if ($matchedLength === 0) {
                continue;
            }

            // Only the segment immediately after the prefix is the secret;
            // anything deeper is ordinary routing and is worth keeping.
            $rest = substr($path, $matchedLength);
            $tail = str_contains($rest, '/') ? substr($rest, strpos($rest, '/')) : '';

            return substr($path, 0, $matchedLength) . '[redacted]' . $tail;
        }

        return $path;
    }

    /**
     * The searchable term inside a URL, read with the query keys the app
     * actually searches with. Lifted onto its own column so "what are people
     * looking for" is an indexed question rather than a LIKE over free text.
     */
    public static function searchQuery(?string $url): ?string
    {
        $query = parse_url((string) $url, PHP_URL_QUERY);
        if (!is_string($query) || $query === '') {
            return null;
        }

        parse_str($query, $params);
        $keys = (array) config('audit.tracking.search_keys', ['q']);

        foreach ($keys as $key) {
            $value = $params[$key] ?? null;
            if (is_string($value) && trim($value) !== '') {
                return Str::limit(trim($value), 255, '');
            }
        }

        return null;
    }

    /**
     * The browser's stable id, sent by the client beacon and echoed on every
     * request that carries it. Without it a guest's steps are a pile of
     * unrelated rows sharing an IP, which behind a NAT is worthless.
     *
     * Header first, cookie second. Only a value shaped like one we generated
     * is trusted — anything else is dropped rather than stored, since this
     * string is arbitrary client input that ends up in an operator's filter.
     */
    public static function visitorId(Request $request): ?string
    {
        $candidate = $request->headers->get('X-Formy-Visitor')
            ?: $request->cookie('formy_visitor');

        if (!is_string($candidate)) {
            return null;
        }

        $candidate = trim($candidate);

        return preg_match('/^[A-Za-z0-9_-]{8,64}$/', $candidate) === 1 ? $candidate : null;
    }

    /**
     * Two-letter country, when the edge tells us. CloudFront and Cloudflare
     * both put it on a header; we never geo-resolve the IP ourselves.
     */
    public static function country(Request $request): ?string
    {
        foreach (['CloudFront-Viewer-Country', 'CF-IPCountry', 'X-Vercel-IP-Country'] as $header) {
            $value = strtoupper(trim((string) $request->headers->get($header)));
            if ($value !== 'XX' && preg_match('/^[A-Z]{2}$/', $value) === 1) {
                return $value;
            }
        }

        return null;
    }

    /**
     * Bot / tablet / mobile / desktop, in that order of precedence.
     *
     * Deliberately a short regex rather than a user-agent database: the answer
     * only has to be good enough to filter a table by, and a dependency that
     * needs updating to stay accurate is a worse trade than a coarse label
     * that never rots. Bots are tested first because a crawler's UA also
     * matches the mobile patterns often enough to matter.
     */
    public static function device(?string $agent): ?string
    {
        $ua = trim((string) $agent);
        if ($ua === '') {
            return null;
        }

        if (preg_match('/bot|crawler|spider|crawling|slurp|facebookexternalhit|preview|monitor|curl|wget|python-requests|headless/i', $ua)) {
            return 'bot';
        }

        if (preg_match('/iPad|Tablet|PlayBook|Silk|Android(?!.*Mobile)/i', $ua)) {
            return 'tablet';
        }

        if (preg_match('/Mobile|iPhone|iPod|Android|BlackBerry|IEMobile|Opera Mini/i', $ua)) {
            return 'mobile';
        }

        return 'desktop';
    }

    /**
     * Order matters: Edge and Opera both claim to be Chrome, and Chrome claims
     * to be Safari, so the most specific brand is tested first or every
     * browser on earth reads as Safari.
     */
    public static function browser(?string $agent): ?string
    {
        $ua = trim((string) $agent);
        if ($ua === '') {
            return null;
        }

        return match (true) {
            (bool) preg_match('/Edg[eiA]?\//i', $ua) => 'Edge',
            (bool) preg_match('/OPR\/|Opera/i', $ua) => 'Opera',
            (bool) preg_match('/SamsungBrowser/i', $ua) => 'Samsung Internet',
            (bool) preg_match('/Firefox\/|FxiOS/i', $ua) => 'Firefox',
            (bool) preg_match('/Chrome\/|CriOS/i', $ua) => 'Chrome',
            (bool) preg_match('/Safari\//i', $ua) => 'Safari',
            default => null,
        };
    }

    public static function platform(?string $agent): ?string
    {
        $ua = trim((string) $agent);
        if ($ua === '') {
            return null;
        }

        return match (true) {
            (bool) preg_match('/Windows NT/i', $ua) => 'Windows',
            (bool) preg_match('/iPhone|iPad|iPod/i', $ua) => 'iOS',
            (bool) preg_match('/Mac OS X|Macintosh/i', $ua) => 'macOS',
            (bool) preg_match('/Android/i', $ua) => 'Android',
            (bool) preg_match('/CrOS/i', $ua) => 'ChromeOS',
            (bool) preg_match('/Linux/i', $ua) => 'Linux',
            default => null,
        };
    }
}
