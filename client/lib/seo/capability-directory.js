/**
 * @fileoverview Pure resolvers behind the /features capability directory.
 *
 * The rows live in `data/seo/capability-directory.js`. This module turns them
 * into what the page shows: each row's availability (from the live plan matrix
 * and deployment switches), its plan details, and the owner page it links to.
 * No Vue and no network, so `test/unit/capability-directory.test.ts` and
 * `scripts/seo/internal-link-audit.mjs` resolve exactly what the page renders.
 */

import { FALLBACK_PLAN_MATRIX } from '../billing/plan-matrix.js'
import { PLAN_TIER_LABELS } from '../billing/plan-presentation.js'
import { deploymentEnabled } from './deployment-switches.js'
import { INDEXABLE_STATIC_MARKETING_PATHS, NOINDEXED_MARKETING_PATHS, PUBLISHED_INTEGRATION_PATHS } from './indexability-contract.js'
import {
  CAPABILITY_DIRECTORY_AUTHOR,
  CAPABILITY_JOBS,
  CAPABILITY_LIMITS,
  CAPABILITY_ROWS,
  OWNER_LABELS,
  OWNER_PAGES_ON_HOLD,
  TRIAL_WITHHELD_FEATURES,
} from '../../data/seo/capability-directory.js'

/**
 * Static marketing paths that count as live owner pages. A feature page kept
 * live with "noindex, follow" (custom-domain and payment-forms since 26 Nov
 * 2026) is still an owner the directory links.
 */
export const LIVE_STATIC_OWNER_PATHS = Object.freeze(new Set([
  ...INDEXABLE_STATIC_MARKETING_PATHS,
  ...PUBLISHED_INTEGRATION_PATHS,
  ...NOINDEXED_MARKETING_PATHS.filter((path) => path.startsWith('/features/')),
]))

/**
 * Catalogue-driven families. Their pages are rendered from data files far too
 * large to ship to this page, so the unit test checks every such owner against
 * its catalogue instead, and the page trusts the result.
 */
export const CATALOGUE_OWNER_PREFIXES = Object.freeze(['/solutions/', '/videos/', '/blog/', '/templates/'])

const TIER_SUFFIX = Object.freeze({
  free: 'בכל המסלולים',
  enterprise: 'במסלול ללא הגבלה',
})

export const AVAILABILITY_LABELS = Object.freeze({
  unavailable: 'לא זמין כרגע',
  pilot: 'פיילוט לארגונים, בתיאום',
  // `on-request`: a plan includes it, but access is handled outside self-serve.
  onRequest: 'בתיאום מראש',
  trial: 'לא בתקופת ניסיון',
})

/** "בכל המסלולים", "לייט ומעלה", ... for the lowest tier that includes something. */
export function tierAvailabilityLabel(tier) {
  if (TIER_SUFFIX[tier]) return TIER_SUFFIX[tier]
  return `${PLAN_TIER_LABELS[tier] || tier} ומעלה`
}

const tierOrderOf = (matrix) => matrix?.tier_order || FALLBACK_PLAN_MATRIX.tier_order
const tiersOf = (matrix) => matrix?.tiers || FALLBACK_PLAN_MATRIX.tiers

// `readFlag` and `deploymentEnabled` live in deployment-switches.js, which
// imports only data, so the page-provenance drift report can use them in plain
// Node; they are re-exported here for the directory's existing callers.
export { deploymentEnabled, readFlag } from './deployment-switches.js'

/** The lowest tier whose plan includes a feature, or whose limit is above zero. */
export function minimumTierForGate(gate, matrix = FALLBACK_PLAN_MATRIX) {
  const tiers = tiersOf(matrix)
  return tierOrderOf(matrix).find((tier) => {
    if (gate.feature) return tiers[tier]?.features?.[gate.feature] === true
    if (gate.limit) {
      const limits = tiers[tier]?.limits || {}
      if (!Object.prototype.hasOwnProperty.call(limits, gate.limit)) return false
      const value = limits[gate.limit]
      return value === null || Number(value) > 0
    }
    return false
  }) ?? null
}

const higherTier = (a, b, matrix) => {
  const order = tierOrderOf(matrix)
  return order.indexOf(b) > order.indexOf(a) ? b : a
}

const formatCount = (value) => Number(value).toLocaleString('en-US')

const formatBytes = (bytes) => {
  const mb = Math.round(Number(bytes) / 1_000_000)
  return mb >= 1000 && mb % 1000 === 0 ? `${formatCount(mb / 1000)}GB` : `${formatCount(mb)}MB`
}

// `cap` is a ceiling the product enforces whatever the plan says: a plan with
// no limit of its own still stops there, so it reads "עד 20", not "בלי מכסה".
// A monthly allowance with no limit reads "בלי מכסה חודשית": under a contract,
// AI requests and messages draw on one yearly pool (EnterpriseContract's
// POOLED_METRICS), so "no quota" would say more than the plan gives.
const formatLimit = (value, unit, cap = null, unlimited = 'בלי מכסה') => {
  if (value === null) return Number(cap) > 0 ? `עד ${formatCount(cap)}` : unlimited
  return unit === 'bytes' ? formatBytes(value) : formatCount(value)
}

/**
 * A plan limit as one readable line, merging neighbouring tiers that share a
 * value: "חינמי: 3 · לייט: 5 · בייסיק: 10 · פרו ומעלה: עד 20". Tiers with a
 * zero, and tiers below `fromTier`, are left out; a limit no tier publishes
 * renders nothing rather than a guess. A tier with no plan limit reads "בלי
 * מכסה" ("בלי מכסה חודשית" for a monthly allowance), or "עד <cap>" when the
 * product enforces a ceiling of its own.
 */
export function formatLimitLadder(limitKey, { matrix = FALLBACK_PLAN_MATRIX, unit, fromTier = null, cap = null } = {}) {
  const order = tierOrderOf(matrix)
  const tiers = tiersOf(matrix)
  const start = fromTier ? Math.max(0, order.indexOf(fromTier)) : 0
  const steps = order.slice(start).flatMap((tier) => {
    const limits = tiers[tier]?.limits || {}
    if (!Object.prototype.hasOwnProperty.call(limits, limitKey)) return []
    const value = limits[limitKey]
    if (value !== null && !(Number(value) > 0)) return []
    return [{ tier, value }]
  })
  if (!steps.length) return ''

  const groups = []
  for (const step of steps) {
    const last = groups[groups.length - 1]
    if (last && last.value === step.value) last.tiers.push(step.tier)
    else groups.push({ value: step.value, tiers: [step.tier] })
  }
  const lastTier = order[order.length - 1]
  const unlimited = limitKey.endsWith('_per_month') ? 'בלי מכסה חודשית' : 'בלי מכסה'
  return groups.map(({ value, tiers: group }) => {
    const first = PLAN_TIER_LABELS[group[0]] || group[0]
    let label = first
    if (group.length > 1 && group[group.length - 1] === lastTier) label = `${first} ומעלה`
    else if (group.length > 1) label = `${first} עד ${PLAN_TIER_LABELS[group[group.length - 1]] || group[group.length - 1]}`
    return `${label}: ${formatLimit(value, unit, cap, unlimited)}`
  }).join(' · ')
}

/** Every gate a row depends on: the manifest's, then the pricing config's. */
export const rowGates = (row) => [...(row.gates || []), ...(row.planGates || [])]

/**
 * A row's availability: `available` from a tier, `on-request` (in the plan, but
 * not open for customers to connect yet), `pilot`, or `unavailable` when a
 * deployment switch is off or no plan includes it.
 */
export function resolveAvailability(row, { matrix = FALLBACK_PLAN_MATRIX, flags = {} } = {}) {
  const gates = rowGates(row)
  if (gates.some((gate) => gate.deployment && !deploymentEnabled(gate.deployment, flags))) {
    return { status: 'unavailable', tier: null, label: AVAILABILITY_LABELS.unavailable, trialWithheld: false }
  }

  let tier = tierOrderOf(matrix)[0]
  for (const gate of gates.filter((candidate) => candidate.feature || candidate.limit)) {
    const minimum = minimumTierForGate(gate, matrix)
    if (!minimum) {
      return { status: 'unavailable', tier: null, label: AVAILABILITY_LABELS.unavailable, trialWithheld: false }
    }
    tier = higherTier(tier, minimum, matrix)
  }

  const trialWithheld = gates.some((gate) => TRIAL_WITHHELD_FEATURES.includes(gate.feature))
  if (row.availability === 'pilot') {
    return { status: 'pilot', tier: null, label: AVAILABILITY_LABELS.pilot, trialWithheld: false }
  }
  if (row.availability === 'on-request') {
    return {
      status: 'on-request',
      tier,
      label: `${tierAvailabilityLabel(tier)} · ${AVAILABILITY_LABELS.onRequest}`,
      trialWithheld,
    }
  }
  return { status: 'available', tier, label: tierAvailabilityLabel(tier), trialWithheld }
}

/**
 * The plan details under a row, as text: a sub-capability's tier, a quota
 * ladder, or a Free-plan limit.
 */
export function resolveDetails(row, availability, { matrix = FALLBACK_PLAN_MATRIX } = {}) {
  if (availability.status === 'unavailable' || availability.status === 'pilot') return []
  return (row.details || []).flatMap((detail) => {
    if (detail.feature) {
      const tier = minimumTierForGate({ feature: detail.feature }, matrix)
      if (!tier || tier === availability.tier) return []
      return [{ kind: 'feature', feature: detail.feature, tier, label: detail.label, text: `${detail.label}: ${tierAvailabilityLabel(tier)}` }]
    }
    if (detail.ladder) {
      const ladder = formatLimitLadder(detail.ladder, { matrix, unit: detail.unit, fromTier: availability.tier, cap: detail.cap })
      return ladder ? [{ kind: 'ladder', text: `${detail.label} — ${ladder}` }] : []
    }
    if (detail.freeLimit) {
      const value = tiersOf(matrix).free?.limits?.[detail.freeLimit]
      return typeof value === 'number' && value > 0 ? [{ kind: 'free-limit', text: detail.text(value) }] : []
    }
    if (detail.extraSeat) {
      const price = matrix?.extra_seat_price || FALLBACK_PLAN_MATRIX.extra_seat_price
      const symbol = (matrix?.currency || FALLBACK_PLAN_MATRIX.currency) === 'ILS' ? '₪' : ''
      if (!(Number(price?.monthly) > 0)) return []
      const yearly = Number(price?.yearly) > 0 ? `, או ${symbol}${formatCount(price.yearly)} לחודש בחיוב שנתי` : ''
      return [{ kind: 'extra-seat', text: `${detail.label}: ${symbol}${formatCount(price.monthly)} לחודש${yearly}` }]
    }
    return []
  })
}

/** A page counts as a live owner when it is published and not on hold. */
export function isLiveOwnerPath(path, { live = LIVE_STATIC_OWNER_PATHS, hold = OWNER_PAGES_ON_HOLD } = {}) {
  if (!path || Object.prototype.hasOwnProperty.call(hold, path)) return false
  if (live.has(path)) return true
  return CATALOGUE_OWNER_PREFIXES.some((prefix) => path.startsWith(prefix) && path.length > prefix.length)
}

/** The first live owner page, with its anchor text, or null. */
export function resolveOwner(owners = [], options = {}) {
  const path = owners.find((candidate) => isLiveOwnerPath(candidate, options))
  return path ? { path, label: OWNER_LABELS[path] || path } : null
}

/** One row as the page shows it. */
export function resolveRow(row, options = {}) {
  const availability = resolveAvailability(row, options)
  return {
    id: row.id,
    manifest: row.manifest,
    job: row.job,
    name: row.name,
    // A switched-off capability can say what that means for the reader
    // instead of describing a setup they cannot do.
    line: availability.status === 'unavailable' && row.unavailableLine ? row.unavailableLine : row.line,
    availability,
    details: resolveDetails(row, availability, options),
    owner: resolveOwner(row.owners, options),
  }
}

/** Every job with its resolved rows, in page order. */
export function resolveDirectory(options = {}) {
  const rows = CAPABILITY_ROWS.map((row) => resolveRow(row, options))
  const jobs = CAPABILITY_JOBS.map(({ hub, ...job }) => ({
    ...job,
    hub: hub && isLiveOwnerPath(hub.path, options) ? hub : null,
    rows: rows.filter((row) => row.job === job.id),
  }))
  return { jobs, rows }
}

/** The "what Formy does not do" items that still hold, with their owner pages. */
export function resolveLimits({ matrix = FALLBACK_PLAN_MATRIX, flags = {}, ...options } = {}) {
  return CAPABILITY_LIMITS
    .filter((limit) => !(limit.unlessDeployment && deploymentEnabled(limit.unlessDeployment, flags)))
    .filter((limit) => !(limit.unlessPlanFeature && minimumTierForGate({ feature: limit.unlessPlanFeature }, matrix)))
    .map((limit) => ({
      id: limit.id,
      title: limit.title,
      text: limit.text,
      owner: resolveOwner(limit.owners, options),
    }))
}

/**
 * What each paid tier adds over the one below it: the rows and plan details
 * whose lowest tier it is, and the quotas that stop being quotas there. Free is
 * left out — everything not listed is on it.
 */
export function planUnlocks(resolvedRows, { matrix = FALLBACK_PLAN_MATRIX } = {}) {
  const order = tierOrderOf(matrix)
  const tiers = tiersOf(matrix)
  const sourceRows = new Map(CAPABILITY_ROWS.map((row) => [row.id, row]))
  return order.slice(1).map((tier) => {
    const items = []
    // A detail that repeats a whole row's gate ("שדה קובץ" next to the file
    // upload row) would list the same unlock twice.
    const rowFeatures = new Set(resolvedRows
      .filter((row) => row.availability.tier === tier && ['available', 'on-request'].includes(row.availability.status))
      .flatMap((row) => rowGates(sourceRows.get(row.id) || {}).map((gate) => gate.feature).filter(Boolean)))
    for (const row of resolvedRows) {
      const status = row.availability.status
      if (['available', 'on-request'].includes(status) && row.availability.tier === tier) {
        items.push(status === 'on-request' ? `${row.name} (${AVAILABILITY_LABELS.onRequest})` : row.name)
      }
      for (const detail of row.details) {
        if (detail.kind === 'feature' && detail.tier === tier && !rowFeatures.has(detail.feature)) items.push(detail.label)
      }
      if (!['available', 'on-request'].includes(status)) continue
      for (const detail of sourceRows.get(row.id)?.details || []) {
        if (!detail.ladder || !detail.unlimited) continue
        const firstUnlimited = order.find((candidate) => {
          const limits = tiers[candidate]?.limits || {}
          return Object.prototype.hasOwnProperty.call(limits, detail.ladder) && limits[detail.ladder] === null
        })
        if (firstUnlimited === tier) items.push(detail.unlimited)
      }
    }
    return { tier, label: PLAN_TIER_LABELS[tier] || tier, items: [...new Set(items)] }
  }).filter((entry) => entry.items.length)
}

/** Every page the directory links, for the internal-link audit. */
export function capabilityDirectoryLinks(options = {}) {
  const { rows } = resolveDirectory(options)
  return [
    ...rows.map((row) => row.owner?.path),
    ...resolveLimits(options).map((limit) => limit.owner?.path),
  ].filter(Boolean)
}

/** The author page, while it is live. */
export function authorPagePath(options = {}) {
  return isLiveOwnerPath(CAPABILITY_DIRECTORY_AUTHOR.path, options) ? CAPABILITY_DIRECTORY_AUTHOR.path : null
}

/**
 * schema.org ItemList for the visible directory: one ListItem per row, in the
 * order shown, with the availability the reader sees and the owner page it
 * links to.
 */
export function buildCapabilityItemList(resolvedRows, { origin = '', id, name } = {}) {
  const base = String(origin || '').replace(/\/$/, '')
  return {
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    ...(id ? { '@id': id } : {}),
    name,
    itemListOrder: 'https://schema.org/ItemListUnordered',
    numberOfItems: resolvedRows.length,
    itemListElement: resolvedRows.map((row, index) => ({
      '@type': 'ListItem',
      position: index + 1,
      name: row.name,
      description: `${row.line} זמינות: ${row.availability.label}.`,
      ...(row.owner && base ? { url: `${base}${row.owner.path}` } : {}),
    })),
  }
}
