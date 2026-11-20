/**
 * @fileoverview The /integrations directory: every way a Formy form connects
 * to something else, grouped by how it connects, with the plan that includes
 * it and the two pages that explain it.
 *
 * ## What a card says
 *
 * Each entry is one card on /integrations. It states what happens with a
 * response (`does`), how the reader connects it, in the product's own labels
 * (`connect`), and where it stops (`limit`). Its plan comes from a row of the
 * /features capability directory (`capability`, a row id in
 * `data/seo/capability-directory.js`): the page resolves that row's gates
 * against the live plan matrix and `/content/feature-flags` with the same
 * resolver /features uses, so the two directories, the pricing page and the
 * product can't disagree about a plan. `extraGates` add a gate the row doesn't
 * carry (Telegram's bot switch), and `details` add plan details shown under
 * the card (the SMS credits ladder, one Sheets row per item). `products` names
 * the editor cards (`client/data/forms/integrations.json` ids) the connection
 * goes through: when production hides or unconfigures one of them, the card
 * reads "לא זמין כרגע". `limitUnlessDeployment` drops a limit the day that
 * switch turns on (no Formy app on Zapier).
 *
 * ## Links
 *
 * `buyer` lists, best first, the pages that explain whether the connection
 * fits (`/features/*-integration`, see docs/seo/integration-intent-ownership.md);
 * the first one that is live is linked, so a planned page starts being linked
 * the day it ships. `guide` is the slug of the setup guide under
 * /integrations, linked only while it is published, as "מדריך הגדרה: <its card
 * title>" unless `guideLabel` words it for a card that borrows another
 * integration's guide (Notion follows the Make guide). Every published guide is
 * linked from one card or from the "not available" list, so none is left
 * outside the hub (`test/unit/integrations-directory.test.ts`).
 *
 * ## When production changes
 *
 * Re-check the cards whose gates or text depend on the switch, move
 * `INTEGRATIONS_DIRECTORY_VERIFIED_AT` to the day you checked, and keep
 * `INTEGRATIONS_DIRECTORY_CAPABILITIES` in step: page provenance
 * (`data/seo/page-provenance.js`) reads both. The availability badges follow
 * the switches by themselves; the sentences don't.
 *
 * Origin: item #9 of the SEO + GEO plan "expose everything we ship".
 * Written with AI assistance and approved for publication by Tomer Gal (CTO)
 * under his standing approval of 2026-10-16. That approval is not a
 * line-by-line fact-check: the facts were checked against the code and
 * production on the date below (docs/seo/briefs/integrations.md).
 */

import { TOMER_GAL } from '../authors.js'

/**
 * Production's MCP server and the page that explains it, as
 * `data/seo/ai-assistants.js` states them. Copied rather than imported so this
 * page doesn't ship that page's 36 KB of copy; the directory test pins both.
 */
export const MCP_SERVER_URL = 'https://formy.co.il/mcp'
const AI_ASSISTANTS_PATH = '/features/ai-assistants'

/** When every card, gate and link below was last checked against production. */
export const INTEGRATIONS_DIRECTORY_VERIFIED_AT = '2026-11-12'

/** The page's author: the shared record in data/authors.js (SEO plan item #5). */
export const INTEGRATIONS_DIRECTORY_AUTHOR = TOMER_GAL

/**
 * How a card connects, as the chip on the card shows it. `native` is a card
 * in the form's "אינטגרציות" tab; the others name what sits in between.
 */
export const CONNECTION_KINDS = Object.freeze({
  native: 'מובנה ב-Formy',
  webhook: 'דרך כרטיס Webhook',
  make: 'דרך Make',
  platform: 'דרך Make, ‏Zapier או n8n',
  mcp: 'שרת MCP של Formy',
  settings: 'בהגדרות הטופס',
  api: 'API',
})

export const INTEGRATION_GROUPS = Object.freeze([
  {
    id: 'native',
    title: 'מובנים ב-Formy',
    // Its summary lists its cards that production offers (see the resolver).
    summaryFromEntries: true,
    intro: 'לכל אחד מהם יש כרטיס בטופס עצמו, בלשונית "אינטגרציות". לכל חיבור אפשר לקבוע תנאים ב"מתי האינטגרציה תרוץ?", וכל חיבור שומר "אירועים קודמים": מה הצליח, מה לא נשלח ומה נכשל, ולמה.',
  },
  {
    id: 'platform',
    title: 'דרך פלטפורמת אוטומציה',
    summary: 'monday.com, ‏Notion, מערכות CRM, ‏Zapier, ‏n8n וכלים דומים.',
    intro: 'למערכת שאין לה כרטיס ב-Formy, התגובה עוברת דרך כלי אוטומציה: Make מקבל אותה בכרטיס Make, ו-Zapier, ‏n8n וכלים דומים מקבלים אותה בכרטיס Webhook. בצד של Formy זה זמין בכל המסלולים; לכלי האוטומציה יש מחירון משלו.',
    explainer: { path: '/blog/make-vs-zapier-vs-n8n', label: 'לבחירת פלטפורמת אוטומציה לטופס' },
  },
  {
    id: 'ai',
    title: 'עוזרי AI',
    summary: 'Claude, ‏ChatGPT, ‏Cursor ו-VS Code, דרך MCP.',
    intro: `Formy מפעילה שרת MCP בכתובת ${MCP_SERVER_URL}. עוזר AI שמתחבר אליו, אחרי כניסה לחשבון Formy ואישור במסך ההסכמה, קורא את מה שאישרתם ועונה עליו בשיחה.`,
  },
  {
    id: 'measurement',
    title: 'מדידה',
    summary: 'Google Analytics ו-Meta Pixel.',
    intro: 'כלי המדידה שלכם על הטופס, כדי לראות כמה נכנסו וכמה שלחו. הם נטענים רק אחרי שמי שממלא הסכים. בצד של Formy החיבור זמין במסלולי בייסיק ומעלה.',
  },
  {
    id: 'developers',
    title: 'למפתחים',
    summary: 'טוקן API ובקשת חתימה בקריאה אחת.',
    intro: 'מערכת שאתם מפתחים יכולה לעבוד מול Formy ישירות: לקבל כל תגובה ב-Webhook, ולקרוא ולשלוח דרך ה-API.',
  },
  {
    // The id stays for the page's #group-arrangement anchor after the
    // pre-launch period; it now holds accounting connections.
    id: 'arrangement',
    title: 'הנהלת חשבונות',
    summary: 'מורנינג (חשבונית ירוקה).',
    intro: 'חיבור לחשבון מורנינג קיים: מאשרים מייל ממורנינג, ואז טופס יכול להפיק הצעת מחיר, חשבון עסקה או חשבונית מס לפי ההגדרות. בצד של Formy החיבור זמין במסלולי בייסיק ומעלה.',
  },
])

/**
 * The cards, in page order within each group. Every sentence was checked
 * against the code and production on INTEGRATIONS_DIRECTORY_VERIFIED_AT; the
 * claims ledger is docs/seo/briefs/integrations.md.
 */
export const INTEGRATION_ENTRIES = Object.freeze([
  // --------------------------------------------------------------- native
  {
    id: 'google-sheets',
    group: 'native',
    name: 'Google Sheets',
    short: 'Google Sheets',
    icon: 'i-material-symbols:sheets',
    via: 'native',
    capability: 'google-sheets',
    products: ['google_sheets'],
    details: [{ feature: 'repeatable_groups', label: 'שורה נפרדת לכל פריט ברשימת פריטים' }],
    does: 'כל תגובה חדשה נכתבת כשורה בגיליון: גיליון חדש, או גיליון שכבר יש לכם ובוחרים אותו בבורר הקבצים של Google.',
    connect: 'בלשונית "אינטגרציות" בוחרים Google Sheets ומתחברים עם חשבון Google.',
    limit: 'תגובות שהגיעו לפני החיבור לא מועתקות לגיליון.',
    buyer: ['/features/google-sheets-integration'],
    guide: 'how-to-integrate-google-sheets-with-your-form',
  },
  {
    id: 'google-drive',
    group: 'native',
    name: 'Google Drive',
    short: 'Google Drive',
    icon: 'i-material-symbols:add-to-drive',
    via: 'native',
    capability: 'google-drive',
    products: ['google_drive'],
    does: 'קבצים שהועלו בטופס, כולל קובצי חתימה, מועתקים לתיקייה ב-Google Drive שלכם, ואפשר למיין אותם לתת-תיקיות לפי תשובות, למשל שם לקוח ושנה.',
    connect: 'בלשונית "אינטגרציות" בוחרים Google Drive ו"בחירת חשבון Google". ב"תיקיית השורש" אפשר לתת לתיקייה שם; בלי שם היא נקראת כמו הטופס.',
    limit: 'Drive מקבל רק את הקבצים, לתיקייה ש-Formy יוצרת. אי אפשר לבחור תיקייה קיימת.',
    buyer: ['/features/google-drive-integration', '/features/file-upload'],
    guide: null,
  },
  {
    id: 'email',
    group: 'native',
    name: 'מייל: התראה ואישור למי שמילא',
    short: 'מייל',
    icon: 'i-heroicons:envelope-20-solid',
    via: 'native',
    capability: 'email-notifications',
    products: ['email'],
    does: 'מייל על כל תגובה, עם נושא ותוכן שאתם קובעים ועם ה-PDF של התגובה אם תרצו. אפשר גם לשלוח למי שמילא אישור עם עותק של התשובות.',
    connect: 'כרטיס "התראת אימייל" בלשונית "אינטגרציות". אישור למי שמילא מפעילים גם בעורך, בשדה האימייל, תחת "שליחת עותק מהטופס".',
    limit: 'במסלול החינמי ההתראה נשלחת רק לכתובת המייל שלכם.',
    buyer: ['/features/email-notifications'],
    guide: 'how-to-send-an-email-submission-confirmation-to-form-respondents',
  },
  {
    id: 'sms',
    group: 'native',
    name: 'התראת SMS',
    short: 'SMS',
    icon: 'i-heroicons:device-phone-mobile',
    via: 'native',
    capability: 'sms-notifications',
    products: ['sms'],
    details: [{ ladder: 'messaging_credits_per_month', label: 'הודעות SMS בחודש' }],
    does: 'הודעת SMS על תגובה שהושלמה: לעד 10 מספרים קבועים שבעליהם הסכימו לקבל הודעות, או למי שמילא אם סימן בטופס הסכמה.',
    connect: 'כרטיס "התראת SMS" בלשונית "אינטגרציות": בוחרים נמענים וכותבים הודעה של עד 1,000 תווים. היא יוצאת מהמספר המשותף של Formy.',
    limit: 'אין שליחה לפי לוח זמנים, כמו תזכורת לפני תור, ו-SMS שנכשל לא מוחלף במייל.',
    buyer: ['/features/sms-notifications'],
    guide: null,
  },
  {
    id: 'slack',
    group: 'native',
    name: 'Slack',
    short: 'Slack',
    icon: 'i-bxl:slack',
    via: 'native',
    capability: 'slack-discord-telegram',
    products: ['slack'],
    does: 'הודעה לערוץ Slack על כל תגובה, עם התשובות והקישורים שבחרתם להציג.',
    connect: 'יוצרים ב-Slack כתובת Incoming Webhook לערוץ ומדביקים אותה בשדה "כתובת Webhook של Slack".',
    limit: 'ההודעה הולכת לערוץ אחד לכל כרטיס. לערוץ נוסף מוסיפים כרטיס.',
    buyer: ['/features/slack-integration'],
    guide: 'how-to-enable-slack-notifications-on-your-form',
  },
  {
    id: 'discord',
    group: 'native',
    name: 'Discord',
    short: 'Discord',
    icon: 'i-ic:baseline-discord',
    via: 'native',
    capability: 'slack-discord-telegram',
    products: ['discord'],
    does: 'הודעה לערוץ Discord על כל תגובה, עם התשובות שבחרתם להציג.',
    connect: 'יוצרים Webhook בהגדרות הערוץ ב-Discord ומדביקים את הכתובת בשדה "כתובת Webhook של Discord".',
    limit: 'ההודעה הולכת לערוץ אחד לכל כרטיס. לערוץ נוסף מוסיפים כרטיס.',
    buyer: [],
    guide: 'how-to-enable-discord-notifications-for-your-form',
  },
  {
    id: 'telegram',
    group: 'native',
    name: 'Telegram',
    short: 'Telegram',
    icon: 'i-bxl:telegram',
    via: 'native',
    capability: 'slack-discord-telegram',
    products: ['telegram'],
    extraGates: [{ deployment: 'telegram' }],
    does: 'הודעה ב-Telegram על כל תגובה, לחשבון שחיברתם.',
    connect: 'בכרטיס Telegram לוחצים "חיבור חשבון Telegram" ומאשרים את הבוט של Formy.',
    limit: 'לא צריך, וגם אי אפשר, לחבר בוט משלכם: ההודעות יוצאות מהבוט של Formy.',
    buyer: [],
    guide: 'how-to-receive-form-submissions-in-telegram',
  },
  {
    id: 'webhook',
    group: 'native',
    name: 'Webhook',
    short: 'Webhook',
    icon: 'i-material-symbols:webhook',
    via: 'native',
    capability: 'webhook',
    products: ['webhook'],
    does: 'כל תגובה נשלחת כ-JSON לכתובת HTTPS שלכם: לשרת שלכם, למערכת שמקבלת Webhook או לכלי אוטומציה.',
    connect: 'כרטיס "התראת Webhook": מדביקים כתובת, ואפשר להוסיף סוד לחתימת HMAC-SHA256 ועד 10 כותרות.',
    limit: 'כשהיעד לא עונה, Formy מנסה שוב לאורך 24 שעות. את המיפוי לשדות עושים במערכת שמקבלת.',
    buyer: ['/features/webhooks'],
    guide: 'how-to-trigger-a-webhook-on-a-new-form-submission',
  },
  {
    id: 'make',
    group: 'native',
    name: 'Make',
    short: 'Make',
    icon: 'i-material-symbols:automation',
    via: 'native',
    capability: 'make',
    products: ['make'],
    does: 'כל תגובה נשלחת לתרחיש ב-Make כשהיא מתקבלת, בלי בדיקה תקופתית, ומשם ממשיכה לכל שירות ש-Make מחבר.',
    connect: 'ב-Make מוסיפים את המודול Webhooks › Custom webhook, ואת הכתובת שלו מדביקים בכרטיס Make בלשונית "אינטגרציות".',
    limit: 'אין אפליקציה של Formy בספריית האפליקציות של Make: החיבור עובר דרך Custom webhook.',
    buyer: ['/features/zapier-make-integration'],
    guide: 'how-to-connect-your-form-with-make',
  },

  // ------------------------------------------------------------- platform
  {
    id: 'monday',
    group: 'platform',
    name: 'monday.com',
    short: 'monday.com',
    icon: 'i-heroicons:view-columns',
    via: 'make',
    capability: 'monday-via-make',
    products: ['make'],
    does: 'כל תגובה יוצרת פריט בלוח monday.com, עם קישור ל-PDF של התגובה, גם החתום, אם הפעלתם אותו.',
    connect: 'דרך Make: מייבאים את התרחיש המוכן שבמדריך, מחברים את הלוח וממפים עמודות.',
    limit: 'אין אפליקציה של Formy ב-monday.com.',
    buyer: ['/features/monday-integration'],
    guide: 'how-to-connect-your-form-with-monday',
  },
  {
    id: 'zapier',
    group: 'platform',
    name: 'Zapier',
    short: 'Zapier',
    icon: 'i-cib:zapier',
    via: 'webhook',
    capability: 'automation-platforms',
    products: ['webhook'],
    does: 'Zap שמתחיל בכל תגובה לטופס וממשיך לאפליקציות ש-Zapier מחבר.',
    connect: 'ב-Zapier בוחרים בטריגר Catch Hook של Webhooks by Zapier, ואת הכתובת שהוא נותן מדביקים בכרטיס "התראת Webhook".',
    limit: 'אין אפליקציה של Formy ב-Zapier. לפי מרכז העזרה של Zapier, הטריגר Catch Hook לא כלול במסלול החינמי שלהם.',
    limitUnlessDeployment: 'zapier',
    buyer: ['/features/zapier-make-integration'],
    guide: 'how-to-connect-your-form-with-zapier',
  },
  {
    id: 'notion',
    group: 'platform',
    name: 'Notion',
    short: 'Notion',
    icon: 'i-heroicons:circle-stack',
    via: 'platform',
    capability: 'make',
    does: 'כל תגובה הופכת לרשומה חדשה במסד נתונים ב-Notion.',
    connect: 'ב-Make, עם המודול Create a Data Source Item של Notion, או ב-Zapier או n8n שמקבלים את התגובה ב-Webhook.',
    limit: 'אין כרטיס חיבור ל-Notion ב-Formy.',
    buyer: ['/features/notion-integration'],
    guide: 'how-to-connect-your-form-with-make',
    guideLabel: 'מדריך החיבור ל-Make, שממנו ממשיכים ל-Notion',
  },
  {
    id: 'crm',
    group: 'platform',
    name: 'מערכות CRM',
    short: 'CRM',
    icon: 'i-heroicons:user-group',
    via: 'platform',
    capability: 'automation-platforms',
    does: 'פנייה מהטופס נכנסת ל-CRM כליד, איש קשר או עסקה, לפי המיפוי שהגדרתם.',
    connect: 'דרך Make או Zapier, שיש בהם מודולים למערכות CRM רבות, או ב-Webhook ישירות ל-API של ה-CRM, לפי מזהי השדות.',
    limit: 'אין כרטיס חיבור ייעודי ל-CRM, גם לא ל-HubSpot, ‏Salesforce, ‏Pipedrive או Zoho.',
    buyer: ['/features/crm-integration'],
    guide: null,
  },
  {
    id: 'n8n-and-more',
    group: 'platform',
    name: 'n8n, ‏Activepieces, ‏Albato ו-Pabbly',
    short: 'n8n וכלים דומים',
    icon: 'i-heroicons:arrows-right-left',
    via: 'webhook',
    capability: 'automation-platforms',
    products: ['webhook'],
    does: 'תהליך שמתחיל בכל תגובה לטופס, בכל כלי אוטומציה שיודע להתחיל מ-Webhook נכנס.',
    connect: 'פותחים את התהליך בטריגר ה-Webhook של הכלי ומדביקים את הכתובת שלו בכרטיס "התראת Webhook".',
    limit: 'ל-n8n ול-Activepieces יש רכיבים של Formy ב-npm, שאפשר להתקין בהתקנה עצמית של הכלי, אבל בקטלוגים של n8n ושל Activepieces הם עוד לא מופיעים. ל-Albato ול-Pabbly אין אפליקציה של Formy.',
    buyer: ['/features/zapier-make-integration'],
    guide: 'how-to-trigger-a-webhook-on-a-new-form-submission',
    guideLabel: 'מדריך הגדרת Webhook לטופס',
  },

  // ------------------------------------------------------------------- ai
  {
    id: 'ai-assistants',
    group: 'ai',
    name: 'Claude, ‏ChatGPT ועוזרי AI נוספים',
    short: 'Claude ו-ChatGPT',
    icon: 'i-heroicons:sparkles',
    via: 'mcp',
    capability: 'connect-ai-assistants',
    does: 'העוזר קורא את הטפסים, השדות והתגובות שאישרתם לו ועונה עליהם בשיחה. אם נתתם לו הרשאה, הוא גם יוצר טיוטות של טפסים ועורך אותן.',
    connect: 'מוסיפים את formy.co.il/mcp כמחבר ב-Claude, ב-ChatGPT, ב-Cursor או ב-VS Code ונכנסים לחשבון Formy. לא צריך מפתח API.',
    limit: 'טופס שכבר פורסם העוזר לא עורך, ופרסום של טופס או בקשת ייצוא שלו מחכים לאישורכם ב-Formy. ב-ChatGPT החיבור זמין בחשבונות Business, ‏Enterprise ו-Edu, וב-Pro לקריאה בלבד.',
    buyer: [AI_ASSISTANTS_PATH],
    guide: null,
  },

  // ---------------------------------------------------------- measurement
  {
    id: 'tracking',
    group: 'measurement',
    name: 'Google Analytics ו-Meta Pixel',
    short: 'Google Analytics ו-Meta Pixel',
    icon: 'i-heroicons:chart-bar',
    via: 'settings',
    capability: 'tracking-consent',
    does: 'כלי המדידה שלכם נטען בטופס, וכל שליחה נרשמת בו כאירוע: Lead ב-Meta Pixel, ו-form_submit ב-Google Analytics.',
    connect: 'בעורך פותחים את "הגדרות", עוברים ללשונית "אנליטיקה", בוחרים ב"מערכת אנליטיקה" ומזינים את המזהה שלכם.',
    limit: 'נטען רק אחרי שמי שממלא בחר "אישור מדידה", ואף פעם לא בטופס שמוטמע באתר אחר. לכן הכלי יספור פחות מהתגובות בפועל. Google Tag Manager נטען רק בטופס שמוצג בדומיין משלכם, ולא בכתובת של Formy, וחיבור דומיין כבוי כרגע בשירות.',
    buyer: ['/features/conversion-tracking', '/features/form-analytics'],
    guide: null,
  },

  // ----------------------------------------------------------- developers
  {
    id: 'api',
    group: 'developers',
    name: 'API של Formy',
    short: 'API',
    icon: 'i-heroicons:code-bracket',
    via: 'api',
    capability: 'api-tokens',
    does: 'מערכת שלכם קוראת את רשימת הטפסים והשדות, מנהלת חיבורים, ושולחת מסמך שכבר מולא לחתימה בקריאת API אחת.',
    connect: 'יוצרים טוקן בהגדרות החשבון, בלשונית "גישה ל-API", ובוחרים לו הרשאות. הטוקן מוצג פעם אחת.',
    limit: 'ה-API לא מייצא תגובות. הוא מחזיר רק את התגובה האחרונה, כדוגמה למיפוי באוטומציה; את התגובות עצמן מקבלים ב-Webhook.',
    buyer: ['/developers'],
    guide: null,
  },

  // ---------------------------------------------------------- arrangement
  {
    id: 'morning',
    group: 'arrangement',
    name: 'מורנינג (חשבונית ירוקה)',
    short: 'מורנינג',
    icon: 'i-heroicons:document-text',
    via: 'native',
    capability: 'morning-invoices',
    products: ['morning'],
    does: 'מכל תגובה שהושלמה ועומדת בתנאים שהגדרתם מופק במורנינג מסמך: הצעת מחיר, חשבון עסקה או חשבונית מס.',
    connect: 'מנהל סביבת עבודה מחבר חשבון מורנינג קיים בהגדרות סביבת העבודה, בלשונית ״מורנינג״, או מכרטיס "מורנינג (חשבונית ירוקה)" בטופס. מזינים את המייל שאיתו נכנסים למורנינג, מאשרים את המייל ממורנינג, ואז בוחרים את החשבון בטופס.',
    limit: 'Formy לא עורכת ולא מוחקת מסמך אחרי שהופק. קבלות וחשבוניות מס-קבלה לא נתמכות.',
    buyer: ['/features/morning-integration'],
    guide: null,
  },
])

/**
 * Adding a connection to a form, in the product's own labels. Every quoted
 * label is listed in `INTEGRATION_UI_LABELS` with where it comes from, and the
 * directory test checks each one against the product.
 */
export const INTEGRATION_SETUP_STEPS = Object.freeze([
  'פותחים את הטופס ועוברים ללשונית "אינטגרציות".',
  'לוחצים "הוספת אינטגרציה" ובוחרים חיבור. הם מסודרים לפי "התראות", "אוטומציה", "מסדי נתונים" ו"הנהלת חשבונות".',
  'ממלאים את מה שהחיבור מבקש: כתובת, חשבון או נמענים. אם הוא צריך לרוץ רק על חלק מהתגובות, קובעים את זה ב"מתי האינטגרציה תרוץ?".',
  'שומרים, ומוודאים שהמתג "מופעל" דלוק.',
  'שולחים תגובת בדיקה, ובודקים ב"אירועים קודמים" של הכרטיס, וגם במערכת היעד, שהיא הגיעה.',
])

/**
 * Real screenshots of the product, captured on 2026-10-16 from a local run of
 * Formy (the seo-geo-integration trunk) with production's integration switches
 * and fake credentials, on an invented "פנייה לשירות לקוחות" form. The Slack,
 * Webhook and Make cards run only when a checkbox no response ticks is
 * checked, so nothing reached a third party; the email went to a log mailer.
 * Metadata is stripped. /img/** is cached as immutable, so new bytes need new
 * file names. The integrations tab is the page's primaryImageOfPage.
 */
export const INTEGRATION_SCREENSHOTS_CAPTURED_AT = '2026-10-16'

const SCREENSHOT_NOTE = 'צילום מסך מהמוצר, עם נתונים בדויים.'

export const INTEGRATION_SCREENSHOTS = Object.freeze({
  tab: Object.freeze({
    webp: '/img/product/integrations-tab-he.webp',
    jpg: '/img/product/integrations-tab-he.jpg',
    width: 1600,
    height: 837,
    alt: 'הלשונית ״אינטגרציות״ של טופס ב-Formy: הכפתור ״הוספת אינטגרציה״, סינון לפי מצב (הכול 4, פעילות 4, דורשות טיפול 0, מושהות 0) וארבעה חיבורים פעילים. ״התראת אימייל״ לכתובת e2e@example.test מסומנת ״מעבירה״, ו״התראת Slack״, ״התראת Webhook״ ו-Make מסומנות ״ממתינה״. לכל חיבור יש מתג הפעלה ותפריט פעולות.',
    caption: `בלשונית ״אינטגרציות״ כל חיבור הוא כרטיס עם המצב שלו ומתג הפעלה. ${SCREENSHOT_NOTE}`,
  }),
  catalog: Object.freeze({
    webp: '/img/product/integrations-catalog-he.webp',
    jpg: '/img/product/integrations-catalog-he.jpg',
    width: 1000,
    height: 1193,
    alt: 'החלון ״הוספת אינטגרציה״ ב-Formy, עם שדה ״חיפוש אינטגרציה״ והחיבורים לפי קבוצות: ״התראות״ (התראת אימייל, התראת SMS, התראת Slack, התראת Discord, התראת Telegram), ״אוטומציה״ (התראת Webhook ו-Make), ״מסדי נתונים״ (Google Sheets ו-Google Drive) ו״הנהלת חשבונות״ (מורנינג (חשבונית ירוקה)). בתחתית: ״לא מצאתם את מה שחיפשתם?״ והכפתור ״בקשת אינטגרציה״.',
    caption: `החלון ״הוספת אינטגרציה״: החיבורים המובנים לפי קבוצות, ובקשה לחיבור שחסר. ${SCREENSHOT_NOTE}`,
  }),
  events: Object.freeze({
    webp: '/img/product/integration-events-he.webp',
    jpg: '/img/product/integration-events-he.jpg',
    width: 1000,
    height: 701,
    alt: 'החלון ״אירועים קודמים״ של התראת אימייל ב-Formy, עם השעות לפי אזור הזמן Asia/Jerusalem: שתי הרצות מסומנות ״הצליח״, עם ״הרצת האינטגרציה הושלמה בהצלחה.״, וביניהן הרצה אחת מסומנת ״לא נשלח״, עם ״התנאים להרצת האינטגרציה לא התקיימו.״. בכל שורה יש קישור ל״פרטים טכניים״.',
    caption: `ב״אירועים קודמים״ רואים כל הרצה של החיבור: מה הצליח, מה לא נשלח ומה נכשל, ולמה. כאן הרצה אחת לא נשלחה כי התנאי שהוגדר לחיבור לא התקיים. ${SCREENSHOT_NOTE}`,
  }),
})

/**
 * Every product label this page quotes, with its source: an i18n key in
 * `client/i18n/lang/he.json`, or the file that renders it. The directory test
 * fails if a label stops matching the product.
 */
export const INTEGRATION_UI_LABELS = Object.freeze([
  { label: 'אינטגרציות', key: 'forms.show.nav.integrations' },
  { label: 'הוספת אינטגרציה', key: 'forms.integrations.add_button' },
  { label: 'מתי האינטגרציה תרוץ?', key: 'integrations.logic.title' },
  { label: 'מופעל', key: 'integrations.status_toggle_label' },
  { label: 'אירועים קודמים', key: 'integrations.card.events' },
  { label: 'הצליח', key: 'integrations.events.status_success' },
  { label: 'לא נשלח', key: 'integrations.events.status_skipped' },
  { label: 'נכשל', key: 'integrations.events.status_error' },
  { label: 'הרצת האינטגרציה הושלמה בהצלחה.', key: 'integrations.events.messages.success' },
  { label: 'התנאים להרצת האינטגרציה לא התקיימו.', key: 'integrations.events.reasons.conditions_not_met' },
  { label: 'פרטים טכניים', key: 'integrations.events.show_details' },
  { label: 'מעבירה', key: 'integrations.health.state.delivering' },
  { label: 'ממתינה', key: 'integrations.health.state.waiting' },
  { label: 'דורשות טיפול', key: 'forms.integrations.summary.attention' },
  { label: 'מושהות', key: 'forms.integrations.summary.paused' },
  { label: 'חיפוש אינטגרציה', key: 'integrations.catalog.search_placeholder' },
  { label: 'לא מצאתם את מה שחיפשתם?', key: 'integrations.catalog.request.prompt_title' },
  { label: 'בקשת אינטגרציה', key: 'integrations.catalog.request.open_button' },
  { label: 'כתובת Webhook של Slack', key: 'integrations.slack.webhook_label' },
  { label: 'כתובת Webhook של Discord', key: 'integrations.discord.webhook_label' },
  { label: 'התראת SMS', key: 'integrations.sms.name' },
  { label: 'בחירת חשבון Google', key: 'integrations.google_drive.account' },
  { label: 'תיקיית השורש', key: 'integrations.google_drive.root_folder' },
  { label: 'הגדרות', key: 'editor.settings_button' },
  { label: 'אנליטיקה', key: 'editor.settings_modal.analytics' },
  { label: 'מערכת אנליטיקה', key: 'forms.stats.settings.provider_label' },
  { label: 'אישור מדידה', key: 'forms.tracking_consent.accept' },
  { label: 'שליחת עותק מהטופס', key: 'editor.field_panel.submission_copy.title' },
  { label: 'התראות', file: 'client/data/forms/integrations.json' },
  { label: 'אוטומציה', file: 'client/data/forms/integrations.json' },
  { label: 'מסדי נתונים', file: 'client/data/forms/integrations.json' },
  { label: 'הנהלת חשבונות', file: 'client/data/forms/integrations.json' },
  { label: 'התראת אימייל', file: 'client/data/forms/integrations.json' },
  { label: 'התראת Webhook', file: 'client/data/forms/integrations.json' },
  { label: 'התראת Slack', file: 'client/data/forms/integrations.json' },
  { label: 'התראת Discord', file: 'client/data/forms/integrations.json' },
  { label: 'התראת Telegram', file: 'client/data/forms/integrations.json' },
  { label: 'מורנינג (חשבונית ירוקה)', file: 'client/data/forms/integrations.json' },
  { label: 'החיבור למורנינג עוד לא זמין כאן', file: 'client/components/morning/MorningRequestHelp.vue' },
  { label: 'שליחת בקשה לתמיכה', file: 'client/components/morning/MorningRequestHelp.vue' },
  { label: 'חיבור חשבון Telegram', file: 'client/components/open/integrations/TelegramIntegration.vue' },
  { label: 'גישה ל-API', file: 'client/components/users/settings/AccessTokens.vue' },
  { label: 'Webhooks › Custom webhook', file: 'client/components/open/integrations/MakeIntegration.vue' },
])

/**
 * Pages a card may name before they exist: the planned capability pages of
 * the /features directory. Morning's page is live since 2026-10-19,
 * after production partner approval and the customer switch opened connection.
 */
export const INTEGRATIONS_PLANNED_PATHS = Object.freeze([])

/**
 * "What do you want to happen with each response?": a job, and the cards
 * that do it. A card can name the gate of the part it needs (`gate`), when
 * that part has a plan of its own (a confirmation to the respondent is Lite
 * and above, while the email card itself is on every plan).
 */
export const INTEGRATION_TASKS = Object.freeze([
  { id: 'alert', job: 'לקבל התראה כשמגיעה תגובה', entries: [{ id: 'email' }, { id: 'sms' }, { id: 'slack' }, { id: 'discord' }, { id: 'telegram' }] },
  { id: 'sheet', job: 'לרכז את התגובות בגיליון משותף', entries: [{ id: 'google-sheets' }] },
  { id: 'files', job: 'לשמור את הקבצים שהועלו בתיקייה לכל לקוח', entries: [{ id: 'google-drive', gate: { feature: 'drive_folder_routing' } }] },
  { id: 'confirm', job: 'לשלוח למי שמילא אישור עם עותק של התשובות', entries: [{ id: 'email', gate: { feature: 'email_advanced_recipients' } }] },
  { id: 'board', job: 'לפתוח פריט בלוח monday.com', entries: [{ id: 'monday' }] },
  { id: 'lead', job: 'להכניס ליד ל-CRM', entries: [{ id: 'crm' }] },
  { id: 'invoice', job: 'להפיק הצעת מחיר או חשבונית', entries: [{ id: 'morning' }] },
  { id: 'ask-ai', job: 'לשאול את Claude או ChatGPT על התגובות', entries: [{ id: 'ai-assistants' }] },
  { id: 'measure', job: 'למדוד כמה פניות הביא קמפיין', entries: [{ id: 'tracking' }] },
  { id: 'own-system', job: 'להעביר כל תגובה למערכת שפיתחתם', entries: [{ id: 'webhook' }] },
  { id: 'sign-from-system', job: 'לשלוח מסמך לחתימה מתוך מערכת אחרת', entries: [{ id: 'api' }] },
])

/**
 * The entries of `CAPABILITY_LIMITS` (data/seo/capability-directory.js) that
 * are about connecting: the "not available" list on /integrations. Each one
 * disappears by itself the day production ships it, through the condition it
 * carries there. `guide` adds the setup guide that already exists for it.
 */
export const INTEGRATION_LIMIT_IDS = Object.freeze([
  { id: 'no-payments', guide: 'how-to-add-a-payment-field-and-start-accepting-payments-with-stripe', guideLabel: 'מדריך Stripe ותנאי הזמינות' },
  { id: 'no-whatsapp-sending' },
  { id: 'no-zapier-app' },
])

/**
 * The capability ids the page's claims depend on (page provenance, SEO plan
 * item #2), including those it says are unavailable: the rows its cards read
 * their plans from, the manifest entries behind the Make and Notion routes,
 * and the code capabilities behind the "not available" list.
 */
export const INTEGRATIONS_DIRECTORY_CAPABILITIES = Object.freeze([
  'google-sheets', 'item-rows', 'google-drive', 'email-notifications', 'sms-notifications',
  'slack-discord-telegram', 'webhook', 'make', 'monday-via-make', 'automation-platforms',
  'connect-ai-assistants', 'tracking-consent', 'api-tokens', 'signing-request-api', 'morning-invoices',
  'payment-field', 'whatsapp-sending', 'custom-domain',
])
