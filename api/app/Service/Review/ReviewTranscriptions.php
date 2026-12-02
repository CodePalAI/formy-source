<?php

namespace App\Service\Review;

use Carbon\CarbonImmutable;

/**
 * Judges what a zoomed second look transcribed of one detail (a name, the
 * agent's name, an ID number, a date) in the places a "differs between
 * pages" finding points to. Decided by code: the model only reads.
 *
 * A difference of one letter that Hebrew readers commonly confuse (ד/ז/ר,
 * ו/ן/י, ה/ח/ת, ס/ם, ע/א, ב/כ, or a ו or י written or left out) is a
 * misread, unless every crop was legible enough for the look to be sure.
 */
final class ReviewTranscriptions
{
    public const SUBJECTS = ['name', 'agent_name', 'id_number', 'date', 'other'];

    /** Letters Hebrew handwriting and small print make look alike. */
    private const CONFUSABLE = [
        ['ד', 'ז', 'ר'], ['ו', 'ן', 'י'], ['ה', 'ח', 'ת'], ['ס', 'ם'], ['ע', 'א'], ['ב', 'כ'],
    ];

    /** A ו or י added or left out is spelling (כתיב מלא/חסר), not a different name. */
    private const SILENT = ['ו', 'י'];

    private const FINALS = ['ך' => 'כ', 'ם' => 'מ', 'ן' => 'נ', 'ף' => 'פ', 'ץ' => 'צ'];

    /**
     * @param  list<array{text?: string|null, legible?: bool}>  $values  one per crop
     * @return array{verdict: 'same'|'misread'|'mismatch'|'unverified', values: list<string>}
     */
    public static function judge(string $subject, array $values): array
    {
        $read = [];
        $legible = true;
        foreach ($values as $value) {
            $text = trim((string) ($value['text'] ?? ''));
            if ($text === '') {
                continue;
            }
            $read[] = $text;
            $legible = $legible && (bool) ($value['legible'] ?? false);
        }
        if (count($read) < 2) {
            return ['verdict' => 'unverified', 'values' => $read];
        }

        $verdict = 'same';
        for ($i = 1; $i < count($read); $i++) {
            $pair = self::pair($subject, $read[0], $read[$i]);
            if ($pair === 'mismatch' || ($pair === 'misread' && $legible)) {
                return ['verdict' => 'mismatch', 'values' => $read];
            }
            if ($pair === 'misread') {
                $verdict = 'misread';
            }
        }

        return ['verdict' => $verdict, 'values' => $read];
    }

    /**
     * A reading's normal form, to tell whether two readers read the same:
     * a name's words in order with final letters plain, an ID's digits
     * without padding zeros, a date as Y-m-d.
     */
    public static function normal(string $subject, string $text): string
    {
        if ($subject === 'id_number') {
            return self::digits($text);
        }
        if ($subject === 'date') {
            return self::date($text) ?? self::digits($text);
        }
        $words = array_map(static fn (string $w) => strtr($w, self::FINALS), self::words($text));
        sort($words);

        return implode(' ', $words);
    }

    /** @return 'same'|'misread'|'mismatch' */
    private static function pair(string $subject, string $a, string $b): string
    {
        if ($subject === 'id_number') {
            return self::digits($a) === self::digits($b) ? 'same' : 'mismatch';
        }
        if ($subject === 'date') {
            $da = self::date($a);
            $db = self::date($b);
            if ($da !== null && $db !== null) {
                return $da === $db ? 'same' : 'mismatch';
            }

            return self::digits($a) === self::digits($b) ? 'same' : 'mismatch';
        }

        $wa = self::words($a);
        $wb = self::words($b);
        $sorted = static function (array $words): array {
            $mapped = array_map(static fn (string $w) => strtr($w, self::FINALS), $words);
            sort($mapped);

            return $mapped;
        };
        // The same words in another order (first and family name swapped) are the same name.
        if ($sorted($wa) === $sorted($wb)) {
            return 'same';
        }

        return self::misreadOnly(implode(' ', $wa), implode(' ', $wb)) ? 'misread' : 'mismatch';
    }

    /**
     * Whether two spellings differ by exactly one confusable letter, or one
     * ו/י written in one and not the other.
     */
    private static function misreadOnly(string $a, string $b): bool
    {
        $x = self::chars($a);
        $y = self::chars($b);
        $same = static fn (string $p, string $q) => strtr($p, self::FINALS) === strtr($q, self::FINALS);

        if (count($x) === count($y)) {
            $diffs = [];
            foreach ($x as $i => $char) {
                if (! $same($char, $y[$i])) {
                    $diffs[] = [$char, $y[$i]];
                }
            }
            if (count($diffs) !== 1) {
                return false;
            }
            [$p, $q] = $diffs[0];
            foreach (self::CONFUSABLE as $group) {
                if (in_array($p, $group, true) && in_array($q, $group, true)) {
                    return true;
                }
            }

            return false;
        }

        if (abs(count($x) - count($y)) !== 1) {
            return false;
        }
        [$long, $short] = count($x) > count($y) ? [$x, $y] : [$y, $x];
        for ($i = 0; $i < count($long); $i++) {
            $without = $long;
            array_splice($without, $i, 1);
            if (in_array($long[$i], self::SILENT, true)
                && count(array_filter(array_map($same, $without, $short), static fn ($ok) => ! $ok)) === 0) {
                return true;
            }
        }

        return false;
    }

    /** @return list<string> */
    private static function words(string $text): array
    {
        $clean = (string) preg_replace('/[^\p{Hebrew}\p{L}\p{N}\s]/u', ' ', $text);

        return array_values(array_filter(preg_split('/\s+/u', trim($clean)) ?: [], static fn ($w) => $w !== ''));
    }

    /** @return list<string> */
    private static function chars(string $text): array
    {
        return preg_split('//u', $text, -1, PREG_SPLIT_NO_EMPTY) ?: [];
    }

    private static function digits(string $text): string
    {
        return ltrim((string) preg_replace('/\D/', '', $text), '0');
    }

    private static function date(string $text): ?string
    {
        if (! preg_match('/(\d{1,2})\s*[\/.\-]\s*(\d{1,2})\s*[\/.\-]\s*(\d{2,4})/', $text, $m)) {
            return null;
        }
        $year = (int) $m[3];
        if ($year < 100) {
            $year += $year > 50 ? 1900 : 2000;
        }
        try {
            return CarbonImmutable::createSafe($year, (int) $m[2], (int) $m[1])->toDateString();
        } catch (\Throwable) {
            return null;
        }
    }
}
