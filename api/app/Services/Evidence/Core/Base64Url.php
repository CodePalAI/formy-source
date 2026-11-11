<?php

declare(strict_types=1);

namespace App\Services\Evidence\Core;

final class Base64Url
{
    public static function encode(string $bytes): string
    {
        return rtrim(strtr(base64_encode($bytes), '+/', '-_'), '=');
    }

    public static function decode(string $encoded): string
    {
        if ($encoded === '') {
            return '';
        }
        if (strlen($encoded) % 4 === 1 || preg_match('/[^A-Za-z0-9_-]/', $encoded) === 1) {
            throw new EvidenceCoreException('invalid_base64url');
        }

        $padding = (4 - (strlen($encoded) % 4)) % 4;
        $standard = strtr($encoded, '-_', '+/') . str_repeat('=', $padding);
        $decoded = base64_decode($standard, true);
        if ($decoded === false || self::encode($decoded) !== $encoded) {
            throw new EvidenceCoreException('invalid_base64url');
        }

        return $decoded;
    }
}
