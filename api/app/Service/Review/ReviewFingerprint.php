<?php

namespace App\Service\Review;

/**
 * What the text layer says about a proposal before any model has read it:
 * which insurer it is from (config `review.carriers`), and the text an
 * overlay may be matched against. A helper only — the page images are the
 * truth, and a scanned proposal has no text at all.
 */
final class ReviewFingerprint
{
    /**
     * @param  list<array{page: int, text: string, bbox: list<int>}>  $lines
     * @return array{text: string, carrier: array{key: string, he: string}|null}
     */
    public static function of(array $lines, int $pages = 2): array
    {
        $text = implode("\n", array_map(
            static fn (array $line) => (string) $line['text'],
            array_values(array_filter($lines, static fn (array $line) => (int) ($line['page'] ?? 0) <= $pages)),
        ));

        return ['text' => $text, 'carrier' => self::carrier($text)];
    }

    /** @return array{key: string, he: string}|null */
    public static function carrier(string $text): ?array
    {
        if (trim($text) === '') {
            return null;
        }
        $best = null;
        $bestCount = 0;
        foreach ((array) config('review.carriers', []) as $carrier) {
            $count = 0;
            foreach ((array) ($carrier['match'] ?? []) as $needle) {
                $needle = (string) $needle;
                if ($needle !== '') {
                    $count += mb_substr_count(mb_strtolower($text), mb_strtolower($needle));
                }
            }
            if ($count > $bestCount) {
                $best = ['key' => (string) $carrier['key'], 'he' => (string) $carrier['he']];
                $bestCount = $count;
            }
        }

        return $best;
    }

    /**
     * The carrier key for a name a model read off the page ("מנורה מבטחים
     * ביטוח בע"מ" → menora), or null for an insurer not in the list.
     */
    public static function carrierKeyFor(?string $name): ?string
    {
        return self::carrier((string) $name)['key'] ?? null;
    }
}
