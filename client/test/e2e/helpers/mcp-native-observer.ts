import type { BrowserContext, Page, Request, Response } from '@playwright/test'
import { createHash } from 'node:crypto'
import { containsPrivateValue } from '../../../../scripts/mcp-native/browser.mjs'
import { decodeJwtPayload } from '../../../lib/auth/jwt.js'
import { readMcpApproval, readMcpOperationReceipt } from '../../../lib/mcp/approval-contracts.js'
import { equalMcpAuthority } from '../../../lib/mcp/authority.js'
import { readMcpConsent, readMcpContinuation } from '../../../lib/mcp/contracts.js'
import { isMcpUuid } from '../../../lib/mcp/privacy.js'

type JsonRecord = Record<string, unknown>
type RouteKind = 'login' | 'mfa' | 'refresh' | 'consent-bind' | 'consent-decision'
  | 'approval-bind' | 'approval-decision' | 'management' | 'native-api' | 'authorize' | 'document' | 'callback' | 'invalid'
type PrivateKind = 'password' | 'totp' | 'recovery' | 'mfa-seed' | 'native-token' | 'pending-token' | 'handoff' | 'proof'
type Bound = {
  id: string; route: string; token: string; proof: string; page: object
  safe: ReturnType<typeof readMcpApproval> | ReturnType<typeof readMcpConsent>
}
type Session = { token: string; actorId: number; issuedAt: number; expiresAt: number }
export type NativeApprovalHandle = Readonly<Record<string, never>>
export type NativeControlFailure = Readonly<{ status: number; code: string; description: string; retryable: false }>
type Decision = Readonly<{ status: number; code: string | null; ownReceipt: unknown }>

const approvalErrorStatuses: Readonly<Record<string, number>> = Object.freeze({
  not_found: 404, reauthentication_required: 403, stale_proposal: 409, approval_consumed: 409,
  revoked: 403, approval_expired: 410, invalid_approval: 403, too_many_attempts: 429,
  invalid_input: 422, forbidden: 403, limit_exceeded: 422, expired: 410, invalid_state: 409,
  not_configured: 503, queue_unavailable: 503, payload_unavailable: 500, internal_failure: 500,
})

export function assertNativeUi(condition: unknown): asserts condition {
  if (!condition) throw new Error('MCP_NATIVE_UI_CHECK_FAILED')
}

type CaptureContext = Pick<BrowserContext, 'on' | 'off' | 'pages'>
type CaptureFence = Readonly<{ healthy(): void; assertClean(): void; close(): void }>
const captureFences = new WeakMap<CaptureContext, CaptureFence>()

export function observeNativeCaptureEvents(context: CaptureContext): CaptureFence {
  const existing = captureFences.get(context)
  if (existing) return existing
  let failed = false
  let closed = false
  const fail = () => { failed = true }
  const pages = new Set<Page>()
  const watch = (page: Page) => {
    if (pages.has(page)) return
    pages.add(page)
    page.on('download', fail)
    page.on('popup', fail)
    page.on('crash', fail)
    page.on('dialog', fail)
  }
  const onClose = () => { closed = true }
  context.on('page', watch)
  context.on('serviceworker', fail)
  context.on('close', onClose)
  for (const page of context.pages()) watch(page)
  const fence = Object.freeze({
    healthy() { assertNativeUi(!failed && !closed) },
    assertClean() { assertNativeUi(!failed) },
    close() {
      assertNativeUi(closed && !failed)
      context.off('page', watch)
      context.off('serviceworker', fail)
      context.off('close', onClose)
      for (const page of pages) {
        page.off('download', fail)
        page.off('popup', fail)
        page.off('crash', fail)
        page.off('dialog', fail)
      }
    },
  })
  captureFences.set(context, fence)
  return fence
}

export async function observeNativeBlankContext(context: BrowserContext) {
  const capture = observeNativeCaptureEvents(context)
  let failed = false
  let closed = false
  const fail = () => { failed = true }
  const pages = new Set<Page>()
  const watch = (page: Page) => {
    if (pages.has(page)) return
    pages.add(page)
    page.on('console', fail)
    page.on('pageerror', fail)
  }
  const onClose = () => { closed = true }
  context.on('page', watch)
  context.on('request', fail)
  context.on('close', onClose)
  for (const page of context.pages()) watch(page)
  await context.route('**/*', route => { fail(); return route.abort('blockedbyclient') })
  await context.routeWebSocket('**/*', route => { fail(); route.close({ code: 1008, reason: 'native-neutral-origin-fence' }) })
  const healthy = () => {
    capture.healthy()
    assertNativeUi(!failed && !closed && context.pages().length <= 1
      && context.pages().every(page => page.url() === 'about:blank'))
  }
  healthy()
  return {
    healthy,
    close() {
      assertNativeUi(closed && !failed)
      capture.close()
      context.off('page', watch)
      context.off('request', fail)
      context.off('close', onClose)
      for (const page of pages) {
        page.off('console', fail)
        page.off('pageerror', fail)
      }
    },
  }
}

function record(value: unknown): JsonRecord {
  assertNativeUi(value !== null && typeof value === 'object' && !Array.isArray(value))
  return value as JsonRecord
}

export function readNativeControlFailure(status: number, value: unknown): NativeControlFailure {
  const body = record(value)
  assertNativeUi(Object.keys(body).sort().join(',') === 'error,error_description,retryable'
    && typeof body.error === 'string' && Object.hasOwn(approvalErrorStatuses, body.error)
    && approvalErrorStatuses[body.error] === status && body.retryable === false
    && typeof body.error_description === 'string' && body.error_description.length > 0
    && body.error_description.length <= 500)
  return Object.freeze({ status, code: body.error, description: body.error_description, retryable: false })
}

export function nativeRequestKind(method: string, address: string, origin: string, callbackOrigin?: string): RouteKind {
  const url = new URL(address)
  if (url.username || url.password || url.hash) return 'invalid'
  if (callbackOrigin && url.origin === callbackOrigin) {
    return method === 'GET' && (url.pathname === '/callback' || (url.pathname === '/complete' && !url.search))
      ? 'callback' : 'invalid'
  }
  if (url.origin !== origin) return 'invalid'
  if (method === 'POST' && !url.search) {
    if (url.pathname === '/api/login') return 'login'
    if (url.pathname === '/api/auth/two-factor/verify') return 'mfa'
    if (url.pathname === '/api/auth/refresh') return 'refresh'
    const match = url.pathname.match(/^\/mcp\/(consent-requests|approvals)\/([^/]+)\/(bind|decision)$/)
    if (match && isMcpUuid(match[2])) return `${match[1] === 'approvals' ? 'approval' : 'consent'}-${match[3]}` as RouteKind
  }
  if (url.pathname === '/mcp/oauth/authorize' && method === 'GET') return 'authorize'
  if (url.pathname === '/mcp/connections' && method === 'GET') return 'management'
  const connection = url.pathname.match(/^\/mcp\/connections\/([^/]+)(\/grants)?$/)
  if (connection && isMcpUuid(connection[1]) && !url.search
    && (connection[2] ? method === 'PUT' : ['GET', 'DELETE'].includes(method))) return 'management'
  if (url.pathname === '/api/mcp' || url.pathname.startsWith('/api/mcp/')
    || url.pathname === '/api/_nuxt_icon' || url.pathname.startsWith('/api/_nuxt_icon/')
    || url.pathname === '/mcp' || url.pathname.startsWith('/mcp/')) return 'invalid'
  if (url.pathname.startsWith('/api/')) return 'native-api'
  return ['GET', 'HEAD'].includes(method) ? 'document' : 'invalid'
}

export function createPrivateObserverState({ origin, callbackOrigin, privateValues }: {
  origin: string; callbackOrigin?: string; privateValues: Set<string>
}) {
  const issuer = new URL(origin)
  const callback = callbackOrigin ? new URL(callbackOrigin) : null
  assertNativeUi(issuer.origin === origin && issuer.protocol === 'https:' && issuer.hostname === 'localhost'
    && (!callback || (callback.origin === callbackOrigin && callback.protocol === 'http:'
      && callback.hostname === '127.0.0.1' && callback.port !== ''))
    && privateValues instanceof Set)
  const typed = new Map<PrivateKind, Set<string>>()
  const publicObservations: string[] = []
  const pages = new WeakSet<object>()
  const proofs = new WeakMap<object, Map<string, Bound>>()
  const pendingBinds = new WeakMap<object, Map<string, string>>()
  const pendingDecisions = new WeakMap<object, Map<string, { decision: 'approve' | 'deny'; bound: Bound }>>()
  const approvalHandles = new WeakMap<NativeApprovalHandle, Bound>()
  const handlesByBound = new WeakMap<Bound, NativeApprovalHandle>()
  const decisions = new WeakMap<Bound, Decision>()
  const consentDecisions = new WeakMap<object, Decision>()
  const bindFailures = new WeakMap<object, Map<string, NativeControlFailure>>()
  const sessions = new Map<string, Session>()
  const witnesses = new WeakMap<object, Session>()
  const pendingLogins = new WeakSet<object>()
  const pendingAuth = new WeakMap<object, string>()
  const pendingMfa = new WeakSet<object>()
  let actorId: number | null = null
  let actorEmail: string | null = null
  let current: Session | null = null
  let authorization: string | null = null
  let expectedAuthority: unknown
  let connectionId: string | null = null
  let failed = false
  let avatarPath: string | null = null
  let retainedBytes = 0
  const counts = { requests: 0, responses: 0, management_writes: 0, decisions: 0, native_refreshes: 0,
    telemetry_requests: 0, own_avatar_requests_blocked: 0 }

  function pageMap<T>(map: WeakMap<object, Map<string, T>>, page: object) {
    assertNativeUi(pages.has(page))
    let result = map.get(page)
    if (!result) { result = new Map<string, T>(); map.set(page, result) }
    return result
  }
  function boundApproval(handle: NativeApprovalHandle) {
    const bound = approvalHandles.get(handle)
    assertNativeUi(bound && 'verification' in bound.safe && 'preview' in bound.safe)
    return bound
  }
  function register(kind: PrivateKind, value: unknown) {
    assertNativeUi(typeof value === 'string' && value.length > 0 && Buffer.byteLength(value) <= 16384)
    if (kind === 'totp') assertNativeUi(/^\d{6}$/.test(value))
    if (kind === 'recovery') assertNativeUi(/^[A-Za-z0-9]{8}$/.test(value))
    privateValues.add(value)
    const values = typed.get(kind) || new Set<string>()
    values.add(value)
    typed.set(kind, values)
  }
  function retain(value: unknown) {
    const text = typeof value === 'string' ? value : JSON.stringify(value)
    retainedBytes += Buffer.byteLength(text)
    assertNativeUi(publicObservations.length < 1024 && retainedBytes <= 1024 * 1024)
    publicObservations.push(text)
  }
  function assertClean() {
    assertNativeUi(!failed && counts.telemetry_requests === 0
      && publicObservations.every(value => !containsPrivateValue(value, privateValues)))
  }
  function stripField(data: JsonRecord, field: string, kinds: PrivateKind[]) {
    const value = data[field]
    assertNativeUi(typeof value === 'string' && kinds.some(kind => typed.get(kind)?.has(value)))
    delete data[field]
  }
  function ownIdentity(value: unknown) {
    const identity = { ...record(value) }
    assertNativeUi(actorId !== null && actorEmail !== null && identity.id === actorId && identity.email === actorEmail)
    delete identity.email
    return identity
  }
  function allowHandoff(address: string) {
    const url = new URL(address)
    assertNativeUi(url.origin === origin && !url.username && !url.password)
    const id = url.pathname === '/settings/mcp/consent' ? url.searchParams.get('request_id')
      : url.pathname.match(/^\/settings\/mcp\/approvals\/([^/]+)$/)?.[1]
    assertNativeUi(isMcpUuid(id))
    const match = url.hash.match(/^#handoff=([A-Za-z0-9_-]{64})$/)
    assertNativeUi(match)
    register('handoff', match[1])
    url.hash = ''
    return url.href
  }
  function safeHeaders(headers: Record<string, string>) {
    const safe = { ...headers }
    if (safe.authorization) {
      assertNativeUi(safe.authorization.startsWith('Bearer ') && sessions.has(safe.authorization.slice(7)))
      delete safe.authorization
    }
    if (safe.cookie) {
      safe.cookie = safe.cookie.split(';').filter(part => {
        const separator = part.indexOf('=')
        const name = part.slice(0, separator).trim()
        if (name !== 'opnform_token') return true
        const value = decodeURIComponent(part.slice(separator + 1).trim())
        assertNativeUi(sessions.has(value))
        return false
      }).join(';')
    }
    return safe
  }
  function request(method: string, address: string, headers: Record<string, string>, rawBody: string | null, page: object) {
    assertNativeUi(pages.has(page))
    assertNativeUi(++counts.requests <= 512)
    const url = new URL(address)
    const kind = nativeRequestKind(method, address, origin, callbackOrigin)
    assertNativeUi(kind !== 'invalid')
    if (url.origin === origin && (/^\/api\/(?:journey(?:\/|$)|audit\/events(?:\/|$))/.test(url.pathname)
      || url.pathname === '/_e')) counts.telemetry_requests++
    let safeAddress = address
    if (kind === 'authorize') {
      assertNativeUi(address === authorization && privateValues.has(url.searchParams.get('state') || ''))
      url.searchParams.delete('state')
      safeAddress = url.href
    }
    if (kind === 'callback') {
      assertNativeUi(!headers.authorization && !headers.cookie && !headers.referer)
      if (url.pathname === '/callback') {
        assertNativeUi(privateValues.has(url.searchParams.get('state') || '')
          && [...url.searchParams.keys()].every(key => ['state', 'iss', 'code', 'error', 'error_description'].includes(key))
          && [...new Set(url.searchParams.keys())].every(key => url.searchParams.getAll(key).length === 1))
        if (url.searchParams.has('code')) {
          assertNativeUi(!url.searchParams.has('error') && !url.searchParams.has('error_description'))
          const code = url.searchParams.get('code')
          assertNativeUi(code && code.length <= 16384)
          privateValues.add(code)
          url.searchParams.delete('code')
        } else assertNativeUi(url.searchParams.get('error') === 'access_denied')
        url.searchParams.delete('state')
        url.searchParams.delete('error_description')
        safeAddress = url.href
      }
    }
    const body = rawBody === null ? null : record(JSON.parse(rawBody))
    const token = headers.authorization?.slice(7)
    if (body) {
      if (kind === 'login') {
        assertNativeUi(actorEmail !== null && body.email === actorEmail && current === null
          && !pendingLogins.has(page) && !pendingAuth.has(page))
        stripField(body, 'password', ['password'])
        delete body.email
        pendingLogins.add(page)
      }
      if (kind === 'mfa') {
        assertNativeUi(current === null && pendingAuth.get(page) === body.pending_auth_token && !pendingMfa.has(page))
        stripField(body, 'pending_auth_token', ['pending-token'])
        stripField(body, 'code', ['totp', 'recovery'])
        pendingMfa.add(page)
      }
      if (kind.endsWith('-bind')) {
        stripField(body, 'handoff', ['handoff'])
        assertNativeUi(Object.keys(body).length === 0 && token && current?.token === token)
        const pending = pageMap(pendingBinds, page)
        assertNativeUi(!pending.has(url.pathname))
        pending.set(url.pathname, token)
      }
      if (kind.endsWith('-decision')) {
        const bound = pageMap(proofs, page).get(url.pathname.replace(/\/decision$/, ''))
        assertNativeUi(bound && bound.token === token && current?.token === token && bound.proof === body.decision_token
          && ['approve', 'deny'].includes(String(body.decision)))
        stripField(body, 'decision_token', ['proof'])
        if (kind === 'approval-decision' && body.decision === 'approve') {
          stripField(body, 'password', ['password'])
          assertNativeUi('verification' in bound.safe
            && (bound.safe.verification.two_factor_required ? body.two_factor_code !== undefined : body.two_factor_code === undefined))
          if (body.two_factor_code !== undefined) stripField(body, 'two_factor_code', ['totp', 'recovery'])
        } else assertNativeUi(body.password === undefined && body.two_factor_code === undefined)
        if (kind === 'consent-decision' && body.decision === 'approve') {
          assertNativeUi(expectedAuthority !== undefined && equalMcpAuthority(body.authority, expectedAuthority)
            && body.connection_id === undefined && body.consent_version === undefined)
        }
        assertNativeUi(Object.keys(body).sort().join(',') ===
          (kind === 'consent-decision' && body.decision === 'approve' ? 'authority,decision' : 'decision'))
        const pending = pageMap(pendingDecisions, page)
        assertNativeUi(!pending.has(url.pathname))
        pending.set(url.pathname, { decision: body.decision === 'approve' ? 'approve' : 'deny', bound })
        counts.decisions++
      }
    }
    if (kind === 'management' && !['GET', 'HEAD'].includes(method)) counts.management_writes++
    retain({ url: safeAddress, headers: safeHeaders(headers), body })
    assertClean()
  }
  function response(method: string, address: string, status: number, requestHeaders: Record<string, string>,
    body: unknown, responseHeaders: Record<string, string>, page: object) {
    assertNativeUi(pages.has(page))
    assertNativeUi(++counts.responses <= 512)
    const url = new URL(address)
    const kind = nativeRequestKind(method, address, origin, callbackOrigin)
    let data = { ...record(body) }
    const token = requestHeaders.authorization?.slice(7)
    const issuedToken = data.token
    if (kind === 'login') {
      assertNativeUi(status === 422 && data.requires_2fa === true && typeof data.pending_auth_token === 'string'
        && issuedToken === undefined && current === null && pendingLogins.has(page))
      data.user = ownIdentity(data.user)
      pendingLogins.delete(page)
      pendingAuth.set(page, data.pending_auth_token)
    }
    if (kind === 'mfa') {
      assertNativeUi(status === 200 && typeof issuedToken === 'string' && current === null
        && pendingMfa.has(page) && pendingAuth.has(page))
      data.user = ownIdentity(data.user)
      pendingMfa.delete(page)
      pendingAuth.delete(page)
    }
    if (kind === 'login' || kind === 'mfa' || kind === 'refresh') {
      if (data.pending_auth_token !== undefined) {
        register('pending-token', data.pending_auth_token)
        delete data.pending_auth_token
      }
      if (data.token !== undefined) {
        assertNativeUi(status === 200 && typeof data.token === 'string' && actorId !== null)
        register('native-token', data.token)
        const claims = decodeJwtPayload(data.token)
        assertNativeUi(claims && Number.isSafeInteger(claims.iat) && Number.isSafeInteger(claims.exp)
          && claims.exp > claims.iat && String(claims.sub) === String(actorId)
          && !claims.impersonating && !claims.admin_impersonating)
        if (kind === 'refresh') assertNativeUi(current && token === current.token && data.token !== current.token)
        current = { token: data.token, actorId, issuedAt: claims.iat * 1000, expiresAt: claims.exp * 1000 }
        sessions.set(data.token, current)
        if (kind === 'refresh') counts.native_refreshes++
        delete data.token
      }
    }
    if (kind === 'mfa') assertNativeUi(current !== null && current.token === issuedToken && current.actorId === actorId)
    if (kind === 'native-api' && method === 'GET' && url.pathname === '/api/user' && !url.search) {
      assertNativeUi(status === 200 && current !== null && token === current.token
        && sessions.get(token) === current)
      data = ownIdentity(data)
    }
    if (kind.endsWith('-bind') || kind.endsWith('-decision')) {
      assertNativeUi(responseHeaders['cache-control']?.includes('no-store'))
    }
    if (kind.endsWith('-bind')) {
      const pending = pageMap(pendingBinds, page)
      assertNativeUi(token && pending.get(url.pathname) === token)
      pending.delete(url.pathname)
      const id = url.pathname.split('/')[3]
      if (status === 200) {
        assertNativeUi(actorId !== null && sessions.has(token))
        const safe = kind === 'approval-bind' ? readMcpApproval(data, { approvalId: id, actorId })
          : readMcpConsent(data, { requestId: id, actorId, resource: `${origin}/mcp`, issuer: origin })
        assertNativeUi(typeof data.decision_token === 'string')
        register('proof', data.decision_token)
        const bound = Object.freeze({
          id, route: url.pathname.replace(/\/bind$/, ''), token, proof: data.decision_token, safe, page,
        })
        pageMap(proofs, page).set(bound.route, bound)
        if (kind === 'approval-bind') {
          const handle: NativeApprovalHandle = Object.freeze({})
          approvalHandles.set(handle, bound)
          handlesByBound.set(bound, handle)
        }
        delete data.decision_token
      } else {
        assertNativeUi(kind === 'approval-bind')
        pageMap(bindFailures, page).set(id, readNativeControlFailure(status, data))
      }
    }
    if (kind.endsWith('-decision')) {
      const pendingForPage = pageMap(pendingDecisions, page)
      const pending = pendingForPage.get(url.pathname)
      assertNativeUi(pending && pending.bound.token === token)
      const bound = pending.bound
      let ownReceipt: unknown = null
      if (status === 200 && kind === 'approval-decision') {
        const receipt = readMcpOperationReceipt(data, bound.safe)
        assertNativeUi(pending.decision === 'deny' ? receipt.state === 'denied'
          : !['awaiting_approval', 'denied'].includes(receipt.state))
        ownReceipt = receipt
      }
      if (status === 200 && kind === 'consent-decision') {
        assertNativeUi(typeof data.redirect_url === 'string')
        const decision = pending.decision
        readMcpContinuation(data, bound.safe, decision)
        const redirect = new URL(data.redirect_url)
        assertNativeUi(callbackOrigin && redirect.origin === callbackOrigin)
        if (redirect.searchParams.has('code')) privateValues.add(redirect.searchParams.get('code')!)
        delete data.redirect_url
        if (decision === 'approve') {
          assertNativeUi(typeof data.connection_id === 'string' && isMcpUuid(data.connection_id))
          connectionId = data.connection_id
        }
      }
      const code = status === 200 ? null : readNativeControlFailure(status, data).code
      const outcome = Object.freeze({ status, code, ownReceipt })
      if (kind === 'approval-decision') decisions.set(bound, outcome)
      else consentDecisions.set(page, outcome)
      pendingForPage.delete(url.pathname)
    }
    retain({ body: data, headers: responseHeaders })
    assertClean()
  }
  return {
    request, response, assertClean, allowHandoff,
    registerPage(page: object) {
      assertNativeUi(page !== null && typeof page === 'object')
      pages.add(page)
    },
    registerUiSecret: (kind: 'password' | 'totp' | 'recovery' | 'mfa-seed', value: string) => register(kind, value),
    hasPrivateValue: (value: string) => privateValues.has(value) || privateValues.has(JSON.stringify(value)),
    expectActor(id: number) { assertNativeUi(Number.isSafeInteger(id) && id > 0 && (actorId === null || actorId === id)); actorId = id },
    expectOwnAvatar(email: string) {
      assertNativeUi(actorId !== null && typeof email === 'string' && email.length > 0 && email.length <= 320
        && actorEmail === null && avatarPath === null && counts.requests === 0 && counts.responses === 0)
      actorEmail = email
      privateValues.add(email)
      avatarPath = `/avatar/${createHash('md5').update(email.toLowerCase()).digest('hex')}.jpg`
    },
    isOwnAvatar(address: string, method: string, resourceType: string, headers: Record<string, string>) {
      const url = new URL(address)
      return avatarPath !== null && url.origin === 'https://www.gravatar.com' && url.pathname === avatarPath
        && method === 'GET' && resourceType === 'image' && !headers.authorization && !headers.cookie && !headers.referer
    },
    recordBlockedOwnAvatar(address: string, headers: Record<string, string>) {
      counts.own_avatar_requests_blocked++
      retain({ url: address, headers })
      assertClean()
    },
    expectAuthorization(address: URL) {
      assertNativeUi(address.origin === origin && address.pathname === '/mcp/oauth/authorize' && !address.hash
        && privateValues.has(address.searchParams.get('state') || ''))
      authorization = address.href
    },
    expectAuthority(value: unknown) { expectedAuthority = value },
    publicObservation: retain,
    markFailure() { failed = true },
    counts: () => ({ ...counts }),
    connectionId() { assertNativeUi(connectionId && isMcpUuid(connectionId)); return connectionId },
    nativeSessionWitness() {
      assertNativeUi(current)
      const witness = Object.freeze({})
      witnesses.set(witness, current)
      return witness
    },
    sessionTiming(witness: object) {
      const session = witnesses.get(witness)
      assertNativeUi(session)
      return Object.freeze({ issuedAt: session.issuedAt, expiresAt: session.expiresAt,
        halfLifeAt: session.issuedAt + (session.expiresAt - session.issuedAt) / 2 })
    },
    hasRefreshed(witness: object) {
      assertNativeUi(witnesses.has(witness))
      return counts.native_refreshes > 0 && current?.token !== witnesses.get(witness)?.token
    },
    approvalHandle(page: object, id: string): NativeApprovalHandle {
      assertNativeUi(isMcpUuid(id))
      const bound = pageMap(proofs, page).get(`/mcp/approvals/${id}`)
      const handle = bound && handlesByBound.get(bound)
      assertNativeUi(handle)
      return handle
    },
    assertApprovalPage(handle: NativeApprovalHandle, page: object) {
      assertNativeUi(boundApproval(handle).page === page)
    },
    assertBoundSession(handle: NativeApprovalHandle, witness: object) {
      assertNativeUi(boundApproval(handle).token === witnesses.get(witness)?.token)
    },
    approval(handle: NativeApprovalHandle) {
      const bound = boundApproval(handle)
      const safe = bound.safe
      assertNativeUi('verification' in safe && 'preview' in safe)
      const deadline = Math.min(Date.parse(safe.expires_at), Date.parse(safe.decision_expires_at),
        'expires_no_later_than' in safe.preview ? Date.parse(safe.preview.expires_no_later_than) : Infinity)
      assertNativeUi(Number.isFinite(deadline))
      return Object.freeze({ deadline, twoFactorRequired: safe.verification.two_factor_required, id: bound.id, safe })
    },
    decision(handle: NativeApprovalHandle): Decision {
      const value = decisions.get(boundApproval(handle))
      assertNativeUi(value)
      return value
    },
    consentDecision(page: object): Decision {
      assertNativeUi(pages.has(page))
      const value = consentDecisions.get(page)
      assertNativeUi(value)
      return value
    },
    bindFailure(page: object, id: string): NativeControlFailure {
      const value = pageMap(bindFailures, page).get(id)
      assertNativeUi(value)
      return value
    },
  }
}

export async function observeNativeUi({ context, origin, callbackOrigin, privateValues }: {
  context: BrowserContext; origin: string; callbackOrigin?: string; privateValues: Set<string>
}) {
  const state = createPrivateObserverState({ origin, callbackOrigin, privateValues })
  const capture = observeNativeCaptureEvents(context)
  capture.healthy()
  let pending = Promise.resolve()
  let tasks = 0
  let contextClosed = false
  const onContextClose = () => { contextClosed = true }
  function enqueue(action: () => Promise<void>) {
    if (++tasks > 1024) { state.markFailure(); return }
    pending = pending.then(action).catch(() => { state.markFailure() })
  }
  const onRequest = (request: Request) => enqueue(async () => {
    const headers = await request.allHeaders()
    if (state.isOwnAvatar(request.url(), request.method(), request.resourceType(), headers)) {
      state.recordBlockedOwnAvatar(request.url(), headers)
      return
    }
    const page = request.frame().page()
    state.registerPage(page)
    state.request(request.method(), request.url(), headers, request.postData(), page)
  })
  const onResponse = (response: Response) => enqueue(async () => {
    const url = new URL(response.url())
    if (url.origin !== origin) return
    const headers = await response.allHeaders()
    if (url.pathname === '/mcp/oauth/authorize' && headers.location) {
      const safe = state.allowHandoff(new URL(headers.location, origin).href)
      state.publicObservation({ ...headers, location: safe })
      return
    }
    const kind = nativeRequestKind(response.request().method(), url.href, origin, callbackOrigin)
    if (!['login', 'mfa', 'refresh', 'consent-bind', 'consent-decision', 'approval-bind', 'approval-decision'].includes(kind)) return
    assertNativeUi(headers['content-type']?.includes('application/json'))
    const bytes = await response.body()
    assertNativeUi(bytes.length <= 256 * 1024)
    state.response(response.request().method(), url.href, response.status(),
      await response.request().allHeaders(), JSON.parse(bytes.toString('utf8')), headers, response.request().frame().page())
  })
  const observedPages = new Set<Page>()
  const onConsole = (message: { text(): string }) => {
    try { state.publicObservation(message.text()) } catch { state.markFailure() }
  }
  const onError = (error: Error) => {
    try { state.publicObservation(error.message) } catch { state.markFailure() }
    state.markFailure()
  }
  const onPage = (page: Page) => {
    if (observedPages.has(page)) return
    observedPages.add(page)
    state.registerPage(page)
    page.on('console', onConsole)
    page.on('pageerror', onError)
  }
  const routePattern = (url: URL) => url.origin !== origin && url.origin !== callbackOrigin
    && ['http:', 'https:'].includes(url.protocol)
  await context.route(routePattern, async route => {
    const request = route.request()
    if (!state.isOwnAvatar(request.url(), request.method(), request.resourceType(), await request.allHeaders())) state.markFailure()
    return route.abort('blockedbyclient')
  })
  for (const page of context.pages()) onPage(page)
  context.on('page', onPage)
  context.on('request', onRequest)
  context.on('response', onResponse)
  context.on('close', onContextClose)
  async function drain() {
    let previous
    do { previous = pending; await previous } while (previous !== pending)
    state.assertClean()
    capture.assertClean()
  }
  return {
    ...state, drain,
    async assertPrivateSurfacesClean(page: Page) {
      await drain()
      const surfaces = await page.evaluate(() => {
        const inputs = [...document.querySelectorAll('input,textarea')].map(element => {
          if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) return element.value
          return ''
        })
        const value = JSON.stringify({
          url: location.href, history: history.state, local: { ...localStorage }, session: { ...sessionStorage },
          inputs, text: document.body?.innerText, scripts: [...document.scripts].map(script => script.textContent),
        })
        return value.length <= 256 * 1024 ? value : null
      })
      assertNativeUi(surfaces !== null && !containsPrivateValue(surfaces, privateValues))
    },
    async close() {
      try { await drain() } finally {
        context.off('page', onPage)
        context.off('request', onRequest)
        context.off('response', onResponse)
        context.off('close', onContextClose)
        for (const page of observedPages) { page.off('console', onConsole); page.off('pageerror', onError) }
        if (!contextClosed) await context.unroute(routePattern)
      }
      capture.close()
    },
  }
}

export type NativeUiObserver = Awaited<ReturnType<typeof observeNativeUi>>
