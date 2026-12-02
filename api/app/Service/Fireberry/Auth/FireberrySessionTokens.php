<?php

namespace App\Service\Fireberry\Auth;

use App\Models\Fireberry\FireberryIdentity;
use App\Models\Partners\PartnerConnection;
use InvalidArgumentException;
use SensitiveParameter;

/**
 * The components' access credential, sent in `X-Formy-Fireberry-Session`.
 *
 * Short-lived and stateless, in the wire format of
 * {@see \App\Service\CashCow\CashCowSessionTokens}:
 * `<base64url(json)>.<base64url(hmac_sha256(secret, json))>`, payload
 * `{ "iid": int, "cid": int, "iver": int, "cver": int, "kind": "fireberry_session", "iat": int, "exp": int, "nonce": string }`.
 * Both versions must still match: revoking a person bumps `iver`,
 * disconnecting the organization bumps `cver`, and either retires every
 * token minted before.
 */
final class FireberrySessionTokens
{
    public const KIND = 'fireberry_session';

    public const HEADER = 'X-Formy-Fireberry-Session';

    public function __construct(
        #[SensitiveParameter] private readonly string $secret,
        private readonly int $ttlSeconds,
    ) {
        if ($secret === '') {
            throw new InvalidArgumentException('Fireberry session secret must not be empty.');
        }
    }

    public static function fromConfig(): self
    {
        return new self(
            secret: (string) config('fireberry.session.secret'),
            ttlSeconds: max(120, (int) config('fireberry.session.ttl_seconds', 1800)),
        );
    }

    /** @return array{token: string, expires_at: int} */
    public function mint(FireberryIdentity $identity, PartnerConnection $connection, ?int $now = null): array
    {
        $now ??= now()->getTimestamp();
        $expiresAt = $now + $this->ttlSeconds;

        $payload = (string) json_encode([
            'iid' => (int) $identity->id,
            'cid' => (int) $connection->id,
            'iver' => (int) $identity->session_version,
            'cver' => (int) $connection->session_version,
            'kind' => self::KIND,
            'iat' => $now,
            'exp' => $expiresAt,
            'nonce' => self::encode(random_bytes(12)),
        ], JSON_UNESCAPED_SLASHES);

        return [
            'token' => self::encode($payload) . '.' . self::encode(hash_hmac('sha256', $payload, $this->secret, true)),
            'expires_at' => $expiresAt,
        ];
    }

    /**
     * The identity a token speaks for, with its connection loaded, or null
     * for anything forged, expired, malformed, revoked or disconnected.
     */
    public function resolve(#[SensitiveParameter] ?string $token, ?int $now = null): ?FireberryIdentity
    {
        $payload = $this->verify($token, $now);

        if ($payload === null) {
            return null;
        }

        $identity = FireberryIdentity::query()->with('connection')->find($payload['iid']);
        $connection = $identity?->connection;

        if ($identity === null || $connection === null
            || (int) $connection->id !== $payload['cid']
            || (int) $identity->session_version !== $payload['iver']
            || (int) $connection->session_version !== $payload['cver']
            || $identity->status === FireberryIdentity::STATUS_REVOKED
            || $connection->status === PartnerConnection::STATUS_DISCONNECTED) {
            return null;
        }

        return $identity;
    }

    /** @return array{iid:int,cid:int,iver:int,cver:int,exp:int}|null */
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

        foreach (['iid', 'cid', 'iver', 'cver', 'exp'] as $key) {
            if (! is_array($data) || ! is_int($data[$key] ?? null)) {
                return null;
            }
        }

        if (($data['kind'] ?? null) !== self::KIND || $data['exp'] <= ($now ?? now()->getTimestamp())) {
            return null;
        }

        return [
            'iid' => $data['iid'], 'cid' => $data['cid'],
            'iver' => $data['iver'], 'cver' => $data['cver'], 'exp' => $data['exp'],
        ];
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
