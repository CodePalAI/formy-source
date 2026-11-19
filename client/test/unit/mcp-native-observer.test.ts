import { describe, expect, it, vi } from 'vitest'
import { createHash } from 'node:crypto'
import { createPrivateObserverState, nativeRequestKind, observeNativeCaptureEvents, readNativeControlFailure } from '../e2e/helpers/mcp-native-observer'
import { containsPrivateValue, secretVariants } from '../../../scripts/mcp-native/browser.mjs'
import { approvalFixture, APPROVAL_DECISION, APPROVAL_HANDOFF, APPROVAL_ID } from '../utils/mcp-approval-fixtures'
import { cancellationApprovalFixture, cancellationReceiptFixture } from '../utils/mcp-cancellation-fixtures'
import { authorityFixture, consentFixture, DECISION_TOKEN, HANDOFF, REQUEST_ID } from '../utils/mcp-fixtures'

const origin = 'https://localhost:9443'
const callbackOrigin = 'http://127.0.0.1:40001'
const password = 'public-observer-unit-password'
const email = 'unit@example.test'
const pendingAuthToken = 'public-observer-unit-pending-auth'
const totp = '619375'
const recovery = 'G7ac329d'
const jsonHeaders = { 'content-type': 'application/json', 'cache-control': 'private, no-store, max-age=0' }
const token = (nonce = 'initial') => `e30.${Buffer.from(JSON.stringify({
  sub: '7', iat: 2000000000, exp: 2000000240, jti: nonce,
})).toString('base64url')}.public-unit-signature`
const headers = (value = token()) => ({ authorization: `Bearer ${value}`, ...jsonHeaders })

function captureEventSource() {
  const handlers = new Map<string, Set<(value?: unknown) => void>>()
  const source = { on: vi.fn(), off: vi.fn() }
  source.on.mockImplementation((event: string, handler: (value?: unknown) => void) => {
    if (!handlers.has(event)) handlers.set(event, new Set())
    handlers.get(event)!.add(handler)
    return source
  })
  source.off.mockImplementation((event: string, handler: (value?: unknown) => void) => {
    handlers.get(event)?.delete(handler)
    return source
  })
  return {
    ...source,
    emit(event: string, value?: unknown) { for (const handler of handlers.get(event) || []) handler(value) },
    listenerCount(event: string) { return handlers.get(event)?.size || 0 },
  }
}

describe('shared capture-event fence with controlled emitters, not browser evidence', () => {
  for (const event of ['download', 'popup', 'crash', 'dialog', 'serviceworker']) {
    it(`latches ${event} on existing and later pages and cannot clear failure at close`, () => {
      for (const existing of [true, false]) {
        const page = captureEventSource()
        const context = { ...captureEventSource(), pages: vi.fn().mockReturnValue(existing ? [page] : []) }
        const fence = observeNativeCaptureEvents(context)
        expect(() => fence.healthy()).not.toThrow()
        if (!existing) context.emit('page', page)
        if (event === 'serviceworker') context.emit(event)
        else page.emit(event)
        expect(() => fence.healthy()).toThrow('MCP_NATIVE_UI_CHECK_FAILED')
        expect(() => fence.assertClean()).toThrow('MCP_NATIVE_UI_CHECK_FAILED')
        context.emit('close')
        expect(() => fence.close()).toThrow('MCP_NATIVE_UI_CHECK_FAILED')
        expect(observeNativeCaptureEvents(context)).toBe(fence)
        expect(() => fence.assertClean()).toThrow()
      }
    })
  }

  it('does not apply the neutral one-page or console policy to a product background tab', () => {
    const first = captureEventSource()
    const second = captureEventSource()
    const context = { ...captureEventSource(), pages: vi.fn().mockReturnValue([first]) }
    const fence = observeNativeCaptureEvents(context)
    context.emit('page', second)
    context.emit('page', second)
    first.emit('console')
    second.emit('console')
    expect(first.listenerCount('download')).toBe(1)
    expect(second.listenerCount('download')).toBe(1)
    expect(() => fence.healthy()).not.toThrow()
    expect(() => fence.close()).toThrow()
    context.emit('close')
    expect(() => fence.healthy()).toThrow()
    expect(() => fence.assertClean()).not.toThrow()
    expect(() => fence.close()).not.toThrow()
    expect(() => fence.close()).not.toThrow()
    expect(second.listenerCount('download')).toBe(0)
    expect(context.listenerCount('serviceworker')).toBe(0)
    expect(observeNativeCaptureEvents(context)).toBe(fence)
    expect(() => fence.healthy()).toThrow()
  })
})

function identityState() {
  const privateValues = new Set<string>()
  const raw = createPrivateObserverState({ origin, callbackOrigin, privateValues })
  const page = Object.freeze({})
  raw.registerPage(page)
  const observer = {
    ...raw,
    request(method: string, address: string, requestHeaders: Record<string, string>, body: string | null) {
      raw.request(method, address, requestHeaders, body, page)
    },
    response(method: string, address: string, status: number, requestHeaders: Record<string, string>,
      body: unknown, responseHeaders: Record<string, string>) {
      raw.response(method, address, status, requestHeaders, body, responseHeaders, page)
    },
  }
  observer.expectActor(7)
  observer.expectOwnAvatar(email)
  observer.registerUiSecret('password', password)
  observer.registerUiSecret('totp', totp)
  observer.registerUiSecret('recovery', recovery)
  return { observer, raw, page, privateValues }
}

function challengeState() {
  const result = identityState()
  result.observer.request('POST', `${origin}/api/login`, jsonHeaders, JSON.stringify({ email, password }))
  result.observer.response('POST', `${origin}/api/login`, 422, jsonHeaders,
    { requires_2fa: true, pending_auth_token: pendingAuthToken, user: { id: 7, name: 'Public unit actor', email } }, jsonHeaders)
  return result
}

function state() {
  const result = challengeState()
  // Source-shaped bookkeeping only: no native login or token verification is executed.
  result.observer.request('POST', `${origin}/api/auth/two-factor/verify`, jsonHeaders,
    JSON.stringify({ pending_auth_token: pendingAuthToken, code: totp }))
  result.observer.response('POST', `${origin}/api/auth/two-factor/verify`, 200, jsonHeaders,
    { token: token(), user: { id: 7, name: 'Public unit actor', email } }, jsonHeaders)
  return result
}

function boundApproval(cancellation = false) {
  const result = state()
  const bound = cancellation ? cancellationApprovalFixture(120) : approvalFixture()
  bound.verification.two_factor_required = true
  result.observer.allowHandoff(`${origin}/settings/mcp/approvals/${APPROVAL_ID}#handoff=${APPROVAL_HANDOFF}`)
  result.observer.request('POST', `${origin}/mcp/approvals/${APPROVAL_ID}/bind`, headers(),
    JSON.stringify({ handoff: APPROVAL_HANDOFF }))
  result.observer.response('POST', `${origin}/mcp/approvals/${APPROVAL_ID}/bind`, 200, headers(), bound, jsonHeaders)
  return { ...result, bound, handle: result.observer.approvalHandle(result.page, APPROVAL_ID) }
}

describe('exact browser endpoint classification', () => {
  for (const [method, path, expected] of [
    ['POST', '/api/login', 'login'], ['POST', '/api/auth/two-factor/verify', 'mfa'],
    ['POST', '/api/auth/refresh', 'refresh'],
    ['POST', `/mcp/consent-requests/${REQUEST_ID}/bind`, 'consent-bind'],
    ['POST', `/mcp/consent-requests/${REQUEST_ID}/decision`, 'consent-decision'],
    ['POST', `/mcp/approvals/${APPROVAL_ID}/bind`, 'approval-bind'],
    ['POST', `/mcp/approvals/${APPROVAL_ID}/decision`, 'approval-decision'],
    ['GET', '/mcp/connections?page=2', 'management'],
    ['DELETE', `/mcp/connections/${REQUEST_ID}`, 'management'],
    ['PUT', `/mcp/connections/${REQUEST_ID}/grants`, 'management'],
    ['PUT', '/api/open/forms/81/submissions/92', 'native-api'],
    ['GET', '/settings/mcp/consent', 'document'],
  ]) {
    it(`${method} ${path} is ${expected}`, () => {
      expect(nativeRequestKind(method, origin + path, origin, callbackOrigin)).toBe(expected)
    })
  }
  for (const path of [
    `/api/mcp/consent-requests/${REQUEST_ID}/bind`, `/api/mcp/approvals/${APPROVAL_ID}/decision`,
    `/mcp/approvals/${APPROVAL_ID}/decision?extra=1`, '/mcp/approvals/typed-id/bind',
    '/mcp/oauth/token', '/mcp', `/mcp/approvals/${APPROVAL_ID}/bind#proof=value`,
  ]) {
    it(`does not permit a credential-bearing alias: ${path}`, () => {
      expect(nativeRequestKind('POST', origin + path, origin, callbackOrigin)).toBe('invalid')
    })
  }
  it('permits only the actual callback origin and exact queryless completion', () => {
    expect(nativeRequestKind('GET', `${callbackOrigin}/complete`, origin, callbackOrigin)).toBe('callback')
    expect(nativeRequestKind('GET', `${callbackOrigin}/complete?fake=1`, origin, callbackOrigin)).toBe('invalid')
    expect(nativeRequestKind('GET', 'http://127.0.0.1:40002/complete', origin, callbackOrigin)).toBe('invalid')
    expect(nativeRequestKind('GET', 'https://unowned.example/test', origin, callbackOrigin)).toBe('invalid')
  })
  it('allows the actual root icon route but refuses the invented API-prefixed alias', () => {
    expect(nativeRequestKind('GET', `${origin}/_nuxt_icon/heroicons.json?icons=check`, origin)).toBe('document')
    expect(nativeRequestKind('GET', `${origin}/api/_nuxt_icon/heroicons.json?icons=check`, origin)).toBe('invalid')
    expect(nativeRequestKind('GET', `${origin}/api/_nuxt_icon`, origin)).toBe('invalid')
  })
})

describe('exact seeded identity fields, not a general private-data exemption', () => {
  it('allows source-shaped MFA and the bare current-user resource without removing the private email', () => {
    const { observer, privateValues } = state()
    const user = { id: 7, name: 'Public unit actor', email, two_factor_enabled: true }
    observer.request('GET', `${origin}/api/user`, headers(), null)
    observer.response('GET', `${origin}/api/user`, 200, headers(), user, jsonHeaders)
    observer.assertClean()
    expect(user.email).toBe(email)
    expect(privateValues.has(email)).toBe(true)
    privateValues.add(email)
    observer.assertClean()
    expect(containsPrivateValue(Buffer.from(`private output ${email}`), privateValues)).toBe(true)
  })

  it('binds the exact actor and email before the journey and never replaces either identity', () => {
    const { observer } = identityState()
    expect(() => observer.expectActor(8)).toThrow('MCP_NATIVE_UI_CHECK_FAILED')
    expect(() => observer.expectOwnAvatar('other@example.test')).toThrow('MCP_NATIVE_UI_CHECK_FAILED')
    expect(() => observer.expectOwnAvatar(email)).toThrow('MCP_NATIVE_UI_CHECK_FAILED')
  })

  it('refuses wrong login email, duplicate fields and aliases rather than walking an envelope', () => {
    for (const body of [
      { email: 'other@example.test', password },
      { email, password, copy: email },
      { email, password, nested: { email } },
    ]) expect(() => identityState().observer.request('POST', `${origin}/api/login`, jsonHeaders, JSON.stringify(body)))
      .toThrow('MCP_NATIVE_UI_CHECK_FAILED')
    for (const path of ['/api/login?extra=1', '/api/login/alias']) {
      expect(() => identityState().observer.request('POST', origin + path, jsonHeaders, JSON.stringify({ email, password })))
        .toThrow('MCP_NATIVE_UI_CHECK_FAILED')
    }
  })

  it('requires the actual pending422 phase and exact identity instead of accepting login200', () => {
    const response = { requires_2fa: true, pending_auth_token: pendingAuthToken, user: { id: 7, name: 'Public unit actor', email } }
    expect(() => identityState().observer.response('POST', `${origin}/api/login`, 422, jsonHeaders, response, jsonHeaders))
      .toThrow('MCP_NATIVE_UI_CHECK_FAILED')
    for (const [status, body] of [
      [200, { ...response, token: token() }],
      [422, { ...response, requires_2fa: false }],
      [422, { ...response, user: { ...response.user, id: 8 } }],
      [422, { ...response, user: { ...response.user, email: 'other@example.test' } }],
      [422, { ...response, user: { ...response.user, copy: email } }],
      [422, { ...response, extra: { email } }],
    ] as const) {
      const { observer } = identityState()
      observer.request('POST', `${origin}/api/login`, jsonHeaders, JSON.stringify({ email, password }))
      expect(() => observer.response('POST', `${origin}/api/login`, status, jsonHeaders, body, jsonHeaders))
        .toThrow('MCP_NATIVE_UI_CHECK_FAILED')
    }
  })

  it('requires the matching pending MFA request, issued session and same actor before allowing user.email', () => {
    const response = { token: token(), user: { id: 7, name: 'Public unit actor', email } }
    expect(() => challengeState().observer.response('POST', `${origin}/api/auth/two-factor/verify`, 200,
      jsonHeaders, response, jsonHeaders)).toThrow('MCP_NATIVE_UI_CHECK_FAILED')
    expect(() => challengeState().observer.request('POST', `${origin}/api/auth/two-factor/verify`, jsonHeaders,
      JSON.stringify({ pending_auth_token: 'unobserved-pending-token', code: totp }))).toThrow('MCP_NATIVE_UI_CHECK_FAILED')
    for (const [status, body] of [
      [422, response],
      [200, { ...response, token: undefined }],
      [200, { ...response, user: { ...response.user, id: 8 } }],
      [200, { ...response, user: { ...response.user, email: 'other@example.test' } }],
      [200, { ...response, user: { ...response.user, nested: { email } } }],
      [200, { ...response, extra: email }],
    ] as const) {
      const { observer } = challengeState()
      observer.request('POST', `${origin}/api/auth/two-factor/verify`, jsonHeaders,
        JSON.stringify({ pending_auth_token: pendingAuthToken, code: totp }))
      expect(() => observer.response('POST', `${origin}/api/auth/two-factor/verify`, status, jsonHeaders, body, jsonHeaders))
        .toThrow('MCP_NATIVE_UI_CHECK_FAILED')
    }
  })

  it('allows no current-user alias, nested wrapper, wrong actor, wrong status or unknown native session', () => {
    const user = { id: 7, name: 'Public unit actor', email }
    for (const [method, path, status, requestHeaders, body] of [
      ['GET', '/api/user?extra=1', 200, headers(), user],
      ['GET', '/api/user/alias', 200, headers(), user],
      ['POST', '/api/user', 200, headers(), user],
      ['GET', '/api/user', 201, headers(), user],
      ['GET', '/api/user', 200, headers(token('unobserved')), user],
      ['GET', '/api/user', 200, {}, user],
      ['GET', '/api/user', 200, headers(), { ...user, id: 8 }],
      ['GET', '/api/user', 200, headers(), { ...user, email: 'other@example.test' }],
      ['GET', '/api/user', 200, headers(), { data: user }],
      ['GET', '/api/user', 200, headers(), { ...user, extra: email }],
      ['GET', '/api/user', 200, headers(), { ...user, nested: { email } }],
    ] as const) {
      expect(() => state().observer.response(method, origin + path, status, requestHeaders, body, jsonHeaders))
        .toThrow('MCP_NATIVE_UI_CHECK_FAILED')
    }
    expect(() => identityState().observer.response('GET', `${origin}/api/user`, 200, headers(), user, jsonHeaders))
      .toThrow('MCP_NATIVE_UI_CHECK_FAILED')
  })

  for (const sink of ['console', 'page-error', 'DOM', 'storage', 'script', 'output-file']) {
    it(`still rejects the same email in an unapproved ${sink} observation`, () => {
      const { observer } = state()
      observer.publicObservation({ [sink]: email })
      expect(() => observer.assertClean()).toThrow('MCP_NATIVE_UI_CHECK_FAILED')
    })
  }
})

describe('short-secret privacy', () => {
  for (const [kind, secret] of [['totp', totp], ['recovery', recovery]] as const) {
    for (const [index, variant] of secretVariants(secret).entries()) {
      it(`detects ${kind} variant${index} in an observed public sink`, () => {
        const { observer } = state()
        observer.publicObservation(`public prefix ${variant} public suffix`)
        expect(() => observer.assertClean()).toThrow('MCP_NATIVE_UI_CHECK_FAILED')
      })
    }
  }
  it('retroactively detects a value learned after a console observation', () => {
    const { observer } = state()
    observer.publicObservation('earlier console: 837519')
    observer.assertClean()
    observer.registerUiSecret('totp', '837519')
    expect(() => observer.assertClean()).toThrow('MCP_NATIVE_UI_CHECK_FAILED')
  })
  it('permits the registered password only in the exact login field', () => {
    const { observer } = identityState()
    observer.request('POST', `${origin}/api/login`, jsonHeaders, JSON.stringify({ email: 'unit@example.test', password }))
    observer.assertClean()
    expect(() => identityState().observer.request('POST', `${origin}/api/login`, jsonHeaders,
      JSON.stringify({ email, password, unrelated: password }))).toThrow('MCP_NATIVE_UI_CHECK_FAILED')
  })
  it('rejects credential echoes on ordinary native APIs or extra MCP fields', () => {
    const { observer } = boundApproval()
    expect(() => observer.request('POST', `${origin}/api/user`, headers(), JSON.stringify({ code: totp })))
      .toThrow('MCP_NATIVE_UI_CHECK_FAILED')
    expect(() => observer.request('POST', `${origin}/mcp/approvals/${APPROVAL_ID}/decision`, headers(),
      JSON.stringify({ decision: 'approve', decision_token: APPROVAL_DECISION, password, two_factor_code: totp, other: recovery })))
      .toThrow('MCP_NATIVE_UI_CHECK_FAILED')
  })
  it('counts rather than disables first-party telemetry', () => {
    const { observer } = state()
    expect(() => observer.request('POST', `${origin}/api/journey/events`, headers(), '{}'))
      .toThrow('MCP_NATIVE_UI_CHECK_FAILED')
    expect(observer.counts().telemetry_requests).toBe(1)
  })
  it('rejects wrong-length codes and bounds retained private observations', () => {
    const { observer } = state()
    expect(() => observer.registerUiSecret('totp', '12345')).toThrow('MCP_NATIVE_UI_CHECK_FAILED')
    expect(() => observer.registerUiSecret('recovery', '123456789')).toThrow('MCP_NATIVE_UI_CHECK_FAILED')
    expect(() => observer.publicObservation('x'.repeat(1024 * 1024 + 1))).toThrow('MCP_NATIVE_UI_CHECK_FAILED')
  })
})

describe('exact session/proof and authority witnesses', () => {
  it('accepts the same bound native JWT/proof with current password and actual-required MFA fields', () => {
    const { observer, handle } = boundApproval()
    const witness = observer.nativeSessionWitness()
    observer.assertBoundSession(handle, witness)
    observer.request('POST', `${origin}/mcp/approvals/${APPROVAL_ID}/decision`, headers(),
      JSON.stringify({ decision: 'approve', decision_token: APPROVAL_DECISION, password, two_factor_code: totp }))
    observer.assertClean()
    expect(observer.counts().decisions).toBe(1)
    expect(observer.approval(handle).twoFactorRequired).toBe(true)
  })
  it('rejects proof confusion and a decision after real-observed native token rotation', () => {
    const { observer } = boundApproval()
    const witness = observer.nativeSessionWitness()
    expect(() => observer.request('POST', `${origin}/mcp/approvals/${APPROVAL_ID}/decision`, headers(),
      JSON.stringify({ decision: 'deny', decision_token: 'e9'.repeat(32) }))).toThrow('MCP_NATIVE_UI_CHECK_FAILED')
    observer.response('POST', `${origin}/api/auth/refresh`, 200, headers(), { token: token('rotated') }, jsonHeaders)
    expect(observer.hasRefreshed(witness)).toBe(true)
    expect(() => observer.request('POST', `${origin}/mcp/approvals/${APPROVAL_ID}/decision`, headers(),
      JSON.stringify({ decision: 'deny', decision_token: APPROVAL_DECISION }))).toThrow('MCP_NATIVE_UI_CHECK_FAILED')
  })
  it('denial omits password and MFA rather than exempting them on a decision endpoint', () => {
    const { observer } = boundApproval()
    observer.request('POST', `${origin}/mcp/approvals/${APPROVAL_ID}/decision`, headers(),
      JSON.stringify({ decision: 'deny', decision_token: APPROVAL_DECISION }))
    expect(() => observer.request('POST', `${origin}/mcp/approvals/${APPROVAL_ID}/decision`, headers(),
      JSON.stringify({ decision: 'deny', decision_token: APPROVAL_DECISION, password, two_factor_code: totp })))
      .toThrow('MCP_NATIVE_UI_CHECK_FAILED')
  })
  it('uses the actual earlier source horizon and keeps cancellation own receipt separate', () => {
    const { observer, bound, handle } = boundApproval(true)
    if (!('expires_no_later_than' in bound.preview)) throw new Error('Missing cancellation source horizon.')
    expect(observer.approval(handle).deadline).toBe(Date.parse(bound.preview.expires_no_later_than))
    observer.request('POST', `${origin}/mcp/approvals/${APPROVAL_ID}/decision`, headers(),
      JSON.stringify({ decision: 'approve', decision_token: APPROVAL_DECISION, password, two_factor_code: totp }))
    const receipt = cancellationReceiptFixture()
    observer.response('POST', `${origin}/mcp/approvals/${APPROVAL_ID}/decision`, 200, headers(), receipt, jsonHeaders)
    expect(observer.decision(handle).ownReceipt).toEqual(receipt)
    expect(observer.decision(handle).ownReceipt).not.toHaveProperty('target_receipt_at_commit')
  })
  it('does not accept null/all fields or changed grants instead of the exact selected authority', () => {
    const { observer } = state()
    const bound = { ...consentFixture(), resource: `${origin}/mcp`, issuer: origin,
      client: { ...consentFixture().client, application_type: 'native' }, redirect_uri: `${callbackOrigin}/callback` }
    observer.allowHandoff(`${origin}/settings/mcp/consent?request_id=${REQUEST_ID}#handoff=${HANDOFF}`)
    observer.request('POST', `${origin}/mcp/consent-requests/${REQUEST_ID}/bind`, headers(),
      JSON.stringify({ handoff: HANDOFF }))
    observer.response('POST', `${origin}/mcp/consent-requests/${REQUEST_ID}/bind`, 200, headers(), bound, jsonHeaders)
    const authority = authorityFixture()
    observer.expectAuthority(authority)
    observer.request('POST', `${origin}/mcp/consent-requests/${REQUEST_ID}/decision`, headers(),
      JSON.stringify({ decision: 'approve', decision_token: DECISION_TOKEN, authority }))
    const enlarged = { ...authority, workspaces: [{ ...authority.workspaces[0], forms: null }] }
    expect(() => observer.request('POST', `${origin}/mcp/consent-requests/${REQUEST_ID}/decision`, headers(),
      JSON.stringify({ decision: 'approve', decision_token: DECISION_TOKEN, authority: enlarged })))
      .toThrow('MCP_NATIVE_UI_CHECK_FAILED')
  })

  describe('page-owned immutable review handles and real HTTP failures', () => {
    it('keeps source and control proofs separate across two observed pages', () => {
      const { raw, page, handle, observer } = boundApproval()
      const otherPage = Object.freeze({})
      raw.registerPage(otherPage)
      const control = cancellationApprovalFixture(120)
      const id = 'f7754eb2-4d2b-4822-9eaa-4074b215ae40'
      control.approval_id = id
      control.decision_token = 'a4'.repeat(32)
      control.verification.two_factor_required = true
      raw.allowHandoff(`${origin}/settings/mcp/approvals/${id}#handoff=${APPROVAL_HANDOFF}`)
      raw.request('POST', `${origin}/mcp/approvals/${id}/bind`, headers(),
        JSON.stringify({ handoff: APPROVAL_HANDOFF }), otherPage)
      raw.response('POST', `${origin}/mcp/approvals/${id}/bind`, 200, headers(), control, jsonHeaders, otherPage)
      const controlHandle = raw.approvalHandle(otherPage, id)
      expect(Object.isFrozen(handle)).toBe(true)
      expect(Object.keys(handle)).toEqual([])
      expect(controlHandle).not.toBe(handle)
      expect(raw.approval(handle).id).toBe(APPROVAL_ID)
      expect(raw.approval(controlHandle).id).toBe(id)
      expect(() => raw.assertApprovalPage(handle, otherPage)).toThrow()
      expect(() => raw.approvalHandle(page, id)).toThrow()
      expect(() => raw.approval({})).toThrow()
      expect(() => raw.request('POST', `${origin}/mcp/approvals/${APPROVAL_ID}/decision`, headers(),
        JSON.stringify({ decision: 'deny', decision_token: APPROVAL_DECISION }), otherPage)).toThrow()
      raw.request('POST', `${origin}/mcp/approvals/${id}/decision`, headers(),
        JSON.stringify({ decision: 'deny', decision_token: control.decision_token }), otherPage)
      raw.response('POST', `${origin}/mcp/approvals/${id}/decision`, 409, headers(), {
        error: 'stale_proposal', error_description: 'The proposal is stale.', retryable: false,
      }, jsonHeaders, otherPage)
      observer.request('POST', `${origin}/mcp/approvals/${APPROVAL_ID}/decision`, headers(),
        JSON.stringify({ decision: 'deny', decision_token: APPROVAL_DECISION }))
      observer.response('POST', `${origin}/mcp/approvals/${APPROVAL_ID}/decision`, 403, headers(), {
        error: 'revoked', error_description: 'Delegated authority is no longer valid.', retryable: false,
      }, jsonHeaders)
      expect(raw.decision(controlHandle).code).toBe('stale_proposal')
      expect(raw.decision(handle).code).toBe('revoked')
      expect(Object.isFrozen(raw.decision(controlHandle))).toBe(true)
      raw.assertClean()
    })

    it('observes a real bind refusal without publishing a private preview or proof handle', () => {
      const { observer, page } = state()
      observer.allowHandoff(`${origin}/settings/mcp/approvals/${APPROVAL_ID}#handoff=${APPROVAL_HANDOFF}`)
      observer.request('POST', `${origin}/mcp/approvals/${APPROVAL_ID}/bind`, headers(),
        JSON.stringify({ handoff: APPROVAL_HANDOFF }))
      observer.response('POST', `${origin}/mcp/approvals/${APPROVAL_ID}/bind`, 404, headers(), {
        error: 'not_found', error_description: 'The requested resource was not found.', retryable: false,
      }, jsonHeaders)
      expect(observer.bindFailure(page, APPROVAL_ID).code).toBe('not_found')
      expect(() => observer.approvalHandle(page, APPROVAL_ID)).toThrow()
    })

    it('parses the exact HTTP error shape, never the SDK code envelope or403/409 alternatives', () => {
      const value = { error: 'approval_consumed', error_description: 'The approval has already been used.', retryable: false }
      expect(readNativeControlFailure(409, value).code).toBe('approval_consumed')
      for (const [status, body] of [
        [403, value], [409, { ...value, code: 'approval_consumed' }],
        [409, { code: 'approval_consumed', error_description: value.error_description, retryable: false }],
        [409, { ...value, retryable: true }], [409, { ...value, preview: {} }],
        [409, { ...value, error_description: '' }],
      ] as const) expect(() => readNativeControlFailure(status, body)).toThrow()
    })

    it('requires the observed bind request and private no-store response', () => {
      const { observer } = state()
      expect(() => observer.response('POST', `${origin}/mcp/approvals/${APPROVAL_ID}/bind`,
        200, headers(), approvalFixture(), jsonHeaders)).toThrow()
      observer.allowHandoff(`${origin}/settings/mcp/approvals/${APPROVAL_ID}#handoff=${APPROVAL_HANDOFF}`)
      observer.request('POST', `${origin}/mcp/approvals/${APPROVAL_ID}/bind`, headers(),
        JSON.stringify({ handoff: APPROVAL_HANDOFF }))
      expect(() => observer.response('POST', `${origin}/mcp/approvals/${APPROVAL_ID}/bind`,
        200, headers(), approvalFixture(), { 'content-type': 'application/json' })).toThrow()
    })

    it('supports an independently logged-in native actor with no invented OAuth callback', () => {
      const observer = createPrivateObserverState({ origin, privateValues: new Set() })
      const page = Object.freeze({})
      observer.registerPage(page)
      observer.expectActor(7)
      observer.request('GET', `${origin}/settings/mcp`, {}, null, page)
      expect(nativeRequestKind('GET', `${callbackOrigin}/complete`, origin)).toBe('invalid')
      observer.assertClean()
    })

    it('recognizes source-adapter TOTP values already retained in the shared private set', () => {
      const { observer, privateValues } = state()
      privateValues.add(JSON.stringify('738291'))
      expect(observer.hasPrivateValue('738291')).toBe(true)
      expect(observer.hasPrivateValue('482716')).toBe(false)
    })
  })
  it('native auth cookies are permitted only when actually observed and never in another header', () => {
    const { observer } = state()
    observer.request('GET', `${origin}/home`, { cookie: `opnform_token=${encodeURIComponent(token())}` }, null)
    expect(() => observer.request('GET', `${origin}/home`, { cookie: 'opnform_token=unobserved' }, null))
      .toThrow('MCP_NATIVE_UI_CHECK_FAILED')
    expect(() => observer.request('GET', `${origin}/home`, { 'x-debug-token': token() }, null))
      .toThrow('MCP_NATIVE_UI_CHECK_FAILED')
  })
  it('permits only the narrowly recognized own-account avatar to be separately counted and aborted', () => {
    const { observer } = state()
    const url = `https://www.gravatar.com/avatar/${createHash('md5').update(email).digest('hex')}.jpg`
    expect(observer.isOwnAvatar(url, 'GET', 'image', {})).toBe(true)
    expect(observer.isOwnAvatar(url, 'POST', 'image', {})).toBe(false)
    expect(observer.isOwnAvatar(url, 'GET', 'fetch', {})).toBe(false)
    expect(observer.isOwnAvatar(url, 'GET', 'image', { authorization: 'Bearer public' })).toBe(false)
    expect(observer.isOwnAvatar('https://metadata.example/icon.png', 'GET', 'image', {})).toBe(false)
    observer.recordBlockedOwnAvatar(url, {})
    expect(observer.counts().own_avatar_requests_blocked).toBe(1)
    observer.assertClean()
  })
  it('requires the actual bound MFA field and rejects undeclared decision fields', () => {
    const { observer } = boundApproval()
    expect(() => observer.request('POST', `${origin}/mcp/approvals/${APPROVAL_ID}/decision`, headers(),
      JSON.stringify({ decision: 'approve', decision_token: APPROVAL_DECISION, password })))
      .toThrow('MCP_NATIVE_UI_CHECK_FAILED')
    expect(() => observer.request('POST', `${origin}/mcp/approvals/${APPROVAL_ID}/decision`, headers(),
      JSON.stringify({ decision: 'deny', decision_token: APPROVAL_DECISION, extra: 'not allowed' })))
      .toThrow('MCP_NATIVE_UI_CHECK_FAILED')
  })
  it('ties the returned own receipt to the actual submitted denial, not an inferred state', () => {
    const { observer } = boundApproval(true)
    observer.request('POST', `${origin}/mcp/approvals/${APPROVAL_ID}/decision`, headers(),
      JSON.stringify({ decision: 'deny', decision_token: APPROVAL_DECISION }))
    expect(() => observer.response('POST', `${origin}/mcp/approvals/${APPROVAL_ID}/decision`, 200, headers(),
      cancellationReceiptFixture('succeeded'), jsonHeaders)).toThrow()
  })
  it('opaque witnesses reveal timing only and reject foreign handles', () => {
    const { observer } = state()
    const witness = observer.nativeSessionWitness()
    expect(Object.keys(witness)).toEqual([])
    expect(observer.sessionTiming(witness)).toEqual({
      issuedAt: 2000000000000, expiresAt: 2000000240000, halfLifeAt: 2000000120000,
    })
    expect(() => observer.sessionTiming({})).toThrow('MCP_NATIVE_UI_CHECK_FAILED')
  })
})
