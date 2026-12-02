<?php

/*
|--------------------------------------------------------------------------
| Per-Account Feature Flags
|--------------------------------------------------------------------------
|
| This is the *account* flag system: a moderator switches a capability on for
| one customer from the admin panel, independently of what their plan sells
| them and independently of what the deployment defaults to.
|
| Do not confuse it with `App\Http\Controllers\Content\FeatureFlagsController`,
| which serves the deployment/config payload to the unauthenticated client.
| That one answers "what does this install support"; this one answers "what is
| this customer allowed to do". They never share a store: the deployment
| payload is public and cached globally, so a per-user grant must never leak
| into it.
|
| A flag is only ever additive. An enabled flag grants; a disabled or absent
| flag defers to the plan matrix. There is deliberately no way to express
| "revoke something the plan sells", because that would make the entitlement a
| customer paid for silently disappear.
|
*/

return [

    /*
    | Master switch for the whole override layer. Off means every assignment
    | in the database is ignored and entitlement falls back to plan + config
    | alone — one flip that undoes every grant at once, without a migration
    | and without hunting rows. This is the incident lever: it exists because
    | the first flag hands out an irreversible fiscal-document writer.
    |
    | It defaults to ON because a flag that has to be enabled twice (once
    | globally, once per user) is a flag operators will assume is broken.
    */
    'enabled' => (bool) env('FEATURE_FLAGS_ENABLED', true),

    /*
    | How long the "which flags are live anywhere on this install" set is
    | cached. Read on the integration-registry path, which runs on every
    | integration operation, so it must not be a query per call. Invalidated
    | explicitly whenever an assignment is written, so the TTL is only a
    | backstop against a missed invalidation.
    */
    'cache_ttl_seconds' => (int) env('FEATURE_FLAGS_CACHE_TTL', 300),

    /*
    |--------------------------------------------------------------------------
    | Registry
    |--------------------------------------------------------------------------
    |
    | The closed set of flags an operator may assign. Unknown keys are rejected
    | at the API boundary, so a typo in the admin panel cannot silently create
    | a flag nothing reads — and a removed flag stops granting the moment its
    | entry disappears, without needing the rows cleaned up first.
    |
    | Each entry supports:
    |
    |   label / description  Hebrew operator-facing copy for the admin panel.
    |                        Kept here rather than in the client i18n bundle so
    |                        adding a flag is one file, and so the panel cannot
    |                        render an untranslated key for a flag it has never
    |                        heard of.
    |   plan_feature         A `config/plans.php` feature key this flag grants.
    |                        PlanPolicy treats the flag as an additional way to
    |                        satisfy that feature, so every existing gate — the
    |                        server checks, the workspace `features` map, the
    |                        upgrade prompts — picks it up with no extra wiring.
    |   deployment_flag      A config key whose "off" state this flag overrides
    |                        for the holder. Needed because some capabilities
    |                        are switched off at the deployment level and the
    |                        plan gate alone cannot reach past that.
    |   dangerous            Marks a flag whose effects are not undoable. The
    |                        admin panel badges it as sensitive so an operator
    |                        can see at a glance which grants they cannot take
    |                        back. Note the panel asks for a written reason
    |                        before enabling *any* flag, dangerous or not — an
    |                        account-level override is a commercial decision
    |                        either way, and the audit trail wants the reason.
    |
    */
    'flags' => [

        'morning_integration' => [
            'label' => 'חשבונית ירוקה (Morning)',
            'description' => 'מאפשר למשתמש לחבר חשבון מורנינג ולהפיק מסמכים מטפסים, גם כשהמתג הכללי כבוי וללא תלות בחבילה.',
            'plan_feature' => 'morning_integration',
            'deployment_flag' => 'morning.enabled',
            // Morning issues real tax documents that cannot be edited or
            // deleted. Turning this on for someone is a commercial decision,
            // not a UI preference.
            'dangerous' => true,
        ],

        'fireberry_integration' => [
            'label' => 'Formy בפיירברי',
            'description' => 'מאפשר לסביבת עבודה שמחוברת לפיירברי לשלוח טפסים מכרטיסי לקוח ועסקה ולכתוב את התשובות בחזרה לכרטיס, גם בלי חבילת Basic.',
            'plan_feature' => 'fireberry_integration',
            // Deliberately no `deployment_flag`. `FIREBERRY_INTEGRATION_ENABLED`
            // and the runtime pause (`php artisan fireberry:pause`) are the
            // emergency stop, and an emergency stop must win over a
            // per-account grant: FireberryAvailability never asks this flag.
            // Naming the switch here would also make it an input of the
            // native entitlement fingerprint, so turning Fireberry on or off
            // would need a re-seal (a drain and API downtime) instead of a
            // plain deploy.
            //
            // It sends messages to the business's customers and writes into
            // their CRM records. Granting it bypasses the plan gate and the
            // trial, which is a commercial decision with consequences.
            'dangerous' => true,
        ],

        'repeatable_groups' => [
            'label' => 'רשימת פריטים (שדות חוזרים)',
            'description' => 'מאפשר למשתמש להוסיף לטופס שדה "רשימת פריטים" — כמה סעיפים, משתתפים או הוצאות במילוי אחד — וגם לדווח כל פריט כשורה נפרדת בגיליון.',
            'plan_feature' => 'repeatable_groups',
            'deployment_flag' => 'formy.repeatable_groups.enabled',
            // Additive and reversible: turning it off stops new groups being
            // authored, it does not delete groups already on saved forms.
            'dangerous' => false,
        ],

        'protected_questionnaire' => [
            'label' => 'שאלון מוגן',
            'description' => 'מאפשר למשתמש לסמן טופס כ"שאלון מוגן": הפסקת איסוף כתובת IP, שמירה אוטומטית של טיוטות, השלמות מתשובות קודמות, וייחוס מקור — ומניעת תוכן התשובות מהתראות יוצאות.',
            'plan_feature' => 'protected_questionnaire',
            // Deliberately no `deployment_flag`. A deployment kill-switch that
            // silently un-protects live forms is worse than no switch at all:
            // the owner was told collection had stopped. Withdrawing the
            // capability is a per-account decision with an audit trail.
            //
            // Not dangerous. The preset only ever collects *less*, and because
            // it masks reads rather than overwriting stored settings, turning
            // it off restores the owner's exact prior configuration. The
            // reversal is the safe direction, so it needs no extra ceremony.
            'dangerous' => false,
        ],

        'activity_log' => [
            'label' => 'יומן פעילות',
            'description' => 'מציג לבעל הסביבה יומן של פעולות שבוצעו על הטפסים שלו — יצירה, עריכה ומחיקה של טפסים, קבלת תגובות ומחיקתן, וחיבור או ניתוק אינטגרציות. היומן אינו כולל את תוכן התגובות ואינו כולל גישה של צוות Formy.',
            'plan_feature' => 'activity_log',
            // Deliberately the *only* way in right now: `config/plans.php`
            // lists `activity_log` as false on every tier, so this grant is
            // what turns the screen on for one account at a time.
            //
            // No `deployment_flag`. A deployment switch would have to be read
            // separately by the server gate and by `workspaceFeatures()`, and
            // the moment those two disagree the client renders a menu entry
            // the API then refuses. Expressing the rollout purely as "which
            // tiers is this true for, plus who holds the flag" keeps one
            // answer feeding both.
            //
            // Opening it to everyone later is flipping the Basic, Pro and
            // Enterprise entries to true — no migration, and the grants
            // already handed out keep working.
            // Read-only and reversible. The log is a projection of rows the
            // platform already writes for its own audit trail, so granting it
            // starts no new collection and revoking it destroys nothing —
            // the view disappears, the underlying rows are untouched.
            'dangerous' => false,
        ],

        'document_studio' => [
            'label' => 'סטודיו מסמכים',
            'description' => 'פותח את סטודיו המסמכים בסביבות העבודה שבעל החשבון מנהל: ספריית הטפסים להדפסה, שאלות עליה, ושינויים שאדם בודק ומאשר לפני שהם נכנסים לספרייה. כל שינוי נשמר כגרסה חדשה ואפשר לחזור ממנו.',
            'plan_feature' => 'document_studio',
            // The only way in, as for `activity_log`: `config/plans.php` lists
            // `document_studio` as false on every tier, so this grant opens
            // the studio for one account at a time. Until every pilot
            // workspace's owner holds it, `studio_workspace_access` still
            // opens the studio too (StudioAccess).
            //
            // No `deployment_flag`, for the same reason as `activity_log`: the
            // server gate and the workspace `features` map must give one
            // answer.
            //
            // Reversible: revoking hides the studio and deletes nothing. A run
            // never changes the library without a person approving it, and
            // every approved change is a new version that can be rolled back.
            'dangerous' => false,
        ],

        'employee_onboarding' => [
            'label' => 'קליטת עובדים',
            'description' => 'פותח את קליטת העובדים בסביבות העבודה שבעל החשבון מנהל: סוגי חוזים, קטלוג מסמכים עם מספרי מפתוח, תיק עובד דיגיטלי, קישור אישי לעובד/ת להשלמת המסמכים מהטלפון, תיוק חכם של קבצים, בדיקה ואישור, וסיכום קליטה להורדה.',
            'plan_feature' => 'employee_onboarding',
            // The only way in, as for `document_studio`: `config/plans.php`
            // lists `employee_onboarding` as false on every tier, so this grant
            // opens the product for one account at a time, and every workspace
            // that account administers inherits it. There is no staff bypass:
            // `employees:grant-flag --user=` is how a Formy admin account gets
            // it, because the admin panel refuses flags on admin accounts.
            //
            // No `deployment_flag`: the server gate (EmployeesAccess) and the
            // workspace `features` map read the same plan feature.
            //
            // Adding this entry changes the native-entitlement fingerprint, so
            // the release that introduces it deploys with `reseal` checked.
            //
            // Reversible: revoking hides the product and its hire links stop
            // answering. Nothing is deleted; granting it again restores it.
            'dangerous' => false,
        ],

        'drive_folder_routing' => [
            'label' => 'מיון קבצים לתיקיות Drive',
            'description' => 'מאפשר למשתמש למיין את הקבצים שמגיעים ל-Google Drive לתיקיות משנה שנבנות מתשובות הטופס (למשל לקוח/שנה), ללא תלות בחבילה. בלי ההרשאה הקבצים עדיין מגיעים, לתיקיית השורש בלבד.',
            'plan_feature' => 'drive_folder_routing',
            // A Basic capability handed to one account below Basic, typically
            // a Lite customer: Drive delivery itself already follows
            // `file_upload`, so this grants only the answer-named subfolders.
            //
            // No `deployment_flag`. The integration's own `google_drive.enabled`
            // switch stays authoritative: with Drive off for the install there
            // is nothing to route, and a grant must not reach past that.
            //
            // Reversible: revoking it makes new files land in the root folder
            // again, exactly as after a downgrade from Basic. Folders and
            // files already in Drive are untouched, and the stored template is
            // kept for when the grant (or the plan) comes back.
            'dangerous' => false,
        ],

        'file_upload' => [
            'label' => 'העלאת קבצים בטפסים',
            'description' => 'מאפשר למשיבים לצרף קבצים לטפסים בסביבות העבודה שבעל החשבון מנהל, ומשחרר את מה שתלוי בזה (כמו שליחת הקבצים ל-Google Drive), ללא תלות בחבילה. מגבלות הנפח נשארות של החבילה: בחינם 5MB לקובץ ו-50MB בסך הכול.',
            'plan_feature' => 'file_upload',
            // A Lite capability handed to one account below Lite, typically
            // a Free customer comped onto it. Every upload gate (the request,
            // the signed URL and its completion, adoption at submit, the
            // editor and the public form) already asks `file_upload`, so the
            // grant reaches them all. Byte limits are not features: the
            // account keeps its own plan's per-file and storage caps.
            //
            // No `deployment_flag`: uploads have no install-wide switch.
            //
            // Reversible: revoking it refuses new uploads, exactly as after a
            // downgrade to Free. Files already stored stay, still count
            // against storage, and remain readable and editable on their
            // submissions.
            'dangerous' => false,
        ],

        'protected_signing' => [
            'label' => 'תיעוד מוגן',
            'description' => 'מאפשר לסביבת עבודה להצטרף לפיילוט התיעוד המוגן לטפסים זכאים, בכפוף לכללי הקבלה ולמצב שירות התיעוד.',
            'plan_feature' => 'protected_signing',
            'deployment_flag' => 'evidence.enabled',
            'dangerous' => true,
        ],
    ],
];
