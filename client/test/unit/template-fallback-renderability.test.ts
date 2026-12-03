import { describe, expect, it, vi } from 'vitest'

import { LEGACY_MARKETING_REDIRECTS, NOINDEXED_TEMPLATE_PATHS, pathIsInSitemapExclude, pathIsIndexableMarketingRoute } from '../../lib/seo/indexability-contract.js'
import { TEMPLATE_CONTENT_ALIASES } from '../../lib/templates/template-content-aliases.js'
import { readTemplateContentFiles } from '../../lib/templates/template-content-files.mjs'
import { apiBackedTemplateSlugs } from '../../scripts/seo/template-api-availability.mjs'
import templatePageFallbacks, { getTemplatePageFallback, ownTemplateContentHe as templateContentHe } from '../support/template-content.js'

// A template detail page (pages/templates/[slug].vue) renders only when the
// resolved template exposes structure.properties — supplied either by the live
// API or, when the API has no such template, by the local record (`fallback`) base
// (useTemplates().detail() -> getTemplatePageFallback -> mergeWithFallback).
//
// The XML sitemap advertises EVERY content-file Hebrew key. A slug that is
// advertised but resolves to neither the API nor a local fallback returns a
// hard 404 (noindex) — a real, crawlable SEO defect (found 2026-07-04 on
// /templates/work-completion-confirmation-form-template, and 2026-10-14 on
// /templates/mbti-assessment-form-template, which the upstream catalogue the
// API proxies had dropped).
//
// Two live checks run nightly and cannot run here: the sitemap smoke
// (client/scripts/seo-sitemap-smoke.mjs) samples 80 pages, and
// client/scripts/seo/template-api-availability.mjs asks the API for every
// template page that renders the API's record. This spec locks the invariants
// that ARE verifiable offline: every template page the sitemap lists renders
// from its own record or is one the nightly check asks about, every template
// redirect lands on a listed page and leaves no content file behind, the
// templates we confirmed missing from the API keep their client-side fallback,
// and the by-index overlay-merge contract holds for every fallback base.

const propertyCount = (entry: any): number =>
  Array.isArray(entry?.structure?.properties) ? entry.structure.properties.length : 0

const TEMPLATE_PAGE = /^\/templates\/([^/]+)$/

describe('template pages in the sitemap', () => {
  const files = readTemplateContentFiles()

  // The template pages sitemap.js lists, after its exclusions. The API's
  // source dates the same URLs; it adds no page without a content file.
  let listed: Promise<Set<string>> | undefined
  const listedTemplatePages = () => {
    listed ??= (async () => {
      const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue({ ok: true, json: async () => [] } as Response)
      try {
        const { default: sitemap } = await import('~/sitemap.js')
        const urls: string[] = (await sitemap.urls()).map((entry: { url: string }) => entry.url)
        return new Set(urls.filter(url => files.has(url.match(TEMPLATE_PAGE)?.[1] ?? '')))
      }
      finally {
        fetchMock.mockRestore()
      }
    })()
    return listed
  }

  it('renders each from its own record, or is one the nightly API check asks about', async () => {
    const pages = await listedTemplatePages()
    // 118 since 2026-11-26: 45 translated templates noindexed, 20 US-only ones retired.
    expect(pages.size).toBeGreaterThanOrEqual(118)

    const asked = new Set(apiBackedTemplateSlugs(files))
    const unresolved = [...pages]
      .map(url => url.match(TEMPLATE_PAGE)![1])
      .filter(slug => propertyCount(getTemplatePageFallback(slug)) === 0 && !asked.has(slug))
    expect(unresolved).toEqual([])
  })

  it('sends every template redirect to a page it lists', async () => {
    const pages = await listedTemplatePages()
    const redirects = Object.entries(LEGACY_MARKETING_REDIRECTS).filter(([source]) => TEMPLATE_PAGE.test(source))
    expect(redirects.length).toBeGreaterThan(0)

    for (const [source, destination] of redirects) {
      expect(pages.has(source), source).toBe(false)
      // A redirect may land on a translated template that is noindexed since
      // 2026-11-26 (NOINDEXED_TEMPLATES): the page still renders from its own file.
      const noindexedButRendered = (NOINDEXED_TEMPLATE_PATHS as readonly string[]).includes(destination)
        && files.has(destination.match(TEMPLATE_PAGE)?.[1] ?? '')
      // Or, for a retired US-only template (2026-11-26), on the closest Hebrew page outside /templates.
      const indexedOtherPage = !TEMPLATE_PAGE.test(destination)
        && pathIsIndexableMarketingRoute(destination) && !pathIsInSitemapExclude(destination)
      expect(pages.has(destination) || noindexedButRendered || indexedOtherPage, `${source} -> ${destination}`).toBe(true)
    }
  })

  it('keeps no content file for a redirected page, unless it is an alias source', () => {
    // A redirected page never renders, so its file is dead weight that a
    // content wave would edit for nothing (data/templates/README.md,
    // "Withdrawing a template page").
    const aliasSources = new Set(Object.values(TEMPLATE_CONTENT_ALIASES))
    const kept = Object.keys(LEGACY_MARKETING_REDIRECTS)
      .map(source => source.match(TEMPLATE_PAGE)?.[1] ?? '')
      .filter(slug => files.has(slug) && !aliasSources.has(slug))
    expect(kept).toEqual([])
  })

  it('withdraws the MBTI page for the DISC page (decision log, 2026-10-14)', async () => {
    const pages = await listedTemplatePages()
    expect(files.has('mbti-assessment-form-template')).toBe(false)
    expect(pages.has('/templates/mbti-assessment-form-template')).toBe(false)
    expect(LEGACY_MARKETING_REDIRECTS['/templates/mbti-assessment-form-template']).toBe('/templates/disc-survey-form-template')
  })
})

describe('template fallback renderability', () => {
  // Confirmed 2026-07-04 via prod probe: GET /api/templates/<slug> returns 200
  // with an EMPTY body for these — they were authored in the client
  // (content file + catalog-status + cross-links) but never seeded into the
  // API. They are advertised in /sitemap.xml, so without a local fallback
  // the detail page 404s. This pins the base that keeps them renderable.
  const API_LESS_TEMPLATE_SLUGS = ['work-completion-confirmation-form-template']

  it.each(API_LESS_TEMPLATE_SLUGS)(
    'keeps a renderable local fallback for API-less template "%s"',
    (slug) => {
      const base = getTemplatePageFallback(slug)
      expect(base, `${slug}: missing local fallback — the sitemap advertises it but the page would 404`).toBeTruthy()
      expect(
        propertyCount(base),
        `${slug}: local fallback has no structure.properties — the page cannot render`,
      ).toBeGreaterThan(0)
    },
  )

  it('gives every fallback base at least as many fields as its Hebrew overlay', () => {
    // The Hebrew content-file entry merges onto the base BY INDEX
    // (template-localization: mergeTranslatedArray over structure.properties).
    // The base supplies each field's `type`; the overlay supplies its Hebrew
    // name/placeholder. If the overlay has MORE properties than the base, the
    // trailing overlay rows merge onto nothing and render as broken, untyped
    // fields. Base >= overlay keeps every localized row anchored to a real,
    // typed base field. An overlay that types every row of its own is exempt:
    // it replaces the structure wholesale (form-101 and form-5329, whose
    // entries came from the runtime catalogue this test did not read until
    // each template moved to its own content file).
    const problems: string[] = []

    for (const [slug, base] of Object.entries(templatePageFallbacks as Record<string, any>)) {
      const overlay = (templateContentHe as Record<string, any>)[slug]
      const overlayCount = propertyCount(overlay)
      if (overlayCount === 0) continue
      if (overlay.structure.properties.every((field: any) => field?.type)) continue

      const baseCount = propertyCount(base)
      if (baseCount < overlayCount) {
        problems.push(`${slug}: base has ${baseCount} properties but the Hebrew overlay localizes ${overlayCount}`)
      }
    }

    expect(problems).toEqual([])
  })

  it('types every field in every fallback base so no field renders untyped', () => {
    // A base property without a `type` renders as a broken field (the overlay
    // never supplies a type — only Hebrew labels). Guard the whole fallback
    // layer, not just the pinned API-less templates.
    const problems: string[] = []

    for (const [slug, base] of Object.entries(templatePageFallbacks as Record<string, any>)) {
      const untypedIndexes = (base?.structure?.properties ?? [])
        .map((property: any, index: number) => (property && property.type ? -1 : index))
        .filter((index: number) => index >= 0)

      if (untypedIndexes.length) {
        problems.push(`${slug}: base properties missing a type at index(es) ${untypedIndexes.join(', ')}`)
      }
    }

    expect(problems).toEqual([])
  })
})
