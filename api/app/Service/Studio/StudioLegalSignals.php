<?php

namespace App\Service\Studio;

/**
 * Words that mark a sentence as a legal instrument rather than a mention of
 * the organisation: consents and confidentiality waivers, instructions to a
 * bank, declarations and undertakings, citations of a law.
 *
 * Used to decide which full-name occurrences are worth a model's judgment.
 * The statutory name did not change (National Insurance Law §1, §8), so the
 * name inside "נותן בזה את הסכמתי למוסד לביטוח לאומי…" may have to stay; the
 * name in a page header may not. Recall matters more than precision here: a
 * false hit costs one classification, a miss renames a legal text silently.
 */
class StudioLegalSignals
{
    private const PATTERNS = [
        'הסכמ', 'מסכים', 'מסכימה', 'ויתור', 'מוותר', 'מוותרת', 'סודיות', 'חיסיון', 'חסיון',
        'ייפוי כוח', 'יפוי כוח', 'ייפוי כח', 'יפוי כח', 'מייפה', 'מסמיך', 'מסמיכה', 'הסמכה', 'הרשאה', 'מורשה',
        'בנק', 'חשבון', 'הוראת קבע', 'הוראה לבנק', 'חיוב', 'זיכוי', 'יפקיד', 'הפקדה', 'יעביר', 'העברת',
        'מצהיר', 'מצהירה', 'הצהרה', 'הצהרת', 'מתחייב', 'מתחייבת', 'התחייבות', 'רשאי', 'רשאית',
        'הח"מ', 'הח״מ', 'החתום מטה', 'החתומה מטה', 'הנני', 'אני נותן', 'אני נותנת', 'נותן בזה', 'נותנת בזה',
        'מידע רפואי', 'רשומות', 'רופא', 'מוסר מידע', 'למסור', 'לקבל מידע', 'חוק', 'סעיף', 'תקנה', 'תקנות', 'פקודת',
        'בהתאם ל', 'על פי', 'עפ"י', 'עפ״י',
    ];

    public static function detect(string ...$texts): bool
    {
        $text = ' ' . implode(' ', $texts) . ' ';

        foreach (self::PATTERNS as $pattern) {
            if (str_contains($text, $pattern)) {
                return true;
            }
        }

        return false;
    }

    /** A law or regulation title immediately before the match: always kept. */
    public static function citesLaw(string $before): bool
    {
        return preg_match('/(?:^|\s)[ולבהש]?(?:חוק|תקנות|פקודת|סעיף)\s*$/u', trim($before)) === 1;
    }
}
