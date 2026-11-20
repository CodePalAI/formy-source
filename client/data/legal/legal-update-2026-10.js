/**
 * The October 2026 update to /privacy-policy and /terms-conditions.
 *
 * One module holds the dates, so the two pages, their summary boxes and the
 * notice email agree.
 *
 * Part A brings the documents in line with what Formy already does. Paddle
 * sells the subscriptions. Micropay carries the SMS that customers send. AI
 * assistants have connected over MCP since 23 September 2026. Part A is in
 * force from publication.
 *
 * Part B adds a new use of data: aggregate statistics (privacy §15, terms §6).
 * It takes effect on `effectiveIso`, at least 30 days after the notice email.
 * That is the terms' period for paying customers (terms §17), and it also
 * covers the policy's 14 days (privacy §16). The email has to go out no later
 * than `noticeSendByIso`; test/unit/legal-update-2026-10.test.ts holds that
 * arithmetic.
 *
 * Tomer Gal decided on 2026-10-18 to ship without counsel review. The record,
 * with every changed text and its source, is in
 * docs/legal/drafts-2026-10/README.md.
 */
export const LEGAL_UPDATE_2026_10 = Object.freeze({
  publishedIso: '2026-10-18',
  publishedHe: '18 באוקטובר 2026',
  effectiveIso: '2026-12-01',
  effectiveHe: '1 בדצמבר 2026',
  noticeSendByIso: '2026-10-31',
  mcpLiveSinceHe: '23 בספטמבר 2026',
})

/**
 * Terms §4 after the October update: a form may ask for a payment card's last
 * 4 digits and its type, to identify the card and nothing else. The full
 * number, the expiry date, the CVV and the PIN stay forbidden. Tomer Gal
 * decided it on 2026-10-24. It only widens what customers may do, so it is in
 * force on publication, and the terms page is dated to it. The record is T4 in
 * docs/legal/drafts-2026-10/README.md.
 */
export const TERMS_CARD_IDENTIFICATION_2026_10 = Object.freeze({
  publishedIso: '2026-10-24',
  publishedHe: '24 באוקטובר 2026',
})

const { effectiveHe, mcpLiveSinceHe } = LEGAL_UPDATE_2026_10

export const PRIVACY_UPDATE_NOW = Object.freeze([
  {
    text: 'את מנויי Formy מוכרת Paddle, כמשווקת (Merchant of Record), ולא Stripe. תיארנו במדויק מה אנחנו שומרים על הרכישה.',
    to: '#sharing',
  },
  {
    text: 'Micropay, ספקית ה-SMS שלנו, מעבירה גם את הודעות ה-SMS שלקוחות שולחים דרך Formy.',
    to: '#sharing',
  },
  {
    text: `סעיף 14 החדש מתאר את חיבור עוזרי ה-AI ‏(MCP), שפועל מאז ${mcpLiveSinceHe}: מה העוזר קורא, איך שולטים בגישה ומה נשמר.`,
    to: '#ai-assistants',
  },
])

export const PRIVACY_UPDATE_LATER = Object.freeze([
  {
    text: `סעיף 15: Formy רשאית לפרסם נתונים סטטיסטיים מצטברים שאינם מזהים אדם, לקוח או טופס. הם יחושבו רק מפעילות מ-${effectiveHe} ואילך.`,
    to: '#aggregate-statistics',
  },
])

export const TERMS_UPDATE_NOW = Object.freeze([
  {
    text: `סעיף 4: השירות אינו מציע כיום גבייה בתוך הטופס. האיסור לאסוף בשדות הטופס מספר כרטיס מלא, תאריך תוקף, קוד אבטחה (CVV) או קוד סודי (PIN) עדיין חל. מ-${TERMS_CARD_IDENTIFICATION_2026_10.publishedHe} מותר לבקש את 4 הספרות האחרונות של הכרטיס ואת סוג הכרטיס, לצורך זיהוי בלבד.`,
    to: '#acceptable-use',
  },
  {
    text: 'סעיף 10: הדוגמאות לשירותי צד שלישי עודכנו לשירותים שזמינים בפועל.',
    to: '#third-party',
  },
])

export const TERMS_UPDATE_LATER = Object.freeze([
  {
    text: `סעיף 6: אתם, כבעלי הטפסים, מרשים לנו לחשב ולפרסם נתונים סטטיסטיים מצטברים מנתוני השימוש בטפסים שלכם מ-${effectiveHe} ואילך, כמתואר בסעיף 15 למדיניות הפרטיות.`,
    to: '#privacy-roles',
  },
])
