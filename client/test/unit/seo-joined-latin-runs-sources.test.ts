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

// A page's own seoTitle and seoDescription, where the source writes them as one string. Interpolations other than the
// app name can't be read here; the smoke reads those pages as built.
function pageEntries(dir: string, prefix: string): Entry[] {
  const entries: Entry[] = []
  for (const file of readdirSync(join(CLIENT, dir)).filter(name => name.endsWith('.vue') && name !== 'index.vue')) {
    const source = readFileSync(join(CLIENT, dir, file), 'utf8')
    for (const [field, name] of [['title', 'seoTitle'], ['description', 'seoDescription']] as const) {
      const texts: string[] = []
      const single = new RegExp(`const ${name} = (?:computed\\(\\(\\) => )?([\`'])([^\`'\\n]*)\\1`).exec(source)
      if (single) texts.push(single[2])
      // A flag-dependent value, computed(() => (flag ? `...` : `...`)): both branches can render, so both are read.
      const ternary = new RegExp(`const ${name} = computed\\(\\(\\) => \\([^?\\n]*\\n?\\s*\\?\\s*([\`'])([^\`'\\n]*)\\1\\s*\\n?\\s*:\\s*([\`'])([^\`'\\n]*)\\3`).exec(source)
      if (ternary) texts.push(ternary[2], ternary[4])
      for (const raw of texts) {
        const text = raw.replace(/\$\{appName(?:\.value)?\}/g, BRAND)
        if (text.includes('${')) continue
        entries.push({ path: `${prefix}/${file.replace(/\.vue$/, '')}`, field, text: field === 'title' ? withSuffix(text) : text })
      }
    }
  }
  return entries
}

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
