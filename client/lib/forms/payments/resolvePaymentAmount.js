import { countedResponse, isLogicHidden, withoutLogicHiddenAnswers } from '../logic-hidden-answers.js'
import { unreachedFieldIds } from '../page-reachability.js'
import { withSelectOptionNames } from '../select-option-names.js'

/**
 * The amount a response would owe, worked out in the browser for display
 * only: the payment card on the form, the editor preview, the submit button.
 *
 * The server works it out again from the stored form and the answers as they
 * count, and charges only its own figure. Keep in sync with
 * `App\Service\Payments\PaymentAmountResolver`.
 */

export const PAYMENT_TYPE = 'payment'
export const PROVIDER_CARDCOM = 'cardcom'

export const SOURCE_FIXED = 'fixed'
export const SOURCE_OPTION_PRICES = 'option_prices'
export const SOURCE_COMPUTED = 'computed'
export const PAYMENT_SOURCES = Object.freeze([SOURCE_FIXED, SOURCE_OPTION_PRICES, SOURCE_COMPUTED])

export const OWED = 'owed'
export const NOTHING = 'nothing'
export const REFUSED = 'refused'

export const REASON_NO_BLOCK = 'no_block'
export const REASON_HIDDEN = 'hidden'
export const REASON_ZERO = 'zero'
export const REASON_CONFIGURATION = 'invalid_configuration'
export const REASON_UNRESOLVED = 'amount_unresolved'
export const REASON_BELOW_MINIMUM = 'below_minimum'
export const REASON_ABOVE_MAXIMUM = 'above_maximum'

const CONFIGURED_AMOUNT = /^\d{1,9}(\.\d{1,2})?$/

/** Is this property a payment block that charges through a provider connection? */
export function isProviderPaymentBlock(field) {
  return Boolean(field) && field.type === PAYMENT_TYPE && typeof field.provider === 'string' && field.provider !== ''
}

/** The form's provider payment block, if it has one. */
export function findPaymentBlock(properties) {
  return (Array.isArray(properties) ? properties : []).find(isProviderPaymentBlock) ?? null
}

/**
 * An amount the owner typed, in agorot, or null when it is not a plain
 * amount of shekels with up to two decimals.
 */
export function configuredAmountMinor(value) {
  let text = value
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value < 0) return null
    text = trimDecimal(value.toFixed(6))
  }
  if (typeof text !== 'string') return null
  text = text.trim()
  if (!CONFIGURED_AMOUNT.test(text)) return null
  return decimalToMinor(text)
}

/**
 * @param {Object} form - the form, with `properties`
 * @param {Object} answers - the respondent's answers, by field id
 * @param {{minMinor?: number, maxMinor?: number}} [bounds]
 * @returns {{outcome: string, amountMinor: number|null, reason: string|null, source: string|null}}
 */
export function resolvePaymentAmount(form, answers, bounds = {}) {
  const block = findPaymentBlock(form?.properties)
  if (!block) return result(NOTHING, null, REASON_NO_BLOCK, null)

  const source = PAYMENT_SOURCES.includes(block.amount_source) ? block.amount_source : null
  if (source === null) return result(REFUSED, null, REASON_CONFIGURATION, null)

  const values = answers && typeof answers === 'object' && !Array.isArray(answers) ? answers : {}
  const { excluded, computed } = countedResponse(form, values)
  const kept = withoutLogicHiddenAnswers(values, excluded)

  if (hiddenOnPath(form, block, kept, computed)) return result(NOTHING, null, REASON_HIDDEN, source)

  let amount
  if (source === SOURCE_FIXED) {
    amount = configuredAmountMinor(block.amount)
    if (amount === null) return result(REFUSED, null, REASON_CONFIGURATION, source)
  } else if (source === SOURCE_OPTION_PRICES) {
    amount = optionPricesMinor(form, block, kept)
    if (amount === null) return result(REFUSED, null, REASON_CONFIGURATION, source)
  } else {
    const fieldId = block.amount_field_id
    if (typeof fieldId !== 'string' || fieldId === '') return result(REFUSED, null, REASON_CONFIGURATION, source)
    amount = computedMinor(computed?.[fieldId])
    if (amount === null) return result(REFUSED, null, REASON_UNRESOLVED, source)
  }

  if (amount === 0) return result(NOTHING, null, REASON_ZERO, source)
  if (Number.isInteger(bounds.minMinor) && amount < bounds.minMinor) return result(REFUSED, amount, REASON_BELOW_MINIMUM, source)
  if (Number.isInteger(bounds.maxMinor) && amount > bounds.maxMinor) return result(REFUSED, amount, REASON_ABOVE_MAXIMUM, source)

  return result(OWED, amount, null, source)
}

function result(outcome, amountMinor, reason, source) {
  return { outcome, amountMinor, reason, source }
}

function hiddenOnPath(form, block, kept, computed) {
  const values = { ...kept, ...computed }
  try {
    if (unreachedFieldIds(form, values).has(String(block.id))) return true
    return isLogicHidden(block, { ...withSelectOptionNames(form.properties, kept), ...computed })
  } catch {
    // A rule that cannot be read hides nothing, as on the server.
    return false
  }
}

function optionPricesMinor(form, block, kept) {
  const fieldId = block.amount_field_id
  const field = (form.properties || []).find((property) => property?.id === fieldId)
  const type = field?.type
  if (!field || (type !== 'select' && type !== 'multi_select')) return null

  const prices = block.option_prices && typeof block.option_prices === 'object' ? block.option_prices : {}
  const options = Array.isArray(field[type]?.options) ? field[type].options : []
  const answer = kept[fieldId]
  let chosen = Array.isArray(answer) ? answer : (answer === null || answer === undefined || answer === '' ? [] : [answer])
  if (type === 'select') chosen = chosen.slice(0, 1)

  let total = 0
  const seen = new Set()
  for (const value of chosen) {
    if (typeof value !== 'string' && !Number.isInteger(value)) continue
    const option = optionFor(options, String(value))
    const optionId = option ? String(option.id) : null
    if (optionId !== null && seen.has(optionId)) continue

    let price = 0
    const configured = optionId === null ? null : prices[optionId]
    if (configured !== null && configured !== undefined && configured !== '') {
      price = configuredAmountMinor(configured)
      if (price === null) return null
    }
    if (optionId !== null) seen.add(optionId)
    total += price
  }

  return total
}

// By id first (renaming keeps the price), then by name.
function optionFor(options, value) {
  return options.find((option) => option?.id != null && String(option.id) === value)
    ?? options.find((option) => option?.id != null && String(option.name ?? '') === value)
    ?? null
}

function computedMinor(value) {
  if (value === null || value === undefined || value === '') return null

  let text
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return null
    text = trimDecimal(value.toFixed(10))
  } else if (typeof value === 'string' && /^-?\d+(\.\d+)?$/.test(value.trim())) {
    text = value.trim()
  } else {
    return null
  }

  if (text.startsWith('-')) {
    // A total that rounds to zero is zero; any other negative cannot be charged.
    return decimalToMinor(text.slice(1)) === 0 ? 0 : null
  }
  return decimalToMinor(text)
}

function trimDecimal(text) {
  return text.includes('.') ? text.replace(/0+$/, '').replace(/\.$/, '') || '0' : text
}

/** A non-negative decimal string to agorot, half up, as `Money::round` does. */
function decimalToMinor(text) {
  const [whole, fraction = ''] = text.split('.')
  const digits = (fraction + '000').slice(0, 3)
  const minor = Number(whole) * 100 + Number(digits.slice(0, 2))
  return Number(digits[2]) >= 5 ? minor + 1 : minor
}

/** Agorot as an Israeli payer reads them, as `Money::formatIls` writes them: "₪1,250" or "₪180.50". */
export function formatShekels(amountMinor) {
  if (!Number.isInteger(amountMinor)) return ''
  const negative = amountMinor < 0
  const abs = Math.abs(amountMinor)
  const whole = String(Math.floor(abs / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  const agorot = abs % 100
  const text = agorot === 0 ? `₪${whole}` : `₪${whole}.${String(agorot).padStart(2, '0')}`
  return negative ? `-${text}` : text
}
