<?php

namespace App\Service\Studio;

/**
 * Machine codes for why a document is not 🟢, for the results filters.
 *
 * The engine explains itself in Hebrew (`reasons_he`) and, underneath, in
 * the English `reason` of each skipped edit and the id of each failed check.
 * This maps those to a short, closed vocabulary. Engine 0.4.1 and later send
 * their own finer codes (`qa.reason_codes`: `check_<id>` and skip codes such
 * as `font_missing_glyphs`; `qa.note_codes`), which are mapped the same way;
 * a code this map does not know becomes `engine_error`.
 *
 *   policy     legal_review       legal text kept and flagged under "review"
 *              review_needed      an uncertain reference kept for a person
 *   technical  font_glyphs_missing, no_room, ltr_line, residual,
 *              render_mismatch, timeout, engine_error
 *   info       font_fallback_new_line, faux_bold, scanned_pages,
 *              repaired_file, restrictions_dropped   (may sit on a 🟢 item)
 */
class StudioReasonCodes
{
    public const POLICY = ['legal_review', 'review_needed'];

    public const TECHNICAL = ['font_glyphs_missing', 'no_room', 'ltr_line', 'residual', 'render_mismatch', 'timeout', 'engine_error'];

    public const INFO = ['font_fallback_new_line', 'faux_bold', 'scanned_pages', 'repaired_file', 'restrictions_dropped'];

    /**
     * The results filter's buckets (`?reason=` and `counts.reasons`). They
     * split the 🟡 documents: each is in exactly one, so the three counts add
     * up to the yellow count. A technical problem comes first (the file needs
     * fixing whatever else it waits for), then a legal decision, and anything
     * else a person should look at — an Arabic line left as it is, an unsure
     * reference — is `review`.
     */
    public const BUCKET_TECHNICAL = 'technical';

    public const BUCKET_LEGAL = 'legal_review';

    public const BUCKET_REVIEW = 'review';

    public const BUCKETS = [self::BUCKET_LEGAL, self::BUCKET_TECHNICAL, self::BUCKET_REVIEW];

    /** Codes that are not a technical problem; any other code, known or not, is technical. */
    public const NOT_TECHNICAL = ['legal_review', 'review_needed', 'font_fallback_new_line', 'faux_bold', 'scanned_pages', 'repaired_file', 'restrictions_dropped'];

    /**
     * The bucket of a 🟡 document with these codes — the rule the SQL in
     * {@see \App\Models\Studio\StudioRunItem::reasonCondition()} applies.
     *
     * @param  list<string>  $codes
     */
    public static function bucket(array $codes): string
    {
        return match (true) {
            array_diff($codes, self::NOT_TECHNICAL) !== [] => self::BUCKET_TECHNICAL,
            in_array(self::BUCKET_LEGAL, $codes, true) => self::BUCKET_LEGAL,
            default => self::BUCKET_REVIEW,
        };
    }

    /** Skips that are decisions, not failures. */
    private const NOT_FAILURES = ['needs_decision', 'kept_by_decision', 'arabic_review_only', 'no_replacement'];

    /** English skip reasons, by the code they mean. First match wins. */
    private const SKIP_PATTERNS = [
        'font_glyphs_missing' => '/no usable character map|font .* lacks|no embedded font has|no font for|cannot re-encode/i',
        'no_room' => '/no room on the line|would become too short|no footer line|no empty space/i',
        'ltr_line' => '/left-to-right line/i',
        'render_mismatch' => '/drawn twice|inconsistent shadow|shared with a failed edit/i',
    ];

    /** Failed QA checks, by id. */
    private const CHECKS = [
        'residual' => 'residual',
        'fonts' => 'font_glyphs_missing',
        'text_mupdf' => 'render_mismatch',
        'text_pdfminer' => 'render_mismatch',
        'text_logical' => 'render_mismatch',
        'text' => 'render_mismatch',
        'render' => 'render_mismatch',
        'raster' => 'render_mismatch',
        'untouched_pages' => 'render_mismatch',
        'geometry' => 'render_mismatch',
        'overlap' => 'render_mismatch',
        'visibility' => 'render_mismatch',
        'tags' => 'render_mismatch',
        // The file's own structure: a PDF's pages and objects, a Word package's parts.
        'structure' => 'render_mismatch',
        'package' => 'render_mismatch',
        // An Arabic word written in the engine's fallback font, the document's own lacking a
        // letter form (0.5.3.7): the change is made, and worth a look - not a missing glyph.
        'arabic_glyphs' => 'review_needed',
        // A gap opened inside a word, or an underline left away from its text, after the edit
        // (0.5.3.6; «למקו ם»): the line as drawn does not match what was written.
        'line_layout' => 'render_mismatch',
    ];

    /** The engine's skip codes (`skipped[].reason_code`, README "Reason codes"). */
    private const ENGINE_CODES = [
        'font_missing_glyphs' => 'font_glyphs_missing',
        'glyph_not_reencodable' => 'font_glyphs_missing',
        'insert_no_font' => 'font_glyphs_missing',
        'fill_line_too_short' => 'no_room',
        'insert_no_space' => 'no_room',
        'styled_text' => 'render_mismatch',
        'styled_fill_line' => 'render_mismatch',
        'fill_line_unredrawable' => 'render_mismatch',
        'line_shared_with_failed_edit' => 'render_mismatch',
        'overlapping_edits' => 'render_mismatch',
        'match_not_contiguous' => 'render_mismatch',
        'chars_not_found' => 'render_mismatch',
        'no_text_run' => 'render_mismatch',
        // Left for a person, not failures of the engine: an Arabic line
        // (0.5.0 reports it with a replacement), an occurrence awaiting a
        // decision, and an edit another one partly covered.
        'arabic_review_only' => 'review_needed',
        'needs_decision' => 'review_needed',
        'overlaps_other_edit' => 'review_needed',
        // The full old name is there but could not be edited as one name
        // (glued to a URL, spelled another way, cut at a line end; 0.5.2).
        'name_unedited' => 'review_needed',
        // A new line with nowhere in the file to go (no footer or form code
        // beside which to put it), and one put inside a text box or a table
        // cell (Word, 0.5.3.2: made, worth a look): for a person, not faults.
        'insert_no_anchor' => 'review_needed',
        'insert_in_frame' => 'review_needed',
        // Left for a person too (0.5.3.2): a replacement whose Hebrew an
        // independent check could not confirm is never written; an
        // occurrence kept as decided, or a longer form the plan has no
        // replacement for; a kind of change this format does not take.
        'grammar_unverified' => 'review_needed',
        'kept_by_decision' => 'review_needed',
        'no_replacement' => 'review_needed',
        'rule_not_supported' => 'review_needed',
        // Failures of the engine's own: the emblem could not be found in the
        // page's drawing or replaced, or a line edit failed some other way.
        'logo_not_located' => 'render_mismatch',
        'logo_failed' => 'render_mismatch',
        'line_edit_failed' => 'render_mismatch',
        // A replaced text whose shadow or other effect is drawn as a picture the change left as it
        // was (t715's address): the text was replaced, the line as drawn does not show it as
        // written - the drawing disagrees, as an inconsistent shadow does. Never «נשאר כמו שהוא».
        'text_picture_effect' => 'render_mismatch',
        'no_room' => 'no_room',
        'ltr_line' => 'ltr_line',
    ];

    /** The engine's `note_codes`. */
    private const ENGINE_NOTES = [
        'fallback_font_line' => 'font_fallback_new_line',
        // Digits of a new number drawn from a font that has them: a font note too.
        'fallback_digits' => 'font_fallback_new_line',
        'faux_bold' => 'faux_bold',
        // About the PDF itself (0.5.3.11), also on an unchanged answer, never lowering its grade: pages
        // that are only an image (nothing in them searched or changed), a damaged file the engine
        // repaired on opening, and an original that restricted printing or changes, saved without it.
        'scanned_pages' => 'scanned_pages',
        'repaired_file' => 'repaired_file',
        'restrictions_dropped' => 'restrictions_dropped',
    ];

    /** Hebrew reasons, for an engine answer that carries nothing else. */
    private const HEBREW = [
        'font_glyphs_missing' => '/הגופן המוטמע במסמך חסר אותיות|גופן מוטמע עם כל האותיות|לא ניתן להזיז תו בשורה/u',
        'no_room' => '/אין מספיק מקום בשורה|קו המילוי יתקצר|אין מקום פנוי|לא נמצאה שורת תחתית/u',
        'ltr_line' => '/שורה בכיוון משמאל לימין/u',
        'residual' => '/נותרו מופעים/u',
        'render_mismatch' => '/טקסט מעוצב|קו מילוי מעוצב|השורה משותפת לשינוי שנכשל/u',
    ];

    /** Engine info notes (Hebrew), by code. */
    private const NOTES = [
        'font_fallback_new_line' => '/גופן חלופי/u',
        'faux_bold' => '/בהדגשה|מודגשות/u',
        'scanned_pages' => '/עמודים סרוקים/u',
        'repaired_file' => '/הקובץ היה פגום/u',
        'restrictions_dropped' => '/הגביל הדפסה או שינוי/u',
    ];

    /**
     * @param  array<string, mixed>  $result  the `/v1/apply` answer
     * @return list<string>
     */
    public static function fromEngine(array $result): array
    {
        $qa = is_array($result['qa'] ?? null) ? $result['qa'] : [];

        // Engine 0.4.1+ names its reasons (`check_<id>`, skip codes) and its
        // notes (`note_codes`); both are mapped onto the vocabulary above.
        if (is_array($qa['reason_codes'] ?? null)) {
            $raw = array_values(array_filter($qa['reason_codes'], 'is_string'));
            $codes = array_map(self::fromEngineCode(...), $raw);

            // A residual left only by lines the engine reports and never
            // edits (an Arabic line) is a review, not a technical failure.
            if (in_array('arabic_review_only', $raw, true) && array_diff($codes, [...self::NOT_TECHNICAL, 'residual']) === []) {
                $codes = array_values(array_diff($codes, ['residual']));
            }

            foreach ((array) ($qa['note_codes'] ?? []) as $note) {
                if (is_string($note) && isset(self::ENGINE_NOTES[$note])) {
                    $codes[] = self::ENGINE_NOTES[$note];
                }
            }

            return self::unique($codes);
        }

        $codes = [];

        foreach ((array) ($qa['checks'] ?? []) as $check) {
            if (is_array($check) && ! ($check['ok'] ?? $check['passed'] ?? true)) {
                $codes[] = self::CHECKS[$check['id'] ?? ''] ?? 'engine_error';
            }
        }

        foreach ((array) ($result['skipped'] ?? []) as $skip) {
            if (! is_array($skip) || in_array($skip['reason'] ?? null, self::NOT_FAILURES, true)) {
                continue;
            }
            if (! ($skip['requested'] ?? true)) {
                continue;
            }
            $codes[] = self::match(self::SKIP_PATTERNS, (string) ($skip['reason'] ?? ''))
                ?? self::match(self::HEBREW, (string) ($skip['reason_he'] ?? ''))
                ?? 'engine_error';
        }

        // Nothing structured to read, yet the engine was not satisfied.
        if ($codes === [] && in_array($qa['grade'] ?? null, ['yellow', 'red'], true)) {
            foreach ((array) ($qa['reasons_he'] ?? []) as $reason) {
                $codes[] = self::match(self::HEBREW, (string) $reason) ?? 'engine_error';
            }
        }

        foreach ((array) ($qa['notes_he'] ?? []) as $note) {
            if (($code = self::match(self::NOTES, (string) $note)) !== null) {
                $codes[] = $code;
            }
        }

        return self::unique($codes);
    }

    /**
     * @param  list<string>  $codes
     * @return list<string>
     */
    public static function unique(array $codes): array
    {
        return array_values(array_unique($codes));
    }

    /** One of the engine's own codes, in this vocabulary; one it does not know is `engine_error`. */
    public static function fromEngineCode(string $code): string
    {
        if (in_array($code, [...self::POLICY, ...self::TECHNICAL, ...self::INFO], true)) {
            return $code;
        }

        if (str_starts_with($code, 'check_')) {
            return self::CHECKS[substr($code, 6)] ?? 'engine_error';
        }

        return self::ENGINE_CODES[$code] ?? 'engine_error';
    }

    /**
     * Every engine code this side reads: the skip and caution codes
     * (`skipped[].reason_code`, `qa.reason_codes`), the QA check ids
     * (`check_<id>`) and the note codes. A code outside these is read as
     * a technical problem; a test keeps the engine's own list inside them.
     *
     * @return array{skips: list<string>, checks: list<string>, notes: list<string>}
     */
    public static function engineVocabulary(): array
    {
        return [
            'skips' => array_values(array_unique([...array_keys(self::ENGINE_CODES), ...self::NOT_FAILURES])),
            'checks' => array_keys(self::CHECKS),
            'notes' => array_keys(self::ENGINE_NOTES),
        ];
    }

    /**
     * @param  array<string, string>  $patterns
     */
    private static function match(array $patterns, string $text): ?string
    {
        if ($text === '') {
            return null;
        }

        foreach ($patterns as $code => $pattern) {
            if (preg_match($pattern, $text) === 1) {
                return $code;
            }
        }

        return null;
    }
}
