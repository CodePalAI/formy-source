import { readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { FALLBACK_PLAN_MATRIX } from '../../lib/billing/plan-matrix'

/**
 * docs/seo/entity-facts.md: never type a quota. Pages read the live plan
 * matrix, and a static file that types one is pinned to api/config/plans.php
 * by a test. FALLBACK_PLAN_MATRIX is that anchor: plan-matrix-parity.test.ts
 * holds it to plans.php.
 *
 * This is the pin for the two Free quotas that blog posts, guides, help
 * articles, hubs, comparison, solution and template pages type: the signed
 * documents a month and the fields a form may have. Wherever the copy names
 * Formy's Free tier next to one of them, it must carry the live number, so a
 * change to the Free tier fails here with the line to fix instead of leaving
 * dozens of pages behind.
 */

const clientRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const free = FALLBACK_PLAN_MATRIX.tiers.free.limits

// "5 מסמכים חתומים" or "5 המסמכים החתומים", which has to say the month after it.
const ALLOWANCE = /(\d[\d,]*)\s+ה?מסמכים\s+ה?חתומים/g
// The same allowance with the month straight after the number: "עד 5 בחודש",
// "5 בכל חודש קלנדרי", "5 מסמכים בחודש", "מכסת 5 המסמכים בחודש". Unless it
// says "המסמכים", the sentence has to be about signing (see the filter
// below). "ב-1 בחודש" is a date.
const MONTHLY_ALLOWANCE = /(?<![\d,])(?<!ב-)(\d[\d,]*)\s+(?:ה?מסמכים\s+)?(?:בחודש|בכל\s+חודש)(?![\u05D0-\u05EA])/g
const SIGNING = /חתומ|חתימ/
const DOCUMENTS = /המסמכים/
// Formy's own Free tier, by name or through the help catalogue's plan names.
// A competitor's free plan is written "חינם" next to its plan's name, which
// this deliberately does not match.
const FREE_TIER = /Free|החינמי|HELP_PLAN_NAMES\.free/
// A sentence ends at a full stop, a question mark or an exclamation mark
// followed by a space, or at the end of the string literal it sits in.
const SENTENCE_BOUNDARY = /[.?!]\s|['"`\n]/g

// A form's field limit: "עד 30 שדות", "30 שדות לטופס", "30 שדות ב-Free",
// "30 שדות במסלול החינמי",
// "מוגבל ל-30 שדות", "יותר מ-30 שדות", "די ב-30 שדות", "מגבלת 30 השדות",
// "25 מתוך 30 השדות". A template's own count ("בתבנית 25 שדות", "24 השדות")
// is not a limit, and neither are calculated fields, the fields of one
// repeating item or a competitor's fill fields.
const FIELD_COUNT = /(\d+)\s+(ה?)שדות/g
const LIMIT_BEFORE = /(?:^|[\s(])(?:עד|מוגבל\s+ל-|מ-|די\s+ב-)\s*$/
const DEFINITE_LIMIT_BEFORE = /(?:מגבלת|מתוך)\s*$/
const LIMIT_AFTER = /^\s+(?:לטופס|בטופס|בכל\s+טופס|בכל\s+אחד|ב-Free|במסלול\s+החינמי)/
const NOT_A_FORM_LIMIT = /^\s+(?:מחושבים|מילוי|בכל\s+פריט|בפריט|לכל\s+פריט)/
// "המסלול החינמי מאפשר 30", with the fields named earlier in the sentence.
const ALLOWS = /(?:מאפשר|אפשר)\s+(?:עד\s+)?(\d+)(?=\s*[.,:;)])/g
// A comparison row whose label names the free plan, such as
// { feature: 'מסלול חינמי', formy: '...עד 30 שדות בטופס' }: Formy's cell
// in that row is its Free tier.
const FREE_PLAN_ROW = /^\s*\{\s*(?:feature|need):\s*'((?:[^'\\]|\\.)*)',\s*formy:\s*'((?:[^'\\]|\\.)*)'/
const FREE_PLAN_LABEL = /חינמי|Free/

function sourceFiles(dir: string, extensions: RegExp): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return sourceFiles(path, extensions)
    return extensions.test(name) ? [path] : []
  })
}

const files = [
  ...sourceFiles(resolve(clientRoot, 'data'), /\.(js|json|ts)$/),
  ...sourceFiles(resolve(clientRoot, 'pages'), /\.vue$/),
  ...sourceFiles(resolve(clientRoot, 'components'), /\.vue$/),
  resolve(clientRoot, 'i18n/lang/he.json'),
]
const sources = files.map(file => ({ file, text: readFileSync(file, 'utf8') }))

function sentenceAround(text: string, start: number, end: number) {
  let before = text.slice(Math.max(0, start - 160), start)
  const cuts = [...before.matchAll(SENTENCE_BOUNDARY)]
  if (cuts.length) {
    const last = cuts[cuts.length - 1]
    before = before.slice(last.index! + last[0].length)
  }
  let after = text.slice(end, end + 60)
  const stop = after.search(SENTENCE_BOUNDARY)
  if (stop >= 0) after = after.slice(0, stop)
  return { before, after }
}

// The sentence before this one in the same string, or '' when this one opens
// the string.
function previousSentence(text: string, start: number) {
  const window = text.slice(Math.max(0, start - 400), start)
  const cuts = [...window.matchAll(SENTENCE_BOUNDARY)]
  const last = cuts[cuts.length - 1]
  if (!last || !/^[.?!]/.test(last[0])) return ''
  const prior = cuts[cuts.length - 2]
  return window.slice(prior ? prior.index! + prior[0].length : 0, last.index! + 1)
}

function inFreePlanRow(text: string, start: number) {
  const lineStart = text.lastIndexOf('\n', start) + 1
  const lineEnd = text.indexOf('\n', start)
  const line = text.slice(lineStart, lineEnd < 0 ? undefined : lineEnd)
  const row = FREE_PLAN_ROW.exec(line)
  if (!row || !FREE_PLAN_LABEL.test(row[1])) return false
  const cellStart = row[0].length - 1 - row[2].length
  const offset = start - lineStart
  return offset >= cellStart && offset < cellStart + row[2].length
}

function lineOf(text: string, index: number) {
  return text.slice(0, index).split('\n').length
}

const typedFreeAllowances = sources.flatMap(({ file, text }) =>
  [...text.matchAll(ALLOWANCE)].flatMap((match) => {
    const start = match.index!
    const end = start + match[0].length
    const { before, after } = sentenceAround(text, start, end)
    if (!FREE_TIER.test(before) && !FREE_TIER.test(after)) return []
    return [{
      where: `${relative(clientRoot, file)}:${lineOf(text, start)}`,
      count: Number(match[1].replaceAll(',', '')),
      sentence: `${before}${match[0]}${after}`.trim(),
      after,
    }]
  }),
)

const typedMonthlyAllowances = sources.flatMap(({ file, text }) =>
  [...text.matchAll(MONTHLY_ALLOWANCE)].flatMap((match) => {
    const start = match.index!
    const end = start + match[0].length
    const { before, after } = sentenceAround(text, start, end)
    const sentence = `${before}${match[0]}${after}`
    // "מכסת 5 המסמכים בחודש" points back at a quota, and on these pages the
    // document quota is the signed one. A bare "5 בחודש" or "5 מסמכים בחודש"
    // also needs the sentence to be about signing: PandaDoc's "Free eSign"
    // has 5 documents a month too.
    if (!FREE_TIER.test(sentence) || !(SIGNING.test(sentence) || DOCUMENTS.test(match[0]))) return []
    return [{
      where: `${relative(clientRoot, file)}:${lineOf(text, start)}`,
      count: Number(match[1].replaceAll(',', '')),
      sentence: sentence.trim(),
    }]
  }),
)

function fieldLimitsIn(text: string) {
  const limits: { start: number, end: number, count: number }[] = []
  for (const match of text.matchAll(FIELD_COUNT)) {
    const start = match.index!
    const end = start + match[0].length
    const lead = text.slice(Math.max(0, start - 20), start)
    const trail = text.slice(end, end + 20)
    if (NOT_A_FORM_LIMIT.test(trail)) continue
    const isLimit = match[2]
      ? DEFINITE_LIMIT_BEFORE.test(lead)
      : LIMIT_BEFORE.test(lead) || LIMIT_AFTER.test(trail)
    if (isLimit) limits.push({ start, end, count: Number(match[1]) })
  }
  for (const match of text.matchAll(ALLOWS)) {
    const start = match.index!
    const end = start + match[0].length
    const { before, after } = sentenceAround(text, start, end)
    if (`${before}${after}`.includes('שדות')) limits.push({ start, end, count: Number(match[1]) })
  }
  return limits
}

const typedFieldLimits = sources.flatMap(({ file, text }) =>
  fieldLimitsIn(text).flatMap(({ start, end, count }) => {
    const { before, after } = sentenceAround(text, start, end)
    const namesFree = FREE_TIER.test(before) || FREE_TIER.test(after)
      || FREE_TIER.test(previousSentence(text, start))
      || inFreePlanRow(text, start)
    if (!namesFree) return []
    return [{
      where: `${relative(clientRoot, file)}:${lineOf(text, start)}`,
      count,
      sentence: `${before}${text.slice(start, end)}${after}`.trim(),
    }]
  }),
)

// The /pricing answer to "יש גרסה חינמית?" never names the tier in its own
// sentences: the question does. It is pinned by its key.
const pricingFreeAnswer: string = JSON.parse(
  readFileSync(resolve(clientRoot, 'i18n/lang/he.json'), 'utf8'),
).pricing.faq.items.free.answer
const pricingFreeAnswerLimits = fieldLimitsIn(pricingFreeAnswer)

// Two worked examples conclude that a free plan is enough under their own
// assumptions, and one of those assumptions is a field count. It is the
// example's number, not the Free limit, so it may sit below the limit but
// never above it. Each is found by a phrase of the string that holds it.
const FREE_WORKED_EXAMPLES = [
  // /blog/digital-signature-pricing-israel, scenario 1, which fits Formy Free.
  { file: 'data/seo/blog-posts.js', anchor: '200 תגובות רגילות בחודש ללא חתימה או המשך לחותם' },
  // /compare/jotform, the separate example in "when Jotform fits better".
  { file: 'data/seo/comparison-pages.js', anchor: 'שני המסלולים החינמיים יכולים להספיק' },
]

const workedExampleLimits = FREE_WORKED_EXAMPLES.map(({ file, anchor }) => {
  const { text } = sources.find(source => relative(clientRoot, source.file) === file)!
  const at = text.indexOf(anchor)
  if (at < 0) return { where: `${file}: "${anchor}"`, found: false, string: '', limits: [] }
  const lineStart = text.lastIndexOf('\n', at) + 1
  const lineEnd = text.indexOf('\n', at)
  const string = text.slice(lineStart, lineEnd < 0 ? undefined : lineEnd)
  return { where: `${file}:${lineOf(text, at)}`, found: true, string: string.trim(), limits: fieldLimitsIn(string) }
})

describe('the Free signed-document allowance typed into static copy', () => {
  it('is a monthly allowance in plans.php, which is what the copy promises', () => {
    expect(free.signed_submissions_window).toBe('month')
    expect(free.signed_submissions_limit).toBeGreaterThan(0)
  })

  it('finds the typed sentences it guards', () => {
    // Floors low enough for retired pages to leave, high enough to fail if
    // a pattern above stops matching anything.
    expect(typedFreeAllowances.length).toBeGreaterThanOrEqual(20)
    expect(typedMonthlyAllowances.length).toBeGreaterThanOrEqual(30)
  })

  it('carries the live Free number wherever the Free tier is named', () => {
    const stale = [...typedFreeAllowances, ...typedMonthlyAllowances]
      .filter(({ count }) => count !== free.signed_submissions_limit)
      .map(({ where, sentence }) => `${where}: ${sentence}`)
    expect(stale, `Free is ${free.signed_submissions_limit} signed documents a month in plans.php`).toEqual([])
  })

  it('says the allowance is per month in the same sentence', () => {
    const windowless = typedFreeAllowances
      .filter(({ after }) => !after.includes('חודש'))
      .map(({ where, sentence }) => `${where}: ${sentence}`)
    expect(windowless, 'add "בחודש" or "בכל חודש קלנדרי" after the number').toEqual([])
  })
})

describe('the Free field limit typed into static copy', () => {
  it('is a per-form limit on Free alone in plans.php', () => {
    expect(free.fields_per_form).toBeGreaterThan(0)
    for (const tier of ['lite', 'basic', 'pro', 'enterprise'] as const) {
      expect(FALLBACK_PLAN_MATRIX.tiers[tier].limits.fields_per_form, tier).toBeNull()
    }
  })

  it('finds the typed limits it guards', () => {
    expect(typedFieldLimits.length).toBeGreaterThanOrEqual(30)
    expect(pricingFreeAnswerLimits.length).toBeGreaterThanOrEqual(1)
  })

  it('carries the live Free limit wherever the Free tier is named', () => {
    const stale = typedFieldLimits
      .filter(({ count }) => count !== free.fields_per_form)
      .map(({ where, sentence }) => `${where}: ${sentence}`)
    const pricing = pricingFreeAnswerLimits
      .filter(({ count }) => count !== free.fields_per_form)
      .map(() => `i18n/lang/he.json pricing.faq.items.free.answer: ${pricingFreeAnswer}`)
    expect([...stale, ...pricing], `Free is ${free.fields_per_form} fields a form in plans.php`).toEqual([])
  })

  it('keeps the worked examples that fit a free plan within the Free limit', () => {
    for (const { where, found, string, limits } of workedExampleLimits) {
      expect(found, `${where} moved: point the anchor at the example again, or drop it if it no longer fits Free`).toBe(true)
      expect(limits.length, `${where}: the example no longer assumes a field count`).toBeGreaterThan(0)
      for (const { count } of limits) {
        expect(count, `${where}: ${string}`).toBeLessThanOrEqual(free.fields_per_form!)
      }
    }
  })
})
