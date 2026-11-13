import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import templatePageFallbacks, { ownTemplateContentHe as templateContentHe } from '../support/template-content.js'
import { pathIsInSitemapExclude } from '../../lib/seo/indexability-contract.js'

/**
 * GEN-TEMPLATESEO. Six template URLs shipped in the sitemap with an entirely empty body.
 *
 * The cause is a deliberate safety rule in template localization: a Hebrew page must
 * never inherit the upstream OpnForm record's English prose, so `resolveInheritedProse`
 * inherits the base description only when the base is already Hebrew. When a catalog entry
 * omits `description` *and* no curated Hebrew fallback exists, that correctly-cautious rule
 * resolves to '' - and the page renders its form with no supporting copy at all.
 *
 * Nothing failed loudly. The pages returned 200, carried a meta description (a separate
 * field), and looked fine in the sitemap. Verified on production 2026-08-15: five of the six
 * rendered a literally empty `<div class="nf-text">`.
 *
 * Two of those six were 301 *destinations*, so the existing duplicate-slug consolidation was
 * funnelling equity into empty pages.
 *
 * This guard fails the build if an indexable template is advertised with no body prose,
 * whether it is a new template or an old one whose copy is deleted.
 */

const root = fileURLToPath(new URL('../../', import.meta.url))

/**
 * Scoped to the effective Hebrew entries in data/templates/content/<slug>.json.
 * Each file already contains the old merged JSON/runtime/override value, so this
 * guard can scan the same content the page renders instead of reconstructing layers.
 */

const HEBREW_LETTER_PATTERN = /[\u0590-\u05FF]/g
const LATIN_LETTER_PATTERN = /[A-Za-z]/g

/** Mirrors isHebrewProse in lib/templates/template-localization.js. */
const isHebrewProse = (value: unknown): boolean => {
  if (typeof value !== 'string' || !value) return false
  const text = value.replace(/<[^>]*>/g, ' ')
  const hebrew = (text.match(HEBREW_LETTER_PATTERN) || []).length
  if (hebrew === 0) return false
  return hebrew >= (text.match(LATIN_LETTER_PATTERN) || []).length
}

/** Mirrors resolveInheritedProse in lib/templates/template-localization.js. */
const resolveInheritedProse = (translated: unknown, base: unknown) =>
  (translated === undefined && isHebrewProse(base) ? base : translated) ?? ''

describe('indexable template pages ship body prose', () => {
  const catalog = templateContentHe as Record<string, { description?: string }>
  const fallbacks = templatePageFallbacks as Record<string, { description?: string }>

  it('renders a non-empty Hebrew body on every indexable template', () => {
    const blank: string[] = []

    for (const slug of Object.keys(catalog)) {
      const path = `/templates/${slug}`
      if (pathIsInSitemapExclude(path)) continue

      const resolved = resolveInheritedProse(catalog[slug]?.description, fallbacks[slug]?.description)
      if (!String(resolved).trim()) blank.push(path)
    }

    expect(
      blank,
      'these template URLs are advertised in the sitemap but render an empty body - give them Hebrew copy or 301 them to the page that already covers the document',
    ).toEqual([])
  })

  it('never points a consolidation redirect at a page that is itself blank', () => {
    // A 301 into an empty page wastes the equity the consolidation was meant to save.
    const problems: string[] = []
    const config = readFileSync(new URL('nuxt.config.ts', `file://${root}`), 'utf8')
    const redirects = [...config.matchAll(/'\/templates\/([a-z0-9-]+)':[^\n]*?redirect: \{to: '\/templates\/([a-z0-9-]+)'/g)]

    for (const [, from, to] of redirects) {
      if (hasRuntimeOverlay(to)) continue
      if (!catalog[to]) continue

      const resolved = resolveInheritedProse(catalog[to]?.description, fallbacks[to]?.description)
      if (!String(resolved).trim()) problems.push(`/templates/${from} -> /templates/${to} (target is blank)`)
    }

    expect(problems).toEqual([])
  })

  it('never chains one template redirect into another', () => {
    // Chained 301s bleed equity and burn crawl budget.
    const config = readFileSync(new URL('nuxt.config.ts', `file://${root}`), 'utf8')
    const redirects = [...config.matchAll(/'\/templates\/([a-z0-9-]+)':[^\n]*?redirect: \{to: '\/templates\/([a-z0-9-]+)'/g)]
    const sources = new Set(redirects.map(([, from]) => from))
    const chains = redirects
      .filter(([, , to]) => sources.has(to))
      .map(([, from, to]) => `/templates/${from} -> /templates/${to}, which redirects again`)

    expect(chains).toEqual([])
  })
})
