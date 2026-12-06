import {
  NOTHING,
  OWED,
  REASON_CONFIGURATION,
  REASON_HIDDEN,
  REASON_UNRESOLVED,
  SOURCE_OPTION_PRICES,
} from './resolvePaymentAmount.js'

export const SUMMARY_AMOUNT = 'amount'
export const SUMMARY_PENDING = 'pending'
export const SUMMARY_UNSET = 'unset'
export const SUMMARY_NONE = 'none'

function isUnanswered(value) {
  if (Array.isArray(value)) return value.length === 0
  return value === null || value === undefined || value === ''
}

/**
 * What the payment summary shows for a resolved amount: the amount, a note
 * that it depends on answers still to come, the owner's "not set yet" in the
 * editor, or nothing (hidden by logic, or nothing owed).
 *
 * @param {{outcome: string, amountMinor: number|null, reason: string|null, source: string|null}} resolution
 * @param {Object} block - the payment block
 * @param {Object} answers - the respondent's answers, by field id
 * @param {{isAdminPreview?: boolean}} [options]
 * @returns {'amount'|'pending'|'unset'|'none'}
 */
export function paymentSummaryView(resolution, block, answers, { isAdminPreview = false } = {}) {
  const { outcome, amountMinor, reason, source } = resolution ?? {}

  if (outcome === OWED) return SUMMARY_AMOUNT
  // Outside the bounds the amount is still the truth; the submit says why it stops.
  if (Number.isInteger(amountMinor) && amountMinor > 0) return SUMMARY_AMOUNT
  if (reason === REASON_UNRESOLVED) return SUMMARY_PENDING
  if (outcome === NOTHING && reason !== REASON_HIDDEN && source === SOURCE_OPTION_PRICES
    && isUnanswered(answers?.[block?.amount_field_id])) return SUMMARY_PENDING
  if (reason === REASON_CONFIGURATION && isAdminPreview) return SUMMARY_UNSET
  return SUMMARY_NONE
}
