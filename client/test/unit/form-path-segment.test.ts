import { beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn(), delete: vi.fn() }))
vi.mock('~/api/base', () => ({ apiService: api }))
import { formsApi } from '../../api/forms'
import { isFormPathSegment, isSubmissionPublicId } from '../../lib/forms/form-path-segment.js'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const read = (path: string) => readFileSync(resolve(root, path), 'utf8')

beforeEach(() => Object.values(api).forEach(method => method.mockReset()))
const requested = () => Object.values(api).flatMap(method => method.mock.calls.map(([url]) => url))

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
    formsApi.publicGet('a?c=1&d=2#e')
    formsApi.get('%2e%2e')
    formsApi.publicGet('..%2Fhealthcheck')
    formsApi.publicGet('a\\b')
    expect(api.get.mock.calls.map(([url]) => url)).toEqual([
      '/forms/a%3Fc%3D1%26d%3D2%23e',
      '/open/forms/%252e%252e',
      '/forms/..%252Fhealthcheck',
      '/forms/a%5Cb',
    ])
    for (const url of api.get.mock.calls.map(([url]) => url)) {
      expect(new URL(`https://api.example/api${url}`).pathname).toMatch(/^\/api\/(open\/)?forms\/[^/]+$/)
    }
  })

  // The API decodes "%2F" before it routes, so an encoded "/" still chooses
  // the route: "x/mobile-editor-email" would be a request for that endpoint.
  it('refuses "/", the segments a URL parser reads as "this" or "up", and empty ones', async () => {
    for (const value of ['/', 'a/b', '../healthcheck', 'x/view', 'x/mobile-editor-email', '.', '..', '', undefined, null, {}]) {
      expect(isFormPathSegment(value)).toBe(false)
      const call = formsApi.publicGet(value)
      await expect(call).rejects.toThrow(TypeError)
    }
    expect(requested()).toEqual([])
  })

  it('rejects instead of throwing, so the refusal reaches the caller\'s catch', async () => {
    let call
    expect(() => { call = formsApi.getById(undefined) }).not.toThrow()
    await expect(call).rejects.toThrow('Not a form slug or id.')
    await expect(formsApi.mobileEditorEmail(undefined)).rejects.toThrow(TypeError)
    await expect(formsApi.submissions.get('contact-form', '../../x')).rejects.toThrow(TypeError)
    await expect(formsApi.submissions.list('x/y')).rejects.toThrow(TypeError)
    expect(requested()).toEqual([])
  })

  it('encodes every form and response segment of the form API', () => {
    const id = '0f8fad5b-d9cb-469f-a165-70867728950e'
    formsApi.submissions.get('contact-form', id)
    formsApi.restore('contact-form', 3)
    formsApi.resume.open('contact-form', 'secret')
    formsApi.stripe.getAccount('contact-form')
    formsApi.mobileEditorEmail(81)
    expect(requested().sort()).toEqual([
      `/forms/contact-form/submissions/${id}`,
      '/open/forms/contact-form/restore',
      '/forms/contact-form/resume',
      '/forms/contact-form/stripe-connect/get-account',
      '/open/forms/81/mobile-editor-email',
    ].sort())
    const source = read('api/forms.js')
    expect(source).not.toMatch(/\/forms\/\$\{(?!formPathSegment\()/)
    expect(source).not.toMatch(/\/submissions\/\$\{(?!formPathSegment\()/)
  })

  it('is checked by the public form page and the form query before any fetch', () => {
    const page = read('pages/forms/[slug]/index.vue')
    expect(page).toMatch(/if \(!isFormPathSegment\(slug\)\) \{\s*throw createError\(\{ statusCode: 404/)
    expect(read('composables/query/forms/useFormDetail.js'))
      .toContain('enabled: computed(() => isFormPathSegment(toValue(slug))')
  })
})

/**
 * "?submission_id=" opens a stored response for editing. The API answers only
 * what Laravel's Str::isUuid accepts there, so the page asks for nothing else.
 */
describe('a response id from the address', () => {
  it('is what Str::isUuid accepts: 8-4-4-4-12 hex, either case, any version', () => {
    for (const value of [
      '0f8fad5b-d9cb-469f-a165-70867728950e',
      '0F8FAD5B-D9CB-469F-A165-70867728950E',
      '0f8fad5b-D9CB-469f-a165-70867728950e',
      '00000000-0000-0000-0000-000000000000',
      '01890a5d-ac96-774b-bcce-b302099a8057',
    ]) expect(isSubmissionPublicId(value)).toBe(true)
  })

  it('refuses anything else, a legacy Hashid or a repeated parameter included', () => {
    for (const value of [
      'Ab3kZ9', '81', 81, '', null, undefined,
      ['0f8fad5b-d9cb-469f-a165-70867728950e'],
      '{0f8fad5b-d9cb-469f-a165-70867728950e}',
      '0f8fad5bd9cb469fa16570867728950e',
      '0f8fad5b-d9cb-469f-a165-70867728950e\n',
      ' 0f8fad5b-d9cb-469f-a165-70867728950e',
      '0f8fad5b-d9cb-469f-a165-70867728950g',
      '../0f8fad5b-d9cb-469f-a165-70867728950e',
    ]) expect(isSubmissionPublicId(value)).toBe(false)
  })

  it('decides whether the public form loads a response at all', () => {
    expect(read('components/open/forms/OpenCompleteForm.vue')).toContain(
      'const submissionId = ref(isSubmissionPublicId(route.query.submission_id) ? route.query.submission_id : null)',
    )
  })
})

describe('the form query by id', () => {
  it('reads a ref\'s value and asks only for a form path segment', () => {
    const composable = read('composables/query/forms/useForms.js')
    expect(composable).toContain('formsApi.getById(toValue(id), requestOptions)')
    expect(composable).toContain('formsApi.publicGetById(toValue(id), requestOptions)')
    expect(composable).toContain('return isFormPathSegment(toValue(id)) &&')
  })
})
