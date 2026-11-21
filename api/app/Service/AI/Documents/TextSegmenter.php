<?php

namespace App\Service\AI\Documents;

/**
 * Splits the text of a long Word document into page-sized pieces.
 *
 * A Word file reaches the model as its extracted text, so "a page" has to be
 * approximated: about as many characters as a printed page of a form holds.
 * Pieces end at a paragraph wherever one is near, then at a line, then at a
 * sentence - never mid-word - so no question is cut in half.
 */
class TextSegmenter
{
    /** Roughly one printed page of a text-heavy form. */
    public const PAGE_CHARACTERS = 3000;

    /**
     * @return list<string> at least one piece; a text under about one and a half targets comes back whole
     */
    public function segments(string $text, int $target = self::PAGE_CHARACTERS): array
    {
        $text = trim($text);
        $length = mb_strlen($text);
        $pieces = max(1, (int) round($length / max(1, $target)));

        if ($pieces === 1) {
            return [$text];
        }

        // Even pieces rather than full ones and a scrap: 6,100 characters are
        // two pages, not two pages and a paragraph read by a call of its own.
        $target = (int) ceil($length / $pieces);
        $segments = [];
        $remaining = $text;

        while (mb_strlen($remaining) > (int) ($target * 1.2)) {
            $cut = $this->cutPoint($remaining, $target);
            $segments[] = trim(mb_substr($remaining, 0, $cut));
            $remaining = ltrim(mb_substr($remaining, $cut));
        }

        if (trim($remaining) !== '') {
            $segments[] = trim($remaining);
        }

        return array_values(array_filter($segments, static fn (string $segment) => $segment !== ''));
    }

    /**
     * Where to end the next piece: the last natural break inside the target
     * length, preferring the coarsest kind that leaves a piece at least half
     * as long as asked for.
     */
    private function cutPoint(string $text, int $target): int
    {
        $window = mb_substr($text, 0, $target);
        $minimum = (int) floor($target / 2);

        foreach (["\n\n", "\n", '. ', '? ', '! ', '; ', ' '] as $separator) {
            $position = mb_strrpos($window, $separator);

            if ($position !== false && $position >= $minimum) {
                return $position + mb_strlen($separator);
            }
        }

        return $target;
    }
}
