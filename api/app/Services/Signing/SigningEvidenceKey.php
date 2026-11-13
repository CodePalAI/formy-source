<?php

declare(strict_types=1);

namespace App\Services\Signing;

use RuntimeException;

/**
 * Versioned evidence MACs. Only the current dedicated key may create evidence;
 * previous dedicated keys and the old APP_KEY derivation are verification-only.
 */
final class SigningEvidenceKey
{
    public static function currentKeyId(): string
    {
        return self::keyId(self::currentKey());
    }

    /**
     * @return array{key_id:string,mac:string}
     */
    public static function sign(string $payload): array
    {
        $key = self::currentKey();
        $keyId = self::keyId($key);

        return [
            'key_id' => $keyId,
            'mac' => self::versionedMac($payload, $keyId, $key),
        ];
    }

    /**
     * An envelope always requires a versioned key ID. With positional arguments,
     * a null key ID is exclusively the historical, unversioned HMAC format.
     * Missing or malformed configuration must not throw during a read.
     */
    public static function verify(string $payload, string|array|null $keyId, ?string $mac = null): bool
    {
        if (is_array($keyId)) {
            if (! is_string($keyId['key_id'] ?? null) || ! is_string($keyId['mac'] ?? null)) {
                return false;
            }
            $mac = $keyId['mac'];
            $keyId = $keyId['key_id'];
        }

        if (! is_string($mac) || ! preg_match('/\A[a-f0-9]{64}\z/', $mac)) {
            return false;
        }

        if ($keyId === null) {
            foreach (self::legacyKeys() as $key) {
                if (hash_equals(hash_hmac('sha256', $payload, $key), $mac)) {
                    return true;
                }
            }

            return false;
        }

        foreach (self::configuredSecrets() as $secret) {
            $key = self::decode($secret);
            if ($key !== null && hash_equals(self::keyId($key), $keyId)) {
                return hash_equals(self::versionedMac($payload, $keyId, $key), $mac);
            }
        }

        return false;
    }

    private static function currentKey(): string
    {
        $key = self::decode(config('signing.evidence_secret'));
        if ($key === null) {
            throw new RuntimeException(
                'FORMY_SIGNING_EVIDENCE_SECRET must contain at least 32 random bytes as raw text or canonical base64:<encoded bytes>.'
            );
        }

        return $key;
    }

    private static function decode(mixed $secret): ?string
    {
        if (! is_string($secret) || strlen($secret) > 4096 || preg_match('/[\s,\x00-\x1f\x7f]/', $secret)) {
            return null;
        }

        if (str_starts_with($secret, 'base64:')) {
            $encoded = substr($secret, 7);
            $decoded = base64_decode($encoded, true);
            if ($decoded === false || base64_encode($decoded) !== $encoded) {
                return null;
            }
            $secret = $decoded;
        }

        return strlen($secret) >= 32 ? $secret : null;
    }

    private static function keyId(string $key): string
    {
        return 'v2:' . hash('sha256', "formy-evidence-key-id\0" . $key);
    }

    private static function versionedMac(string $payload, string $keyId, string $key): string
    {
        // A distinct subkey prevents a v2 MAC becoming a legacy MAC merely
        // by moving the version/key-ID prefix into attacker-controlled data.
        $versionedKey = hash_hmac('sha256', 'formy-evidence-v2', $key, true);

        return hash_hmac('sha256', "formy-evidence\0" . $keyId . "\0" . $payload, $versionedKey);
    }

    private static function configuredSecrets(): array
    {
        $previous = config('signing.evidence_previous_secrets', []);

        return array_merge(
            [config('signing.evidence_secret')],
            is_array($previous) ? $previous : []
        );
    }

    private static function legacyKeys(): array
    {
        // Historical explicit secrets were used literally, including base64:
        // prefixes and short values. Preserve that interpretation only here.
        $keys = array_filter(
            self::configuredSecrets(),
            static fn (mixed $key): bool => is_string($key)
                && $key !== ''
                && $key !== 'signing-evidence-secret-missing'
                && $key !== hash('sha256', 'formy-signing-evidence:app-key-missing')
        );
        $appKey = config('app.key');
        if (is_string($appKey) && $appKey !== '' && $appKey !== 'app-key-missing') {
            $keys[] = hash('sha256', 'formy-signing-evidence:' . $appKey);
        }

        return array_values(array_unique($keys));
    }
}
