<?php

namespace App\Service\AI\DocumentText;

final class TextEncoding
{
    public static function decode(string $contents, ?string $hint = null): string
    {
        if (str_starts_with($contents, "\xEF\xBB\xBF")) {
            return substr($contents, 3);
        }

        if (str_starts_with($contents, "\xFF\xFE")) {
            return self::utf16ToUtf8(substr($contents, 2), 'LE');
        }

        if (str_starts_with($contents, "\xFE\xFF")) {
            return self::utf16ToUtf8(substr($contents, 2), 'BE');
        }

        $hint = strtolower((string) $hint);

        if (in_array($hint, ['windows-1255', 'cp1255', 'x-windows-1255', 'iso-8859-8', 'iso_8859-8'], true)) {
            return self::windows1255ToUtf8($contents);
        }

        if (in_array($hint, ['utf-8', 'utf8'], true)) {
            return self::validUtf8($contents) ? $contents : self::windows1255ToUtf8($contents);
        }

        return self::validUtf8($contents) ? $contents : self::windows1255ToUtf8($contents);
    }

    public static function htmlDecode(string $contents): string
    {
        $sample = substr($contents, 0, 4096);
        $hint = null;

        if (preg_match('/<meta\b[^>]*charset\s*=\s*["\']?\s*([a-z0-9._-]+)/i', $sample, $match) === 1) {
            $charset = strtolower($match[1]);
            if (in_array($charset, ['utf-8', 'utf8', 'windows-1255', 'cp1255', 'iso-8859-8'], true)) {
                $hint = $charset;
            }
        }

        return self::decode($contents, $hint);
    }

    /** @var array<string, string>|null byte => UTF-8, built once */
    private static ?array $windows1255Table = null;

    public static function windows1255ByteToUtf8(int $byte): string
    {
        if ($byte < 0x80) {
            return chr($byte);
        }

        return self::windows1255Table()[chr($byte)];
    }

    /**
     * One byte of an RTF document in its declared `\ansicpgN`. Hebrew files
     * are 1255; anything mbstring knows is decoded by it, and an unknown
     * code page falls back to 1252, the RTF default.
     */
    public static function codepageByteToUtf8(int $byte, int $codepage): string
    {
        if ($byte < 0x80) {
            return chr($byte);
        }
        if ($codepage === 1255) {
            return self::windows1255ByteToUtf8($byte);
        }

        $encoding = in_array($codepage, [1250, 1251, 1252, 1253, 1254, 1257], true) ? 'Windows-' . $codepage : 'Windows-1252';
        $decoded = @mb_convert_encoding(chr($byte), 'UTF-8', $encoding);

        return is_string($decoded) && $decoded !== '' ? $decoded : "\u{FFFD}";
    }

    public static function windows1255ToUtf8(string $contents): string
    {
        return strtr($contents, self::windows1255Table());
    }

    /**
     * @return array<string, string>
     */
    private static function windows1255Table(): array
    {
        if (self::$windows1255Table === null) {
            $map = self::windows1255Map();
            $table = [];
            for ($byte = 0x80; $byte <= 0xFF; $byte++) {
                $table[chr($byte)] = mb_chr($map[$byte] ?? 0xFFFD, 'UTF-8');
            }
            self::$windows1255Table = $table;
        }

        return self::$windows1255Table;
    }

    private static function utf16ToUtf8(string $contents, string $endian): string
    {
        $text = '';
        $length = strlen($contents) - (strlen($contents) % 2);

        for ($i = 0; $i < $length; $i += 2) {
            $unit = $endian === 'LE'
                ? ord($contents[$i]) | (ord($contents[$i + 1]) << 8)
                : (ord($contents[$i]) << 8) | ord($contents[$i + 1]);

            if ($unit >= 0xD800 && $unit <= 0xDBFF && $i + 3 < $length) {
                $next = $endian === 'LE'
                    ? ord($contents[$i + 2]) | (ord($contents[$i + 3]) << 8)
                    : (ord($contents[$i + 2]) << 8) | ord($contents[$i + 3]);

                if ($next >= 0xDC00 && $next <= 0xDFFF) {
                    $text .= mb_chr(0x10000 + (($unit - 0xD800) << 10) + ($next - 0xDC00), 'UTF-8');
                    $i += 2;
                    continue;
                }
            }

            if ($unit >= 0xD800 && $unit <= 0xDFFF) {
                $text .= "\u{FFFD}";
                continue;
            }

            $text .= mb_chr($unit, 'UTF-8');
        }

        return $text;
    }

    private static function validUtf8(string $contents): bool
    {
        return mb_check_encoding($contents, 'UTF-8');
    }

    /**
     * @return array<int, int>
     */
    private static function windows1255Map(): array
    {
        return [
            0x80 => 0x20AC, 0x82 => 0x201A, 0x83 => 0x0192, 0x84 => 0x201E,
            0x85 => 0x2026, 0x86 => 0x2020, 0x87 => 0x2021, 0x88 => 0x02C6,
            0x89 => 0x2030, 0x8B => 0x2039, 0x91 => 0x2018, 0x92 => 0x2019,
            0x93 => 0x201C, 0x94 => 0x201D, 0x95 => 0x2022, 0x96 => 0x2013,
            0x97 => 0x2014, 0x98 => 0x02DC, 0x99 => 0x2122, 0x9B => 0x203A,
            0xA0 => 0x00A0, 0xA1 => 0x00A1, 0xA2 => 0x00A2, 0xA3 => 0x00A3,
            0xA4 => 0x20AA, 0xA5 => 0x00A5, 0xA6 => 0x00A6, 0xA7 => 0x00A7,
            0xA8 => 0x00A8, 0xA9 => 0x00A9, 0xAA => 0x00D7, 0xAB => 0x00AB,
            0xAC => 0x00AC, 0xAD => 0x00AD, 0xAE => 0x00AE, 0xAF => 0x00AF,
            0xB0 => 0x00B0, 0xB1 => 0x00B1, 0xB2 => 0x00B2, 0xB3 => 0x00B3,
            0xB4 => 0x00B4, 0xB5 => 0x00B5, 0xB6 => 0x00B6, 0xB7 => 0x00B7,
            0xB8 => 0x00B8, 0xB9 => 0x00B9, 0xBA => 0x00F7, 0xBB => 0x00BB,
            0xBC => 0x00BC, 0xBD => 0x00BD, 0xBE => 0x00BE, 0xBF => 0x00BF,
            0xC0 => 0x05B0, 0xC1 => 0x05B1, 0xC2 => 0x05B2, 0xC3 => 0x05B3,
            0xC4 => 0x05B4, 0xC5 => 0x05B5, 0xC6 => 0x05B6, 0xC7 => 0x05B7,
            0xC8 => 0x05B8, 0xC9 => 0x05B9, 0xCB => 0x05BB, 0xCC => 0x05BC,
            0xCD => 0x05BD, 0xCE => 0x05BE, 0xCF => 0x05BF, 0xD0 => 0x05C0,
            0xD1 => 0x05C1, 0xD2 => 0x05C2, 0xD3 => 0x05C3, 0xD4 => 0x05F0,
            0xD5 => 0x05F1, 0xD6 => 0x05F2, 0xD7 => 0x05F3, 0xD8 => 0x05F4,
            0xE0 => 0x05D0, 0xE1 => 0x05D1, 0xE2 => 0x05D2, 0xE3 => 0x05D3,
            0xE4 => 0x05D4, 0xE5 => 0x05D5, 0xE6 => 0x05D6, 0xE7 => 0x05D7,
            0xE8 => 0x05D8, 0xE9 => 0x05D9, 0xEA => 0x05DA, 0xEB => 0x05DB,
            0xEC => 0x05DC, 0xED => 0x05DD, 0xEE => 0x05DE, 0xEF => 0x05DF,
            0xF0 => 0x05E0, 0xF1 => 0x05E1, 0xF2 => 0x05E2, 0xF3 => 0x05E3,
            0xF4 => 0x05E4, 0xF5 => 0x05E5, 0xF6 => 0x05E6, 0xF7 => 0x05E7,
            0xF8 => 0x05E8, 0xF9 => 0x05E9, 0xFA => 0x05EA, 0xFD => 0x200E,
            0xFE => 0x200F,
        ];
    }
}
