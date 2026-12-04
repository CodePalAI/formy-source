/**
 * @fileoverview Page provenance: checking a marketing page's record and
 * assessing it against the capability manifest, the production switches and
 * the re-check window (SEO + GEO plan item #2).
 *
 * A record has exactly four fields (docs/seo/page-brief-and-definition-of-done.md,
 * "Page provenance"):
 *
 *   { capabilities: ['webhook', ...], lastVerified: 'YYYY-MM-DD' | null,
 *     author: 'tomer-gal', approvedBy: STANDING_APPROVAL.approval }
 *
 * The records live with the pages: in `data/seo/page-provenance.js` for pages
 * with a component of their own, in the `provenance` key of a catalog entry
 * for catalog pages, and in family rules for the template pages
 * (scripts/seo/page-provenance-inventory.mjs collects them all).
 *
 * Pure: no Vue, no network, no file system. Only the shape of a record is ever
 * enforced (test/unit/page-provenance.test.ts). Whether an id still exists, a
 * switch is still on or a check is still recent is drift, and drift is
 * reported by `npm run seo:provenance`, which never fails a build.
 */

import { AUTHOR_IDS } from '../../data/authors.js'
import { STANDING_APPROVAL } from '../../data/editorial/standing-approval.js'

export const PROVENANCE_FIELDS = Object.freeze(['capabilities', 'lastVerified', 'author', 'approvedBy'])

/** Every approval a record may state, word for word. */
export const KNOWN_APPROVALS = Object.freeze([STANDING_APPROVAL.approval])

/** A page whose claims were last checked longer ago than this is due again. */
export const STALE_AFTER_DAYS = 180

const CAPABILITY_ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/
const DAY_MS = 86_400_000

export const isoDate = (date = new Date()) => date.toISOString().slice(0, 10)

export function isCalendarDate(value) {
  if (typeof value !== 'string' || !ISO_DATE.test(value)) return false
  const parsed = new Date(`${value}T00:00:00Z`)
  return !Number.isNaN(parsed.getTime()) && isoDate(parsed) === value
}

/** Whole days from one calendar date to another. */
export const daysBetween = (fromIso, toIso) =>
  Math.round((Date.parse(`${toIso}T00:00:00Z`) - Date.parse(`${fromIso}T00:00:00Z`)) / DAY_MS)

/**
 * What is wrong with a record's shape, as sentences; empty when nothing is.
 * A check dated a day ahead of `today` is allowed, so a record written in
 * Israel the evening before UTC catches up is not "in the future".
 */
export function provenanceProblems(record, { today = isoDate() } = {}) {
  if (!record || typeof record !== 'object' || Array.isArray(record)) return ['no provenance record']

  const problems = []
  const keys = Object.keys(record)
  for (const field of PROVENANCE_FIELDS) {
    if (!keys.includes(field)) problems.push(`missing \`${field}\``)
  }
  for (const key of keys) {
    if (!PROVENANCE_FIELDS.includes(key)) problems.push(`unknown field \`${key}\``)
  }

  const { capabilities, lastVerified, author, approvedBy } = record
  if (!Array.isArray(capabilities)) {
    problems.push('`capabilities` is not a list')
  } else {
    for (const id of capabilities) {
      if (typeof id !== 'string' || !CAPABILITY_ID.test(id)) problems.push(`capability id ${JSON.stringify(id)} is not a kebab-case id`)
    }
    if (new Set(capabilities).size !== capabilities.length) problems.push('`capabilities` names an id twice')
  }

  if (keys.includes('lastVerified') && lastVerified !== null) {
    if (!isCalendarDate(lastVerified)) problems.push('`lastVerified` is neither null nor a YYYY-MM-DD date')
    else if (daysBetween(today, lastVerified) > 1) problems.push(`\`lastVerified\` (${lastVerified}) is in the future`)
  }
  if (keys.includes('author') && !AUTHOR_IDS.includes(author)) {
    problems.push(`\`author\` ${JSON.stringify(author)} is not an author id from data/authors.js`)
  }
  if (keys.includes('approvedBy') && !KNOWN_APPROVALS.includes(approvedBy)) {
    problems.push('`approvedBy` is not a recorded approval (data/editorial/standing-approval.js)')
  }
  return problems
}

const planAndDeploymentGates = (gates = []) => gates
  .filter((gate) => gate && (gate.feature || gate.limit || gate.deployment))
  .map((gate) => Object.fromEntries(Object.entries(gate).filter(([key]) => ['feature', 'limit', 'deployment'].includes(key))))

/**
 * Every id a record may cite, with where it is recorded and its gates:
 *
 *   manifest   an entry of client/data/capabilities.js, with its gates and the
 *              plan gates its /features row adds (`planGates`);
 *   alias      a /features row that renders a manifest entry under another id:
 *              cite the manifest id instead;
 *   directory  a /features row the manifest does not list (code-backed);
 *   code       a CODE_CAPABILITIES entry (data/seo/page-provenance.js).
 */
export function capabilityIndex({ manifest = [], directoryRows = [], codeCapabilities = [] } = {}) {
  const index = new Map()
  const rowByManifest = new Map(directoryRows.filter((row) => row.manifest).map((row) => [row.manifest, row]))

  for (const entry of manifest) {
    const row = rowByManifest.get(entry.id)
    index.set(entry.id, {
      id: entry.id,
      kind: 'manifest',
      name: entry.summary?.en || entry.id,
      gates: [...planAndDeploymentGates(entry.gates), ...planAndDeploymentGates(row?.planGates)],
    })
  }
  for (const row of directoryRows) {
    if (index.has(row.id)) continue
    const rowGates = planAndDeploymentGates([...(row.gates || []), ...(row.planGates || [])])
    if (row.manifest && index.get(row.manifest)?.kind === 'manifest') {
      index.set(row.id, { id: row.id, kind: 'alias', canonical: row.manifest, name: row.name, gates: index.get(row.manifest).gates })
      continue
    }
    // A row naming a manifest entry that no longer exists is, for now, a
    // capability the manifest does not record.
    index.set(row.id, {
      id: row.id,
      kind: 'directory',
      name: row.name,
      gates: rowGates,
      evidence: [...(row.evidence || [])],
      ...(row.manifest ? { missingManifestEntry: row.manifest } : {}),
    })
  }
  for (const capability of codeCapabilities) {
    if (index.has(capability.id)) continue
    index.set(capability.id, {
      id: capability.id,
      kind: 'code',
      name: capability.name,
      gates: planAndDeploymentGates(capability.gates),
      evidence: [...(capability.evidence || [])],
    })
  }
  return index
}

/** CODE_CAPABILITIES entries that the manifest or the directory now records. */
export const redundantCodeCapabilities = ({ manifest = [], directoryRows = [], codeCapabilities = [] } = {}) => {
  const recorded = new Set([...manifest.map((entry) => entry.id), ...directoryRows.map((row) => row.id)])
  return codeCapabilities.filter((capability) => recorded.has(capability.id)).map((capability) => capability.id)
}

/**
 * One page's drift. `isEnabled(switch)` answers for production; `page` is
 * `{ url, family, record }`.
 */
export function assessPage(page, index, { isEnabled = () => false, today = isoDate(), staleAfterDays = STALE_AFTER_DAYS } = {}) {
  const { record } = page
  const assessment = {
    url: page.url,
    family: page.family,
    problems: provenanceProblems(record, { today }),
    unknown: [],
    aliases: [],
    notInManifest: [],
    offInProduction: [],
    behindSwitch: [],
    lastVerified: record?.lastVerified ?? null,
    ageDays: null,
    stale: false,
    unverified: false,
  }
  if (!record || typeof record !== 'object') return assessment

  for (const id of Array.isArray(record.capabilities) ? record.capabilities : []) {
    const entry = index.get(id)
    if (!entry) {
      assessment.unknown.push(id)
      continue
    }
    if (entry.kind === 'alias') assessment.aliases.push({ id, canonical: entry.canonical })
    if (entry.kind === 'directory' || entry.kind === 'code') assessment.notInManifest.push({ id, kind: entry.kind })
    for (const gate of entry.gates.filter((candidate) => candidate.deployment)) {
      const target = isEnabled(gate.deployment) ? assessment.behindSwitch : assessment.offInProduction
      target.push({ id, switch: gate.deployment })
    }
  }

  if (record.lastVerified === null) {
    assessment.unverified = true
  } else if (isCalendarDate(record.lastVerified)) {
    assessment.ageDays = daysBetween(record.lastVerified, today)
    assessment.stale = assessment.ageDays > staleAfterDays
  }
  return assessment
}

/**
 * Where a page's brief (docs/seo/briefs/<url>.md front matter) and its record
 * disagree, as sentences. The Definition of Done (G4) asks for them to match.
 */
export function briefDisagreements(record, brief) {
  if (!record || !brief) return []
  const disagreements = []
  if ('lastVerified' in brief && (brief.lastVerified ?? null) !== (record.lastVerified ?? null)) {
    disagreements.push(`lastVerified: brief ${brief.lastVerified ?? 'null'}, record ${record.lastVerified ?? 'null'}`)
  }
  if (Array.isArray(brief.capabilities) && Array.isArray(record.capabilities)) {
    const inBrief = new Set(brief.capabilities)
    const inRecord = new Set(record.capabilities)
    const onlyBrief = [...inBrief].filter((id) => !inRecord.has(id))
    const onlyRecord = [...inRecord].filter((id) => !inBrief.has(id))
    if (onlyBrief.length) disagreements.push(`capabilities only in the brief: ${onlyBrief.join(', ')}`)
    if (onlyRecord.length) disagreements.push(`capabilities only in the record: ${onlyRecord.join(', ')}`)
  }
  return disagreements
}
