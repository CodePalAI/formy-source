<?php

namespace App\Service\CashCow;

use App\Models\CashCow\CashCowStore;
use InvalidArgumentException;
use SensitiveParameter;

/**
 * The settings page's credential: proof that this browser opened Formy from
 * inside one store's CashCow admin.
 *
 * Minted when a fresh signed_request is exchanged, sent back by the page in
 * `X-Formy-CashCow-Session`. It is deliberately not a cookie — CashCow frames
 * the page from another site, where browsers block cookies — and not a Formy
 * user token: it authorises CashCow-scoped actions for one store and nothing
 * else.
 *
 * Wire format, as {@see \App\Services\BulkSend\BulkInviteTokenSigner}:
 * `<base64url(json)>.<base64url(hmac_sha256(secret, json))>`, payload
 * `{ "sid": int, "ver": int, "kind": "cashcow_store_session", "iat": int, "exp": int, "nonce": string }`.
 * `ver` must equal the store's `session_version`; disconnecting bumps it, which
 * retires every session minted before.
 */
final class CashCowSessionTokens
{
    public const KIND = 'cashcow_store_session';

    public const HEADER = 'X-Formy-CashCow-Session';

    public function __construct(
        #[SensitiveParameter] private readonly string $secret,
        private readonly int $ttlSeconds,
    ) {
        if ($secret === '') {
            throw new InvalidArgumentException('CashCow session secret must not be empty.');
        }
    }

    public static function fromConfig(): self
    {
        return new self(
            secret: (string) config('cashcow.session.secret'),
            ttlSeconds: max(300, (int) config('cashcow.session.ttl_seconds', 28800)),
        );
    }

    /** @return array{token: string, expires_at: int} */
    public function mint(CashCowStore $store, ?int $now = null): array
    {
        $now ??= now()->getTimestamp();
        $expiresAt = $now + $this->ttlSeconds;

        $payload = json_encode([
            'sid' => (int) $store->id,
            'ver' => (int) $store->session_version,
            'kind' => self::KIND,
            'iat' => $now,
            'exp' => $expiresAt,
            'nonce' => self::encode(random_bytes(12)),
        ], JSON_UNESCAPED_SLASHES);

        return [
            'token' => self::encode((string) $payload).'.'.self::encode(hash_hmac('sha256', (string) $payload, $this->secret, true)),
            'expires_at' => $expiresAt,
        ];
    }

    /**
     * The store a token speaks for, or null for anything forged, expired,
     * malformed or retired by a disconnect.
     */
    public function resolve(#[SensitiveParameter] ?string $token, ?int $now = null): ?CashCowStore
    {
        $payload = $this->verify($token, $now);

        if ($payload === null) {
            return null;
        }

        $store = CashCowStore::query()->find($payload['sid']);

        if ($store === null || (int) $store->session_version !== $payload['ver']) {
            return null;
        }

        return $store;
    }

    /** @return array{sid:int,ver:int,exp:int}|null */
    public function verify(#[SensitiveParameter] ?string $token, ?int $now = null): ?array
    {
        if (! is_string($token) || $token === '' || strlen($token) > 1024) {
            return null;
        }

        $parts = explode('.', $token);

        if (count($parts) !== 2) {
            return null;
        }

        $payload = self::decode($parts[0]);
        $signature = self::decode($parts[1]);

        if ($payload === null || $signature === null
            || ! hash_equals(hash_hmac('sha256', $payload, $this->secret, true), $signature)) {
            return null;
        }

        $data = json_decode($payload, true);

        if (! is_array($data)
            || ($data['kind'] ?? null) !== self::KIND
            || ! is_int($data['sid'] ?? null)
            || ! is_int($data['ver'] ?? null)
            || ! is_int($data['exp'] ?? null)
            || $data['exp'] <= ($now ?? now()->getTimestamp())) {
            return null;
        }

        return ['sid' => $data['sid'], 'ver' => $data['ver'], 'exp' => $data['exp']];
    }

    private static function encode(string $bytes): string
    {
        return rtrim(strtr(base64_encode($bytes), '+/', '-_'), '=');
    }

    private static function decode(string $value): ?string
    {
        if ($value === '' || preg_match('/[^A-Za-z0-9_-]/', $value) === 1) {
            return null;
        }

        $decoded = base64_decode(strtr($value, '-_', '+/'), true);

        return $decoded === false ? null : $decoded;
    }
}
