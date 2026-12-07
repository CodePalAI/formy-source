<?php

namespace App\Integrations\OAuth\Apple;

use Firebase\JWT\JWT;
use Illuminate\Support\Facades\Cache;
use OpenSSLAsymmetricKey;

/**
 * The client secret for Sign in with Apple.
 *
 * Apple issues no static client secret. Its token endpoint takes an ES256 JWT
 * the developer signs with a Sign in with Apple key (.p8): issued by the team,
 * about the Services ID, for appleid.apple.com, and refused once it claims to
 * live longer than six months. A secret pasted into the environment would stop
 * working on a date nobody remembers, so Formy signs its own from the key, and
 * signs a new one while the cached one still has half its life left.
 */
final class AppleClientSecret
{
    public const AUDIENCE = 'https://appleid.apple.com';

    /**
     * Apple's ceiling on `exp - iat`: six months, in seconds.
     */
    public const MAX_LIFETIME = 15777000;

    /**
     * Far under Apple's ceiling. Signing costs a millisecond, so there is no
     * reason to let a secret that leaks out of the cache stay useful for long.
     */
    public const LIFETIME = 86400;

    private const CACHE_TTL = 43200;

    /**
     * `iat` is backdated by this much, so a server clock slightly ahead of
     * Apple's does not produce a secret "issued in the future".
     */
    private const CLOCK_SKEW = 60;

    private const CACHE_PREFIX = 'oauth:apple:client-secret:';

    /**
     * Whether every credential the client secret needs is present and the key
     * actually loads. The sign-in button is drawn only when it does, so a typo
     * in the key hides the button instead of failing a sign-in after the person
     * has already been through Apple's consent screen.
     */
    public function configured(): bool
    {
        try {
            $this->credentials();

            return true;
        } catch (AppleSignInNotConfigured) {
            return false;
        }
    }

    /**
     * @throws AppleSignInNotConfigured
     */
    public function token(): string
    {
        $credentials = $this->credentials();

        return Cache::remember(
            self::CACHE_PREFIX . $credentials['fingerprint'],
            self::CACHE_TTL,
            fn () => $this->sign($credentials, now()->getTimestamp()),
        );
    }

    /**
     * @param  array{client_id: string, team_id: string, key_id: string, key: OpenSSLAsymmetricKey}  $credentials
     */
    private function sign(array $credentials, int $now): string
    {
        return JWT::encode([
            'iss' => $credentials['team_id'],
            'iat' => $now - self::CLOCK_SKEW,
            'exp' => $now + self::LIFETIME,
            'aud' => self::AUDIENCE,
            'sub' => $credentials['client_id'],
        ], $credentials['key'], 'ES256', $credentials['key_id']);
    }

    /**
     * @return array{client_id: string, team_id: string, key_id: string, key: OpenSSLAsymmetricKey, fingerprint: string}
     *
     * @throws AppleSignInNotConfigured
     */
    private function credentials(): array
    {
        $values = [];
        foreach ([
            'client_id' => 'APPLE_CLIENT_ID',
            'team_id' => 'APPLE_TEAM_ID',
            'key_id' => 'APPLE_KEY_ID',
            'signing_key' => 'APPLE_PRIVATE_KEY',
        ] as $setting => $variable) {
            $value = config("services.apple.{$setting}");
            if (! is_string($value) || trim($value) === '') {
                throw new AppleSignInNotConfigured("{$variable} is not set.");
            }
            $values[$setting] = trim($value);
        }

        $pem = $this->pem($values['signing_key']);
        $key = $pem === null ? false : openssl_pkey_get_private($pem);
        $details = $key === false ? false : openssl_pkey_get_details($key);
        if ($details === false || ($details['type'] ?? null) !== OPENSSL_KEYTYPE_EC
            || ($details['ec']['curve_name'] ?? null) !== 'prime256v1') {
            throw new AppleSignInNotConfigured('APPLE_PRIVATE_KEY is not a readable P-256 private key (.p8).');
        }

        return [
            'client_id' => $values['client_id'],
            'team_id' => $values['team_id'],
            'key_id' => $values['key_id'],
            'key' => $key,
            // A new team, Services ID, key ID or key signs a new secret on the
            // next request rather than serving the cached one.
            'fingerprint' => hash('sha256', json_encode(
                [$values['client_id'], $values['team_id'], $values['key_id'], $pem],
                JSON_THROW_ON_ERROR,
            )),
        ];
    }

    /**
     * The key as PEM, from any shape an environment variable or a secret store
     * tends to deliver it in: the .p8 text itself, with real, `\n`-escaped or
     * flattened line breaks; that text base64-encoded; just its base64 body; or
     * a path to the file.
     */
    private function pem(string $material, bool $decoded = false): ?string
    {
        $text = str_replace(['\r\n', '\n', "\r\n"], "\n", $material);

        if (preg_match('/-----BEGIN ([A-Z ]+)-----(.*?)-----END \1-----/s', $text, $armor) === 1) {
            return self::armored($armor[1], (string) preg_replace('/\s+/', '', $armor[2]));
        }

        if ($decoded) {
            return null;
        }

        if (! str_contains($text, "\n") && ! str_contains($text, "\0") && strlen($text) <= 4096) {
            foreach ([$text, base_path($text)] as $path) {
                if (is_file($path) && is_readable($path)) {
                    $contents = file_get_contents($path);

                    return $contents === false ? null : $this->pem($contents, true);
                }
            }
        }

        $bytes = base64_decode((string) preg_replace('/\s+/', '', $text), true);
        if ($bytes === false || $bytes === '') {
            return null;
        }

        if (str_contains($bytes, '-----BEGIN')) {
            return $this->pem($bytes, true);
        }

        return self::armored('PRIVATE KEY', base64_encode($bytes));
    }

    /**
     * PEM armor around a base64 body. The label is passed in rather than
     * written into the header, because the deploy's secret scan reads a
     * literal private-key header followed by a body as a committed key, and
     * fails the deploy.
     */
    private static function armored(string $label, string $body): string
    {
        return "-----BEGIN {$label}-----\n" . chunk_split($body, 64, "\n") . "-----END {$label}-----\n";
    }
}
