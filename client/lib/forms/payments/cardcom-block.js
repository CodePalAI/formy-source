import {
  PAYMENT_TYPE,
  PROVIDER_CARDCOM,
  SOURCE_COMPUTED,
  SOURCE_FIXED,
  SOURCE_OPTION_PRICES,
  configuredAmountMinor,
  isProviderPaymentBlock,
} from './resolvePaymentAmount.js'

/**
 * The editor's side of a Cardcom payment block: what a new block starts as,
 * which fields it may read, what it conflicts with, and what is still missing.
 *
 * The server validates all of it again on save
 * (`App\Service\Payments\CardcomPaymentBlockValidator` and
 * `PaymentFormConflicts`); this module only lets the editor say so first,
 * in the same words. Keep the two in step.
 */

export const PAYMENTS_OFF = 'off'
export const PAYMENTS_PLAN_REQUIRED = 'plan_required'
export const PAYMENTS_AVAILABLE = 'available'

/** `config('payments.cardcom')`: min_amount, max_amount, max_installments. */
export const MIN_AMOUNT_MINOR = 100
export const MAX_AMOUNT_MINOR = 5_000_000
export const MAX_INSTALLMENTS = 12
export const PRODUCT_NAME_MAX = 250

export const DOCUMENT_NONE = 'none'
export const DOCUMENT_CARDCOM = 'cardcom'

/** Morning's tax invoice (חשבונית מס); two tax documents for one payment. */
export const MORNING_TAX_INVOICE_TYPE = 305

export const CONFLICT_SIGNING_ROUND = 'signing_round'
export const CONFLICT_EDITABLE_SUBMISSIONS = 'editable_submissions'
export const CONFLICT_DATABASE_FIELDS_UPDATE = 'database_fields_update'
export const CONFLICT_MORNING_TAX_INVOICE = 'morning_tax_invoice'

/** The same sentences the server answers a refused save with. */
export const CONFLICT_MESSAGES = Object.freeze({
  [CONFLICT_SIGNING_ROUND]: 'אי אפשר לשלב תשלום עם סבב חתימות באותו טופס. כבו את סבב החתימות, או הסירו את התשלום.',
  [CONFLICT_EDITABLE_SUBMISSIONS]: 'אי אפשר לשלב תשלום עם עריכת תגובות. כבו את עריכת התגובות, או הסירו את התשלום.',
  [CONFLICT_DATABASE_FIELDS_UPDATE]: 'אי אפשר לשלב תשלום עם עדכון רשומה קיימת. כבו את עדכון הרשומה, או הסירו את התשלום.',
  [CONFLICT_MORNING_TAX_INVOICE]: 'קארדקום כבר מפיקים מסמך על התשלום, ולכן מורנינג לא יכולה להפיק חשבונית מס באותו טופס. בחרו במורנינג מסמך אחר, או כבו את המסמך של קארדקום.',
})

const NOT_ANSWER_TYPES = new Set([PAYMENT_TYPE, 'signature', 'files', 'matrix', 'repeater'])

/** The field types offered first for each detail the block copies from an answer. */
const ROLE_TYPES = Object.freeze({
  name: ['text'],
  email: ['email'],
  phone: ['phone_number', 'text'],
  tax_id: ['text', 'number'],
})

/** Cardcom takes payments in this workspace now, or will once it upgrades. */
export function takesProviderPayments(workspace) {
  const state = workspace?.payments_state
  return state === PAYMENTS_AVAILABLE || state === PAYMENTS_PLAN_REQUIRED
}

/**
 * Whether the block palette offers "תשלום" at all: payments through the
 * business's own terminal, or the dormant Stripe block on a deployment that
 * still runs it. A locked tile on Free is still offered; it sells the upgrade.
 */
export function offersPaymentBlock(workspace, stripeEnabled = false) {
  return stripeEnabled === true || takesProviderPayments(workspace)
}

/**
 * A stored connection a block may charge through: one Cardcom accepts
 * payment pages on, and the shared test terminal only for staff.
 */
export function connectionIsUsable(connection, { canUseTestTerminal = false } = {}) {
  return connection?.accepts_payments === true && (connection.is_test !== true || canUseTestTerminal === true)
}

/**
 * What a new Cardcom block starts as. The amount and the document choice are
 * left for the owner on purpose: a price nobody typed, or a tax document
 * nobody chose, is worse than a block that says what it still needs.
 */
export function cardcomBlockDefaults() {
  return {
    provider: PROVIDER_CARDCOM,
    connection_id: null,
    amount_source: SOURCE_FIXED,
    amount: null,
    amount_field_id: null,
    option_prices: {},
    max_installments: 1,
    product_name: '',
    document: { mode: null },
    prefill: {},
  }
}

/** A question the respondent answers, so its answer can be copied somewhere. */
export function isAnswerField(field) {
  const type = field?.type
  return typeof type === 'string' && type !== '' && !type.startsWith('nf-') && !NOT_ANSWER_TYPES.has(type)
}

function fieldLabel(field) {
  const name = typeof field?.name === 'string' ? field.name.trim() : ''
  return name === '' ? 'שאלה ללא שם' : name
}

/**
 * The questions a detail (name, email, phone, tax id) can be copied from.
 * The field already chosen stays in the list even when it is no longer a
 * natural fit, so the select never shows a blank while the save says why.
 */
export function fieldChoices(properties, role, currentId = null) {
  const types = ROLE_TYPES[role] ?? []
  const answers = (Array.isArray(properties) ? properties : []).filter(isAnswerField)
  const picked = answers.filter((field) => types.includes(field.type))
  if (currentId && !picked.some((field) => field.id === currentId)) {
    const current = answers.find((field) => field.id === currentId)
    if (current) picked.push(current)
  }
  return picked.map((field) => ({ name: fieldLabel(field), value: field.id }))
}

/** Single and multiple choice questions a price can follow. */
export function choiceQuestionChoices(properties) {
  return (Array.isArray(properties) ? properties : [])
    .filter((field) => field?.type === 'select' || field?.type === 'multi_select')
    .map((field) => ({ name: fieldLabel(field), value: field.id }))
}

/** Calculated fields an amount can be read from. */
export function computedFieldChoices(properties) {
  return (Array.isArray(properties) ? properties : [])
    .filter((field) => field?.type === 'computed')
    .map((field) => ({ name: fieldLabel(field), value: field.id }))
}

export function findField(properties, id) {
  if (typeof id !== 'string' || id === '') return null
  return (Array.isArray(properties) ? properties : []).find((field) => field?.id === id) ?? null
}

/** One row per option of the chosen question, with the price typed for it. */
export function optionPriceRows(field, optionPrices) {
  const type = field?.type
  if (type !== 'select' && type !== 'multi_select') return []
  const options = Array.isArray(field[type]?.options) ? field[type].options : []
  const prices = optionPrices && typeof optionPrices === 'object' && !Array.isArray(optionPrices) ? optionPrices : {}
  return options
    .filter((option) => option?.id !== null && option?.id !== undefined && option.id !== '')
    .map((option) => {
      const id = String(option.id)
      const price = prices[id]
      return {
        id,
        name: typeof option.name === 'string' && option.name.trim() !== '' ? option.name : id,
        price: price === null || price === undefined ? '' : String(price),
      }
    })
}

/**
 * A calculation as the owner reads it: each `{field-id}` becomes the field's
 * name, `*` and `/` become × and ÷. Tokens, so a name can be isolated for
 * bidi without the operators flipping around it.
 *
 * @returns {Array<{kind: 'field'|'text', text: string}>}
 */
export function formulaTokens(formula, properties) {
  if (typeof formula !== 'string' || formula.trim() === '') return []
  const tokens = []
  const pattern = /\{([a-zA-Z0-9_-]+)\}/g
  let last = 0
  for (const match of formula.matchAll(pattern)) {
    if (match.index > last) tokens.push(textToken(formula.slice(last, match.index)))
    const field = findField(properties, match[1])
    tokens.push({ kind: 'field', text: field ? fieldLabel(field) : 'שדה שנמחק' })
    last = match.index + match[0].length
  }
  if (last < formula.length) tokens.push(textToken(formula.slice(last)))
  return tokens.filter((token) => token.text.trim() !== '')
}

function textToken(text) {
  return { kind: 'text', text: text.replace(/\*/g, ' × ').replace(/\//g, ' ÷ ').replace(/\s+/g, ' ') }
}

/** A Morning connection on this form that issues a tax invoice of its own. */
export function morningIssuesTaxInvoice(integrations) {
  return (Array.isArray(integrations) ? integrations : []).some((integration) =>
    integration?.integration_id === 'morning'
    && integration?.status === 'active'
    && Number(integration?.data?.document_type) === MORNING_TAX_INVOICE_TYPE)
}

/**
 * The form settings this payment block cannot live with, as the form stands
 * in the editor. Mirrors `PaymentFormConflicts::forForm`.
 *
 * @returns {string[]}
 */
export function paymentConflicts(form, block, integrations = []) {
  if (!isProviderPaymentBlock(block)) return []
  const conflicts = []
  if (form?.signing_flow_enabled && Array.isArray(form?.signing_flow_steps) && form.signing_flow_steps.length > 0) {
    conflicts.push(CONFLICT_SIGNING_ROUND)
  }
  if (form?.editable_submissions) conflicts.push(CONFLICT_EDITABLE_SUBMISSIONS)
  if (Array.isArray(form?.database_fields_update) ? form.database_fields_update.length > 0 : Boolean(form?.database_fields_update)) {
    conflicts.push(CONFLICT_DATABASE_FIELDS_UPDATE)
  }
  if (block?.document?.mode === DOCUMENT_CARDCOM && morningIssuesTaxInvoice(integrations)) {
    conflicts.push(CONFLICT_MORNING_TAX_INVOICE)
  }
  return conflicts
}

/** The amount, in agorot, when it is one the server will take. */
export function amountWithinBounds(minor) {
  return Number.isInteger(minor) && minor >= MIN_AMOUNT_MINOR && minor <= MAX_AMOUNT_MINOR
}

/**
 * A price as the block stores it, from what the owner typed: thousands
 * separators, the shekel sign and spaces dropped ("1,200 ₪" becomes "1200"),
 * an empty price as null. Anything else stays as typed, for the editor and
 * the save to explain; nothing is rounded.
 */
export function normalizeAmountInput(value) {
  if (value === null || value === undefined) return null
  const text = String(value).replace(/[\s,₪\u200e\u200f]/g, '')
  return text === '' ? null : text
}

/**
 * The lowest and highest valid price of a by-option block, in agorot, or
 * null when no option has one yet.
 *
 * @returns {{min: number, max: number}|null}
 */
export function optionPriceRange(rows) {
  const amounts = (Array.isArray(rows) ? rows : [])
    .map((row) => configuredAmountMinor(row?.price))
    .filter(amountWithinBounds)
  if (amounts.length === 0) return null
  return { min: Math.min(...amounts), max: Math.max(...amounts) }
}

/**
 * What the block still needs before the form can take a payment, keyed as
 * the server keys its errors, in the server's words. Connection problems are
 * the panel's own (it knows the connection's status); this is the shape of
 * the block itself.
 *
 * @returns {Record<string, string>}
 */
export function blockProblems(block, properties, { computedFieldsEnabled = true } = {}) {
  if (!isProviderPaymentBlock(block)) return {}
  const problems = {}
  const bounds = 'בין ₪1 ל-₪50,000, עם עד שתי ספרות אחרי הנקודה'

  if (block.amount_source === SOURCE_FIXED) {
    if (!amountWithinBounds(configuredAmountMinor(block.amount))) {
      problems.amount = `הזינו סכום ${bounds}.`
    }
  } else if (block.amount_source === SOURCE_OPTION_PRICES) {
    const field = findField(properties, block.amount_field_id)
    if (field?.type !== 'select' && field?.type !== 'multi_select') {
      problems.amount_field_id = 'בחרו את שדה הבחירה שלפיו נקבע המחיר.'
    } else {
      const rows = optionPriceRows(field, block.option_prices)
      const priced = rows.filter((row) => row.price.trim() !== '')
      const wrong = priced.find((row) => !amountWithinBounds(configuredAmountMinor(row.price)))
      if (wrong) problems.option_prices = `המחיר של "${wrong.name}" צריך להיות ${bounds}.`
      else if (priced.length === 0) problems.option_prices = 'הזינו מחיר לפחות לאפשרות אחת.'
    }
  } else if (block.amount_source === SOURCE_COMPUTED) {
    if (findField(properties, block.amount_field_id)?.type !== 'computed') {
      problems.amount_field_id = 'בחרו את השדה המחושב שממנו נלקח הסכום.'
    } else if (!computedFieldsEnabled) {
      problems.amount_field_id = 'שדות מחושבים לא זמינים כרגע, ולכן אי אפשר לקחת מהם את הסכום. בחרו סכום קבוע או מחיר לפי בחירה.'
    }
  } else {
    problems.amount_source = 'בחרו איך נקבע הסכום: סכום קבוע, מחיר לפי בחירה או שדה מחושב.'
  }

  const installments = Number(block.max_installments)
  if (!Number.isInteger(installments) || installments < 1 || installments > MAX_INSTALLMENTS) {
    problems.max_installments = `מספר התשלומים המרבי צריך להיות בין 1 ל-${MAX_INSTALLMENTS}.`
  }

  if (typeof block.product_name === 'string' && block.product_name.trim().length > PRODUCT_NAME_MAX) {
    problems.product_name = `שם המוצר צריך להכיל בין תו אחד ל-${PRODUCT_NAME_MAX} תווים.`
  }

  const mode = block.document?.mode
  if (mode !== DOCUMENT_NONE && mode !== DOCUMENT_CARDCOM) {
    problems['document.mode'] = 'בחרו אם קארדקום יפיקו מסמך על התשלום.'
  } else if (mode === DOCUMENT_CARDCOM) {
    const nameId = block.document?.name_field_id
    if (!nameId) {
      problems['document.name_field_id'] = 'כדי שקארדקום יפיקו מסמך, בחרו את השדה שבו הלקוח כותב את שמו.'
    } else if (!isAnswerField(findField(properties, nameId))) {
      problems['document.name_field_id'] = 'השדה שנבחר כבר לא קיים בטופס. בחרו שדה אחר.'
    }
    const emailId = block.document?.email_field_id
    if (emailId && findField(properties, emailId)?.type !== 'email') {
      problems['document.email_field_id'] = 'בחרו שדה אימייל.'
    }
    const taxId = block.document?.tax_id_field_id
    if (taxId && !isAnswerField(findField(properties, taxId))) {
      problems['document.tax_id_field_id'] = 'השדה שנבחר כבר לא קיים בטופס. בחרו שדה אחר.'
    }
  }

  for (const key of ['name_field_id', 'email_field_id', 'phone_field_id']) {
    const id = block.prefill?.[key]
    if (!id) continue
    const field = findField(properties, id)
    if (!isAnswerField(field)) problems[`prefill.${key}`] = 'השדה שנבחר כבר לא קיים בטופס. בחרו שדה אחר.'
    else if (key === 'email_field_id' && field.type !== 'email') problems[`prefill.${key}`] = 'בחרו שדה אימייל.'
  }

  return problems
}

/** "עד 3 תשלומים", or nothing for a single payment. */
export function installmentsLabel(maxInstallments) {
  const count = Number(maxInstallments)
  return Number.isInteger(count) && count > 1 ? `עד ${count} תשלומים` : ''
}

const AMOUNT_PROBLEM_KEYS = new Set(['amount', 'amount_field_id', 'option_prices', 'amount_source'])

/**
 * The parts of the block that still need the owner, in the order the panel
 * shows them, for "נשארו: סכום, מסמך לתשלום".
 *
 * @param {Record<string, string>} problems - from `blockProblems`
 * @param {{connection?: boolean}} [missing] - the connection is the panel's own
 * @returns {string[]}
 */
export function missingParts(problems, { connection = false } = {}) {
  const keys = Object.keys(problems ?? {})
  const parts = []
  if (connection) parts.push('חיבור לקארדקום')
  if (keys.some((key) => AMOUNT_PROBLEM_KEYS.has(key))) parts.push('סכום')
  if (keys.includes('max_installments')) parts.push('מספר תשלומים')
  if (keys.includes('product_name')) parts.push('תיאור החיוב')
  if (keys.some((key) => key.startsWith('document.'))) parts.push('מסמך לתשלום')
  if (keys.some((key) => key.startsWith('prefill.'))) parts.push('פרטים לדף התשלום')
  return parts
}

/** The block's choices for "תשלומים": one payment up to the configured maximum. */
export function installmentOptions() {
  return Array.from({ length: MAX_INSTALLMENTS }, (_, index) => {
    const count = index + 1
    return { name: count === 1 ? 'תשלום אחד' : `עד ${count} תשלומים`, value: count }
  })
}

export { isProviderPaymentBlock }
