<?php

namespace App\Service\Studio;

/**
 * The engine's Hebrew as any library may be told it. The engine was written
 * for one organisation's renaming and some of its sentences say so ("השם
 * הישן", "הלוגו הישן", its emblem by name); people see what it means for
 * their own change instead. By the engine's codes where it gives one, else
 * by its exact words, then by the few phrases that name that organisation's
 * case.
 */
final class StudioEngineText
{
    /** A name the engine could not edit as one (`unedited`), by its code. */
    private const UNEDITED = [
        'glued' => 'הנוסח צמוד לטקסט אחר (למשל לכתובת אתר) ולא הוחלף – לבדיקה ידנית',
        'variant' => 'הנוסח כתוב בצורה שאינה במתווה ולא הוחלף – לבדיקה ידנית',
        'line_end' => 'הנוסח נחתך בסוף השורה ולא הוחלף – לבדיקה ידנית',
    ];

    /** Skips by their code. */
    private const SKIPS = [
        'logo_not_located' => 'לא הצלחנו לאתר את הלוגו בעמוד',
        'logo_failed' => 'לא הצלחנו להחליף את הלוגו. המקור נשמר.',
        'grammar_unverified' => 'לא היינו בטוחים בצורה הדקדוקית של הנוסח החדש כאן, ולכן השארנו לבדיקה',
    ];

    /**
     * Sentences by their exact words: every one the engine (0.5.3.1, and the
     * post-demo ones already written) says that assumes one organisation's
     * rename, or reads as jargon. From A's inventory of the engine's strings
     * (October 17).
     */
    private const SENTENCES = [
        // check_residual, passed
        'לא נותרו מופעים של השם הישן או הלוגו הישן' => 'בדקנו שכל השינויים בוצעו ולא נשאר מה לשנות',
        // logo_not_located
        'לא ניתן לאתר את הלוגו הישן' => self::SKIPS['logo_not_located'],
        'החלפת הלוגו נכשלה' => self::SKIPS['logo_failed'],
        // name_unedited, by its text when its code is not at hand
        'השם הישן צמוד לטקסט אחר (למשל לכתובת אתר) ולא הוחלף – לבדיקה ידנית' => self::UNEDITED['glued'],
        'השם הישן כתוב בצורה שאינה בתוכנית ולא הוחלף – לבדיקה ידנית' => self::UNEDITED['variant'],
        'השם הישן נחתך בסוף השורה ולא הוחלף – לבדיקה ידנית' => self::UNEDITED['line_end'],
        // kind partial_name (a match's note, and its no_replacement skip)
        'צורה ארוכה של השם שאינה מופיעה בתוכנית – לבדיקה' => 'צורה ארוכה יותר של הנוסח, שאינה במתווה – לבדיקה',
        // arabic_review_only of an Arabic name, and an Arabic name's match note
        'שם בערבית – מסומן לבדיקה ידנית ואינו משתנה אוטומטית' => 'נוסח בערבית – מסומן לבדיקה ידנית ואינו משתנה אוטומטית',
        'שם הארגון בערבית – לבדיקה ידנית בלבד' => 'נוסח בערבית – לבדיקה ידנית בלבד',
        // a bare head waiting for a decision (no code in the record)
        "השם מופיע בלי ה' הידיעה – יש להכריע לפי ההקשר" => "הנוסח מופיע בלי ה' הידיעה – יש להכריע לפי ההקשר",
        // notes in a typesetter's words
        'אותיות מודגשות שחסרו בגופן המודגש נכתבו מהגופן הרגיל של המסמך בהדגשה' => 'אותיות מודגשות נכתבו בגופן הרגיל של הטופס עם הדגשה',
        'ספרות שחסרו בגופן המסמך נכתבו בגופן Liberation Sans, הזהה ל-Arial במידותיו' => 'ספרות שחסרו בגופן הטופס נכתבו בגופן תואם באותן מידות',
        // grammar_unverified, by its text when its code is not at hand
        "הנוסח החדש אינו עובר בדיקת דקדוק עצמאית (ה' הידיעה) – לא נכתב, לבדיקה ידנית" => self::SKIPS['grammar_unverified'],
        // text_picture_effect, in the engine's first wording: as it says it now
        'לטקסט שהוחלף יש צל או אפקט שמצויר כתמונה, והתמונה לא השתנתה – כדאי לבדוק את השורה' => 'לטקסט שהוחלף יש צל או עיצוב שמצויר כתמונה, והתמונה לא השתנתה. כדאי לבדוק את השורה.',
        // insert_no_anchor in a PDF: the last page has no line to align the new one with
        'לא נמצאה שורת תחתית למקם מעליה' => 'לא נמצאה בעמוד האחרון שורה שאפשר להוסיף מעליה את השורה החדשה',
        // insert_no_anchor in a Word file
        'לא נמצאו בקובץ קוד טופס או כותרת תחתונה שלידם אפשר להוסיף את השורה החדשה' => 'לא נמצאה בקובץ כותרת תחתונה שלידה אפשר להוסיף את השורה החדשה',
        // errors that speak of a service rather than of us
        'שירות ההמרה אינו זמין' => 'לא הצלחנו להמיר את הקובץ כרגע. נסו שוב בעוד כמה דקות.',
        'שגיאה פנימית בעיבוד המסמך' => 'משהו השתבש אצלנו בעיבוד הטופס. נסו שוב בעוד כמה דקות.',
        // QA checks as a person reads them in the viewer: what we checked, or what we found
        'שאר העמודים זהים לחלוטין למקור' => 'בדקנו ששאר העמודים זהים למקור',
        'עמוד שלא היה אמור להשתנות השתנה' => 'מצאנו שינוי בעמוד שלא היה אמור להשתנות',
        'הטקסט אחרי השינוי תואם בדיוק את התוכנית' => 'בדקנו שהטקסט החדש מופיע בדיוק כמו במתווה',
        'הטקסט שחולץ אחרי השינוי שונה מהצפוי' => 'הטקסט אחרי השינוי שונה ממה שתכננו',
        'כל שורה שנערכה נקראת בדיוק כמתוכנן' => 'בדקנו שכל שורה ששינינו נקראת בדיוק כמו במתווה',
        'שורה שנערכה אינה נקראת כמתוכנן' => 'שורה ששינינו לא נקראת כמו שתכננו',
        'בדיקה בכלי שני: שאר הטקסט לא השתנה' => 'בדקנו שוב, בדרך נוספת, ששאר הטקסט לא השתנה',
        'כלי חילוץ שני מצא שינוי בטקסט שלא תוכנן' => 'בבדיקה נוספת מצאנו שינוי בטקסט שלא תכננו',
        'בדיקה שנייה לא זמינה' => 'הבדיקה הנוספת לא הייתה זמינה הפעם',
        'הבודק השני לא הצליח לקרוא את הקובץ' => 'בבדיקה הנוספת לא הצלחנו לקרוא את הקובץ',
        'כל האותיות החדשות בגופן המקורי ובגודל המקורי' => 'בדקנו שהאותיות החדשות באותו גופן ובאותו גודל כמו במקור',
        'נמצאה אות בגופן או בגודל שגוי' => 'מצאנו אות בגופן או בגודל שונים מהמקור',
        'אין טקסט חדש שנכתב על גבי טקסט קיים' => 'בדקנו שהטקסט החדש לא נכתב על גבי טקסט קיים',
        'טקסט חדש נכתב על גבי טקסט קיים' => 'הטקסט החדש נכתב על גבי טקסט קיים',
        'הטקסט הערוך גלוי בדיוק כמו המקור' => 'בדקנו שהטקסט ששינינו גלוי בדיוק כמו במקור',
        'טקסט מוסתר נחשף או טקסט גלוי הוסתר' => 'טקסט שהיה מוסתר נחשף, או טקסט גלוי הוסתר',
        'המיקום והגודל נשמרו, ואין חפיפה עם תוכן אחר' => 'בדקנו שהמיקום והגודל נשמרו, ושאין חפיפה עם תוכן אחר',
        'אין שום שינוי חזותי מחוץ לאזורי השינוי' => 'בדקנו שבעמוד לא השתנה דבר מחוץ למקומות ששינינו',
        'נמצא שינוי חזותי מחוץ לאזורי השינוי' => 'מצאנו שינוי בעמוד מחוץ למקומות ששינינו',
        'מספר העמודים לא השתנה והקובץ תקין' => 'בדקנו שהקובץ תקין ושמספר העמודים לא השתנה',
        'כל הטקסט החדש משויך לתגי הנגישות' => 'בדקנו שהטקסט החדש נגיש לקוראי מסך, כמו שאר הטופס',
        'חלק מהטקסט החדש אינו מתויג לנגישות' => 'חלק מהטקסט החדש לא נגיש לקוראי מסך',
        'הקובץ המקורי אינו מתויג (נגישות)' => 'הקובץ המקורי לא היה מותאם לקוראי מסך מלכתחילה',
        'הקובץ תקין' => 'בדקנו שהקובץ תקין',
        'הטקסט תואם בדיוק את התוכנית' => 'בדקנו שהטקסט החדש מופיע בדיוק כמו במתווה',
        'נמצא שינוי לא צפוי בטקסט' => 'מצאנו שינוי בטקסט שלא תכננו',
        'מספר העמודים לא השתנה' => 'בדקנו שמספר העמודים לא השתנה',
        'מספר העמודים השתנה – יש לבדוק את הפריסה' => 'מספר העמודים השתנה – כדאי לבדוק את העימוד',
        'נותרו מופעים שלא הוחלפו' => 'נשארו מופעים שלא שינינו',
        // a library's items are forms (טפסים); the file stays a file
        'לא ניתן היה להציג את המסמך' => 'לא הצלחנו להציג את הטופס',
        'הגופן המוטמע במסמך חסר אותיות הדרושות לנוסח החדש' => 'הגופן המוטמע בטופס חסר אותיות הדרושות לנוסח החדש',
        'אין במסמך גופן מוטמע עם כל האותיות של השורה החדשה' => 'אין בטופס גופן מוטמע עם כל האותיות של השורה החדשה',
        'עיבוד המסמך ארך זמן רב מדי' => 'עיבוד הטופס ארך זמן רב מדי',
        'עיבוד המסמך נכשל' => 'עיבוד הטופס נכשל',
        'המסמך גדול מדי לעיבוד' => 'הטופס גדול מדי לעיבוד',
        'המרת המסמך ארכה זמן רב מדי' => 'המרת הקובץ ארכה זמן רב מדי',
        'המרת המסמך נכשלה' => 'המרת הקובץ נכשלה',
    ];

    /** Phrases inside any other sentence. */
    private const PHRASES = [
        'סמל הביטוח הלאומי' => 'סמל הארגון',
        'השם הישן' => 'הטקסט',
        'הלוגו הישן' => 'הלוגו',
        'בתוכנית' => 'במתווה',
        'התוכנית' => 'המתווה',
    ];

    /** The engine's names for a logo, never shown: `old_emblem`, `btl-emblem`, a Word media path. */
    private const LOGO_TOKENS = '/^(?:old_emblem(?:_glyph)?|new_emblem|btl-emblem|word\/media\/formy-asset-.*)$/u';

    /**
     * A change as the review shows it: a logo change as one line, never
     * the engine's names for the pictures.
     *
     * @param  array<string, mixed>  $change
     * @return array{before: ?string, after: ?string}
     */
    public static function change(array $change): array
    {
        $before = is_string($change['before'] ?? null) ? $change['before'] : null;
        $after = is_string($change['after'] ?? null) ? $change['after'] : null;
        $logo = in_array($change['type'] ?? null, ['replace_logo', 'replace_image'], true)
            || ($before !== null && preg_match(self::LOGO_TOKENS, $before) === 1)
            || ($after !== null && preg_match(self::LOGO_TOKENS, $after) === 1);

        return $logo ? ['before' => null, 'after' => trans('studio.run.logo_replaced', [], 'he')] : ['before' => $before, 'after' => $after];
    }

    /**
     * Where a new line went in a Word file, in Hebrew: "every page" only
     * when it is on every page, else the pages it is not on.
     *
     * @param  array<string, mixed>  $change
     */
    public static function placement(array $change): ?string
    {
        $placement = $change['placement'] ?? null;
        if ($placement === 'before_form_code' || $placement === 'footer_every_page') {
            return trans('studio.run.placement.' . $placement, [], 'he');
        }
        if ($placement !== 'footer_some_pages') {
            return null;
        }

        $kinds = array_values(array_filter((array) ($change['not_on'] ?? []), 'is_string'));
        $named = array_values(array_intersect(['first', 'even'], $kinds));
        if ($named === [] || array_diff($kinds, $named) !== []) {
            return trans('studio.run.placement.some_pages', [], 'he');
        }

        return trans('studio.run.placement.footer_except', [
            'pages' => implode(' ו', array_map(static fn (string $kind) => trans('studio.run.placement.not_on.' . $kind, [], 'he'), $named)),
        ], 'he');
    }

    public static function generic(?string $text): ?string
    {
        if ($text === null || $text === '') {
            return $text;
        }

        return self::SENTENCES[trim($text)] ?? strtr($text, self::PHRASES);
    }

    /**
     * An item's QA as people see it: its reasons, notes, checks and skips.
     *
     * @param  array<string, mixed>  $qa
     * @return array<string, mixed>
     */
    public static function qa(array $qa): array
    {
        foreach (['reasons_he', 'notes_he'] as $key) {
            if (isset($qa[$key]) && is_array($qa[$key])) {
                $qa[$key] = array_values(array_unique(array_map(static fn ($text) => is_string($text) ? self::generic($text) : $text, $qa[$key])));
            }
        }
        if (isset($qa['checks']) && is_array($qa['checks'])) {
            $qa['checks'] = array_map(static fn ($check) => is_array($check) && is_string($check['label_he'] ?? null)
                ? ['label_he' => self::generic($check['label_he'])] + $check
                : $check, $qa['checks']);
        }
        if (isset($qa['skipped']) && is_array($qa['skipped'])) {
            $qa['skipped'] = array_map(static fn ($skip) => is_array($skip) ? ['reason_he' => self::skip($skip)] + $skip : $skip, $qa['skipped']);
        }

        return $qa;
    }

    /** @param  array<string, mixed>  $skip */
    public static function skip(array $skip): ?string
    {
        $code = $skip['reason_code'] ?? null;
        if ($code === 'name_unedited' && isset(self::UNEDITED[$skip['unedited'] ?? ''])) {
            return self::UNEDITED[$skip['unedited']];
        }
        if (is_string($code) && isset(self::SKIPS[$code])) {
            return self::SKIPS[$code];
        }

        return self::generic(is_string($skip['reason_he'] ?? null) ? $skip['reason_he'] : null);
    }
}
