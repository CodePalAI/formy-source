<?php

namespace App\Service\Fireberry\Templates;

use App\Models\Fireberry\FireberryTemplate;

/**
 * The three forms every Fireberry connection starts with, and how each maps
 * to standard Fireberry fields.
 *
 * Field ids are stable strings so a mapping keeps pointing at the same field
 * after the owner edits wording in Formy. Every Fireberry field is named by
 * candidates rather than a single name: standard fields (`accountname`,
 * `idnumber`) exist in every organization, while org-level system fields such
 * as the deal total (`pcfsystemfield101`, "סה״כ שווי עסקה") are resolved
 * against the organization's live field list, by name, label and type,
 * before anything is sent. See {@see MappingResolver}.
 *
 * Wording is plain Hebrew and makes no legal claim; the agreement's terms are
 * a neutral starting point the owner is asked to adapt.
 */
final class StarterTemplates
{
    public const OBJECT_ACCOUNT = 1;
    public const OBJECT_OPPORTUNITY = 4;

    /** @return list<array{key:string, object_type:int, position:int, form:array, mapping:array, recommend:array}> */
    public static function all(): array
    {
        return [self::detailsConsent(), self::onboarding(), self::agreement()];
    }

    public static function find(string $key): ?array
    {
        foreach (self::all() as $template) {
            if ($template['key'] === $key) {
                return $template;
            }
        }

        return null;
    }

    private static function detailsConsent(): array
    {
        return [
            'key' => FireberryTemplate::STARTER_DETAILS_CONSENT,
            'object_type' => self::OBJECT_ACCOUNT,
            'position' => 0,
            'form' => self::form('השלמת פרטים והסכמה', 'שליחה וחתימה', [
                self::text('fb-intro', 'פתיח', '<h2>השלמת פרטים</h2><p>חסרים לנו כמה פרטים כדי להשלים את התיק שלך. זה לוקח פחות מדקה.</p>'),
                self::field('fb-full-name', 'שם מלא', 'text', ['required' => true, 'placeholder' => 'שם פרטי ושם משפחה']),
                self::field('fb-id-number', 'תעודת זהות או ח.פ.', 'text', ['width' => '1/2', 'placeholder' => '9 ספרות']),
                self::field('fb-mobile', 'טלפון נייד', 'phone_number', ['width' => '1/2', 'placeholder' => '050-0000000']),
                self::field('fb-email', 'אימייל', 'email', ['placeholder' => 'name@example.com']),
                self::field('fb-street', 'רחוב ומספר', 'text', ['placeholder' => 'למשל: הרצל 12']),
                self::field('fb-city', 'עיר', 'text', ['width' => '1/2']),
                self::field('fb-zip', 'מיקוד', 'text', ['width' => '1/2']),
                self::field('fb-birthdate', 'תאריך לידה', 'date', ['width' => '1/2', 'with_time' => false]),
                self::text('fb-consent-title', 'אישור', '<h3>אישור</h3>'),
                self::field('fb-details-confirm', 'אני מאשר/ת שהפרטים נכונים ומלאים', 'checkbox', ['required' => true]),
                self::field('fb-email-updates', 'אשמח לקבל עדכונים באימייל', 'checkbox'),
                self::field('fb-signature', 'חתימה', 'signature', ['required' => true]),
            ]),
            'mapping' => self::mapping([
                self::entry('fb-full-name', 'self', [['name' => 'accountname']], 'text', 'full_name', 'confirm'),
                self::entry('fb-id-number', 'self', [['name' => 'idnumber']], 'text', 'il_id', 'hide'),
                self::entry('fb-mobile', 'self', [['name' => 'telephone1']], 'telephone', 'phone', 'hide'),
                self::entry('fb-email', 'self', [['name' => 'emailaddress1']], 'emailAddress', 'email', 'hide'),
                self::entry('fb-street', 'self', [['name' => 'billingstreet']], 'text', 'street', 'hide'),
                self::entry('fb-city', 'self', [['name' => 'billingcity']], 'text', 'city', 'hide'),
                self::entry('fb-zip', 'self', [['name' => 'billingzipcode']], 'text', 'zip', 'hide'),
                self::entry('fb-birthdate', 'self', [['name' => 'birthdaydate']], 'date', 'birthdate', 'hide'),
                self::entry('fb-email-updates', 'self', [['name' => 'isvalidforemailcode', 'type' => 'picklist']], 'picklist', 'email_consent', 'hide', 'fill_empty', [
                    'kind' => 'checkbox_to_option',
                    'when_true' => 'כן',
                ], false),
            ]),
            'recommend' => ['rule' => 'missing_any', 'priority' => 10],
        ];
    }

    private static function onboarding(): array
    {
        return [
            'key' => FireberryTemplate::STARTER_ONBOARDING,
            'object_type' => self::OBJECT_ACCOUNT,
            'position' => 1,
            'form' => self::form('קליטת לקוח', 'שליחה וחתימה', [
                self::text('fb-intro', 'פתיח', '<h2>ברוכים הבאים</h2><p>כמה פרטים כדי שנוכל להתחיל לעבוד יחד.</p>'),
                self::field('fb-full-name', 'שם מלא', 'text', ['required' => true, 'placeholder' => 'שם פרטי ושם משפחה']),
                self::field('fb-id-number', 'תעודת זהות או ח.פ.', 'text', ['width' => '1/2', 'placeholder' => '9 ספרות']),
                self::field('fb-mobile', 'טלפון נייד', 'phone_number', ['width' => '1/2', 'required' => true, 'placeholder' => '050-0000000']),
                self::field('fb-email', 'אימייל', 'email', ['placeholder' => 'name@example.com']),
                self::field('fb-street', 'רחוב ומספר', 'text'),
                self::field('fb-city', 'עיר', 'text', ['width' => '1/2']),
                self::field('fb-zip', 'מיקוד', 'text', ['width' => '1/2']),
                self::field('fb-birthdate', 'תאריך לידה', 'date', ['width' => '1/2', 'with_time' => false]),
                self::field('fb-needs', 'מה חשוב לך שנדע?', 'text', ['multi_lines' => true, 'placeholder' => 'במה נוכל לעזור, ומה חשוב לך בשירות']),
                self::text('fb-terms', 'אישור', '<h3>אישור</h3><p>אני מאשר/ת שהפרטים שמסרתי נכונים, ושהעסק רשאי לשמור אותם כדי לתת לי את השירות.</p>'),
                self::field('fb-terms-confirm', 'קראתי ואני מאשר/ת', 'checkbox', ['required' => true]),
                self::field('fb-signature', 'חתימה', 'signature', ['required' => true]),
            ]),
            'mapping' => self::mapping([
                self::entry('fb-full-name', 'self', [['name' => 'accountname']], 'text', 'full_name', 'confirm'),
                self::entry('fb-id-number', 'self', [['name' => 'idnumber']], 'text', 'il_id', 'confirm'),
                self::entry('fb-mobile', 'self', [['name' => 'telephone1']], 'telephone', 'phone', 'confirm'),
                self::entry('fb-email', 'self', [['name' => 'emailaddress1']], 'emailAddress', 'email', 'confirm'),
                self::entry('fb-street', 'self', [['name' => 'billingstreet']], 'text', 'street', 'confirm'),
                self::entry('fb-city', 'self', [['name' => 'billingcity']], 'text', 'city', 'confirm'),
                self::entry('fb-zip', 'self', [['name' => 'billingzipcode']], 'text', 'zip', 'confirm'),
                self::entry('fb-birthdate', 'self', [['name' => 'birthdaydate']], 'date', 'birthdate', 'confirm'),
                self::entry('fb-needs', 'self', [['name' => 'needs']], 'textArea', 'notes', 'confirm', 'fill_empty', null, false),
            ]),
            'recommend' => ['rule' => 'new_customer', 'status_labels' => ['חדש'], 'created_within_days' => 14, 'priority' => 20],
        ];
    }

    private static function agreement(): array
    {
        return [
            'key' => FireberryTemplate::STARTER_AGREEMENT,
            'object_type' => self::OBJECT_OPPORTUNITY,
            'position' => 0,
            'form' => self::form('הסכם התקשרות', 'חתימה על ההסכם', [
                self::text('fb-intro', 'פתיח', '<h2>הסכם התקשרות</h2><p>אלה פרטי ההתקשרות שסיכמנו. בדקו, השלימו את מה שחסר וחתמו.</p>'),
                self::field('fb-deal-name', 'נושא ההתקשרות', 'text', ['required' => true]),
                self::field('fb-deal-amount', 'סכום ההתקשרות בשקלים', 'number', ['required' => true]),
                self::text('fb-customer-title', 'פרטי הלקוח', '<h3>פרטי הלקוח</h3>'),
                self::field('fb-full-name', 'שם מלא או שם העסק', 'text', ['required' => true]),
                self::field('fb-id-number', 'תעודת זהות או ח.פ.', 'text', ['width' => '1/2', 'required' => true, 'placeholder' => '9 ספרות']),
                self::field('fb-mobile', 'טלפון נייד', 'phone_number', ['width' => '1/2', 'placeholder' => '050-0000000']),
                self::field('fb-email', 'אימייל', 'email', ['placeholder' => 'name@example.com']),
                self::field('fb-street', 'כתובת', 'text', ['placeholder' => 'רחוב, מספר']),
                self::field('fb-city', 'עיר', 'text', ['width' => '1/2']),
                self::text('fb-terms', 'תנאי ההתקשרות', '<h3>תנאי ההתקשרות</h3><p>הלקוח מזמין מהעסק את המפורט בנושא ההתקשרות, בסכום שצוין. מועדי התשלום והאספקה, ותנאים נוספים, הם כפי שסוכם בין הצדדים.</p>'),
                self::field('fb-terms-confirm', 'קראתי את תנאי ההתקשרות ואני מסכים/ה להם', 'checkbox', ['required' => true]),
                self::field('fb-signature', 'חתימת הלקוח', 'signature', ['required' => true]),
            ]),
            'mapping' => self::mapping([
                self::entry('fb-deal-name', 'self', [['name' => 'name']], 'text', 'deal_name', 'lock', 'never'),
                self::entry('fb-deal-amount', 'self', [
                    ['name' => 'pcfsystemfield101', 'label_contains' => 'שווי', 'type' => 'number'],
                    ['name' => 'estimatedvalue', 'label_excludes' => 'ללא שימוש', 'type' => 'number'],
                ], 'number', 'deal_amount', 'lock', 'never'),
                self::entry('fb-full-name', 'account', [['name' => 'accountname']], 'text', 'full_name', 'confirm'),
                self::entry('fb-id-number', 'account', [['name' => 'idnumber']], 'text', 'il_id', 'confirm'),
                self::entry('fb-mobile', 'account', [['name' => 'telephone1']], 'telephone', 'phone', 'confirm'),
                self::entry('fb-email', 'account', [['name' => 'emailaddress1']], 'emailAddress', 'email', 'confirm'),
                self::entry('fb-street', 'account', [['name' => 'billingstreet']], 'text', 'street', 'confirm'),
                self::entry('fb-city', 'account', [['name' => 'billingcity']], 'text', 'city', 'confirm'),
            ]),
            'recommend' => ['rule' => 'always', 'priority' => 10],
        ];
    }

    private static function form(string $title, string $submit, array $properties): array
    {
        return [
            'title' => $title,
            'visibility' => 'public',
            'language' => 'he',
            'layout_rtl' => true,
            'submit_button_text' => $submit,
            'submitted_text' => '<p>תודה! הפרטים והחתימה התקבלו.</p>',
            'editable_submissions' => false,
            're_fillable' => false,
            'can_be_indexed' => false,
            'properties' => $properties,
        ];
    }

    private static function field(string $id, string $name, string $type, array $extra = []): array
    {
        return array_replace([
            'id' => $id,
            'name' => $name,
            'type' => $type,
            'width' => 'full',
            'required' => false,
            'hidden' => false,
        ], $extra);
    }

    private static function text(string $id, string $name, string $content): array
    {
        return ['id' => $id, 'name' => $name, 'type' => 'nf-text', 'width' => 'full', 'align' => 'right', 'content' => $content];
    }

    private static function mapping(array $entries): array
    {
        return ['version' => 1, 'entries' => $entries];
    }

    /**
     * @param list<array{name:string, label_contains?:string, label_excludes?:string, type?:string}> $candidates
     */
    private static function entry(
        string $field,
        string $target,
        array $candidates,
        string $fbType,
        string $role,
        string $whenKnown,
        string $writeBack = 'fill_empty',
        ?array $transform = null,
        bool $required = true,
    ): array {
        return [
            'field' => $field,
            'target' => $target,
            'candidates' => $candidates,
            'fb_field' => $candidates[0]['name'],
            'fb_type' => $fbType,
            'role' => $role,
            'when_known' => $whenKnown,
            'write_back' => $writeBack,
            'transform' => $transform,
            'required' => $required,
        ];
    }
}
