/**
 * The enterprise console's tables as CSV files.
 *
 * Each file holds the rows already on screen, in values a spreadsheet can
 * work with: numbers unformatted, shekels with two decimals, contract days as
 * YYYY-MM-DD and moments in Israel time. The headings are the ones the
 * screen uses, in the console's language. The usage ledger and the hours
 * bank have their own server exports, which carry more than the screen shows.
 *
 * Column sets take `t` so their headings follow the locale; each column is
 * `{ label, value(row) }`, the shape `enterpriseCsv` writes.
 */
import { escapeCsvCell } from '~/composables/useBackofficeExport'
import { alertMessage, contractState, lastMoment, showsDaysLeft } from '~/lib/backoffice/enterprise.js'

const EMPTY = ''
const PLAIN_NUMBER = /^-?\d+(\.\d+)?$/

/**
 * One cell. A plain number is written as it is: it cannot carry a formula,
 * and the apostrophe `escapeCsvCell` puts before a leading minus would turn
 * a negative adjustment or margin into text no spreadsheet sums. Anything
 * else is escaped as every backoffice export escapes it.
 */
export function csvCell(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : EMPTY
  if (typeof value === 'string' && PLAIN_NUMBER.test(value)) return value
  return escapeCsvCell(value)
}

/** The file: a header row of labels, then a row per item, CRLF between rows. */
export function enterpriseCsv(columns, rows) {
  const header = columns.map(column => csvCell(column.label)).join(',')
  const body = rows.map(row => columns.map(column => csvCell(column.value(row))).join(','))
  return [header, ...body].join('\r\n')
}

function plain(value) {
  return value === null || value === undefined ? EMPTY : value
}

/** Agorot as shekels with two decimals, or empty. */
export function csvShekels(agorot) {
  if (agorot === null || agorot === undefined || agorot === '') return EMPTY
  const value = Number(agorot)
  return Number.isFinite(value) ? (value / 100).toFixed(2) : EMPTY
}

/** A contract day, which is cut at UTC midnight, as YYYY-MM-DD. */
export function csvDay(value) {
  if (!value) return EMPTY
  const parsed = new Date(value)
  return Number.isNaN(parsed.getTime()) ? EMPTY : parsed.toISOString().slice(0, 10)
}

/** The last day of a period whose end the API sends exclusive. */
export function csvLastDay(value) {
  return csvDay(lastMoment(value))
}

/** A moment in Israel time, as YYYY-MM-DD HH:mm. */
export function csvMoment(value) {
  if (!value) return EMPTY
  const parsed = new Date(value)
  if (Number.isNaN(parsed.getTime())) return EMPTY
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jerusalem',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(parsed).map(part => [part.type, part.value]))
  return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}`
}

/** `{slug}-{what}-{YYYY-MM-DD}.csv`, dated by the day it was downloaded. */
export function csvFilename(slug, what, now = new Date()) {
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now)
  return `${[slug, what].filter(Boolean).join('-')}-${day}.csv`
}

/** The customer list: one row per customer, its current contract and meters. */
export function customerColumns(t) {
  return [
    { label: t('admin.backoffice.enterprise.list.col_customer'), value: row => row.name },
    { label: t('admin.backoffice.enterprise.csv.slug'), value: row => row.slug },
    { label: t('admin.backoffice.enterprise.csv.status'), value: row => (row.status ? t(`admin.backoffice.enterprise.customer_status.${row.status}`) : EMPTY) },
    { label: t('admin.backoffice.enterprise.csv.quote'), value: row => plain(row.contract?.quote_number) },
    { label: t('admin.backoffice.enterprise.csv.phase'), value: row => (row.contract?.phase ? t(`admin.backoffice.enterprise.phase.${contractState(row.contract)}`) : EMPTY) },
    { label: t('admin.backoffice.enterprise.csv.starts'), value: row => csvDay(row.contract?.starts_at) },
    { label: t('admin.backoffice.enterprise.csv.last_day'), value: row => csvLastDay(row.contract?.ends_at) },
    { label: t('admin.backoffice.enterprise.csv.days_left'), value: row => (showsDaysLeft(row.contract) ? plain(row.contract.days_left) : EMPTY) },
    { label: t('admin.backoffice.enterprise.csv.ai_used'), value: row => plain(row.ai?.used) },
    { label: t('admin.backoffice.enterprise.csv.ai_limit'), value: row => plain(row.ai?.limit) },
    { label: t('admin.backoffice.enterprise.csv.ai_percent'), value: row => plain(row.ai?.percent) },
    { label: t('admin.backoffice.enterprise.csv.messages_used'), value: row => plain(row.messages?.used) },
    { label: t('admin.backoffice.enterprise.csv.messages_limit'), value: row => plain(row.messages?.limit) },
    { label: t('admin.backoffice.enterprise.csv.messages_percent'), value: row => plain(row.messages?.percent) },
    { label: t('admin.backoffice.enterprise.csv.hours_used'), value: row => plain(row.hours?.used_hours) },
    { label: t('admin.backoffice.enterprise.csv.hours_bank'), value: row => plain(row.hours?.bank_hours) },
    { label: t('admin.backoffice.enterprise.list.col_responses'), value: row => plain(row.responses_month) },
    { label: t('admin.backoffice.enterprise.csv.responses_threshold'), value: row => plain(row.responses_threshold) },
    { label: t('admin.backoffice.enterprise.csv.open_alerts'), value: row => plain(row.open_alerts) },
    { label: t('admin.backoffice.enterprise.csv.revenue'), value: row => csvShekels(row.revenue_agorot) },
    { label: t('admin.backoffice.enterprise.csv.margin'), value: row => csvShekels(row.margin_agorot) },
    { label: t('admin.backoffice.enterprise.csv.margin_percent'), value: row => plain(row.margin_percent) },
  ]
}

/** A usage breakdown by user, workspace, operation or month. */
export function breakdownColumns(t, by) {
  return [
    { label: t(`admin.backoffice.enterprise.breakdown.by_${by}`), value: row => row.label ?? plain(row.key) },
    { label: t('admin.backoffice.enterprise.csv.units'), value: row => plain(row.units) },
    { label: t('admin.backoffice.enterprise.csv.requests'), value: row => plain(row.count) },
  ]
}

/** Packs and adjustments added to a pool. */
export function grantColumns(t) {
  return [
    { label: t('admin.backoffice.enterprise.csv.created_at'), value: row => csvMoment(row.created_at) },
    { label: t('admin.backoffice.enterprise.csv.kind'), value: row => t(`admin.backoffice.enterprise.grants.kind_${row.kind === 'pack' ? 'pack' : 'adjustment'}`) },
    { label: t('admin.backoffice.enterprise.grants.units'), value: row => plain(row.units) },
    { label: t('admin.backoffice.enterprise.csv.price'), value: row => csvShekels(row.price_agorot) },
    { label: t('admin.backoffice.enterprise.grants.invoice_ref'), value: row => plain(row.invoice_ref) },
    { label: t('admin.backoffice.enterprise.csv.reason'), value: row => plain(row.reason) },
    { label: t('admin.backoffice.enterprise.csv.created_by'), value: row => plain(row.created_by?.name) },
  ]
}

/** Alerts raised on a contract, with what each said and who it reached. */
export function alertColumns(t, locale) {
  const describe = (row) => {
    const message = alertMessage(row, locale)
    return message.plural === undefined ? t(message.key, message.params) : t(message.key, message.params, message.plural)
  }
  return [
    { label: t('admin.backoffice.enterprise.csv.created_at'), value: row => csvMoment(row.created_at) },
    { label: t('admin.backoffice.enterprise.csv.metric'), value: row => t(`admin.backoffice.enterprise.alerts.metric.${row.metric}`) },
    { label: t('admin.backoffice.enterprise.csv.alert'), value: row => describe(row) },
    { label: t('admin.backoffice.enterprise.csv.notified_at'), value: row => csvMoment(row.notified_at) },
    { label: t('admin.backoffice.enterprise.csv.recipients'), value: row => (row.payload?.suppressed ? EMPTY : plain(row.recipients_count)) },
    { label: t('admin.backoffice.enterprise.csv.suppressed'), value: row => (row.payload?.suppressed ? t('admin.backoffice.enterprise.csv.yes') : EMPTY) },
  ]
}

/** Responses across the contract's workspaces, month by month. */
export function responseMonthColumns(t, threshold) {
  return [
    { label: t('admin.backoffice.enterprise.csv.month'), value: row => plain(row.month) },
    { label: t('admin.backoffice.enterprise.csv.responses'), value: row => plain(row.count) },
    { label: t('admin.backoffice.enterprise.csv.responses_threshold'), value: () => plain(threshold) },
  ]
}

/** The customer's workspace links, current and past, with members and studio set-up. */
export function workspaceColumns(t) {
  const yesNo = value => (value ? t('admin.backoffice.enterprise.csv.yes') : t('admin.backoffice.enterprise.csv.no'))
  return [
    { label: t('admin.backoffice.enterprise.csv.workspace_id'), value: row => plain(row.workspace_id) },
    { label: t('admin.backoffice.enterprise.csv.workspace'), value: row => plain(row.name) },
    { label: t('admin.backoffice.enterprise.csv.linked'), value: row => yesNo(row.live) },
    { label: t('admin.backoffice.enterprise.csv.linked_at'), value: row => csvMoment(row.linked_at) },
    { label: t('admin.backoffice.enterprise.csv.unlinked_at'), value: row => csvMoment(row.unlinked_at) },
    { label: t('admin.backoffice.enterprise.csv.members'), value: row => plain(row.members_count) },
    { label: t('admin.backoffice.enterprise.csv.studio'), value: row => (row.studio ? yesNo(row.studio.enabled) : EMPTY) },
    { label: t('admin.backoffice.enterprise.csv.profile'), value: row => (row.studio ? yesNo(row.studio.profile_applied) : EMPTY) },
    { label: t('admin.backoffice.enterprise.csv.last_seen'), value: row => csvMoment(row.last_seen_at) },
    { label: t('admin.backoffice.enterprise.csv.last_form'), value: row => csvMoment(row.last_form_at) },
  ]
}
