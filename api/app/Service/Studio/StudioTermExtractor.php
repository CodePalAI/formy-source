<?php

namespace App\Service\Studio;

/**
 * Which strings in the documents a free-text request is about.
 *
 * Deliberately not an LLM call: the plan compiler is already one, and it can
 * only ground its plan in what the documents really say if it is shown that
 * first. So candidates come from the request itself — quoted phrases, then
 * runs of content words with the command verbs and filler removed — plus a
 * short list of seed terms for names the workspace is known to rewrite. Only
 * candidates that actually occur in the selection survive.
 */
class StudioTermExtractor
{
    /** Words that carry the request, not its subject. */
    private const STOPWORDS = [
        'שנו', 'שנה', 'שני', 'תשנו', 'לשנות', 'שינוי', 'החליפו', 'החלף', 'החליפי', 'תחליפו', 'להחליף', 'החלפת',
        'עדכנו', 'עדכן', 'עדכני', 'לעדכן', 'עדכון', 'הוסיפו', 'הוסף', 'הוסיפי', 'להוסיף', 'הוספת', 'מחקו', 'מחק',
        'למחוק', 'הסירו', 'הסר', 'להסיר', 'תקנו', 'תקן', 'לתקן', 'כתבו', 'כתוב', 'רשמו', 'בבקשה', 'נא', 'אנא',
        'את', 'של', 'עם', 'על', 'אל', 'או', 'גם', 'כל', 'בכל', 'לכל', 'זה', 'זו', 'זאת', 'אלה', 'הזה', 'הזו',
        'כך', 'שיהיה', 'שיהיו', 'יהיה', 'במקום', 'לפי', 'אחרי', 'לפני', 'מתחת', 'מעל', 'ליד', 'בתוך', 'כמו',
        'טופס', 'טפסים', 'הטופס', 'הטפסים', 'בטפסים', 'לטפסים', 'מסמך', 'מסמכים', 'המסמך', 'המסמכים', 'במסמכים',
        'קובץ', 'קבצים', 'הקבצים', 'בקבצים', 'שם', 'השם', 'לשם', 'בשם', 'שמו', 'חדש', 'החדש', 'חדשה', 'החדשה',
        'ישן', 'הישן', 'ישנה', 'הישנה', 'הארגון', 'ארגון', 'לוגו', 'הלוגו', 'ללוגו', 'שורה', 'שורת', 'השורה',
        'בתחתית', 'תחתית', 'למעלה', 'בראש', 'בסוף', 'בתחילת', 'תאריך', 'התאריך', 'גרסה', 'הגרסה', 'הגרסא',
        'מספר', 'טקסט', 'הטקסט', 'משפט', 'המשפט', 'ניסוח', 'הניסוח', 'רק', 'לא', 'כן', 'אם', 'כאשר', 'יש',
    ];


    public function __construct(private StudioTextAnalyzer $analyzer)
    {
    }

    /**
     * @param  array<string, string>  $texts  document id => text
     * @param  list<string>  $seeds  names worth counting whenever they occur, whatever the request says: the workspace's own ({@see StudioProfile::terms()})
     * @return list<string>
     */
    public function extract(string $instruction, array $texts, ?int $limit = null, array $seeds = []): array
    {
        $limit ??= (int) config('studio.plan.max_terms', 8);
        $ngrams = $this->ngrams($instruction);
        $multiWord = array_filter($ngrams, static fn (string $ngram) => str_contains($ngram, ' '));
        $singleWord = array_filter($ngrams, static fn (string $ngram) => ! str_contains($ngram, ' '));

        // Quoted phrases are what the person pointed at; multi-word runs are
        // specific; seeds are known names; a lone word only counts when no
        // accepted term already contains it, or "לאומי" would crowd out
        // something useful.
        $ordered = [
            ...array_map(static fn (string $phrase) => [$phrase, false], $this->quoted($instruction)),
            ...array_map(static fn (string $ngram) => [$ngram, false], $multiWord),
            ...array_map(static fn (string $seed) => [$seed, false], $seeds),
            ...array_map(static fn (string $word) => [$word, true], $singleWord),
        ];

        $terms = [];
        $seen = [];

        foreach ($ordered as [$candidate, $onlyIfNew]) {
            $candidate = StudioTextAnalyzer::canonical($candidate);
            $key = $this->key($candidate);

            if ($candidate === '' || isset($seen[$key]) || mb_strlen($candidate) < 3) {
                continue;
            }
            $seen[$key] = true;

            if ($onlyIfNew && $this->containedIn($key, $terms)) {
                continue;
            }

            if ($this->analyzer->occurs($texts, $candidate)) {
                $terms[] = $candidate;
            }

            if (count($terms) >= $limit) {
                break;
            }
        }

        return $terms;
    }

    /**
     * @param  list<string>  $terms
     */
    private function containedIn(string $word, array $terms): bool
    {
        foreach ($terms as $term) {
            foreach (explode(' ', $this->key($term)) as $part) {
                if ($part === $word || str_ends_with($word, $part) || str_ends_with($part, $word)) {
                    return true;
                }
            }
        }

        return false;
    }

    /** @return list<string> */
    private function quoted(string $instruction): array
    {
        preg_match_all('/["“”„״\'׳«»]([^"“”„״\'׳«»]{2,80})["“”„״\'׳«»]/u', $instruction, $matches);

        return array_values(array_filter(array_map('trim', $matches[1] ?? [])));
    }

    /**
     * Runs of content words, longest first. A request reads "שנו את X ל-Y",
     * so the subject is a run between stopwords; its sub-runs are candidates
     * too, because the run usually also swallows the replacement.
     *
     * @return list<string>
     */
    private function ngrams(string $instruction): array
    {
        $words = preg_split('/[\s,.;:!?()\[\]{}"“”„״«»\-–—\/]+/u', $instruction) ?: [];
        $runs = [];
        $current = [];

        foreach ($words as $word) {
            // Not trim(): its character list is bytes, and every Hebrew
            // letter shares its lead byte with the geresh.
            $word = (string) preg_replace('/^[\'׳]+|[\'׳]+$/u', '', $word);
            if ($word === '' || in_array($word, self::STOPWORDS, true) || ! preg_match('/[\x{05D0}-\x{05EA}\x{0600}-\x{06FF}A-Za-z]/u', $word)) {
                if ($current !== []) {
                    $runs[] = $current;
                    $current = [];
                }

                continue;
            }
            $current[] = $word;
        }
        if ($current !== []) {
            $runs[] = $current;
        }

        $ngrams = [];
        foreach ($runs as $run) {
            $length = count($run);
            for ($size = min(5, $length); $size >= 2; $size--) {
                for ($start = 0; $start + $size <= $length; $start++) {
                    $ngrams[] = implode(' ', array_slice($run, $start, $size));
                    // The same run with the request's own preposition peeled
                    // off its first word: "להביטוח הלאומי" is about
                    // "הביטוח הלאומי".
                    $first = $run[$start];
                    if (mb_strlen($first) > 4 && preg_match('/^(?:ו|ש|כש|ל|ב|כ|מ)(?=[\x{05D0}-\x{05EA}]{3})/u', $first)) {
                        $ngrams[] = implode(' ', array_merge([preg_replace('/^(?:ו|ש|כש|ל|ב|כ|מ)/u', '', $first)], array_slice($run, $start + 1, $size - 1)));
                    }
                }
            }
            foreach ($run as $word) {
                if (mb_strlen($word) >= 4) {
                    $ngrams[] = $word;
                }
            }
        }

        usort($ngrams, static fn (string $a, string $b) => mb_strlen($b) <=> mb_strlen($a));

        return array_values(array_unique($ngrams));
    }

    private function key(string $term): string
    {
        $words = explode(' ', $term);
        if (mb_strlen($words[0]) > 2 && mb_substr($words[0], 0, 1) === 'ה') {
            $words[0] = mb_substr($words[0], 1);
        }

        return implode(' ', $words);
    }
}
