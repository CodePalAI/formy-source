import { API_BASE } from './env'
import type {
  Bootstrap, ClaimResult, Entitlement, Identity, Member, RequestItem, ReturnSummary, SendResult, Session, State, Template,
} from './types'

/*
 * The Formy API, as a Fireberry component calls it.
 *
 * Every call carries `X-Formy-Fireberry: 1`, which makes the browser ask
 * first (a preflight) — Formy answers only this app's exact component
 * origins, so another app on Fireberry's hosting cannot call in. The access
 * token rides in a header; the refresh token lives in a partitioned cookie
 * the browser sends only on the session endpoints (credentials: include).
 */

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly data: Record<string, unknown> = {},
  ) {
    super(message)
  }
}

/*
 * The access token belongs to one Fireberry user in one organization. A tab
 * can change hands (someone signs out of Fireberry and another signs in, or
 * the same person opens another organization), so the token is stored under
 * "<organization>:<user>" and used only while the SDK says that is who is
 * here; anyone else's is dropped, never sent.
 */
const SESSION_PREFIX = 'formy:fireberry:session:'
const LEGACY_SESSION_KEY = 'formy:fireberry:session'
let session: Session | null = null
let sessionOwner: string | null = null
let refreshing: Promise<boolean> | null = null
let orgId: string | null = null
let userId: string | null = null
let onSignedOut: (() => void) | null = null
let lastIdentity: Identity | null = null

/** "<organization>:<user>", the key everything this person's session-scoped is stored under. */
export function ownerKey(org: string, user: string): string {
  return `${org.toLowerCase()}:${user.toLowerCase()}`
}

/** The closed side panel's hint that this person is connected (badge only). */
export function connectedHintKey(org: string, user: string): string {
  return `formy:connected:${ownerKey(org, user)}`
}

function currentOwner(): string | null {
  return orgId && userId ? ownerKey(orgId, userId) : null
}

function readStoredSession(owner: string): Session | null {
  try {
    const raw = sessionStorage.getItem(SESSION_PREFIX + owner)
    const parsed = raw ? (JSON.parse(raw) as Session) : null
    return parsed && parsed.expires_at * 1000 > Date.now() + 30_000 ? parsed : null
  } catch {
    return null
  }
}

/** Forget every stored session but the current person's, and the unscoped one older builds kept. */
function dropOtherSessions(owner: string): void {
  try {
    sessionStorage.removeItem(LEGACY_SESSION_KEY)
    for (let index = sessionStorage.length - 1; index >= 0; index--) {
      const key = sessionStorage.key(index)
      if (key && key.startsWith(SESSION_PREFIX) && key !== SESSION_PREFIX + owner) sessionStorage.removeItem(key)
    }
  } catch {
    // Storage blocked: nothing was stored.
  }
}

export function setSession(next: Session | null): void {
  const owner = currentOwner()
  session = owner ? next : null
  sessionOwner = session ? owner : null
  if (!owner) return
  try {
    if (next) sessionStorage.setItem(SESSION_PREFIX + owner, JSON.stringify(next))
    else sessionStorage.removeItem(SESSION_PREFIX + owner)
  } catch {
    // Storage blocked: the session lives in memory for this page.
  }
}

export function hasSession(): boolean {
  return session !== null && sessionOwner !== null && sessionOwner === currentOwner()
    && session.expires_at * 1000 > Date.now() + 30_000
}

export function configureSession(options: { orgId: string; userId: string; onSignedOut: () => void }): void {
  orgId = options.orgId
  userId = options.userId
  onSignedOut = options.onSignedOut
  const owner = ownerKey(options.orgId, options.userId)
  if (sessionOwner !== owner) {
    session = readStoredSession(owner)
    sessionOwner = session ? owner : null
    lastIdentity = null
  }
  dropOtherSessions(owner)
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE'
  body?: unknown
  auth?: boolean
  credentials?: boolean
  retried?: boolean
}

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = 'GET', body, auth = true, credentials = false } = options

  if (auth && !hasSession()) {
    const refreshed = await refreshSession()
    if (!refreshed) throw new ApiError(401, 'fireberry.session_expired', 'צריך להתחבר שוב ל-Formy.')
  }

  const headers: Record<string, string> = { Accept: 'application/json', 'X-Formy-Fireberry': '1' }
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  if (auth && session && hasSession()) headers['X-Formy-Fireberry-Session'] = session.token

  let response: Response
  try {
    response = await fetch(`${API_BASE}/fireberry/v1${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      credentials: credentials ? 'include' : 'omit',
      cache: 'no-store',
    })
  } catch {
    throw new ApiError(0, 'network', 'אין חיבור ל-Formy כרגע. בדקו את החיבור לאינטרנט ונסו שוב.')
  }

  const payload = (await response.json().catch(() => ({}))) as Record<string, unknown>

  if (response.status === 401 && auth && !options.retried && payload.code === 'fireberry.session_expired') {
    setSession(null)
    if (await refreshSession()) return request<T>(path, { ...options, retried: true })
    onSignedOut?.()
  }

  if (!response.ok && response.status !== 202) {
    throw new ApiError(
      response.status,
      String(payload.code ?? `http_${response.status}`),
      String(payload.message ?? 'משהו השתבש. נסו שוב בעוד רגע.'),
      payload,
    )
  }

  return payload as T
}

/** Trade the shared refresh cookie for a fresh access token. One at a time per page. */
export function refreshSession(): Promise<boolean> {
  if (refreshing) return refreshing
  refreshing = (async () => {
    try {
      const result = await request<{ session: Session; identity: Identity; status: string }>('/session/refresh', {
        method: 'POST', body: { org_id: orgId, user_id: userId }, auth: false, credentials: true,
      })
      setSession(result.session)
      lastIdentity = result.identity
      return true
    } catch {
      return false
    } finally {
      refreshing = null
    }
  })()
  return refreshing
}

export function refreshedIdentity(): Identity | null {
  return lastIdentity
}

interface SessionResponse {
  session: Session
  identity: Identity
  status: 'connected' | 'pending_approval'
  created_account?: boolean
}

export interface ChooseWorkspace {
  status: 'choose_workspace'
  attempt_id: string
  finish_token: string
  workspaces: { id: number; name: string; icon: string | null }[]
}

export const api = {
  bootstrap: (org: string) => request<Bootstrap>(`/bootstrap?org=${encodeURIComponent(org)}`, { auth: false }),
  beacon: (body: { org_id: string; component: string; event: string; value_ms?: number | null }) =>
    request<{ recorded: boolean }>('/beacon', { method: 'POST', body, auth: false }),

  connect: {
    start: (claim: { org_id: string; user_id: string; full_name: string; email: string }) =>
      request<{ attempt_id: string; email: string; resend_after: number; expires_in: number }>('/connect/start', {
        method: 'POST', body: claim, auth: false, credentials: true,
      }),
    resend: (attemptId: string) =>
      request<{ resend_after: number; expires_in: number }>('/connect/resend', {
        method: 'POST', body: { attempt_id: attemptId }, auth: false, credentials: true,
      }),
    verify: (attemptId: string, code: string, workspaceId?: number) =>
      request<SessionResponse | ChooseWorkspace>('/connect/verify', {
        method: 'POST', body: { attempt_id: attemptId, code, workspace_id: workspaceId ?? null }, auth: false, credentials: true,
      }),
    finish: (attemptId: string, finishToken: string, workspaceId: number) =>
      request<SessionResponse>('/connect/finish', {
        method: 'POST', body: { attempt_id: attemptId, finish_token: finishToken, workspace_id: workspaceId }, auth: false, credentials: true,
      }),
    popup: (claim: { org_id: string; user_id: string; full_name: string; email: string | null }) =>
      request<{ attempt_id: string; state: string; approval_url: string; expires_at: string }>('/connect/popup', {
        method: 'POST', body: claim, auth: false, credentials: true,
      }),
    popupExchange: (attemptId: string, state: string, code: string) =>
      request<SessionResponse | ChooseWorkspace | { status: 'pending' }>('/connect/popup/exchange', {
        method: 'POST', body: { attempt_id: attemptId, state, code }, auth: false, credentials: true,
      }),
    popupCancel: (attemptId: string, state: string) =>
      request<{ status: string }>('/connect/popup/cancel', { method: 'POST', body: { attempt_id: attemptId, state }, auth: false }),
  },

  signout: () => request<{ status: string }>('/session/signout', { method: 'POST', auth: false, credentials: true }),

  state: () => request<State>('/state'),
  templates: (objectType?: number) => request<{ templates: Template[] }>(`/templates${objectType ? `?object=${objectType}` : ''}`),
  checkTemplate: (id: number, metadata: Record<number, unknown[]>) =>
    request<{ template: Template }>(`/templates/${id}/check`, { method: 'POST', body: { metadata } }),
  updateTemplate: (id: number, body: { enabled?: boolean; position?: number }) =>
    request<{ template: Template }>(`/templates/${id}`, { method: 'PUT', body }),
  saveMapping: (id: number, entries: unknown[], metadata?: Record<number, unknown[]>) =>
    request<{ template: Template }>(`/templates/${id}/mapping`, { method: 'PUT', body: { entries, metadata: metadata ?? null } }),

  record: (objectType: number, recordId: string) =>
    request<{ requests: RequestItem[]; entitlement: Entitlement }>(`/records/${objectType}/${recordId}`),
  send: (body: Record<string, unknown>) => request<SendResult>('/fill-links', { method: 'POST', body }),
  cancel: (id: string) => request<{ fill_link: RequestItem }>(`/fill-links/${id}/cancel`, { method: 'POST' }),
  remind: (id: string) => request<{ fill_link: RequestItem; url: string }>(`/fill-links/${id}/remind`, { method: 'POST' }),
  document: (id: string) => request<{ url: string; expires_in: number }>(`/fill-links/${id}/document`),

  claim: (id: number) => request<ClaimResult>(`/returns/${id}/claim`, { method: 'POST' }),
  applied: (id: number, body: Record<string, unknown>) =>
    request<{ return: ReturnSummary }>(`/returns/${id}/applied`, { method: 'POST', body }),
  decisions: (id: number, decisions: unknown[]) =>
    request<{ return: ReturnSummary }>(`/returns/${id}/decisions`, { method: 'POST', body: { decisions } }),
  returnFile: async (id: number): Promise<Blob> => {
    if (!hasSession()) await refreshSession()
    const response = await fetch(`${API_BASE}/fireberry/v1/returns/${id}/file`, {
      // Only the current person's token, and none after a refresh that failed.
      headers: { 'X-Formy-Fireberry': '1', 'X-Formy-Fireberry-Session': hasSession() && session ? session.token : '' },
      credentials: 'omit',
      cache: 'no-store',
    })
    if (!response.ok) throw new ApiError(response.status, 'file_unavailable', 'המסמך עוד לא מוכן.')
    return response.blob()
  },

  activity: (params: { status?: string; template_id?: number; page?: number }) => {
    const query = new URLSearchParams()
    for (const [key, value] of Object.entries(params)) if (value !== undefined && value !== '') query.set(key, String(value))
    return request<{ requests: RequestItem[]; page: number; has_more: boolean; total: number }>(`/activity?${query.toString()}`)
  },
  event: (body: { event: string; component: string; value_ms?: number | null }) =>
    request<{ recorded: boolean }>('/events', { method: 'POST', body }),
  connectToken: (token: string) => request<{ background_sync: State['background_sync'] }>('/token', { method: 'POST', body: { token } }),
  disconnectToken: () => request<{ background_sync: State['background_sync'] }>('/token', { method: 'DELETE' }),
  members: () => request<{ members: Member[] }>('/members'),
  approveMember: (id: number) => request<{ status: string }>(`/members/${id}/approve`, { method: 'POST' }),
  revokeMember: (id: number) => request<{ status: string }>(`/members/${id}/revoke`, { method: 'POST' }),
  disconnect: () => request<{ status: string }>('/connection', { method: 'DELETE' }),
  handoff: (next: string) => request<{ url: string }>('/handoff', { method: 'POST', body: { next } }),
}
