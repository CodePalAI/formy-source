// @vitest-environment nuxt
/**
 * The API's 401 for a changed browser view (`invalid_origin_user_agent`)
 * refuses the token in this tab only: the tab stops sending it (a public form
 * still submits, without it), keeps the session, and asks to sign in again.
 * A 401 for a request that left without the token, or for a token since
 * replaced, ends nothing; any other 401 ends the session, as before.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { reactive } from 'vue'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { getOpnRequestsOptions } from '~/composables/useOpnApi'
import { useRefusedToken } from '~/composables/useRefusedToken'

// One session store, read by the interceptor and by the tab's refusal alike
const flow = vi.hoisted(() => ({ handleTokenExpiry: vi.fn(), handleBrowserChanged: vi.fn() }))
mockNuxtImport('useAuthFlow', () => () => flow)
const store = reactive({ token: 'jwt-desktop' as string | null, admin_token: null, user: null, isImpersonating: false })
const session = () => store

type Sent = { headers: Record<string, string>, onResponseError: (context: unknown) => Promise<void> }
const send = (request = '/user', opts: Record<string, unknown> = {}) => getOpnRequestsOptions(request, opts) as unknown as Sent
const answer = (sent: Sent, body: unknown) => sent.onResponseError({ request: '/user', response: { status: 401, _data: body }, options: {} })
const coded = { message: 'פרטי הדפדפן של הבקשה אינם תואמים.', code: 'invalid_origin_user_agent' }
const plain = { message: 'Unauthenticated.' }

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('a 401 met by any request', () => {
  beforeEach(() => {
    vi.stubGlobal('useAuthStore', () => store)
    flow.handleTokenExpiry.mockClear()
    flow.handleBrowserChanged.mockClear()
    session().token = 'jwt-desktop'
    useRefusedToken().lift()
  })

  it('refuses the token in this tab for a changed browser view, the session kept', async () => {
    const sent = send()
    expect(sent.headers.Authorization).toBe('Bearer jwt-desktop')
    await answer(sent, coded)
    expect(flow.handleBrowserChanged).toHaveBeenCalledWith('jwt-desktop')
    expect(flow.handleTokenExpiry).not.toHaveBeenCalled()
  })

  it('sends nothing of a refused token from this tab, so a public form still submits', () => {
    useRefusedToken().refuse('jwt-desktop')
    const submit = send('/forms/contact/answer', { method: 'POST' })
    expect(submit.headers.Authorization).toBeUndefined()
    expect(session().token).toBe('jwt-desktop')
  })

  it('keeps the session for a 401 to a request that left without the token, the notice shown again', async () => {
    useRefusedToken().refuse('jwt-desktop')
    await answer(send('/open/workspaces'), plain)
    expect(flow.handleBrowserChanged).toHaveBeenCalledWith()
    expect(flow.handleTokenExpiry).not.toHaveBeenCalled()
  })

  it('takes nothing from a 401 for a token replaced since, signed in again here', async () => {
    const withToken = send()
    useRefusedToken().refuse('jwt-desktop')
    const withoutToken = send()
    session().token = 'jwt-phone'
    expect(send().headers.Authorization).toBe('Bearer jwt-phone')

    await answer(withToken, coded)
    await answer(withoutToken, plain)
    expect(flow.handleBrowserChanged).not.toHaveBeenCalled()
    expect(flow.handleTokenExpiry).not.toHaveBeenCalled()
  })

  it('ends the session for a 401 to the token itself, as before', async () => {
    await answer(send(), plain)
    await answer(send(), null)
    expect(flow.handleTokenExpiry).toHaveBeenCalledTimes(2)
    expect(flow.handleBrowserChanged).not.toHaveBeenCalled()
  })

  it('takes a token the caller sends itself, while the tab refuses it, at its word', async () => {
    useRefusedToken().refuse('jwt-desktop')
    const retry = send('/user', { headers: { Authorization: 'Bearer jwt-desktop' } })
    expect(retry.headers.Authorization).toBe('Bearer jwt-desktop')
    await answer(retry, plain)
    expect(flow.handleTokenExpiry).toHaveBeenCalledOnce()
  })
})
