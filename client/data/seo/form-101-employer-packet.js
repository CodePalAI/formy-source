/**
 * The employer section of /templates/form-101
 * (components/pages/templates/Form101EmployerPacket.vue): how Form 101 itself
 * reaches an employer under the Tax Authority's rules, what an employer checks
 * before going electronic, the new-hire paperwork Formy does handle, and how
 * that paperwork goes to every employee at once.
 *
 * WHY THIS EXISTS
 * /templates/form-101 is a download page: between 2026-09-15 and 2026-10-10,
 * 60 of its 61 entry journeys never opened a second page, and none reached the
 * HR solution page it links to six times. The employer who arrives in the
 * December-January season still has a real, separate job: the other documents
 * of a new hire, and every employee's card at the start of the tax year.
 *
 * FORM 101 ITSELF (SEO #30, checked 2026-10-17; every source re-read on
 * 2026-11-07, byte-identical)
 * The Tax Authority's rules for electronic Form 101 for 2026 (circular
 * 2026-000058 of 12 January 2026, `FORM_101_OFFICIAL_SOURCES.electronicRules`)
 * allow an electronic card only in a system the Authority approved, list the
 * 30 software houses approved for 2026, and make the employer lock the form as
 * a PDF and sign it with a certified electronic signature (§ב.2.ח). A form
 * whose process is not completed is "טופס לקוי": maximum tax deduction for the
 * employee (§ב.3.א). Registering a system does not certify the employer's own
 * compliance (§ב.3.ד). Formy is not on the list and its signature is an
 * ordinary electronic signature, so this section never offers Formy for Form
 * 101, not as a form, not as a PDF to sign and not in bulk send. Bulk send is
 * offered only for the other documents. The Formy-side wording is defined in
 * docs/seo/form-101-employer-boundaries.mdx, its single source.
 *
 * Each document in the packet is an existing public template, kept as its own
 * form with its own submissions; nothing here is a single link or a unified
 * employee file. `signature` describes what the template actually contains,
 * checked against its public page: describe it, do not upgrade it. The policy
 * acknowledgment is a checkbox, not a signature, and the onboarding details
 * form has none. Nor does the NDA template: it collects the details for an
 * agreement (its API form has no wording and no signature block), so the
 * employer adds both in their own copy.
 *
 * Every limit, plan and interface label in the bulk-send part is pinned by
 * test/unit/form-101-employer-packet.test.ts to the code that enforces it
 * (BulkSendService, config/bulk_send.php, config/signing.php, plans.php) or to
 * he.json. Production version checked: `FORM_101_PRODUCTION_VERSION_CHECKED`.
 *
 * Links carry FORM_101_PACKET_REF in navigation state, never in a crawlable
 * `?ref=` URL. The template page forwards it to /register and /forms/create,
 * where it is stored as `users.signup_ref` and as template-origin attribution,
 * so the bridge is measurable with `formy:creator-activation --by-signup-ref`.
 *
 * Brief and claims ledger: docs/seo/briefs/seasonal/_batch-2026-10-17.md.
 * Author: Tomer Gal (CTO). Approval: approved by Tomer Gal (CTO) — standing
 * approval, 2026-10-16.
 */
import { FALLBACK_PLAN_MATRIX } from '../../lib/billing/plan-matrix.js'
import { getGovFormSource } from './gov-form-sources.js'

export const FORM_101_PACKET_REF = 'templates_form101_season'

export const FORM_101_PACKET_ANCHOR = 'form-101-employer-packet'
export const FORM_101_ROUTES_ANCHOR = 'form-101-employer-routes'
export const FORM_101_SEND_ALL_ANCHOR = 'form-101-send-all'

/** The day every fact in this file was last checked against production and the official sources. */
export const FORM_101_PACKET_VERIFIED_AT = '2026-11-07'
export const FORM_101_PACKET_VERIFIED_LABEL = '7 בנובמבר 2026'

/** The deployed version the product facts were read from (`/api/content/feature-flags` `version`). */
export const FORM_101_PRODUCTION_VERSION_CHECKED = '969a4018a'

/**
 * The capabilities this section's claims depend on (page provenance): manifest
 * ids and the /features directory row `bulk-send`.
 */
export const FORM_101_PACKET_CAPABILITIES = Object.freeze([
  'templates',
  'bulk-send',
  'per-recipient-values',
  'url-prefill',
  'read-only-prefill',
  'signing-flow',
  'signing-reminders-and-returns',
  'signing-certificate-and-evidence',
  'signed-documents-meter',
  'response-pdf',
  'google-drive',
])

const form101Source = getGovFormSource('form-101')

/**
 * The official documents the section relies on, as read on
 * `FORM_101_PACKET_VERIFIED_AT`. The hashes identify the exact bytes read.
 */
export const FORM_101_OFFICIAL_SOURCES = Object.freeze({
  electronicRules: Object.freeze({
    label: 'כללים והוראות להפקת טופס 101 אלקטרוני לשנת 2026',
    note: 'רשות המסים, חוזר 2026-000058 מ-12 בינואר 2026',
    url: 'https://www.gov.il/BlobFolder/service/itc-application-for-electronic-101/he/IncomeTax_employers-info-120126-1.pdf',
    date: '2026-01-12',
    reference: '2026-000058',
    pages: 23,
    sha256: '3faf431244704200dc177e0d7f91e52a7be3513ecfc0b1dcde612ab1050f66fc',
    approvedSoftwareHouses: 30,
    readOn: FORM_101_PACKET_VERIFIED_AT,
  }),
  approvalService: Object.freeze({
    label: 'אישור מערכת להפקת טופס 101 אלקטרוני',
    note: 'דף השירות של רשות המסים',
    url: 'https://www.gov.il/he/service/itc-application-for-electronic-101',
  }),
  printableForm: Object.freeze({
    label: 'טופס 101 להדפסה',
    note: 'רשות המסים, מהדורה 11.2025',
    url: form101Source.pdfUrl,
    edition: '11.2025',
    sha256: 'a5bfa867340f6569fb4e7d98e83a421e362f5c4b5ecf32037d6b51869913f8ad',
    readOn: FORM_101_PACKET_VERIFIED_AT,
  }),
  deductionsBooklet: Object.freeze({
    label: 'לוח עזר לחישוב מס הכנסה ממשכורת ושכר עבודה, ינואר 2026 ואילך',
    note: 'רשות המסים, מעודכן לאפריל 2026',
    url: 'https://www.gov.il/BlobFolder/generalpage/income-tax-monthly-deductions-booklet/he/generalInformation_income-tax-monthly-deductions-booklet_monthly-deductions-booklet-2026.pdf',
    sha256: 'de6fee7208bdde4ec8b8731be95bcea2106aba449d949e5e646c2a0d5f2182a1',
    readOn: FORM_101_PACKET_VERIFIED_AT,
  }),
})

/** The limits the bulk-send part states, each pinned by the test to the code that enforces it. */
export const FORM_101_SEND_LIMITS = Object.freeze({
  bulkRecipients: 5000, // BulkSendController: 'recipients' => max:5000
  invitationsPerHour: 200, // config/signing.php max_invitations_per_workspace_per_hour
  fillInviteDays: 30, // config/bulk_send.php invite_token_ttl_seconds 2592000
  fillReminderHours: 24, // config/bulk_send.php reminder_min_interval_hours
  signingReminderHours: 72, // config/signing.php reminders.after_hours
  signingReminderMax: 3, // config/signing.php reminders.max_per_participant
})

/**
 * Interface labels the section quotes, keyed by their i18n path. The test
 * compares each with he.json, so a renamed button fails here first.
 */
export const FORM_101_UI_LABELS = Object.freeze({
  'bulk_send.title': 'שליחה מרוכזת',
  'bulk_send.mode.fill': 'שליחה למילוי',
  'bulk_send.import.download_template': 'הורדת קובץ לדוגמה',
  'bulk_send.remind': 'תזכורת',
  'bulk_send.resume': 'המשך שליחה',
  'bulk_send.detail.status.sent': 'נשלח',
  'bulk_send.detail.status.opened': 'נפתח',
  'bulk_send.detail.status.completed': 'ענה',
  'bulk_send.detail.export': 'ייצוא ל-CSV',
  'editor.field_state.disabled': 'מושבת',
  'editor.form_settings.pdf.show_on_thank_you': 'כפתור הורדה בעמוד התודה',
  'editor.field_panel.submission_copy.title': 'שליחת עותק מהטופס',
  'signing.timeline.download_all': 'הורדת כל הגרסאות',
})

const L = (key) => {
  const label = FORM_101_UI_LABELS[key]
  if (!label) throw new Error(`Unknown interface label ${key}`)
  return `״${label}״`
}

const number = (value) => new Intl.NumberFormat('he-IL').format(value)

// How many times, in words, as Hebrew copy says it. Throws on a count it has no
// word for, so a changed limit fails the build rather than printing a bare digit.
const TIMES = Object.freeze({ 1: 'פעם אחת', 2: 'פעמיים', 3: 'שלוש פעמים', 4: 'ארבע פעמים', 5: 'חמש פעמים' })
const times = (count) => {
  if (!TIMES[count]) throw new Error(`No Hebrew wording for ${count} times`)
  return TIMES[count]
}

const TIER_NAMES = Object.freeze({ free: 'Free', lite: 'Lite', basic: 'Basic', pro: 'Pro', enterprise: 'Unlimited (ללא הגבלה)' })
const lowestTierWith = (key) => FALLBACK_PLAN_MATRIX.tier_order
  .find((tier) => FALLBACK_PLAN_MATRIX.tiers[tier].features[key] === true)

/** The lowest plan with bulk send (`bulk_send`) and with a copy to the respondent (`email_advanced_recipients`). */
export const FORM_101_BULK_SEND_TIER = lowestTierWith('bulk_send')
export const FORM_101_SUBMISSION_COPY_TIER = lowestTierWith('email_advanced_recipients')
const bulkPlan = TIER_NAMES[FORM_101_BULK_SEND_TIER]
const copyPlan = TIER_NAMES[FORM_101_SUBMISSION_COPY_TIER]

const LIMITS = FORM_101_SEND_LIMITS
const RULES = FORM_101_OFFICIAL_SOURCES.electronicRules

export const form101EmployerPacket = Object.freeze({
  heading: 'למעסיקים: טופס 101 בדרך הרשמית, ושאר מסמכי הקליטה ב-\u2060Formy',
  intro: `את טופס 101 העובד ממלא בטופס הרשמי וחותם עליו בכתב יד, או במערכת שרשות המסים אישרה לטופס 101 אלקטרוני. Formy אינה ברשימת המערכות שאושרו לשנת 2026, ולכן טופס 101 לא עובר דרכה. את שאר המסמכים של עובד חדש מכינים ב-\u2060Formy, כל מסמך כטופס נפרד עם קישור משלו, ואפשר לשלוח אותם גם לכל העובדים בבת אחת.`,
  routes: Object.freeze({
    heading: 'טופס 101 עצמו: טופס רשמי בחתימת יד, או מערכת שאושרה',
    caption: 'שתי הדרכים לטופס 101 לפי רשות המסים: מה עושה העובד ומה עושה המעסיק',
    headers: Object.freeze(['הדרך', 'העובד', 'המעסיק']),
    rows: Object.freeze([
      Object.freeze([
        'הטופס הרשמי להדפסה',
        'ממלא את ה-PDF הרשמי, חותם בכתב יד ומוסר למעסיק. על שינוי בפרטים מצהיר בתוך שבוע.',
        'מקבל את הטופס החתום ושומר אותו. בלשון הטופס, הוא "מהווה אסמכתא למעסיק למתן הקלות במס".',
      ]),
      Object.freeze([
        'מערכת 101 אלקטרונית שרשות המסים אישרה',
        'נכנס עם סיסמה אישית, ממלא, מצרף את המסמכים שהמערכת דורשת ומאשר את ההצהרה.',
        'בודק את הצרופות ומקבל או דוחה את הטופס. בסיום נועל אותו כקובץ PDF, חותם עליו בחתימה אלקטרונית מאושרת, מודיע לעובד ושומר בארכיון את כל הגרסאות.',
      ]),
    ]),
    consequence: 'לפי הכללים, טופס אלקטרוני שתהליך ההפקה שלו לא הושלם נחשב "טופס לקוי", ומשמעות הדבר ניכוי מס מרבי לעובד (סעיף ב.3.א).',
    formyStatus: 'Formy אינה ברשימת המערכות שאושרו לשנת 2026, והחתימה ב-\u2060Formy היא חתימה אלקטרונית רגילה, לא חתימה אלקטרונית מאושרת. לכן לא שולחים בה את טופס 101: לא כטופס, לא כקובץ PDF לחתימה ולא בשליחה מרוכזת.',
    checksTitle: 'מה מעסיק בודק בעצמו לפני שהוא עובר ל-101 אלקטרוני',
    checks: Object.freeze([
      `שהמערכת מופיעה ברשימה של אותה שנת מס. בכללים מ-12 בינואר 2026 רשומים ${RULES.approvedSoftwareHouses} בתי תוכנה שקיבלו אישור לשנת 2026.`,
      'שהוא עצמו עומד בכללים. אישור הרישום של מערכת "אינו מהווה אישור" לכך שהמעסיק עומד בהם (סעיף ב.3.ד): בדיקת הצרופות, החתימה המאושרת, הארכיון וההודעה לעובד הם באחריותו.',
      'שהעובד יכול לצפות בטופס שהמעסיק חתם עליו ולהפיק אותו, כפי שהכללים דורשים (סעיף ב.2.ט).',
    ]),
    freshness: `רשות המסים מעדכנת את הטופס ואת הכללים לפי שנת מס. ב-${FORM_101_PACKET_VERIFIED_LABEL} הקישור בעמוד מוביל למהדורה 11.2025, ולוח הניכויים של רשות המסים לשנת 2026 מפנה לאותו קובץ כ"טופס 101 מעודכן לשנת מס 2026". לפני ינואר בדקו בדף השירות של רשות המסים אם פורסמו טופס וכללים חדשים.`,
    sourcesLead: `המקורות, שנקראו ב-${FORM_101_PACKET_VERIFIED_LABEL}:`,
    sources: Object.freeze([
      FORM_101_OFFICIAL_SOURCES.electronicRules,
      FORM_101_OFFICIAL_SOURCES.approvalService,
      FORM_101_OFFICIAL_SOURCES.printableForm,
      FORM_101_OFFICIAL_SOURCES.deductionsBooklet,
    ]),
  }),
  itemsHeading: 'המסמכים שלצד טופס 101, כל אחד טופס נפרד',
  items: Object.freeze([
    {
      slug: 'employee-onboarding-form-template',
      title: 'פרטי עובד חדש',
      description: 'פרטי קשר, תפקיד, תאריך התחלה, חשבון בנק לשכר וקרן פנסיה. איש קשר לחירום הוא שדה רשות.',
      signature: 'ללא חתימה',
      signed: false,
    },
    {
      slug: 'employment-agreement-form-template',
      title: 'הסכם עבודה אישי',
      description: 'תנאי ההעסקה ושדה לחתימת העובד. התאימו את הסעיפים עם גורם מקצועי לפני השליחה.',
      signature: 'חתימת עובד',
      signed: true,
    },
    {
      slug: 'hr-policy-acknowledgment-form-template',
      title: 'אישור קריאת נהלים ומדיניות',
      description: 'העובד מאשר שקיבל וקרא את נהלי העבודה בגרסה מסוימת.',
      signature: 'תיבת אישור, וחתימה לבחירה',
      signed: true,
    },
    {
      slug: 'employee-equipment-handover-form-template',
      title: 'מסירת ציוד לעובד',
      description: 'מה נמסר, מספר נכס ומצב הפריט. ההחזרה בסוף ההעסקה נרשמת בנפרד.',
      signature: 'חתימת עובד לבחירה',
      signed: true,
    },
    {
      slug: 'non-disclosure-agreement-nda-request-template',
      title: 'פרטים להסכם סודיות (NDA)',
      description: 'לעובד שייחשף למידע רגיש: פרטי העובד, מטרת ההסכם ותאריכי התוקף. נוסח ההסכם ושדה חתימה לא כלולים, ומוסיפים אותם בעותק שלכם.',
      signature: 'ללא חתימה',
      signed: false,
    },
  ].map(item => Object.freeze(item))),
  sendAll: Object.freeze({
    heading: 'שליחה לכל העובדים בבת אחת: שאר המסמכים, לא טופס 101',
    lead: `את טופס 101 לא שולחים ב${L('bulk_send.title')} של Formy. את שאר מסמכי הקליטה אפשר לשלוח בפעולה אחת לכמה עובדים חדשים, או לכל העובדים כשנוהל מתעדכן: ב${L('bulk_send.title')} בוחרים ${L('bulk_send.mode.fill')} ואת הטופס, וכל עובד מקבל קישור משלו. זמין ממסלול ${bulkPlan}, לא בתקופת הניסיון.`,
    facts: Object.freeze([
      Object.freeze({
        term: 'קישור אישי לכל עובד',
        detail: `נשלח במייל ותקף ${LIMITS.fillInviteDays} ימים. הטופס צריך להיות ציבורי ופתוח לתגובות, ומה שהעובד שולח נשמר כתגובה נפרדת, כמו כל מילוי אחר.`,
      }),
      Object.freeze({
        term: 'מה עמודה בקובץ ממלאת',
        detail: `עמודה בשם של שדה, למשל התפקיד או תאריך ההתחלה, ממלאת אותו בקישור של אותו עובד. ${L('bulk_send.import.download_template')} נותן קובץ עם עמודה לכל שדה, ולפני השליחה המסך מראה אילו עמודות זוהו.`,
      }),
      Object.freeze({
        term: 'מה עמודה לא ממלאת',
        detail: `חתימה וקבצים: כל עובד חותם ומעלה בעצמו. הערכים עוברים בתוך הקישור, ולכן לא שמים בעמודה מספר זהות או שכר: שדה ${L('editor.field_state.disabled')} נועל את הערך בטופס, לא בכתובת.`,
      }),
      Object.freeze({
        term: 'תזכורות',
        detail: `אין תזכורות אוטומטיות על משלוח למילוי. הכפתור ${L('bulk_send.remind')} שולח קישור חדש למי שעוד לא ענה, לכל היותר פעם ב-${LIMITS.fillReminderHours} שעות לכל עובד, והקישור הקודם מפסיק לעבוד. מי שחותם כשלב בסבב חתימות, למשל המעסיק על הסכם העבודה, מקבל תזכורת אוטומטית כל ${LIMITS.signingReminderHours} שעות, עד ${times(LIMITS.signingReminderMax)}.`,
      }),
      Object.freeze({
        term: 'מעקב',
        detail: `לכל עובד מופיע מצב, ${L('bulk_send.detail.status.sent')}, ${L('bulk_send.detail.status.opened')} או ${L('bulk_send.detail.status.completed')}, ואת הרשימה מורידים ב${L('bulk_send.detail.export')}.`,
      }),
      Object.freeze({
        term: 'PDF חתום ותעודת השלמה',
        detail: 'כל תגובה יורדת כקובץ PDF. מסמך שהעובד חתם עליו, כמו הסכם העבודה, יורד כ-PDF חתום, ובטפסים חדשים מצורפת אליו כברירת מחדל תעודת השלמה.',
      }),
      Object.freeze({
        term: 'איפה נשמרים קובצי ה-PDF',
        detail: `ב-\u2060Formy, בתגובה של כל עובד, ובמסמך שעבר סבב חתימות גם ב${L('signing.timeline.download_all')}. העובד מוריד את מה ששלח מ${L('editor.form_settings.pdf.show_on_thank_you')} אם הפעלתם אותו, ו${L('editor.field_panel.submission_copy.title')} שולחת לו PDF במייל, ממסלול ${copyPlan}. ל-Google Drive עוברים רק קבצים שהועלו ותמונות של חתימות שצוירו, לא קובצי ה-PDF.`,
      }),
      Object.freeze({
        term: 'כמה ובאיזה קצב',
        detail: `עד ${number(LIMITS.bulkRecipients)} עובדים במשלוח אחד ועד ${LIMITS.invitationsPerHour} הזמנות בשעה לכל סביבת עבודה. את מה שנשאר שולחים אחרי שעה ב${L('bulk_send.resume')}, ואף אחד לא מקבל פעמיים. מסמך חתום נספר פעם אחת במכסת המסמכים החתומים של המסלול.`,
      }),
    ]),
    links: Object.freeze([
      Object.freeze({
        lead: 'ההגדרה שלב אחר שלב, חתימת המעסיק על ההסכם ומה נשמר איפה:',
        label: 'מדריך קליטת עובד חדש מרחוק',
        path: '/guides/employee-onboarding',
      }),
      Object.freeze({
        lead: 'עמודה לכל שדה, ערך נעול ומה לא כדאי לשים בקישור:',
        label: 'ערכים אישיים לכל עובד בקישור ממולא מראש',
        path: '/features/prefilled-links',
        hash: '#bulk-send',
      }),
      Object.freeze({
        lead: 'שליחה מרוכזת של מסמך מוכן לחתימה, ומה היא מנצלת מהמכסה:',
        label: 'שליחה מרוכזת ושליחה לחתימה',
        path: '/features/send-for-signature',
        hash: '#bulk',
      }),
    ]),
  }),
  boundary: 'אין כאן קישור אחד לכל המסמכים או תיק עובד מאוחד: כל טופס שומר את ההגשות שלו, ומילוי חדש לכל עובד.',
  allTemplates: Object.freeze({ label: 'כל תבניות משאבי האנוש', path: '/templates/industries/human_resources_forms' }),
})
