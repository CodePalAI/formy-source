<?php

declare(strict_types=1);

namespace App\Services\Evidence\Core;

final class Jws
{
    private const FORBIDDEN_HEADERS = ['jku', 'x5u', 'x5c', 'jwk', 'crit', 'b64', 'zip'];

    private const P384_ORDER_HEX = 'ffffffffffffffffffffffffffffffffffffffffffffffffc7634d81f4372ddf581a0db248b0a77aecec196accc52973';

    private const P384_HALF_ORDER_HEX = '7fffffffffffffffffffffffffffffffffffffffffffffffe3b1a6c0fa1b96efac0d06d9245853bd76760cb5666294b9';

    /** @param array<string, mixed> $extraHeader */
    public static function sign(string $typ, mixed $payload, JwsSigner $signer, string $signedAt, array $extraHeader = []): string
    {
        EvidenceTime::parse($signedAt);
        foreach ([...self::FORBIDDEN_HEADERS, 'alg', 'kid', 'typ', 'formy_signed_at', 'formy_low_s'] as $forbidden) {
            if (array_key_exists($forbidden, $extraHeader)) {
                throw new EvidenceCoreException('forbidden_header');
            }
        }
        $header = JsonObject::fromArray(['alg' => 'ES384', 'kid' => $signer->kid(), 'typ' => $typ, 'formy_signed_at' => $signedAt, 'formy_low_s' => true, ...$extraHeader]);
        $headerB64 = Base64Url::encode(CanonicalJson::encode($header));
        $payloadBytes = is_string($payload) ? $payload : CanonicalJson::encode($payload);
        CanonicalJson::decodeCanonical($payloadBytes);
        $payloadB64 = Base64Url::encode($payloadBytes);
        $signingInput = $headerB64 . '.' . $payloadB64;
        $signature = self::toLowS(EcdsaDer::derToJose($signer->signInput($signingInput), 48));

        return $signingInput . '.' . Base64Url::encode($signature);
    }

    /** @param string|list<string> $expectedTyp */
    public static function verify(string $compact, TrustBundle $bundle, string|array $expectedTyp, ?string $environment = null): VerifiedJws
    {
        $parts = explode('.', $compact);
        if (count($parts) !== 3 || $parts[0] === '' || $parts[1] === '' || $parts[2] === '') {
            throw new EvidenceCoreException('invalid_jws');
        }
        [$headerB64, $payloadB64, $sigB64] = $parts;
        $headerBytes = Base64Url::decode($headerB64);
        $payloadBytes = Base64Url::decode($payloadB64);
        $signature = Base64Url::decode($sigB64);
        if (strlen($signature) !== 96) {
            throw new EvidenceCoreException('invalid_jws');
        }
        $headerValue = CanonicalJson::decodeCanonical($headerBytes);
        if (! $headerValue instanceof JsonObject) {
            throw new EvidenceCoreException('invalid_jws');
        }
        $header = $headerValue->toArray();
        foreach (self::FORBIDDEN_HEADERS as $forbidden) {
            if (array_key_exists($forbidden, $header)) {
                throw new EvidenceCoreException('forbidden_header');
            }
        }
        foreach (['alg', 'kid', 'typ', 'formy_signed_at'] as $required) {
            if (! is_string($header[$required] ?? null)) {
                throw new EvidenceCoreException('invalid_jws');
            }
        }
        if ($header['alg'] !== 'ES384') {
            throw new EvidenceCoreException('invalid_jws');
        }
        // Signatures made before the low-S rule carry no flag and stay valid in either form.
        if (array_key_exists('formy_low_s', $header) && ($header['formy_low_s'] !== true || ! self::isLowS($signature))) {
            throw new EvidenceCoreException('invalid_jws');
        }
        $expected = is_array($expectedTyp) ? $expectedTyp : [$expectedTyp];
        if (! in_array($header['typ'], $expected, true)) {
            throw new EvidenceCoreException('wrong_purpose');
        }
        $purpose = self::purposeForTyp($header['typ']);
        $signedAt = EvidenceTime::parse($header['formy_signed_at']);
        $key = $bundle->key($header['kid']);
        if (! in_array($purpose, $key['purposes'], true)) {
            throw new EvidenceCoreException('wrong_purpose');
        }
        if ($signedAt < EvidenceTime::parse($key['not_before'])) {
            throw new EvidenceCoreException('key_not_valid_at_time');
        }
        foreach (['retired_at', 'revoked_at'] as $field) {
            if (is_string($key[$field]) && $signedAt >= EvidenceTime::parse($key[$field])) {
                throw new EvidenceCoreException('key_not_valid_at_time');
            }
        }

        $payload = CanonicalJson::decodeCanonical($payloadBytes);
        if ($payload instanceof JsonObject && $payload->has('environment')) {
            $payloadEnvironment = $payload->get('environment');
            if (! is_string($payloadEnvironment) || $payloadEnvironment !== $bundle->environment) {
                throw new EvidenceCoreException('environment_mismatch');
            }
        }
        if ($environment !== null && $environment !== $bundle->environment) {
            throw new EvidenceCoreException('environment_mismatch');
        }

        $der = EcdsaDer::joseToDer($signature);
        $pem = P384::jwkToPem($key['jwk']);
        $verified = openssl_verify($headerB64 . '.' . $payloadB64, $der, $pem, OPENSSL_ALGO_SHA384);
        if ($verified !== 1) {
            throw new EvidenceCoreException('bad_signature');
        }

        return new VerifiedJws($header, $payload, $payloadBytes, $key);
    }

    /** Whether an ES384 r||s signature has s in [1, (n-1)/2]. */
    public static function isLowS(string $jose): bool
    {
        if (strlen($jose) !== 96) {
            throw new EvidenceCoreException('invalid_jws');
        }
        $s = substr($jose, 48);

        return $s !== str_repeat("\0", 48) && strcmp($s, (string) hex2bin(self::P384_HALF_ORDER_HEX)) <= 0;
    }

    /** The other valid signature for the same input: r || (n - s). */
    public static function complementS(string $jose): string
    {
        if (strlen($jose) !== 96) {
            throw new EvidenceCoreException('invalid_jws');
        }
        $order = (string) hex2bin(self::P384_ORDER_HEX);
        $s = substr($jose, 48);
        $out = '';
        $borrow = 0;
        for ($i = 47; $i >= 0; $i--) {
            $digit = ord($order[$i]) - ord($s[$i]) - $borrow;
            $borrow = $digit < 0 ? 1 : 0;
            $out = chr($digit + 256 * $borrow) . $out;
        }

        return substr($jose, 0, 48) . $out;
    }

    public static function toLowS(string $jose): string
    {
        return self::isLowS($jose) ? $jose : self::complementS($jose);
    }

    private static function purposeForTyp(string $typ): string
    {
        return match ($typ) {
            'formy-evidence-manifest+jws' => 'manifest',
            'formy-evidence-completion+jws', 'formy-evidence-delivery+jws' => 'completion',
            'formy-evidence-root+jws', 'formy-evidence-legacy-root+jws' => 'inventory',
            default => throw new EvidenceCoreException('wrong_purpose'),
        };
    }
}
