<?php

declare(strict_types=1);

namespace App\Services\BulkSend;

use InvalidArgumentException;

/**
 * Mints and verifies the link a bulk recipient uses to reach their copy of a
 * form they were asked to fill in.
 *
 * Modelled directly on {@see \App\Services\Signing\ParticipantTokenSigner},
 * and for the same reason: the recipient has no account, so this token is the
 * only credential in the feature. It therefore carries two independent
 * defences rather than one.
 *
 *  1. An **HMAC signature** over the payload, so forgeries and scanner traffic
 *     are rejected without a database round-trip.
 *  2. A **random nonce** whose SHA-256 is what the recipient row stores. The
 *     raw token exists exactly once, in the outbound email, so a database dump
 *     hands an attacker no usable links — and nulling the stored hash revokes
 *     an outstanding invite immediately.
 *
 * What this token deliberately does *not* do is authenticate the person. It
 * identifies a **seat in a batch**, not a human: whoever holds it can open the
 * form and submit answers, exactly as a forwarded public form link allows
 * today. Anything stronger belongs to the signer-identity layer, which the
 * form can additionally require.
 *
 * Wire format: `<base64url(json)>.<base64url(hmac_sha256(secret, json))>`
 *
 * Payload contract:
 *   { "rid": int, "bid": int, "nonce": string,
 *     "kind": "bulk_fill_invite", "iat": int, "exp": int }
 */
final class BulkInviteTokenSigner
{
    public const KIND = 'bulk_fill_invite';

    private const NONCE_BYTES = 32;

    public function __construct(
        private readonly string $secret,
        private readonly int $defaultTtlSeconds,
    ) {
        if ($secret === '') {
            throw new InvalidArgumentException('Bulk invite secret must not be empty.');
        }
        if ($defaultTtlSeconds <= 0) {
            throw new InvalidArgumentException('Bulk invite token TTL must be positive.');
        }
    }

    public static function fromConfig(): self
    {
        return new self(
            secret: (string) config('bulk_send.invite_secret'),
            defaultTtlSeconds: (int) config('bulk_send.invite_token_ttl_seconds', 2592000),
        );
    }

    /**
     * @return array{token:string,hash:string,expires_at:int}
     */
    public function mint(
        int $recipientId,
        int $bulkSendId,
        ?int $ttlSeconds = null,
        ?int $now = null,
    ): array {
        $now ??= time();
        $ttl = $ttlSeconds ?? $this->defaultTtlSeconds;

        if ($recipientId <= 0 || $bulkSendId <= 0) {
            throw new InvalidArgumentException('Recipient and bulk send ids must be positive.');
        }
        if ($ttl <= 0) {
            throw new InvalidArgumentException('Bulk invite token TTL must be positive.');
        }

        $expiresAt = $now + $ttl;
        $payload = [
            'rid' => $recipientId,
            'bid' => $bulkSendId,
            'nonce' => self::base64UrlEncode(random_bytes(self::NONCE_BYTES)),
            'kind' => self::KIND,
            'iat' => $now,
            'exp' => $expiresAt,
        ];

        $rawPayload = json_encode($payload, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
        if ($rawPayload === false) {
            throw new InvalidArgumentException('Failed to encode bulk invite token payload.');
        }

        $token = self::base64UrlEncode($rawPayload)
            . '.'
            . self::base64UrlEncode(hash_hmac('sha256', $rawPayload, $this->secret, true));

        return [
            'token' => $token,
            'hash' => self::hash($token),
            'expires_at' => $expiresAt,
        ];
    }

    /** The value persisted on the recipient row. Never store the raw token. */
    public static function hash(string $token): string
    {
        return hash('sha256', $token);
    }

    /**
     * Verify signature and expiry, returning the decoded payload.
     *
     * Passing this proves we minted the token and that it has not lapsed. It
     * does **not** prove the invite is still live — only the stored hash can,
     * because revocation happens in the database.
     *
     * @return array{rid:int,bid:int,nonce:string,kind:string,iat:int,exp:int}
     *
     * @throws InvalidBulkInviteTokenException
     */
    public function verify(string $token, ?int $now = null): array
    {
        $now ??= time();

        $parts = explode('.', $token, 3);
        if (count($parts) !== 2) {
            throw InvalidBulkInviteTokenException::malformed('Token must have exactly one separator.');
        }
        [$encodedPayload, $encodedSignature] = $parts;

        $rawPayload = self::base64UrlDecode($encodedPayload);
        $rawSignature = self::base64UrlDecode($encodedSignature);
        if ($rawPayload === null || $rawSignature === null) {
            throw InvalidBulkInviteTokenException::malformed('Token contains invalid base64.');
        }

        $expectedSignature = hash_hmac('sha256', $rawPayload, $this->secret, true);
        if (! hash_equals($expectedSignature, $rawSignature)) {
            throw InvalidBulkInviteTokenException::malformed('Token signature does not verify.');
        }

        $decoded = json_decode($rawPayload, true);
        if (! is_array($decoded)) {
            throw InvalidBulkInviteTokenException::malformed('Token payload is not valid JSON.');
        }

        foreach (['rid', 'bid', 'nonce', 'kind', 'iat', 'exp'] as $key) {
            if (! array_key_exists($key, $decoded)) {
                throw InvalidBulkInviteTokenException::malformed("Token payload missing key: $key.");
            }
        }
        if (! is_int($decoded['rid']) || $decoded['rid'] <= 0) {
            throw InvalidBulkInviteTokenException::malformed('Token rid must be a positive integer.');
        }
        if (! is_int($decoded['bid']) || $decoded['bid'] <= 0) {
            throw InvalidBulkInviteTokenException::malformed('Token bid must be a positive integer.');
        }
        if (! is_string($decoded['nonce']) || $decoded['nonce'] === '') {
            throw InvalidBulkInviteTokenException::malformed('Token nonce must be a non-empty string.');
        }
        if ($decoded['kind'] !== self::KIND) {
            throw InvalidBulkInviteTokenException::malformed('Token kind is not recognised.');
        }
        if (! is_int($decoded['exp']) || ! is_int($decoded['iat'])) {
            throw InvalidBulkInviteTokenException::malformed('Token timestamps must be integers.');
        }
        if ($decoded['exp'] <= $now) {
            throw InvalidBulkInviteTokenException::expired('Token has expired.');
        }

        return $decoded;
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
