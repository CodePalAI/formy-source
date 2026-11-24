/**
 * Hebrew copy for connecting Morning (חשבונית ירוקה) by approval.
 *
 * Customer-facing throughout, so it never says API, key, token, secret,
 * sandbox, partner or webhook: the owner types their Morning email, approves
 * an email from Morning, and is connected. Two plans are called "Basic" — ours
 * and Morning's — so Morning's is always named as Morning's.
 *
 * Every outcome the server can return (MorningPartnerRequestOutcome) and every
 * connection error code it can store has an entry here; tests pin both lists
 * against the API so a new one cannot ship as raw snake_case.
 */

/** Where an owner without Morning signs up: Morning's own pricing page. */
export const MORNING_PRICING_URL = 'https://www.greeninvoice.co.il/pricing/'

/** Morning's video on connecting a business to the Tax Authority. */
export const MORNING_TAX_AUTHORITY_VIDEO_URL = 'https://www.youtube.com/watch?v=nuSKA8ljc8c'

/** The three steps of the connect track, in order. */
export const CONNECT_STEPS = [
  { key: 'email', title: 'המייל שלכם במורנינג' },
  { key: 'approve', title: 'אישור במייל ממורנינג' },
  { key: 'connected', title: 'מחוברים' },
]

/**
 * Answers to "send an approval request". `actions` are the buttons the
 * failure offers; the connect flow knows how to render each one.
 */
export const OUTCOME_COPY = {
  sent: {
    title: 'שלחנו בקשת אישור',
    body: 'בדקו את תיבת המייל.',
    actions: [],
  },
  not_a_morning_user: {
    title: 'לא מצאנו חשבון מורנינג עם המייל הזה',
    body: 'בדקו שזה המייל שאיתו אתם נכנסים למורנינג. אין לכם עדיין חשבון? נרשמים ישירות באתר של מורנינג, בוחרים מסלול בתשלום, וחוזרים לכאן.',
    actions: ['edit_email', 'signup'],
  },
  account_not_active: {
    title: 'החשבון במורנינג עדיין לא הופעל',
    body: 'השלימו את ההרשמה במורנינג, כולל אישור כתובת המייל, ונסו שוב.',
    actions: ['retry', 'edit_email'],
  },
  user_blocked: {
    title: 'החשבון הזה חסום במורנינג',
    body: 'רק התמיכה של מורנינג יכולה לפתוח אותו. אחרי שהחשבון ייפתח, נסו שוב.',
    actions: ['edit_email'],
  },
  // Morning says a request for this address is open, but none is waiting
  // here — so there is no email in the inbox that would connect this
  // workspace. (When one is waiting here, the screen shows it instead.)
  already_pending: {
    title: 'כבר נשלחה בעבר בקשת אישור לכתובת הזו',
    body: 'מורנינג לא מאפשרת לשלוח בקשה נוספת כל עוד הקודמת פתוחה, וקישור האישור במייל תקף עד 3 ימים. נסו שוב מאוחר יותר, או כתבו לנו ונעזור.',
    actions: ['help'],
  },
  daily_quota: {
    title: 'המכסה היומית של חיבורים חדשים נוצלה',
    body: 'מורנינג מגבילה את מספר החיבורים החדשים בכל יום. לפי מורנינג, נסו שוב מחר.',
    actions: [],
  },
  cannot_activate: {
    title: 'לא הצלחנו לחבר את המייל הזה',
    body: 'ודאו שזה המייל שאתם נכנסים איתו למורנינג, ושיש לכם שם מסלול בתשלום (Basic ומעלה). עוד אין לכם חשבון במורנינג? פותחים אותו אצלם, ואז חוזרים לכאן. אם הכול נכון, כדאי לפנות לתמיכה של מורנינג — ואפשר גם לכתוב לנו.',
    actions: ['signup', 'help'],
  },
  already_connected_here: {
    title: 'החשבון הזה כבר מחובר כאן',
    body: 'מורנינג מאפשרת חיבור פעיל אחד לכל חשבון מורנינג, והוא כבר מופיע ברשימה. אין צורך לחבר שוב.',
    actions: [],
  },
  already_connected_elsewhere: {
    title: 'החשבון הזה כבר מחובר ל-Formy במקום אחר',
    body: 'מורנינג מאפשרת חיבור פעיל אחד לכל חשבון מורנינג. כדי לחבר אותו כאן, נתקו אותו קודם בסביבת העבודה שבה הוא מחובר (בהגדרות, בלשונית מורנינג), ואז נסו שוב.',
    actions: [],
  },
  subscription_renewal: {
    title: 'המנוי במורנינג הסתיים',
    body: 'חדשו את המנוי במורנינג, ואז נסו שוב.',
    actions: ['retry'],
  },
  account_debt: {
    title: 'יש חוב פתוח בחשבון במורנינג',
    body: 'הסדירו אותו במורנינג, ואז נסו שוב.',
    actions: ['retry'],
  },
  plan_too_low: {
    title: 'המסלול במורנינג לא מאפשר חיבור',
    body: 'נדרש מסלול בתשלום במורנינג — Basic ומעלה. אחרי השדרוג במורנינג, נסו שוב.',
    actions: ['retry', 'signup'],
  },
  no_active_business: {
    title: 'בחשבון במורנינג אין עסק פעיל',
    body: 'הקימו את העסק במורנינג, ואז נסו שוב.',
    actions: ['retry'],
  },
  invalid_email: {
    title: 'מורנינג לא קיבלה את כתובת המייל הזו',
    body: 'בדקו שהיא כתובה נכון ונסו שוב.',
    actions: ['edit_email'],
  },
  partner_unavailable: {
    title: 'החיבור למורנינג לא זמין כרגע',
    body: 'כבר קיבלנו התראה על כך ואנחנו בודקים. נסו שוב מאוחר יותר.',
    actions: ['retry'],
  },
  partner_misconfigured: {
    title: 'החיבור למורנינג לא זמין כרגע',
    body: 'כבר קיבלנו התראה על כך ואנחנו בודקים. נסו שוב מאוחר יותר.',
    actions: ['retry'],
  },
  rate_limited: {
    title: 'מורנינג עמוסה כרגע',
    body: 'נסו שוב בעוד כמה דקות.',
    actions: ['retry'],
  },
  morning_unavailable: {
    title: 'מורנינג לא ענתה לנו',
    body: 'ייתכן שהבקשה נשלחה וייתכן שלא. אם יגיע מייל ממורנינג, אפשר לאשר אותו. אם לא יגיע בתוך כמה דקות, נסו שוב.',
    actions: ['retry'],
  },
  rejected: {
    title: 'מורנינג לא אישרה את הבקשה',
    body: 'נסו שוב. אם זה חוזר, כתבו לנו ונעזור.',
    actions: ['retry', 'help'],
  },
  disconnect_in_progress: {
    title: 'אי אפשר לשלוח את הבקשה ברגע זה',
    body: 'נסו שוב בעוד כמה דקות.',
    actions: ['retry'],
  },
  requested_elsewhere: {
    title: 'כבר יש בקשת אישור פתוחה לכתובת הזו',
    body: 'היא לא נשלחה מסביבת העבודה הזו, ואישור שלה יחבר את מורנינג לסביבת עבודה אחרת. אם לא אתם ביקשתם אותה, אל תאשרו את המייל ממורנינג, וכתבו לנו.',
    actions: ['help'],
  },
  // Not from Morning: the request could not reach Formy at all.
  network: {
    title: 'לא הצלחנו לשלוח את הבקשה',
    body: 'בדקו את החיבור לאינטרנט ונסו שוב.',
    actions: ['retry'],
  },
  cancel_failed: {
    title: 'לא הצלחנו לבטל את הבקשה',
    body: 'הבקשה עדיין פתוחה. בדקו את החיבור לאינטרנט ונסו שוב.',
    actions: [],
  },
  // Proving the address is the requester's: Formy's own answers, before
  // anything reaches Morning.
  email_code_invalid: {
    title: 'הקוד לא נכון',
    body: 'בדקו את הקוד במייל האחרון שקיבלתם מ-Formy ונסו שוב.',
    actions: [],
  },
  email_code_expired: {
    title: 'הקוד כבר לא בתוקף',
    body: 'בקשו קוד חדש.',
    actions: [],
  },
  email_code_locked: {
    title: 'היו יותר מדי ניסיונות',
    body: 'בקשו קוד חדש.',
    actions: [],
  },
  email_code_cooldown: {
    title: 'שלחנו קוד לפני רגע',
    body: 'אפשר לבקש קוד חדש בעוד כמה שניות.',
    actions: [],
  },
  email_code_throttled: {
    title: 'נשלחו יותר מדי קודים',
    body: 'נסו שוב מאוחר יותר, או כתבו לנו ונעזור.',
    actions: ['help'],
  },
}

/**
 * An approval that arrived but could not be accepted, keyed by the reason the
 * server recorded on the request. The request is over either way; the next
 * step is always a new request.
 */
export const REFUSAL_COPY = {
  email_mismatch: {
    title: 'האישור הגיע מחשבון מורנינג אחר',
    body: 'מי שאישר היה מחובר למורנינג עם מייל אחר מזה שביקשנו. ייתכן שבדפדפן הייתם מחוברים למורנינג עם חשבון אחר. היכנסו למורנינג עם המייל הנכון ושלחו בקשה חדשה, או שלחו את הבקשה למייל של החשבון שאישר.',
  },
  identity_mismatch: {
    title: 'האישור הגיע מחשבון מורנינג אחר',
    body: 'הבקשה הזו כבר אושרה מחשבון אחד, ואישור נוסף הגיע מחשבון אחר. כדי לחבר גם אותו, שלחו בקשה חדשה למייל שלו.',
  },
}

const DEFAULT_REFUSAL = {
  title: 'לא הצלחנו להשלים את החיבור',
  body: 'האישור ממורנינג הגיע, אבל לא יכולנו לקבל אותו. שלחו בקשה חדשה. אם זה חוזר, כתבו לנו ונעזור.',
}

/**
 * @param {string|null|undefined} reason
 * @returns {{title: string, body: string}}
 */
export function refusalCopy (reason) {
  return REFUSAL_COPY[reason] || DEFAULT_REFUSAL
}

/**
 * Why a connection stopped working, keyed by the error code the server
 * stores on it, and the one action that fixes it.
 */
export const CONNECTION_PROBLEM_COPY = {
  partner_cancelled: {
    title: 'החיבור בוטל במורנינג',
    body: 'מורנינג הפסיקה לקבל את החיבור, בדרך כלל כי Formy הוסרה מתוך מורנינג. עד שתחברו מחדש, טפסים שמשתמשים בחיבור לא יפיקו מסמכים.',
    action: 'reconnect',
  },
  partner_inactive: {
    title: 'החיבור במורנינג אינו פעיל',
    body: 'עד שתחברו מחדש, טפסים שמשתמשים בחיבור לא יפיקו מסמכים.',
    action: 'reconnect',
  },
  missing_credentials: {
    title: 'חסרים פרטי החיבור',
    body: 'חברו מחדש כדי להמשיך להפיק מסמכים.',
    action: 'reconnect',
  },
  subscription_inactive: {
    title: 'אין מנוי פעיל במורנינג',
    body: 'לחשבון במורנינג אין כרגע מנוי בתשלום. חדשו אותו במורנינג, ואז לחצו "בדיקה מחדש".',
    action: 'recheck',
  },
  verification_unavailable: {
    title: 'לא הצלחנו לבדוק את החיבור',
    body: 'מורנינג לא ענתה. נסו "בדיקה מחדש" בעוד כמה דקות.',
    action: 'recheck',
  },
  token_rejected: {
    title: 'מורנינג לא קיבלה את החיבור הפעם',
    body: 'עד שזה יסתדר, טפסים שמשתמשים בחיבור לא יפיקו מסמכים. נסו "בדיקה מחדש". אם זה חוזר, חברו מחדש.',
    action: 'recheck',
  },
  token_malformed: {
    title: 'מורנינג לא קיבלה את החיבור הפעם',
    body: 'עד שזה יסתדר, טפסים שמשתמשים בחיבור לא יפיקו מסמכים. נסו "בדיקה מחדש". אם זה חוזר, חברו מחדש.',
    action: 'recheck',
  },
  unknown_environment: {
    title: 'צריך לחבר מחדש',
    body: 'עד שתחברו מחדש, טפסים שמשתמשים בחיבור לא יפיקו מסמכים.',
    action: 'reconnect',
  },
  key_invalid: {
    title: 'מורנינג כבר לא מקבלת את החיבור',
    body: 'עד שתחברו מחדש, טפסים שמשתמשים בחיבור לא יפיקו מסמכים.',
    action: 'reconnect',
  },
  key_state_invalid: {
    title: 'החיבור במורנינג אינו פעיל',
    body: 'עד שתחברו מחדש, טפסים שמשתמשים בחיבור לא יפיקו מסמכים.',
    action: 'reconnect',
  },
  key_extra_authentication: {
    title: 'מורנינג מבקשת אימות נוסף',
    body: 'היכנסו למורנינג והשלימו את האימות שהיא מבקשת, ואז חברו מחדש. עד אז, טפסים שמשתמשים בחיבור לא יפיקו מסמכים.',
    action: 'reconnect',
  },
  verification_failed: {
    title: 'מורנינג לא אישרה את החיבור בבדיקה',
    body: 'נסו "בדיקה מחדש" בעוד כמה דקות. אם זה חוזר, חברו מחדש.',
    action: 'recheck',
  },
}

const DEFAULT_PROBLEM = {
  title: 'החיבור דורש בדיקה',
  body: 'עד שזה יסתדר, טפסים שמשתמשים בחיבור לא יפיקו מסמכים. נסו "בדיקה מחדש". אם זה חוזר, חברו מחדש.',
  action: 'recheck',
}

/** Status badges for a connection card. */
export const CONNECTION_STATUS = {
  verified: { label: 'מחובר', color: 'success' },
  pending: { label: 'בבדיקה', color: 'neutral' },
  invalid: { label: 'דורש בדיקה', color: 'error' },
  plan_paused: { label: 'מושהה — המסלול שונה', color: 'warning' },
  revoked: { label: 'נותק', color: 'neutral' },
}

/** An invalid connection's badge names its fix. */
const INVALID_STATUS = {
  reconnect: { label: 'צריך לחבר מחדש', color: 'error' },
  recheck: { label: 'דורש בדיקה', color: 'error' },
}

/**
 * @param {string|null|undefined} outcome
 * @returns {{title: string, body: string, actions: string[]}}
 */
export function outcomeCopy (outcome) {
  return OUTCOME_COPY[outcome] || OUTCOME_COPY.rejected
}

/**
 * The problem a connection card should explain, or null when it works.
 */
export function connectionProblem (connection) {
  if (!connection || connection.status !== 'invalid') return null

  return CONNECTION_PROBLEM_COPY[connection.last_error_code] || DEFAULT_PROBLEM
}

export function connectionStatus (connection) {
  if (connection?.status === 'invalid') {
    return INVALID_STATUS[connectionProblem(connection)?.action] || CONNECTION_STATUS.invalid
  }

  return CONNECTION_STATUS[connection?.status] || { label: connection?.status || '', color: 'neutral' }
}

/**
 * The business facts Morning reported at verification, as short labelled
 * values. Morning sends no business name, so these — and the sample document —
 * are how an owner tells two of their businesses apart.
 */
export function businessFacts (business, { formatDate = value => value } = {}) {
  if (!business || typeof business !== 'object') return []

  const facts = []

  if (typeof business.vat_rate === 'number') {
    facts.push({ key: 'vat', label: 'מע״מ', value: `${Math.round(business.vat_rate * 100)}%` })
  }
  if (business.vat_exempt === true) {
    facts.push({ key: 'exempt', label: 'מע״מ', value: 'פטור' })
  }
  if (business.next_document_number) {
    const kind = business.document_type === 10 ? 'הצעת המחיר הבאה' : 'החשבונית הבאה'
    facts.push({ key: 'next', label: kind, value: String(business.next_document_number), ltr: true })
  }
  if (business.last_document_date) {
    facts.push({ key: 'last', label: 'מסמך אחרון', value: formatDate(business.last_document_date), ltr: true })
  }

  return facts
}

/** A Tax Authority allocation-number problem, explained once for both screens. */
export const TAX_AUTHORITY_STEPS = [
  'נרשמים לשירותים הדיגיטליים של רשות המסים.',
  'חברה בע״מ: רושמים גם את פרטי התאגיד באזור האישי באתר רשות המסים.',
  'במורנינג: רשות המיסים ← חיבור לרשות המיסים ← יצירת חיבור. מורנינג תבקש להפעיל אימות דו־שלבי אם הוא עדיין לא פעיל.',
  'ההרשאה תקפה 3 חודשים, ואז צריך לחדש אותה.',
]
