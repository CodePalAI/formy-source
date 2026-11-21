<?php

namespace App\Service\CashCow;

use App\Models\CashCow\CashCowStore;
use SensitiveParameter;

/**
 * Short-lived proof that the store's own admin asked to preview its Formy
 * placements on the live storefront.
 *
 * The settings page mints one and opens the store with `?formy_preview=`; the
 * storefront loader passes it back to the config endpoint, which then also
 * serves paused placements and marks the answer uncacheable. Nothing secret is
 * unlocked — every placement is a public form — so the token only needs to be
 * unforgeable and brief.
 */
final class CashCowPreviewTokens
{
    public const KIND = 'cashcow_preview';

    public const TTL_SECONDS = 1800;

    public function __construct(#[SensitiveParameter] private readonly string $secret) {}

    public static function fromConfig(): self
    {
        return new self(((string) config('cashcow.session.secret')).':preview');
    }

    /** @return array{token: string, expires_at: int} */
    public function mint(CashCowStore $store): array
    {
        $expiresAt = now()->getTimestamp() + self::TTL_SECONDS;
        $payload = json_encode(['sid' => (int) $store->cashcow_store_id, 'kind' => self::KIND, 'exp' => $expiresAt]);

        return [
            'token' => self::encode((string) $payload).'.'.self::encode(hash_hmac('sha256', (string) $payload, $this->secret, true)),
            'expires_at' => $expiresAt,
        ];
    }

    public function validFor(#[SensitiveParameter] ?string $token, int $cashcowStoreId): bool
    {
        if (! is_string($token) || $token === '' || strlen($token) > 512) {
            return false;
        }

        $parts = explode('.', $token);

        if (count($parts) !== 2) {
            return false;
        }

        $payload = self::decode($parts[0]);
        $signature = self::decode($parts[1]);

        if ($payload === null || $signature === null
            || ! hash_equals(hash_hmac('sha256', $payload, $this->secret, true), $signature)) {
            return false;
        }

        $data = json_decode($payload, true);

        return is_array($data)
            && ($data['kind'] ?? null) === self::KIND
            && ($data['sid'] ?? null) === $cashcowStoreId
            && is_int($data['exp'] ?? null)
            && $data['exp'] > now()->getTimestamp();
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
