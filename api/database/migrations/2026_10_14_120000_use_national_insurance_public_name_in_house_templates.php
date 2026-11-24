<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * Carries National Insurance's public name, "הביטוח הלאומי", into the house
 * templates that were seeded with "המוסד לביטוח לאומי".
 *
 * ## Why a migration
 *
 * The catalog (`pageFallbacks.js`, exported to `local-catalog.json`) now uses
 * the name the institute has published under since 2021. `SeedLocalTemplatesCommand`
 * only inserts, so rows seeded before the change keep the old wording, and on a
 * template page the API row wins over the client fallback (`mergeWithFallback`).
 * Without this, /templates/form-501 and /templates/form-135 keep the old name in
 * production while every new environment gets the new one.
 *
 * ## What it touches
 *
 * Exact phrases in the four templates that carry them, column by column, as the
 * catalog now reads. None of the old phrases occurs in its replacement, so a
 * second run changes nothing, and a row an editor has reworded since seeding
 * keeps that wording: a phrase that is no longer there is not replaced. The JSON
 * columns are matched on whole string values or on phrases with no character
 * JSON escapes, so the stored formatting does not matter.
 */
return new class () extends Migration {
    /**
     * @var array<string, array<string, array<int, array{0: string, 1: string}>>>
     */
    public const REPLACEMENTS = [
        'employment-confirmation-letter-template' => [
            'description' => [
                ['עובדים נדרשים להציג אישור העסקה מול המוסד לביטוח לאומי, מול בנקים', 'עובדים נדרשים להציג אישור העסקה מול הביטוח הלאומי, מול בנקים'],
                ['הצגת ותק והכנסה מול המוסד לביטוח לאומי, בקשת משכנתא', 'הצגת ותק והכנסה מול הביטוח הלאומי, בקשת משכנתא'],
                ['ולצורך הצגתו בפני [המוסד לביטוח לאומי / הבנק / השגרירות / בעל הדירה]', 'ולצורך הצגתו בפני [הביטוח הלאומי / הבנק / השגרירות / בעל הדירה]'],
                ['<p>המוסד לביטוח לאומי מבקש לעיתים אישור מעסיק', '<p>הביטוח הלאומי מבקש לעיתים אישור מעסיק'],
                ['מה שהבנק, המוסד לביטוח לאומי או השגרירות מבקשים לקבל', 'מה שהבנק, הביטוח הלאומי או השגרירות מבקשים לקבל'],
            ],
            'questions' => [
                ['עובדים נדרשים להציג אותו מול המוסד לביטוח לאומי, מול בנקים', 'עובדים נדרשים להציג אותו מול הביטוח הלאומי, מול בנקים'],
                ['הוא טופס ייעודי של המוסד לביטוח לאומי שהמעסיק ממלא', 'הוא טופס ייעודי של הביטוח הלאומי שהמעסיק ממלא'],
            ],
            'structure' => [
                // The "למי מיועד האישור" option, as a whole JSON string value.
                ['"המוסד לביטוח לאומי"', '"הביטוח הלאומי"'],
            ],
        ],
        'form-135' => [
            'description' => [
                ['<li>אישורים על תשלומים רלוונטיים מהמוסד לביטוח לאומי.</li>', '<li>אישורים על תשלומים רלוונטיים מהביטוח הלאומי.</li>'],
            ],
            'structure' => [
                ['"תשלומים רלוונטיים מהמוסד לביטוח לאומי"', '"תשלומים רלוונטיים מהביטוח הלאומי"'],
            ],
        ],
        'form-501' => [
            'short_description' => [
                ['להחזרת תגמולי מילואים מהמוסד לביטוח לאומי. הורידו את ה-PDF הרשמי', 'להחזרת תגמולי מילואים מהביטוח הלאומי. הורידו את ה-PDF הרשמי'],
            ],
            'description' => [
                ['<p>טופס 501 הוא טופס רשמי של המוסד לביטוח לאומי שבאמצעותו', '<p>טופס 501 הוא טופס רשמי של הביטוח הלאומי (בעבר: המוסד לביטוח לאומי) שבאמצעותו'],
                ['<p>טופס 501 הוא טופס של המוסד לביטוח לאומי. Formy אינה שירות ממשלתי ואינה תחליף להנחיות הרשמיות.', '<p>טופס 501 הוא טופס של הביטוח הלאומי. Formy אינה שירות ממשלתי, אינה קשורה לביטוח הלאומי ואינה מאושרת על ידו, ואינה תחליף להנחיות הרשמיות.'],
                ['rel="noopener">המוסד לביטוח לאומי</a>', 'rel="noopener">הביטוח הלאומי</a>'],
                ['ייעוץ מס או תחליף להנחיות המוסד לביטוח לאומי. כללי הזכאות', 'ייעוץ מס או תחליף להנחיות הביטוח הלאומי. כללי הזכאות'],
            ],
        ],
        'termination-letter-template' => [
            'description' => [
                ['לממש זכויות מול המוסד לביטוח לאומי, ובהן דמי אבטלה', 'לממש זכויות מול הביטוח הלאומי, ובהן דמי אבטלה'],
                ['">דמי אבטלה</a> מהמוסד לביטוח לאומי, על העובד/ת', '">דמי אבטלה</a> מהביטוח הלאומי, על העובד/ת'],
            ],
        ],
    ];

    public function up(): void
    {
        foreach (self::REPLACEMENTS as $slug => $columns) {
            $rows = DB::table('templates')->where('slug', $slug)->get(['id', ...array_keys($columns)]);

            foreach ($rows as $row) {
                $changes = [];

                foreach ($columns as $column => $pairs) {
                    $value = $row->{$column};

                    if (! is_string($value)) {
                        continue;
                    }

                    $replaced = str_replace(array_column($pairs, 0), array_column($pairs, 1), $value);

                    if ($replaced !== $value) {
                        $changes[$column] = $replaced;
                    }
                }

                if ($changes !== []) {
                    DB::table('templates')->where('id', $row->id)->update($changes);
                }
            }
        }
    }

    public function down(): void
    {
        // The old wording is in git history. Writing it back would undo a
        // correction, not a schema change.
    }
};
