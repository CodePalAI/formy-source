<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Illuminate\Routing\Exceptions\InvalidSignatureException;
use Illuminate\Routing\Middleware\ValidateSignature;

/**
 * Laravel's `signed` check, tolerant of a link whose query was re-encoded on
 * the way.
 *
 * Laravel signs the query as `http_build_query(..., PHP_QUERY_RFC3986)` writes
 * it, and then verifies against the raw QUERY_STRING byte for byte. Anything
 * between the mail and the API that re-encodes the query without changing a
 * single value therefore turns a valid link into a 403. That is exactly what
 * happens to every email-footer link: Vue Router normalises the landing URL
 * with `history.replaceState` before the page reads it, writing `%40` back as
 * `@`, so the page forwarded `email=a@b.co` for a link signed as
 * `email=a%40b.co`, and every unsubscribe and preferences link answered
 * "this link is no longer valid". Mail clients that rewrite links do the
 * same.
 *
 * The fallback re-encodes each parameter the way the signer did and checks the
 * signature again. It binds to exactly the same decoded names, values and
 * order, so a changed address or category still fails; only a difference in
 * how the same characters were escaped is forgiven. The strict check runs
 * first, so an untouched link never reaches the fallback.
 */
class ValidateCanonicalSignature extends ValidateSignature
{
    public function handle($request, Closure $next, ...$args)
    {
        try {
            return parent::handle($request, $next, ...$args);
        } catch (InvalidSignatureException $exception) {
            [$relative, $ignore] = $this->parseArguments($args);

            $raw = (string) $request->server->get('QUERY_STRING');
            $canonical = self::canonicalQueryString($raw);

            if ($canonical === $raw) {
                throw $exception;
            }

            $candidate = $request->duplicate();
            $candidate->server->set('QUERY_STRING', $canonical);

            if ($candidate->hasValidSignatureWhileIgnoring($ignore, ! $relative)) {
                return $next($request);
            }

            throw $exception;
        }
    }

    /**
     * The query string as the signer would have written it: each name and
     * value decoded once and re-encoded with RFC 3986 escaping, in the order
     * received.
     */
    public static function canonicalQueryString(string $query): string
    {
        if ($query === '') {
            return '';
        }

        return implode('&', array_map(static function (string $pair): string {
            [$name, $value] = array_pad(explode('=', $pair, 2), 2, null);
            $name = rawurlencode(urldecode((string) $name));

            return $value === null ? $name : $name.'='.rawurlencode(urldecode($value));
        }, explode('&', $query)));
    }
}
