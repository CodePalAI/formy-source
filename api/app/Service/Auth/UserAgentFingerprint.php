<?php

namespace App\Service\Auth;

use Illuminate\Support\Facades\Hash;

/**
 * Client fingerprint stored in the JWT `ua` claim.
 *
 * Historically the raw User-Agent string was bcrypt-hashed into the token and
 * compared verbatim on every request. That binding is too tight to survive
 * normal browser life: Chrome ships a new major version roughly every four
 * weeks, iOS/Android bump their platform version on every update, and each of
 * those rewrites the User-Agent string. The result was a forced logout on every
 * browser update.
 *
 * We now hash a *normalized* User-Agent with all version numbers stripped, so
 * "Chrome/131" and "Chrome/132" on the same machine produce the same
 * fingerprint while a different browser or platform still does not.
 */
class UserAgentFingerprint
{
    /**
     * Strip version-like tokens so browser/OS updates do not change the
     * fingerprint. "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) ...
     * Chrome/131.0.0.0 Safari/537.36" collapses to the product names alone.
     */
    public static function normalize(?string $userAgent): string
    {
        $userAgent = (string) $userAgent;

        // "Chrome/131.0.0.0" -> "Chrome"
        $userAgent = preg_replace('#/[0-9][0-9._]*#', '', $userAgent) ?? '';
        // Bare version tokens: "Mac OS X 10_15_7", "Android 14", "rv:109.0"
        $userAgent = preg_replace('#\b[0-9][0-9._]*\b#', '', $userAgent) ?? '';
        $userAgent = preg_replace('#:\s*#', ':', $userAgent) ?? '';
        $userAgent = preg_replace('#\s+#', ' ', $userAgent) ?? '';

        return trim($userAgent);
    }

    /**
     * Hash the fingerprint for storage in the token's `ua` claim.
     */
    public static function hash(?string $userAgent): string
    {
        return Hash::make(self::normalize($userAgent));
    }

    /**
     * Verify a request's User-Agent against a stored claim.
     *
     * Tokens minted before normalization landed hold a hash of the raw
     * User-Agent, so the raw value is accepted as a fallback. Without it every
     * signed-in user would be logged out the moment this code deploys.
     */
    public static function matches(?string $userAgent, mixed $claim): bool
    {
        if (! is_string($claim) || $claim === '') {
            // No fingerprint in the token: nothing to contradict.
            return true;
        }

        if (Hash::check(self::normalize($userAgent), $claim)) {
            return true;
        }

        return Hash::check((string) $userAgent, $claim);
    }
}
