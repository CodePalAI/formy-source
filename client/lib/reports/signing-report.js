// The signing data report (SEO + GEO plan item #39): the rules a committed
// dataset must pass before /reports/<slug> renders it, and the Hebrew words
// the page uses for each figure.
//
// A dataset is the JSON `php artisan formy:signing-report-dataset` printed
// against production, unchanged (docs/reports/README.md). It is checked as a
// strict schema: every key is on an allowlist and every string is one of a
// known set, so nothing can carry a name, an address, a form or free text.
// The floors mirror api/config/reports.php. What a file cannot prove (that it
// really came from production, and the per-workspace dominance rule, which
// the command enforces and the dataset deliberately does not describe) rests
// on the run itself and on Tomer's approval of the file's exact bytes
// (dataApproval.sha256, checked by test/unit/data-reports.test.ts).

export const SIGNING_REPORT_SCHEMA = 'formy.signing-report/1'
export const SIGNING_REPORT_COMMAND = 'formy:signing-report-dataset'
export const REPORT_TIMEZONE = 'Asia/Jerusalem'

export const COHORT_FLOORS = Object.freeze({
  minWorkspaces: 50,
  minEvents: 1000,
  maxWorkspaceShare: 0.25,
})

const DEVICES = ['mobile', 'desktop', 'other', 'unknown']
const DURATION_BUCKETS = ['under_1h', '1h_to_24h', '1d_to_7d', 'over_7d']
const HOURS = Array.from({ length: 24 }, (_, hour) => String(hour).padStart(2, '0'))
const TEMPLATE_SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const TEMPLATE_TYPE = /^[a-z0-9]+(?:_[a-z0-9]+)*$/

// Every metric the command emits: what its cells count (events: exclusive
// cells that add up to n; workspaces: overlapping cells; quartiles of a
// duration), its unit, and the cell keys it may have.
export const SIGNING_REPORT_METRICS = Object.freeze({
  signature_type: 'events',
  device: 'events',
  device_in_form: 'events',
  device_signing_round: 'events',
  weekday: 'events',
  hour: 'events',
  invite_to_sign: 'quartiles',
  invite_to_sign_buckets: 'events',
  open_to_sign: 'quartiles',
  signature_input: 'events',
  round_duration: 'quartiles',
  round_duration_buckets: 'events',
  form_origin: 'events',
  form_templates: 'workspaces',
  form_template_types: 'workspaces',
})

const METRIC_UNITS = Object.freeze({
  signature_type: 'signatures',
  device: 'signatures',
  device_in_form: 'in-form signatures',
  device_signing_round: 'signing-round signatures',
  weekday: 'signatures',
  hour: 'signatures',
  invite_to_sign: 'signing-round signatures',
  invite_to_sign_buckets: 'signing-round signatures',
  open_to_sign: 'signing-round signatures',
  signature_input: 'signing-round signatures',
  round_duration: 'completed signing rounds',
  round_duration_buckets: 'completed signing rounds',
  form_origin: 'forms',
  form_templates: 'workspaces',
  form_template_types: 'workspaces',
})

const CELL_KEYS = Object.freeze({
  signature_type: ['in_form', 'signing_round'],
  device: DEVICES,
  device_in_form: DEVICES,
  device_signing_round: DEVICES,
  weekday: ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'],
  hour: HOURS,
  invite_to_sign_buckets: [...DURATION_BUCKETS, 'unknown'],
  signature_input: ['drawn', 'typed', 'unknown'],
  round_duration_buckets: DURATION_BUCKETS,
  form_origin: ['template', 'other'],
})

const validCellKey = (metric, key) => {
  if (typeof key !== 'string') return false
  if (metric === 'form_templates') return key.length <= 160 && TEMPLATE_SLUG.test(key)
  if (metric === 'form_template_types') return key.length <= 80 && TEMPLATE_TYPE.test(key)
  return CELL_KEYS[metric]?.includes(key) ?? false
}

export const SUPPRESSION_REASONS = Object.freeze(['min_workspaces', 'min_events', 'dominance', 'complementary', 'linked', 'no_data'])

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/
const ISO_INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

const isPlainObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)
const isCount = (value) => Number.isInteger(value) && value >= 0
const isShare = (value) => typeof value === 'number' && value >= 0 && value <= 1

const validDay = (value) => {
  if (typeof value !== 'string' || !ISO_DAY.test(value)) return false
  const date = new Date(`${value}T00:00:00Z`)
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value
}

// Keys outside an object's allowlist, as paths: a dataset with any is refused.
function unexpectedKeys (value, allowed, path) {
  return isPlainObject(value)
    ? Object.keys(value).filter((key) => !allowed.includes(key)).map((key) => `${path}.${key}`)
    : []
}

function metricProblems (name, metric, rules) {
  const kind = SIGNING_REPORT_METRICS[name]
  const at = `metrics.${name}`
  if (!isPlainObject(metric) || !['published', 'suppressed'].includes(metric.status)) {
    return [`${at}: status must be "published" or "suppressed"`]
  }
  const problems = []
  if (metric.unit !== METRIC_UNITS[name]) problems.push(`${at}: unit must be "${METRIC_UNITS[name]}"`)

  if (metric.status === 'suppressed') {
    problems.push(...unexpectedKeys(metric, ['unit', 'status', 'reason', 'n', 'workspaces'], at).map((path) => `${path}: a suppressed metric carries no figures`))
    if (!SUPPRESSION_REASONS.includes(metric.reason)) problems.push(`${at}: unknown suppression reason`)
    for (const key of ['n', 'workspaces']) {
      if (key in metric && !(isCount(metric[key]) && metric[key] >= (key === 'n' ? rules.min_events : rules.min_workspaces))) {
        problems.push(`${at}: a suppressed metric's ${key} is published only above the floors`)
      }
    }
    return problems
  }

  if (!isCount(metric.workspaces) || metric.workspaces < rules.min_workspaces) {
    problems.push(`${at}: fewer than ${rules.min_workspaces} workspaces behind a published metric`)
  }
  if (kind === 'quartiles') {
    problems.push(...unexpectedKeys(metric, ['unit', 'status', 'n', 'workspaces', 'minutes'], at).map((path) => `${path} is not part of the schema`))
    if (!isCount(metric.n) || metric.n < rules.min_events) problems.push(`${at}: fewer than ${rules.min_events} observations`)
    const minutes = metric.minutes
    problems.push(...unexpectedKeys(minutes, ['p25', 'median', 'p75'], `${at}.minutes`).map((path) => `${path} is not part of the schema`))
    if (!isPlainObject(minutes) || !['p25', 'median', 'p75'].every((key) => typeof minutes[key] === 'number' && minutes[key] >= 0)
      || !(minutes.p25 <= minutes.median && minutes.median <= minutes.p75)) {
      problems.push(`${at}: quartiles must be p25 <= median <= p75 minutes`)
    }
    return problems
  }

  const allowed = kind === 'workspaces'
    ? ['unit', 'status', 'overlapping', 'workspaces', 'cells']
    : ['unit', 'status', 'n', 'workspaces', 'cells', 'remainder']
  problems.push(...unexpectedKeys(metric, allowed, at).map((path) => `${path} is not part of the schema`))
  if (kind === 'workspaces' && metric.overlapping !== true) problems.push(`${at}: an overlapping table says so`)
  if (!Array.isArray(metric.cells) || metric.cells.length === 0) return [...problems, `${at}: a published metric needs cells`]

  const seen = new Set()
  for (const cell of metric.cells) {
    const cellKeys = kind === 'workspaces' ? ['key', 'workspaces', 'share'] : ['key', 'n', 'workspaces', 'share']
    if (!isPlainObject(cell) || !validCellKey(name, cell.key) || !isShare(cell.share) || seen.has(cell.key)) {
      problems.push(`${at}: every cell needs a known, unique key and a share between 0 and 1`)
      continue
    }
    seen.add(cell.key)
    problems.push(...unexpectedKeys(cell, cellKeys, `${at}.${cell.key}`).map((path) => `${path} is not part of the schema`))
    if (kind === 'workspaces') {
      if (!isCount(cell.workspaces) || cell.workspaces < rules.min_workspaces) problems.push(`${at}.${cell.key}: under ${rules.min_workspaces} workspaces`)
    } else if (!isCount(cell.n) || !isCount(cell.workspaces)) {
      problems.push(`${at}.${cell.key}: counts must be whole numbers`)
    } else if (cell.n === 0 ? cell.workspaces !== 0 : (cell.n < rules.min_events || cell.workspaces < rules.min_workspaces)) {
      problems.push(`${at}.${cell.key}: under ${rules.min_events} events or ${rules.min_workspaces} workspaces`)
    }
  }
  if (kind === 'events') {
    if (!isCount(metric.n) || metric.n < rules.min_events) problems.push(`${at}: fewer than ${rules.min_events} events`)
    const remainder = metric.remainder
    if (remainder !== undefined) {
      problems.push(...unexpectedKeys(remainder, ['keys', 'n', 'workspaces', 'share'], `${at}.remainder`).map((path) => `${path} is not part of the schema`))
      if (!isPlainObject(remainder) || !isCount(remainder.n) || remainder.n < rules.min_events
        || !isCount(remainder.workspaces) || remainder.workspaces < rules.min_workspaces || !isShare(remainder.share)) {
        problems.push(`${at}: a published remainder needs ${rules.min_events} events and ${rules.min_workspaces} workspaces`)
      }
      if (!Array.isArray(remainder?.keys) || remainder.keys.length === 0
        || remainder.keys.some((key) => !validCellKey(name, key) || seen.has(key))) {
        problems.push(`${at}: the remainder lists known cells that are not published`)
      }
    }
    const counted = metric.cells.reduce((sum, cell) => sum + (cell.n || 0), 0) + (remainder?.n || 0)
    if (counted !== metric.n) problems.push(`${at}: cells and remainder must add up to n`)
  }
  return problems
}

function suppressedProblems (entries) {
  if (!Array.isArray(entries)) return ['suppressed must list the suppressed cells']
  const problems = []
  entries.forEach((entry, index) => {
    const at = `suppressed[${index}]`
    problems.push(...unexpectedKeys(entry, ['metric', 'key', 'reason', 'cells'], at).map((path) => `${path} is not part of the schema`))
    if (!isPlainObject(entry) || !Object.hasOwn(SIGNING_REPORT_METRICS, entry.metric) || !SUPPRESSION_REASONS.includes(entry.reason)) {
      problems.push(`${at}: a known metric and reason`)
      return
    }
    const tally = SIGNING_REPORT_METRICS[entry.metric] === 'workspaces'
    // Hidden templates are counted, never named.
    const keyOk = entry.key === '*' || (tally ? entry.key === 'other' : CELL_KEYS[entry.metric]?.includes(entry.key))
    if (!keyOk) problems.push(`${at}: the key must be a fixed cell, "*" or, for templates, "other"`)
    if ('cells' in entry && !(tally && Number.isInteger(entry.cells) && entry.cells > 0)) problems.push(`${at}: only a template table counts hidden cells`)
  })
  return problems
}

/**
 * Why a dataset may not be published, as a list; empty when it may.
 */
export function signingReportDatasetProblems (dataset) {
  if (!isPlainObject(dataset)) return ['the dataset is not an object']
  const problems = unexpectedKeys(dataset, ['schema', 'slug', 'generated_at', 'generator', 'environment', 'database', 'period', 'cohort_rules', 'metrics', 'suppressed'], '$')
    .map((path) => `${path} is not part of the schema`)
  if (dataset.schema !== SIGNING_REPORT_SCHEMA) problems.push(`schema must be ${SIGNING_REPORT_SCHEMA}`)
  if (typeof dataset.slug !== 'string' || dataset.slug.length > 60 || !SLUG.test(dataset.slug)) problems.push('slug must be lowercase words joined by hyphens')
  if (dataset.environment !== 'production') problems.push('only a dataset produced in production is published')

  problems.push(...unexpectedKeys(dataset.generator, ['command', 'version'], '$.generator').map((path) => `${path} is not part of the schema`))
  if (dataset.generator?.command !== SIGNING_REPORT_COMMAND || dataset.generator?.version !== 1) problems.push(`the dataset must come from ${SIGNING_REPORT_COMMAND}, version 1`)
  problems.push(...unexpectedKeys(dataset.database, ['driver', 'read_only', 'isolation'], '$.database').map((path) => `${path} is not part of the schema`))
  if (dataset.database?.read_only !== true || dataset.database?.driver !== 'pgsql' || dataset.database?.isolation !== 'repeatable read') {
    problems.push('the dataset must come from a read-only PostgreSQL snapshot')
  }

  const period = dataset.period
  problems.push(...unexpectedKeys(period, ['from', 'to_exclusive', 'timezone'], '$.period').map((path) => `${path} is not part of the schema`))
  const periodValid = isPlainObject(period) && validDay(period.from) && validDay(period.to_exclusive)
    && period.from < period.to_exclusive && period.timezone === REPORT_TIMEZONE
  if (!periodValid) problems.push('period needs from < to_exclusive, both YYYY-MM-DD, in Asia/Jerusalem')
  // The period ends at midnight in Israel, never earlier than 21:00 UTC the day before.
  const generatedAt = typeof dataset.generated_at === 'string' && ISO_INSTANT.test(dataset.generated_at) ? new Date(dataset.generated_at) : null
  if (!generatedAt || Number.isNaN(generatedAt.getTime())
    || (periodValid && generatedAt < new Date(`${period.to_exclusive}T00:00:00+03:00`))) {
    problems.push('generated_at must be a timestamp after the period ended')
  }

  const rules = dataset.cohort_rules
  problems.push(...unexpectedKeys(rules, ['min_workspaces', 'min_events', 'max_workspace_share'], '$.cohort_rules').map((path) => `${path} is not part of the schema`))
  if (!isPlainObject(rules) || !(Number.isInteger(rules.min_workspaces) && rules.min_workspaces >= COHORT_FLOORS.minWorkspaces)
    || !(Number.isInteger(rules.min_events) && rules.min_events >= COHORT_FLOORS.minEvents)
    || !(typeof rules.max_workspace_share === 'number' && rules.max_workspace_share > 0 && rules.max_workspace_share <= COHORT_FLOORS.maxWorkspaceShare)) {
    problems.push(`cohort rules must be at least ${COHORT_FLOORS.minWorkspaces} workspaces and ${COHORT_FLOORS.minEvents} events, at most ${COHORT_FLOORS.maxWorkspaceShare} from one workspace`)
    return problems
  }

  if (!isPlainObject(dataset.metrics)) return [...problems, 'metrics are missing']
  for (const name of Object.keys(SIGNING_REPORT_METRICS)) {
    problems.push(...metricProblems(name, dataset.metrics[name], rules))
  }
  for (const name of Object.keys(dataset.metrics)) {
    if (!Object.hasOwn(SIGNING_REPORT_METRICS, name)) problems.push(`metrics.${name} is not a known metric`)
  }
  if (dataset.metrics.signature_type?.status !== 'published') {
    problems.push('nothing to report: the number of signatures itself is suppressed')
  }
  // The two device-by-type tables add up to the device table: either one next
  // to it gives away what the other hides, so they are published only together
  // and only complete (or next to a table with no signatures at all).
  const deviceHalves = [dataset.metrics.device_in_form, dataset.metrics.device_signing_round]
  const completeHalf = (metric) => (metric?.status === 'published' && metric.remainder === undefined) || metric?.reason === 'no_data'
  if (deviceHalves.some((metric) => metric?.status === 'published') && !deviceHalves.every(completeHalf)) {
    problems.push('metrics.device_in_form and metrics.device_signing_round: published only together and with no hidden cell')
  }
  problems.push(...suppressedProblems(dataset.suppressed))
  return problems
}

export const isPublishableSigningReport = (dataset) => signingReportDatasetProblems(dataset).length === 0

const SHA256 = /^[0-9a-f]{64}$/

/**
 * Why a registry entry (data/reports/index.js) may not be published, as a
 * list; empty when it may. Its dataset must pass, and the entry must carry
 * Tomer's approval of this data release, bound to the dataset's bytes by
 * their SHA-256, the privacy basis decided for it, and its provenance.
 */
export function reportEntryProblems (report) {
  if (!isPlainObject(report)) return ['the report entry is not an object']
  const problems = signingReportDatasetProblems(report.dataset)
  if (!validDay(report.publishedAt) || (isPlainObject(report.dataset) && typeof report.dataset.generated_at === 'string'
    && report.publishedAt < report.dataset.generated_at.slice(0, 10))) {
    problems.push('publishedAt is a day on or after the data was read')
  }
  const approval = report.dataApproval
  if (!isPlainObject(approval) || approval.approvedBy !== 'Tomer Gal (CTO)' || !validDay(approval.date)
    || typeof approval.scope !== 'string' || approval.scope.trim().length < 10 || !SHA256.test(approval.sha256 ?? '')) {
    problems.push('dataApproval needs Tomer Gal (CTO), the date, the scope and the approved file\'s sha256')
  }
  if (typeof report.privacyBasis !== 'string' || !/[\u0590-\u05FF]/.test(report.privacyBasis)) {
    problems.push('privacyBasis is the decided basis, in Hebrew')
  }
  const provenance = report.provenance
  if (!isPlainObject(provenance) || provenance.author !== 'tomer-gal' || !Array.isArray(provenance.capabilities)
    || typeof provenance.approvedBy !== 'string' || !(provenance.lastVerified === null || validDay(provenance.lastVerified))) {
    problems.push('provenance needs capabilities, lastVerified, author and approvedBy')
  }
  return problems
}

// --- Words for the page -----------------------------------------------------

export const DEVICE_LABELS = Object.freeze({
  mobile: 'טלפון נייד',
  desktop: 'מחשב',
  other: 'מכשיר אחר (טלוויזיה, שעון, קונסולה)',
  unknown: 'לא ידוע (מזהה הדפדפן לא נשמר או לא זוהה)',
})

export const WEEKDAY_LABELS = Object.freeze({
  sun: 'ראשון',
  mon: 'שני',
  tue: 'שלישי',
  wed: 'רביעי',
  thu: 'חמישי',
  fri: 'שישי',
  sat: 'שבת',
})

export const DURATION_BUCKET_LABELS = Object.freeze({
  under_1h: 'פחות משעה',
  '1h_to_24h': 'בין שעה ליממה',
  '1d_to_7d': 'בין יממה לשבוע',
  over_7d: 'יותר משבוע',
  unknown: 'לא ידוע (לא נשמר מועד ההזמנה)',
})

export const SIGNATURE_TYPE_LABELS = Object.freeze({
  in_form: 'חתימה בתוך טופס',
  signing_round: 'חתימה בסבב חתימות',
})

export const SIGNATURE_INPUT_LABELS = Object.freeze({
  drawn: 'ציור החתימה',
  typed: 'הקלדת השם',
  unknown: 'לא ידוע',
})

// "other" is everything else the creation recorded: a blank form, or a
// template that is not one of Formy's public ones.
export const FORM_ORIGIN_LABELS = Object.freeze({
  template: 'התחילו מתבנית ציבורית של Formy',
  other: 'לא התחילו מתבנית ציבורית של Formy',
})

// The floors themselves are stated in the methodology, from the dataset.
export const SUPPRESSION_REASON_LABELS = Object.freeze({
  min_workspaces: 'מעט מדי סביבות עבודה',
  min_events: 'מעט מדי אירועים',
  dominance: 'סביבת עבודה אחת תרמה חלק גדול מדי',
  complementary: 'הוסתר כדי שאי אפשר יהיה לחשב תא קטן בחיסור',
  linked: 'הוסתר יחד עם הטבלה המשלימה לו, כדי שאי אפשר יהיה לחשב תא קטן בחיסור',
  no_data: 'אין נתונים',
})

export const hourLabel = (key) => `${key}:00`

const numberFormat = new Intl.NumberFormat('he-IL')
export const formatCount = (value) => numberFormat.format(value)

// One decimal place, as the dataset rounds shares to 0.1%.
export const formatShare = (share) => `${(Math.round(share * 1000) / 10).toLocaleString('he-IL', { maximumFractionDigits: 1 })}%`

export function formatMinutes (minutes) {
  if (minutes < 60) return `${Math.round(minutes)} דקות`
  const hours = minutes / 60
  if (hours < 48) return `${hours.toLocaleString('he-IL', { maximumFractionDigits: 1 })} שעות`
  return `${(hours / 24).toLocaleString('he-IL', { maximumFractionDigits: 1 })} ימים`
}

const dayFormat = new Intl.DateTimeFormat('he-IL', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
export const formatDay = (isoDay) => dayFormat.format(new Date(`${isoDay}T00:00:00Z`))

// The last day the period covers: the day before `to_exclusive`.
export function lastDayOf (period) {
  const end = new Date(`${period.to_exclusive}T00:00:00Z`)
  end.setUTCDate(end.getUTCDate() - 1)
  return end.toISOString().slice(0, 10)
}

export const periodLabel = (period) => `${formatDay(period.from)} עד ${formatDay(lastDayOf(period))}`

// "שנת 2026" for a calendar year, otherwise the first and last day.
export function reportPeriodText (period) {
  const { from, to_exclusive: toExclusive } = period
  const calendarYear = from.endsWith('-01-01') && toExclusive.endsWith('-01-01')
    && Number(toExclusive.slice(0, 4)) === Number(from.slice(0, 4)) + 1
  return calendarYear ? `שנת ${from.slice(0, 4)}` : periodLabel(period)
}

// The page's breadcrumb, and its line in the HTML sitemap.
export const reportShortTitle = (dataset) => `דוח חתימות: ${reportPeriodText(dataset.period)}`

export const reportPath = (slug) => `/reports/${slug}`
