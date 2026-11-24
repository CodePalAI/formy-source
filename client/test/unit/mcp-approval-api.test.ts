import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mcpApi } from '~/api/mcp'
import { MCP_OPERATION_FAILURES } from '~/lib/mcp/errors.js'

const approvalId = '01993000-0000-7000-8000-000000000004'
const decisionToken = 'b2'.repeat(32)
const options = { token: 'fixture-jwt', baseURL: 'https://api.example' }
const fetch = vi.fn()

beforeEach(() => { fetch.mockReset(); vi.stubGlobal('$fetch', fetch) })
afterEach(() => vi.unstubAllGlobals())

describe('Dedicated operation approval browser transport', () => {
  it('uses exact root paths, same bearer, no-store and no automatic retry or refresh', async () => {
    let sent
    fetch.mockImplementation((_path, request) => {
      sent = structuredClone({ ...request, headers: request.headers })
      return Promise.resolve({})
    })
    await mcpApi.bindApproval(approvalId, 'a1'.repeat(32), options)
    expect(fetch.mock.calls[0][0]).toBe(`/mcp/approvals/${approvalId}/bind`)
    expect(sent).toMatchObject({
      method: 'POST', body: { handoff: 'a1'.repeat(32) },
      baseURL: options.baseURL, cache: 'no-store', credentials: 'omit',
      redirect: 'error', referrerPolicy: 'no-referrer', retry: 0,
      headers: { Authorization: 'Bearer fixture-jwt' },
    })
    expect(fetch.mock.calls[0][1].body).toEqual({})
  })

  it('sends only the exact decision proof and current verification inputs, then clears its request object', async () => {
    let sent
    fetch.mockImplementation((_path, request) => { sent = structuredClone(request.body); return Promise.resolve({}) })
    await mcpApi.decideApproval(approvalId, {
      decision: 'approve', decision_token: decisionToken, password: 'SENTINEL_PASSWORD',
      two_factor_code: '123456', approved: true, actor: 99, preview: { message: 'not input' },
    }, options)
    expect(fetch.mock.calls[0][0]).toBe(`/mcp/approvals/${approvalId}/decision`)
    expect(sent).toEqual({
      decision: 'approve', decision_token: decisionToken, password: 'SENTINEL_PASSWORD', two_factor_code: '123456',
    })
    expect(fetch.mock.calls[0][1].body).toEqual({ decision: 'approve' })
  })

  it('never sends password or MFA fields for a denial', async () => {
    let sent
    fetch.mockImplementation((_path, request) => { sent = structuredClone(request.body); return Promise.resolve({}) })
    await mcpApi.decideApproval(approvalId, {
      decision: 'deny', decision_token: decisionToken, password: 'SENTINEL_PASSWORD', two_factor_code: '123456',
    }, options)
    expect(sent).toEqual({ decision: 'deny', decision_token: decisionToken })
  })

  it.each([
    { decision: 'approved' }, { decision_token: [decisionToken] }, { password: ['secret'] },
    { password: 'א'.repeat(513) }, { two_factor_code: '123456789' },
  ])('rejects malformed operation credentials before any network request: %j', change => {
    expect(() => mcpApi.decideApproval(approvalId, {
      decision: 'approve', decision_token: decisionToken, password: 'test', ...change,
    }, options)).toThrow('invalid_input')
    expect(fetch).not.toHaveBeenCalled()
  })

  it.each(MCP_OPERATION_FAILURES)('preserves only the allowlisted error %s and never retains secrets or raw request metadata', async code => {
    fetch.mockRejectedValue({
      data: { error: code, error_description: 'SENTINEL_PRIVATE_MESSAGE', retryable: false },
      response: { status: 403 },
      request: 'SENTINEL_URL', options: { body: { password: 'SENTINEL_PASSWORD' } },
    })
    const error = await mcpApi.decideApproval(approvalId, {
      decision: 'approve', decision_token: decisionToken, password: 'SENTINEL_PASSWORD',
    }, options).catch(error => error)
    expect(error).toMatchObject({ code, status: 403 })
    expect(JSON.stringify(error)).not.toContain('SENTINEL')
    expect(error).not.toHaveProperty('options')
    expect(error).not.toHaveProperty('cause')
    expect(fetch.mock.calls[0][1].body).toEqual({ decision: 'approve' })
  })
})
