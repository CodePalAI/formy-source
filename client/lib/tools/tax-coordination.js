// Withholding on income from an additional payer, with and without a tax
// coordination (תיאום מס), as the form-116 template page explains it.
//
// Sources, read 2026-11-05:
// - Monthly brackets and the surtax threshold: the Tax Authority's booklet
//   "לוח עזר לחישוב מס הכנסה ממשכורת ושכר עבודה לחודש ינואר 2026 ואילך"
//   (updated April 2026), linked from TAX_COORDINATION_SOURCES.booklet.
// - 47% without a coordination: the Tax Authority's tax relief and tax
//   coordination guide, chapter 1 ("מס מרבי מהכנסתכם (47%)"), and regulation
//   5(a) of the income tax (deductions from salary) regulations, which sets
//   the maximum rate of section 121 for a declared additional position.
//
// The estimate leaves out credit points, reliefs, National Insurance and
// health tax. The Tax Authority sets the actual rate in the approval.

export const TAX_COORDINATION_YEAR = 2026

export const TAX_COORDINATION_SOURCES = Object.freeze({
  booklet: 'https://www.gov.il/he/pages/income-tax-monthly-deductions-booklet',
  guide: 'https://www.gov.il/he/departments/guides/income-tax-guide-for--tax-relief-and-tax-coordination',
  regulations: 'https://www.nevo.co.il/law_html/law01/255_163.htm',
  readOn: '2026-11-05',
})

// Monthly income tax brackets on earned income (הכנסה מיגיעה אישית), 2026.
// Each `upTo` is the top of the bracket in shekels a month.
export const MONTHLY_BRACKETS_2026 = Object.freeze([
  Object.freeze({ upTo: 7010, rate: 0.10 }),
  Object.freeze({ upTo: 10060, rate: 0.14 }),
  Object.freeze({ upTo: 19000, rate: 0.20 }),
  Object.freeze({ upTo: 25100, rate: 0.31 }),
  Object.freeze({ upTo: 46690, rate: 0.35 }),
  Object.freeze({ upTo: Infinity, rate: 0.47 }),
])

export const MAXIMUM_RATE_2026 = 0.47
export const SURTAX_MONTHLY_THRESHOLD_2026 = 60130
export const SURTAX_RATE = 0.03

const MAX_MONTHLY_INPUT = 1000000

export function clampMonthlyIncome(value) {
  const amount = Number(value)
  if (!Number.isFinite(amount) || amount < 0) return 0
  return Math.min(amount, MAX_MONTHLY_INPUT)
}

/** Income tax and surtax on a monthly income, before credit points. */
export function monthlyIncomeTax(income) {
  const amount = Math.max(0, Number(income) || 0)
  let tax = 0
  let previousTop = 0
  for (const bracket of MONTHLY_BRACKETS_2026) {
    if (amount <= previousTop) break
    tax += (Math.min(amount, bracket.upTo) - previousTop) * bracket.rate
    previousTop = bracket.upTo
  }
  if (amount > SURTAX_MONTHLY_THRESHOLD_2026) {
    tax += (amount - SURTAX_MONTHLY_THRESHOLD_2026) * SURTAX_RATE
  }
  return tax
}

/**
 * Monthly withholding on the additional income. Without a coordination the
 * additional payer withholds the maximum rate; with one, the additional income
 * is taxed as if stacked on top of the main income. `difference` is positive
 * when a coordination lowers the withholding.
 */
export function estimateTaxCoordination({ mainMonthly, extraMonthly }) {
  const main = clampMonthlyIncome(mainMonthly)
  const extra = clampMonthlyIncome(extraMonthly)
  const withoutCoordination = extra * MAXIMUM_RATE_2026
  const withCoordination = monthlyIncomeTax(main + extra) - monthlyIncomeTax(main)
  return {
    withoutCoordination,
    withCoordination,
    difference: withoutCoordination - withCoordination,
  }
}
