#!/usr/bin/env node
/**
 * Phase 1 of the Organic Search Growth Engine: a lightweight, manual-CSV
 * weekly GSC triage tool. Reads exports from Google Search Console
 * (Pages and/or Queries), scores opportunities, classifies each row into a
 * suggested action, and emits a Markdown triage report. A human then
 * promotes the report into docs/seo/decision-log/<yyyy-mm-dd>.md with
 * confirmed actions before any code edit.
 *
 * Inputs
 *   --queries <csv>         GSC Queries export (current window)
 *   --pages <csv>           GSC Pages export (current window)
 *   --queries-prev <csv>    Optional: same Queries export from prior window
 *                           (for rising-impressions signal)
 *   --pages-prev <csv>      Optional: same Pages export from prior window
 *   --min-impressions <n>   Default 20. Drops noise rows.
 *   --pos-min <n>           Default 8.  Lower bound (we already rank well).
 *   --pos-max <n>           Default 60. Upper bound (beyond is too cold).
 *   --top <n>               Default 40. Max rows in each section.
 *   --out <path>            Optional. Writes Markdown to file instead of stdout.
 *
 * Notes
 *   - No network calls. No API. CSV-only.
 *   - Tolerates both English and Hebrew GSC column headers, UTF-8 BOM,
 *     and the "Top queries"/"Top pages"/"Query"/"Page" variants GSC ships.
 *   - "Hebrew/Israel" signal is detected per-row by Hebrew chars in the
 *     query. The export itself should already be filtered to Israel + Web.
 *   - Suggested actions are heuristics; the decision-log is the source of
 *     truth.
 */

import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { solutionPages } from '../data/seo/solution-pages.js'

// Orchestration lives in main(), called at the bottom. This lets the helper
// const arrays (POSITION_CTR_CURVE, SOLUTION_SLUGS) declared further down
// initialize before any function that touches them runs — otherwise we hit
// TDZ ReferenceError on first use.

let args
let minImpressions
let posMin
let posMax
let topN

function main() {
  void path.dirname(fileURLToPath(import.meta.url))

  args = parseArgs(process.argv.slice(2))
  minImpressions = Number(args['min-impressions'] ?? 20)
  posMin = Number(args['pos-min'] ?? 8)
  posMax = Number(args['pos-max'] ?? 60)
  topN = Number(args['top'] ?? 40)

  if (!args.queries && !args.pages) {
    console.error('Usage: node scripts/seo-gsc-opportunities.mjs --queries <csv> [--pages <csv>] [--queries-prev <csv>] [--pages-prev <csv>] [--min-impressions 20] [--pos-min 8] [--pos-max 60] [--top 40] [--out <path>]')
    process.exit(1)
  }

  const queriesNow = args.queries ? loadGscCsv(args.queries) : []
  const queriesPrev = args['queries-prev'] ? loadGscCsv(args['queries-prev']) : []
  const pagesNow = args.pages ? loadGscCsv(args.pages) : []
  const pagesPrev = args['pages-prev'] ? loadGscCsv(args['pages-prev']) : []

  const queriesPrevByKey = indexByKey(queriesPrev, 'term')
  const pagesPrevByKey = indexByKey(pagesNow.length ? pagesPrev : [], 'term')

  const queryOpps = queriesNow
    .map((row) => scoreQuery(row, queriesPrevByKey.get(row.term) || null))
    .filter((row) => row && row.kept)
    .sort((a, b) => b.score - a.score)
    .slice(0, topN)

  const pageOpps = pagesNow
    .map((row) => scorePage(row, pagesPrevByKey.get(row.term) || null))
    .filter((row) => row && row.kept)
    .sort((a, b) => b.score - a.score)
    .slice(0, topN)

  const report = renderReport({ queryOpps, pageOpps, args })

  if (args.out) {
    const outPath = path.isAbsolute(args.out) ? args.out : path.resolve(process.cwd(), args.out)
    writeFileSync(outPath, report, 'utf8')
    console.error(`Wrote ${outPath}`)
  } else {
    process.stdout.write(report)
  }
}

// =========================================================================
// helpers
// =========================================================================

function parseArgs(argv) {
  const out = {}
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (!a.startsWith('--')) continue
    const key = a.slice(2)
    const next = argv[i + 1]
    if (next === undefined || next.startsWith('--')) {
      out[key] = true
    } else {
      out[key] = next
      i++
    }
  }
  return out
}

// ---- CSV ------------------------------------------------------------------

/**
 * Loads a GSC CSV into normalized rows:
 *   { term, clicks, impressions, ctr, position, kind: 'query' | 'page' }
 * Tolerates English ("Top queries"/"Query"/"Top pages"/"Page", "Clicks",
 * "Impressions", "CTR", "Position") and Hebrew ("שאילתות מובילות",
 * "דפים מובילים", "קליקים", "חשיפות", "CTR", "מיקום") headers, plus the
 * occasional UTF-8 BOM and "%" / RTL marker noise on CTR.
 */
export function loadGscCsv(filePath) {
  const resolved = path.isAbsolute(filePath) ? filePath : path.resolve(process.cwd(), filePath)
  const raw = readFileSync(resolved, 'utf8').replace(/^\uFEFF/, '')
  const rows = parseCsv(raw)
  if (!rows.length) return []
  const header = rows[0].map((h) => normalizeHeader(h))
  const idxTerm = header.findIndex((h) => /^(top\s+queries|query|top\s+pages|page|landing\s*page|שאילתות\s*מובילות|דפים\s*מובילים|שאילתה|דף)$/i.test(h))
  const idxClicks = header.findIndex((h) => /^(clicks|קליקים|הקלקות)$/i.test(h))
  const idxImpr = header.findIndex((h) => /^(impressions|חשיפות)$/i.test(h))
  const idxCtr = header.findIndex((h) => /^ctr$/i.test(h))
  const idxPos = header.findIndex((h) => /^(position|מיקום|מיקום\s*ממוצע)$/i.test(h))

  if (idxTerm < 0 || idxImpr < 0 || idxPos < 0) {
    throw new Error(`Unrecognized GSC CSV header in ${filePath}: [${header.join(', ')}]`)
  }

  const kindGuess = /page|דף/i.test(header[idxTerm]) ? 'page' : 'query'

  return rows.slice(1).map((cols) => {
    const term = (cols[idxTerm] || '').trim()
    if (!term) return null
    return {
      term,
      clicks: parseNum(cols[idxClicks]),
      impressions: parseNum(cols[idxImpr]),
      ctr: parseCtr(cols[idxCtr]),
      position: parseNum(cols[idxPos]),
      kind: kindGuess,
    }
  }).filter(Boolean)
}

function normalizeHeader(value) {
  return String(value || '').replace(/^\uFEFF/, '').replace(/[\u200e\u200f]/g, '').trim()
}

function parseCsv(text) {
  const rows = []
  let row = []
  let cur = ''
  let inQuotes = false
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (inQuotes) {
      if (ch === '"' && text[i + 1] === '"') { cur += '"'; i++ }
      else if (ch === '"') { inQuotes = false }
      else { cur += ch }
    } else {
      if (ch === '"') { inQuotes = true }
      else if (ch === ',') { row.push(cur); cur = '' }
      else if (ch === '\n') { row.push(cur); rows.push(row); row = []; cur = '' }
      else if (ch === '\r') { /* skip */ }
      else { cur += ch }
    }
  }
  if (cur.length || row.length) { row.push(cur); rows.push(row) }
  return rows.filter((r) => r.some((c) => String(c).trim() !== ''))
}

function parseNum(value) {
  if (value === undefined || value === null) return 0
  const cleaned = String(value).replace(/[,\s\u200e\u200f]/g, '').replace('%', '')
  const n = Number(cleaned)
  return Number.isFinite(n) ? n : 0
}

function parseCtr(value) {
  if (value === undefined || value === null) return 0
  const s = String(value).trim()
  if (!s) return 0
  // GSC ships CTR either as "1.23%" or as "0.0123". Normalize to fraction.
  if (s.endsWith('%')) return parseNum(s.replace('%', '')) / 100
  const n = parseNum(s)
  return n > 1 ? n / 100 : n
}

// ---- scoring helpers ------------------------------------------------------

/**
 * Industry-typical organic CTR by avg position. Used to estimate the gap
 * between actual CTR and what the rank "should" earn, so we can surface
 * pages that already rank but underperform.
 */
const POSITION_CTR_CURVE = [
  0.28, 0.16, 0.11, 0.08, 0.06, 0.045, 0.035, 0.028, 0.022, 0.018,
  0.015, 0.013, 0.011, 0.010, 0.009, 0.008, 0.0075, 0.007, 0.0065, 0.006,
]

export function expectedCtr(position) {
  if (!Number.isFinite(position) || position <= 0) return 0
  const idx = Math.floor(position) - 1
  if (idx < POSITION_CTR_CURVE.length) return POSITION_CTR_CURVE[idx]
  if (position <= 30) return 0.005
  if (position <= 60) return 0.003
  return 0.001
}

export function isHebrew(term) {
  return /[\u0590-\u05FF]/.test(String(term || ''))
}

const SOLUTION_SLUGS = new Set(solutionPages.map((p) => p.slug))

function classifyQuery({ row, prev }) {
  const reasons = []
  const hebrew = isHebrew(row.term)
  if (hebrew) reasons.push('hebrew')

  const rising = prev && row.impressions > prev.impressions && (row.impressions - prev.impressions) / Math.max(prev.impressions, 1) >= 0.2
  if (rising) reasons.push('rising-impressions')

  const inBand = row.position >= posMin && row.position <= posMax

  // Suggested next action.
  let action
  if (row.impressions < minImpressions) {
    action = 'monitor-only'
  } else if (!inBand) {
    if (row.position < posMin) action = 'monitor-only'
    else action = 'new-solution-page-or-cluster-content'
  } else if (row.position <= 15) {
    // Close to page 1, often a CTR/title fix or internal-link boost.
    action = 'title-meta-rewrite-or-internal-link-boost'
  } else if (row.position <= 30) {
    action = 'h1-body-faq-improvement'
  } else {
    action = 'expanded-template-localization-or-new-solution-page'
  }

  // Product-intent hints (very light — human confirms in decision log).
  const intent = inferIntent(row.term)
  if (intent) {
    reasons.push(`intent:${intent.intent}`)
    if (intent.canonical) reasons.push(`canonical:${intent.canonical}`)
    for (const signal of intent.signals || []) reasons.push(signal)
    if (intent.actionWhenNewPageSuggested && action.includes('new-solution-page')) {
      action = intent.actionWhenNewPageSuggested
    }
  }

  return { action, reasons }
}

const QUERY_INTENT_GROUPS = [
  {
    intent: 'form-101-2026',
    canonical: '/templates/form-101',
    actionWhenNewPageSuggested: 'h1-body-faq-improvement',
    signals: ['keep-current-year-intent-on-template'],
    pattern: /((טופס\s*101|form-?101).*?(2026|שנת\s*המס|שנת\s*מס)|(2026|שנת\s*המס|שנת\s*מס).*?(טופס\s*101|form-?101))/i,
  },
  {
    intent: 'form-101-official-source',
    canonical: '/templates/form-101',
    actionWhenNewPageSuggested: 'h1-body-faq-improvement',
    signals: ['cite-official-source-without-creating-gov-clone'],
    pattern: /((טופס\s*101|form-?101).*?(רשות\s*המסים|מס\s*הכנסה|רשמי|ממשלתי|gov\.il|gov)|(רשות\s*המסים|מס\s*הכנסה|רשמי|ממשלתי|gov\.il|gov).*?(טופס\s*101|form-?101))/i,
  },
  {
    intent: 'form-101-new-employee',
    canonical: '/templates/form-101',
    actionWhenNewPageSuggested: 'h1-body-faq-improvement',
    signals: ['employee-onboarding-intent'],
    pattern: /((טופס\s*101|form-?101).*?(עובד\s*חדש|תחילת\s*עבודה|קליטת\s*עובד)|(עובד\s*חדש|תחילת\s*עבודה|קליטת\s*עובד).*?(טופס\s*101|form-?101))/i,
  },
  {
    intent: 'form-101-pension',
    canonical: '/templates/form-101',
    actionWhenNewPageSuggested: 'h1-body-faq-improvement',
    signals: ['pension-recipient-intent'],
    pattern: /((טופס\s*101|form-?101).*?(פנסיה|קצבת\s*פנסיה|גמלאי|גמלאים|קצבה)|(פנסיה|קצבת\s*פנסיה|גמלאי|גמלאים|קצבה).*?(טופס\s*101|form-?101))/i,
  },
  {
    intent: 'form-101-attachments',
    canonical: '/templates/form-101',
    actionWhenNewPageSuggested: 'h1-body-faq-improvement',
    signals: ['attachments-intent'],
    pattern: /((טופס\s*101|form-?101).*?(מסמכים|לצרף|צירוף|תעודת\s*זהות|ספח)|(מסמכים|לצרף|צירוף|תעודת\s*זהות|ספח).*?(טופס\s*101|form-?101))/i,
  },
  {
    intent: 'form-101-update-details',
    canonical: '/templates/form-101',
    actionWhenNewPageSuggested: 'h1-body-faq-improvement',
    signals: ['mid-year-update-intent'],
    pattern: /((טופס\s*101|form-?101).*?(עדכון|שינוי\s*פרטים|אמצע\s*השנה)|(עדכון|שינוי\s*פרטים|אמצע\s*השנה).*?(טופס\s*101|form-?101))/i,
  },
  {
    intent: 'form-101-tax-benefits',
    canonical: '/templates/form-101',
    actionWhenNewPageSuggested: 'h1-body-faq-improvement',
    signals: ['tax-benefits-intent'],
    pattern: /((טופס\s*101|form-?101).*?(נקודות\s*זיכוי|הקלות\s*מס|תיאום\s*מס|פטור\s*ממס|זיכוי\s*ממס)|(נקודות\s*זיכוי|הקלות\s*מס|תיאום\s*מס|פטור\s*ממס|זיכוי\s*ממס).*?(טופס\s*101|form-?101))/i,
  },
  {
    intent: 'form-101-not-submitted',
    canonical: '/templates/form-101',
    actionWhenNewPageSuggested: 'h1-body-faq-improvement',
    signals: ['late-or-missing-submission-intent'],
    pattern: /((טופס\s*101|form-?101).*?(לא\s*הגשתי|לא\s*מגישים|אי\s*הגשה|באיחור|לא\s*בזמן)|(לא\s*הגשתי|לא\s*מגישים|אי\s*הגשה|באיחור|לא\s*בזמן).*?(טופס\s*101|form-?101))/i,
  },
  {
    intent: 'form-101-how-to-fill',
    canonical: '/templates/form-101',
    actionWhenNewPageSuggested: 'h1-body-faq-improvement',
    signals: ['guide-only-if-demand-outgrows-template'],
    pattern: /((איך|כיצד|מילוי|למלא).*?(טופס\s*101|form-?101)|(טופס\s*101|form-?101).*?(איך|כיצד|מילוי|למלא))/i,
  },
  {
    intent: 'form-101-print',
    canonical: '/templates/form-101',
    actionWhenNewPageSuggested: 'h1-body-faq-improvement',
    pattern: /((טופס\s*101|form-?101).*?(להורדה|הורדה|להדפסה|הדפסה|pdf|פי\s*די\s*אף|download)|(להורדה|הורדה|להדפסה|הדפסה|pdf|פי\s*די\s*אף|download).*?(טופס\s*101|form-?101))/i,
  },
  {
    intent: 'form-101-digital',
    canonical: '/templates/form-101',
    actionWhenNewPageSuggested: 'h1-body-faq-improvement',
    pattern: /((טופס\s*101|form-?101).*?(דיגיטלי|מקוון|אונליין|online)|(דיגיטלי|מקוון|אונליין|online).*?(טופס\s*101|form-?101))/i,
  },
  {
    intent: 'form-101-core',
    canonical: '/templates/form-101',
    actionWhenNewPageSuggested: 'h1-body-faq-improvement',
    pattern: /(טופס\s*101|form-?101)/i,
  },
  {
    // Bare "101" (no "טופס") with a tax-form modifier, e.g. "101 להדפסה",
    // "101 מקוון", "101 2026". In Formy's Hebrew/Israel context this is Form
    // 101 print/digital intent; route it to the canonical template. Guarded so
    // 101 is a standalone number (not part of 1016 / 5101) and requires an
    // intent modifier to avoid false positives.
    intent: 'form-101-bare-number',
    canonical: '/templates/form-101',
    actionWhenNewPageSuggested: 'h1-body-faq-improvement',
    signals: ['bare-101-number-intent'],
    pattern: /(^|[^\d])101([^\d]|$).*(להדפסה|הדפסה|להורדה|הורדה|מקוון|דיגיטלי|אונליין|online|pdf|\d{4})/i,
  },

  {
    intent: 'smart-form-builder',
    canonical: '/features/ai-form-builder',
    actionWhenNewPageSuggested: 'h1-body-faq-improvement',
    pattern: /(טופס\s*חכם|טפסים\s*חכמים|בניית\s*טופס\s*חכם|מחולל\s*טפסים?\s*חכם|בונה\s*טפסים?\s*חכם|טפסים?\s*(?:ai|בינה\s*מלאכותית))/i,
  },
  {
    intent: 'digital-signature-feature',
    canonical: '/features/digital-signature',
    actionWhenNewPageSuggested: 'h1-body-faq-improvement',
    pattern: /(חתימה\s*(?:דיגיטלית|אלקטרונית)|חתימה\s*על\s*(?:pdf|פי\s*די\s*אף)|(?:pdf|פי\s*די\s*אף).*?חתימה|דוקיוסיין|אדובי\s*סיין)/i,
  },
  {
    intent: 'qr-code-forms-feature',
    canonical: '/features/qr-code-forms',
    actionWhenNewPageSuggested: 'h1-body-faq-improvement',
    pattern: /(qr\s*code?\s*(?:form|טופס|לטופס)|(?:קוד\s*)?qr\s*לטופס|טופס\s*(?:עם\s*)?qr|ברקוד\s*לטופס|קוד\s*סריקה\s*לטופס|qr\s*לסקר|qr\s*לתפריט|מחולל\s*qr|יצירת\s*qr|קוד\s*qr\s*בעברית)/i,
  },
  {
    intent: 'customer-service-solution',
    canonical: '/solutions/customer-service-forms',
    actionWhenNewPageSuggested: 'h1-body-faq-improvement',
    pattern: /(טפסי\s*שירות\s*לקוחות|טופסי\s*שירות\s*לקוחות|טופס\s*(?:פנייה\s*)?ל?שירות\s*לקוחות|פניות\s*שירות\s*לקוחות|בקשת\s*תמיכה|טופס\s*תמיכה)/i,
  },
  {
    intent: 'purchase-order-template',
    canonical: '/templates/purchase-order-form-template',
    actionWhenNewPageSuggested: 'expanded-template-localization',
    pattern: /(טופס\s*הזמנת\s*רכש|הזמנת\s*רכש|טופס\s*רכש|purchase\s*order|po\s*form)/i,
  },
  {
    intent: 'prescription-refill-template',
    canonical: '/templates/prescription-refill-request-form-template',
    actionWhenNewPageSuggested: 'expanded-template-localization',
    pattern: /(טופס\s*(?:בקשת\s*)?חידוש\s*מרשם|בקשת\s*חידוש\s*מרשם|חידוש\s*מרשם|טופס\s*מרשם)/i,
  },
  {
    intent: 'pharmacy-industry-hub',
    canonical: '/templates/industries/pharmacy_forms',
    actionWhenNewPageSuggested: 'meta-he-enrichment',
    pattern: /(טפסי\s*בתי\s*מרקחת|טופסי\s*בתי\s*מרקחת|טפסי\s*בית\s*מרקחת|טופס\s*בית\s*מרקחת|טופס\s*בתי\s*מרקחת)/i,
  },
  {
    intent: 'performance-evaluation-template',
    canonical: '/templates/performance-evaluation-form-template',
    actionWhenNewPageSuggested: 'expanded-template-localization',
    pattern: /(טופס\s*הערכת\s*עובדים|הערכת\s*עובדים|הערכת\s*ביצועים|טופס\s*הערכת\s*ביצועים|משוב\s*ביצועים)/i,
  },
  {
    intent: 'field-trip-permission-template',
    canonical: '/templates/field-trip-permission-slip-form-template',
    actionWhenNewPageSuggested: 'expanded-template-localization',
    pattern: /(טופס\s*אישור\s*הורים\s*לטיול|אישור\s*הורים\s*לטיול|אישור\s*יציאה\s*לטיול|אישור\s*תלמידים\s*לטיול)/i,
  },
  {
    intent: 'customer-feedback-survey-template',
    canonical: '/templates/customer-feedback-and-survey-form-template',
    actionWhenNewPageSuggested: 'expanded-template-localization',
    pattern: /(סקר\s*משוב\s*לקוחות|טופס\s*משוב\s*לקוחות|סקר\s*לקוחות|סקר\s*שביעות\s*רצון\s*לקוחות)/i,
  },
  {
    intent: 'employee-feedback-survey-template',
    canonical: '/templates/employee-feedback-and-satisfaction-survey-template',
    actionWhenNewPageSuggested: 'expanded-template-localization',
    pattern: /(סקר\s*שביעות\s*רצון\s*עובדים|טופס\s*משוב\s*עובדים|סקר\s*עובדים|משוב\s*עובדים)/i,
  },
  {
    intent: 'student-absence-schools-solution',
    canonical: '/solutions/forms-for-schools',
    actionWhenNewPageSuggested: 'h1-body-faq-improvement',
    pattern: /(דיווח\s*היעדרות\s*תלמידים|טופס\s*דיווח\s*היעדרות\s*תלמידים|טפסי\s*היעדרות\s*תלמידים|אישור\s*היעדרות\s*תלמידים)/i,
  },
  {
    intent: 'complaint-forms-solution',
    canonical: '/solutions/customer-service-forms',
    actionWhenNewPageSuggested: 'h1-body-faq-improvement',
    pattern: /(טפסי\s*תלונות|טופסי\s*תלונות|תבניות\s*תלונות|טפסי\s*פניות\s*שירות)/i,
  },
  {
    intent: 'customer-complaint-template',
    canonical: '/templates/customer-complaint-form-template',
    actionWhenNewPageSuggested: 'expanded-template-localization',
    pattern: /(טופס\s*(?:תלונה|תלונות)\s*לקוחות|תלונת\s*לקוח|תלונות\s*לקוחות|טופס\s*פניות\s*לקוחות)/i,
  },
  {
    intent: 'absence-reporting-type-hub',
    canonical: '/templates/types/absence_reporting_forms',
    actionWhenNewPageSuggested: 'meta-he-enrichment',
    pattern: /(דיווח\s*היעדרות|טופס\s*דיווח\s*היעדרות|טפסי\s*היעדרות|טופסי\s*היעדרות|דוח\s*היעדרות)/i,
  },
  {
    intent: 'leave-request-template',
    canonical: '/templates/leave-request-form-template',
    actionWhenNewPageSuggested: 'expanded-template-localization',
    pattern: /(טופס\s*(?:בקשת\s*)?חופשה|בקשת\s*חופשה|טופס\s*היעדרות|בקשת\s*היעדרות|חופשה\s*לעובד)/i,
  },
]

export function inferIntent(term) {
  const normalizedTerm = String(term || '').toLowerCase()
  const exactGroup = QUERY_INTENT_GROUPS.find((group) => group.pattern.test(normalizedTerm))
  if (exactGroup) return exactGroup
  if (/(hr|גיוס|עובדי?ם|כוח\s*אדם|משאבי\s*אנוש)/i.test(term)) return { intent: 'hr-cluster' }
  if (/(סקר|שאלון|משוב|שביעות\s*רצון)/i.test(term)) return { intent: 'survey' }
  if (/(הרשמ|registration|sign\s*up)/i.test(term)) return { intent: 'registration' }
  if (/(חתימה|signature)/i.test(term)) return { intent: 'signature' }
  if (/(תבנית|template)/i.test(term)) return { intent: 'template' }
  if (/(google\s*forms|גוגל\s*פורמס)/i.test(normalizedTerm)) return { intent: 'gforms-alt' }
  return null
}

function classifyPage({ row, prev }) {
  const reasons = []
  const urlPath = toPagePath(row.term)
  const family = urlFamily(urlPath)
  reasons.push(`family:${family}`)

  const rising = prev && row.impressions > prev.impressions && (row.impressions - prev.impressions) / Math.max(prev.impressions, 1) >= 0.2
  if (rising) reasons.push('rising-impressions')

  const ectr = expectedCtr(row.position)
  const ctrGap = ectr - row.ctr
  const ctrGapRel = ectr > 0 ? ctrGap / ectr : 0

  let action
  if (row.impressions < minImpressions) {
    action = 'monitor-only'
  } else if (ctrGapRel >= 0.4 && row.position <= 20) {
    action = 'title-meta-rewrite'
  } else if (row.position >= posMin && row.position <= 30) {
    action = 'h1-body-faq-improvement'
  } else if (row.position > 30 && row.position <= posMax) {
    if (family === 'solution') action = 'h1-body-faq-improvement'
    else if (family === 'template') action = 'expanded-template-localization'
    else if (family === 'type' || family === 'industry') action = 'meta-he-enrichment'
    else action = 'internal-link-boost'
  } else {
    action = 'monitor-only'
  }

  return { action, reasons, family, ctrGap, ctrGapRel, urlPath }
}

function toPagePath(termOrUrl) {
  const s = String(termOrUrl || '').trim()
  if (!s) return ''
  try {
    const u = new URL(s)
    return u.pathname.replace(/\/+$/, '') || '/'
  } catch {
    return s.startsWith('/') ? s.replace(/\/+$/, '') || '/' : `/${s.replace(/\/+$/, '')}`
  }
}

function urlFamily(urlPath) {
  if (!urlPath) return 'unknown'
  if (urlPath === '/') return 'home'
  if (urlPath.startsWith('/solutions/')) {
    const slug = urlPath.slice('/solutions/'.length)
    return SOLUTION_SLUGS.has(slug) ? 'solution' : 'solution-missing'
  }
  if (urlPath.startsWith('/templates/types/')) return 'type'
  if (urlPath.startsWith('/templates/industries/')) return 'industry'
  if (urlPath === '/templates') return 'templates-index'
  if (urlPath.startsWith('/templates/')) return 'template'
  if (urlPath === '/integrations') return 'integrations-index'
  if (urlPath.startsWith('/integrations/')) return 'integration'
  if (urlPath === '/pricing') return 'pricing'
  if (urlPath === '/features/ai-form-builder' || urlPath === '/ai-form-builder') return 'ai-builder'
  if (urlPath === '/sitemap') return 'sitemap'
  return 'other'
}

function indexByKey(rows, key) {
  const map = new Map()
  for (const row of rows) {
    const k = key === 'term' ? row.term : row[key]
    if (!k) continue
    map.set(k, row)
  }
  return map
}

function scoreQuery(row, prev) {
  if (!isHebrew(row.term)) {
    // Drop English queries from the Hebrew/Israel loop. Israeli English
    // intent (e.g. "google forms alternative") is the rare exception; if
    // it has real impressions, it surfaces via the Pages report instead.
    return { ...row, kept: false }
  }
  if (row.impressions < minImpressions) return { ...row, kept: false }

  const inBand = row.position >= posMin && row.position <= posMax
  const proximityToPage1 = Math.max(0, 30 - Math.min(row.position, 30)) / 30 // 0..1
  const risingBoost = prev && prev.impressions > 0 ? Math.max(0, (row.impressions - prev.impressions) / prev.impressions) : 0

  // Score: impressions × in-band gate × proximity-to-page-1 + rising boost.
  const score = Math.log10(row.impressions + 1) * (inBand ? 1 : 0.3) * (0.4 + 0.6 * proximityToPage1) + risingBoost

  const { action, reasons } = classifyQuery({ row, prev })

  return {
    ...row,
    score,
    action,
    reasons,
    prevImpressions: prev?.impressions ?? null,
    deltaImpressions: prev ? row.impressions - prev.impressions : null,
    kept: true,
  }
}

function scorePage(row, prev) {
  if (row.impressions < minImpressions) return { ...row, kept: false }

  const ectr = expectedCtr(row.position)
  const ctrGap = ectr - row.ctr
  const ctrGapRel = ectr > 0 ? ctrGap / ectr : 0
  const risingBoost = prev && prev.impressions > 0 ? Math.max(0, (row.impressions - prev.impressions) / prev.impressions) : 0

  // CTR-gap pages with real impressions are the best lever.
  const score = Math.log10(row.impressions + 1) * (1 + Math.max(0, ctrGapRel)) + risingBoost

  const { action, reasons, family, urlPath } = classifyPage({ row, prev })

  return {
    ...row,
    urlPath,
    family,
    expectedCtr: ectr,
    ctrGap,
    ctrGapRel,
    score,
    action,
    reasons,
    prevImpressions: prev?.impressions ?? null,
    deltaImpressions: prev ? row.impressions - prev.impressions : null,
    kept: true,
  }
}

// ---- render ---------------------------------------------------------------

function renderReport({ queryOpps, pageOpps, args }) {
  const today = new Date().toISOString().slice(0, 10)
  const lines = []
  lines.push(`# GSC Opportunity Triage — ${today}`)
  lines.push('')
  lines.push('Generated by `client/scripts/seo-gsc-opportunities.mjs`. Promote confirmed actions into `docs/seo/decision-log/<yyyy-mm-dd>.md` before any code change.')
  lines.push('')
  lines.push('**Inputs**')
  lines.push('')
  if (args.queries) lines.push(`- Queries (current): \`${args.queries}\``)
  if (args['queries-prev']) lines.push(`- Queries (previous): \`${args['queries-prev']}\``)
  if (args.pages) lines.push(`- Pages (current): \`${args.pages}\``)
  if (args['pages-prev']) lines.push(`- Pages (previous): \`${args['pages-prev']}\``)
  lines.push(`- Filters: min-impressions=${minImpressions}, position band=[${posMin}, ${posMax}], top=${topN}`)
  lines.push('')

  if (queryOpps.length) {
    lines.push('## Query opportunities (Hebrew, Israel/Web)')
    lines.push('')
    lines.push('| # | Query | Impr. | ΔImpr. | Clicks | CTR | Pos. | Suggested action | Signals |')
    lines.push('|---|---|---:|---:|---:|---:|---:|---|---|')
    queryOpps.forEach((row, i) => {
      lines.push([
        '',
        String(i + 1),
        escapeCell(row.term),
        fmtInt(row.impressions),
        row.deltaImpressions === null ? '—' : fmtSigned(row.deltaImpressions),
        fmtInt(row.clicks),
        fmtPct(row.ctr),
        fmtFloat(row.position),
        row.action,
        row.reasons.join(', '),
        '',
      ].join(' | '))
    })
    lines.push('')
  }

  if (pageOpps.length) {
    lines.push('## Page opportunities')
    lines.push('')
    lines.push('| # | Page | Family | Impr. | ΔImpr. | Clicks | CTR | Exp. CTR | Pos. | Suggested action | Signals |')
    lines.push('|---|---|---|---:|---:|---:|---:|---:|---:|---|---|')
    pageOpps.forEach((row, i) => {
      lines.push([
        '',
        String(i + 1),
        escapeCell(row.urlPath || row.term),
        row.family,
        fmtInt(row.impressions),
        row.deltaImpressions === null ? '—' : fmtSigned(row.deltaImpressions),
        fmtInt(row.clicks),
        fmtPct(row.ctr),
        fmtPct(row.expectedCtr),
        fmtFloat(row.position),
        row.action,
        row.reasons.join(', '),
        '',
      ].join(' | '))
    })
    lines.push('')
  }

  if (!queryOpps.length && !pageOpps.length) {
    lines.push('_No rows met the filters. Lower `--min-impressions` or widen the position band._')
    lines.push('')
  }

  lines.push('## Action vocabulary')
  lines.push('')
  lines.push('- `title-meta-rewrite` / `title-meta-rewrite-or-internal-link-boost` — top of page 2 with weak CTR; rewrite `seo_title`/`seo_description` first.')
  lines.push('- `h1-body-faq-improvement` — content gap; tighten H1, intro, on-page FAQ (and only then JSON-LD FAQ).')
  lines.push('- `internal-link-boost` — page exists but isolated; add links from hubs, footer, related-templates.')
  lines.push('- `expanded-template-localization` — template page winner; update its `data/templates/content/<slug>.json` or its page override `data/templates/pages/<slug>.json`.')
  lines.push('- `meta-he-enrichment` — type/industry hub winner; update `data/forms/templates/meta.he.js`.')
  lines.push('- `new-solution-page-or-cluster-content` — sustained demand without a matching solution page.')
  lines.push('- Form 101 signals stay on `/templates/form-101`; only split an informational guide if repeated GSC demand does not fit the template page.')
  lines.push('- Smart-form queries stay on `/features/ai-form-builder`; digital-signature queries stay on `/features/digital-signature`; customer-service clusters route to `/solutions/customer-service-forms`; newly surfaced purchase-order, pharmacy, student-absence, performance, trip-permission and feedback queries route to existing template or industry pages before considering new URLs.')
  lines.push('- Exact complaint/leave-request intents stay on template pages, while broader complaint/absence clusters route to type hubs.')
  lines.push('- `monitor-only` — too little data; recheck next week.')
  lines.push('')
  return lines.join('\n')
}

function escapeCell(value) {
  return String(value || '').replace(/\|/g, '\\|').replace(/\n/g, ' ')
}
function fmtInt(n) { return Number.isFinite(n) ? Math.round(n).toLocaleString('en-US') : '—' }
function fmtSigned(n) { return Number.isFinite(n) ? (n >= 0 ? `+${fmtInt(n)}` : fmtInt(n)) : '—' }
function fmtFloat(n) { return Number.isFinite(n) ? n.toFixed(1) : '—' }
function fmtPct(n) { return Number.isFinite(n) ? `${(n * 100).toFixed(2)}%` : '—' }

// Only run the CLI when this file is executed directly (node scripts/seo-gsc-opportunities.mjs).
// When imported by the weekly loop wrapper, the exported helpers are reused without
// triggering the argv-driven main() (which would otherwise exit(1) on missing flags).
const invokedDirectly =
  Boolean(process.argv[1]) && import.meta.url === pathToFileURL(process.argv[1]).href
if (invokedDirectly) main()
