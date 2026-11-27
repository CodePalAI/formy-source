import { beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() }))
vi.mock('~/api/base', () => ({ apiService: api }))
import { formsApi } from '../../api/forms'
import { isFormPathSegment } from '../../lib/forms/form-path-segment.js'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const read = (path: string) => readFileSync(resolve(root, path), 'utf8')

beforeEach(() => api.get.mockReset())

/**
 * On the server, a form page's API calls carry the API secret and the
 * visitor's session, and the router hands the page a decoded slug. A slug
 * that reached the API path as written could choose another API route.
 */
describe('a form slug or id in an API path', () => {
  it('keeps an ordinary slug or id exactly as it was', () => {
    formsApi.publicGet('contact-form-a1b2c3')
    formsApi.get('contact-form-a1b2c3')
    formsApi.view('contact-form-a1b2c3')
    formsApi.getById(81)
    formsApi.publicGetById('81')
    expect(api.get.mock.calls.map(([url]) => url)).toEqual([
      '/forms/contact-form-a1b2c3',
      '/open/forms/contact-form-a1b2c3',
      '/forms/contact-form-a1b2c3/view',
      '/open/forms/81',
      '/forms/81',
    ])
  })

  it('never lets a slug leave its path segment', () => {
    formsApi.publicGet('../healthcheck')
    formsApi.publicGet('a/b?c=1&d=2#e')
    formsApi.get('%2e%2e')
    expect(api.get.mock.calls.map(([url]) => url)).toEqual([
      '/forms/..%2Fhealthcheck',
      '/forms/a%2Fb%3Fc%3D1%26d%3D2%23e',
      '/open/forms/%252e%252e',
    ])
    for (const url of api.get.mock.calls.map(([url]) => url)) {
      expect(new URL(`https://api.example/api${url}`).pathname).toMatch(/^\/api\/(open\/)?forms\/[^/]+$/)
    }
  })

  it('refuses the segments a URL parser reads as "this" or "up", and empty ones', () => {
    for (const value of ['.', '..', '', undefined, null, {}]) {
      expect(isFormPathSegment(value)).toBe(false)
      expect(() => formsApi.publicGet(value)).toThrow(TypeError)
    }
    expect(api.get).not.toHaveBeenCalled()
  })

  it('is checked by the public form page and the form query before any fetch', () => {
    const page = read('pages/forms/[slug]/index.vue')
    expect(page).toMatch(/if \(!isFormPathSegment\(slug\)\) \{\s*throw createError\(\{ statusCode: 404/)
    expect(read('composables/query/forms/useFormDetail.js'))
      .toContain('enabled: computed(() => isFormPathSegment(toValue(slug))')
  })
})
