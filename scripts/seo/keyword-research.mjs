#!/usr/bin/env node
/**
 * Formy Hebrew keyword-research engine
 * ------------------------------------
 * Pulls live Google Autosuggest data (hl=iw, gl=il) for a curated set of
 * Hebrew seed terms, expands each seed with high-intent modifiers and an
 * alphabet/number sweep, then clusters + classifies the results by search
 * intent. The output feeds the editorial pipeline: every new marketing page
 * (feature / solution / compare / blog / template) should target a cluster
 * that surfaces here.
 *
 * This is intentionally dependency-free (uses global fetch, Node >= 18) so it
 * can run in CI or locally without installing anything.
 *
 * Usage:
 *   node scripts/seo/keyword-research.mjs                 # human report
 *   node scripts/seo/keyword-research.mjs --json          # raw JSON to stdout
 *   node scripts/seo/keyword-research.mjs --write         # write data/seo/keyword-research.generated.json
 *   node scripts/seo/keyword-research.mjs --seed "טופס"   # single ad-hoc seed
 *   node scripts/seo/keyword-research.mjs --alphabet      # add a-z/0-9 sweep (slower)
 *   node scripts/seo/keyword-research.mjs --delay 250     # ms between requests (politeness)
 *
 * The script never fails the build by default; it is a research aid. Raw
 * exports must NOT be treated as a source of truth on their own — curate the
 * findings into client/data/seo/keyword-map.json by hand so we keep editorial
 * control over targeting and avoid chasing noise.
 */

import fs from 'node:fs'
import path from 'node:path'
import process from 'node:process'

const argv = process.argv.slice(2)
const args = new Set(argv)
const asJson = args.has('--json')
const doWrite = args.has('--write')
const withAlphabet = args.has('--alphabet')

const readFlag = (name, fallback) => {
  const idx = argv.indexOf(name)
  return idx >= 0 && argv[idx + 1] ? argv[idx + 1] : fallback
}

const requestDelayMs = Number(readFlag('--delay', '200'))
const adHocSeed = readFlag('--seed', null)

const repoRoot = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..')
const outFile = path.join(repoRoot, 'client', 'data', 'seo', 'keyword-research.generated.json')

// Curated Hebrew seed terms grouped by the content cluster they map to. These
// were chosen from existing demand (Google autosuggest hl=iw gl=il) and the
// Formy product surface. Add seeds here as new clusters open up.
const SEED_CLUSTERS = {
  'core-form-builder': ['בניית טפסים', 'יצירת טופס', 'מערכת לבניית טפסים', 'בונה טפסים', 'טופס מקוון'],
  'digital-forms': ['טופס דיגיטלי', 'טפסים דיגיטליים', 'טופס מקוון בעברית', 'מילוי טופס אונליין'],
  'digital-signature': ['חתימה דיגיטלית', 'חתימה אלקטרונית', 'טופס עם חתימה', 'חתימה על מסמך אונליין'],
  surveys: ['סקר אונליין', 'יצירת סקר', 'שאלון מקוון', 'סקר שביעות רצון'],
  quizzes: ['יצירת מבחן אונליין', 'בוחן אונליין', 'שאלון ידע'],
  registration: ['טופס הרשמה', 'טופס הרשמה לאירוע', 'טופס רישום', 'אישור הגעה'],
  payments: ['טופס תשלום', 'גביית תשלום בטופס', 'טופס סליקה'],
  'gov-tax-forms': ['טופס 101', 'טופס 106', 'טופס 161', 'טופס הצהרת בריאות', 'טופס 100', 'טופס 1514', 'טופס 116'],
  'google-forms-alternative': ['google forms בעברית', 'תחליף לגוגל פורמס', 'גוגל פורמס', 'חלופה ל google forms'],
  competitors: ['jotform', 'typeform', 'surveymonkey', 'microsoft forms', 'מאנדיי טפסים'],
  'lead-gen': ['טופס לידים', 'טופס יצירת קשר', 'דף נחיתה טופס'],
  industry: ['טפסים לעמותות', 'טפסים לקליניקה', 'טפסים לבית ספר', 'טפסים לרואה חשבון'],
}

// High-intent suffix/prefix modifiers appended to each seed before querying.
// Mix of commercial ("חינם", "תוכנה"), comparison ("מול", "חלופה") and
// informational ("איך", "דוגמה", "מדריך") intents.
const MODIFIERS = [
  '',
  'חינם',
  'בעברית',
  'אונליין',
  'מקוון',
  'דוגמה',
  'מדריך',
  'איך',
  'תוכנה',
  'אפליקציה',
  'מול',
  'חלופה',
  'vs',
  'pdf',
  'עם חתימה',
]

const HEBREW_ALEPHBET = 'אבגדהוזחטיכלמנסעפצקרשת'.split('')
const DIGITS = '0123456789'.split('')

const INTENT_RULES = [
  { intent: 'commercial', test: (q) => /(חינם|תוכנה|אפליקציה|מערכת|בונה|יצירת|בניית|מחיר)/.test(q) },
  { intent: 'comparison', test: (q) => /(מול|חלופה|תחליף|vs|לעומת|jotform|typeform|surveymonkey|forms)/.test(q) },
  { intent: 'informational', test: (q) => /(איך|מדריך|דוגמה|מהו|מה זה|למה|כיצד)/.test(q) },
  { intent: 'navigational-gov', test: (q) => /(101|106|161|1514|116|119|100|הצהרת בריאות|טופס \d)/.test(q) },
]

const classifyIntent = (query) => {
  for (const rule of INTENT_RULES) {
    if (rule.test(query)) return rule.intent
  }
  return 'transactional'
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * Query Google Autosuggest for a single term. Returns an array of suggestion
 * strings (possibly empty). Network/parse errors degrade to [].
 */
const fetchSuggestions = async (term) => {
  const url = `https://suggestqueries.google.com/complete/search?client=firefox&hl=iw&gl=il&q=${encodeURIComponent(term)}`
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': 'Mozilla/5.0 (FormySEOResearch)' },
      signal: AbortSignal.timeout(8000),
    })
    if (!res.ok) return []
    const data = await res.json()
    // Format: ["term", ["suggestion 1", "suggestion 2", ...], ...]
    return Array.isArray(data) && Array.isArray(data[1]) ? data[1] : []
  } catch {
    return []
  }
}

const buildQueryList = (seed) => {
  const queries = new Set()
  for (const modifier of MODIFIERS) {
    queries.add(modifier ? `${seed} ${modifier}` : seed)
  }
  if (withAlphabet) {
    for (const letter of [...HEBREW_ALEPHBET, ...DIGITS]) {
      queries.add(`${seed} ${letter}`)
    }
  }
  return [...queries]
}

const run = async () => {
  const clusters = adHocSeed
    ? { 'ad-hoc': [adHocSeed] }
    : SEED_CLUSTERS

  /** @type {Record<string, Map<string, { intent: string, seenVia: Set<string> }>>} */
  const results = {}
  let requestCount = 0

  for (const [cluster, seeds] of Object.entries(clusters)) {
    results[cluster] = new Map()
    for (const seed of seeds) {
      for (const query of buildQueryList(seed)) {
        const suggestions = await fetchSuggestions(query)
        requestCount += 1
        for (const suggestion of suggestions) {
          const key = suggestion.trim()
          if (!key) continue
          const existing = results[cluster].get(key)
          if (existing) {
            existing.seenVia.add(seed)
          } else {
            results[cluster].set(key, { intent: classifyIntent(key), seenVia: new Set([seed]) })
          }
        }
        if (requestDelayMs > 0) await sleep(requestDelayMs)
      }
    }
  }

  // Shape into a serialisable, sorted structure.
  const shaped = {}
  let totalKeywords = 0
  for (const [cluster, map] of Object.entries(results)) {
    const rows = [...map.entries()]
      .map(([keyword, meta]) => ({
        keyword,
        intent: meta.intent,
        seedHits: meta.seenVia.size,
      }))
      .sort((a, b) => b.seedHits - a.seedHits || a.keyword.localeCompare(b.keyword, 'he'))
    shaped[cluster] = rows
    totalKeywords += rows.length
  }

  const payload = {
    generatedAt: new Date().toISOString(),
    source: 'google-autosuggest (hl=iw, gl=il)',
    requestCount,
    totalKeywords,
    clusters: shaped,
  }

  if (asJson) {
    process.stdout.write(`${JSON.stringify(payload, null, 2)}\n`)
    return
  }

  if (doWrite) {
    fs.mkdirSync(path.dirname(outFile), { recursive: true })
    fs.writeFileSync(outFile, `${JSON.stringify(payload, null, 2)}\n`)
    process.stdout.write(`Wrote ${totalKeywords} keywords across ${Object.keys(shaped).length} clusters to ${path.relative(repoRoot, outFile)}\n`)
    return
  }

  // Human-readable report.
  process.stdout.write(`\nFormy Hebrew keyword research — ${payload.generatedAt}\n`)
  process.stdout.write(`Requests: ${requestCount} · Keywords: ${totalKeywords}\n`)
  for (const [cluster, rows] of Object.entries(shaped)) {
    process.stdout.write(`\n## ${cluster} (${rows.length})\n`)
    for (const row of rows.slice(0, 25)) {
      process.stdout.write(`  [${row.intent}] ${row.keyword}  (×${row.seedHits})\n`)
    }
    if (rows.length > 25) process.stdout.write(`  …and ${rows.length - 25} more\n`)
  }
  process.stdout.write('\nNext: curate findings into client/data/seo/keyword-map.json\n')
}

run().catch((err) => {
  process.stderr.write(`keyword-research failed: ${err?.message || err}\n`)
  process.exitCode = 1
})
