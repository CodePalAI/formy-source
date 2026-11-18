/**
 * Field labels that ask for payment card data no form may collect: the full
 * card number, its expiry, the security code (CVV) or the PIN.
 *
 * The terms forbid collecting card numbers and the CVV in form fields
 * (pages/terms-conditions.vue, section 4), and PCI DSS forbids keeping the
 * CVV or the PIN once a transaction is authorized, encrypted or not; a form
 * keeps every answer it receives. The last 4 digits and the card's brand only
 * identify a card, so a label that asks for them matches nothing here.
 *
 * test/unit/template-card-data.test.ts holds every template to these patterns.
 */

const HEBREW_LETTER = '[\\u05D0-\\u05EA]'

// Cards that are not payment cards: "מספר כרטיס חבר" is a membership number.
const NOT_A_PAYMENT_CARD = '(?:ה)?(?:חבר|מועדון|עובד|תלמיד|סטודנט|רב-?קו|ספרייה|ספריה|מנוי|כניסה|ביקור|טיסה|נסיעה|הגרלה|זיהוי|קופת|נוסע|אורח|ביטוח|מטופל|מתנה|סים)'

// "כרטיס" or "הכרטיס" as a whole word, and not a card of the kinds above.
const PAYMENT_CARD = `(?:ה)?כרטיס(?!${HEBREW_LETTER})(?!\\s+${NOT_A_PAYMENT_CARD}(?!${HEBREW_LETTER}))`

const PATTERNS = Object.freeze({
  card_number: [
    new RegExp(`מספר\\s+${PAYMENT_CARD}`),
    /(?<!(?:membership|library|loyalty|gift|id|sim|student|employee|club)\s)\bcard\s*(?:number|no\b|#)/i,
    /\bprimary\s+account\s+number\b/i,
  ],
  expiry: [
    new RegExp(`תוקף\\s+${PAYMENT_CARD}`),
    new RegExp(`תפוג(?:ה|ת)\\s+(?:של\\s+)?${PAYMENT_CARD}`),
    /\bcard\s+exp(?:iry|iration)\b/i,
    // A card's "MM/YY", not "MM/YYYY" or the tail of "DD/MM/YY".
    /(?<!\/\s*)\bMM\s*\/\s*YY\b/i,
  ],
  security_code: [
    /\b(?:cvv2?|cvc2?|cvn2?|cav2)\b/i,
    /קוד\s+(?:ה)?אבטחה/,
    // In English only with the card in it: an alarm also has a "security code".
    /\bcard\s+(?:security|verification)\s+(?:code|value|number)\b/i,
    new RegExp(`(?:3|שלוש|שלושת)\\s+(?:ה)?ספרות\\s+(?:ש)?(?:ב|על\\s+)?גב\\s+${PAYMENT_CARD}`),
  ],
  pin: [
    /\bPIN\b/,
    /\bpin\s*code\b/i,
    /קוד\s+(?:ה)?סודי/,
  ],
})

// "4 הספרות האחרונות של מספר הכרטיס" names the card number to ask for its end
// only; "לא רק 4 הספרות האחרונות" or "the full number" still asks for all of it.
const LAST_FOUR_DIGITS = /(?:4|ארבע)\s+(?:ה)?ספרות\s+(?:ה)?אחרונות|\blast\s+(?:4|four)\b/i
const WHOLE_NUMBER = new RegExp(`(?<!${HEBREW_LETTER})(?:ה)?מלא(?!${HEBREW_LETTER})|(?<!${HEBREW_LETTER})לא\\s+רק|\\b(?:full|entire|not\\s+only)\\b`, 'i')

export const CARD_DATA_KINDS = Object.freeze(Object.keys(PATTERNS))

/**
 * The kinds of card data a field label asks for, in CARD_DATA_KINDS order;
 * empty when it asks for none.
 *
 * @param {unknown} label
 * @returns {string[]}
 */
export function cardDataKinds(label) {
  if (typeof label !== 'string' || !label.trim()) return []
  const text = label.replace(/<[^>]*>/g, ' ')
  const lastFourOnly = LAST_FOUR_DIGITS.test(text) && !WHOLE_NUMBER.test(text)
  return CARD_DATA_KINDS.filter(kind => !(kind === 'card_number' && lastFourOnly)
    && PATTERNS[kind].some(pattern => pattern.test(text)))
}

/**
 * Whether a text shows a full card number as an example, such as a
 * placeholder: a run of 15 to 19 digits, which may be grouped by single
 * spaces or hyphens. Shorter runs are barcodes (EAN-13, ISBN-13, GTIN-14),
 * phone numbers or IDs.
 *
 * @param {unknown} text
 * @returns {boolean}
 */
export function showsCardNumberExample(text) {
  if (typeof text !== 'string') return false
  return (text.match(/\d(?:[ -]?\d)+/g) || []).some((run) => {
    const digits = run.replace(/\D/g, '').length
    return digits >= 15 && digits <= 19
  })
}

/**
 * Whether the form editor warns about a field (FieldOptions.vue): one the
 * respondent answers, whose label asks for card data. A text block or a
 * heading only shows its name, and a payment block takes the card on the
 * payment provider's page. The warning never blocks saving.
 *
 * @param {{ type?: unknown, name?: unknown } | null | undefined} field
 * @returns {boolean}
 */
export function fieldAsksForCardData(field) {
  if (!field || typeof field.type !== 'string') return false
  if (field.type.startsWith('nf-') || field.type === 'payment') return false
  return cardDataKinds(field.name).length > 0
}

// A label or placeholder that asks for a password. A form keeps every answer,
// so a password typed into one is a password kept in the open; the account
// holder sets it in the service's own secure flow instead.
const PASSWORD_LABEL = /סיסמ|\bpass(?:word|code|phrase)\b/i

/**
 * Whether a field asks the respondent for a password: a password-type field,
 * or one whose label names a password. A placeholder may mention one as an
 * example ("החלפת סיסמה" among the steps taken after an incident), and a text
 * block that tells them where to set it asks for nothing.
 *
 * @param {{ type?: unknown, name?: unknown } | null | undefined} field
 * @returns {boolean}
 */
export function fieldAsksForPassword(field) {
  if (!field || typeof field.type !== 'string' || field.type.startsWith('nf-')) return false
  return field.type === 'password' || (typeof field.name === 'string' && PASSWORD_LABEL.test(field.name))
}
