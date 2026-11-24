<?php

namespace App\Service\OAuth;

use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Cookie;

/**
 * Ties a redirect-based OAuth flow to the browser that started it.
 *
 * The state in the provider's redirect is not a secret: whoever starts a flow
 * sees it, and can hand the finished callback URL (their own code, their own
 * state) to someone else. Without a second factor the victim's browser would
 * then complete the attacker's flow: a sign-in as the attacker (login CSRF), or
 * the attacker's Google account connected to the victim's workspace.
 *
 * So connect also sets an HttpOnly cookie holding a random nonce, one per
 * state, and the state's context keeps only the nonce's hash. The callback
 * goes on only when the browser sends that cookie back. The attacker cannot
 * set it in the victim's browser, and the cache never holds the nonce itself.
 *
 * The cookie is host-only on path "/": the API is reached under /api in
 * production (nginx strips the prefix before Laravel sees it) and at the root
 * in development, so no narrower path fits both. It lives as long as a flow
 * can, and the successful callback deletes it.
 */
final class OAuthBrowserBinding
{
    public const CONTEXT_KEY = 'browser_binding';
    private const COOKIE_PREFIX = 'formy_oauth_';
    private const COOKIE_MINUTES = 10;

    public function newNonce(): string
    {
        return bin2hex(random_bytes(32));
    }

    /** What the state's context keeps: the nonce's hash, never the nonce. */
    public function contextValue(string $nonce): string
    {
        return hash('sha256', $nonce);
    }

    public static function cookieName(string $stateToken): string
    {
        return self::COOKIE_PREFIX . $stateToken;
    }

    public function cookie(string $stateToken, string $nonce, Request $request): Cookie
    {
        return cookie(
            self::cookieName($stateToken),
            $nonce,
            self::COOKIE_MINUTES,
            '/',
            null,
            $request->isSecure(),
            true,
            false,
            'lax',
        );
    }

    public function forget(string $stateToken, Request $request): Cookie
    {
        return cookie(self::cookieName($stateToken), '', -2628000, '/', null, $request->isSecure(), true, false, 'lax');
    }

    /**
     * Whether this request comes from the browser that started the flow. A
     * context without a binding fails too: every flow connect starts has one.
     */
    public function matches(string $stateToken, array $context, Request $request): bool
    {
        $expected = $context[self::CONTEXT_KEY] ?? null;
        $nonce = $request->cookie(self::cookieName($stateToken));

        return is_string($expected) && $expected !== ''
            && is_string($nonce) && $nonce !== ''
            && hash_equals($expected, $this->contextValue($nonce));
    }
}
