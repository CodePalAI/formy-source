/**
 * The free trial a first-time buyer's checkout opens with.
 *
 * Two facts decide it. The plan matrix says which plans and billing cycles
 * have a trial behind them (`matrix.trial`, null while none is configured),
 * and the account says whether it still qualifies: a trial is once per
 * account and never after a subscription or the signature-form trial
 * (`user.checkout_trial_eligible`). The server applies the same two facts
 * when it opens the checkout, so this only decides what the page promises.
 *
 * A guest is shown the offer, because any account they create qualifies.
 *
 * @returns {number|null} the trial length in days, or null for no trial.
 */
export function checkoutTrialDays({ matrix, family, interval, user = null, guest = false } = {}) {
  const offer = matrix?.trial
  const days = Number(offer?.days)
  if (!Number.isInteger(days) || days <= 0) return null
  if (offer?.plans?.[family]?.[interval] !== true) return null
  if (guest) return days

  return user?.checkout_trial_eligible === true ? days : null
}

/**
 * The day the first charge lands if the trial is not cancelled, counted from
 * `from`. Paddle ends the trial the same number of days after checkout, so
 * the date shown is the one the card statement will carry.
 */
export function trialFirstChargeDate(days, from = new Date()) {
  const date = new Date(from)
  date.setDate(date.getDate() + days)
  return date
}

const PAID_FAMILIES = ['lite', 'basic', 'pro']

/**
 * The one trial the public pricing page may promise a guest, from the live
 * plan matrix, or null when there is none to promise.
 *
 * - `checkout`: Paddle's first-time-buyer trial, card required, on the plans
 *   whose current billing cycle has a trial price (`matrix.trial`). It is the
 *   one attached to the paid buttons on the same page, so it wins.
 * - `plan`: the no-card trial of one plan that an account starts itself once
 *   it has built a form (`matrix.plan_trial`, only present in offer mode).
 *
 * The two never stack: either one rules the other out for that account.
 *
 * @returns {{kind: 'checkout', days: number, families: string[]}|{kind: 'plan', days: number, tier: string, withheld: string[]}|null}
 */
export function pricingTrialPromise({ matrix, yearly = true } = {}) {
  const interval = yearly ? 'yearly' : 'monthly'
  const families = PAID_FAMILIES.filter(family => checkoutTrialDays({ matrix, family, interval, guest: true }) !== null)
  if (families.length) {
    return { kind: 'checkout', days: Number(matrix.trial.days), families }
  }

  const planTrial = matrix?.plan_trial
  const days = Number(planTrial?.days)
  if (Number.isInteger(days) && days > 0 && PAID_FAMILIES.includes(planTrial?.tier)) {
    const withheld = Array.isArray(planTrial.withheld) ? planTrial.withheld.filter(key => typeof key === 'string') : []
    return { kind: 'plan', days, tier: planTrial.tier, withheld }
  }

  return null
}

/**
 * The checkout trial as a standing rule rather than for the cycle on screen:
 * every plan with a trial on either cycle, and the cycles it is on. The FAQ
 * states this, so the monthly-only trial is not denied while the annual prices
 * happen to be showing.
 *
 * @returns {{days: number, families: string[], intervals: string[]}|null}
 */
export function checkoutTrialRule({ matrix } = {}) {
  const intervals = ['monthly', 'yearly'].filter(interval => PAID_FAMILIES
    .some(family => checkoutTrialDays({ matrix, family, interval, guest: true }) !== null))
  if (!intervals.length) return null
  const families = PAID_FAMILIES.filter(family => intervals
    .some(interval => checkoutTrialDays({ matrix, family, interval, guest: true }) !== null))
  return { days: Number(matrix.trial.days), families, intervals }
}
