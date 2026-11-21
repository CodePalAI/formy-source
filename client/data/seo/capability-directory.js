/**
 * @fileoverview The capability directory on /features: every user-facing
 * capability Formy (פורמי) ships, grouped by the job it does, with the plan
 * that includes it and the public page that explains it.
 *
 * ## Where the rows come from
 *
 * Every entry of the in-product capability manifest
 * (`client/data/capabilities.js`, the same list the form assistant answers
 * from) appears in exactly one row, keyed by `manifest`, with its `gates`
 * copied verbatim. `test/unit/capability-directory.test.ts` fails when the
 * manifest gains, loses or regates an entry this file does not reflect, so the
 * directory cannot quietly fall behind the product.
 *
 * The manifest records where things live for the assistant, not everything a
 * buyer asks about, so a few rows describe capabilities it does not list: the
 * field palette, conditional logic, themes. Those carry `evidence`, repo paths
 * the same test checks still exist, so such a row cannot outlive its code.
 *
 * The page does not import the manifest itself. It is well over 100 KB of
 * assistant knowledge, and the directory needs only ids and gates.
 *
 * ## Gates
 *
 * `gates` use the manifest's vocabulary: a plan `feature`, a plan `limit` that
 * must be above zero, or a `deployment` switch. `planGates` add plan gates the
 * pricing config (`api/config/plans.php`, mirrored in
 * `lib/billing/plan-matrix.js`) enforces but the manifest entry does not state.
 * The page resolves both against the live plan matrix, and deployment switches
 * against `/content/feature-flags`, falling back to `VERIFIED_DEPLOYMENT_STATE`
 * for switches that endpoint does not publish. A switched-off capability is
 * shown as unavailable rather than hidden: "does Formy do X" deserves a no.
 *
 * ## Owner pages, and how a new page gets linked
 *
 * `owners` lists, best first, the public pages that explain a capability. The
 * directory links the first one that is live and not on hold: a static path
 * counts as live once it is registered in `STATIC_MARKETING_SITEMAP_ENTRIES`
 * (`lib/seo/indexability-contract.js`); solution, video, blog and template
 * paths are checked against their catalogues by the test instead.
 *
 *   1. A planned page (`PLANNED_OWNER_PATHS`, e.g. /features/calculated-fields)
 *      is already listed first in the rows it covers. Building the page and
 *      adding it to `STATIC_MARKETING_SITEMAP_ENTRIES` — which
 *      `indexability-contract.test.ts` requires of every pages/features file
 *      anyway — is all it takes: the directory starts linking it on the next
 *      build, and the ItemList structured data follows.
 *   2. A page for a capability whose row does not name it: add the path to the
 *      front of that row's `owners` and a label to `OWNER_LABELS`, in the same
 *      commit as the page.
 *   3. A new capability: add it to the manifest (or a row with `evidence`) and
 *      a row here, with a line written for a customer, not for the assistant.
 *
 * Never hard-code a capability link in pages/features/index.vue: the visible
 * list and its structured data are both built from these rows.
 *
 * docs/seo/capability-directory.md is the longer version of this note.
 */

import { TOMER_GAL } from '../authors.js'
import { planFeatureFor } from '../../lib/plan/feature-gates.js'

/** When every row, gate and owner below was last checked against the product. */
export const CAPABILITY_DIRECTORY_VERIFIED_AT = '2026-11-10'

/**
 * The most participants one signing round can save, whatever the plan:
 * `UpdateSigningStepsRequest` validates `steps` with `max:20`. Plans with no
 * `max_signing_steps` of their own (Pro and Unlimited) still stop here, so the
 * directory says "עד 20", never "no limit". capability-directory.test.ts reads
 * the rule from the request and fails when the two drift.
 */
export const SIGNING_PARTICIPANT_SAVE_LIMIT = 20

/**
 * Stated on the page and in its structured data: the shared author record
 * (`client/data/authors.js`, SEO plan item #5). Its `id` is the author key page
 * provenance records use (item #2).
 */
export const CAPABILITY_DIRECTORY_AUTHOR = TOMER_GAL

export const CAPABILITY_JOBS = Object.freeze([
  {
    id: 'build',
    title: 'בניית הטופס',
    summary: 'שדות, עמודים, לוגיקה מותנית, חישובים, רשימות פריטים, עיצוב ותבניות.',
    intro: 'בונים בעורך גרירה, מתבנית או מתיאור בעברית. כל השדות, הלוגיקה והעיצוב זמינים בכל המסלולים, חוץ מכמה יכולות שמסומנות כאן במסלול שלהן.',
  },
  {
    id: 'sign',
    title: 'חתימה ואישורים',
    summary: 'חתימה בטופס, סבבי חתימה ואישור, שליחה מרוכזת, ראיות ובדיקת מסמך חתום.',
    intro: 'חתימה ב-Formy היא חתימה אלקטרונית רגילה עם תיעוד ראיות. הממלא חותם בטופס, ואחריו התגובה יכולה לעבור לאנשים נוספים לחתימה או לאישור, לפי הסדר. המכסה סופרת מסמכים חתומים, לא חותמים.',
  },
  {
    id: 'send',
    title: 'שליחה ושיתוף',
    summary: 'קישור, קוד QR, הטמעה באתר, קישורים אישיים ממולאים מראש ואנשי קשר.',
    intro: 'טופס מפורסם מקבל קישור ציבורי. משתפים אותו בעצמכם בוואטסאפ, במייל או בשלט עם קוד QR, מטמיעים באתר או שולחים לכל נמען קישור אישי עם הפרטים שלו.',
  },
  {
    id: 'collect',
    title: 'תגובות ונתונים',
    summary: 'טבלת תגובות, ייצוא, PDF לכל תגובה, סיכום לפי שאלה ואנליטיקה.',
    intro: 'אין מכסת תגובות באף מסלול. התגובות נשמרות בטבלה שאפשר לחפש, לסנן ולייצא, ולכל תגובה אפשר להפיק PDF.',
  },
  {
    id: 'connect',
    title: 'חיבורים ואוטומציות',
    summary: 'מייל, SMS, Slack, Google Sheets ו-Drive, Webhook, Make, מורנינג ו-API.',
    intro: 'כל תגובה יכולה להפעיל התראה, לכתוב שורה בגיליון, להעתיק קבצים ל-Drive (ממסלול לייט) או להישלח למערכת אחרת. מה שאין לו חיבור מובנה, כמו monday.com או CRM, מתחבר דרך Make או Webhook.',
    hub: { path: '/integrations', label: 'כל החיבורים ומדריכי ההגדרה' },
  },
  {
    id: 'manage',
    title: 'ניהול, צוות ופרטיות',
    summary: 'פרסום וסגירה, סיסמה, צוותים וסביבות עבודה, מכסות, אחסון ומחיקת נתונים.',
    intro: 'כאן מה שקורה סביב הטופס: מי ממלא ועד מתי, מי בצוות רואה ועורך, איפה הנתונים נשמרים ומתי הם נמחקים.',
  },
  {
    id: 'ai',
    title: 'עוזר AI',
    summary: 'בונה טופס מתיאור או מסריקה ועורך אותו בצ׳אט. ChatGPT ו-Claude מתחברים לקריאת טפסים ותגובות ולעבודה על טיוטות.',
    intro: 'עוזר ה-AI של Formy בונה טופס מתיאור או מקובץ ועורך טופס קיים בשיחה. שינויים כמו פרסום, סבב חתימות או חיבור נשמרים רק אחרי שאישרתם. כל פעולת AI נספרת ממכסת הבקשות החודשית של המסלול.',
  },
])

/**
 * Deployment switches a row may name, beyond the manifest's own
 * `DEPLOYMENT_SWITCHES`, mapped to where `/content/feature-flags` publishes
 * them. A list means every path must read true. A switch with no path here is
 * not published by that endpoint and is read from `VERIFIED_DEPLOYMENT_STATE`.
 */
export const DEPLOYMENT_FLAG_PATHS = Object.freeze({
  input_masks: 'upstream_v2.input_masks',
  sms: 'messaging.sms',
  whatsapp: 'messaging.whatsapp',
  google_sheets: 'integrations_configured.google_sheets',
  google_drive: ['integrations.google_drive', 'integrations_configured.google_drive'],
  zapier: 'integrations.zapier',
  telegram: 'integrations_configured.telegram',
  morning: 'integrations.morning',
  custom_domains: 'custom_domains',
  payments: 'payments.enabled',
  computed_fields: 'computed_fields',
  repeatable_groups: 'repeatable_groups',
  ai: 'ai_features',
})

/**
 * What production ran on `CAPABILITY_DIRECTORY_VERIFIED_AT`, read from
 * https://formy.co.il/api/content/feature-flags, the repository variables
 * `.github/workflows/deploy-prod.yml` deploys with, and
 * `infra/terraform/service_common.tf`. Used for switches the feature-flags
 * endpoint does not publish (`pdf`, `mcp`), and as the fallback when it cannot
 * be read. Update it whenever a switch changes in production.
 *
 * Morning has two more triggers the endpoint does not publish: Morning's
 * production partner code in formy/prod/app (each Deploy to Production logs
 * "Morning partner codes present for: [...]"; until it lists "production",
 * nobody can connect a real Morning account) and
 * MORNING_PARTNER_CUSTOMERS_ENABLED. When either changes, re-check the
 * `morning-invoices` row's `availability` and every page the runbook lists
 * (docs/morning-integration-runbook.md, "Switch-on checklist").
 */
export const VERIFIED_DEPLOYMENT_STATE = Object.freeze({
  pdf: true, // FORMY_PDF_ENABLED is hard-coded "true" in service_common.tf
  input_masks: true,
  sms: true, // FORMY_SMS_ENABLED and FORMY_SMS_ALL_WORKSPACES, Micropay sender approved
  whatsapp: false,
  google_sheets: true,
  google_drive: true,
  zapier: false, // no Formy-built Zapier app; Zapier works through the webhook
  telegram: true,
  morning: true, // deployment switch; production partner code and customer connections on since 2026-10-19
  custom_domains: false,
  mcp: true, // https://formy.co.il/mcp answers, with OAuth discovery documents
  payments: false, // no Stripe Connect credentials, so no payment block
  computed_fields: true,
  repeatable_groups: true,
  ai: true,
})

/**
 * Plan features the signature-form trial holds back until someone pays
 * (`PlanPolicy::TRIAL_WITHHELD_FEATURES`).
 */
export const TRIAL_WITHHELD_FEATURES = Object.freeze(['bulk_send', 'phone_delivery', 'team_invites'])

/**
 * Pages planned under the SEO + GEO capability plan (Oct 2026), named in rows
 * before they exist. Each is linked automatically once it is live.
 */
export const PLANNED_OWNER_PATHS = Object.freeze([
  '/features/calculated-fields',
  '/features/repeatable-items',
  '/features/prefilled-links',
  '/features/sms-notifications',
  '/features/quote-acceptance',
  '/features/form-access-controls',
  '/features/barcode-scanner-field',
  '/features/conversion-tracking',
  '/features/responses-and-exports',
  '/features/ai-form-assistant',
  '/features/ai-assistants',
  '/features/google-drive-integration',
  '/features/document-studio',
  '/developers',
])

/**
 * Live pages the directory must not link, because their copy promises
 * something the product does not do. A path here is skipped as an owner until
 * its line is deleted, in the same commit that fixes the page.
 *
 * Empty since 2026-10-16: the truth audit of /features (SEO plan item #1,
 * docs/seo/audits/2026-10-truth-audit.md) found every feature page either
 * already truthful on templates-integration or fixed it.
 */
export const OWNER_PAGES_ON_HOLD = Object.freeze({})

/** Anchor text for every owner page, describing the page it opens. */
export const OWNER_LABELS = Object.freeze({
  '/features/accessibility': 'בסיס הנגישות',
  '/features/ai-assistants': 'חיבור עוזרי AI ‏(MCP)',
  '/features/ai-form-assistant': 'עוזר ה-AI בעורך',
  '/features/ai-form-builder': 'יצירת טופס עם AI',
  '/features/anti-spam-captcha': 'הגנה מספאם ובוטים',
  '/features/appointment-booking': 'טופס בקשה לתור',
  '/features/approval-workflow': 'תהליך אישור מסמכים',
  '/features/barcode-scanner-field': 'שדה סריקת ברקוד',
  '/features/calculated-fields': 'שדות מחושבים',
  '/features/conditional-logic': 'לוגיקה מותנית',
  '/features/conversion-tracking': 'מדידת המרות בטופס',
  '/features/crm-integration': 'חיבור ל-CRM',
  '/features/custom-domain': 'דומיין מותאם',
  '/features/digital-signature': 'חתימה דיגיטלית בטופס',
  '/features/document-studio': 'סטודיו מסמכים',
  '/features/email-notifications': 'התראות מייל',
  '/features/embed-forms': 'הטמעת טופס באתר',
  '/features/file-upload': 'העלאת קבצים',
  '/features/form-access-controls': 'סיסמה, סגירה ומגבלת תגובות',
  '/features/form-analytics': 'אנליטיקה לטפסים',
  '/features/form-branding': 'מיתוג ועיצוב',
  '/features/form-templates': 'תבניות טפסים',
  '/features/google-drive-integration': 'חיבור ל-Google Drive',
  '/features/google-sheets-integration': 'חיבור ל-Google Sheets',
  '/features/hebrew-rtl-forms': 'טפסים בעברית ו-RTL',
  '/features/monday-integration': 'חיבור ל-monday.com',
  '/features/morning-integration': 'חיבור למורנינג',
  '/features/multi-step-forms': 'טפסים מרובי עמודים',
  '/features/notion-integration': 'חיבור ל-Notion דרך אוטומציה',
  '/features/paper-form-to-digital': 'מטופס נייר לטופס דיגיטלי',
  '/features/payment-forms': 'טפסי תשלום',
  '/features/pdf-export': 'ייצוא PDF',
  '/features/prefilled-links': 'קישורים ממולאים מראש',
  '/features/privacy-compliance': 'פרטיות בטפסים',
  '/features/qr-code-forms': 'קוד QR לטופס',
  '/features/quiz-builder': 'בוחן ושאלון עם ניקוד',
  '/features/quote-acceptance': 'אישור הצעת מחיר',
  '/features/repeatable-items': 'רשימת פריטים בטופס',
  '/features/responses-and-exports': 'תגובות וייצוא',
  '/features/save-and-resume': 'שמירה והמשך מילוי',
  '/features/send-for-signature': 'שליחת מסמך לחתימה',
  '/features/slack-integration': 'התראות Slack',
  '/features/sms-notifications': 'התראות SMS לטפסים',
  '/features/team-collaboration': 'עבודת צוות',
  '/features/unlimited-responses': 'מה נספר במכסה',
  '/features/webhooks': 'Webhook לטופס',
  '/features/white-label': 'White Label לטפסים',
  '/features/zapier-make-integration': 'Zapier,‏ Make ו-n8n',
  '/developers': 'מדריך למפתחים',
  '/blog/approved-vs-regular-digital-signature': 'חתימה מאושרת או רגילה',
  '/blog/how-to-sign-a-pdf': 'איך חותמים על PDF',
  '/integrations/how-to-connect-your-form-with-make': 'מדריך חיבור ל-Make',
  '/integrations/how-to-connect-your-form-with-monday': 'מדריך חיבור ל-monday.com',
  '/pricing': 'מחירים ומכסות',
  '/privacy-policy': 'מדיניות הפרטיות',
  '/security-policy': 'מדיניות אבטחת מידע',
  '/solutions/field-service-forms': 'טפסים לבעלי מקצוע ולעבודה בשטח',
  '/solutions/online-form-builder': 'מערכת לבניית טפסים',
  '/templates': 'מאגר התבניות',
  '/tools/price-quote-generator': 'מחולל הצעת מחיר',
  '/tools/signature-verification': 'בדיקת קובץ חתום',
  '/videos/accessible-form-keyboard-check': 'סרטון: בדיקת נגישות לטופס',
  '/videos/conditional-logic-show-hide-field': 'סרטון: לוגיקה מותנית',
  '/videos/create-form-with-ai': 'סרטון: טופס עם AI',
  '/videos/email-notification-new-response': 'סרטון: מייל על כל תגובה',
  '/videos/form-with-signature-from-template': 'סרטון: טופס עם חתימה מתבנית',
  '/videos/publish-and-share-form': 'סרטון: קישור, QR והטמעה',
  '/videos/registration-form-from-scratch': 'סרטון: בניית טופס מאפס',
  '/videos/send-form-for-signature-whatsapp': 'סרטון: שליחה לחתימה',
  '/videos/signing-round-rental-agreement': 'סרטון: סבב חתימות',
  '/videos/view-responses-download-pdf': 'סרטון: תגובות ו-PDF',
})

/**
 * One row per capability, in the order the page shows them. `gates` on a
 * manifest row are the manifest's own, verbatim; see the file comment.
 */
export const CAPABILITY_ROWS = Object.freeze([
  // ---------------------------------------------------------------- build
  {
    id: 'field-types',
    manifest: null,
    job: 'build',
    name: 'סוגי שדות',
    line: 'יותר מ-20 סוגי שדות בעורך גרירה: טקסט קצר ועשיר, אימייל, טלפון, כתובת אינטרנט, מספר, תאריך ושעה, בחירה יחידה ומרובה, רשימה נפתחת, תיבת סימון, מתג, מטריצה, דירוג, סולם, מחוון וחתימה, ולצידם בלוקים של טקסט, תמונה, וידאו, אודיו ומפריד.',
    gates: [],
    details: [
      { feature: 'file_upload', label: 'שדה קובץ' },
      { freeLimit: 'fields_per_form', text: (n) => `במסלול החינמי טופס מפורסם מוגבל ל-${n} שאלות` },
    ],
    owners: ['/solutions/online-form-builder', '/videos/registration-form-from-scratch'],
    evidence: ['client/data/blocks_types.json', 'client/components/open/forms/components/form-components/AddFormBlock.vue'],
  },
  {
    id: 'form-styles-and-pages',
    manifest: null,
    job: 'build',
    name: 'טופס קלאסי או ממוקד, ועמודים',
    line: 'בסגנון הקלאסי כמה שאלות בכל עמוד, ומעברי עמוד מפצלים טופס ארוך לשלבים עם מד התקדמות וכפתורי "הבא" ו"הקודם" בטקסט שתבחרו. בסגנון הממוקד, כמו Typeform, שאלה אחת בכל מסך, עם מעבר אוטומטי אחרי בחירת תשובה.',
    gates: [],
    owners: ['/features/multi-step-forms'],
    evidence: ['client/components/open/forms/components/form-components/FormCustomization.vue', 'client/data/blocks_types.json'],
  },
  {
    id: 'conditional-logic',
    manifest: 'conditional-logic',
    job: 'build',
    name: 'לוגיקה מותנית',
    line: 'כלל על שדה מציג, מסתיר, הופך לחובה, נועל או ממלא אותו לפי תשובות קודמות, עם תנאים של "וגם" ו"או" בקבוצות מקוננות. אפשר גם לדלג בין עמודים ולבחור עמוד סיום. הכללים נבדקים בדפדפן ושוב בשרת בזמן השליחה.',
    gates: [],
    owners: ['/features/conditional-logic', '/videos/conditional-logic-show-hide-field'],
  },
  {
    id: 'endings',
    manifest: null,
    job: 'build',
    name: 'עמוד תודה וסיומים מותנים',
    line: 'אחרי השליחה הממלא רואה הודעת תודה שכתבתם. אפשר להוסיף עד 10 סיומים מותנים, לפי מה שענה: הודעת סיום אחרת או הפניה לכתובת אחרת (ממסלול לייט).',
    gates: [],
    details: [{ feature: 'redirect_url', label: 'הפניה לכתובת אחרת אחרי השליחה' }],
    owners: ['/features/conditional-logic'],
    evidence: ['client/components/open/forms/components/form-components/FormEndingRules.vue', 'client/components/open/forms/components/form-components/FormSubmissionSettings.vue'],
  },
  {
    id: 'calculated-fields',
    manifest: 'calculated-fields',
    job: 'build',
    name: 'שדות מחושבים',
    line: 'שדה מחושב מסכם, מחסר, מכפיל או ממצע שדות אחרים, מחשב משך זמן בין שני תאריכים או מוציא חודש ושנה מתאריך, עד 50 שדות מחושבים בטופס (במסלול החינמי הם נספרים במגבלה של 30 שאלות לטופס). השרת מחשב כל ערך מחדש בזמן השליחה.',
    gates: [{ deployment: 'computed_fields' }],
    details: [
      { freeLimit: 'fields_per_form', text: (n) => `במסלול החינמי טופס מפורסם מוגבל ל-${n} שאלות, כולל השדות המחושבים` },
    ],
    owners: ['/features/calculated-fields', '/features/quiz-builder'],
  },
  {
    id: 'option-scores',
    manifest: 'option-scores',
    job: 'build',
    name: 'ניקוד לתשובות ותוצאה לפי טווח',
    line: 'בשאלת בחירה נותנים ניקוד לכל אפשרות, גם שלילי. שדה מחושב מסכם את הניקוד, ואפשר להציג לכל טווח של הסכום פסקת תוצאה משלו, וכך בונים מבחן, שאלון הערכה או בדיקה עצמית. אין מפתח תשובות, טיימר או ערבוב של סדר השאלות.',
    gates: [{ deployment: 'computed_fields' }],
    owners: ['/features/quiz-builder', '/features/calculated-fields'],
  },
  {
    id: 'repeatable-group',
    manifest: 'repeatable-group',
    job: 'build',
    name: 'רשימת פריטים בטופס',
    line: 'שדה שמחזיק רשימה: כמה פריטים בהזמנה אחת או כמה משתתפים בהרשמה אחת. הממלא מוסיף שורות לפי הצורך (עד 20, או עד 100 אם הגדרתם כך), וכל הפריטים נשמרים בתגובה אחת.',
    gates: [{ feature: 'repeatable_groups' }],
    planGates: [{ deployment: 'repeatable_groups' }],
    owners: ['/features/repeatable-items'],
  },
  {
    id: 'barcode-scanner',
    manifest: 'barcode-scanner',
    job: 'build',
    name: 'סריקת ברקוד וקוד QR בטופס',
    // UPC-E is offered in the field settings but does not decode (verified
    // 2026-10-17, SEO #17), so the line names only the formats that read.
    line: 'שדה שפותח את מצלמת הטלפון או המחשב וקורא ברקוד אל תוך הטופס: קוד QR, ‏EAN-13, ‏EAN-8, ‏UPC-A, ‏Code 128 או Code 39, לפי מה שבחרתם בהגדרות השדה. הסריקה עובדת בקישור הטופס, ולא בטופס שמוטמע באתר.',
    gates: [],
    owners: ['/features/barcode-scanner-field'],
  },
  {
    id: 'input-masks',
    manifest: null,
    job: 'build',
    name: 'תבנית קלט',
    line: 'תבנית קלט מחייבת מבנה קבוע בזמן ההקלדה, עם תבניות מוכנות לנייד, לטלפון קווי, לתאריך, למיקוד ולמספר תעודת זהות. התבנית בודקת את המבנה בלבד, ולא את ספרת הביקורת של תעודת הזהות.',
    gates: [{ deployment: 'input_masks' }],
    owners: [],
    evidence: ['client/components/forms/heavy/MaskInput.vue', 'api/app/Rules/InputMaskRule.php'],
  },
  {
    id: 'masked-input',
    manifest: 'masked-input',
    job: 'build',
    name: 'שדה שמסתיר את מה שמקלידים',
    line: 'שדה טקסט יכול להציג כוכביות במקום התווים בזמן ההקלדה, למשל כשממלאים במקום ציבורי. זה מסתיר את הערך על המסך בלבד ואינו הצפנה: הערך נשמר ונקרא כרגיל בתגובות.',
    gates: [{ feature: 'secret_input' }],
    owners: [],
  },
  {
    id: 'hidden-fields-and-ids',
    manifest: null,
    job: 'build',
    name: 'שדות מוסתרים ומזהים אוטומטיים',
    line: 'שדה מוסתר שומר בתגובה ערך שהממלא לא רואה, למשל מספר לקוח שהגיע בקישור ממולא מראש. שדה יכול גם להתמלא לבד במספר רץ או במזהה ייחודי לכל תגובה (ממסלול לייט).',
    gates: [],
    details: [{ feature: 'generated_ids', label: 'מספר רץ ומזהה ייחודי' }],
    owners: ['/features/prefilled-links'],
    evidence: ['client/components/open/forms/components/FormFieldsEditor.vue', 'client/components/open/forms/fields/components/FieldOptions.vue'],
  },
  {
    id: 'themes-and-branding',
    manifest: null,
    job: 'build',
    name: 'עיצוב ומיתוג',
    line: 'ערכות נושא, צבע מותג, מצב כהה, גופן, ארבעה גדלי טקסט, לוגו, תמונת כריכה ורוחב הטופס. הגופן עובר גם לקובץ ה-PDF, וכך גם צבע המותג אם בחרתם בזה.',
    gates: [],
    details: [{ feature: 'custom_css', label: 'CSS מותאם' }],
    owners: ['/features/form-branding'],
    evidence: ['client/components/open/forms/components/form-components/FormCustomization.vue'],
  },
  {
    id: 'form-fonts',
    manifest: 'form-fonts',
    job: 'build',
    name: 'גופנים בעברית',
    line: 'עשרה גופנים עם עברית מלאה: שישה בלי תגים, שלושה עם תגים ו-Fredoka המעוגל. כל גופן מוצג בבורר בעברית, ונראה אותו דבר בטופס, בתצוגה המקדימה ובקובץ ה-PDF.',
    gates: [],
    owners: ['/features/form-branding'],
  },
  {
    id: 'page-background',
    manifest: 'page-background',
    job: 'build',
    name: 'רקע לעמוד הטופס',
    line: 'צבע, מעבר צבע או תמונה מאחורי הטופס, עם משטח אחיד מתחת לשאלות ושכבת הכהיה שנבחרת לבד כדי שהטקסט יישאר קריא. אפשר לצבוע באותו גוון גם את הנייר של קובץ ה-PDF.',
    gates: [],
    owners: ['/features/form-branding'],
  },
  {
    id: 'workspace-brand',
    manifest: 'workspace-brand',
    job: 'build',
    name: 'מיתוג אחד לכל הטפסים',
    line: 'לוגו, צבע, גופן, רקע ונייר מכתבים שמגדירים פעם אחת בהגדרות סביבת העבודה. כל טופס משתמש בהם כל עוד לא שינה אותם בעצמו, וטופס חדש מתחיל בהם. מנהלי סביבת העבודה עורכים, ושאר החברים רואים.',
    gates: [{ feature: 'remove_branding' }],
    owners: ['/features/form-branding'],
  },
  {
    id: 'pdf-letterhead',
    manifest: 'pdf-letterhead',
    job: 'build',
    name: 'נייר מכתבים ל-PDF',
    line: 'נייר המכתבים של הארגון בכל עמוד של קובץ ה-PDF: עמוד מכתבים שמעלים כתמונה או כ-PDF, או לוגו, שם הארגון ושורת פרטי קשר שמרכיבים בעורך. התצוגה המקדימה מצוירת במנוע ה-PDF עצמו.',
    gates: [{ feature: 'remove_branding' }],
    owners: ['/features/form-branding'],
  },
  {
    id: 'remove-branding',
    manifest: null,
    job: 'build',
    name: 'הסרת המיתוג של Formy',
    line: 'מסתירים את "נוצר עם Formy" בתחתית הטופס ואת המיתוג של Formy במיילי ההתראה של הטופס. הקישורים למדיניות הפרטיות ולדיווח על תוכן פוגעני נשארים בכל טופס.',
    gates: [{ feature: 'remove_branding' }],
    owners: ['/features/white-label', '/features/form-branding'],
    evidence: ['client/components/pages/forms/show/FormBrandingFooter.vue', 'api/resources/views/vendor/mail/html/message.blade.php'],
  },
  {
    id: 'language-and-direction',
    manifest: null,
    job: 'build',
    name: 'שפה וכיוון לכל טופס',
    line: 'כברירת מחדל הטופס, הודעות השגיאה, המיילים וה-PDF בעברית ומימין לשמאל, כולל שורות שמשלבות עברית ואנגלית. טופס שהשאלות שלו כתובות באנגלית מוצג לממלא באנגלית ומשמאל לימין.',
    gates: [],
    owners: ['/features/hebrew-rtl-forms'],
    evidence: ['client/components/open/forms/components/form-components/FormCustomization.vue', 'client/i18n/lang/he.json'],
  },
  {
    id: 'accessibility-baseline',
    manifest: null,
    job: 'build',
    name: 'בסיס נגישות',
    line: 'בסיס נגישות לטפסים בעברית: תוויות לשדות, הודעות שגיאה בטקסט, ניווט במקלדת ומצבי מיקוד ברכיבי הליבה. זה בסיס ולא אישור עמידה בתקן: את הטופס הסופי, עם התוכן והעיצוב שלכם, צריך לבדוק.',
    gates: [],
    owners: ['/features/accessibility', '/videos/accessible-form-keyboard-check'],
    evidence: ['client/components/forms/useFormInput.js', 'client/pages/accessibility-statement.vue'],
  },
  {
    id: 'templates',
    manifest: 'templates',
    job: 'build',
    name: 'תבניות',
    line: 'גלריית תבניות בעברית שממנה פותחים טופס חדש עם השאלות, העיצוב וההגדרות. אפשר גם לשמור טופס שלכם כתבנית. תבנית לא מעתיקה תגובות, סיסמה או תאריך סגירה.',
    gates: [],
    owners: ['/features/form-templates', '/templates'],
  },

  // ----------------------------------------------------------------- sign
  {
    id: 'signature-field',
    manifest: null,
    job: 'sign',
    name: 'חתימה בתוך הטופס',
    line: 'הממלא חותם באצבע, בעט או בעכבר, אחרי שאישר את ההסכמה לחתימה אלקטרונית. ממסלול לייט אפשר גם להעלות תמונה של חתימה במקום לצייר. כל תגובה חתומה נשמרת עם זמן השרת, כתובת ה-IP, פרטי הדפדפן וטביעת SHA-256 של התשובות, גם בטופס שלא שומר כתובות IP של ממלאים.',
    gates: [],
    details: [{ feature: 'file_upload', label: 'העלאת תמונת חתימה' }],
    owners: ['/features/digital-signature', '/videos/form-with-signature-from-template'],
    evidence: ['client/components/forms/heavy/SignatureInput.vue'],
  },
  {
    id: 'signature-stamp',
    manifest: 'signature-stamp',
    job: 'sign',
    name: 'חתימה וחותמת',
    line: 'החותם מוסיף את חותמת החברה באותו שדה וחותם מעליה: מצלם חותמת על נייר, מעלה תמונה, יוצר חותמת חדשה או בוחר חותמת ששמר במכשיר. ב-PDF החותמת והחתימה מודפסות יחד, ובתעודת ההשלמה מופיעה החותמת עם טביעת SHA-256 שלה.',
    gates: [{ feature: 'file_upload' }],
    owners: ['/features/digital-signature'],
  },
  {
    id: 'signing-flow',
    manifest: 'signing-flow',
    job: 'sign',
    name: 'סבב חתימות ואישורים',
    line: 'אחרי שהטופס נשלח, התגובה עוברת לאנשים נוספים לפי הסדר: לחתימה, לאישור, לאישור קריאה או לעותק בלבד. אפשר לשלוח לסבב רק תגובות שעומדות בתנאים, ולהודיע לממלא שהטופס ממשיך לאישור. כברירת מחדל, כשכולם חתמו ואישרו, כל מי שהוזמן לסבב, אתם ומי שמילא את הטופס מקבלים במייל את ה-PDF החתום.',
    gates: [],
    details: [{
      ladder: 'max_signing_steps',
      label: 'משתתפים בסבב, מלבד ממלא הטופס',
      cap: SIGNING_PARTICIPANT_SAVE_LIMIT,
      unlimited: `סבב חתימות של עד ${SIGNING_PARTICIPANT_SAVE_LIMIT} משתתפים, בלי תקרה נוספת מצד המסלול`,
    }],
    owners: ['/features/send-for-signature', '/features/approval-workflow', '/videos/signing-round-rental-agreement'],
  },
  {
    id: 'approval-workflow',
    manifest: null,
    job: 'sign',
    name: 'תהליך אישור בלי חתימה',
    line: 'בקשה שעוברת לאישור של מנהל ואחריו של כספים, בלי שמישהו חותם: כל שלב מאשר, דוחה או מחזיר לתיקון. שלבי אישור, אישור קריאה ועותק לא נספרים במכסת המסמכים החתומים, בשום מסלול.',
    gates: [],
    owners: ['/features/approval-workflow'],
    evidence: ['api/app/Services/Signing/SigningFlowService.php', 'client/components/signing/SigningTimeline.vue'],
  },
  {
    id: 'signing-reminders-and-returns',
    manifest: 'signing-reminders-and-returns',
    job: 'sign',
    name: 'תזכורות, תוקף, דחייה והחזרה לתיקון',
    line: 'נמען שעוד לא פעל מקבל תזכורת אוטומטית כל 72 שעות, עד 3 תזכורות, ואפשר לשלוח לו גם תזכורת ידנית. לכל שלב אפשר לקבוע אחרי כמה שעות הבקשה פוקעת. הנמען יכול לאשר, לדחות או להחזיר לתיקון כשהרשיתם, ובעל הטופס רואה את המצב של כל תגובה בציר החתימות שלה.',
    gates: [],
    owners: ['/features/send-for-signature'],
  },
  {
    id: 'signing-otp',
    manifest: 'signing-otp',
    job: 'sign',
    name: 'קוד אימות חד-פעמי לחותם',
    line: 'אפשר לדרוש מהחותם קוד חד-פעמי לפני שהוא חותם. הקוד מראה שיש לו גישה לתיבת המייל או לטלפון שאליהם נשלח הקוד (ב-SMS ממסלול לייט), ולא מוכיח זהות אזרחית או סמכות לחתום.',
    gates: [],
    owners: ['/features/send-for-signature', '/features/digital-signature'],
  },
  {
    id: 'signing-certificate-and-evidence',
    manifest: 'signing-certificate-and-evidence',
    job: 'sign',
    name: 'תעודת השלמה וראיות חתימה',
    line: 'ה-PDF של תגובה חתומה כולל כברירת מחדל אישור השלמה, ואפשר לכבות אותו: מועד לפי שעון השרתים של Formy, כתובת IP, דפדפן ומכשיר, תיעוד קוד חד-פעמי אם הופעל, ההסכמה, טביעת אצבע של הנתונים, יומן ראיות שכל רשומה בו מקושרת ב-hash לקודמת, וסבב החתימות. זה מסמך ש-Formy מפיקה, ואינו תעודה דיגיטלית של גורם מאשר או אימות זהות. הראיות נשמרות ברשומת התגובה גם בלי האישור.',
    gates: [],
    owners: ['/features/digital-signature'],
  },
  {
    id: 'signature-verification',
    manifest: 'signature-verification',
    job: 'sign',
    name: 'בדיקת מסמך חתום',
    line: 'תגובה חתומה נבדקת מחלון התגובה או מעמוד הבדיקה שהתעודה מקשרת אליו, ואפשר להשוות אליה קובץ PDF לפי טביעת SHA-256 בלבד. הכלי החינמי באתר בודק בדפדפן קובץ שקיבלתם, בלי להעלות אותו.',
    gates: [],
    owners: ['/tools/signature-verification'],
  },
  {
    id: 'document-signing-pdf',
    manifest: 'document-signing-pdf',
    job: 'sign',
    name: 'חתימה על PDF מקורי',
    line: 'מעלים PDF קיים, עד 10MB ו-30 עמודים, ממקמים עליו שדות מהטופס ואוספים חתימה אלקטרונית על הדפים המקוריים. קובץ מוצפן או PDF שכבר נושא חתימה דיגיטלית לא נתמכים.',
    gates: [{ deployment: 'pdf' }],
    owners: ['/blog/how-to-sign-a-pdf'],
  },
  {
    id: 'quote-acceptance',
    manifest: 'quote-acceptance',
    job: 'sign',
    name: 'אישור הצעת מחיר',
    line: 'הצעת מחיר נבנית כטופס רגיל: הספק ממלא ושולח, וסבב חתימה מעביר את ההצעה ללקוח לאישור או לחתימה. הלקוח חותם על ההצעה כפי שהוגשה ולא יכול לשנות בה סכומים.',
    gates: [],
    owners: ['/features/quote-acceptance', '/tools/price-quote-generator'],
  },
  {
    id: 'send-for-signature',
    manifest: 'send-for-signature',
    job: 'sign',
    name: 'חתימה של אדם מסוים',
    line: 'כדי שאדם מסוים יחתום, בוחרים את הדרך שמתאימה: קישור לטופס שהוא ממלא וחותם, נמען קבוע בסבב החתימות, שליחה אישית מעמוד השליחה המרוכזת (ממסלול לייט) או בקשת חתימה דרך ה-API.',
    gates: [],
    owners: ['/features/send-for-signature', '/videos/send-form-for-signature-whatsapp'],
  },
  {
    id: 'bulk-send',
    manifest: 'bulk-send',
    job: 'sign',
    name: 'שליחה מרוכזת',
    line: 'שולחים את אותו טופס לרשימה שלמה בבת אחת: למילוי, כשכל נמען מקבל קישור אישי, או לחתימה על מסמך מוכן, אחד לכל שורה או אחד לכל קבוצת שורות עם כמה חותמים. הנמענים מגיעים מקבוצות, מאנשי קשר או מקובץ CSV, שבו עמודה בשם של שדה ממלאת אותו מראש. לפני השליחה בדיקת השורות מראה מה יישלח ומה לא, ואפשר לתזמן את השליחה.',
    gates: [{ feature: 'bulk_send' }],
    owners: ['/features/send-for-signature'],
  },
  {
    id: 'signing-delivery-channels',
    manifest: 'signing-delivery-channels',
    job: 'sign',
    name: 'בקשת חתימה במייל וב-SMS',
    line: 'בקשת חתימה נשלחת תמיד במייל, ובמסלולים בתשלום אפשר להוסיף לשלב גם SMS למספר קבוע או למספר מתוך הטופס, כשלמספר יש הרשאה לקבל SMS. ההודעות נספרות ממכסת ההודעות החודשית של המסלול.',
    gates: [{ feature: 'phone_delivery' }, { deployment: 'sms' }],
    details: [{ ladder: 'messaging_credits_per_month', label: 'הודעות בחודש', unlimited: 'הודעות SMS בלי מכסה חודשית' }],
    owners: ['/features/send-for-signature'],
  },
  {
    id: 'signed-documents-meter',
    manifest: 'signed-documents-meter',
    job: 'sign',
    name: 'מכסת מסמכים חתומים',
    line: 'המכסה סופרת מסמכים חתומים, לא חותמים: מסמך שחמישה אנשים חתמו עליו נספר פעם אחת, ושלבי אישור, אישור קריאה ועותק לא נספרים. במנוי שנתי המכסות של כל החודשים נצברות לשנה.',
    gates: [],
    details: [{ ladder: 'signed_submissions_limit', label: 'מסמכים חתומים בחודש', unlimited: 'מסמכים חתומים בלי מכסה' }],
    owners: ['/features/unlimited-responses', '/pricing'],
  },

  // ----------------------------------------------------------------- send
  {
    id: 'share-link',
    manifest: 'share-link',
    job: 'send',
    name: 'קישור ציבורי לטופס',
    line: 'לטופס מפורסם יש קישור להעתקה, כפתורי שיתוף לוואטסאפ, למייל ולרשתות שנפתחים באפליקציות שלכם, ואפשרות להחליף את הקישור. פרמטרי קמפיין (UTM) שבקישור נשמרים עם כל תגובה. Formy לא שולחת את ההודעות האלה בשמכם.',
    gates: [],
    owners: ['/videos/publish-and-share-form'],
  },
  {
    id: 'share-preview-and-address',
    manifest: null,
    job: 'send',
    name: 'כרטיס שיתוף, כתובת והופעה בחיפוש',
    line: 'כותרת, תיאור, תמונה ואייקון לטופס (ממסלול לייט), כפי שיופיעו כשמשתפים אותו בוואטסאפ, בפייסבוק ובגוגל, עם תצוגה מקדימה חיה. באותו מסך בוחרים כתובת קריאה לטופס והאם גוגל רשאי להציג אותו בחיפוש.',
    gates: [],
    details: [{ feature: 'seo_meta', label: 'כותרת, תיאור, תמונה ואייקון לשיתוף' }],
    owners: [],
    evidence: ['client/components/open/forms/components/form-components/FormCustomSeo.vue'],
  },
  {
    id: 'qr-code',
    manifest: 'qr-code',
    job: 'send',
    name: 'קוד QR לטופס',
    line: 'בלשונית השיתוף מציגים קוד QR לקישור הטופס ומעתיקים את התמונה, PNG בשחור-לבן, להדבקה בשלט, בעלון או במצגת. זו הפעולה היחידה: אין הורדת קובץ, עיצוב או לוגו בקוד, ואין ספירת סריקות.',
    gates: [],
    owners: ['/features/qr-code-forms', '/videos/publish-and-share-form'],
  },
  {
    id: 'embed-form',
    manifest: 'embed-form',
    job: 'send',
    name: 'הטמעה באתר',
    line: 'מטמיעים טופס מפורסם בכל אתר שמאפשר HTML: iframe שמתאים את הגובה לתוכן, או חלון קופץ עם כפתור צף בצבע ובמיקום שבחרתם (לא בסגנון הממוקד). הקוד כולל סקריפט של כ-11KB ב-gzip, בלי jQuery, שמאפשר לאתר לדעת מתי הטופס נשלח ולמלא בו שדות.',
    gates: [],
    owners: ['/features/embed-forms', '/videos/publish-and-share-form'],
  },
  {
    id: 'url-prefill',
    manifest: 'url-prefill',
    job: 'send',
    name: 'מילוי מראש בקישור',
    line: 'פותחים טופס עם תשובות שכבר בפנים, על ידי הוספת מזהה השדה והערך לכתובת הטופס. קישור כזה יוצרים גם ישירות מלשונית השיתוף.',
    gates: [],
    owners: ['/features/prefilled-links'],
  },
  {
    id: 'read-only-prefill',
    manifest: 'read-only-prefill',
    job: 'send',
    name: 'שדה ממולא ונעול',
    line: 'שדה שמולא מראש וסומן כמושבת מציג את הערך, שומר אותו בתגובה ולא נותן לממלא לשנות אותו, למשל סכום או מספר לקוח.',
    gates: [],
    owners: ['/features/prefilled-links'],
  },
  {
    id: 'per-recipient-values',
    manifest: 'per-recipient-values',
    job: 'send',
    name: 'ערכים אישיים לכל נמען',
    line: 'בשליחה מרוכזת (ממסלול לייט), עמודה ברשימת הנמענים שכותרתה שם של שדה ממלאת את השדה בטופס של אותו נמען. אוטומציה עושה אותו דבר בבקשת חתימה אחת לכל נמען.',
    gates: [],
    owners: ['/features/prefilled-links', '/features/send-for-signature'],
  },
  {
    id: 'contacts',
    manifest: 'contacts',
    job: 'send',
    name: 'אנשי קשר וקבוצות',
    line: 'פנקס כתובות לסביבת העבודה: מוסיפים או מייבאים אנשי קשר, מקבצים אותם לקבוצות ובוחרים אותם בשליחה מרוכזת (ממסלול לייט) במקום להקליד מחדש. שמירת מספר טלפון לא מפעילה שליחת SMS.',
    gates: [],
    owners: ['/features/send-for-signature'],
  },
  {
    id: 'home-screen-shortcut',
    manifest: 'home-screen-shortcut',
    job: 'send',
    name: 'אייקון במסך הבית',
    line: 'טופס שפתוח לתגובות אפשר לשמור כאייקון במסך הבית של אייפון או אנדרואיד, למשל לצוות שממלא אותו בשטח כל יום. מקבלים הוראות לכל מכשיר וקוד QR לסריקה מהמחשב.',
    gates: [],
    owners: ['/solutions/field-service-forms'],
  },
  {
    id: 'custom-domain',
    manifest: 'custom-domain',
    job: 'send',
    name: 'דומיין מותאם',
    line: 'פרסום טפסים בדומיין של העסק במקום בכתובת של Formy, כשהיכולת זמינה בשירות: הדומיין נשמר בהגדרות סביבת העבודה, ואת רשומות ה-DNS מגדירים אצל ספק הדומיין.',
    unavailableLine: 'חיבור דומיין של העסק לטפסים כבוי כרגע בשירות, גם במסלולים שכוללים אותו. הטפסים נפתחים בכתובת של Formy, ואפשר להטמיע אותם באתר שלכם.',
    gates: [{ limit: 'custom_domains' }, { deployment: 'custom_domains' }],
    owners: ['/features/custom-domain'],
  },

  // -------------------------------------------------------------- collect
  {
    id: 'unlimited-responses',
    manifest: null,
    job: 'collect',
    name: 'תגובות וטפסים ללא מכסה',
    line: 'אין מכסת תגובות ואין מכסת טפסים באף מסלול, גם לא בחינמי. מה שנמדד הוא מסמכים חתומים, אחסון קבצים, בקשות AI והודעות SMS.',
    gates: [],
    owners: ['/features/unlimited-responses'],
    evidence: ['api/config/plans.php', 'client/lib/billing/plan-matrix.js'],
  },
  {
    id: 'file-upload',
    manifest: null,
    job: 'collect',
    name: 'העלאת קבצים',
    line: 'שדה קובץ מקבל PDF, תמונות ומסמכים, כולל צילום ישיר במצלמת הטלפון. הקבצים נשמרים עם התגובה ואפשר להוריד את כולם בקובץ ZIP.',
    gates: [{ feature: 'file_upload' }],
    details: [
      { ladder: 'file_size_bytes', label: 'גודל קובץ', unit: 'bytes' },
      { ladder: 'workspace_storage_bytes', label: 'אחסון', unit: 'bytes', unlimited: 'אחסון קבצים בלי מכסה' },
    ],
    owners: ['/features/file-upload'],
    evidence: ['client/components/forms/heavy/FileInput.vue', 'client/components/forms/heavy/components/CameraUpload.vue'],
  },
  {
    id: 'responses-view',
    manifest: 'responses-view',
    job: 'collect',
    name: 'טבלת תגובות',
    line: 'קוראים תגובות בתצוגת סקירה או טבלה, מחפשים ומסננים, פותחים תגובה מלאה, עורכים או מוחקים. חבר צוות בהרשאת קריאה בלבד יכול לקרוא ולייצא, אבל לא לשנות.',
    gates: [],
    owners: ['/features/responses-and-exports', '/videos/view-responses-download-pdf'],
  },
  {
    id: 'responses-export',
    manifest: 'responses-export',
    job: 'collect',
    name: 'ייצוא תגובות',
    line: 'מייצאים את כל התגובות, את המסוננות, את המסומנות או תגובה אחת, ל-Excel ‏(XLSX), ‏CSV או JSON, לקובץ ZIP עם PDF לכל תגובה, או ל-ZIP של הקבצים שהועלו.',
    gates: [],
    owners: ['/features/responses-and-exports', '/videos/view-responses-download-pdf', '/features/pdf-export'],
  },
  {
    id: 'batch-fill',
    manifest: 'batch-fill',
    job: 'collect',
    name: 'מילוי מרוכז',
    line: 'שומרים לטופס רשימה קבועה, כמו הדירות בבניין, מסמנים בכל פעם שורות, ו-Formy יוצרת תגובה רגילה לכל שורה, עם מספר רץ, PDF ועותק במייל משלה, בלי לשלוח קישור. לא בטפסים עם חתימה או תשלום.',
    // Sold with bulk send, on its plan feature (planFeatureFor, PlanPolicy::BATCH_FILL_FEATURE).
    gates: [{ feature: planFeatureFor('batch_fill') }],
    owners: ['/features/responses-and-exports'],
  },
  {
    id: 'response-pdf',
    manifest: 'response-pdf',
    job: 'collect',
    name: 'PDF לכל תגובה',
    line: 'Formy מפיקה PDF לכל תגובה: להורדה, כצרופה למיילים ולאוטומציות, וככפתור הורדה לממלא בעמוד התודה. אפשר לכלול או להשמיט שדות מוסתרים.',
    gates: [{ deployment: 'pdf' }],
    owners: ['/features/pdf-export', '/videos/view-responses-download-pdf'],
  },
  {
    id: 'editable-submissions',
    manifest: 'editable-submissions',
    job: 'collect',
    name: 'עריכת תגובה על ידי הממלא',
    line: 'הממלא מקבל קישור עריכה אישי, פותח מחדש את התגובה שלו ומעדכן אותה. זה נפרד מעריכה של בעל הטופס, שאפשרית בכל מסלול.',
    gates: [{ feature: 'editable_submissions' }],
    owners: ['/features/responses-and-exports'],
  },
  {
    id: 'update-existing-record',
    manifest: null,
    job: 'collect',
    name: 'עדכון תגובה קיימת במקום כפילות',
    line: 'בוחרים שדות לבדיקה, למשל מספר לקוח או אימייל. כשמישהו שולח שוב עם אותם ערכים, התגובה הקיימת מתעדכנת במקום שתיווצר חדשה. אם אין התאמה, נוצרת תגובה חדשה.',
    gates: [{ feature: 'database_fields_update' }],
    owners: ['/features/responses-and-exports'],
    evidence: ['api/app/Jobs/Form/StoreFormSubmissionJob.php', 'client/components/open/forms/components/form-components/FormSubmissionSettings.vue'],
  },
  {
    id: 'partial-submissions',
    manifest: 'partial-submissions',
    job: 'collect',
    name: 'תגובות חלקיות',
    line: 'כשההגדרה פעילה, מילוי שלא הושלם נשמר בסטטוס "בתהליך", כך שרואים איפה עוצרים ואילו פרטים כבר נאספו. אפשר לסנן ולייצא לפי סטטוס.',
    gates: [{ feature: 'partial_submissions' }],
    owners: ['/features/responses-and-exports', '/features/form-analytics'],
  },
  {
    id: 'save-and-continue',
    manifest: 'save-and-continue',
    job: 'collect',
    name: 'שמירה והמשך אחר כך',
    line: 'בטופס ארוך, מי שממלא יכול לעצור באמצע ולקבל במייל קישור שפותח את הטופס בכל מכשיר, עם מה שכבר מילא ובאותו שלב. הקישור עובד 30 יום מהשמירה האחרונה. קבצים שהועלו נשמרים, ואת החתימה חותמים שוב לפני השליחה. טיוטות שנשמרו מופיעות אצלכם בתגובות בסטטוס "בתהליך".',
    gates: [{ feature: 'partial_submissions' }],
    owners: ['/features/save-and-resume'],
  },
  {
    id: 'respondent-autosave',
    manifest: null,
    job: 'collect',
    name: 'שמירה אוטומטית של המילוי',
    line: 'כשההגדרה פעילה, הטופס שומר בדפדפן של הממלא את מה שכבר הקליד. אם סגר את הדף, הוא ממשיך מאותה נקודה, אבל רק באותו מכשיר ובאותו דפדפן. כדי להמשיך ממכשיר אחר יש את "שמירה והמשך אחר כך" (ממסלול בייסיק), ששולחת קישור במייל.',
    gates: [],
    owners: ['/features/save-and-resume'],
    evidence: ['client/lib/forms/composables/usePendingSubmission.js', 'client/components/open/forms/components/form-components/FormSubmissionSettings.vue'],
  },
  {
    id: 'remember-on-device',
    manifest: null,
    job: 'collect',
    name: 'זכירת ערך במכשיר של הממלא',
    line: 'בשדה שבחרתם, הממלא יכול לבקש שהדפדפן שלו יזכור את מה שהקליד למילוי הבא, למשל שם המדווח בדוח יומי. זה קורה רק אם בחר בזה, ולא מתאים למידע רגיש.',
    gates: [],
    owners: ['/features/prefilled-links'],
    evidence: ['api/app/Rules/PropertyValidators/RememberOnDevicePropertyValidator.php', 'client/components/open/forms/fields/components/FieldOptions.vue'],
  },
  {
    id: 'running-numbers',
    manifest: 'running-numbers',
    job: 'collect',
    name: 'מספר רץ אוטומטי',
    line: 'שדה טקסט מוסתר יכול לקבל בכל תגובה מספר רץ אוטומטי, עם קידומת וריפוד באפסים, כדי להמשיך פנקס קבלות או לפתוח סדרה שנתית.',
    gates: [{ feature: 'generated_ids' }],
    owners: ['/features/responses-and-exports'],
  },
  {
    id: 'response-summary',
    manifest: 'response-summary',
    job: 'collect',
    name: 'סיכום תשובות לפי שאלה',
    line: 'בלשונית הסיכום רואים לכל שאלה ספירות והתפלגות תשובות; בשדות מספריים ומחושבים רואים גם סכום, ממוצע, מינימום, מקסימום ופילוח לפי חודש או שדה אחר.',
    gates: [],
    owners: ['/features/responses-and-exports', '/features/form-analytics'],
  },
  {
    id: 'summary-totals',
    manifest: 'summary-totals',
    job: 'collect',
    name: 'סכומים ופילוחים בסיכום',
    line: 'כרטיסי מספר ושדות מחושבים בסיכום מציגים סכום, ממוצע, מינימום ומקסימום, עם פילוח לפי חודש תגובה או שדה כמו דירה, סוג תשלום או תאריך.',
    gates: [],
    owners: ['/features/responses-and-exports', '/features/form-analytics'],
  },
  {
    id: 'form-analytics',
    manifest: 'form-analytics',
    job: 'collect',
    name: 'אנליטיקה של הטופס',
    line: 'צפיות, תגובות שהושלמו, אחוז השלמה ומשך מילוי ממוצע, גרף יומי ופילוח לפי מקור, מכשיר, מדינה, דפדפן ומערכת הפעלה.',
    gates: [{ feature: 'analytics' }],
    owners: ['/features/form-analytics'],
  },

  // -------------------------------------------------------------- connect
  {
    id: 'email-notifications',
    manifest: 'email-notifications',
    job: 'connect',
    name: 'התראות במייל',
    line: 'מייל על כל תגובה, עם נושא, תוכן ושם שולח שאתם קובעים, ואפשר לצרף את ה-PDF של התגובה. במסלול החינמי ההתראה נשלחת רק לכתובת המייל שלכם.',
    gates: [],
    details: [
      { feature: 'email_advanced_recipients', label: 'כמה נמענים, ועותק עם PDF למי שמילא' },
      { feature: 'email_appearance', label: 'לוגו, גופן וצבעים במייל' },
      { feature: 'custom_smtp', label: 'שליחה דרך שרת SMTP שלכם, מהדומיין העסקי' },
    ],
    owners: ['/features/email-notifications', '/videos/email-notification-new-response'],
  },
  {
    id: 'sms-notifications',
    manifest: 'sms-notifications',
    job: 'connect',
    name: 'התראות SMS',
    line: 'הודעת SMS על תגובה שהושלמה ועומדת בתנאים שהגדרתם: לעד 10 מספרים קבועים, אחרי שאישרתם שבעליהם הסכימו לקבל הודעות, או לממלא עצמו אם סימן בטופס הסכמה. עד 1,000 תווים, מהמספר המשותף של Formy. כל הודעה לכל נמען נספרת פעם אחת ממכסת ההודעות, ועד 100 הודעות בשעה לסביבת עבודה.',
    gates: [{ feature: 'phone_delivery' }, { deployment: 'sms' }],
    owners: ['/features/sms-notifications'],
  },
  {
    id: 'slack-discord-telegram',
    manifest: 'slack-discord-telegram',
    job: 'connect',
    name: 'Slack, ‏Discord ו-Telegram',
    line: 'התראה על כל תגובה לערוץ ב-Slack או ב-Discord דרך Incoming Webhook, או לחשבון Telegram שחיברתם דרך הבוט של Formy.',
    gates: [{ feature: 'pro_integrations' }],
    owners: ['/features/slack-integration'],
  },
  {
    id: 'webhook',
    manifest: 'webhook',
    job: 'connect',
    name: 'Webhook',
    line: 'כל תגובה נשלחת כ-JSON לכתובת HTTPS שלכם, עם חתימת HMAC-SHA256 אופציונלית, עד 10 כותרות מותאמות וניסיונות חוזרים לאורך 24 שעות כשהיעד לא עונה.',
    gates: [],
    owners: ['/features/webhooks'],
  },
  {
    id: 'make',
    manifest: null,
    job: 'connect',
    name: 'Make',
    line: 'לכרטיס Make מדביקים כתובת Custom webhook מתרחיש ב-Make ושולחים תגובת בדיקה. משם ממפים את השדות למערכות שהתרחיש מחבר.',
    gates: [],
    owners: ['/integrations/how-to-connect-your-form-with-make', '/features/zapier-make-integration'],
    evidence: ['client/components/open/integrations/MakeIntegration.vue', 'api/app/Integrations/Handlers/MakeIntegration.php'],
  },
  {
    id: 'automation-platforms',
    manifest: 'automation-platforms',
    job: 'connect',
    name: 'Zapier, ‏n8n, ‏Activepieces, ‏Albato ו-Pabbly',
    line: 'הכלים האלה מקבלים תגובות דרך ה-Webhook של Formy: מתחילים אוטומציה בטריגר של Webhook נכנס ומדביקים את הכתובת שלו בכרטיס ה-Webhook. אין אפליקציה של Formy בחנויות שלהם.',
    gates: [],
    owners: ['/features/zapier-make-integration'],
  },
  {
    id: 'google-sheets',
    manifest: 'google-sheets',
    job: 'connect',
    name: 'Google Sheets',
    line: 'מתחברים עם חשבון Google, יוצרים גיליון חדש או בוחרים גיליון שכבר יש לכם בבורר הקבצים של Google, ואז לשונית. כל תגובה חדשה נכתבת כשורה, ותגובות שהגיעו לפני החיבור לא מועתקות.',
    gates: [{ deployment: 'google_sheets' }],
    owners: ['/features/google-sheets-integration'],
  },
  {
    id: 'item-rows',
    manifest: 'item-rows',
    job: 'connect',
    name: 'שורה לכל פריט ב-Google Sheets',
    line: 'תגובה עם רשימת פריטים יכולה להגיע לגיליון כשורה נפרדת לכל פריט, וכל שורה נושאת גם את שאר התשובות. בוחרים את זה ביצירת החיבור, ואחר כך אי אפשר לשנות.',
    gates: [],
    planGates: [{ feature: 'repeatable_groups' }],
    owners: ['/features/repeatable-items', '/features/google-sheets-integration'],
  },
  {
    id: 'google-drive',
    manifest: 'google-drive',
    job: 'connect',
    name: 'Google Drive',
    line: 'קבצים שהועלו בטופס, כולל קובצי חתימה, מועתקים לתיקייה ש-Formy יוצרת ב-Drive שלכם. אפשר לפצל לתת-תיקיות לפי תשובות (ממסלול בייסיק), למשל שם לקוח ושנה.',
    gates: [{ deployment: 'google_drive' }, { feature: 'file_upload' }],
    details: [{ feature: 'drive_folder_routing', label: 'תת-תיקיות לפי תשובות' }],
    owners: ['/features/google-drive-integration'],
  },
  {
    id: 'monday-via-make',
    manifest: 'monday-via-make',
    job: 'connect',
    name: 'monday.com, דרך Make',
    line: 'אין חיבור מובנה ל-monday.com. כל תגובה עוברת לתרחיש Make שיוצר פריט בלוח שבחרתם, כולל קישור ל-PDF של התגובה אם הפעלתם.',
    gates: [],
    owners: ['/features/monday-integration', '/integrations/how-to-connect-your-form-with-monday'],
  },
  {
    id: 'morning-invoices',
    manifest: 'morning-invoices',
    job: 'connect',
    name: 'מורנינג (חשבונית ירוקה)',
    line: 'מפיקה במורנינג הצעת מחיר, חשבון עסקה או חשבונית מס מכל תגובה שהושלמה ועומדת בתנאים שהגדרתם. מנהל סביבת עבודה מחבר חשבון מורנינג קיים באישור מייל ממורנינג, ממסלול בייסיק של Formy. Formy לא יכולה לערוך או למחוק מסמך אחרי שהופק.',
    gates: [{ deployment: 'morning' }, { feature: 'morning_integration' }],
    owners: ['/features/morning-integration'],
  },
  {
    id: 'tracking-consent',
    manifest: 'tracking-consent',
    job: 'connect',
    name: 'Google Analytics ו-Meta Pixel',
    line: 'מחברים לטופס את כלי המדידה שלכם. הם נטענים רק אחרי שהממלא הסכים, ואף פעם לא בתוך הטמעה באתר אחר, ולכן יספרו פחות כניסות מהתגובות בפועל. Tag Manager נטען רק בטופס שמוצג בדומיין משלכם, וחיבור דומיין כבוי כרגע בשירות.',
    gates: [{ feature: 'analytics' }],
    owners: ['/features/conversion-tracking'],
  },
  {
    id: 'field-id',
    manifest: 'field-id',
    job: 'connect',
    name: 'מזהה שדה',
    line: 'לכל שדה יש מזהה קבוע: שם הפרמטר למילוי מראש בקישור, והמפתח שבו ה-API, ה-Webhook וכלי האוטומציה מזהים את השדה. כל המזהים של הטופס מרוכזים בלשונית האינטגרציות.',
    gates: [],
    owners: ['/features/prefilled-links', '/features/webhooks'],
  },
  {
    id: 'api-tokens',
    manifest: 'api-tokens',
    job: 'connect',
    name: 'טוקנים ל-API',
    line: 'יוצרים טוקן API בהגדרות החשבון, עם הרשאות לטפסים, לסביבת העבודה ולאינטגרציות. הטוקן מוצג פעם אחת. ה-API לא מייצא תגובות: עם ההרשאה "ניהול אינטגרציות" הוא מחזיר רק את התגובה האחרונה של טופס, כדוגמה למיפוי באוטומציה, ואת התגובות עצמן מקבלים ב-Webhook.',
    gates: [],
    owners: ['/developers'],
  },
  {
    id: 'signing-request-api',
    manifest: 'signing-request-api',
    job: 'connect',
    name: 'בקשת חתימה דרך API',
    line: 'קריאת API אחת שולחת מסמך שכבר מולא לחתימה, כך שהנמען רק קורא, מאשר וחותם. מתאים למערכת CRM או לאתר שמכין את הפרטים.',
    gates: [],
    owners: ['/developers'],
  },

  // --------------------------------------------------------------- manage
  {
    id: 'publish-form',
    manifest: 'publish-form',
    job: 'manage',
    name: 'טיוטה, פרסום וסגירה',
    line: 'טופס הוא טיוטה שאי אפשר למלא, טופס מפורסם או טופס סגור לתגובות חדשות. פרסום דורש מייל מאומת, ומהדשבורד אפשר לפרסם או להחזיר לטיוטה כמה טפסים יחד.',
    gates: [],
    owners: ['/videos/publish-and-share-form'],
  },
  {
    id: 'close-form',
    manifest: 'close-form',
    job: 'manage',
    name: 'סגירה בתאריך או אחרי מספר תגובות',
    line: 'הטופס נסגר מעצמו בתאריך ובשעה שבחרתם, או אחרי מספר תגובות מרבי, ומציג הודעה שלכם למי שמגיע אחרי הסגירה.',
    gates: [],
    owners: ['/features/form-access-controls'],
  },
  {
    id: 'form-password',
    manifest: 'form-password',
    job: 'manage',
    name: 'סיסמה לטופס',
    line: 'סיסמה אחת משותפת חוסמת את הטופס עד שמזינים אותה. היא לא מזהה מי מילא. פריסט "שאלון מוגן" (ממסלול בייסיק) נפרד ממנה: הוא מכבה שמירת IP, שמירה אוטומטית, תגובות חלקיות ושמירה והמשך אחר כך, ומבקש לקבוע כמה זמן לשמור את התגובות.',
    gates: [],
    details: [{ feature: 'protected_questionnaire', label: 'פריסט "שאלון מוגן"' }],
    owners: ['/features/form-access-controls'],
  },
  {
    id: 'bot-protection',
    manifest: 'bot-protection',
    job: 'manage',
    name: 'הגנה מבוטים',
    line: 'מפעילים בהגדרות האבטחה של הטופס בדיקת reCAPTCHA של Google: הממלא מסמן "אני לא רובוט" לפני השליחה, ו-Formy בודקת את האימות בשרת בכל שליחה, גם בטופס מוטמע. טופס שנשלח בלי אימות תקף לא נשמר.',
    gates: [],
    owners: ['/features/anti-spam-captcha'],
  },
  {
    id: 'version-history',
    manifest: null,
    job: 'manage',
    name: 'היסטוריית גרסאות',
    line: 'בלשונית האנליטיקה של הטופס רואים את 20 הגרסאות האחרונות שלו, מי שמר כל אחת ומתי, ואפשר לשחזר גרסה קודמת.',
    gates: [{ feature: 'analytics' }],
    owners: [],
    evidence: ['client/components/open/forms/components/FormVersionHistory.vue', 'api/app/Http/Controllers/Forms/FormVersionController.php'],
  },
  {
    id: 'duplicate-form',
    manifest: 'duplicate-form',
    job: 'manage',
    name: 'שכפול טופס',
    line: 'עותק באותה סביבת עבודה עם השאלות, ההגדרות ותבנית ה-PDF, בלי התגובות. את סבב החתימות מגדירים מחדש, וחיבורים שדורשים החלטה מגיעים מושהים.',
    gates: [],
    owners: ['/features/team-collaboration'],
  },
  {
    id: 'form-folders',
    manifest: 'form-folders',
    job: 'manage',
    name: 'תיקיות',
    line: 'מארגנים טפסים בתיקיות עם שם וצבע בדשבורד, מעבירים כמה טפסים יחד ומסננים לפי תיקייה.',
    gates: [],
    owners: ['/features/team-collaboration'],
  },
  {
    id: 'delete-restore-form',
    manifest: 'delete-restore-form',
    job: 'manage',
    name: 'אשפה ושחזור',
    line: 'טופס שנמחק עובר לאשפה יחד עם התגובות שלו, ומשם אפשר לשחזר אותו. מחיקה מהאשפה סופית, וגם מחיקה של תגובה בודדת סופית מיד.',
    gates: [],
    owners: ['/features/team-collaboration'],
  },
  {
    id: 'form-settings-map',
    manifest: 'form-settings-map',
    job: 'manage',
    name: 'חלון ההגדרות',
    line: 'כל הגדרות הטופס במקום אחד, בלשוניות: כללי, שליחה ותגובות, פרטיות, אבטחה וגישה, SEO ושיתוף, אנליטיקה וקוד מותאם.',
    gates: [],
    owners: [],
  },
  {
    id: 'workspaces',
    manifest: 'workspaces',
    job: 'manage',
    name: 'סביבות עבודה',
    line: 'סביבת עבודה מרכזת טפסים, תגובות, חברי צוות (ממסלול בייסיק) והגדרות. ממסלול פרו אפשר לפתוח כמה סביבות עבודה ולהעביר טופס מסביבה לסביבה.',
    gates: [],
    details: [{ ladder: 'workspaces', label: 'סביבות עבודה', unlimited: 'סביבות עבודה בלי מכסה' }],
    owners: ['/features/team-collaboration'],
  },
  {
    id: 'team-members',
    manifest: 'team-members',
    job: 'manage',
    name: 'חברי צוות והרשאות',
    line: 'מזמינים אנשים לסביבת העבודה בתפקיד מנהל, חבר או קריאה בלבד. חבר מעבר למושבים שכלולים במסלול מחויב כמושב נוסף.',
    gates: [{ feature: 'team_invites' }],
    details: [
      { ladder: 'included_seats', label: 'מושבים כלולים', unlimited: 'מושבים בלי מכסה' },
      { extraSeat: true, label: 'מושב נוסף' },
    ],
    owners: ['/features/team-collaboration'],
  },
  {
    id: 'plan-and-usage',
    manifest: 'plan-and-usage',
    job: 'manage',
    name: 'שימוש ומכסות',
    line: 'במסך החיוב רואים את המסלול, כמה מסמכים חתומים נשארו, את בקשות ה-AI ואת נפח האחסון של כל סביבת עבודה.',
    gates: [],
    owners: ['/pricing'],
  },
  {
    id: 'billing-and-cancellation',
    manifest: 'billing-and-cancellation',
    job: 'manage',
    name: 'חיוב, חשבוניות וביטול',
    line: 'משנים מסלול, מורידים חשבוניות ומבטלים מהגדרות המשתמש. המסלולים מחויבים בשקלים דרך Paddle, והחשבונית היא של Paddle ולא חשבונית מס ישראלית. אחרי ביטול הגישה נשארת עד סוף התקופה ששולמה, ואז החשבון עובר למסלול החינמי.',
    gates: [],
    owners: ['/pricing'],
  },
  {
    id: 'data-storage-and-access',
    manifest: 'data-storage-and-access',
    job: 'manage',
    name: 'איפה התגובות נשמרות',
    line: 'תגובות וקבצים נשמרים ב-AWS בארצות הברית, מוצפנים בהעברה ובאחסון, ונגישים לסביבת העבודה ולחיבורים שהפעלתם.',
    gates: [],
    owners: ['/security-policy', '/privacy-policy'],
  },
  {
    id: 'ip-collection',
    manifest: 'ip-collection',
    job: 'manage',
    name: 'שמירת כתובות IP',
    line: 'שמירת כתובת ה-IP של הממלאים כבויה כברירת מחדל, ומפעילים אותה בכל טופס בנפרד כשיש לכך סיבה.',
    gates: [{ feature: 'ip_tracking' }],
    owners: [],
  },
  {
    id: 'submission-retention',
    manifest: 'submission-retention',
    job: 'manage',
    name: 'מחיקה אוטומטית של תגובות',
    line: 'קובעים לטופס תקופת שמירה, והתגובות נמחקות לצמיתות בסופה. תגובות חתומות לא נמחקות אוטומטית, ועותק שכבר נשלח לחיבור, כמו שורה בגיליון, נשאר שם.',
    gates: [],
    owners: ['/features/privacy-compliance'],
  },
  {
    id: 'document-studio',
    manifest: 'document-studio',
    job: 'manage',
    name: 'סטודיו מסמכים',
    line: 'ניהול ספריית טפסים להדפסה של ארגון, בקובצי PDF ו-Word. פיילוט שנפתח לסביבות עבודה נבחרות בתיאום, ואינו חלק מאף מסלול.',
    gates: [],
    availability: 'pilot',
    owners: ['/features/document-studio'],
  },

  // ------------------------------------------------------------------- ai
  {
    id: 'ai-form-generation',
    manifest: null,
    job: 'ai',
    name: 'טופס מתיאור בעברית',
    line: 'כותבים מה הטופס צריך לאסוף, והעוזר בונה טיוטה עם שדות, שדות חובה וסדר שאלות, שממשיכים לערוך בעורך הרגיל.',
    gates: [{ deployment: 'ai' }],
    details: [{ ladder: 'ai_generations_per_month', label: 'בקשות AI בחודש', unlimited: 'בקשות AI בלי מכסה חודשית' }],
    owners: ['/features/ai-form-builder', '/videos/create-form-with-ai'],
    evidence: ['client/components/pages/forms/create/CreateFormAiComposer.vue', 'api/config/plans.php'],
  },
  {
    id: 'ai-chat-upload-document',
    manifest: 'ai-chat-upload-document',
    job: 'ai',
    name: 'טופס מצילום, סריקה או PDF',
    line: 'גוררים לצ׳אט טפסים סרוקים, תמונות, PDF או קובצי Word, ‏Excel ו-PowerPoint, כמה קבצים יחד, והעוזר קורא אותם כחלק מההודעה ובונה או מעדכן את הטופס.',
    gates: [],
    details: [{ ladder: 'ai_attachments_per_request', label: 'קבצים בהודעה' }],
    owners: ['/features/paper-form-to-digital'],
  },
  {
    id: 'ai-approval',
    manifest: 'ai-approval',
    job: 'ai',
    name: 'הסבר לפני שינוי',
    line: 'אפשר לבקש מהעוזר להסביר מה הוא מתכוון לשנות לפני שהוא משנה, והוא ממתין לתשובה שלכם.',
    gates: [],
    owners: ['/features/ai-form-assistant'],
  },
  {
    id: 'ai-block-lock',
    manifest: 'ai-block-lock',
    job: 'ai',
    name: 'נעילת בלוקים',
    line: 'נועלים בלוק כדי שהעוזר לא יערוך, יזיז או ימחק אותו בזמן שהוא עובד על שאר הטופס.',
    gates: [],
    owners: ['/features/ai-form-assistant'],
  },
  {
    id: 'ai-tag-fields',
    manifest: 'ai-tag-fields',
    job: 'ai',
    name: 'תיוג שדות ב-@',
    line: 'מקלידים @ בצ׳אט ובוחרים בלוק מהרשימה, כך שהבקשה מתייחסת בדיוק לשדה שהתכוונתם אליו.',
    gates: [],
    owners: ['/features/ai-form-assistant'],
  },
  {
    id: 'ai-rename-form',
    manifest: 'ai-rename-form',
    job: 'ai',
    name: 'שינוי שם הטופס',
    line: 'העוזר יכול לשנות את שם הטופס, וביטול הפעולה מחזיר את השם הקודם.',
    gates: [],
    owners: ['/features/ai-form-assistant'],
  },
  {
    id: 'ai-prefill-link',
    manifest: 'ai-prefill-link',
    job: 'ai',
    name: 'קישור אישי מהצ׳אט',
    line: 'כותבים שם של לקוח והפרטים שלו, והעוזר מכין קישור אישי שהפרטים כבר בתוכו, להעתקה ולשליחה. הוא יכול גם לנעול את השדות האלה כך שהלקוח לא ישנה אותם.',
    gates: [],
    owners: ['/features/ai-form-assistant', '/features/prefilled-links'],
  },
  {
    id: 'ai-signing-round',
    manifest: 'ai-signing-round',
    job: 'ai',
    name: 'סבב חתימות מהצ׳אט',
    line: 'מתארים מי חותם, מי מאשר ומי מקבל עותק ובאיזה סדר, והעוזר מכין את הסבב בכרטיס לאישורכם. שום דבר לא נשמר לפני שאישרתם.',
    gates: [],
    owners: ['/features/ai-form-assistant'],
  },
  {
    id: 'ai-connect-integration',
    manifest: 'ai-connect-integration',
    job: 'ai',
    name: 'חיבור מהצ׳אט',
    line: 'מדביקים כתובת Webhook של Make, ‏Zapier או n8n, או של Slack ו-Discord ממסלול בייסיק, והעוזר מכין את החיבור לאישורכם.',
    gates: [],
    owners: ['/features/ai-form-assistant'],
  },
  {
    id: 'ai-form-lifecycle',
    manifest: 'ai-form-lifecycle',
    job: 'ai',
    name: 'פרסום, סגירה וסיסמה באישור',
    line: 'מבקשים מהעוזר לפרסם את הטופס או להחזיר אותו לטיוטה, לסגור אותו עכשיו או בתאריך, או להוסיף ולהסיר סיסמה, והוא מכין את השינוי לאישורכם. הפרסום עצמו עובר דרך כפתור הפרסום של העורך.',
    gates: [],
    // The assistant's page owns this (live since SEO #20); the access controls
    // page, which has a section on it, stays as the fallback owner.
    owners: ['/features/ai-form-assistant', '/features/form-access-controls'],
  },
  {
    id: 'ai-contact-support',
    manifest: 'ai-contact-support',
    job: 'ai',
    name: 'מעבר לאדם',
    line: 'כשהעוזר לא מצליח לעזור, קישור מתחת לתיבת ההודעה פותח מייל לתמיכה שבו שם הטופס והקישור אליו כבר כתובים.',
    gates: [],
    owners: ['/features/ai-form-assistant'],
  },
  {
    id: 'connect-ai-assistants',
    manifest: 'connect-ai-assistants',
    job: 'ai',
    name: 'חיבור ל-ChatGPT ול-Claude (MCP)',
    line: 'מחברים את Claude או את ChatGPT לכתובת formy.co.il/mcp, בכניסה לחשבון Formy (OAuth), ומאשרים במסך ההסכמה של Formy למה הם ניגשים. העוזר קורא טפסים, שדות, תגובות בהיקף שאישרתם ומצב החיבורים, ועם הרשאה גם יוצר טיוטות ועורך אותן, אבל לא טופס שכבר פורסם. פרסום, העברה לאשפה או ייצוא מחכים לאישורכם ב-Formy. באיזה מסלול של Claude או של ChatGPT אפשר להוסיף מחבר מותאם, בודקים בכל אחד מהם.',
    gates: [{ deployment: 'mcp' }],
    owners: ['/features/ai-assistants'],
  },
])

/**
 * What Formy does not do, stated as plainly as what it does. An item with
 * `unlessDeployment` disappears once that switch reads true in production, so
 * the list cannot go on denying something that has since shipped.
 */
export const CAPABILITY_LIMITS = Object.freeze([
  {
    id: 'no-payments',
    title: 'גבייה בתוך הטופס',
    text: 'רכיב התשלום בטופס כבוי ב-formy.co.il: אין לו חיבור פעיל ל-Stripe, ולכן הוא לא מופיע בעורך. אפשר לאסוף בטופס את פרטי ההרשמה ולגבות בנפרד, למשל בהפניה לעמוד התשלום שלכם מיד אחרי השליחה (מ-Lite).',
    unlessDeployment: 'payments',
    owners: ['/features/payment-forms'],
  },
  {
    id: 'no-certified-signature',
    title: 'חתימה אלקטרונית מאושרת או מאובטחת',
    text: 'Formy מספקת חתימה אלקטרונית רגילה עם תיעוד ראיות. היא אינה גורם מאשר ואינה מנפיקה חתימה אלקטרונית מאושרת. אם החוק או הצד השני דורשים חתימה מאושרת, צריך כלי של גורם מאשר.',
    owners: ['/blog/approved-vs-regular-digital-signature'],
  },
  {
    id: 'no-identity-proof',
    title: 'הוכחת זהות',
    text: 'קוד האימות החד-פעמי מראה גישה לתיבת המייל או לטלפון שאליהם נשלח הקוד (ב-SMS ממסלול לייט), ולא מי האדם או אם הוא מוסמך לחתום.',
    owners: [],
  },
  {
    id: 'no-whatsapp-sending',
    title: 'שליחת הודעות בוואטסאפ',
    text: 'Formy לא שולחת בקשות חתימה או התראות בוואטסאפ. כפתור הוואטסאפ פותח את האפליקציה שלכם עם הקישור, ואתם שולחים.',
    unlessDeployment: 'whatsapp',
    owners: ['/videos/send-form-for-signature-whatsapp'],
  },
  {
    id: 'no-native-notion',
    title: 'חיבור מובנה ל-Notion',
    text: 'אין כרטיס חיבור ל-Notion. כלי אוטומציה כמו Make, ‏Zapier או n8n מקבל את התגובה ב-Webhook, ובו מגדירים פעולה מול מסד הנתונים ב-Notion.',
    owners: ['/features/notion-integration'],
  },
  {
    id: 'no-native-crm',
    title: 'חיבור מובנה ל-CRM',
    text: 'אין כרטיס חיבור ייעודי למערכת CRM. מחברים אותה דרך Make או Webhook, לפי מזהי השדות.',
    owners: ['/features/crm-integration'],
  },
  {
    id: 'no-zapier-app',
    title: 'אפליקציה של Formy ב-Zapier',
    text: 'אין אפליקציה של Formy בחנות של Zapier. Zapier, ‏n8n ושאר הכלים מתחברים דרך ה-Webhook.',
    unlessDeployment: 'zapier',
    owners: ['/features/zapier-make-integration'],
  },
  {
    id: 'no-scheduling',
    title: 'יומן תורים',
    text: 'אין רכיב זמינות, סנכרון ליומן או תזכורות לתור. בטופס אפשר לבקש תאריך ושעה מועדפים, ואת התור קובעים במערכת אחרת.',
    owners: ['/features/appointment-booking'],
  },
  {
    id: 'no-sso',
    title: 'כניסה ארגונית (SSO)',
    text: 'אין כניסה ארגונית ב-SAML או OIDC באף מסלול. נכנסים עם מייל וסיסמה או עם חשבון Google או Facebook.',
    unlessPlanFeature: 'sso',
    owners: [],
  },
])
