import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mcpApi } from '~/api/mcp'
import { CONNECTION_ID, DECISION_TOKEN, HANDOFF, REQUEST_ID, connectionFixture, consentFixture } from '../utils/mcp-fixtures'

const fetch = vi.fn()
const options = { token: 'test-jwt', baseURL: 'https://api.example' }

beforeEach(() => {
  fetch.mockReset()
  vi.stubGlobal('$fetch', fetch)
})
afterEach(() => vi.unstubAllGlobals())

describe('MCP dedicated browser API', () => {
  it('binds only through a no-store bearer request at the API origin root', async () => {
    fetch.mockResolvedValue(consentFixture())
    await mcpApi.bind(REQUEST_ID, HANDOFF, options)
    expect(fetch).toHaveBeenCalledWith(`/mcp/consent-requests/${REQUEST_ID}/bind`, expect.objectContaining({
      baseURL: 'https://api.example', method: 'POST', body: { handoff: HANDOFF },
      headers: { Accept: 'application/json', Authorization: 'Bearer test-jwt', 'Cache-Control': 'no-store', 'Content-Type': 'application/json' },
      cache: 'no-store', credentials: 'omit', retry: 0, redirect: 'error', referrerPolicy: 'no-referrer',
    }))
  })

  it('preserves null versus [] exactly and drops unrelated properties from decisions', async () => {
    fetch.mockResolvedValue({})
    const authority = {
      account_grants: [],
      workspaces: [
        { workspace_id: 42, grants: [], forms: null },
        { workspace_id: 43, grants: ['submissions.read'], forms: [{ form_id: 81, field_ids: [] }, { form_id: 82, field_ids: null }] },
      ],
    }
    await mcpApi.decide(REQUEST_ID, {
      decision: 'approve', decision_token: DECISION_TOKEN, authority,
      connection_id: CONNECTION_ID, consent_version: 3, ignored: 'not part of contract',
    }, options)
    expect(fetch.mock.calls[0][1].body).toEqual({
      decision: 'approve', decision_token: DECISION_TOKEN, authority, connection_id: CONNECTION_ID, consent_version: 3,
    })
    expect(fetch.mock.calls[0][1].body.authority).not.toBe(authority)
    expect(fetch.mock.calls[0][1].headers['Content-Type']).toBe('application/json')
  })

  it('denies without granting authority or sending replacement parameters', async () => {
    fetch.mockResolvedValue({})
    await mcpApi.decide(REQUEST_ID, {
      decision: 'deny', decision_token: DECISION_TOKEN,
      authority: connectionFixture().authority, connection_id: CONNECTION_ID, consent_version: 3,
    }, options)
    expect(fetch.mock.calls[0][1].body).toEqual({ decision: 'deny', decision_token: DECISION_TOKEN })
  })

  it('fetches paginated safe summaries, validates shapes and does not fall back to an empty list', async () => {
    fetch.mockResolvedValue({ connections: [connectionFixture()], has_more: true })
    const result = await mcpApi.list(2, options)
    expect(result.connections).toHaveLength(1)
    expect(fetch).toHaveBeenCalledWith('/mcp/connections', expect.objectContaining({ query: { page: 2 } }))
    expect(fetch.mock.calls[0][1].headers).not.toHaveProperty('Content-Type')
    fetch.mockResolvedValue({ unexpected: [] })
    await expect(mcpApi.list(1, options)).rejects.toThrow('invalid_response')
  })

  it('uses exact consent versions for reduction and explicit DELETE for revocation', async () => {
    fetch.mockResolvedValue(connectionFixture())
    await mcpApi.reduce(CONNECTION_ID, { consent_version: 3, authority: { account_grants: [], workspaces: [] } }, options)
    expect(fetch).toHaveBeenCalledWith(`/mcp/connections/${CONNECTION_ID}/grants`, expect.objectContaining({
      method: 'PUT', body: { consent_version: 3, authority: { account_grants: [], workspaces: [] } },
      headers: { Accept: 'application/json', Authorization: 'Bearer test-jwt', 'Cache-Control': 'no-store', 'Content-Type': 'application/json' },
    }))
    fetch.mockResolvedValue(undefined)
    await mcpApi.revoke(CONNECTION_ID, options)
    expect(fetch).toHaveBeenLastCalledWith(`/mcp/connections/${CONNECTION_ID}`, expect.objectContaining({
      method: 'DELETE', body: undefined,
      headers: { Accept: 'application/json', Authorization: 'Bearer test-jwt', 'Cache-Control': 'no-store', 'Content-Type': 'application/json' },
      cache: 'no-store', credentials: 'omit', retry: 0, redirect: 'error', referrerPolicy: 'no-referrer',
    }))
  })

  it('strips the whole failed request object, not just its displayed message', async () => {
    fetch.mockRejectedValue({
      data: { error: 'consent_conflict', error_description: 'SENTINEL' },
      response: { status: 409 }, request: 'SENTINEL_URL',
      options: { body: { handoff: HANDOFF }, headers: { Authorization: 'SENTINEL' } },
    })
    const error = await mcpApi.bind(REQUEST_ID, HANDOFF, options).catch(error => error)
    expect(error).toMatchObject({ code: 'consent_conflict', status: 409 })
    expect(JSON.stringify(error)).not.toMatch(/SENTINEL|HHHH/)
    expect(error).not.toHaveProperty('options')
    expect(error).not.toHaveProperty('response')
  })

  it('does not issue requests with a missing bearer or malformed identifier', async () => {
    await expect(mcpApi.bind(REQUEST_ID, HANDOFF, { ...options, token: null })).rejects.toThrow('access_denied')
    expect(() => mcpApi.detail('../another-route', options)).toThrow('invalid_request')
    expect(fetch).not.toHaveBeenCalled()
  })
})
