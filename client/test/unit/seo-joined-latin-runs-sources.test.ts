import { readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

import { blogPosts } from '../../data/seo/blog-posts.js'
import { comparisonPages } from '../../data/seo/comparison-pages.js'
import { solutionPages } from '../../data/seo/solution-pages.js'
import * as helpCatalog from '../../data/help/catalog.js'
import * as guidesCatalog from '../../data/guides/catalog.js'
import { JOINED_RUN_ALLOWLIST, joinedLatinRuns } from '../../lib/seo/joined-latin-runs.js'
import { DESKTOP_TITLE_BUDGET } from '../../lib/seo/serp-appearance.js'

// The source side of the nightly smoke's joined-run check (scripts/seo-sitemap-smoke.mjs): every Hebrew title and
// description written in the repository, checked before it ships. A title is read with the suffix it renders with.
// The coordinator's rulings of 20 Nov 2026 (19:36, item 4): shapes A, C and D never; a comma list (B) only where
// JOINED_RUN_ALLOWLIST keeps it, with its reason.
const CLIENT = resolve(__dirname, '../..')
const BRAND = 'Formy'
const withSuffix = (title: string) => (title.includes(BRAND) ? title : `${title} - ${BRAND}`)

type Entry = { path: string, field: 'title' | 'description', text: string }

function listOf(module: Record<string, unknown>) {
  return (Object.values(module).find(value => Array.isArray(value) && (value as Array<Record<string, unknown>>)[0]?.metaTitle) ?? []) as Array<Record<string, string>>
}

function dataEntries(): Entry[] {
  const entries: Entry[] = []
  const push = (path: string, title?: string, description?: string) => {
    if (title) entries.push({ path, field: 'title', text: withSuffix(title) })
    if (description) entries.push({ path, field: 'description', text: description })
  }
  for (const post of blogPosts as Array<Record<string, string>>) push(`/blog/${post.slug}`, post.metaTitle, post.metaDescription)
  for (const page of solutionPages as Array<Record<string, string>>) push(`/solutions/${page.slug}`, page.metaTitle, page.metaDescription)
  for (const page of comparisonPages as Array<Record<string, string>>) push(`/compare/${page.slug}`, page.metaTitle, page.metaDescription)
  for (const article of listOf(helpCatalog)) push(`/help/${article.slug}`, article.metaTitle, article.metaDescription)
  for (const guide of listOf(guidesCatalog)) push(`/guides/${guide.slug}`, guide.metaTitle, guide.metaDescription)
  const templates = join(CLIENT, 'data/templates/content')
  for (const file of readdirSync(templates).filter(name => name.endsWith('.json'))) {
    const walk = (node: unknown) => {
      if (!node || typeof node !== 'object') return
      for (const [key, value] of Object.entries(node as Record<string, unknown>)) {
        if (key === 'seo_title' && typeof value === 'string') push(`/templates/${file.replace(/\.json$/, '')}`, value)
        else if (key === 'seo_description' && typeof value === 'string') push(`/templates/${file.replace(/\.json$/, '')}`, undefined, value)
        else walk(value)
      }
    }
    walk(JSON.parse(readFileSync(join(templates, file), 'utf8')))
  }
  return entries
}

// A page's own seoTitle and seoDescription, where the source writes them as one string: a backtick literal (an ASCII
// apostrophe inside it is fine, as in "קפצ'ה") or a single-quoted one (with \' escapes), on its own or as both branches
// of a flag-dependent computed(() => (flag ? ... : ...)). ${appName} reads as the brand, and a ${name} of a string
// constant declared in the same file reads as that constant. Any other interpolation can't be read here: the page
// then needs a data entry (featureDataEntries) or a place in UNREADABLE_TITLES, so a miss is never silent.
const LITERAL = String.raw`(?:\`([^\`\n]*)\`|'((?:[^'\\\n]|\\.)*)')`

function literalText(match: RegExpExecArray, index: number) {
  return match[index] ?? match[index + 1]?.replace(/\\'/g, "'")
}

function pageTexts(source: string, name: string) {
  const texts: string[] = []
  const single = new RegExp(`const ${name} = (?:computed\\(\\(\\) => )?${LITERAL}`).exec(source)
  if (single) texts.push(literalText(single, 1)!)
  const ternary = new RegExp(`const ${name} = computed\\(\\(\\) => \\([^?\\n]*\\n?\\s*\\?\\s*${LITERAL}\\s*\\n?\\s*:\\s*${LITERAL}`).exec(source)
  if (ternary) texts.push(literalText(ternary, 1)!, literalText(ternary, 3)!)
  const constants = new Map(Array.from(
    source.matchAll(new RegExp(`^const (\\w+) = ${LITERAL}\\s*$`, 'gm')),
    match => [match[1], literalText(match, 2)!] as const,
  ))
  return texts.map(text => text
    .replace(/\$\{appName(?:\.value)?\}/g, BRAND)
    .replace(/\$\{(\w+)\}/g, (whole, constant) => constants.get(constant) ?? whole))
}

function pageEntries(dir: string, prefix: string): Entry[] {
  const entries: Entry[] = []
  for (const file of readdirSync(join(CLIENT, dir)).filter(name => name.endsWith('.vue') && name !== 'index.vue')) {
    const source = readFileSync(join(CLIENT, dir, file), 'utf8')
    for (const [field, name] of [['title', 'seoTitle'], ['description', 'seoDescription']] as const) {
      for (const text of pageTexts(source, name)) {
        if (text.includes('${')) continue
        entries.push({ path: `${prefix}/${file.replace(/\.vue$/, '')}`, field, text: field === 'title' ? withSuffix(text) : text })
      }
    }
  }
  return entries
}

// Pages that declare a seoTitle the source test cannot read, each with its reason. Empty: every one is read, from the
// page or from its data/seo entry.
const UNREADABLE_TITLES: Record<string, string> = {}

// Feature pages whose title and description live in data/seo/<slug>.js as PAGE ({PAGE.title} | Formy).
async function featureDataEntries(): Promise<Entry[]> {
  const entries: Entry[] = []
  for (const file of readdirSync(join(CLIENT, 'data/seo')).filter(name => name.endsWith('.js'))) {
    const slug = file.replace(/\.js$/, '')
    if (!readdirSync(join(CLIENT, 'pages/features')).includes(`${slug}.vue`)) continue
    const page = (await import(/* @vite-ignore */ join(CLIENT, 'data/seo', file))).PAGE as Record<string, unknown> | undefined
    if (typeof page?.title === 'string') entries.push({ path: `/features/${slug}`, field: 'title', text: `${page.title} | ${BRAND}` })
    if (typeof page?.description === 'string') entries.push({ path: `/features/${slug}`, field: 'description', text: page.description })
  }
  return entries
}

const ENTRIES = [
  ...dataEntries(),
  ...(await featureDataEntries()),
  ...pageEntries('pages/features', '/features'),
  ...pageEntries('pages/tools', '/tools'),
]

describe('Hebrew titles and descriptions in the repository', () => {
  it('reads a real population', () => {
    expect(ENTRIES.length).toBeGreaterThan(400)
    expect(ENTRIES.some(entry => entry.path.startsWith('/templates/'))).toBe(true)
    expect(ENTRIES.some(entry => entry.path.startsWith('/features/') && entry.field === 'title')).toBe(true)
    expect(ENTRIES.some(entry => entry.path === '/features/ai-assistants' && entry.field === 'title')).toBe(true)
  })

  // The coordinator, 21 Nov 2026 (16:09, item 4): a title neither pattern can read was skipped without a word. Every
  // feature and tool page that declares a seoTitle now yields a title entry, or is listed in UNREADABLE_TITLES.
  // The floor (17:30): a renamed `const seoTitle` would otherwise leave nothing to check and pass. 53 pages declare
  // one today (48 features, 5 tools); the floor leaves room to retire a few.
  it('reads the title of every feature and tool page that declares one', () => {
    const unread: string[] = []
    let declaring = 0
    for (const [dir, prefix] of [['pages/features', '/features'], ['pages/tools', '/tools']] as const) {
      for (const file of readdirSync(join(CLIENT, dir)).filter(name => name.endsWith('.vue') && name !== 'index.vue')) {
        if (!/const seoTitle\s*=/.test(readFileSync(join(CLIENT, dir, file), 'utf8'))) continue
        declaring++
        const path = `${prefix}/${file.replace(/\.vue$/, '')}`
        const read = ENTRIES.some(entry => entry.path === path && entry.field === 'title')
        if (read === Boolean(UNREADABLE_TITLES[path])) unread.push(`${path}: ${read ? 'read, so take it off UNREADABLE_TITLES' : 'no title entry'}`)
      }
    }
    // 46 since 2026-11-26, when seven feature pages merged into others.
    expect(declaring).toBeGreaterThanOrEqual(46)
    expect(unread).toEqual([])
  })

  it('reads both branches of a flag-dependent title', () => {
    expect(ENTRIES.filter(entry => entry.path === '/features/white-label' && entry.field === 'title')).toHaveLength(2)
  })

  // The coordinator, 21 Nov 2026 (15:28): every Hebrew title fits the desktop title budget with its suffix, in every
  // branch a flag can render. The feature and tool pages read here are the ones whose titles carry the suffix as written.
  it('keeps the feature and tool titles within the desktop budget', () => {
    const over = ENTRIES
      .filter(entry => entry.field === 'title' && /^\/(?:features|tools)\//.test(entry.path))
      .filter(entry => entry.text.length > DESKTOP_TITLE_BUDGET)
      .map(entry => `${entry.path}: ${entry.text.length} "${entry.text}"`)
    expect(over).toEqual([])
  })

  it('joins no two Latin runs across punctuation alone', () => {
    const offences: string[] = []
    for (const { path, field, text } of ENTRIES) {
      const allowed = (JOINED_RUN_ALLOWLIST as Record<string, Record<string, string>>)[path]?.[field]
      for (const hit of joinedLatinRuns(text)) {
        if (hit.shape === 'B' && allowed) continue
        offences.push(`${path} ${field} (shape ${hit.shape}): "${hit.match}" in "${text}"`)
      }
    }
    expect(offences).toEqual([])
  })
})
