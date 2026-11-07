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
 * This is the pin for the Free signed-document allowance as blog posts,
 * guides, help articles, hubs, solution and template pages type it. Any
 * sentence that names Formy's Free tier next to "N מסמכים חתומים" must carry
 * the live number and say that the allowance renews every month, so a change
 * to the Free tier fails here with the line to fix instead of leaving dozens
 * of pages behind.
 */

const clientRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const free = FALLBACK_PLAN_MATRIX.tiers.free.limits

const ALLOWANCE = /(\d[\d,]*)\s+מסמכים\s+חתומים/g
// Formy's own Free tier, by name or through the help catalogue's plan names.
// A competitor's free plan is written "חינם" next to its plan's name, which
// this deliberately does not match.
const FREE_TIER = /Free|החינמי|HELP_PLAN_NAMES\.free/
// A sentence ends at a full stop, a question mark or an exclamation mark
// followed by a space, or at the end of the string literal it sits in.
const SENTENCE_BOUNDARY = /[.?!]\s|['"`\n]/g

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

const typedFreeAllowances = files.flatMap((file) => {
  const text = readFileSync(file, 'utf8')
  return [...text.matchAll(ALLOWANCE)].flatMap((match) => {
    const start = match.index!
    const end = start + match[0].length
    const { before, after } = sentenceAround(text, start, end)
    if (!FREE_TIER.test(before) && !FREE_TIER.test(after)) return []
    return [{
      where: `${relative(clientRoot, file)}:${text.slice(0, start).split('\n').length}`,
      count: Number(match[1].replaceAll(',', '')),
      sentence: `${before}${match[0]}${after}`.trim(),
      after,
    }]
  })
})

describe('the Free signed-document allowance typed into static copy', () => {
  it('is a monthly allowance in plans.php, which is what the copy promises', () => {
    expect(free.signed_submissions_window).toBe('month')
    expect(free.signed_submissions_limit).toBeGreaterThan(0)
  })

  it('finds the typed sentences it guards', () => {
    // A floor low enough for retired pages to leave, high enough to fail if
    // the pattern above stops matching anything.
    expect(typedFreeAllowances.length).toBeGreaterThanOrEqual(20)
  })

  it('carries the live Free number wherever the Free tier is named', () => {
    const stale = typedFreeAllowances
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
