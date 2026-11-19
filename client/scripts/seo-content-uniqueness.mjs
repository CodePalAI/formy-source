#!/usr/bin/env node
/**
 * Formy SEO content uniqueness audit.
 *
 * Computes 5-shingle Jaccard similarity across indexable template pages'
 * resolved_title, resolved_description, short_description, and description fields. Pairs above THRESHOLD are
 * flagged as near-duplicates so we can rewrite or merge them — Google
 * routinely picks one URL and quietly demotes the other when content
 * substantially overlaps.
 *
 * Source: the `he` content of client/data/templates/content/<slug>.json.
 *
 * Usage:
 *   node client/scripts/seo-content-uniqueness.mjs \
 *     [--threshold 0.85] [--top 50] [--field resolved_description] [--fail-on-match]
 *
 * Exit codes: 0 unless `--fail-on-match` is set and matching pairs are found.
 */
import { pathIsInSitemapExclude } from '../lib/seo/indexability-contract.js'
import { ownTemplateHeContent, readTemplateContentFiles } from '../lib/templates/template-content-files.mjs'

function parseArgs(argv) {
  const out = {}
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (!a.startsWith('--')) continue
    const key = a.slice(2)
    const next = argv[i + 1]
    if (!next || next.startsWith('--')) {
      out[key] = true
    } else {
      out[key] = next
      i++
    }
  }
  return out
}

const args = parseArgs(process.argv.slice(2))
const THRESHOLD = Number.parseFloat(args.threshold || '0.85')
const TOP = Number.parseInt(args.top || '50', 10)
const FIELD = String(args.field || 'description')
const FAIL_ON_MATCH = Boolean(args['fail-on-match'])
const KNOWN_FIELDS = new Set([
  'description',
  'name',
  'resolved_description',
  'resolved_title',
  'seo_description',
  'seo_title',
  'short_description',
  'title',
])

if (!KNOWN_FIELDS.has(FIELD)) {
  console.warn(`[uniqueness] unknown field "${FIELD}"; reading it as a raw template property`)
}

function loadTemplates() {
  const merged = ownTemplateHeContent(readTemplateContentFiles())
  return Object.fromEntries(Object.entries(merged).filter(([slug]) => (
    !pathIsInSitemapExclude(`/templates/${slug}`)
  )))
}

function fieldText(entry, field) {
  if (!entry) return ''
  if (field === 'name' || field === 'title') return String(entry.name || '')
  if (field === 'seo_title') return String(entry.seo_title || '')
  if (field === 'resolved_title') return String(entry.seo_title || entry.name || '')
  if (field === 'seo_description') return String(entry.seo_description || '')
  if (field === 'resolved_description') return String(entry.seo_description || entry.short_description || '')
  if (field === 'short_description') return String(entry.short_description || '')
  if (field !== 'description') return String(entry[field] || '')
  return String(entry.description || entry.short_description || '')
}

// Strip tags + collapse whitespace; keep Hebrew letters + Latin letters
// + digits (drop punctuation that shouldn't count toward similarity).
function normalize(text) {
  return String(text || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
}

function shingles(text, n = 5) {
  const tokens = normalize(text).split(' ').filter(Boolean)
  if (tokens.length < n) return new Set(tokens.length ? [tokens.join(' ')] : [])
  const set = new Set()
  for (let i = 0; i <= tokens.length - n; i++) {
    set.add(tokens.slice(i, i + n).join(' '))
  }
  return set
}

function jaccard(a, b) {
  if (a.size === 0 || b.size === 0) return 0
  let intersect = 0
  const [small, big] = a.size <= b.size ? [a, b] : [b, a]
  for (const v of small) if (big.has(v)) intersect++
  const union = a.size + b.size - intersect
  return union === 0 ? 0 : intersect / union
}

const templates = loadTemplates()
const slugs = Object.keys(templates).sort()
const sigs = slugs.map((slug) => ({
  slug,
  text: fieldText(templates[slug], FIELD),
  set: shingles(fieldText(templates[slug], FIELD)),
}))

const empty = sigs.filter((s) => s.set.size === 0)
const candidates = sigs.filter((s) => s.set.size > 0)

console.log(
  `[uniqueness] field=${FIELD} threshold=${THRESHOLD} templates=${slugs.length} (with text: ${candidates.length}, empty: ${empty.length})`
)

const pairs = []
for (let i = 0; i < candidates.length; i++) {
  for (let j = i + 1; j < candidates.length; j++) {
    const sim = jaccard(candidates[i].set, candidates[j].set)
    if (sim >= THRESHOLD) {
      pairs.push({ a: candidates[i].slug, b: candidates[j].slug, sim })
    }
  }
}

pairs.sort((p, q) => q.sim - p.sim)

if (pairs.length === 0) {
  console.log(`[uniqueness] OK — no near-duplicate pairs at >=${THRESHOLD}`)
  process.exit(0)
}

console.log(`[uniqueness] FOUND ${pairs.length} near-duplicate pair(s) at >=${THRESHOLD}:\n`)
for (const p of pairs.slice(0, TOP)) {
  console.log(`  ${p.sim.toFixed(3)}  /templates/${p.a}`)
  console.log(`         /templates/${p.b}\n`)
}
if (pairs.length > TOP) {
  console.log(`  ... ${pairs.length - TOP} more (raise --top to see)`)
}

if (empty.length) {
  console.log(`\n[uniqueness] note: ${empty.length} template(s) have no ${FIELD} text and were skipped:`)
  for (const s of empty.slice(0, 10)) console.log(`  - ${s.slug}`)
  if (empty.length > 10) console.log(`  ... (+${empty.length - 10} more)`)
}

if (FAIL_ON_MATCH) {
  process.exit(1)
}
