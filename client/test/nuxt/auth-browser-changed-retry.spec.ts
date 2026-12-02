// @vitest-environment nuxt
/**
 * When the API refuses the session's token for this tab's browser view, a
 * public respondent's request is sent once more without it, so the answer,
 * the upload or the payment goes through at once (the API's token check runs
 * before any route: the refused request reached nothing). Never a form's
 * view, nothing that needs the session, never a token the caller sent itself,
 * and never twice.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { reactive } from 'vue'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { opnFetch } from '~/composables/useOpnApi'
import { useRefusedToken } from '~/composables/useRefusedToken'

const flow = vi.hoisted(() => ({ handleTokenExpiry: vi.fn(), handleBrowserChanged: vi.fn() }))
mockNuxtImport('useAuthFlow', () => () => flow)
const store = reactive({ token: 'jwt-desktop' as string | null, admin_token: null, user: null, isImpersonating: false })

const coded = { message: 'פרטי הדפדפן של הבקשה אינם תואמים.', code: 'invalid_origin_user_agent' }
type Call = { request: string, method: string, authorization: string | null }
let calls: Call[] = []
let failRetry = false
let codedRetry = false
const NEEDS_SESSION = /^\/(?:user|open\/|audit\/)/

// The API: the desktop session's token is refused from this (phone) view; without a token the public routes answer
async function fakeFetch(request: string, options: Record<string, any>) {
  const headers = options.headers ?? {}
  const authorization = headers.Authorization ?? headers.authorization ?? null
  const method = String(options.method ?? 'GET').toUpperCase()
  calls.push({ request, method, authorization })
  const refuse = async (status: number, data: unknown) => {
    await options.onResponseError?.({ request, response: { status, _data: data }, options })
    throw Object.assign(new Error(`[${method}] ${request}: ${status}`), { status, statusCode: status, data, options })
  }
  if (authorization) return refuse(401, coded)
  if (NEEDS_SESSION.test(request)) return refuse(401, { message: 'Unauthenticated.' })
  if (failRetry) return refuse(503, { message: 'Service Unavailable' })
  if (codedRetry) return refuse(401, coded)
  return { ok: true, request }
}

beforeEach(() => {
  calls = []
  failRetry = false
  codedRetry = false
  store.token = 'jwt-desktop'
  vi.stubGlobal('useAuthStore', () => store)
  vi.stubGlobal('$fetch', fakeFetch)
  useRefusedToken().lift()
  flow.handleTokenExpiry.mockClear()
  // As the real one: a token the API refused is refused in this tab from now on
  flow.handleBrowserChanged.mockReset().mockImplementation(async (token?: string) => {
    if (token) useRefusedToken().refuse(token)
  })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('a public respondent\'s request the API refused for this browser view', () => {
  it('sends the answer once more without the token, and it goes through', async () => {
    await expect(opnFetch('/forms/contact/answer', { method: 'post', body: { name: 'רות' }, headers: { 'If-Match': 'etag-1' } }))
      .resolves.toEqual({ ok: true, request: '/forms/contact/answer' })
    expect(calls.map(call => call.authorization)).toEqual(['Bearer jwt-desktop', null])
    expect(calls.map(call => call.method)).toEqual(['POST', 'POST'])
    // The session itself is kept, only this tab refuses its token
    expect(store.token).toBe('jwt-desktop')
    expect(useRefusedToken().isRefused.value).toBe(true)
    expect(flow.handleTokenExpiry).not.toHaveBeenCalled()
  })

  it('sends an upload and a payment the same way', async () => {
    const file = new FormData()
    file.append('file', new Blob(['x']), 'x.txt')
    await expect(opnFetch('/forms/contact/upload-file', { method: 'POST', body: file })).resolves.toMatchObject({ ok: true })
    await expect(opnFetch('/forms/contact/payments/abcdefghijklmnop/checkout', { method: 'POST', body: null })).resolves.toMatchObject({ ok: true })
    // Once refused, the tab's later requests leave without the token at the first try
    expect(calls.map(call => call.authorization)).toEqual(['Bearer jwt-desktop', null, null])
  })

  it('never sends the form itself again (its owner would get a visitor\'s form), nor its view', async () => {
    await expect(opnFetch('/forms/contact')).rejects.toMatchObject({ status: 401 })
    useRefusedToken().lift()
    await expect(opnFetch('/forms/contact/view')).rejects.toMatchObject({ status: 401 })
    expect(calls).toHaveLength(2)
  })

  it('never sends again a request that needs the session, nor the audit trail', async () => {
    await expect(opnFetch('/open/forms/7')).rejects.toMatchObject({ status: 401 })
    useRefusedToken().lift()
    await expect(opnFetch('/audit/events', { method: 'POST', body: { event: 'x' } })).rejects.toMatchObject({ status: 401 })
    expect(calls).toHaveLength(2)
  })

  it('never sends again a token the caller sent itself', async () => {
    await expect(opnFetch('/forms/contact/answer', { method: 'POST', body: { name: 'רות' }, headers: { Authorization: 'Bearer jwt-desktop' } }))
      .rejects.toMatchObject({ status: 401 })
    expect(calls).toHaveLength(1)
  })

  it('sends it once more only once', async () => {
    failRetry = true
    await expect(opnFetch('/forms/contact/answer', { method: 'POST', body: { name: 'רות' } })).rejects.toMatchObject({ status: 503 })
    expect(calls.map(call => call.authorization)).toEqual(['Bearer jwt-desktop', null])
  })

  it('marks the one retry, so even a refusal of it is never sent a third time', async () => {
    // The API cannot refuse a request without a token for its view; were it to, the mark still stops it
    codedRetry = true
    await expect(opnFetch('/forms/contact/answer', { method: 'POST', body: { name: 'רות' } })).rejects.toMatchObject({ status: 401 })
    expect(calls.map(call => call.authorization)).toEqual(['Bearer jwt-desktop', null])
  })

  it('never when this tab does not refuse the token (local-actor mode), nor for a body that cannot go twice', async () => {
    flow.handleBrowserChanged.mockReset()
    await expect(opnFetch('/forms/contact/answer', { method: 'POST', body: { name: 'רות' } })).rejects.toMatchObject({ status: 401 })
    expect(calls).toHaveLength(1)

    flow.handleBrowserChanged.mockImplementation(async (token?: string) => {
      if (token) useRefusedToken().refuse(token)
    })
    await expect(opnFetch('/forms/contact/answer', { method: 'POST', body: new ReadableStream() })).rejects.toMatchObject({ status: 401 })
    expect(calls).toHaveLength(2)
  })

  it('never when the caller handles its own errors', async () => {
    const onResponseError = vi.fn()
    await expect(opnFetch('/forms/contact/answer', { method: 'POST', body: { name: 'רות' }, onResponseError })).rejects.toMatchObject({ status: 401 })
    expect(onResponseError).toHaveBeenCalledOnce()
    expect(calls).toHaveLength(1)
  })
})
