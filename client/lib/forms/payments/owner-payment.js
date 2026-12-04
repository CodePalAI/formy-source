import { formatShekels, isProviderPaymentBlock } from './resolvePaymentAmount.js'

/**
 * A response's payment, as the people who own the form see it.
 *
 * The API attaches the server's record to each response (`payment`); the
 * table keeps it beside the answers under a key no field id takes, as it
 * does the signing state.
 */
export const PAYMENT_ROW_KEY = 'payment_record'

/** The table's payment filter, in the order it is offered. Mirrors SubmissionExportQuery::PAYMENT_FILTERS. */
export const PAYMENT_FILTERS = Object.freeze(['all', 'paid', 'awaiting_payment', 'not_paid', 'needs_review'])

/**
 * Each status carries its own icon as well as its own colour: colour alone
 * fails WCAG, and "waiting for the money" and "a charge to look at" call for
 * different action from the owner.
 */
const PRESENTATION = Object.freeze({
  paid: { icon: 'i-heroicons-check-circle', tone: 'success' },
  awaiting_payment: { icon: 'i-heroicons-clock', tone: 'warning' },
  expired: { icon: 'i-heroicons-x-circle', tone: 'neutral' },
  cancelled: { icon: 'i-heroicons-no-symbol', tone: 'neutral' },
  needs_review: { icon: 'i-heroicons-exclamation-triangle', tone: 'error' },
})

export const PAYMENT_STATUSES = Object.freeze(Object.keys(PRESENTATION))

/** A status the client does not know yet is shown as one to look at, never as paid. */
export function paymentStatusPresentation(status) {
  const known = PAYMENT_STATUSES.includes(status) ? status : 'needs_review'
  return { status: known, ...PRESENTATION[known] }
}

function isRecord(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

export function paymentOf(row) {
  const payment = row?.[PAYMENT_ROW_KEY]
  return isRecord(payment) ? payment : null
}

/**
 * What the owner reads at a glance. A paid response with a second charge
 * still reads "paid": the money is in. The mark beside it says there is
 * something more to look at.
 */
export function paymentPresentation(payment) {
  if (!isRecord(payment)) return null

  const { status, icon, tone } = paymentStatusPresentation(payment.status)
  const paid = isRecord(payment.paid) ? payment.paid : null
  const issues = Array.isArray(payment.issues) ? payment.issues : []
  const amountMinor = Number.isInteger(paid?.amount_minor) ? paid.amount_minor : payment.amount_minor
  const installments = Number.isInteger(paid?.installments) ? paid.installments : null

  return {
    status,
    icon,
    tone,
    amountMinor: Number.isInteger(amountMinor) ? amountMinor : null,
    amountText: formatShekels(amountMinor),
    installments,
    needsAttention: status === 'needs_review' || issues.length > 0,
    testMode: payment.test_mode === true,
  }
}

function fieldList(fields) {
  if (Array.isArray(fields)) return fields
  return fields && typeof fields === 'object' ? Object.values(fields) : []
}

/**
 * Whether the form takes payments, or took them: a block the owner since
 * removed still left paid responses behind, and they still need finding.
 */
export function formCollectsPayments(form) {
  return [...fieldList(form?.properties), ...fieldList(form?.removed_properties)].some(isProviderPaymentBlock)
}
