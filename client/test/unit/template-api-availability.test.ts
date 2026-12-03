import { describe, expect, it, vi } from 'vitest'

import {
  apiBackedTemplateSlugs,
  servesTemplate,
  templatesMissingFromIndex,
  unservedTemplateSlugs,
} from '../../scripts/seo/template-api-availability.mjs'
import { REDIRECTED_MARKETING_PATHS } from '../../lib/seo/indexability-contract.js'
import { isFormyOwned } from '../../lib/templates/formy-owned.js'
import { readTemplateContentFiles } from '../../lib/templates/template-content-files.mjs'

const he = { name: 'שם' }
const fallback = { name: 'Name', slug: 'x', structure: { properties: [{ type: 'text' }] } }
const owned = { schema: 1, origin: 'formy', replaced: 'local_only', revamped_at: '2026-10-14', template: {} }
const files = new Map<string, Record<string, unknown>>([
  ['zeta-api', { schema: 1, he }],
  ['alpha-api', { schema: 1, he }],
  ['with-fallback', { schema: 1, he, fallback }],
  ['fallback-only', { schema: 1, fallback }],
  ['owned', owned],
])
const redirectedTemplate = REDIRECTED_MARKETING_PATHS
  .find(path => /^\/templates\/[^/]+$/.test(path))!
  .slice('/templates/'.length)

const record = (slug: string, properties = [{ type: 'text' }]) => ({ slug, structure: { properties } })

const respond = (status: number, body: unknown) => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => body,
  text: async () => (typeof body === 'string' ? body : JSON.stringify(body)),
}) as unknown as Response

describe('template API availability', () => {
  it('checks only the templates whose page needs the API\'s record', () => {
    expect(apiBackedTemplateSlugs(files)).toEqual(['alpha-api', 'zeta-api'])
  })

  it('skips a page that redirects, which never renders', () => {
    expect(redirectedTemplate).toMatch(/^[a-z0-9-]+$/)
    expect(apiBackedTemplateSlugs(new Map([...files, [redirectedTemplate, { schema: 1, he }]])))
      .toEqual(['alpha-api', 'zeta-api'])
  })

  // Exactly the pages with nothing else to render from, however many of the
  // templates Formy owns by now: an owned or local record renders without the
  // API, and a redirected page never renders.
  it('checks every real template page that has nothing else to render from', () => {
    const real = readTemplateContentFiles()
    expect(real.size).toBeGreaterThan(100)
    const checked = new Set(apiBackedTemplateSlugs(real))
    for (const [slug, entry] of real) {
      const rendersWithoutApi = isFormyOwned(entry) || entry.fallback !== undefined
        || REDIRECTED_MARKETING_PATHS.includes(`/templates/${slug}`)
      expect(checked.has(slug), slug).toBe(!rendersWithoutApi)
      if (checked.has(slug)) expect(entry.he, slug).toBeTruthy()
    }
  })

  it('names the API-backed templates the index leaves out', () => {
    expect(templatesMissingFromIndex(files, [{ slug: 'alpha-api' }, { slug: 'unrelated' }, null])).toEqual(['zeta-api'])
    expect(templatesMissingFromIndex(files, [])).toEqual(['alpha-api', 'zeta-api'])
  })

  it('counts an answer as served only when the page could render it', () => {
    expect(servesTemplate('a', record('a'))).toBe(true)
    expect(servesTemplate('a', { data: record('a') })).toBe(true)
    expect(servesTemplate('a', record('b'))).toBe(false)
    expect(servesTemplate('a', record('a', []))).toBe(false)
    expect(servesTemplate('a', { slug: 'a' })).toBe(false)
    expect(servesTemplate('a', '')).toBe(false)
    expect(servesTemplate('a', null)).toBe(false)
  })

  it('reads the index once and asks only for the templates missing from it', async () => {
    const many = new Map([
      ['listed', { schema: 1, he }],
      ['merged-out', { schema: 1, he }],
      ['gone', { schema: 1, he }],
      ['empty', { schema: 1, he }],
      ['with-fallback', { schema: 1, he, fallback }],
    ])
    const answers: Record<string, Response> = {
      'https://api.test/templates?summary=1': respond(200, [{ slug: 'listed' }]),
      'https://api.test/templates/merged-out': respond(200, record('merged-out')),
      'https://api.test/templates/gone': respond(404, { message: 'Not found' }),
      'https://api.test/templates/empty': respond(200, ''),
    }
    const fetch = vi.fn(async (url: string) => answers[url] ?? respond(500, 'unexpected'))

    await expect(unservedTemplateSlugs(many, { api: 'https://api.test/', fetch })).resolves.toEqual(['empty', 'gone'])
    expect(fetch.mock.calls.map(([url]) => url).sort()).toEqual(Object.keys(answers).sort())
    expect(fetch.mock.calls[0][1]).toMatchObject({ headers: { Accept: 'application/json' } })
  })

  it('fails rather than passing when it cannot read the API', async () => {
    const fails = (answers: Record<string, Response>) => unservedTemplateSlugs(files, {
      api: 'https://api.test',
      fetch: vi.fn(async (url: string) => answers[url] ?? respond(404, {})),
    })

    await expect(fails({ 'https://api.test/templates?summary=1': respond(503, '') }))
      .rejects.toThrow('GET https://api.test/templates answered 503')
    await expect(fails({ 'https://api.test/templates?summary=1': respond(200, { data: [] }) }))
      .rejects.toThrow('did not answer a list')
    await expect(fails({
      'https://api.test/templates?summary=1': respond(200, []),
      'https://api.test/templates/alpha-api': respond(429, ''),
    })).rejects.toThrow('GET https://api.test/templates/alpha-api answered 429')
  })
})
