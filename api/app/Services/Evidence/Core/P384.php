<?php

declare(strict_types=1);

namespace App\Services\Evidence\Core;

final class P384
{
    public const SPKI_PREFIX_HEX = '3076301006072a8648ce3d020106052b81040022036200';

    /** @param array<string, mixed> $jwk */
    public static function jwkToSpkiDer(array $jwk): string
    {
        if (($jwk['kty'] ?? null) !== 'EC' || ($jwk['crv'] ?? null) !== 'P-384' || ! is_string($jwk['x'] ?? null) || ! is_string($jwk['y'] ?? null)) {
            throw new EvidenceCoreException('schema', 'Invalid P-384 JWK');
        }
        $x = Base64Url::decode($jwk['x']);
        $y = Base64Url::decode($jwk['y']);
        if (strlen($x) !== 48 || strlen($y) !== 48) {
            throw new EvidenceCoreException('schema', 'Invalid P-384 point length');
        }
        $prefix = hex2bin(self::SPKI_PREFIX_HEX);
        if ($prefix === false) {
            throw new EvidenceCoreException('invalid_der');
        }

        return $prefix . "\x04" . $x . $y;
    }

    /** @param array<string, mixed> $jwk */
    public static function jwkToPem(array $jwk): string
    {
        return "-----BEGIN PUBLIC KEY-----\n" . chunk_split(base64_encode(self::jwkToSpkiDer($jwk)), 64, "\n") . "-----END PUBLIC KEY-----\n";
    }

    /** @return array{kty: string, crv: string, x: string, y: string} */
    public static function pemToJwk(string $pem): array
    {
        $key = openssl_pkey_get_public($pem);
        if ($key === false) {
            throw new EvidenceCoreException('invalid_der', 'Invalid public key');
        }
        $details = openssl_pkey_get_details($key);
        if (! is_array($details) || ($details['type'] ?? null) !== OPENSSL_KEYTYPE_EC || ($details['ec']['curve_name'] ?? null) !== 'secp384r1') {
            throw new EvidenceCoreException('invalid_der', 'Not a P-384 key');
        }
        $x = self::coordinate($details['ec']['x'] ?? null);
        $y = self::coordinate($details['ec']['y'] ?? null);

        return ['kty' => 'EC', 'crv' => 'P-384', 'x' => Base64Url::encode($x), 'y' => Base64Url::encode($y)];
    }

    // OpenSSL returns coordinates as minimal big-endian integers, so about one key in 128
    // has a coordinate shorter than 48 bytes. RFC 7518 requires the full fixed width.
    private static function coordinate(mixed $value): string
    {
        if (! is_string($value) || $value === '' || strlen($value) > 48) {
            throw new EvidenceCoreException('invalid_der', 'Invalid P-384 key');
        }

        return str_pad($value, 48, "\0", STR_PAD_LEFT);
    }
}
