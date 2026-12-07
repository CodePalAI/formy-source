<?php

namespace App\Service\Fireberry\Returns;

/**
 * What happens to one card field when an answer comes back.
 *
 *  - `filled`: the card had nothing; the answer is written.
 *  - `same`: the card already says this (after normalizing).
 *  - `conflict`: the card says something else; never overwritten without
 *    a person deciding.
 *
 * The Fireberry component runs the same rules in TypeScript for in-app
 * write-back; both are pinned by the shared vectors in
 * integrations/fireberry/test-vectors/diff.json, so the two cannot drift.
 */
final class DiffEngine
{
    public const FILLED = 'filled';
    public const SAME = 'same';
    public const CONFLICT = 'conflict';

    public static function decide(string $fbType, mixed $old, mixed $new): string
    {
        $before = self::normalize($fbType, $old);

        if ($before === '') {
            return self::FILLED;
        }

        return $before === self::normalize($fbType, $new) ? self::SAME : self::CONFLICT;
    }

    public static function normalize(string $fbType, mixed $value): string
    {
        if ($value === null || is_array($value)) {
            return '';
        }

        $text = trim(preg_replace('/\s+/u', ' ', (string) $value) ?? '');

        if ($text === '') {
            return '';
        }

        return match ($fbType) {
            'telephone' => self::phone($text),
            'emailAddress' => mb_strtolower($text),
            'number' => is_numeric(str_replace(',', '', $text)) ? rtrim(rtrim(number_format((float) str_replace(',', '', $text), 4, '.', ''), '0'), '.') : $text,
            'date', 'dateTime' => substr($text, 0, 10),
            default => $text,
        };
    }

    /** Israeli numbers compare by their national digits: +972-50… and 050… are one number. */
    private static function phone(string $text): string
    {
        $digits = preg_replace('/\D/', '', $text) ?? '';

        if (str_starts_with($digits, '972')) {
            $digits = '0' . substr($digits, 3);
        }

        return $digits;
    }
}
