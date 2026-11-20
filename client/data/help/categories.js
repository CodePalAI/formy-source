/**
 * @fileoverview The sections of the help center at /help, in the order the
 * hub shows them. Each article in data/help/catalog.js names one of these
 * ids; a section with no article is not shown.
 *
 * `guides` lists the integration setup guides that live under /integrations
 * (each the single owner of its "how do I connect X" query,
 * docs/seo/integration-intent-ownership.md). The hub links them in their
 * section rather than repeating them as help articles.
 */

export const HELP_CATEGORIES = Object.freeze([
  {
    id: 'build',
    title: 'בנייה ועריכה של טפסים',
    description: 'שדות שמחשבים לבד, רשימות פריטים, שאלות שמופיעות רק כשצריך, טופס מקובץ PDF ועבודה עם עוזר ה-AI.',
  },
  {
    id: 'share',
    title: 'שיתוף, הטמעה וגישה',
    description: 'קישור אישי לכל לקוח, טופס בתוך האתר שלכם, סיסמה ותאריך סגירה.',
  },
  {
    id: 'signatures',
    title: 'חתימות',
    description: 'סבב חתימות שעובר מאדם לאדם לפי סדר, שליחה מרוכזת של מסמך אחד לכמה חותמים, ובדיקה של מסמך שנחתם ב-Formy.',
  },
  {
    id: 'responses',
    title: 'תשובות, התראות ומדידה',
    description: 'ייצוא לאקסל, סכום ופילוח בסיכום, טיוטה שמשיבים שומרים כדי להמשיך אחר כך, תגובה לכל שורה ברשימה קבועה, הודעת SMS על תגובה חדשה, ופיקסל או Google Analytics בטופס.',
  },
  {
    id: 'connect',
    title: 'חיבורים',
    description: 'קבצים שנשמרים ב-Google Drive, עוזרי AI חיצוניים, ומדריכי החיבור לכלים אחרים.',
    guides: Object.freeze([
      'how-to-integrate-google-sheets-with-your-form',
      'how-to-send-an-email-submission-confirmation-to-form-respondents',
      'how-to-enable-slack-notifications-on-your-form',
      'how-to-receive-form-submissions-in-telegram',
      'how-to-enable-discord-notifications-for-your-form',
      'how-to-trigger-a-webhook-on-a-new-form-submission',
      'how-to-connect-your-form-with-make',
      'how-to-connect-your-form-with-zapier',
      'how-to-connect-your-form-with-monday',
    ]),
  },
])

export const helpCategory = (id) => HELP_CATEGORIES.find((category) => category.id === id) || null
