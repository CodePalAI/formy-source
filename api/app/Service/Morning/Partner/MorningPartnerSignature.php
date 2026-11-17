<?php

namespace App\Service\Morning\Partner;

/**
 * Verifies the `X-Data-Signature` header of an approval callback.
 *
 * Morning signs the request body with HMAC-SHA256, keyed with Formy's
 * partner Authorization Code — the Base64 string exactly as Morning delivered
 * it, not its decoded `id:secret` — and sends the digest Base64-encoded. That
 * encoding was pinned by the live sandbox test on 2026-10-13 (see the
 * runbook's Evidence section); no other form is accepted.
 *
 * The HMAC runs over the raw request bytes. Re-serializing parsed JSON
 * changes the bytes and would break a genuine signature. Base64 is
 * case-sensitive, so the header is compared exactly as received.
 */
final class MorningPartnerSignature
{
    public const VALID = 'valid';
    public const MISSING = 'signature_missing';
    public const MALFORMED = 'signature_malformed';
    public const MISMATCH = 'signature_mismatch';

    public static function check(string $rawBody, ?string $header, string $code): string
    {
        if (!is_string($header) || trim($header) === '') {
            return self::MISSING;
        }

        $provided = trim($header);

        // Standard Base64 of a 32-byte digest: 43 characters and one "=".
        if (!preg_match('/\A[A-Za-z0-9+\/]{43}=\z/', $provided)) {
            return self::MALFORMED;
        }

        return hash_equals(base64_encode(hash_hmac('sha256', $rawBody, $code, true)), $provided)
            ? self::VALID
            : self::MISMATCH;
    }
}
