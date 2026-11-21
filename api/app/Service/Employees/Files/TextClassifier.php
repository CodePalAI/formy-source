<?php

namespace App\Service\Employees\Files;

use App\Models\Employees\EmployeeDocumentType;
use App\Service\Employees\IsraeliId;

/**
 * The deterministic half of smart filing: which document a page is, read
 * from its text alone. Always on, no provider, no network.
 *
 * Each catalog key has Hebrew phrases with weights (a title such as
 * "אישור ניהול חשבון" is strong, a word such as "בנק" is weak); a type's own
 * name counts as a strong phrase, so a custom type is found by its name. The
 * best score becomes a confidence that drops when a second type is close.
 *
 * Text from a PDF's text layer sometimes comes out in visual order, every
 * Hebrew word reversed; each phrase is looked for both ways.
 */
class TextClassifier
{
    private const STRONG = 3.0;

    private const MEDIUM = 1.5;

    private const WEAK = 0.75;

    /** Below this score nothing is proposed. */
    private const MIN_SCORE = 1.5;

    /** @var array<string, array<string, float>> */
    private const PHRASES = [
        'id_card' => [
            'תעודת זהות' => self::STRONG, 'identity card' => self::STRONG,
            'מדינת ישראל' => self::MEDIUM, 'תאריך הנפקה' => self::MEDIUM, 'מקום לידה' => self::MEDIUM,
            'שם האב' => self::MEDIUM, 'שם האם' => self::MEDIUM, 'ספח' => self::MEDIUM, 'state of israel' => self::MEDIUM,
            'מספר זהות' => self::WEAK, 'תאריך לידה' => self::WEAK, 'שם משפחה' => self::WEAK, 'שם פרטי' => self::WEAK,
        ],
        'bank' => [
            'אישור ניהול חשבון' => self::STRONG, 'אישור על ניהול חשבון' => self::STRONG, "צ'ק מבוטל" => self::STRONG, 'שיק מבוטל' => self::STRONG,
            'מספר חשבון' => self::MEDIUM, "מס' חשבון" => self::MEDIUM, 'מספר סניף' => self::MEDIUM, 'בעל החשבון' => self::MEDIUM,
            'בעלי החשבון' => self::MEDIUM, 'לפקודת' => self::MEDIUM, 'iban' => self::MEDIUM,
            'סניף' => self::WEAK, 'בנק' => self::WEAK, 'חשבון' => self::WEAK,
        ],
        'form_101' => [
            'טופס 101' => self::STRONG, 'כרטיס עובד' => self::STRONG, 'פקודת מס הכנסה' => self::STRONG,
            'נקודות זיכוי' => self::MEDIUM, 'תיאום מס' => self::MEDIUM, 'פרטי המעסיק' => self::MEDIUM, 'פרטי העובד' => self::MEDIUM,
            'רשות המסים' => self::MEDIUM,
            'מס הכנסה' => self::WEAK,
        ],
        'police' => [
            'משטרת ישראל' => self::STRONG, 'עבירות מין' => self::STRONG, 'רישום פלילי' => self::STRONG, 'המרשם הפלילי' => self::STRONG,
            'מניעת העסקה' => self::STRONG,
            'אישור משטרה' => self::MEDIUM, 'מוסדות מסוימים' => self::MEDIUM,
            'משטרה' => self::WEAK,
        ],
        'pension' => [
            'קרן פנסיה' => self::STRONG, 'טופס הצטרפות' => self::STRONG, 'פנסיה מקיפה' => self::STRONG, 'בקשת הצטרפות' => self::STRONG,
            'קופת גמל' => self::MEDIUM, 'מסלול השקעה' => self::MEDIUM, 'דמי ניהול' => self::MEDIUM, 'ביטוח מנהלים' => self::MEDIUM,
            'פנסיה' => self::WEAK, 'עמית' => self::WEAK, 'הפקדות' => self::WEAK,
        ],
        'contract' => [
            'הסכם העסקה' => self::STRONG, 'חוזה העסקה' => self::STRONG, 'חוזה עבודה' => self::STRONG, 'הסכם עבודה' => self::STRONG,
            'תקופת ניסיון' => self::MEDIUM, 'הודעה מוקדמת' => self::MEDIUM, 'שכר לשעה' => self::MEDIUM, 'תנאי העסקה' => self::MEDIUM,
            'המעסיק' => self::WEAK, 'העובד' => self::WEAK,
        ],
        'relatives' => [
            'קרובי משפחה' => self::STRONG, 'קרוב משפחה' => self::STRONG,
            'קרבה' => self::MEDIUM,
        ],
        'confidentiality' => [
            'שמירת סודיות' => self::STRONG, 'התחייבות לסודיות' => self::STRONG,
            'סודיות' => self::MEDIUM, 'מידע סודי' => self::MEDIUM,
        ],
        'conflict' => [
            'ניגוד עניינים' => self::STRONG,
            'עיסוק נוסף' => self::MEDIUM, 'מקום עבודה נוסף' => self::MEDIUM,
        ],
        'afterschool' => [
            'צהרונים' => self::STRONG, 'צהרון' => self::STRONG,
            'ימי עבודה' => self::MEDIUM, 'שעות עבודה' => self::WEAK,
        ],
    ];

    /** Words that put an ID-card page on the appendix (ספח) rather than the card. */
    private const APPENDIX = ['ספח', 'כתובת', 'מען', 'ישוב', 'שם בן הזוג', 'בן/בת זוג', 'ילדים'];

    private const BANKS = [
        'בנק הפועלים', 'בנק לאומי', 'בנק דיסקונט', 'מזרחי טפחות', 'הבינלאומי', 'בנק מרכנתיל', 'בנק יהב', 'בנק ירושלים',
        'בנק מסד', 'אוצר החייל', 'בנק הדואר', 'וואן זירו', 'one zero',
    ];

    /**
     * The document a page's text is, among the given types.
     *
     * @param  iterable<EmployeeDocumentType>  $types
     * @return array{type: EmployeeDocumentType, key: string, confidence: float, part_key: ?string}|null
     */
    public function classify(?string $text, iterable $types): ?array
    {
        $text = self::normalize((string) $text);
        if (mb_strlen($text) < 4) {
            return null;
        }

        $scores = [];
        foreach ($types as $type) {
            $score = 0.0;
            foreach ($this->phrasesFor($type) as $phrase => $weight) {
                if (self::contains($text, $phrase)) {
                    $score += $weight;
                }
            }
            if ($score > 0) {
                $scores[] = ['type' => $type, 'score' => $score];
            }
        }

        if ($scores === []) {
            return null;
        }

        usort($scores, fn ($a, $b) => $b['score'] <=> $a['score']);
        $best = $scores[0];
        if ($best['score'] < self::MIN_SCORE) {
            return null;
        }

        $runnerUp = $scores[1]['score'] ?? 0.0;
        $confidence = min(0.95, 0.4 + 0.12 * $best['score']);
        if ($runnerUp > 0 && ($best['score'] - $runnerUp) / $best['score'] < 0.25) {
            // Two documents read alike: say so rather than pick one.
            $confidence *= 0.7;
        }

        $type = $best['type'];

        return [
            'type' => $type,
            'key' => self::keyOf($type),
            'confidence' => round($confidence, 2),
            'part_key' => $this->partFor($type, $text),
        ];
    }

    /**
     * Facts the text states plainly, for the ID check and the reviewer: an ID
     * number only next to its label and only when its check digit holds; a
     * bank or a pension fund only by its name.
     *
     * @return array<string, string>
     */
    public function facts(?string $text): array
    {
        $plain = self::normalize((string) $text);
        if ($plain === '') {
            return [];
        }

        $facts = [];
        if (preg_match_all('/(?:מספר זהות|מס\' זהות|ת"ז|ת\.ז\.?|תעודת זהות|id number|identity number)\D{0,20}(\d[\d\s-]{6,12}\d)/u', $plain, $matches)) {
            foreach ($matches[1] as $candidate) {
                $digits = preg_replace('/\D/', '', $candidate) ?? '';
                if (strlen($digits) >= 5 && strlen($digits) <= 9 && IsraeliId::isValid($digits)) {
                    $facts['id_number'] = (string) IsraeliId::normalize($digits);
                    break;
                }
            }
        }

        foreach (self::BANKS as $bank) {
            if (self::contains($plain, $bank)) {
                $facts['bank_name'] = $bank;
                break;
            }
        }

        if (preg_match('/(?:מספר|מס\'?)\s*(?:ה)?חשבון\s*[:\-]?\s*(\d[\d\-\/]{2,14}\d)/u', $plain, $m)) {
            $facts['account'] = $m[1];
        }
        if (preg_match('/סניף\s*(?:מספר|מס\'?)?\s*[:\-]?\s*(\d{2,4})(?!\d)/u', $plain, $m)) {
            $facts['branch'] = $m[1];
        }

        foreach ((array) config('employees.pension.funds', []) as $fund) {
            $name = (string) ($fund['name'] ?? '');
            if ($name !== '' && self::contains($plain, self::normalize($name))) {
                $facts['fund_name'] = $name;
                break;
            }
        }

        return $facts;
    }

    /** The key a type is filed under: its catalog key, or `type_{id}` for the organisation's own. */
    public static function keyOf(EmployeeDocumentType $type): string
    {
        return $type->key !== null && $type->key !== '' ? (string) $type->key : 'type_' . $type->id;
    }

    /** Lower case, no niqqud, plain quote marks, single spaces. */
    public static function normalize(string $text): string
    {
        $text = strtr($text, [
            '״' => '"', '׳' => "'", '“' => '"', '”' => '"', '„' => '"', '’' => "'", '‘' => "'", '`' => "'", '־' => '-',
        ]);
        $text = preg_replace('/[\x{0591}-\x{05C7}]/u', '', $text) ?? $text;
        $text = mb_strtolower($text);
        $text = preg_replace('/\s+/u', ' ', $text) ?? $text;

        return trim($text);
    }

    /** @return array<string, float> */
    private function phrasesFor(EmployeeDocumentType $type): array
    {
        $phrases = self::PHRASES[(string) $type->key] ?? [];

        if ($type->key === 'pension') {
            foreach ((array) config('employees.pension.funds', []) as $fund) {
                $name = self::normalize((string) ($fund['name'] ?? ''));
                if ($name !== '') {
                    $phrases[$name] = self::MEDIUM;
                }
            }
        }

        $name = self::normalize((string) $type->name);
        if (mb_strlen($name) >= 4) {
            $phrases[$name] = max($phrases[$name] ?? 0.0, self::STRONG);
        }

        $normalized = [];
        foreach ($phrases as $phrase => $weight) {
            $normalized[self::normalize((string) $phrase)] = $weight;
        }

        return $normalized;
    }

    private function partFor(EmployeeDocumentType $type, string $text): ?string
    {
        $parts = collect($type->parts ?? [])->pluck('key')->filter()->values()->all();
        if ($parts === []) {
            return null;
        }

        if ($type->key === 'id_card' && in_array('appendix', $parts, true)) {
            foreach (self::APPENDIX as $word) {
                if (self::contains($text, $word)) {
                    return 'appendix';
                }
            }

            return in_array('front', $parts, true) ? 'front' : null;
        }

        return count($parts) === 1 ? (string) $parts[0] : null;
    }

    private static function contains(string $text, string $phrase): bool
    {
        if ($phrase === '') {
            return false;
        }
        if (str_contains($text, $phrase)) {
            return true;
        }

        $reversed = implode('', array_reverse(mb_str_split($phrase)));

        return preg_match('/\p{Hebrew}/u', $phrase) === 1 && str_contains($text, $reversed);
    }
}
