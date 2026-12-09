<?php

declare(strict_types=1);

namespace App\Services\Evidence\Core;

final class Digest
{
    public static function of(string $bytes): string
    {
        return 'sha-256:' . hash('sha256', $bytes);
    }

    public static function ofValue(mixed $value): string
    {
        return self::of(CanonicalJson::encode($value));
    }

    public static function isDigest(mixed $value): bool
    {
        return is_string($value) && preg_match('/^sha-256:[0-9a-f]{64}$/', $value) === 1;
    }

    public static function hexOf(string $digest): string
    {
        if (! self::isDigest($digest)) {
            throw new EvidenceCoreException('invalid_digest');
        }

        return substr($digest, 8);
    }

    public static function fromHex(string $hex): string
    {
        if (preg_match('/^[0-9a-f]{64}$/', $hex) !== 1) {
            throw new EvidenceCoreException('invalid_digest');
        }

        return 'sha-256:' . $hex;
    }
}
