/**
 * Check dates and capabilities of the /tools pages that have no module of
 * their own (the signature maker and checker keep theirs in
 * ./signature-tools.js). page-provenance.js reads them for each page's
 * record; the pages print the dates in their "how this page was made" note.
 *
 * Helpful content package P01 (docs/seo/audits/2026-11-helpful-content/):
 * the hub's links and the tools' "runs in the browser" claim were checked
 * against production and the code on 2026-11-21.
 */

/** The /tools hub: every card's destination answers 200 on formy.co.il. */
export const TOOLS_HUB_VERIFIED_AT = '2026-11-21'
export const TOOLS_HUB_CAPABILITIES = Object.freeze(['signature-field', 'signature-verification', 'templates'])

/**
 * /tools/price-quote-generator: the generator run on formy.co.il, and the VAT
 * law's sections 2, 6, 30 and 31 and the rate order compared with Wikisource.
 */
export const PRICE_QUOTE_VERIFIED_AT = '2026-11-21'
export const PRICE_QUOTE_VERIFIED_LABEL = '21 בנובמבר 2026'
export const PRICE_QUOTE_CAPABILITIES = Object.freeze([
  'quote-acceptance', 'templates', 'signature-field', 'signing-flow', 'response-pdf', 'calculated-fields',
])

/**
 * /tools/work-hours-calculator: the timesheet's known answers
 * (test/nuxt/work-hours-calculator.spec.ts), and sections 2, 3, 16, 17, 20
 * and 30 of the Hours of Work and Rest Law compared with Wikisource (revision
 * 3024233). The 42-hour week and its 8.6 and 7.6 hour days come from the 2017
 * extension order, which no readable source carries; the page keeps Kol
 * Zchut's account of it, read on 2026-11-04.
 */
export const WORK_HOURS_VERIFIED_AT = '2026-11-21'
export const WORK_HOURS_VERIFIED_LABEL = '21 בנובמבר 2026'
export const WORK_HOURS_CAPABILITIES = Object.freeze(['templates', 'responses-export'])
