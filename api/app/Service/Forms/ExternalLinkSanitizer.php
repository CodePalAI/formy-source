<?php

namespace App\Service\Forms;

/**
 * Decides whether a respondent-supplied value may be rendered as a clickable
 * link, and returns the exact destination if so.
 *
 * Everything this class inspects is untrusted: a `url` or `email` answer is
 * free text typed by whoever filled the form in. The surfaces that render it —
 * notification emails, submission copies sent to the respondent — are read by
 * the form owner, who has every reason to trust their own form. That makes a
 * submitted link a uniquely effective phishing carrier, so the rules here are
 * an allowlist rather than a blocklist.
 *
 * What gets rejected, and why:
 *
 * - **Any scheme other than http/https.** `filter_var($url, FILTER_VALIDATE_URL)`
 *   validates *shape*, not scheme, so it happily accepts `javascript:`,
 *   `data:`, `file:` and `vbscript:`. Escaping the value keeps it inside the
 *   `href` attribute but does nothing about what the browser does when the
 *   link is clicked.
 * - **Userinfo.** `https://formy.co.il@evil.com` reads as formy.co.il to a
 *   human and resolves to evil.com. There is no legitimate reason for a
 *   respondent to submit credentials in a URL, so the whole value is refused
 *   rather than quietly rewritten — the owner then sees the raw string and can
 *   judge it themselves.
 * - **Unicode control and format characters.** U+202E (RLO) and friends
 *   reorder the *label* independently of the destination, which is a display
 *   spoof even when the target is harmless.
 *
 * What is deliberately still allowed, because Formy is Hebrew-first:
 *
 * - **Non-ASCII URLs.** `FILTER_VALIDATE_URL` rejects every IRI, so
 *   `https://example.co.il/טופס-הרשמה` used to render as inert plain text for
 *   an Israeli respondent while the ASCII equivalent became a link. Hosts and
 *   paths may carry Hebrew (or any other script) here; only the structural
 *   rules above apply.
 * - **Scheme-less input.** People type `example.co.il`, not
 *   `https://example.co.il`. That is upgraded to https rather than dropped,
 *   but only when what precedes the first slash actually looks like a
 *   hostname — otherwise arbitrary prose would turn into a link.
 */
class ExternalLinkSanitizer
{
    /**
     * Long enough for any real link (browsers cap around 2000 characters), short
     * enough that a pathological value cannot bloat an email body.
     */
    public const MAX_URL_LENGTH = 2048;

    /** Local part + `@` + domain, per RFC 5321's 254-character ceiling. */
    public const MAX_EMAIL_LENGTH = 254;

    private const ALLOWED_SCHEMES = ['http', 'https'];

    /**
     * The canonical, safe form of a submitted URL, or null when it must not be
     * rendered as a link.
     *
     * The return value is the *actual destination*. Callers should use it as
     * both the href and the visible label: showing a different label than the
     * place the link goes is the spoof this class exists to prevent.
     */
    public function url(mixed $value): ?string
    {
        if (!is_scalar($value)) {
            return null;
        }

        $url = trim((string) $value);

        if ($url === '' || mb_strlen($url) > self::MAX_URL_LENGTH) {
            return null;
        }

        // Must come first. Every check below uses the `u` modifier, and
        // `preg_match` returns false — indistinguishable from "no match" in a
        // boolean test — when the subject is not valid UTF-8. Without this gate
        // a malformed byte sequence would sail past the control-character
        // check.
        if (!mb_check_encoding($url, 'UTF-8')) {
            return null;
        }

        // `\p{C}` covers C0/C1 controls, surrogates and — the reason this check
        // exists — the bidi format characters. `\p{Z}` covers every Unicode
        // space, including NBSP, which no valid URL contains unencoded.
        if (preg_match('/[\p{C}\p{Z}]/u', $url)) {
            return null;
        }

        if (!preg_match('#^[a-zA-Z][a-zA-Z0-9+.\-]*:#', $url)) {
            // No scheme. Only upgrade something that plausibly starts with a
            // host: a dotted label run with no path/query/userinfo delimiter
            // in front of it. `//evil.com` is intentionally not upgraded — a
            // protocol-relative reference has no meaning in an email.
            if (!preg_match('#^[^/?\#@:]+\.[^/?\#@:]+#u', $url)) {
                return null;
            }

            $url = 'https://' . $url;
        }

        $parts = $this->split($url);
        if ($parts === null) {
            return null;
        }

        if (!in_array($parts['scheme'], self::ALLOWED_SCHEMES, true)) {
            return null;
        }

        $authority = $this->parseAuthority($parts['authority']);
        if ($authority === null) {
            return null;
        }

        return $parts['scheme'] . '://' . $authority . $parts['path'] . $parts['query'] . $parts['fragment'];
    }

    /**
     * Splits an absolute URL into its components without using `parse_url()`.
     *
     * `parse_url()` is byte-oriented and does not merely reject non-ASCII
     * input — it rewrites it. Given `https://דוגמה.co.il` it returns a host in
     * which the trailing byte of every UTF-8 pair has been replaced by `_`, so
     * the "parsed" value is neither the input nor a valid host, and using it to
     * rebuild the href would emit a corrupted destination. Since only `http`
     * and `https` are accepted here, the grammar worth supporting is small
     * enough to match directly, and doing so keeps every byte the respondent
     * typed.
     *
     * @return array{scheme: string, authority: string, path: string, query: string, fragment: string}|null
     */
    private function split(string $url): ?array
    {
        $matched = preg_match(
            '#^(?<scheme>[a-zA-Z][a-zA-Z0-9+.\-]*)://(?<authority>[^/?\#]*)(?<path>[^?\#]*)(?:\?(?<query>[^\#]*))?(?:\#(?<fragment>.*))?$#u',
            $url,
            $m
        );

        if ($matched !== 1) {
            return null;
        }

        // A scheme without `//` (`javascript:alert(1)`, `mailto:a@b.c`) never
        // reaches here — the pattern requires an authority, and those forms
        // have none.
        return [
            'scheme' => strtolower($m['scheme']),
            'authority' => $m['authority'],
            'path' => $m['path'] ?? '',
            'query' => ($m['query'] ?? '') !== '' ? '?' . $m['query'] : '',
            'fragment' => ($m['fragment'] ?? '') !== '' ? '#' . $m['fragment'] : '',
        ];
    }

    /**
     * Validates and normalizes `host[:port]`, rejecting any userinfo.
     */
    private function parseAuthority(string $authority): ?string
    {
        if ($authority === '') {
            return null;
        }

        // Inside an authority, `@` can only be the userinfo delimiter, and
        // credentials in a link are the classic look-alike attack. An `@` later
        // in the path is untouched — it is not part of the authority.
        if (str_contains($authority, '@')) {
            return null;
        }

        $port = null;

        if (str_starts_with($authority, '[')) {
            $close = strpos($authority, ']');
            if ($close === false) {
                return null;
            }

            $host = substr($authority, 0, $close + 1);
            $remainder = substr($authority, $close + 1);

            if ($remainder !== '') {
                if (!str_starts_with($remainder, ':')) {
                    return null;
                }
                $port = substr($remainder, 1);
            }
        } else {
            $colon = strrpos($authority, ':');
            if ($colon === false) {
                $host = $authority;
            } else {
                $host = substr($authority, 0, $colon);
                $port = substr($authority, $colon + 1);
            }
        }

        if (!$this->isAcceptableHost($host)) {
            return null;
        }

        $result = $this->normalizeHost($host);

        if ($port !== null) {
            if (!preg_match('/^[0-9]{1,5}$/', $port)) {
                return null;
            }

            $portNumber = (int) $port;
            if ($portNumber < 1 || $portNumber > 65535) {
                return null;
            }

            $result .= ':' . $portNumber;
        }

        return $result;
    }

    /**
     * The canonical, safe form of a submitted email address, or null.
     *
     * Kept separate from `url()` because the failure modes differ: a mailto
     * target cannot carry a scheme, and the risk is header/parameter injection
     * (`victim@example.com?bcc=…`) rather than an unexpected scheme.
     */
    public function email(mixed $value): ?string
    {
        if (!is_scalar($value)) {
            return null;
        }

        $email = trim((string) $value);

        if ($email === '' || mb_strlen($email) > self::MAX_EMAIL_LENGTH) {
            return null;
        }

        if (!mb_check_encoding($email, 'UTF-8')) {
            return null;
        }

        if (preg_match('/[\p{C}\p{Z}]/u', $email)) {
            return null;
        }

        // `?` would turn the rest of the value into mailto parameters, letting a
        // respondent pre-fill a bcc or a body on a message the owner is about to
        // send. `filter_var` already rejects it; the explicit check documents
        // the intent and survives a future loosening of the validator.
        if (str_contains($email, '?') || str_contains($email, '&')) {
            return null;
        }

        if (!filter_var($email, FILTER_VALIDATE_EMAIL)) {
            return null;
        }

        return $email;
    }

    /**
     * Hostname rules, kept deliberately script-agnostic.
     *
     * Both the Unicode form (`דוגמה.co.il`) and its punycode encoding
     * (`xn--4dbrk0ce.co.il`) are accepted, because a respondent may paste
     * either and both resolve to the same place.
     */
    private function isAcceptableHost(string $host): bool
    {
        if ($host === '') {
            return false;
        }

        // Bracketed IPv6 literal, e.g. `[::1]`.
        if (str_starts_with($host, '[')) {
            if (!str_ends_with($host, ']')) {
                return false;
            }

            return filter_var(
                substr($host, 1, -1),
                FILTER_VALIDATE_IP,
                FILTER_FLAG_IPV6
            ) !== false;
        }

        // An empty label (`example..com`) or a leading/trailing separator is
        // never resolvable, and renders as a confusing near-miss of a real host.
        if (str_contains($host, '..')
            || str_starts_with($host, '.') || str_ends_with($host, '.')
            || str_starts_with($host, '-') || str_ends_with($host, '-')) {
            return false;
        }

        return (bool) preg_match('/^[\p{L}\p{N}][\p{L}\p{N}\-._]*$/u', $host);
    }

    /**
     * Hostnames are case-insensitive, so `ExAmPlE.com` and `example.com` are the
     * same destination. Normalizing removes a cheap way to make two identical
     * links look like different ones.
     */
    private function normalizeHost(string $host): string
    {
        return mb_strtolower($host, 'UTF-8');
    }
}
