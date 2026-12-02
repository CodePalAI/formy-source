/**
 * A partner's member discount (docs/growth/partner-program.md, "Partner
 * discounts"), as the buyer sees it.
 *
 * The server decides who gets it and puts it on the checkout transaction; the
 * browser never holds a discount id. These helpers only read what the API
 * returns (`GET /subscription/partner-offer` before checkout, the checkout
 * bootstrap's `discount` during it) and pick the words for it.
 *
 * Pure functions only (no Vue, no network), so the copy a buyer reads before
 * paying is unit-testable on its own.
 */

const positiveInt = (value, max) => {
  const number = Number(value)
  return Number.isInteger(number) && number >= 1 && number <= max ? number : null
}

function readSide(side) {
  const percent = positiveInt(side?.percent, 99)
  const payments = positiveInt(side?.payments, 120)
  return percent && payments ? { percent, payments } : null
}

function readName(name, code) {
  const he = typeof name?.he === 'string' && name.he.trim() ? name.he.trim() : null
  const en = typeof name?.en === 'string' && name.en.trim() ? name.en.trim() : null
  if (!he && !en) return { he: code, en: code }
  return { he: he || en, en: en || he }
}

/**
 * The partner offer from `GET /subscription/partner-offer`, or null when the
 * response names none (or names one malformed).
 *
 * @returns {{ partnerCode: string, name: { he: string, en: string }, monthly: { percent: number, payments: number }|null, yearly: { percent: number, payments: number }|null }|null}
 */
export function readPartnerOffer(response) {
  const offer = response?.offer
  if (!offer || typeof offer.partner_code !== 'string' || !offer.partner_code.startsWith('partner_')) return null
  const monthly = readSide(offer.monthly)
  const yearly = readSide(offer.yearly)
  if (!monthly && !yearly) return null

  return { partnerCode: offer.partner_code, name: readName(offer.name, offer.partner_code), monthly, yearly }
}

/** The offer's side for the cycle on screen, or null. */
export function partnerOfferSide(offer, yearly) {
  return (yearly ? offer?.yearly : offer?.monthly) || null
}

/** The partner's name in the page's language, Hebrew otherwise. */
export function partnerDisplayName(name, locale) {
  return (locale === 'en' ? name?.en : name?.he) || name?.he || name?.en || ''
}

/**
 * The discount the checkout bootstrap says is on this transaction, or null.
 * `payments` is set for a partner discount, which covers only the first
 * charges; the nonprofit / student discount has none and lasts.
 */
export function checkoutDiscountFromBootstrap(bootstrap) {
  if (!bootstrap?.transaction_id) return null
  const percent = positiveInt(bootstrap.discount?.percent, 99)
  if (!percent) return null
  const kind = typeof bootstrap.discount?.kind === 'string' ? bootstrap.discount.kind : null
  if (kind !== 'partner') return { percent, kind }

  const payments = positiveInt(bootstrap.discount?.payments, 120)
  const code = bootstrap.discount?.partner?.code
  if (!payments || typeof code !== 'string') return null

  return {
    percent,
    kind,
    payments,
    yearly: bootstrap.discount?.interval === 'yearly',
    partnerCode: code,
    name: readName(bootstrap.discount?.partner?.name, code),
  }
}

/**
 * The i18n key and params for the partner discount line, e.g. "Forum CPA
 * member benefit: 30% off the first 4 monthly payments".
 */
export function partnerDiscountLine({ percent, payments, yearly, partner }) {
  const key = `partner_discount.plan_modal.${yearly ? 'yearly' : 'monthly'}_${payments === 1 ? 'one' : 'many'}`
  return { key, params: { partner, percent, payments } }
}
