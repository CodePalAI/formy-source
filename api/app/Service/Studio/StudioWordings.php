<?php

namespace App\Service\Studio;

/**
 * The wordings forms use for the same field, fixed in code: "באילו ניסוחים
 * מופיע 'מספר זהות'?" compares the same wordings every time it is asked, so
 * its numbers do not move with the model's choice of which to try.
 */
class StudioWordings
{
    /** Each family in the order its answer lists it; the first is the plain one. */
    public const FAMILIES = [
        'id_number' => ['מספר זהות', "מס' זהות", 'ת.ז.', 'תעודת זהות', 'מספר תעודת זהות', "מס' תעודת זהות"],
        'phone' => ['מספר טלפון', "מס' טלפון", 'טלפון', "טל'"],
        'fax' => ['פקס', 'פקסימיליה', 'פאקס', 'מספר פקס'],
        'email' => ['דואר אלקטרוני', 'דוא"ל', 'אימייל', 'מייל'],
        'whatsapp' => ['וואטסאפ', 'ווטסאפ', 'WhatsApp'],
        'address' => ['כתובת', 'כתובת מגורים', 'מען'],
    ];

    /**
     * How forms say sending something by fax, each with how the library's
     * Arabic says it. A question that asks for one of them asks for all of
     * them, in this order, so its count does not move with which of them the
     * model thought of ("…לשלוח בפקס?": 122 or 107 forms, October 23).
     */
    public const BY_FAX = [
        'בפקס' => ['بالفاكس'],
        'בפקסימיליה' => ['بالفاكس'],
        'באמצעות פקס' => ['بواسطة الفاكس'],
        'באמצעות הפקס' => ['بواسطة الفاكس'],
    ];

    /**
     * Fax as the library's Arabic mentions it at all, matched with its
     * proclitics: «فاكس», «الفاكس», «بالفاكس», «بواسطة الفاكس», «رقم
     * الفاكس». A change that takes a way of sending by fax out of the Hebrew
     * says how many forms still mention fax in their Arabic.
     */
    public const FAX_AR = ['فاكس', 'الفاكس'];

    /** Whether a wording is one of the ways forms say "by fax". */
    public static function byFax(string $wording): bool
    {
        $key = self::key($wording);

        return collect(array_keys(self::BY_FAX))->contains(static fn (string $member) => self::key($member) === $key);
    }

    /**
     * The ways forms say "by fax", as a question's terms with their Arabic.
     *
     * @return list<array<string, mixed>>
     */
    public static function byFaxTerms(): array
    {
        return array_map(static fn (string $member, array $arabic) => [
            'phrase' => $member,
            'morphology' => 'he_prefixes',
            'digits_flexible' => false,
            'equivalents' => array_map(static fn (string $phrase) => ['language' => 'ar', 'phrase' => $phrase], $arabic),
        ], array_keys(self::BY_FAX), array_values(self::BY_FAX));
    }

    /**
     * The family the wordings asked about belong to, in its fixed order;
     * null when none does, and the model's own list stands. The first wording
     * decides, else any.
     *
     * @param  list<string>  $wordings
     * @return list<string>|null
     */
    public static function family(array $wordings): ?array
    {
        $keys = array_values(array_filter(array_map(static fn ($wording) => is_string($wording) ? self::key($wording) : '', $wordings)));
        if ($keys === []) {
            return null;
        }

        foreach ([[$keys[0]], $keys] as $candidates) {
            foreach (self::FAMILIES as $family) {
                $members = array_map([self::class, 'key'], $family);
                if (array_intersect($candidates, $members) !== []) {
                    return $family;
                }
            }
        }

        return null;
    }

    /**
     * The name of the family a wording is one of: a key of {@see FAMILIES},
     * or "by_fax" for one of the ways forms say sending by fax; null when it
     * is none's.
     */
    public static function familyOf(string $wording): ?string
    {
        $key = self::key($wording);
        foreach (self::FAMILIES as $name => $members) {
            if (in_array($key, array_map([self::class, 'key'], $members), true)) {
                return $name;
            }
        }

        return self::byFax($wording) ? 'by_fax' : null;
    }

    /**
     * Whether a text says a wording itself: as a word of its own, with the
     * prefixes Hebrew puts before it («ולפקס») and its plural ending, its
     * last letter no longer final before it («פקסים», «טלפונים»), never inside
     * a longer word («פקס» is not in «פקסימיליה»).
     */
    public static function says(string $text, string $wording): bool
    {
        $key = self::key($wording);
        if ($key === '') {
            return false;
        }
        $stem = (string) preg_replace_callback('/[ךםןףץ]$/u', static fn (array $final) => strtr($final[0], ['ך' => 'כ', 'ם' => 'מ', 'ן' => 'נ', 'ף' => 'פ', 'ץ' => 'צ']), $key);
        $word = '(?:' . preg_quote($key, '/') . '|' . preg_quote($stem, '/') . '(?:ים|ות))';

        return preg_match('/(?<![\p{L}\p{M}\p{N}])[ובכלמשה]{0,3}' . $word . '(?![\p{L}\p{M}\p{N}])/u', self::key($text)) === 1;
    }

    /** A wording as compared: spacing, quote marks and a closing full stop do not count. */
    private static function key(string $wording): string
    {
        $wording = strtr(StudioTextAnalyzer::canonical($wording), ['׳' => "'", '’' => "'", '`' => "'", '״' => '"', '“' => '"', '”' => '"']);

        return mb_strtolower(rtrim($wording, '.'));
    }
}
