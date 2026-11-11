/**
 * Copy and small rules for connecting a Cardcom terminal.
 *
 * The server checks everything again and owns every decision; what lives here
 * is wording, the same input rules the server applies (so a typo is caught
 * before a round trip to Cardcom), and how a failure is shown.
 */

export const CARDCOM_TEST_TERMINAL = '1000'

// Mirrors CardcomProvider::draftFromInput.
const TERMINAL_PATTERN = /^\d{1,9}$/
const API_NAME_PATTERN = /^[\x21-\x7E]{1,100}$/

export const FIELD_MESSAGES = Object.freeze({
  terminal_number: {
    required: 'הזינו את מספר המסוף.',
    format: 'מספר המסוף מכיל ספרות בלבד, עד 9 ספרות.',
  },
  api_name: {
    required: 'הזינו את שם המשתמש (API Name).',
    format: 'שם המשתמש מכיל אותיות באנגלית, ספרות וסימנים, בלי רווחים ובלי עברית.',
  },
})

/**
 * Where an owner finds the two values, in Cardcom's own menu words. Both
 * paths are from Cardcom's help centre: the new interface and the classic
 * one some accounts still use.
 */
export const WHERE_TO_FIND_STEPS = Object.freeze([
  'נכנסים לקארדקום כבעלי החשבון או כמנהלי החברה. רק להם יש גישה למפתחות.',
  'פותחים את הגדרות ← ממשקים ומפתחים. בממשק הישן: הגדרות ← הגדרות חברה ומשתמשים ← ניהול מפתחות API לממשקים.',
  'יוצרים מפתח חדש בשם Formy, עם ההרשאה ״חיוב והפקת מסמכים״ במסוף שאיתו תגבו.',
  'מעתיקים לכאן את מספר המסוף ואת שם המשתמש של המפתח (API Name). את הסיסמה של המפתח לא צריך.',
])

export const CONNECT_CHECK_NOTE = 'כדי לוודא שהפרטים נכונים, ניצור בקארדקום דף תשלום של ₪1 שאף אחד לא יראה. הוא לא גובה כסף, יופיע בדוח דפי התשלום שלכם בסטטוס ״לא הגיע״, ויפוג תוך יממה.'

export const CONNECTION_STATUS = Object.freeze({
  verified: { label: 'מחובר', color: 'success' },
  pending: { label: 'בבדיקה', color: 'neutral' },
  invalid: { label: 'צריך לעדכן פרטים', color: 'error' },
})

const FORMS_STOP = 'עד שתעדכנו, טפסים שמשתמשים בחיבור לא מקבלים תגובות חדשות.'

/**
 * What broke and the one action that fixes it. A key that was replaced or
 * removed in Cardcom needs new details; a terminal without the payment-page
 * module needs Cardcom, and then a fresh check.
 */
const CONNECTION_PROBLEMS = Object.freeze({
  wrong_api_name: {
    title: 'החיבור הפסיק לעבוד',
    body: `קארדקום כבר לא מכירים את שם המשתמש ששמור אצלנו. כנראה שהמפתח הוחלף או נמחק בקארדקום. ${FORMS_STOP}`,
    action: 'update',
  },
  api_name_not_on_terminal: {
    title: 'המפתח כבר לא שייך למסוף',
    body: `קארדקום מכירים את שם המשתמש, אבל לא במסוף הזה. בדקו בקארדקום שלמפתח יש הרשאת ״חיוב והפקת מסמכים״ במסוף, או הזינו מפתח אחר. ${FORMS_STOP}`,
    action: 'update',
  },
  missing_credentials: {
    title: 'חסרים פרטי חיבור',
    body: `לא שמורים אצלנו פרטים למסוף הזה. הזינו שוב את שם המשתמש של המפתח. ${FORMS_STOP}`,
    action: 'update',
  },
  create_rejected: {
    title: 'דף התשלום לא פעיל במסוף',
    body: 'קארדקום לא מאפשרים ליצור דפי תשלום במסוף הזה. כנראה שמודול דף התשלום לא פעיל בו. פנו לקארדקום כדי להפעיל אותו, ואז בדקו את החיבור שוב. עד אז, טפסים שמשתמשים בחיבור לא מקבלים תגובות חדשות.',
    action: 'check',
  },
})

const DEFAULT_PROBLEM = Object.freeze({
  title: 'החיבור הפסיק לעבוד',
  body: `קארדקום דחו את פרטי החיבור. ${FORMS_STOP}`,
  action: 'update',
})

export function connectionProblem (connection) {
  if (!connection || connection.status !== 'invalid') return null

  return CONNECTION_PROBLEMS[connection.last_error_code] || DEFAULT_PROBLEM
}

export function connectionStatus (connection) {
  // The badge names the fix: new details, or something only Cardcom can do.
  if (connectionProblem(connection)?.action === 'check') {
    return { label: 'צריך טיפול בקארדקום', color: 'error' }
  }

  return CONNECTION_STATUS[connection?.status] || { label: connection?.status || '', color: 'neutral' }
}

export function formsUsingLabel (count) {
  if (typeof count !== 'number') return null
  if (count === 0) return 'עדיין אף טופס לא גובה תשלום דרך החיבור הזה.'
  if (count === 1) return 'טופס אחד גובה תשלום דרך החיבור הזה.'

  return `${count} טפסים גובים תשלום דרך החיבור הזה.`
}

/** The disconnect dialog's first line: exactly what stops. */
export function disconnectConsequence (count) {
  if (!count) return 'אף טופס לא גובה תשלום דרך החיבור הזה.'
  if (count === 1) return 'טופס אחד גובה תשלום דרך החיבור הזה. אחרי הניתוק הוא לא יקבל תגובות חדשות עד שתבחרו בו חיבור אחר.'

  return `${count} טפסים גובים תשלום דרך החיבור הזה. אחרי הניתוק הם לא יקבלו תגובות חדשות עד שתבחרו בהם חיבור אחר.`
}

/**
 * The same checks the server runs, before anything goes to Cardcom. Returns
 * `{ field: [message] }`, empty when both values look right. Only the API
 * name is checked when `apiNameOnly` (replacing the key of a connection).
 */
export function validateConnectInput ({ terminal_number: terminal = '', api_name: apiName = '' } = {}, { apiNameOnly = false } = {}) {
  const errors = {}
  const terminalValue = String(terminal ?? '').trim()
  const apiNameValue = String(apiName ?? '').trim()

  if (!apiNameOnly) {
    if (terminalValue === '') errors.terminal_number = [FIELD_MESSAGES.terminal_number.required]
    else if (!TERMINAL_PATTERN.test(terminalValue) || Number(terminalValue) < 1) errors.terminal_number = [FIELD_MESSAGES.terminal_number.format]
  }

  if (apiNameValue === '') errors.api_name = [FIELD_MESSAGES.api_name.required]
  else if (!API_NAME_PATTERN.test(apiNameValue)) errors.api_name = [FIELD_MESSAGES.api_name.format]

  return errors
}

const HEBREW = /[\u0590-\u05FF]/
const INCONCLUSIVE_FALLBACK = 'לא הצלחנו לאמת את הפרטים מול קארדקום. נסו שוב בעוד דקה.'

/**
 * Turns a failed connect, update or check into what the form shows: errors
 * under the fields they belong to, or one note above the button.
 *
 * `tone` is `error` when the details are wrong and `warning` when nothing is
 * known yet (Cardcom did not answer): the second is worth simply retrying.
 */
export function describeConnectFailure (error) {
  const status = error?.statusCode ?? error?.status ?? error?.response?.status
  const body = error?.data ?? error?.response?._data ?? {}
  const message = typeof body?.message === 'string' && HEBREW.test(body.message) ? body.message : null

  if (status === 429) {
    return { tone: 'warning', message: 'יותר מדי ניסיונות בזמן קצר. חכו דקה ונסו שוב.', fieldErrors: null }
  }

  if (status === 422) {
    const fieldErrors = body.errors && typeof body.errors === 'object' && Object.keys(body.errors).length
      ? body.errors
      : null

    return {
      tone: body.outcome === 'inconclusive' ? 'warning' : 'error',
      message: fieldErrors ? null : (message || INCONCLUSIVE_FALLBACK),
      fieldErrors,
      reason: body.reason ?? null,
      existingConnectionId: body.connection_id ?? null,
      connection: body.data ?? null,
    }
  }

  return { tone: 'warning', message: message || INCONCLUSIVE_FALLBACK, fieldErrors: null }
}

/** The partner signup link is used only as a real https URL, exactly as configured. */
export function safePartnerUrl (value) {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  if (trimmed === '') return null

  try {
    const url = new URL(trimmed)

    return url.protocol === 'https:' ? trimmed : null
  } catch {
    return null
  }
}
