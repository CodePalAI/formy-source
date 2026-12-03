import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { pathIsInSitemapExclude, STATIC_MARKETING_SITEMAP_ENTRIES } from '../../lib/seo/indexability-contract.js'
import { isFormyOwned } from '../../lib/templates/formy-owned.js'
import { readTemplateContentFiles } from '../../lib/templates/template-content-files.mjs'

// A template's content file is exactly one kind (data/templates/README.md):
// owned (the whole definition, served as is), local (a `fallback` record the
// API never had) or an overlay (`he` over the record the API serves). Whatever
// mix of kinds the files hold, each template page is in the XML sitemap once,
// and only an owned file that unlists its template takes a page out.

const KINDS = {
  owned: (file: any) => isFormyOwned(file),
  local: (file: any) => !isFormyOwned(file) && file.fallback !== undefined,
  overlay: (file: any) => !isFormyOwned(file) && file.fallback === undefined && file.he !== undefined,
} as const

const kindsOf = (file: any) => Object.entries(KINDS).filter(([, test]) => test(file)).map(([kind]) => kind)

const files: Map<string, any> = readTemplateContentFiles()
// The hubs under /templates/ (israeli-government-forms, ...) are marketing pages.
const staticUrls = new Set(STATIC_MARKETING_SITEMAP_ENTRIES.map((entry: { url: string }) => entry.url))

describe('template content files', () => {
  it('are each exactly one kind', () => {
    const problems = [...files].flatMap(([slug, file]) => {
      const kinds = kindsOf(file)
      return kinds.length === 1 ? [] : [`${slug}: ${kinds.join('+') || 'no kind'}`]
    })

    expect(files.size).toBeGreaterThan(0)
    expect(problems).toEqual([])
  })

  it('keep an owned definition apart from the keys that merge a record', () => {
    for (const [slug, file] of files) {
      if (!isFormyOwned(file)) continue
      expect(file.he, slug).toBeUndefined()
      expect(file.fallback, slug).toBeUndefined()
      expect(file.template.slug, slug).toBe(slug)
    }
  })
})

describe('the XML sitemap', () => {
  let templateUrls: string[] = []

  beforeAll(async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue({ ok: true, json: async () => [] } as Response)
    try {
      const { default: sitemap } = await import('../../sitemap.js')
      templateUrls = (await sitemap.urls())
        .map((entry: any) => entry.url)
        .filter((url: string) => /^\/templates\/[^/]+$/.test(url) && !staticUrls.has(url))
    } finally {
      fetchMock.mockRestore()
    }
  })

  afterAll(() => {
    templateUrls = []
  })

  it('lists each template page once', () => {
    expect(templateUrls.length).toBeGreaterThan(0)
    expect(new Set(templateUrls).size).toBe(templateUrls.length)
  })

  it('lists exactly the pages of the content files, less the excluded and the owned it unlists', () => {
    const expected = [...files]
      .filter(([, file]) => !(isFormyOwned(file) && file.template.publicly_listed === false))
      .map(([slug]) => `/templates/${slug}`)
      .filter(url => !pathIsInSitemapExclude(url))

    expect([...templateUrls].sort()).toEqual(expected.sort())
  })
})
