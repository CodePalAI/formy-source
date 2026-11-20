/**
 * @fileoverview Form lifecycle knowledge for the form assistant.
 *
 * These entries cover publishing, closing, access, duplication, folders,
 * trash, templates and the editor settings map. UI copy is kept as manifest
 * tokens so the build checks it against the Hebrew interface.
 */
export const lifecycleCapabilities = [
  {
    id: 'publish-form',
    area: 'lifecycle',
    summary: {
      en: 'A form can be a private draft, public for respondents, or closed to new responses.',
      he: 'טופס יכול להיות טיוטה פרטית, מפורסם למילוי, או סגור לתגובות חדשות.',
    },
    asks: {
      he: [
        'איך מפרסמים טופס',
        'איך מוציאים טופס מטיוטה',
        'איך מבטלים פרסום של טופס',
        'למה אי אפשר לפתוח את הטופס',
        'מה ההבדל בין טיוטה לטופס מפורסם',
        'איך מחזירים טופס לטיוטה',
        'למה הפרסום חסום לי',
      ],
      en: [
        'how do I publish a form',
        'how do I unpublish a form',
        'what is the difference between draft and published',
        'why is publishing blocked',
        'what do respondents see on a draft',
      ],
    },
    keywords: {
      he: ['פרסום', 'טיוטה', 'פורסם', 'ביטול פרסום', 'פתיחת טופס', 'קישור מת'],
      en: ['publish', 'unpublish', 'draft', 'public', 'live form', 'visibility'],
    },
    // MvpDashboardFormController::setVisibility and FormController::bulk() run the publish gates.
    knowledge:
      'A form is in one of three states: a draft nobody can fill in, published, or closed to new responses. '
      + 'In the editor a draft is published with the main button {label:editor.save.publish_form}, which then opens the form\'s share page. '
      + 'The same choice is in {label:editor.settings_button}, the {label:editor.settings_modal.general} tab, under {label:editor.form_settings.information.visibility_section}: {label:editor.form_settings.information.published}, {label:editor.form_settings.information.draft_label} or {label:editor.form_settings.information.closed_label}. '
      + 'On the dashboard, a form\'s menu has {label:dashboard.form_row.actions.publish} for a draft and {label:dashboard.form_row.actions.unpublish} for a live form, and selecting several forms offers {label:dashboard.bulk.publish} and {label:dashboard.bulk.draft}. '
      + 'Publishing needs the owner\'s email address to be verified first. '
      + 'On Free a published form can have at most 30 questions (headings, text and page breaks do not count) while a draft can be any length; Lite and above have no question limit, and no plan limits the number of forms. '
      + 'A draft\'s link does not open for respondents.',
    location: {
      labelKeys: [
        'editor.save.publish_form',
        'editor.settings_button',
        'editor.settings_modal.general',
        'editor.form_settings.information.visibility_section',
        'editor.form_settings.information.published',
        'editor.form_settings.information.draft_label',
        'editor.form_settings.information.closed_label',
        'dashboard.form_row.actions.publish',
        'dashboard.form_row.actions.unpublish',
        'dashboard.bulk.publish',
        'dashboard.bulk.draft',
      ],
      files: [
        'client/components/open/forms/components/FormEditorNavbar.vue',
        'client/components/open/forms/components/FormEditor.vue',
        'client/components/open/forms/components/form-components/FormInformation.vue',
        'client/components/pages/forms/show/ExtraMenu.vue',
        'api/app/Http/Controllers/Forms/MvpDashboardFormController.php',
        'api/app/Service/Plans/PlanPolicy.php',
        'api/config/plans.php',
      ],
    },
    see: ['close-form', 'duplicate-form', 'delete-restore-form'],
  },
  {
    id: 'close-form',
    area: 'lifecycle',
    summary: {
      en: 'A form can stop accepting responses on a chosen date and time, after a maximum response count, or by being marked closed.',
      he: 'אפשר לעצור קבלת תגובות בתאריך ושעה שנבחרו, אחרי מספר תגובות מרבי, או על ידי סימון הטופס כסגור.',
    },
    asks: {
      he: [
        'שהטופס ייסגר אחרי 50 נרשמים',
        'להגביל את מספר הנרשמים',
        'שהטופס לא יקבל תשובות אחרי תאריך מסוים',
        'מקסימום משתתפים בטופס',
        'איך סוגרים טופס בתאריך מסוים',
        'איך מגבילים מספר תגובות',
        'איך פותחים מחדש טופס סגור',
        'מה יראו כשמגיעים למגבלת תגובות',
        'איפה מגדירים הודעת טופס סגור',
        'איך קובעים שעת סגירה לטופס',
      ],
      en: [
        'how do I close a form on a date',
        'how do I limit the number of responses',
        'how do I reopen a closed form',
        'what message appears when a form is closed',
        'where do I set the closed form text',
      ],
    },
    keywords: {
      he: ['סגירה', 'תאריך סגירה', 'שעת סגירה', 'מגבלת תגובות', 'טופס סגור', 'פתיחה מחדש', 'ייסגר', 'נרשמים', 'משתתפים', 'מקסימום'],
      en: ['close form', 'closing date', 'closes_at', 'response limit', 'max submissions', 'reopen'],
    },
    // FormSecurityAccess renders closes_at/max_submissions_count; Form::setClosesAtAttribute stores UTC.
    knowledge:
      'Closing is set in {label:editor.settings_button}, the {label:editor.settings_modal.security} tab, under {label:editor.form_settings.security.availability_section}. '
      + '{label:editor.form_settings.security.closing_date} closes the form at a date and time, and {label:editor.form_settings.security.closed_form_text} is what respondents read once it is closed; left empty, they see {label:forms.closed_default} '
      + '{label:editor.form_settings.security.max_submissions} closes it once that many completed responses have arrived, with its own message in {label:editor.form_settings.security.max_reached_text}. '
      + 'A form can also be closed by hand, by setting its status to {label:editor.form_settings.information.closed_label} in the {label:editor.settings_modal.general} tab. '
      + 'To reopen it, clear the closing date, raise or remove the response limit, or set the status back to {label:editor.form_settings.information.published}. '
      + 'The closing time is the date and time as the owner picks it, in their own clock.',
    location: {
      labelKeys: [
        'editor.settings_button',
        'editor.settings_modal.security',
        'editor.form_settings.security.availability_section',
        'editor.form_settings.security.closing_date',
        'editor.form_settings.security.closed_form_text',
        'editor.form_settings.security.max_submissions',
        'editor.form_settings.security.max_reached_text',
        'editor.settings_modal.general',
        'editor.form_settings.information.published',
        'forms.closed_default',
      ],
      files: [
        'client/components/open/forms/components/form-components/FormSecurityAccess.vue',
        'client/components/open/forms/components/form-components/FormInformation.vue',
        'client/components/forms/heavy/DateInput.vue',
        'client/components/open/forms/OpenCompleteForm.vue',
        'api/app/Models/Forms/Form.php',
        'api/app/Http/Resources/FormResource.php',
      ],
    },
    see: ['publish-form', 'form-settings-map'],
  },
  {
    id: 'form-password',
    area: 'lifecycle',
    summary: {
      en: 'A form password blocks public access until the respondent enters the password; it is different from the protected-questionnaire privacy preset.',
      he: 'סיסמת טופס חוסמת גישה ציבורית עד שהמשיב מזין את הסיסמה; זו הגדרה שונה מפריסט הפרטיות של שאלון מוגן.',
    },
    asks: {
      he: [
        'איך מוסיפים סיסמה לטופס',
        'איפה שמים סיסמת טופס',
        'מה המשיבים רואים בטופס מוגן בסיסמה',
        'מה ההבדל בין סיסמה לשאלון מוגן',
        'איך מסירים סיסמה מהטופס',
        'האם שאלון מוגן זה סיסמה',
      ],
      en: [
        'how do I password protect a form',
        'where do I set a form password',
        'what do respondents see on a password form',
        'what is the difference between password and protected questionnaire',
        'how do I remove the form password',
      ],
    },
    keywords: {
      he: ['סיסמה', 'מוגן בסיסמה', 'שאלון מוגן', 'פרטיות', 'protected'],
      en: ['password', 'password protected', 'protected questionnaire', 'privacy preset', 'access'],
    },
    // ProtectedForm checks the form-password header; FormPrivacyPolicy defines the protected preset.
    knowledge:
      'A password is set in {label:editor.settings_button}, the {label:editor.settings_modal.security} tab, under {label:editor.form_settings.security.access_section}: fill {label:editor.form_settings.security.form_password}, and leave it empty to remove the password again. '
      + 'Anyone opening the public form is asked for the password first ({label:forms.password_protected}), and a wrong one shows {label:forms.invalid_password} '
      + 'The password is one shared word for everyone who has the link; it does not identify who filled the form in. '
      + 'It is separate from the privacy preset {label:editor.form_settings.privacy.preset_protected_title} in the {label:editor.settings_modal.privacy} tab, which adds no password: it switches off IP collection, autosave, partial responses, save and continue later and analytics while active, keeps answer content and PDFs out of notification emails, and asks for a retention period or a written reason to keep responses.',
    extras: [
      {
        feature: 'protected_questionnaire',
        open: 'The protected-questionnaire preset is included on Basic and above.',
        closed: 'This plan does not include the protected-questionnaire preset; it starts on Basic. The password field is still a separate access setting.',
      },
    ],
    location: {
      labelKeys: [
        'editor.settings_button',
        'editor.settings_modal.security',
        'editor.form_settings.security.access_section',
        'editor.form_settings.security.form_password',
        'editor.form_settings.security.form_password_help',
        'forms.password_label',
        'forms.password_protected',
        'forms.invalid_password',
        'editor.settings_modal.privacy',
        'editor.form_settings.privacy.preset_protected_title',
      ],
      files: [
        'client/components/open/forms/components/form-components/FormSecurityAccess.vue',
        'client/components/open/forms/components/form-components/FormPrivacySettings.vue',
        'client/lib/forms/privacy-presets.js',
        'client/components/open/forms/OpenCompleteForm.vue',
        'api/app/Http/Middleware/Form/ProtectedForm.php',
        'api/app/Service/Privacy/FormPrivacyPolicy.php',
        'api/config/plans.php',
      ],
    },
    see: ['close-form', 'form-settings-map'],
  },
  {
    // Bot protection had no entry (SEO plan item #1's truth audit,
    // 2026-10-16). It is one form setting, `use_captcha`, that the editor also
    // shows as a block (lib/forms/bot-protection.js); the API verifies the
    // provider's token on submit (AnswerFormRequest: ValidReCaptcha,
    // ValidHCaptcha) except for a legitimate partial save, and only when
    // CaptchaConfig can verify the provider (FormCaptchaTest).
    id: 'bot-protection',
    area: 'lifecycle',
    summary: {
      en: 'Bot protection adds a CAPTCHA check at the end of the form: the respondent passes it before sending, and the server verifies it on send, so a form sent without a valid check is not saved.',
      he: 'הגנה מפני בוטים מוסיפה בדיקת CAPTCHA בסוף הטופס: הממלא עובר אותה לפני השליחה, והשרת מאמת אותה כשהטופס נשלח, כך שטופס שנשלח בלי בדיקה תקפה לא נשמר.',
    },
    asks: {
      he: [
        'איך מגינים על הטופס מספאם',
        'איך מוסיפים קאפצ׳ה לטופס',
        'מגיעות לי הגשות של בוטים',
        'איך מוסיפים אני לא רובוט לטופס',
        'יש בטופס הגנה מפני בוטים',
      ],
      en: [
        'how do I protect my form from spam',
        'how do I add a captcha to my form',
        'I am getting bot submissions',
        'how do I add an I am not a robot check',
        'does the form have bot protection',
      ],
    },
    keywords: {
      he: ['קאפצ׳ה', 'ספאם', 'בוטים', 'בוט', 'רובוט', 'הגנה מפני בוטים', 'אבטחה'],
      en: ['captcha', 'recaptcha', 'spam', 'bots', 'bot protection', 'security'],
    },
    knowledge:
      'Switch on {label:editor.form_settings.security.bot_protection} in {label:editor.settings_button}, the {label:editor.settings_modal.security} tab, or add {label:editor.bot_protection.title} from the block list: either way it is the same single setting, a form has at most one, and it always sits at the end of the form. '
      + '{label:editor.form_settings.security.captcha_provider} lists only the providers the service can verify. The respondent completes the provider\'s check before sending, and the server verifies it every time the form is sent, in an embedded form too; a sent form without a valid check is not saved. The check guards sending only: when partial responses are on, the unfinished answers saved along the way are kept without it, and a provider the service cannot verify is not enforced. '
      + 'It stops automated submissions, not a person filling the form in by hand. Limiting who may answer is a separate setting: a {label:editor.form_settings.security.form_password}, a closing date or a response limit. Bot protection comes with every plan.',
    location: {
      labelKeys: [
        'editor.settings_button',
        'editor.settings_modal.security',
        'editor.form_settings.security.bot_protection',
        'editor.form_settings.security.captcha_provider',
        'editor.bot_protection.title',
      ],
      files: [
        'client/components/open/forms/components/form-components/FormSecurityAccess.vue',
        'client/lib/forms/bot-protection.js',
        'api/app/Service/Forms/CaptchaConfig.php',
        'api/app/Rules/ValidReCaptcha.php',
      ],
    },
    see: ['form-password', 'close-form'],
  },
  {
    id: 'duplicate-form',
    area: 'lifecycle',
    summary: {
      en: 'Duplicating a form creates a copy in the same workspace with the same form definition and settings, but not its responses.',
      he: 'שכפול טופס יוצר עותק באותה סביבת עבודה עם אותה הגדרת טופס והגדרות, אבל בלי התגובות שלו.',
    },
    asks: {
      he: [
        'איך אני מעתיק את הטופס הזה כדי ליצור גרסה נפרדת',
        'אפשר ליצור עותק של הטופס לסניף אחר',
        'איך משכפלים טופס',
        'האם שכפול מעתיק גם תגובות',
        'מה עובר כשמשכפלים טופס',
        'האם אינטגרציות עוברות לטופס משוכפל',
        'איך מעתיקים הגדרות מטופס אחר',
        'אפשר לשכפל טופס לסביבת עבודה אחרת',
      ],
      en: [
        'how do I duplicate a form',
        'does duplicating copy responses',
        'what is copied when a form is duplicated',
        'are integrations copied on duplicate',
        'copy settings from another form',
      ],
    },
    keywords: {
      he: ['שכפול', 'עותק', 'העתקת הגדרות', 'אינטגרציות', 'תגובות', 'עותק', 'להעתיק', 'גרסה נוספת', 'טופס דומה'],
      en: ['duplicate', 'copy form', 'clone', 'copy settings', 'integrations', 'responses'],
    },
    // FormController::duplicate uses replicate(), copies integrations by policy, PDF layouts and document templates, not submissions.
    knowledge:
      'A form is copied with {label:dashboard.form_card.menu.duplicate} in its menu on the dashboard or on the form\'s page. '
      + 'The copy is a new form in the same workspace, with a new address: it keeps the questions, the settings and the PDF template, and starts with no responses. '
      + 'The signing round\'s steps are not copied: they have to be set up again on the copy. '
      + 'Integrations are copied with care: ordinary ones come along, ones that need a fresh decision arrive paused, and some are left out — check the copy\'s {label:forms.show.nav.integrations} tab before relying on it. '
      + 'To bring only the settings of another form into this one, use {label:editor.form_settings.information.copy_settings_cta} in {label:editor.settings_button}, the {label:editor.settings_modal.general} tab: it copies configuration, not questions, responses or the signing round.',
    location: {
      labelKeys: [
        'dashboard.form_card.menu.duplicate',
        'editor.settings_button',
        'editor.settings_modal.general',
        'editor.form_settings.information.copy_settings_cta',
        'editor.form_settings.information.copy_modal_title',
        'editor.form_settings.information.copy_from',
        'editor.form_settings.information.confirm_copy',
      ],
      files: [
        'client/components/pages/forms/show/ExtraMenu.vue',
        'client/components/open/forms/components/form-components/FormInformation.vue',
        'api/app/Http/Controllers/Forms/FormController.php',
        'api/app/Service/Forms/FormIntegrationDuplicator.php',
        'api/app/Models/Integration/FormIntegration.php',
      ],
    },
    see: ['publish-form', 'templates'],
  },
  {
    id: 'form-folders',
    area: 'lifecycle',
    summary: {
      en: 'Dashboard folders organize forms inside a workspace: create, rename, delete, move selected forms, and filter by a folder.',
      he: 'תיקיות בדשבורד מארגנות טפסים בתוך סביבת עבודה: יצירה, שינוי שם, מחיקה, העברת טפסים שנבחרו וסינון לפי תיקייה.',
    },
    asks: {
      he: [
        'איך יוצרים תיקייה לטפסים',
        'איך מעבירים טופס לתיקייה',
        'איך מסננים לפי תיקייה',
        'איך משנים שם לתיקייה',
        'מה קורה כשמוחקים תיקייה',
        'איך מוציאים טופס מתיקייה',
      ],
      en: [
        'how do I create a folder for forms',
        'how do I move a form into a folder',
        'how do I filter by folder',
        'how do I rename a folder',
        'what happens when deleting a folder',
      ],
    },
    keywords: {
      he: ['תיקיות', 'תיקייה', 'העברה', 'סינון', 'ארגון טפסים'],
      en: ['folders', 'folder', 'move forms', 'filter by folder', 'dashboard organization'],
    },
    // FolderController deletes only the folder; FormController::bulk action move writes folder_id.
    knowledge:
      'Forms are organised in folders on the dashboard, under {label:dashboard.folders.label}: {label:dashboard.folders.all_forms} shows everything, a folder\'s name shows only its forms, and {label:dashboard.folders.new} creates one with {label:dashboard.folders.name_label} and {label:dashboard.folders.color_label}. '
      + 'Each folder has {label:dashboard.folders.rename} and {label:dashboard.folders.delete}; deleting a folder leaves its forms in place, outside any folder. '
      + 'To move forms, select them on the dashboard and use {label:dashboard.bulk.move}, then pick a folder in {label:dashboard.move.title}, or {label:dashboard.move.none} to take them out of every folder. '
      + 'Folders belong to a workspace.',
    location: {
      labelKeys: [
        'dashboard.folders.label',
        'dashboard.folders.all_forms',
        'dashboard.folders.new',
        'dashboard.folders.name_label',
        'dashboard.folders.color_label',
        'dashboard.folders.rename',
        'dashboard.folders.delete',
        'dashboard.bulk.move',
        'dashboard.move.title',
        'dashboard.move.none',
      ],
      files: [
        'client/components/pages/home/FolderRail.vue',
        'client/components/pages/home/CreateFolderModal.vue',
        'client/components/pages/home/BulkActionBar.vue',
        'client/components/pages/home/MoveToFolderModal.vue',
        'client/composables/query/useFolders.js',
        'api/app/Http/Controllers/Forms/FolderController.php',
        'api/app/Http/Controllers/Forms/FormController.php',
      ],
    },
    see: ['delete-restore-form'],
  },
  {
    id: 'delete-restore-form',
    area: 'lifecycle',
    summary: {
      en: 'Deleting a form moves it to Trash with its responses; Trash can restore it or delete it permanently.',
      he: 'מחיקת טופס מעבירה אותו לאשפה יחד עם התגובות שלו; מהאשפה אפשר לשחזר או למחוק לצמיתות.',
    },
    asks: {
      he: [
        'איך מוחקים טופס',
        'איך משחזרים טופס שנמחק',
        'האם מחיקת טופס מוחקת תגובות',
        'איך מרוקנים אשפה',
        'האם טפסים נמחקים אוטומטית מהאשפה',
        'איך מוחקים לצמיתות טופס',
      ],
      en: [
        'how do I delete a form',
        'how do I restore a deleted form',
        'does deleting a form delete responses',
        'how do I empty the trash',
        'are trashed forms automatically purged',
      ],
    },
    keywords: {
      he: ['מחיקה', 'אשפה', 'שחזור', 'מחיקה לצמיתות', 'ריקון אשפה'],
      en: ['delete', 'trash', 'restore', 'force delete', 'empty trash', 'soft delete'],
    },
    // FormLifecycleOperations::trash soft-deletes the form; TrashedFormsController uses onlyTrashed and forceDelete.
    knowledge:
      'Deleting a form with {label:dashboard.form_card.menu.trash} in its menu moves it to the trash together with its responses; it stops being available for filling in. '
      + 'The trash, {label:dashboard.trash.title}, lists deleted forms: each can be brought back with {label:dashboard.trash.restore} or removed for good with {label:dashboard.trash.delete_forever}, and the page also has {label:dashboard.trash.restore_all} and {label:dashboard.trash.empty_trash}. '
      + 'A restored form comes back with its responses; a published form may come back as a draft when it cannot be published yet, for example before the owner\'s email is verified. '
      + 'Forms stay in the trash until the owner deletes them for good, and that cannot be undone. '
      + 'Deleting a single response is different: it is permanent straight away, with no trash.',
    location: {
      labelKeys: [
        'dashboard.form_card.menu.trash',
        'dashboard.trash.title',
        'dashboard.trash.restore',
        'dashboard.trash.delete_forever',
        'dashboard.trash.restore_selected',
        'dashboard.trash.delete_selected',
        'dashboard.trash.restore_all',
        'dashboard.trash.empty_trash',
      ],
      files: [
        'client/components/pages/forms/show/ExtraMenu.vue',
        'client/pages/trash.vue',
        'client/composables/query/forms/useTrashedForms.js',
        'api/app/Service/Forms/FormLifecycleOperations.php',
        'api/app/Http/Controllers/Forms/TrashedFormsController.php',
        'api/app/Models/Forms/Form.php',
      ],
    },
    see: ['form-folders', 'publish-form'],
  },
  {
    id: 'templates',
    area: 'lifecycle',
    summary: {
      en: 'The template gallery starts new forms from a saved structure, and owners can save their own form as a reusable template.',
      he: 'גלריית התבניות יוצרת טפסים חדשים ממבנה שמור, ובעלי טפסים יכולים לשמור טופס משלהם כתבנית לשימוש חוזר.',
    },
    asks: {
      he: [
        'איך מתחילים מתבנית',
        'איפה התבניות שלי',
        'איך שומרים טופס כתבנית',
        'מה תבנית לא מעתיקה',
        'האם תבנית שומרת סיסמה או תאריך סגירה',
        'איך עורכים תבנית שלי',
      ],
      en: [
        'how do I start from a template',
        'where are my templates',
        'how do I save a form as a template',
        'what does a template not copy',
        'does a template keep password or closing date',
      ],
    },
    keywords: {
      he: ['תבניות', 'התבניות שלי', 'שימוש בתבנית', 'יצירת תבנית', 'שמירת תבנית'],
      en: ['templates', 'template gallery', 'my templates', 'save as template', 'use template'],
    },
    // FormTemplateRequest::IGNORED_KEYS strips lifecycle/access fields from a saved template.
    knowledge:
      'The template gallery starts a new form from a ready-made one: on a template\'s page, {label:templates_page.use_template} creates a new draft form from it. '
      + 'An owner can also save their own form as a template, from the form page menu with {label:dashboard.form_card.menu.create_template}; their own templates are listed under {label:templates_page.my_templates_title}. '
      + 'A template carries the questions and the form\'s design and settings, but never its responses, its published state, its password or its closing date.',
    location: {
      labelKeys: [
        'templates_page.use_template',
        'templates_page.my_templates_title',
        'dashboard.form_card.menu.create_template',
        'editor.template_modal.header_create',
        'editor.template_modal.title_label',
        'editor.template_modal.slug_label',
        'editor.template_modal.short_description',
        'editor.template_modal.description_label',
        'editor.template_modal.image_label',
        'editor.template_modal.types_label',
        'editor.template_modal.industries_label',
        'templates_page.edit_template',
      ],
      files: [
        'client/pages/templates/[slug].vue',
        'client/pages/templates/my-templates.vue',
        'client/pages/forms/create/index.vue',
        'client/pages/forms/create/guest.vue',
        'client/components/open/forms/components/templates/FormTemplateModal.vue',
        'client/components/pages/forms/show/ExtraMenu.vue',
        'api/app/Http/Requests/Templates/FormTemplateRequest.php',
        'api/app/Http/Controllers/Forms/TemplateController.php',
      ],
    },
    see: ['duplicate-form', 'publish-form'],
  },
  {
    id: 'form-settings-map',
    area: 'lifecycle',
    summary: {
      en: 'The editor settings window is opened from the settings button and groups form settings into General, Submission, Privacy, Security, SEO, Analytics and Custom Code tabs.',
      he: 'חלון הגדרות הטופס נפתח מכפתור ההגדרות ומחלק את ההגדרות לכללי, שליחה ותגובות, פרטיות, אבטחה וגישה, SEO ושיתוף, אנליטיקה וקוד מותאם.',
    },
    asks: {
      he: [
        'איפה ההגדרות של הטופס',
        'איפה נמצאת ההגדרה הזאת',
        'באיזה טאב נמצאות הגדרות השליחה',
        'איפה ההגדרה הזאת נמצאת',
        'מה יש בכל לשונית בהגדרות הטופס',
        'איפה חלון הגדרות הטופס',
        'איפה מגדירים פרטיות או אבטחה',
        'איפה מגדירים SEO ואנליטיקה',
        'איפה משנים טקסט אחרי שליחה',
      ],
      en: [
        'where is this setting',
        'what is in each form settings tab',
        'where is the form settings window',
        'where do I configure privacy or security',
        'where do I set SEO and analytics',
      ],
    },
    keywords: {
      he: ['הגדרות', 'לשוניות', 'כללי', 'שליחה', 'פרטיות', 'אבטחה', 'אנליטיקה', 'SEO', 'קוד'],
      en: ['settings', 'tabs', 'general', 'submission', 'privacy', 'security', 'SEO', 'analytics', 'custom code'],
    },
    // FormSettingsModal wires each tab to its component.
    knowledge:
      'Open the editor settings window with {label:editor.settings_button}. The tabs are: '
      + '{label:editor.settings_modal.general} for {label:editor.form_settings.information.basics_section}, tags, status/visibility, and {label:editor.form_settings.information.copy_settings_cta}; '
      + '{label:editor.settings_modal.submission} for submit/next button text, autosave, save and continue later, create-vs-update records, partial submissions, IP tracking, signing evidence options, response retention, success page or redirect, conditional endings, editable submissions, PDF settings and {label:editor.signing.title}; '
      + '{label:editor.settings_modal.privacy} for privacy presets, especially {label:editor.form_settings.privacy.preset_protected_title}, retention proof fields and forwarding warnings; '
      + '{label:editor.settings_modal.security} for password access, {label:editor.form_settings.security.closing_date}, closed text, response limit text and bot protection; '
      + '{label:editor.settings_modal.seo} for social/search preview title, description, thumbnail, favicon, share address, custom domain and indexing; '
      + '{label:editor.settings_modal.analytics} for external analytics provider and tracking id; '
      + '{label:editor.settings_modal.custom_code} for custom head code and CSS.',
    location: {
      labelKeys: [
        'editor.settings_button',
        'editor.settings_modal.general',
        'editor.settings_modal.submission',
        'editor.settings_modal.privacy',
        'editor.settings_modal.security',
        'editor.settings_modal.seo',
        'editor.settings_modal.analytics',
        'editor.settings_modal.custom_code',
        'editor.form_settings.information.basics_section',
        'editor.form_settings.information.copy_settings_cta',
        'editor.signing.title',
        'editor.form_settings.privacy.preset_protected_title',
        'editor.form_settings.security.closing_date',
      ],
      files: [
        'client/components/open/forms/components/FormEditorNavbar.vue',
        'client/components/open/forms/components/form-components/FormSettingsModal.vue',
        'client/components/open/forms/components/form-components/FormInformation.vue',
        'client/components/open/forms/components/form-components/FormSubmissionSettings.vue',
        'client/components/open/forms/components/form-components/FormPrivacySettings.vue',
        'client/components/open/forms/components/form-components/FormSecurityAccess.vue',
        'client/components/open/forms/components/form-components/FormCustomSeo.vue',
        'client/components/open/forms/components/form-components/FormAnalyticsSettings.vue',
        'client/components/open/forms/components/form-components/FormCustomCode.vue',
      ],
    },
    see: ['publish-form', 'close-form', 'form-password'],
  },
]

export default lifecycleCapabilities
