<?php

namespace App\Service\Employees;

use App\Models\Employees\EmployeeDocumentType;
use App\Models\Employees\EmployeeSettings;
use App\Models\Workspace;
use Illuminate\Support\Facades\DB;

/**
 * The document catalog every workspace starts with (contract §7): ten types
 * under index numbers 100–190, with plain Hebrew instructions and, for the
 * three declarations and the after-school form, sample sub-forms the
 * organisation is expected to replace with its own wording.
 *
 * Runs the first time a workspace opens settings, the overview or the
 * catalog. Idempotent by key: a type the workspace already has (archived
 * included) is left alone, and so is an index number already in use.
 */
class CatalogSeeder
{
    public function ensure(Workspace|int $workspace): EmployeeSettings
    {
        $settings = EmployeeSettings::forWorkspace($workspace);
        if ($settings->catalog_seeded_at !== null) {
            return $settings;
        }

        // The settings row is the lock, so two first opens seed once.
        DB::transaction(function () use ($settings) {
            $locked = EmployeeSettings::query()->whereKey($settings->id)->lockForUpdate()->first();
            if ($locked === null || $locked->catalog_seeded_at !== null) {
                return;
            }
            $this->seed((int) $locked->workspace_id);
            $locked->forceFill(['catalog_seeded_at' => now()])->save();
        });

        return $settings->refresh();
    }

    /** Creates the missing catalog entries; returns how many were created. */
    public function seed(int $workspaceId): int
    {
        $existing = EmployeeDocumentType::query()->where('workspace_id', $workspaceId)->get(['key', 'index_number']);
        $keys = $existing->pluck('key')->filter()->all();
        $indexes = $existing->pluck('index_number')->map(fn ($n) => (int) $n)->all();
        $created = 0;

        foreach (self::catalog() as $position => $type) {
            if (in_array($type['key'], $keys, true) || in_array($type['index_number'], $indexes, true)) {
                continue;
            }

            EmployeeDocumentType::query()->create($type + [
                'workspace_id' => $workspaceId,
                'position' => ($position + 1) * 10,
            ]);
            $created++;
        }

        return $created;
    }

    /** @return list<array<string, mixed>> */
    public static function catalog(): array
    {
        $yesNo = [['id' => 'yes', 'name' => 'כן'], ['id' => 'no', 'name' => 'לא']];
        $declare = [
            'id' => 'declare',
            'name' => 'הפרטים שמסרתי נכונים ומלאים, ואעדכן על כל שינוי.',
            'type' => 'checkbox',
            'required' => true,
        ];

        return [
            [
                'index_number' => 100,
                'key' => 'contract',
                'name' => 'חוזה העסקה',
                'kind' => EmployeeDocumentType::KIND_CONTRACT,
                'signature_mode' => EmployeeDocumentType::SIGNATURE_CONFIRM,
                'requires_review' => false,
                'required_for' => EmployeeDocumentType::REQUIRED_ALL,
                'instructions' => 'קראו את החוזה שהוכן עבורכם. הפרטים שלכם כבר מופיעים בו.',
                'consent_text' => 'קראתי את החוזה ואני מאשר/ת את תנאיו.',
            ],
            [
                'index_number' => 110,
                'key' => 'form_101',
                'name' => 'טופס 101',
                'kind' => EmployeeDocumentType::KIND_UPLOAD,
                'signature_mode' => EmployeeDocumentType::SIGNATURE_NONE,
                'requires_review' => true,
                'required_for' => EmployeeDocumentType::REQUIRED_ALL,
                'due_rule' => ['type' => 'before_start', 'days' => 0],
                'instructions' => 'ממלאים את טופס 101 בדרך שהארגון מסר לכם (למשל במערכת השכר או בטופס הרשמי של רשות המסים), ומעלים כאן את הטופס החתום או צילום ברור שלו.',
                'example' => 'טופס 101 חתום, כל העמודים',
            ],
            [
                'index_number' => 120,
                'key' => 'relatives',
                'name' => 'הצהרה על קרובי משפחה',
                'kind' => EmployeeDocumentType::KIND_FILL,
                'signature_mode' => EmployeeDocumentType::SIGNATURE_DRAW,
                'requires_review' => true,
                'required_for' => EmployeeDocumentType::REQUIRED_ALL,
                'fields' => [
                    [
                        'id' => 'intro',
                        'name' => 'הסבר',
                        'type' => 'nf-text',
                        'content' => '<p>יש לפרט קרובי משפחה שעובדים בארגון או נותנים לו שירותים: בן/בת זוג, הורה, ילד/ה, אח/ות, וכן בני הזוג שלהם.</p>',
                    ],
                    [
                        'id' => 'has_relatives',
                        'name' => 'יש לך קרובי משפחה כאלה?',
                        'type' => 'select',
                        'required' => true,
                        'select' => ['options' => $yesNo],
                    ],
                    [
                        'id' => 'relatives',
                        'name' => 'קרובי משפחה',
                        'type' => 'repeater',
                        'required' => true,
                        'visible_when' => ['field' => 'has_relatives', 'equals' => 'כן'],
                        'repeater' => [
                            'fields' => [
                                ['id' => 'name', 'name' => 'שם מלא', 'type' => 'text', 'required' => true],
                                [
                                    'id' => 'relation',
                                    'name' => 'קרבה',
                                    'type' => 'select',
                                    'required' => true,
                                    'select' => ['options' => [
                                        ['id' => 'partner', 'name' => 'בן/בת זוג'],
                                        ['id' => 'parent', 'name' => 'הורה'],
                                        ['id' => 'child', 'name' => 'ילד/ה'],
                                        ['id' => 'sibling', 'name' => 'אח/ות'],
                                        ['id' => 'other', 'name' => 'אחר'],
                                    ]],
                                ],
                                ['id' => 'unit', 'name' => 'תפקיד ויחידה בארגון', 'type' => 'text', 'required' => true],
                            ],
                            'min_entries' => 1,
                            'max_entries' => 20,
                            'add_label' => 'להוסיף קרוב/ת משפחה',
                            'item_label' => 'קרוב/ת משפחה',
                        ],
                    ],
                    $declare,
                ],
            ],
            [
                'index_number' => 130,
                'key' => 'confidentiality',
                'name' => 'שמירת סודיות',
                'kind' => EmployeeDocumentType::KIND_FILL,
                'signature_mode' => EmployeeDocumentType::SIGNATURE_DRAW,
                'requires_review' => true,
                'required_for' => EmployeeDocumentType::REQUIRED_ALL,
                'fields' => [
                    [
                        'id' => 'terms',
                        'name' => 'התחייבות לשמירת סודיות',
                        'type' => 'nf-text',
                        'content' => '<p>בעבודה בארגון נחשפים למידע שאינו פומבי: פרטים על ילדים ועל הוריהם, על אנשי הצוות ועל הארגון עצמו. את המידע הזה שומרים בסוד, ומוסרים אותו רק למי שצריך אותו לצורך העבודה.</p>'
                            . '<p>אין להשתמש במידע שנחשפתם אליו בעבודה לשום מטרה אחרת, אין להעתיק אותו ואין להוציא אותו מהארגון, גם לא ברשתות החברתיות.</p>'
                            . '<p>ההתחייבות לשמור על סודיות נמשכת גם אחרי שהעבודה בארגון מסתיימת.</p>',
                    ],
                    [
                        'id' => 'agree',
                        'name' => 'קראתי ואני מתחייב/ת לשמור על סודיות כמפורט למעלה.',
                        'type' => 'checkbox',
                        'required' => true,
                    ],
                ],
            ],
            [
                'index_number' => 140,
                'key' => 'conflict',
                'name' => 'הצהרה על ניגוד עניינים',
                'kind' => EmployeeDocumentType::KIND_FILL,
                'signature_mode' => EmployeeDocumentType::SIGNATURE_DRAW,
                'requires_review' => true,
                'required_for' => EmployeeDocumentType::REQUIRED_ALL,
                'fields' => [
                    [
                        'id' => 'has_conflict',
                        'name' => 'יש לך עיסוק, תפקיד או עניין אחר שעלול ליצור ניגוד עניינים עם העבודה בארגון?',
                        'type' => 'select',
                        'required' => true,
                        'select' => ['options' => $yesNo],
                    ],
                    [
                        'id' => 'conflict_details',
                        'name' => 'פירוט',
                        'type' => 'text',
                        'multi_lines' => true,
                        'required' => true,
                        'visible_when' => ['field' => 'has_conflict', 'equals' => 'כן'],
                    ],
                    [
                        'id' => 'other_work',
                        'name' => 'את/ה עובד/ת גם במקום עבודה נוסף?',
                        'type' => 'select',
                        'required' => true,
                        'select' => ['options' => $yesNo],
                    ],
                    [
                        'id' => 'other_employer',
                        'name' => 'שם המעסיק והתפקיד',
                        'type' => 'text',
                        'required' => false,
                        'visible_when' => ['field' => 'other_work', 'equals' => 'כן'],
                    ],
                    $declare,
                ],
            ],
            [
                'index_number' => 150,
                'key' => 'police',
                'name' => 'אישור משטרה',
                'kind' => EmployeeDocumentType::KIND_UPLOAD,
                'signature_mode' => EmployeeDocumentType::SIGNATURE_DRAW,
                'requires_review' => true,
                'required_for' => EmployeeDocumentType::REQUIRED_ALL,
                'instructions' => 'מעלים את האישור ממשטרת ישראל (קובץ או צילום ברור), וחותמים במקום המסומן.',
                'consent_text' => 'אני מאשר/ת שהקובץ שאני מעלה הוא האישור שקיבלתי ממשטרת ישראל, ושהארגון רשאי לשמור אותו בתיק העובד שלי.',
                'parts' => [
                    ['key' => 'certificate', 'label' => 'האישור ממשטרת ישראל', 'capture' => 'any'],
                ],
            ],
            [
                'index_number' => 160,
                'key' => 'pension',
                'name' => 'טופס פנסיה',
                'kind' => EmployeeDocumentType::KIND_PENSION,
                'signature_mode' => EmployeeDocumentType::SIGNATURE_NONE,
                'requires_review' => true,
                'required_for' => EmployeeDocumentType::REQUIRED_ALL,
                'due_rule' => ['type' => 'monthly', 'day' => PensionDeadline::dueDay()],
                'instructions' => 'יש לך קרן פנסיה פעילה? העלו את טופס ההצטרפות או אישור מהקרן. אין לך? בחרו קרן מהרשימה או כתבו את שם הקרן שתרצו.',
            ],
            [
                'index_number' => 170,
                'key' => 'id_card',
                'name' => 'צילום ת"ז כולל ספח',
                'kind' => EmployeeDocumentType::KIND_UPLOAD,
                'signature_mode' => EmployeeDocumentType::SIGNATURE_NONE,
                'requires_review' => true,
                'required_for' => EmployeeDocumentType::REQUIRED_ALL,
                'instructions' => 'מצלמים את תעודת הזהות ואת הספח עם הכתובת. מניחים על משטח כהה, כל הפינות בתוך התמונה, בלי סנוור.',
                'parts' => [
                    ['key' => 'front', 'label' => 'תעודת הזהות', 'capture' => 'camera'],
                    ['key' => 'appendix', 'label' => 'הספח', 'capture' => 'camera'],
                ],
            ],
            [
                'index_number' => 180,
                'key' => 'bank',
                'name' => 'אישור ניהול חשבון בנק',
                'kind' => EmployeeDocumentType::KIND_UPLOAD,
                'signature_mode' => EmployeeDocumentType::SIGNATURE_NONE,
                'requires_review' => true,
                'required_for' => EmployeeDocumentType::REQUIRED_ALL,
                'instructions' => "אישור מהבנק על ניהול החשבון, או צילום צ'ק מבוטל. החשבון צריך להיות על שמך.",
            ],
            [
                'index_number' => 190,
                'key' => 'afterschool',
                'name' => 'טופס צהרונים',
                'kind' => EmployeeDocumentType::KIND_FILL,
                'signature_mode' => EmployeeDocumentType::SIGNATURE_DRAW,
                'requires_review' => true,
                'required_for' => EmployeeDocumentType::REQUIRED_CONTRACT_TYPES,
                'required_contract_type_ids' => [],
                'fields' => [
                    ['id' => 'program', 'name' => 'שם הצהרון או המסגרת', 'type' => 'text', 'required' => true],
                    [
                        'id' => 'days',
                        'name' => 'ימי עבודה',
                        'type' => 'select',
                        'multiple' => true,
                        'required' => true,
                        'select' => ['options' => [
                            ['id' => 'sun', 'name' => 'א׳'],
                            ['id' => 'mon', 'name' => 'ב׳'],
                            ['id' => 'tue', 'name' => 'ג׳'],
                            ['id' => 'wed', 'name' => 'ד׳'],
                            ['id' => 'thu', 'name' => 'ה׳'],
                            ['id' => 'fri', 'name' => 'ו׳'],
                        ]],
                    ],
                    ['id' => 'hours', 'name' => 'שעות עבודה', 'type' => 'text', 'required' => false, 'placeholder' => '13:00–17:00'],
                    [
                        'id' => 'procedure',
                        'name' => 'קראתי את נוהל העבודה בצהרונים ואפעל לפיו.',
                        'type' => 'checkbox',
                        'required' => true,
                    ],
                ],
            ],
        ];
    }
}
