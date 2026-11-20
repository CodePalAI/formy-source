import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import sitemapConfig from '../../sitemap.js'
import integrationMetaHe from '../../data/integrations/meta.he.js'
import { PUBLISHED_INTEGRATION_PATHS, PUBLISHED_INTEGRATION_SLUGS } from '../../lib/seo/indexability-contract.js'
import { ENTRY_PARSERS, INTEGRATION_HUB_ONLY_KEYS, withoutKeys } from '../../scripts/seo/lastmod-entry-parsers.mjs'

// Regression contract for the row-30 defect: production served /sitemap.xml
// with zero /integrations/{slug} entries while all of them were live and
// indexed, because the published set was re-derived from a live fetch of a
// third-party Notion worker on every request, and every failure path returned
// an empty list. Every guide is bundled with the app now, so the sitemap reads
// the committed set and has nothing to fetch.

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('sitemap integration URLs come from the committed contract', () => {
  it('emits every published guide exactly once, without a network call', async () => {
    const fetchMock = vi.fn().mockRejectedValue(new Error('sitemap.urls() must not fetch'))
    vi.stubGlobal('fetch', fetchMock)

    const urls = await sitemapConfig.urls()
    const integrationPaths = urls
      .map((entry: { url: string }) => entry.url)
      .filter((path: string) => path.startsWith('/integrations/'))

    expect(integrationPaths.sort()).toEqual([...PUBLISHED_INTEGRATION_PATHS].sort())
    expect(fetchMock).not.toHaveBeenCalled()
  })

  // A guide's lastmod comes from the git-derived map, dated by its own body
  // and its own metadata entry (scripts/generate-sitemap-lastmod.mjs); it is
  // never borrowed from a third party, from the build time or from the page
  // chrome every guide shares. Until 2026-10-16 none of them carried one.
  it('dates every guide', async () => {
    const urls = await sitemapConfig.urls()

    for (const path of PUBLISHED_INTEGRATION_PATHS) {
      const entry = urls.find((item: { url: string }) => item.url === path)
      expect(entry, `${path} is missing from the sitemap`).toBeTruthy()
      expect(entry.lastmod, `${path} has no lastmod`).toMatch(/^\d{4}-\d{2}-\d{2}T/)
    }
  })
})

describe('what dates a guide', () => {
  const source = readFileSync(new URL('../../data/integrations/meta.he.js', import.meta.url), 'utf8')
  const parse = ENTRY_PARSERS.integrationGuideMeta
  const slug = 'how-to-enable-slack-notifications-on-your-form'

  it('reads one entry per guide, without the card text only /integrations shows', () => {
    const entries = parse(source)
    expect([...entries.keys()].sort()).toEqual(Object.keys(integrationMetaHe).sort())
    for (const [key, body] of entries) {
      for (const field of INTEGRATION_HUB_ONLY_KEYS) expect(body, `${key}: ${field}`).not.toContain(field)
      expect(body, key).toContain('meta_title:')
    }
  })

  // The card fields are left out whatever shape their value takes, and only
  // the entry's own: a nested key of the same name is the page's content.
  it.each([
    ['a string with a comma and an escaped quote', "{\n  h1: 'A',\n  card_title: 'it\\'s ] fine, really',\n}"],
    ['an array', "{\n  h1: 'A',\n  card_steps: ['a', 'b'],\n}"],
    ['a value on the next line', "{\n  h1: 'A',\n  card_steps:\n    ['a', 'b'],\n}"],
    ['an array with comments holding brackets', "{\n  h1: 'A',\n  card_steps: [\n    'a', // ] not the end\n    'b', /* } */\n  ],\n}"],
    ['a template string over two lines', "{\n  h1: 'A',\n  card_description: `one\ntwo`,\n}"],
  ])('leaves out a card field written as %s', (_shape, entry) => {
    expect(withoutKeys(entry, INTEGRATION_HUB_ONLY_KEYS, { entryDepth: 1 })).toBe("{\n  h1: 'A',\n}")
  })

  it('keeps a nested key that shares a card field\'s name', () => {
    const entry = "{\n  h1: 'A',\n  schema: {\n    card_title: 'content',\n  },\n}"
    expect(withoutKeys(entry, INTEGRATION_HUB_ONLY_KEYS, { entryDepth: 1 })).toBe(entry)
  })

  it('re-dates a guide when its heading changes, not when its card does', () => {
    const before = parse(source).get(slug)
    const cardEdit = source.replace(`card_title: '${integrationMetaHe[slug].card_title}'`, "card_title: 'כותרת כרטיס אחרת'")
    const headingEdit = source.replace(`h1: '${integrationMetaHe[slug].h1}'`, "h1: 'כותרת אחרת'")
    expect(cardEdit).not.toBe(source)
    expect(headingEdit).not.toBe(source)
    expect(parse(cardEdit).get(slug)).toBe(before)
    expect(parse(headingEdit).get(slug)).not.toBe(before)
  })
})

describe('published integration contract', () => {
  // Every URL the sitemap advertises unconditionally must be a page we actually
  // ship Hebrew copy for; meta.he.js is what pages/integrations/[slug].vue
  // renders its title, description and H1 from.
  it('covers every committed slug with Hebrew SEO metadata', () => {
    for (const slug of PUBLISHED_INTEGRATION_SLUGS) {
      expect(integrationMetaHe[slug], `missing Hebrew meta for ${slug}`).toBeTruthy()
    }
  })

  it('has no duplicate slugs', () => {
    expect(new Set(PUBLISHED_INTEGRATION_SLUGS).size).toBe(PUBLISHED_INTEGRATION_SLUGS.length)
  })
})
