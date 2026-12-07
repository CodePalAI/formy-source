import { beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn(), delete: vi.fn() }))
vi.mock('~/api/base', () => ({ apiService: api }))
import { annualReportsApi } from '../../api/annualReports'
import { employeePortalApi } from '../../api/employeePortal'
import { paymentsApi } from '../../api/payments'
import { backofficeApi } from '../../api/backoffice'
import { studioApi } from '../../api/studio'
import { employeesApi } from '../../api/employees'
import { PathSegmentError, pathSegment } from '../../lib/api/path-segment.js'
import { isLinkToken } from '../../lib/links/link-token.js'
import { isParticipantToken } from '../../lib/signing/participant-token.js'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const require = createRequire(import.meta.url)
const requested = () => Object.values(api).flatMap(method => method.mock.calls.map(([url]) => url)).sort()
beforeEach(() => Object.values(api).forEach(method => method.mockReset()))

const MINTED = 'aB3'.repeat(16)
const MALFORMED = ['../../moderator/impersonate/1', `${'a'.repeat(47)}?`, `${'a'.repeat(47)}#`, `${'a'.repeat(47)}-`, 'a'.repeat(47), 'a'.repeat(49), '', undefined, 48]

describe('a 48-character link token in an API path', () => {
  it('is the shape Str::random(48) mints: 48 letters and digits', () => {
    expect(isLinkToken(MINTED)).toBe(true)
    for (const value of MALFORMED) expect(isLinkToken(value)).toBe(false)
  })

  it('goes out as it came in every annual report signer call, and anything else is refused before a request', async () => {
    const calls = (token: unknown) => [
      () => annualReportsApi.signer.state(token),
      () => annualReportsApi.signer.sendCode(token),
      () => annualReportsApi.signer.verify(token, {}),
      () => annualReportsApi.signer.document(token, 'x'),
      () => annualReportsApi.signer.confirmRead(token, 'x', {}),
      () => annualReportsApi.signer.sign(token, 'x', {}),
      () => annualReportsApi.signer.signedPdfStatus(token, 'x'),
      () => annualReportsApi.signer.signedPdf(token, 'x'),
    ]
    calls(MINTED).forEach(call => call())
    expect(requested()).toEqual([
      `/annual-report-signing/${MINTED}`,
      `/annual-report-signing/${MINTED}/code`,
      `/annual-report-signing/${MINTED}/document`,
      `/annual-report-signing/${MINTED}/read-confirmation`,
      `/annual-report-signing/${MINTED}/sign`,
      `/annual-report-signing/${MINTED}/signed-pdf`,
      `/annual-report-signing/${MINTED}/signed-pdf/status`,
      `/annual-report-signing/${MINTED}/verify`,
    ])
    Object.values(api).forEach(method => method.mockReset())
    for (const token of MALFORMED) {
      for (const call of calls(token)) await expect(call()).rejects.toThrow(PathSegmentError)
    }
    expect(requested()).toEqual([])
  })

  it('keeps the employee portal token and its item and file ids inside their segments', async () => {
    employeePortalApi.draft(MINTED, 7, {})
    expect(requested()).toEqual([`/employee-portal/${MINTED}/items/7/draft`])
    await expect(employeePortalApi.show('../x')).rejects.toThrow(PathSegmentError)
    await expect(employeePortalApi.file(MINTED, '../../x')).rejects.toThrow(PathSegmentError)
  })
})

describe('every other API path segment', () => {
  it('is encoded, and "", ".", "..", "/" and non-ids are refused', async () => {
    expect(pathSegment('a?b#c')).toBe('a%3Fb%23c')
    expect(pathSegment(12)).toBe('12')
    for (const value of ['', '.', '..', 'a/b', null, undefined, 1.5, {}, 'a\uD800']) expect(() => pathSegment(value)).toThrow(PathSegmentError)
    // encodeURIComponent alone, which some of these calls used, lets ".." through.
    expect(encodeURIComponent('..')).toBe('..')
    await expect(backofficeApi.enterprise.contract('..')).rejects.toThrow(PathSegmentError)
    await expect(backofficeApi.userPages('..')).rejects.toThrow(PathSegmentError)
    await expect(studioApi.runs.get(1, '../x')).rejects.toThrow(PathSegmentError)
    await expect(employeesApi.cases.get(1, '../x')).rejects.toThrow(PathSegmentError)
    expect(requested()).toEqual([])
  })

  it('wraps the payer\'s payment token too', async () => {
    paymentsApi.respondent.show('contact-form', 'tok_ABCDEFGHIJKLmnop')
    expect(requested()).toEqual(['/forms/contact-form/payments/tok_ABCDEFGHIJKLmnop'])
    await expect(paymentsApi.respondent.show('contact-form', '../x')).rejects.toThrow(PathSegmentError)
  })

  it('reads as the 404 the API would have answered, so a handler that branches on the status sees "not found"', async () => {
    const error = await employeesApi.cases.get(undefined, undefined).catch((e: unknown) => e) as PathSegmentError
    expect(error).toBeInstanceOf(TypeError)
    expect(error).toMatchObject({ name: 'PathSegmentError', status: 404, statusCode: 404, data: null })
  })
})

describe('the formy/api-path-segment lint rule', () => {
  const { RuleTester, ESLint } = require('eslint')
  const rule = require('../../eslint-rules/api-path-segment.cjs')
  Object.assign(RuleTester, { describe, it, itOnly: it.only })
  new RuleTester({ languageOptions: { ecmaVersion: 'latest', sourceType: 'module' } }).run('api-path-segment', rule, {
    valid: [
      'apiService.get(`/forms/${pathSegment(id)}/submissions/${formPathSegment(slug)}`)',
      'apiService.get(`${BASE_PATH}/users/${pathSegment(id)}`)',
      'apiService.get(`/forms/${pathSegment(id)}?page=${encodeURIComponent(page)}&q=${encodeURIComponent(q)}&n=${1}`)',
      'apiService.get(`/forms/${pathSegment(id)}?${params}`)',
      'apiService.get(`/forms/${pathSegment(id)}?a=1&${more}`)',
      'const url = `/forms/${pathSegment(a)}`\nfunction f() { return opnFetch(url) }',
      'const url = `/forms/${pathSegment(id)}`; apiService.get(url)',
      'let url = `/forms/${id}`; apiService.get(url)',
      'function f(url) { return apiService.get(url) }',
      'opnFetch(`/signing/${participantTokenSegment(token)}`)',
      'opnFetch(`/pro-offers/${linkTokenSegment(token)}`)',
      'opnFetch(url)',
      'router.push(`/forms/${slug}/show`)',
      'navigateTo(`/forms/${slug}`)',
      'postWithin(`/studio/${pathSegment(id)}/generate`, payload, 1000)',
    ],
    invalid: [
      { code: 'apiService.get(`/forms/${slug}`)', errors: [{ messageId: 'raw' }] },
      { code: 'apiService.post(`/forms/${ slug }/x`)', errors: [{ messageId: 'raw' }] },
      { code: 'apiService.post(`/forms/${\n  slug\n}/x/${\n  pathSegment(id)\n}/${other}`)', errors: [{ messageId: 'raw', line: 2 }, { messageId: 'raw', line: 5 }] },
      { code: 'opnFetch(`/forms/${encodeURIComponent(slug)}`)', errors: [{ messageId: 'raw' }] },
      { code: 'opnFetch(`/forms/x-${slug}`)', errors: [{ messageId: 'raw' }] },
      { code: 'opnFetch(`/forms/${pathSegmentish(slug)}`)', errors: [{ messageId: 'raw' }] },
      { code: '$fetch(`/forms/${a.b}`)', errors: [{ messageId: 'raw' }] },
      { code: 'app.api.put(`/automations/${rule.id}`, {})', errors: [{ messageId: 'raw' }] },
      { code: 'studioApi.request(`/x/${id}`)', errors: [{ messageId: 'raw' }] },
      { code: 'apiService.get(\'/forms/\' + slug)', errors: [{ messageId: 'concat' }] },
      { code: 'apiService.get(\'/forms\' + query)', errors: [{ messageId: 'concat' }] },
      { code: 'opnFetch(`/forms/${pathSegment(a)}/` + slug)', errors: [{ messageId: 'concat' }] },
      { code: 'const url = `/forms/${slug}/callback`; apiService.get(url)', errors: [{ messageId: 'raw', line: 1 }] },
      { code: 'const url = \'/forms/\' + slug\nopnFetch(url, {})', errors: [{ messageId: 'concat' }] },
      // A URL built in a const and sent by name, as the OIDC callback once was.
      { code: "const f = (slug, q) => { const url = `/auth/${slug}/callback${q ? '?' + q : ''}`; return apiService.get(url, {}) }", errors: [{ messageId: 'raw' }, { messageId: 'raw' }] },
      { code: 'apiService.get(`/forms/${pathSegment(id)}?page=${page}`)', errors: [{ messageId: 'query' }] },
      { code: 'apiService.get(`/x?family=${family}&a=${encodeURIComponent(a)}`)', errors: [{ messageId: 'query' }] },
      { code: 'postWithin(`/studio/${workspaceId}/generated/${pathSegment(id)}/render`, {}, 1000)', errors: [{ messageId: 'raw' }] },
    ],
  })

  it('runs on all the app code that sends requests', async () => {
    const eslint = new ESLint({ cwd: root })
    for (const file of ['api/forms.js', 'pages/signing/[token].vue', 'components/x/Y.vue', 'composables/useX.js', 'lib/x/y.js', 'stores/x.js', 'plugins/x.js', 'middleware/x.js', 'layouts/x.vue']) {
      const config = await eslint.calculateConfigForFile(resolve(root, file))
      expect(config.rules['formy/api-path-segment'], file).toEqual([2])
    }
  }, 60000)
})

/**
 * A malformed link answers 404 from the server before the page asks the API
 * anything. The gate is the page's own source, run as the server runs it.
 */
describe('a link page\'s server-side 404', () => {
  const GATE = /const tokenWellFormed = (\w+)\(token\)\nif \(!tokenWellFormed && import\.meta\.server\) \{\n {2}setResponseStatus\(useRequestEvent\(\), 404, 'Not Found'\)\n\}/
  const pages = [
    { file: 'pages/signing/[token].vue', check: isParticipantToken, valid: 'eyJwaWQiOjF9.c2ln', firstRequest: 'signingApi.' },
    { file: 'pages/annual-report/[token].vue', check: isLinkToken, valid: MINTED, firstRequest: 'annualReportsApi.signer.' },
    { file: 'pages/pro-offer/[token].vue', check: isLinkToken, valid: MINTED, firstRequest: 'opnFetch(' },
  ]
  it.each(pages)('$file', ({ file, check, valid, firstRequest }) => {
    const source = readFileSync(resolve(root, file), 'utf8')
    const gate = source.match(GATE)
    expect(gate, 'the gate').not.toBeNull()
    expect(gate!.index!).toBeLessThan(source.indexOf(firstRequest))
    const run = (token: unknown) => {
      const statuses: number[] = []
      new Function('token', gate![1], 'setResponseStatus', 'useRequestEvent', gate![0].replace('import.meta.server', 'true'))(
        token, check, (_event: unknown, status: number) => statuses.push(status), () => ({}))
      return statuses
    }
    expect(run(valid)).toEqual([])
    for (const token of ['x/../../moderator/impersonate/1', 'a?b', '']) expect(run(token)).toEqual([404])
  })
})
