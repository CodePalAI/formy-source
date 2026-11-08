import { computed } from 'vue'
import { findPaymentBlock, OWED, resolvePaymentAmount } from './resolvePaymentAmount.js'
import { MAX_AMOUNT_MINOR, MIN_AMOUNT_MINOR } from './cardcom-block.js'

/**
 * What sending this response, as answered so far, would owe: agorot, or null
 * when it leads to no payment.
 *
 * Reads the same resolver as the amount shown above the button, so the
 * button never promises a payment the summary does not show. The server
 * decides again on submit; this only picks the words on the button, and
 * what a preview says would happen.
 *
 * @param {Object} form - the form, with `properties`
 * @param {Object} answers - the respondent's answers, by field id
 * @returns {number|null}
 */
export function owedPaymentMinor(form, answers) {
  if (!findPaymentBlock(form?.properties)) return null
  const resolution = resolvePaymentAmount(form, answers, {
    minMinor: MIN_AMOUNT_MINOR,
    maxMinor: MAX_AMOUNT_MINOR,
  })
  return resolution.outcome === OWED ? resolution.amountMinor : null
}

/** Whether sending this response, as answered so far, leads to a payment. */
export function sendingLeadsToPayment(form, answers) {
  return owedPaymentMinor(form, answers) !== null
}

/**
 * The submit button's words while the response owes a payment: the
 * respondent is told they are about to leave for the payment page, whatever
 * the form's own button says. Null when nothing is owed.
 *
 * @param {Object} formManager - the form's manager
 * @param {(key: string) => string} t
 */
export function usePaymentSubmitLabel(formManager, t) {
  return computed(() => {
    const form = formManager?.config?.value
    const data = formManager?.form
    const answers = typeof data?.data === 'function' ? data.data() : {}
    return sendingLeadsToPayment(form, answers) ? t('forms.payment.cardcom.submit_and_pay') : null
  })
}
