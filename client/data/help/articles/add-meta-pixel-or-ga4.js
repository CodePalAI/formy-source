/**
 * /help/add-meta-pixel-or-ga4: connecting a form owner's own Meta Pixel,
 * Google Analytics 4 or Google Tag Manager to a Formy form, and checking that
 * it reports.
 *
 * Sources: client/data/seo/conversion-tracking.js (labels pinned by its page
 * test to he.json; events from FormAnalyticsScript.vue; consent from
 * FormTrackingConsent.vue and lib/privacy/form-tracking-consent.js; never in
 * an iframe, the protected preset or signing links), FormAnalyticsSettings.vue,
 * the manifest entry tracking-consent, and api/config/plans.php (analytics:
 * Basic and above, in the 14-day trial). Checked 2026-10-17. Its Tag Manager lines and the id formats follow
 * FormAnalyticsPolicy.php (43d390553) since 2026-11-20: a container loads only on a form shown on the owner's own
 * domain.
 */

import { planRows } from '../../../lib/help/plans.js'

export default {
  intro: [
    'ב-Formy מחברים לטופס פיקסל של מטא או Google Analytics 4 בלשונית אחת בהגדרות הטופס: מדביקים את המזהה, והכלי מקבל צפייה כשהטופס נפתח ואירוע המרה אחרי כל שליחה שנשמרה.',
    'החיבור זמין ממסלול Basic, וגם בימי הניסיון. הכלי נטען רק אחרי שהממלא לוחץ [[forms.tracking_consent.accept]], ולא נטען בטופס שמוטמע באתר אחר. Google Tag Manager נטען רק בטופס שמוצג בדומיין משלכם, ולא בכתובת של Formy, וחיבור דומיין כבוי כרגע בשירות.',
  ],
  before: [
    'מעתיקים את המזהה מהכלי. בפיקסל של מטא: מזהה הפיקסל, מספר ארוך מ-Events Manager. ב-Google Analytics 4: מזהה המדידה של ה-data stream, שמתחיל ב-`G-`. ב-Google Tag Manager, בטופס שמוצג בדומיין משלכם, שחיבורו כבוי כרגע: מזהה הקונטיינר, שמתחיל ב-`GTM-`.',
    'אפשר לחבר כלי אחד לטופס. כדי למדוד בכמה כלים, בטופס שמוצג בדומיין משלכם מחברים Google Tag Manager ומגדירים את הכלים בתוך הקונטיינר, אבל חיבור דומיין כבוי כרגע בשירות.',
    'אל תשימו בקישור לטופס שם, מייל, טלפון או מספר זהות: הכלי מקבל את כתובת העמוד המלאה, כולל ערכים שמולאו מראש.',
  ],
  steps: [
    {
      title: 'פותחים את לשונית האנליטיקה',
      text: 'בעורך לוחצים [[editor.settings_button]] ועוברים ללשונית [[editor.settings_modal.analytics]].',
      note: 'במסלולי Free ו-Lite מופיע שם התג [[plan_limits.plan_labels.basic]], ובחירה בכלי פותחת את החלון [[plan_limits.scenarios.analytics.title]].',
    },
    {
      title: 'בוחרים כלי',
      text: 'ברשימה [[forms.stats.settings.provider_label]] בוחרים [[forms.stats.settings.providers.meta_pixel]], [[forms.stats.settings.providers.google_analytics]] או [[forms.stats.settings.providers.gtm]]. את Google Tag Manager אפשר לחבר רק לטופס שמוצג בדומיין משלכם, וחיבור דומיין כבוי כרגע בשירות.',
    },
    {
      title: 'מדביקים את המזהה',
      figure: 'analyticsSettings',
      text: 'בשדה שנפתח, [[forms.stats.settings.pixel_id]], [[forms.stats.settings.measurement_id]] או [[forms.stats.settings.container_id]], מדביקים את המזהה. כשהוא תקין, המצב ליד החלק משתנה ל[[editor.form_settings.analytics.status_connected]].',
      note: 'מזהה Pixel הוא מספר של 10 עד 20 ספרות; מזהה מדידה הוא `G-` ואחריו 4 עד 20 אותיות לטיניות או ספרות; מזהה קונטיינר הוא `GTM-` ואחריו 4 עד 12 אותיות לטיניות או ספרות.',
    },
    {
      title: 'רואים מה משתנה בטופס',
      figure: 'trackingConsentPhone',
      text: 'העורך שומר את ההגדרה בעצמו. מעכשיו, מי שפותח את הטופס בקישור רואה בתחתית המסך את השאלה [[forms.tracking_consent.title]], עם הכפתורים [[forms.tracking_consent.decline]] ו[[forms.tracking_consent.accept]].',
    },
    {
      title: 'שולחים תגובת בדיקה',
      text: 'פותחים את קישור הטופס בדפדפן בלי חוסם פרסומות, לוחצים [[forms.tracking_consent.accept]] ושולחים תגובה. אחרי הבדיקה מוחקים את תגובת הבדיקה בלשונית [[forms.show.nav.submissions]].',
    },
    {
      title: 'מגדירים את ההמרה בכלי',
      text: 'ב-Google Analytics מסמנים את האירוע `form_submit` כאירוע מפתח. במטא, `Lead` הוא אירוע סטנדרטי שאפשר לבחור כיעד של קמפיין לידים. ב-Tag Manager (בטופס שמוצג בדומיין משלכם, שחיבורו כבוי כרגע) יוצרים טריגר מסוג Custom Event בשם `form_submit` ומחברים אליו את התגים.',
    },
  ],
  check: [
    'הכלי מקבל צפייה כשהממלא מאשר מדידה: `PageView` במטא, `page_view` ב-Google Analytics. אחרי ששליחה נשמרה בשרת הוא מקבל `Lead` במטא, או `form_submit` ב-Google Analytics וב-Tag Manager, עם `form_id` ו-`form_slug`.',
    'במטא: ב-Events Manager פותחים Test events, מזינים את קישור הטופס ופותחים אותו משם. ב-Google Analytics: Tag Assistant או DebugView, והדוח Realtime מציג את האירועים תוך שניות. ב-Tag Manager: מצב Preview של הקונטיינר.',
    'שליחה שנעצרה בגלל שדה חסר, או שנכשלה, לא נספרת כהמרה.',
  ],
  problems: [
    {
      problem: 'בבדיקה לא מופיע שום אירוע',
      fix: 'ודאו שלחצתם [[forms.tracking_consent.accept]]: עד שהממלא מאשר, שום דבר לא נטען. בדקו בדפדפן בלי חוסם פרסומות, וודאו שהמצב בלשונית הוא [[editor.form_settings.analytics.status_connected]] ולא [[editor.form_settings.analytics.status_incomplete]].',
    },
    {
      problem: 'בטופס שמוטמע באתר שלכם הכלי לא מדווח',
      fix: 'כך זה מתוכנן: הכלי לא נטען בתוך הטמעה, וגם השאלה לא מופיעה. מודדים באתר עצמו, עם באנר ההסכמה של האתר, ומקבלים את השליחה מהאירוע `submit` של הסקריפט של Formy. פרטים ב[מדריך להטמעת טופס](/help/embed-form-on-website).',
    },
    {
      problem: 'הכלי הפסיק לדווח אחרי שינוי בהגדרות הפרטיות',
      fix: 'בטופס במצב [[editor.form_settings.privacy.preset_protected_title]] הכלי לא נטען, והעורך מציין את זה: [[editor.form_settings.privacy.change_analytics]]. ההגדרה נשמרת וחוזרת כשמכבים את המצב.',
    },
    {
      problem: 'הכלי הפסיק לדווח אחרי מעבר מסלול',
      fix: 'במסלול שמתחת ל-Basic הטופס מפסיק לטעון את הכלי. ההגדרה נשמרת, והמדידה חוזרת כשהמסלול חוזר.',
    },
    {
      problem: 'ב-Google Analytics כל שליחה נספרת פעמיים',
      fix: 'ל-Google Analytics יש אירוע `form_submit` משלו, ב-Enhanced measurement. אם מופעל שם Form interactions, כבו אותו ב-data stream של האתר, או ספרו רק את האירוע שמגיע עם `form_slug`.',
    },
    {
      problem: 'אירוע מפתח חדש לא מופיע בדוחות',
      fix: 'בדוחות הרגילים של Google Analytics עשויות לעבור עד 24 שעות עד שאירוע מפתח חדש מופיע. בינתיים בודקים ב-Realtime או ב-DebugView.',
    },
  ],
  limits: {
    caption: 'פיקסל ו-Google Analytics בטופס, לפי מסלול',
    headers: ['מסלול', 'כלי מדידה בטופס'],
    rows: [
      ...planRows([(tier) => (tier.features.analytics ? 'כלי אחד לכל טופס' : 'לא כלול')]),
      ['ימי הניסיון (14 ימים, ברמת Basic)', 'כלול'],
    ],
  },
  limitNotes: [
    'בכל המסלולים: הכלי לא נטען בטופס מוטמע, בחלון קופץ, בטופס במצב [[editor.form_settings.privacy.preset_protected_title]] ובקישורי חתימה של סבב חתימות.',
  ],
  cannot: [
    'לשלוח אירועים מהשרת: אין ב-Formy חיבור ל-Conversions API של מטא או ל-Measurement Protocol של Google.',
    'לחבר שני כלים ישירות לאותו טופס. בטופס שמוצג בדומיין משלכם משתמשים ב-Tag Manager, וחיבור דומיין כבוי כרגע בשירות.',
    'לטעון כלי לפני שהממלא מאשר, או בתוך הטמעה.',
    'לשלוח אירוע לכל עמוד בטופס של כמה עמודים, או אירוע להתחלת מילוי.',
  ],
  related: [
    { to: '/help/embed-form-on-website', label: 'איך מטמיעים טופס באתר' },
    { to: '/help/personal-prefilled-link', label: 'איך שולחים קישור אישי עם מילוי מראש' },
    { to: '/help/turn-on-sms-notifications', label: 'איך מפעילים התראת SMS על תגובה חדשה' },
  ],
}
