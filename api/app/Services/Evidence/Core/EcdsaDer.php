<?php

declare(strict_types=1);

namespace App\Services\Evidence\Core;

final class EcdsaDer
{
    public static function derToJose(string $der, int $partLength): string
    {
        $offset = 0;
        self::expectByte($der, $offset, 0x30);
        $length = self::readLength($der, $offset);
        if ($offset + $length !== strlen($der)) {
            throw new EvidenceCoreException('invalid_der');
        }
        $r = self::readInteger($der, $offset);
        $s = self::readInteger($der, $offset);
        if ($offset !== strlen($der) || strlen($r) > $partLength || strlen($s) > $partLength) {
            throw new EvidenceCoreException('invalid_der');
        }

        return str_pad($r, $partLength, "\0", STR_PAD_LEFT) . str_pad($s, $partLength, "\0", STR_PAD_LEFT);
    }

    public static function joseToDer(string $raw): string
    {
        if (strlen($raw) % 2 !== 0 || $raw === '') {
            throw new EvidenceCoreException('invalid_der');
        }
        $partLength = intdiv(strlen($raw), 2);
        $body = self::encodeInteger(substr($raw, 0, $partLength)) . self::encodeInteger(substr($raw, $partLength));

        return "\x30" . self::encodeLength(strlen($body)) . $body;
    }

    private static function readInteger(string $der, int &$offset): string
    {
        self::expectByte($der, $offset, 0x02);
        $length = self::readLength($der, $offset);
        if ($length === 0 || $offset + $length > strlen($der)) {
            throw new EvidenceCoreException('invalid_der');
        }
        $value = substr($der, $offset, $length);
        $offset += $length;
        if ((ord($value[0]) & 0x80) !== 0) {
            throw new EvidenceCoreException('invalid_der');
        }
        if ($length > 1 && $value[0] === "\0" && (ord($value[1]) & 0x80) === 0) {
            throw new EvidenceCoreException('invalid_der');
        }
        $value = ltrim($value, "\0");

        return $value === '' ? "\0" : $value;
    }

    private static function encodeInteger(string $value): string
    {
        $value = ltrim($value, "\0");
        $value = $value === '' ? "\0" : $value;
        if ((ord($value[0]) & 0x80) !== 0) {
            $value = "\0" . $value;
        }

        return "\x02" . self::encodeLength(strlen($value)) . $value;
    }

    private static function readLength(string $der, int &$offset): int
    {
        if ($offset >= strlen($der)) {
            throw new EvidenceCoreException('invalid_der');
        }
        $first = ord($der[$offset++]);
        if (($first & 0x80) === 0) {
            return $first;
        }
        $count = $first & 0x7F;
        if ($count === 0 || $count > 2 || $offset + $count > strlen($der)) {
            throw new EvidenceCoreException('invalid_der');
        }
        $bytes = substr($der, $offset, $count);
        $offset += $count;
        if ($count > 1 && $bytes[0] === "\0") {
            throw new EvidenceCoreException('invalid_der');
        }
        $length = hexdec(bin2hex($bytes));
        if ($length < 128) {
            throw new EvidenceCoreException('invalid_der');
        }

        return $length;
    }

    private static function encodeLength(int $length): string
    {
        if ($length < 128) {
            return chr($length);
        }
        $hex = str_pad(dechex($length), (int) ceil(strlen(dechex($length)) / 2) * 2, '0', STR_PAD_LEFT);
        $bytes = hex2bin($hex);
        if ($bytes === false) {
            throw new EvidenceCoreException('invalid_der');
        }

        return chr(0x80 | strlen($bytes)) . $bytes;
    }

    private static function expectByte(string $der, int &$offset, int $expected): void
    {
        if ($offset >= strlen($der) || ord($der[$offset]) !== $expected) {
            throw new EvidenceCoreException('invalid_der');
        }
        $offset++;
    }
}
