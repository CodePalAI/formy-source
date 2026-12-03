<?php

namespace App\Service\Email;

use App\Models\Email\EmailMessage;

/**
 * The catalog of things that can cause an email to be sent, and the variables
 * each one puts in scope.
 *
 * Deliberately code, not data. A trigger is a contract between a domain event
 * and a template: it promises that when `form.no_responses` fires, `form.title`
 * and `user.first_name` will exist. Honouring that promise requires a class
 * that knows how to build those values from the subject entity, so the schema
 * has to live next to the code that satisfies it. Letting an admin invent a
 * trigger in the UI would let them invent a promise nothing keeps.
 *
 * The templates themselves are data, and that is the right split: adding a
 * trigger is an engineering change reviewable in a PR; rewording the email it
 * sends is not.
 *
 * The schema drives three things at once — the validator's "you referenced
 * `{{ form.slug }}` but this trigger does not provide it" check, the variable
 * picker in the editor, and the sample data used for preview. One definition,
 * so the editor cannot offer a variable the validator would reject.
 */
class EmailTriggerRegistry
{
    /**
     * Variables every template gets regardless of trigger.
     *
     * `unsubscribe_url` is here rather than per-trigger because the consent
     * rules that require it are per-category, not per-trigger.
     */
    public const GLOBAL_VARIABLES = [
        'app.name' => ['label' => 'שם המוצר', 'sample' => 'Formy'],
        'app.url' => ['label' => 'כתובת האתר', 'sample' => 'https://formy.co.il'],
        'app.support_email' => ['label' => 'דוא״ל תמיכה', 'sample' => 'support@formy.co.il'],
        'unsubscribe_url' => [
            'label' => 'קישור הסרה',
            'sample' => 'https://formy.co.il/email/unsubscribe?email=reader%40example.com&signature=abc123',
        ],
        'preferences_url' => [
            'label' => 'קישור להעדפות דיוור',
            'sample' => 'https://formy.co.il/email/preferences?email=reader%40example.com&signature=abc123',
        ],
    ];

    /**
     * Variable groups reused across triggers.
     *
     * `user.first_name` is derived rather than stored: Formy has a single
     * `name` field, and the greeting "שלום תומר" is worth more than "שלום תומר
     * גל". Falling back to the full name keeps it from ever rendering empty.
     */
    private const USER_VARIABLES = [
        'user.name' => ['label' => 'שם מלא', 'sample' => 'תומר גל'],
        'user.first_name' => ['label' => 'שם פרטי', 'sample' => 'תומר'],
        'user.email' => ['label' => 'דוא״ל', 'sample' => 'tomer@example.com'],
        'user.created_at' => ['label' => 'תאריך הרשמה', 'sample' => '2026-01-15'],
        // Live at send time, so a message held for hours can adapt to what the
        // person did meanwhile: `{% if user.has_forms %}…{% endif %}`.
        'user.forms_count' => ['label' => 'מספר הטפסים של המשתמש', 'sample' => 0],
        'user.has_forms' => ['label' => 'המשתמש כבר יצר טופס', 'sample' => false],
        'user.has_email_notification' => ['label' => 'למשתמש יש התראת מייל על תשובות', 'sample' => false],
    ];

    private const FORM_VARIABLES = [
        'form.title' => ['label' => 'שם הטופס', 'sample' => 'טופס יצירת קשר'],
        'form.slug' => ['label' => 'מזהה הטופס', 'sample' => 'contact-form'],
        'form.url' => ['label' => 'קישור לטופס', 'sample' => 'https://formy.co.il/forms/contact-form'],
        'form.edit_url' => ['label' => 'קישור לעריכה', 'sample' => 'https://formy.co.il/forms/contact-form/edit'],
        'form.editor_url' => ['label' => 'קישור לעורך הטופס', 'sample' => 'https://formy.co.il/forms/contact-form/edit'],
        'form.share_url' => ['label' => 'קישור לעמוד השיתוף', 'sample' => 'https://formy.co.il/forms/contact-form/show/share'],
        'form.submissions_url' => ['label' => 'קישור לעמוד התגובות', 'sample' => 'https://formy.co.il/forms/contact-form/show/submissions'],
        'form.integrations_url' => ['label' => 'קישור לעמוד האינטגרציות', 'sample' => 'https://formy.co.il/forms/contact-form/show/integrations'],
        'form.submissions_count' => ['label' => 'מספר תשובות', 'sample' => 0],
        'form.created_at' => ['label' => 'תאריך יצירה', 'sample' => '2026-02-01'],
    ];

    private const WORKSPACE_VARIABLES = [
        'workspace.name' => ['label' => 'שם סביבת העבודה', 'sample' => 'הצוות שלי'],
        'workspace.url' => ['label' => 'קישור לסביבת העבודה', 'sample' => 'https://formy.co.il/home'],
    ];

    private const SUBSCRIPTION_VARIABLES = [
        'subscription.plan' => ['label' => 'שם התוכנית', 'sample' => 'Pro'],
        'subscription.status' => ['label' => 'סטטוס מנוי', 'sample' => 'past_due'],
        // Deliberately "until", not "renews at": the local subscriptions table
        // stores Paddle's `ends_at` (when a cancelled plan stops working) and
        // has no next-billing date at all. A `renews_at` variable was offered
        // here for a while and rendered empty on every healthy subscription,
        // which is the one case it was meant to describe.
        'subscription.valid_until' => ['label' => 'בתוקף עד', 'sample' => '01/03/2026'],
        'subscription.update_url' => ['label' => 'קישור לעדכון אמצעי תשלום', 'sample' => 'https://formy.co.il/redirect/billing-portal?intent=payment_method'],
        'subscription.amount' => ['label' => 'סכום', 'sample' => '₪49'],
    ];

    /**
     * Every trigger, keyed by the string an automation stores.
     *
     * `subject` names the entity a run is scoped to, which is what makes a run
     * idempotent: one run per form per automation, not one per user.
     */
    public static function all(): array
    {
        return [
            'user.registered' => [
                'label' => 'משתמש נרשם',
                'description' => 'נורה מיד עם יצירת חשבון חדש.',
                'category' => EmailMessage::CATEGORY_LIFECYCLE,
                'subject' => 'user',
                'variables' => self::USER_VARIABLES,
            ],
            'user.activated' => [
                'label' => 'משתמש הפעיל את החשבון',
                'description' => 'יום לאחר ההרשמה, כשהמשתמש כבר יצר טופס שעדיין קיים.',
                'category' => EmailMessage::CATEGORY_LIFECYCLE,
                'subject' => 'user',
                'variables' => self::USER_VARIABLES + self::FORM_VARIABLES,
            ],
            'user.no_form_created' => [
                'label' => 'משתמש לא יצר טופס',
                'description' => 'שעה לאחר ההרשמה: המשתמש אימת דוא״ל ועדיין אין לו טופס.',
                'category' => EmailMessage::CATEGORY_LIFECYCLE,
                'subject' => 'user',
                'variables' => self::USER_VARIABLES,
            ],
            'user.email_unverified' => [
                'label' => 'משתמש לא אימת דוא״ל',
                'description' => 'שעה לאחר ההרשמה: המשתמש עדיין לא אימת את כתובת הדוא״ל.',
                // Transactional despite reading like a nudge: the account is
                // unusable until the address is verified, so this is part of
                // completing a signup the user started, not marketing to them.
                'category' => EmailMessage::CATEGORY_TRANSACTIONAL,
                'subject' => 'user',
                'variables' => self::USER_VARIABLES + [
                    'verification_url' => ['label' => 'קישור אימות', 'sample' => 'https://formy.co.il/email/verify/abc123'],
                ],
            ],
            'user.email_verified' => [
                'label' => 'משתמש אימת דוא״ל',
                'description' => 'נורה ברגע שהמשתמש אישר את כתובת הדוא״ל שלו.',
                'category' => EmailMessage::CATEGORY_LIFECYCLE,
                'subject' => 'user',
                'variables' => self::USER_VARIABLES,
            ],
            'form.created' => [
                'label' => 'טופס נוצר',
                'category' => EmailMessage::CATEGORY_LIFECYCLE,
                'subject' => 'form',
                'variables' => self::USER_VARIABLES + self::FORM_VARIABLES + self::WORKSPACE_VARIABLES,
            ],
            'form.published' => [
                'label' => 'טופס פורסם',
                // Distinct from form.created on purpose. Autosave creates a
                // draft the moment somebody types a title, so "created" says
                // nothing about readiness. Publication is the first moment the
                // form is real and a nudge about responses makes sense.
                'description' => 'נורה כשטופס עובר ממצב טיוטה לפרסום.',
                'category' => EmailMessage::CATEGORY_LIFECYCLE,
                'subject' => 'form',
                'variables' => self::USER_VARIABLES + self::FORM_VARIABLES + self::WORKSPACE_VARIABLES,
            ],
            'form.no_responses' => [
                'label' => 'טופס ללא תשובות',
                'description' => 'נסרק מדי יום: הטופס פורסם ועדיין אין בו תשובות.',
                'category' => EmailMessage::CATEGORY_LIFECYCLE,
                'subject' => 'form',
                'variables' => self::USER_VARIABLES + self::FORM_VARIABLES,
            ],
            'form.never_shared' => [
                'label' => 'טופס שפורסם ולא נצפה',
                'description' => 'נסרק מדי שעה: יממה אחרי הפרסום הראשון, הטופס ציבורי ואף אחד עוד לא פתח אותו.',
                'category' => EmailMessage::CATEGORY_LIFECYCLE,
                'subject' => 'form',
                'variables' => self::USER_VARIABLES + self::FORM_VARIABLES + [
                    'form.whatsapp_share_url' => [
                        'label' => 'קישור לשיתוף בוואטסאפ',
                        'sample' => 'https://wa.me/?text=%D7%90%D7%A9%D7%9E%D7%97%20%D7%90%D7%9D%20%D7%AA%D7%9E%D7%9C%D7%90%D7%95%20https%3A%2F%2Fformy.co.il%2Fforms%2Fcontact-form',
                    ],
                ],
            ],
            'form.first_submission' => [
                'label' => 'תשובה ראשונה התקבלה',
                'category' => EmailMessage::CATEGORY_LIFECYCLE,
                'subject' => 'form',
                'variables' => self::USER_VARIABLES + self::FORM_VARIABLES,
            ],
            'subscription.past_due' => [
                'label' => 'תשלום נכשל',
                'description' => 'נסרק מדי יום כל עוד המנוי בפיגור.',
                'category' => EmailMessage::CATEGORY_TRANSACTIONAL,
                'subject' => 'user',
                'variables' => self::USER_VARIABLES + self::SUBSCRIPTION_VARIABLES,
            ],
            'subscription.started' => [
                'label' => 'מנוי חדש נפתח',
                'category' => EmailMessage::CATEGORY_TRANSACTIONAL,
                'subject' => 'user',
                'variables' => self::USER_VARIABLES + self::SUBSCRIPTION_VARIABLES,
            ],
            'subscription.cancelled' => [
                'label' => 'מנוי בוטל',
                'category' => EmailMessage::CATEGORY_LIFECYCLE,
                'subject' => 'user',
                'variables' => self::USER_VARIABLES + self::SUBSCRIPTION_VARIABLES,
            ],
            'subscription.payment_recovered' => [
                'label' => 'התשלום חזר לתקינות',
                'description' => 'מנוי שהיה בפיגור חזר להיות פעיל. עוצר את רצף הגבייה.',
                'category' => EmailMessage::CATEGORY_TRANSACTIONAL,
                'subject' => 'user',
                'variables' => self::USER_VARIABLES + self::SUBSCRIPTION_VARIABLES,
            ],
        ];
    }

    public static function find(?string $key): ?array
    {
        if ($key === null || $key === '') {
            return null;
        }

        return self::all()[$key] ?? null;
    }

    public static function exists(?string $key): bool
    {
        return self::find($key) !== null;
    }

    /**
     * Which entity a trigger's runs are scoped to: `user`, `form`, or null when
     * the trigger is unknown.
     *
     * Callers use this to tell "this journey follows a person" from "this
     * journey follows one form", which decides whether a form-scoped event may
     * legitimately close it.
     */
    public static function subjectFor(?string $key): ?string
    {
        $trigger = self::find($key);

        return is_string($trigger['subject'] ?? null) ? $trigger['subject'] : null;
    }

    public static function keys(): array
    {
        return array_keys(self::all());
    }

    /**
     * Every dotted path a template for this trigger may reference.
     *
     * A `null` trigger still gets the globals: a template not yet bound to a
     * trigger is a draft, and the editor should still resolve `{{ app.name }}`
     * rather than telling the author their template is broken.
     */
    public static function variablesFor(?string $key): array
    {
        $trigger = self::find($key);

        return array_merge(self::GLOBAL_VARIABLES, $trigger['variables'] ?? []);
    }

    /**
     * A nested array of sample values, shaped exactly like the real render
     * context, for previewing a template that has no real subject yet.
     */
    public static function sampleDataFor(?string $key): array
    {
        $data = [];

        foreach (self::variablesFor($key) as $path => $meta) {
            data_set($data, $path, $meta['sample'] ?? '');
        }

        return $data;
    }

    /**
     * The root names in scope, used to tell "this trigger has no `form`" apart
     * from "this trigger has `form` but not `form.slug`". The two are different
     * mistakes and deserve different messages.
     */
    public static function rootsFor(?string $key): array
    {
        $roots = [];

        foreach (array_keys(self::variablesFor($key)) as $path) {
            $roots[strtok($path, '.')] = true;
        }

        return array_keys($roots);
    }
}
