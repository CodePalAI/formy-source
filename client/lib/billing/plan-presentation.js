/**
 * Presentation helpers for the subscription management screen.
 *
 * Kept as pure functions (no Vue, no network) so the numbers a customer reads
 * before confirming a plan change can be unit-tested on their own. Everything
 * here consumes the normalized tier shape produced by `usePlanMatrix()` —
 * `forms` / `signedLimit` / `storageMb` / `teamSeats` with `null` meaning
 * unlimited — and the workspace usage rows returned by the billing overview.
 */

import { ltr } from '../bidi.js'
import { parseCalendarDate, parseTimestamp } from '../timestamps.js'

export const PLAN_TIER_LABELS = {
  free: 'חינמי',
  lite: 'לייט',
  basic: 'בייסיק',
  pro: 'פרו',
  enterprise: 'ללא הגבלה',
}

export const PLAN_TIER_TAGLINES = {
  free: 'להתחלה ולטפסים בודדים',
  lite: 'לעצמאים וטפסים יומיומיים',
  basic: 'לעסקים שצומחים',
  pro: 'לצוותים שרוצים הכול',
  enterprise: 'לארגונים עם דרישות מותאמות',
}

/**
 * Paid capabilities, in the order a customer cares about losing them. Only
 * features with a customer-facing meaning are listed: a gate we cannot explain
 * in one line is worse than no line at all. A plan feature missing here is
 * never shown (planUpgradeGains and planDowngradeImpact iterate this map), so
 * a capability that is not offered yet stays out of the plan-change dialog:
 * `fireberry_integration` is left out until Formy for Fireberry launches
 * (docs/fireberry-integration-runbook.md, "Turn it on in production").
 */
export const PLAN_FEATURE_LABELS = {
  ai_generation: 'יצירת טפסים עם AI',
  file_upload: 'העלאת קבצים בטופס',
  secret_input: 'שדות מוסתרים ומאובטחים',
  seo_meta: 'הגדרות SEO לטופס',
  redirect_url: 'הפניה לכתובת אחרי שליחה',
  remove_branding: 'הסרת המיתוג של Formy',
  email_appearance: 'עיצוב הודעות המייל',
  email_advanced_recipients: 'נמענים מתקדמים במייל',
  database_fields_update: 'עדכון תשובות קיימות',
  generated_ids: 'מזהים אוטומטיים לתגובות',
  partial_submissions: 'שמירת תשובות חלקיות',
  editable_submissions: 'עריכת תגובות אחרי שליחה',
  ip_tracking: 'תיעוד כתובת IP של הממלא',
  analytics: 'אנליטיקה מלאה',
  pro_integrations: 'חיבורים ל-Slack, Discord וטלגרם',
  drive_folder_routing: 'מיון קבצים לתיקיות Drive לפי תשובות',
  repeatable_groups: 'קבוצות שדות חוזרות',
  bulk_send: 'שליחה מרוכזת לאנשי קשר',
  morning_integration: 'חיבור לחשבונית ירוקה (Morning)',
  signing_flows: 'סבב חתימות',
  custom_code: 'קוד מותאם אישית',
  custom_css: 'עיצוב CSS מותאם',
  custom_smtp: 'שליחת מיילים משרת משלכם',
  team_invites: 'הזמנת חברי צוות',
  priority_support: 'תמיכה מועדפת',
}

export function planLabel(tier) {
  return PLAN_TIER_LABELS[tier] || tier || ''
}

export function planTagline(tier) {
  return PLAN_TIER_TAGLINES[tier] || ''
}

export function formatNumber(value) {
  return new Intl.NumberFormat('he-IL').format(Number(value) || 0)
}

export function formatBytes(value) {
  const bytes = Number(value) || 0
  const format = (amount) => new Intl.NumberFormat('he-IL', { maximumFractionDigits: 1 }).format(amount)

  // The result is isolated because a size is an LTR expression living in an
  // RTL page. The space between the number and the unit is a bidi *neutral*,
  // so without an isolate the algorithm splits the pair and lays the parts out
  // right-to-left: `0 B מתוך 5 GB` reaches the screen as `GB 5 מתוך B 0`.
  // Isolating keeps each size an LTR island while the sentence stays RTL.
  if (bytes >= 1_000_000_000) return ltr(`${format(bytes / 1_000_000_000)} GB`)
  if (bytes >= 1_000_000) return ltr(`${format(bytes / 1_000_000)} MB`)
  if (bytes >= 1_000) return ltr(`${format(bytes / 1_000)} KB`)
  return ltr(`${formatNumber(bytes)} B`)
}

export function formatDate(value) {
  if (!value) return null

  const date = parseCalendarDate(value) || parseTimestamp(value)
  if (!date) return null

  return new Intl.DateTimeFormat('he-IL', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(date)
}

/**
 * The day a quota resets, as a Hebrew reader says it: "2 בנובמבר", with the
 * year only when it is not the current one. Pinned to Israel time so a reset
 * at 00:00 UTC never reads as the previous evening's date.
 */
export function formatRenewalDay(value, now = new Date()) {
  const date = parseTimestamp(value)
  if (!date) return null

  const timeZone = 'Asia/Jerusalem'
  const yearOf = (d) => new Intl.DateTimeFormat('en', { timeZone, year: 'numeric' }).format(d)
  const options = { timeZone, day: 'numeric', month: 'long' }
  if (yearOf(date) !== yearOf(now)) options.year = 'numeric'

  return new Intl.DateTimeFormat('he-IL', options).format(date)
}

/**
 * Paddle amounts arrive as integer minor units (agorot). Formatting them as
 * major units is the single place that conversion happens on this screen.
 */
export function formatMinorAmount(minorAmount, currency = 'ILS') {
  const normalizedCurrency = /^[A-Z]{3}$/.test(currency || '') ? currency : 'ILS'
  const formatter = new Intl.NumberFormat('he-IL', {
    style: 'currency',
    currency: normalizedCurrency,
  })
  const fractionDigits = formatter.resolvedOptions().maximumFractionDigits

  return formatter.format((Number(minorAmount) || 0) / (10 ** fractionDigits))
}

/** Percentage saved by paying yearly, rounded down so we never over-promise. */
export function yearlySavingsPercent(tier) {
  const monthly = Number(tier?.monthly)
  const yearly = Number(tier?.yearly)
  if (!Number.isFinite(monthly) || !Number.isFinite(yearly) || monthly <= 0) return 0

  return Math.max(0, Math.floor(((monthly - yearly) / monthly) * 100))
}

const limitText = (value, formatter = formatNumber) => (
  value === null || value === undefined ? 'ללא הגבלה' : formatter(value)
)

/**
 * The signed-document allowance for a whole billing period.
 *
 * `signedLimit` is declared per month. A `period` window means an annual
 * subscription pools twelve months of it, and usage is counted over the same
 * window — so comparing a year's usage against the monthly number would warn
 * a customer about a limit twelve times smaller than the one enforced.
 */
export function signedAllowance(tier, interval = 'monthly') {
  if (!tier || tier.signedLimit === null || tier.signedLimit === undefined) return null

  const pools = interval === 'yearly' && tier.signedWindow === 'period'
  return tier.signedLimit * (pools ? 12 : 1)
}

const signedLabel = (tier, interval = 'monthly') => (
  interval === 'yearly' && tier?.signedWindow === 'period'
    ? 'מסמכים חתומים בשנה'
    : 'מסמכים חתומים בחודש'
)

/** The three-to-four numbers that actually decide a plan, for the plan cards. */
export function planHighlights(tier, interval = 'monthly') {
  if (!tier) return []

  return [
    {
      key: 'signed',
      label: signedLabel(tier, interval),
      value: limitText(signedAllowance(tier, interval)),
    },
    { key: 'forms', label: 'טפסים מפורסמים', value: limitText(tier.forms) },
    { key: 'seats', label: 'חברים כלולים', value: limitText(tier.includedSeats) },
    {
      key: 'storage',
      label: 'אחסון',
      value: tier.storageMb === null ? 'ללא הגבלה' : formatBytes(tier.storageMb * 1_000_000),
    },
    {
      key: 'upload',
      label: 'גודל קובץ מרבי',
      value: tier.uploadMb === null ? 'ללא הגבלה' : formatBytes(tier.uploadMb * 1_000_000),
    },
  ]
}

const exceedsLimit = (used, limit) => limit !== null && limit !== undefined && Number(used) > Number(limit)

/**
 * What a customer would actually lose by moving to `toTier`.
 *
 * Quota warnings are computed against real usage, because "you have 7
 * published forms and Lite allows 5" is the only version of this warning that
 * is worth reading. Feature warnings list capabilities the current tier has and
 * the target one does not.
 *
 * Forms, storage and seats are per-workspace and are reported per workspace.
 * Signed documents pool across the whole billing account, so that warning is
 * raised once from `account` — attaching it to a workspace would imply each
 * workspace carries its own allowance.
 *
 * @returns {{quotas: Array<{key: string, message: string}>, features: string[]}}
 */
export function planDowngradeImpact({ fromTier, toTier, workspaces = [], account = null, interval = 'monthly' }) {
  const quotas = []
  const seen = new Set()

  if (!toTier) return { quotas, features: [] }

  const push = (id, message) => {
    if (seen.has(id)) return
    seen.add(id)
    quotas.push({ key: id, message })
  }

  const targetSigned = signedAllowance(toTier, interval)
  const signedUsed = account?.signed_submissions?.used
  if (exceedsLimit(signedUsed, targetSigned)) {
    const window = interval === 'yearly' && toTier.signedWindow === 'period' ? 'בשנה' : 'בחודש'
    push('account:signed', `${formatNumber(signedUsed)} מסמכים חתומים בתקופת החיוב הנוכחית, ובמסלול ${planLabel(toTier.key)} המכסה היא ${formatNumber(targetSigned)} ${window}. לא תוכלו לחתום על מסמכים נוספים עד שהמכסה תתחדש.`)
  }

  const aiUsed = account?.ai_generations?.used
  if (exceedsLimit(aiUsed, toTier.aiGenerations)) {
    push('account:ai', `${formatNumber(aiUsed)} בקשות AI החודש, ובמסלול ${planLabel(toTier.key)} המכסה היא ${formatNumber(toTier.aiGenerations)} בחודש. לא תוכלו לשלוח בקשות AI נוספות עד תחילת החודש הבא.`)
  }

  // Seats are what the plan bundles, not a hard cap: extra ones are billable.
  // The warning is therefore about cost, not about losing access.
  //
  // Seats are counted and billed across the whole account, so this belongs
  // here rather than inside the per-workspace loop: a member count from a
  // single workspace can sit under the bundle while the account as a whole
  // is over it, which is exactly the case that costs money.
  const targetSeats = toTier.includedSeats ?? toTier.teamSeats
  const membersUsed = account?.members?.used
  if (exceedsLimit(membersUsed, targetSeats)) {
    const consequence = toTier.features?.team_invites === true
      ? 'על כל חבר נוסף מעבר לכך יתווסף חיוב חודשי.'
      : 'הזמנת חברים נוספים אינה כלולה במסלול הזה.'
    push('account:members', `${formatNumber(membersUsed)} חברים בחשבון, ובמסלול ${planLabel(toTier.key)} כלולים ${formatNumber(targetSeats)}. ${consequence}`)
  }

  workspaces.forEach((workspace) => {
    const metrics = workspace?.metrics || {}
    const scope = workspaces.length > 1 ? `"${workspace.name}": ` : ''
    const pushWorkspace = (key, message) => push(`${workspace?.id ?? ''}:${key}`, message)

    if (exceedsLimit(metrics.active_forms?.used, toTier.forms)) {
      pushWorkspace('forms', `${scope}${formatNumber(metrics.active_forms.used)} טפסים מפורסמים, ובמסלול ${planLabel(toTier.key)} אפשר ${formatNumber(toTier.forms)}. הטפסים שכבר מפורסמים ימשיכו לפעול ולאסוף תגובות, אבל לא תוכלו לפרסם טופס נוסף עד שתחזרו למכסה.`)
    }

    const storageLimitBytes = toTier.storageMb === null ? null : toTier.storageMb * 1_000_000
    if (exceedsLimit(metrics.storage?.used, storageLimitBytes)) {
      pushWorkspace('storage', `${scope}בשימוש ${formatBytes(metrics.storage.used)} אחסון, ובמסלול ${planLabel(toTier.key)} יש ${formatBytes(storageLimitBytes)}. לא תוכלו להעלות קבצים חדשים עד שתפנו מקום.`)
    }
  })

  const fromFeatures = fromTier?.features || {}
  const toFeatures = toTier?.features || {}
  const features = Object.keys(PLAN_FEATURE_LABELS)
    .filter((key) => fromFeatures[key] === true && toFeatures[key] !== true)
    .map((key) => PLAN_FEATURE_LABELS[key])

  return { quotas, features }
}

/** `null` (unlimited) beats any number; otherwise a bigger allowance wins. */
const raisesLimit = (from, to) => {
  if (to === null || to === undefined) return from !== null && from !== undefined
  if (from === null || from === undefined) return false

  return Number(to) > Number(from)
}

// Hebrew puts a number before the noun ("50 טפסים") but an unlimited allowance
// after it ("טפסים ללא הגבלה"), so the order is not a formatting detail.
const quotaGain = (label, limit, formatter) => (
  limit === null || limit === undefined ? `${label} ללא הגבלה` : `${formatter(limit)} ${label}`
)

/**
 * What the target tier adds over the current one: the bigger allowances first,
 * because more forms and more storage are usually the reason someone upgrades,
 * and then the capabilities that unlock.
 */
export function planUpgradeGains({ fromTier, toTier, interval = 'monthly' }) {
  if (!toTier) return []

  const quotas = []
  const fromSigned = signedAllowance(fromTier, interval)
  const toSigned = signedAllowance(toTier, interval)
  if (raisesLimit(fromSigned, toSigned)) {
    quotas.push(quotaGain(signedLabel(toTier, interval), toSigned, formatNumber))
  }
  if (raisesLimit(fromTier?.forms, toTier.forms)) {
    quotas.push(quotaGain('טפסים מפורסמים', toTier.forms, formatNumber))
  }
  if (raisesLimit(fromTier?.aiGenerations, toTier.aiGenerations)) {
    quotas.push(quotaGain('בקשות AI בחודש', toTier.aiGenerations, formatNumber))
  }
  if (raisesLimit(fromTier?.includedSeats, toTier.includedSeats)) {
    quotas.push(quotaGain('חברים כלולים', toTier.includedSeats, formatNumber))
  }
  if (raisesLimit(fromTier?.storageMb, toTier.storageMb)) {
    quotas.push(quotaGain('אחסון', toTier.storageMb, (mb) => formatBytes(mb * 1_000_000)))
  }
  if (raisesLimit(fromTier?.uploadMb, toTier.uploadMb)) {
    quotas.push(toTier.uploadMb === null
      ? 'קבצים בכל גודל'
      : `קבצים עד ${formatBytes(toTier.uploadMb * 1_000_000)}`)
  }

  const fromFeatures = fromTier?.features || {}
  const toFeatures = toTier.features || {}
  const features = Object.keys(PLAN_FEATURE_LABELS)
    .filter((key) => toFeatures[key] === true && fromFeatures[key] !== true)
    .map((key) => PLAN_FEATURE_LABELS[key])

  return [...quotas, ...features]
}
