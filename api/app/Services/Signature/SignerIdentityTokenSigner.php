<?php

declare(strict_types=1);

namespace App\Services\Signature;

use InvalidArgumentException;

/**
 * Mints and verifies the short-lived HMAC token that proves a signer's email
 * was verified via the one-time-code flow.
 *
 * The token binds the verification to a concrete form + normalised email, so a
 * token issued for one form/email cannot be replayed for another. The store
 * job trusts this token (not the client's "verified" claim) before recording
 * the identity into the secure-signature evidence bundle.
 *
 * Wire format mirrors {@see \App\Services\Pdf\PdfPayloadSigner}:
 *   `<base64url(json)>.<base64url(hmac_sha256(secret, json))>`
 *
 * Payload contract:
 *   { "form_id": int, "email": string (normalised), "kind": "signer_identity",
 *     "iat": int, "exp": int }
 */
final class SignerIdentityTokenSigner
{
    public const KIND = 'signer_identity';

    public function __construct(
        private readonly string $secret,
        private readonly int $ttlSeconds,
    ) {
        if ($secret === '') {
            throw new InvalidArgumentException('Signer identity signing secret must not be empty.');
        }
        if ($ttlSeconds <= 0) {
            throw new InvalidArgumentException('Signer identity token TTL must be positive.');
        }
    }

    public static function fromConfig(): self
    {
        return new self(
            secret: (string) config('signature.identity_signing_secret'),
            ttlSeconds: (int) config('signature.identity_token_ttl_seconds', 1800),
        );
    }

    /**
     * Normalise an email for binding/comparison: trimmed + lowercased. Keeps
     * token issuance and verification using an identical canonical form.
     */
    public static function normalizeEmail(string $email): string
    {
        return strtolower(trim($email));
    }

    /**
     * Mint a token attesting that $email was verified for form $formId.
     */
    public function sign(int $formId, string $email, ?int $now = null): string
    {
        $now ??= time();
        $payload = [
            'form_id' => $formId,
            'email' => self::normalizeEmail($email),
            'kind' => self::KIND,
            'iat' => $now,
            'exp' => $now + $this->ttlSeconds,
        ];
        $rawPayload = json_encode($payload, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
        if ($rawPayload === false) {
            throw new InvalidArgumentException('Failed to encode signer identity token payload.');
        }
        $rawSignature = hash_hmac('sha256', $rawPayload, $this->secret, true);

        return self::base64UrlEncode($rawPayload) . '.' . self::base64UrlEncode($rawSignature);
    }

    /**
     * Verify a token and return its decoded payload.
     *
     * @return array{form_id:int,email:string,kind:string,iat:int,exp:int}
     *
     * @throws InvalidSignerIdentityTokenException
     */
    public function verify(string $token, ?int $now = null): array
    {
        $now ??= time();

        $parts = explode('.', $token, 3);
        if (count($parts) !== 2) {
            throw new InvalidSignerIdentityTokenException('Token must have exactly one separator.');
        }
        [$encodedPayload, $encodedSignature] = $parts;

        $rawPayload = self::base64UrlDecode($encodedPayload);
        $rawSignature = self::base64UrlDecode($encodedSignature);
        if ($rawPayload === null || $rawSignature === null) {
            throw new InvalidSignerIdentityTokenException('Token contains invalid base64.');
        }

        $expectedSignature = hash_hmac('sha256', $rawPayload, $this->secret, true);
        if (! hash_equals($expectedSignature, $rawSignature)) {
            throw new InvalidSignerIdentityTokenException('Token signature does not verify.');
        }

        $decoded = json_decode($rawPayload, true);
        if (! is_array($decoded)) {
            throw new InvalidSignerIdentityTokenException('Token payload is not valid JSON.');
        }

        foreach (['form_id', 'email', 'kind', 'iat', 'exp'] as $key) {
            if (! array_key_exists($key, $decoded)) {
                throw new InvalidSignerIdentityTokenException("Token payload missing key: $key.");
            }
        }
        if (! is_int($decoded['form_id']) || $decoded['form_id'] <= 0) {
            throw new InvalidSignerIdentityTokenException('Token form_id must be a positive integer.');
        }
        if (! is_string($decoded['email']) || $decoded['email'] === '') {
            throw new InvalidSignerIdentityTokenException('Token email must be a non-empty string.');
        }
        if ($decoded['kind'] !== self::KIND) {
            throw new InvalidSignerIdentityTokenException('Token kind is not recognised.');
        }
        if (! is_int($decoded['exp']) || ! is_int($decoded['iat'])) {
            throw new InvalidSignerIdentityTokenException('Token timestamps must be integers.');
        }
        if ($decoded['exp'] <= $now) {
            throw new InvalidSignerIdentityTokenException('Token has expired.');
        }

        return $decoded;
    }

    /**
     * Verify a token AND assert it was issued for the given form + email.
     * Returns the normalised, verified email on success.
     *
     * @throws InvalidSignerIdentityTokenException
     */
    public function verifyFor(string $token, int $formId, string $email, ?int $now = null): string
    {
        $payload = $this->verify($token, $now);
        if ($payload['form_id'] !== $formId) {
            throw new InvalidSignerIdentityTokenException('Token was issued for a different form.');
        }
        if (! hash_equals($payload['email'], self::normalizeEmail($email))) {
            throw new InvalidSignerIdentityTokenException('Token was issued for a different email.');
        }

        return $payload['email'];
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
