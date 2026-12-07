import { beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn(), delete: vi.fn() }))
vi.mock('~/api/base', () => ({ apiService: api }))
import { oidcApi } from '../../api/oidc'
import { PathSegmentError } from '../../lib/api/path-segment.js'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
beforeEach(() => Object.values(api).forEach(method => method.mockReset()))

describe('the OIDC callback call', () => {
  it('refuses a slug that is not one path segment before any request', async () => {
    for (const slug of ['../user?', '../moderator/impersonate/1?', '..', '.', '', 'a/b', undefined]) {
      await expect(oidcApi.callback(slug, { code: 'c' })).rejects.toThrow(PathSegmentError)
    }
    expect(api.get).not.toHaveBeenCalled()
  })

  it('sends a real slug as one segment, with the query as options', async () => {
    await oidcApi.callback('acme-sso', { code: 'c', state: 's' })
    expect(api.get).toHaveBeenCalledWith('/auth/acme-sso/callback', expect.objectContaining({ query: { code: 'c', state: 's' } }))
  })
})

/**
 * The page answers 404 from the server before it asks the API anything. The
 * gate is the page's own source, run as the server runs it.
 */
describe('the OIDC callback page\'s server-side 404', () => {
  const GATE = /const OIDC_SLUG = (\/.+\/)\nconst slugWellFormed = typeof route\.params\.slug === 'string' && OIDC_SLUG\.test\(route\.params\.slug\)\nif \(!slugWellFormed && import\.meta\.server\) \{\n {2}setResponseStatus\(useRequestEvent\(\), 404, 'Not Found'\)\n\}/
  it('comes before the first request', () => {
    const source = readFileSync(resolve(root, 'pages/auth/[slug]/callback.vue'), 'utf8')
    const gate = source.match(GATE)
    expect(gate, 'the gate').not.toBeNull()
    expect(gate!.index!).toBeLessThan(source.indexOf('oidcApi.callback('))
    const run = (slug: unknown) => {
      const statuses: number[] = []
      new Function('route', 'setResponseStatus', 'useRequestEvent', gate![0].replace('import.meta.server', 'true'))(
        { params: { slug } }, (_event: unknown, status: number) => statuses.push(status), () => ({}))
      return statuses
    }
    for (const slug of ['acme-sso', 'Acme_SSO2', 'a', 'x'.repeat(100)]) expect(run(slug), slug).toEqual([])
    for (const slug of ['../user?', '..', '.', 'a/b', 'a\\b', 'a?b', 'a#b', 'a%2Fb', 'a.b', '-a', 'a b', 'x'.repeat(101), '', ['a'], undefined]) {
      expect(run(slug), String(slug)).toEqual([404])
    }
  })
})
