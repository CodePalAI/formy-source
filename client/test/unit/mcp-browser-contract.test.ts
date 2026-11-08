import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { readMcpConsent, readMcpConnection, readMcpConnections, readMcpContinuation } from '~/lib/mcp/contracts.js'
import { mcpErrorKey, sanitizeMcpError } from '~/lib/mcp/errors.js'
import { mcpGrantLabelKey } from '~/lib/mcp/authority.js'
import en from '../../i18n/lang/en.json'
import he from '../../i18n/lang/he.json'
import { CLIENT_ID, CONNECTION_ID, ISSUER, REQUEST_ID, RESOURCE, connectionFixture, consentFixture } from '../utils/mcp-fixtures'

const expected = { requestId: REQUEST_ID, actorId: 7, resource: RESOURCE, issuer: ISSUER }

describe('MCP browser response contracts', () => {
  it('reads the real consent shape without retaining decision secrets or extra fields', () => {
    const consent = readMcpConsent({ ...consentFixture(), surprise_secret: 'SENTINEL' }, expected)
    expect(consent.client.id).toBe(CLIENT_ID)
    expect(consent).not.toHaveProperty('decision_token')
    expect(consent).not.toHaveProperty('surprise_secret')
    expect(consent.requested_scopes).toContain('mcp:use')
    expect(consent.requested_grants.map(grant => grant.value)).not.toContain('mcp:use')
  })

  it('accepts mandatory transport admission with no selectable domain grants', () => {
    const fixture = { ...consentFixture(), requested_scopes: ['mcp:use'], requested_grants: [] }
    const consent = readMcpConsent(fixture, expected)
    expect(consent.requested_scopes).toEqual(['mcp:use'])
    expect(consent.requested_grants).toEqual([])
  })

  it.each([
    value => { value.requested_scopes = value.requested_scopes.filter(scope => scope !== 'mcp:use') },
    value => { value.requested_scopes.push('mcp:use') },
    value => { value.requested_scopes[0] = 'mcp:other' },
    value => { value.requested_scopes[0] = 'mcp:use ' },
    value => { value.requested_scopes[0] = 'MCP:use' },
    value => { value.requested_scopes[0] = 'mcp:use\n' },
    value => { value.requested_scopes.push('unlisted.read') },
    value => { value.requested_scopes.push(1) },
    value => { value.requested_scopes.push('account.read') },
    value => { value.requested_grants.pop() },
    value => { value.requested_grants.push({ value: 'account.delete', category: 'destructive', default_granted: false }) },
    value => { value.requested_grants[0] = value.requested_grants[1] },
    value => { value.requested_grants[0].value = 'unrequested.read' },
    value => { value.requested_grants[0].value = 'mcp:use' },
    value => { value.requested_scopes[1] = value.requested_grants[0].value = 'mcp:other' },
    value => { value.requested_scopes[1] = value.requested_grants[0].value = 'account.read ' },
    value => { value.requested_scopes[1] = value.requested_grants[0].value = 'account.read\n' },
    value => { value.requested_scopes[1] = value.requested_grants[0].value = 'account.*' },
  ])('rejects unknown, missing, extra or duplicated transport/domain scope metadata', change => {
    const fixture = consentFixture()
    change(fixture)
    expect(() => readMcpConsent(fixture, expected)).toThrow('invalid_response')
  })

  it('matches the exact canonical descriptor set without relying on descriptor order', () => {
    const fixture = consentFixture()
    fixture.requested_grants.reverse()
    expect(readMcpConsent(fixture, expected).requested_grants).toEqual(fixture.requested_grants)
  })

  it.each([
    value => { value.actor.id = 8 },
    value => { value.resource = 'https://attacker.example/mcp' },
    value => { value.issuer = 'https://attacker.example' },
    value => { value.request_id = CLIENT_ID },
    value => { value.client.metadata_trusted = true },
    value => { value.default_authority.account_grants = ['account.read'] },
    value => { value.requested_grants[0].default_granted = true },
    value => { value.requested_grants[0].value = 'not-requested' },
    value => { value.requested_grants = [] },
    value => { value.expires_at = 'invalid' },
    value => { value.consent_is_operation_approval = true },
    value => { value.redirect_uri = 'javascript:alert(1)' },
  ])('fails closed for malformed or mismatched consent metadata', change => {
    const fixture = consentFixture()
    change(fixture)
    expect(() => readMcpConsent(fixture, expected)).toThrow('invalid_response')
  })

  it('requires safe list and connection envelopes, never substitutes an empty success', () => {
    expect(() => readMcpConnections({ data: [] })).toThrow('invalid_response')
    expect(() => readMcpConnections({ connections: [], has_more: 'false' })).toThrow('invalid_response')
    expect(readMcpConnections({ connections: [], has_more: false }).capabilities).toEqual({ draft_authoring: false })
    expect(readMcpConnections({ connections: [], has_more: false, capabilities: { draft_authoring: true, secret: 'SENTINEL' } }).capabilities)
      .toEqual({ draft_authoring: true })
    expect(() => readMcpConnections({ connections: [], has_more: false, capabilities: { draft_authoring: 'true' } })).toThrow('invalid_response')
    expect(() => readMcpConnections({ connections: [], has_more: false, capabilities: null })).toThrow('invalid_response')
    expect(readMcpConnection({ ...connectionFixture(), access_token: 'SENTINEL' })).not.toHaveProperty('access_token')
    expect(() => readMcpConnection({ ...connectionFixture(), consent_version: '3' })).toThrow('invalid_response')
  })

  it.each([
    ['https://client.example/callback?registered=1', 'web'],
    ['http://127.0.0.1:45219/callback', 'native'],
    ['http://[::1]:45219/callback', 'native'],
    ['com.example.assistant:/oauth/callback', 'native'],
  ])('permits only the server-bound callback %s', (callback, applicationType) => {
    const consent = { ...consentFixture(), redirect_uri: callback }
    consent.client.application_type = applicationType
    const redirect = new URL(callback)
    redirect.searchParams.set('code', 'authorization-code')
    redirect.searchParams.set('state', 'original-state')
    redirect.searchParams.set('iss', ISSUER)
    expect(readMcpContinuation({ redirect_url: redirect.href, connection_id: CONNECTION_ID }, consent, 'approve')).toBe(redirect.href)
  })

  it.each([
    'https://attacker.example/callback?code=abc',
    'javascript:alert(1)',
    'data:text/html,anything',
    'http://client.example/callback?code=abc',
    'https://client.example/other?registered=1&code=abc',
    'https://client.example/callback?registered=2&code=abc',
    'https://client.example/callback?registered=1&code=abc#fragment',
    'https://user:password@client.example/callback?registered=1&code=abc',
    'https://client.example/callback?registered=1&code=abc&unknown=x',
    'https://client.example/callback?registered=1&code=abc&code=second',
  ])('rejects an unqualified continuation %s', value => {
    const url = value.includes('?') ? `${value}&iss=${encodeURIComponent(ISSUER)}` : value
    expect(() => readMcpContinuation({ redirect_url: url, connection_id: CONNECTION_ID }, consentFixture(), 'approve'))
      .toThrow('invalid_response')
  })

  it('checks decision kind, issuer and exact native callback port', () => {
    const consent = consentFixture()
    expect(() => readMcpContinuation({
      redirect_url: `https://client.example/callback?registered=1&code=abc&iss=${encodeURIComponent('https://other.example')}`,
      connection_id: CONNECTION_ID,
    }, consent, 'approve')).toThrow('invalid_response')
    consent.client.application_type = 'native'
    consent.redirect_uri = 'http://127.0.0.1:45219/callback'
    expect(() => readMcpContinuation({
      redirect_url: `http://127.0.0.1:45220/callback?code=abc&iss=${encodeURIComponent(ISSUER)}`, connection_id: CONNECTION_ID,
    }, consent, 'approve')).toThrow('invalid_response')
  })

  it('accepts denial only on the bound callback with no connection or code', () => {
    const redirect = `https://client.example/callback?registered=1&error=access_denied&iss=${encodeURIComponent(ISSUER)}`
    expect(readMcpContinuation({ redirect_url: redirect, connection_id: null }, consentFixture(), 'deny')).toBe(redirect)
    expect(() => readMcpContinuation({ redirect_url: redirect, connection_id: CONNECTION_ID }, consentFixture(), 'approve'))
      .toThrow('invalid_response')
  })

  it('never retains or displays raw server error messages, URLs, headers or bodies', () => {
    const raw = {
      message: 'SENTINEL_DECISION_TOKEN',
      data: { error: 'consent_conflict', error_description: 'SENTINEL_PASSWORD' },
      response: { status: 409 },
      options: { headers: { Authorization: 'SENTINEL_BEARER' }, body: { handoff: 'SENTINEL_HANDOFF' } },
    }
    const error = sanitizeMcpError(raw)
    expect(error.code).toBe('consent_conflict')
    expect(error.message).toBe('consent_conflict')
    expect(JSON.stringify(error)).not.toContain('SENTINEL')
    expect(error).not.toHaveProperty('options')
    expect(mcpErrorKey(raw)).toBe('mcp.errors.consent_conflict')
    expect(sanitizeMcpError({ data: { error: 'untrusted' }, status: 500 }).code).toBe('server_error')
    expect(sanitizeMcpError(new Error('network-private-url')).code).toBe('network_error')
  })
})

describe('Canonical permission purpose translations', () => {
  it('covers every current server grant without a second client permission registry', () => {
    const source = readFileSync(new URL('../../../api/app/Service/Mcp/Contracts/Grant.php', import.meta.url), 'utf8')
    const grants = [...source.matchAll(/case\s+\w+\s*=\s*'([^']+)'/g)].map(match => match[1])
    expect(grants.length).toBeGreaterThan(0)
    for (const grant of grants) {
      const key = mcpGrantLabelKey(grant).split('.').at(-1)!
      expect(he.mcp.grants[key], grant).toBeTruthy()
      expect(en.mcp.grants[key], grant).toBeTruthy()
    }
    expect(Object.keys(he.mcp.grants).length).toBe(grants.length)
    expect(Object.keys(en.mcp.grants)).toEqual(Object.keys(he.mcp.grants))
  })
})
