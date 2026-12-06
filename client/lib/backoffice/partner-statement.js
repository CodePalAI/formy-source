/**
 * Admin → שותפים: the monthly partner commission statement
 * (api: PartnerStatement, `php artisan formy:partner-statement`).
 *
 * Months are calendar months in Israel time, and money arrives in agorot
 * (minor units). A statement sent on the 1st covers the previous month.
 */
export const PARTNER_STATEMENT_CONTRACT = 'partner-statement-v1'
export const PARTNER_STATEMENT_TIME_ZONE = 'Asia/Jerusalem'

const MONTH_PATTERN = /^(\d{4})-(0[1-9]|1[0-2])$/

export function isStatementMonth(value) {
  return typeof value === 'string' && MONTH_PATTERN.test(value) && Number(value.slice(0, 4)) >= 2000
}

/** The calendar month in Israel time, `YYYY-MM`, `offset` months from now. */
export function statementMonth(now = new Date(), offset = 0) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone: PARTNER_STATEMENT_TIME_ZONE,
    year: 'numeric',
    month: 'numeric',
  }).formatToParts(now).map((part) => [part.type, part.value]))
  const index = Number(parts.year) * 12 + (Number(parts.month) - 1) + offset
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}`
}

/** The month a statement on the 1st covers: last month, in Israel time. */
export function defaultStatementMonth(now = new Date()) {
  return statementMonth(now, -1)
}

/** Whether a month has started in Israel time (later months have no statement). */
export function statementMonthStarted(month, now = new Date()) {
  return isStatementMonth(month) && month <= statementMonth(now)
}

export function formatAgorot(minor, locale = 'he-IL') {
  const value = Number(minor)
  if (!Number.isFinite(value)) return '—'
  return new Intl.NumberFormat(locale, { style: 'currency', currency: 'ILS', minimumFractionDigits: 2 }).format(value / 100)
}

export function partnerStatementFilename(month) {
  return `formy-partner-statement-${month}.csv`
}

export function readPartnerStatement(response) {
  if (!response || response.contract !== PARTNER_STATEMENT_CONTRACT || !Array.isArray(response.partners)) {
    throw Object.assign(new Error('Unexpected partner statement response'), { code: 'invalid_partner_statement' })
  }
  return response
}

/** The backoffice lookup for one referred account. */
export function partnerAccountLookupPath(accountId) {
  return `/admin/lookup?user=${encodeURIComponent(String(accountId))}`
}
