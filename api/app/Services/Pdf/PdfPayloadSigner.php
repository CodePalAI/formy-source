<?php

declare(strict_types=1);

namespace App\Services\Pdf;

use InvalidArgumentException;

/**
 * Formy PDF feature — signed payload utility (Phase 1 cryptographic seam).
 *
 * The PHP renderer mints a short-lived HMAC token that authorises the
 * Nuxt internal render route to (a) decode the form/submission identifiers
 * and (b) trust the request as coming from us. The same algorithm is
 * mirrored on the Nuxt side at `client/server/utils/pdfToken.ts` so any
 * change here MUST keep that file in sync.
 *
 * Payload contract:
 *   {
 *     "form_id": int,
 *     "submission_id": int|null,   // null for blank-form previews
 *     "kind": "submission" | "preview",
 *     "iat": int (unix seconds),
 *     "exp": int (unix seconds)
 *   }
 *
 * Wire format: `<base64url(json)>.<base64url(hmac_sha256(secret, json))>`
 *
 * Why HMAC + URL-encoded JSON instead of JWT?
 * - Zero new dependencies; consistent across PHP + TS.
 * - Payload is internal-only so explicit schema beats opaque JWT claims.
 * - One-shot, TTL-bound; nonce reuse is mitigated by the short TTL.
 */
final class PdfPayloadSigner
{
    public const KIND_SUBMISSION = 'submission';
    public const KIND_PREVIEW = 'preview';

    public function __construct(
        private readonly string $secret,
        private readonly int $ttlSeconds,
    ) {
        if ($secret === '') {
            throw new InvalidArgumentException('PDF signing secret must not be empty.');
        }
        if ($ttlSeconds <= 0) {
            throw new InvalidArgumentException('PDF token TTL must be positive.');
        }
    }

    public static function fromConfig(): self
    {
        return new self(
            secret: (string) config('pdf.signing_secret'),
            ttlSeconds: (int) config('pdf.token_ttl_seconds', 300),
        );
    }

    /**
     * Mint a token for a concrete submission render.
     */
    public function signSubmission(int $formId, int $submissionId, ?int $now = null): string
    {
        return $this->sign([
            'form_id' => $formId,
            'submission_id' => $submissionId,
            'kind' => self::KIND_SUBMISSION,
        ], $now);
    }

    /**
     * Mint a token for a blank-form preview render (no submission row yet).
     */
    public function signPreview(int $formId, ?int $now = null): string
    {
        return $this->sign([
            'form_id' => $formId,
            'submission_id' => null,
            'kind' => self::KIND_PREVIEW,
        ], $now);
    }

    /**
     * Verify a token + return the decoded payload.
     *
     * @return array{form_id:int,submission_id:?int,kind:string,iat:int,exp:int}
     *
     * @throws InvalidPdfTokenException When the token is malformed, the
     *         signature does not verify, or the token has expired.
     */
    public function verify(string $token, ?int $now = null): array
    {
        $now ??= time();

        $parts = explode('.', $token, 3);
        if (count($parts) !== 2) {
            throw new InvalidPdfTokenException('Token must have exactly one separator.');
        }
        [$encodedPayload, $encodedSignature] = $parts;

        $rawPayload = self::base64UrlDecode($encodedPayload);
        $rawSignature = self::base64UrlDecode($encodedSignature);
        if ($rawPayload === null || $rawSignature === null) {
            throw new InvalidPdfTokenException('Token contains invalid base64.');
        }

        $expectedSignature = hash_hmac('sha256', $rawPayload, $this->secret, true);
        if (! hash_equals($expectedSignature, $rawSignature)) {
            throw new InvalidPdfTokenException('Token signature does not verify.');
        }

        $decoded = json_decode($rawPayload, true);
        if (! is_array($decoded)) {
            throw new InvalidPdfTokenException('Token payload is not valid JSON.');
        }

        $required = ['form_id', 'submission_id', 'kind', 'iat', 'exp'];
        foreach ($required as $key) {
            if (! array_key_exists($key, $decoded)) {
                throw new InvalidPdfTokenException("Token payload missing key: $key.");
            }
        }

        if (! is_int($decoded['form_id']) || $decoded['form_id'] <= 0) {
            throw new InvalidPdfTokenException('Token form_id must be a positive integer.');
        }
        if ($decoded['submission_id'] !== null && (! is_int($decoded['submission_id']) || $decoded['submission_id'] <= 0)) {
            throw new InvalidPdfTokenException('Token submission_id must be null or a positive integer.');
        }
        if (! in_array($decoded['kind'], [self::KIND_SUBMISSION, self::KIND_PREVIEW], true)) {
            throw new InvalidPdfTokenException('Token kind is not recognised.');
        }
        if (! is_int($decoded['exp']) || ! is_int($decoded['iat'])) {
            throw new InvalidPdfTokenException('Token timestamps must be integers.');
        }
        if ($decoded['exp'] <= $now) {
            throw new InvalidPdfTokenException('Token has expired.');
        }
        if ($decoded['kind'] === self::KIND_SUBMISSION && $decoded['submission_id'] === null) {
            throw new InvalidPdfTokenException('Submission tokens must include a submission_id.');
        }

        return $decoded;
    }

    /**
     * @param array{form_id:int,submission_id:?int,kind:string} $claims
     */
    private function sign(array $claims, ?int $now): string
    {
        $now ??= time();
        $payload = $claims + [
            'iat' => $now,
            'exp' => $now + $this->ttlSeconds,
        ];
        $rawPayload = json_encode($payload, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
        if ($rawPayload === false) {
            throw new InvalidArgumentException('Failed to encode PDF token payload.');
        }
        $rawSignature = hash_hmac('sha256', $rawPayload, $this->secret, true);

        return self::base64UrlEncode($rawPayload).'.'.self::base64UrlEncode($rawSignature);
    }

    private static function base64UrlEncode(string $bytes): string
    {
        return rtrim(strtr(base64_encode($bytes), '+/', '-_'), '=');
    }

    private static function base64UrlDecode(string $value): ?string
    {
        if ($value === '' || preg_match('/^[A-Za-z0-9_-]+$/', $value) !== 1 || strlen($value) % 4 === 1) {
            return null;
        }

        $padded = strtr($value, '-_', '+/');
        $padding = strlen($padded) % 4;
        if ($padding > 0) {
            $padded .= str_repeat('=', 4 - $padding);
        }
        $decoded = base64_decode($padded, true);

        if ($decoded === false || ! hash_equals(self::base64UrlEncode($decoded), $value)) {
            return null;
        }

        return $decoded;
    }
}
