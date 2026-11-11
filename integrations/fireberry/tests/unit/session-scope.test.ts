import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/*
 * A browser tab can change hands: someone signs out of Fireberry and another
 * person signs in, or the same person opens another organization. Formy's
 * access token and the cached field metadata belong to one person in one
 * organization, are stored under "<organization>:<user>", and are never used
 * for anyone else.
 */

const ORG = '6faa241f-590b-47d8-bff9-9f61076c8ee2'
const ANNA = 'a6a54dd6-9cfe-4a3e-9135-a9ffc3a662f6'
const BEN = 'b7b65ee7-0aaf-4b4f-8246-b0aa0b773b07'
const later = () => Math.floor(Date.now() / 1000) + 3600

async function loadApi() {
  vi.resetModules()
  return import('../../src/core/api')
}

beforeEach(() => {
  sessionStorage.clear()
  localStorage.clear()
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.doUnmock('@fireberry/sdk/client')
  Object.defineProperty(window, 'parent', { value: window, configurable: true })
})

describe('the access token', () => {
  it('is used only for the person and organization it belongs to', async () => {
    sessionStorage.setItem(`formy:fireberry:session:${ORG}:${ANNA}`, JSON.stringify({ token: 'anna-token', expires_at: later() }))
    const api = await loadApi()

    api.configureSession({ orgId: ORG, userId: ANNA, onSignedOut: () => undefined })
    expect(api.hasSession()).toBe(true)

    // Ben signs in to Fireberry in the same tab: Anna's token is not his, and is dropped.
    api.configureSession({ orgId: ORG, userId: BEN, onSignedOut: () => undefined })
    expect(api.hasSession()).toBe(false)
    expect(sessionStorage.getItem(`formy:fireberry:session:${ORG}:${ANNA}`)).toBeNull()

    api.configureSession({ orgId: ORG, userId: ANNA, onSignedOut: () => undefined })
    expect(api.hasSession()).toBe(false)
  })

  it('belongs to the organization too, and forgets the unscoped one older builds kept', async () => {
    sessionStorage.setItem('formy:fireberry:session', JSON.stringify({ token: 'old', expires_at: later() }))
    sessionStorage.setItem(`formy:fireberry:session:${ORG}:${ANNA}`, JSON.stringify({ token: 'anna-token', expires_at: later() }))
    const api = await loadApi()

    api.configureSession({ orgId: '00000000-0000-4000-8000-000000000001', userId: ANNA, onSignedOut: () => undefined })

    expect(api.hasSession()).toBe(false)
    expect(sessionStorage.getItem('formy:fireberry:session')).toBeNull()
    expect(sessionStorage.getItem(`formy:fireberry:session:${ORG}:${ANNA}`)).toBeNull()
  })

  it('is stored under the person it was issued to', async () => {
    const api = await loadApi()
    api.configureSession({ orgId: ORG.toUpperCase(), userId: ANNA, onSignedOut: () => undefined })
    api.setSession({ token: 'anna-token', expires_at: later() })

    expect(JSON.parse(sessionStorage.getItem(`formy:fireberry:session:${ORG}:${ANNA}`) ?? '{}').token).toBe('anna-token')
    expect(sessionStorage.getItem(api.connectedHintKey(ORG, ANNA))).toBeNull()
  })

  it('is never sent for anyone else', async () => {
    const calls: { url: string; headers: Record<string, string> }[] = []
    vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
      calls.push({ url, headers: (init.headers ?? {}) as Record<string, string> })
      return new Response(JSON.stringify({ code: 'fireberry.session_expired', message: 'x' }), { status: 401 })
    }))
    const api = await loadApi()
    api.configureSession({ orgId: ORG, userId: ANNA, onSignedOut: () => undefined })
    api.setSession({ token: 'anna-token', expires_at: later() })

    api.configureSession({ orgId: ORG, userId: BEN, onSignedOut: () => undefined })
    await expect(api.api.state()).rejects.toMatchObject({ status: 401 })

    expect(calls.length).toBeGreaterThan(0)
    expect(calls[0]?.url).toContain('/session/refresh')
    expect(calls.some((call) => Object.values(call.headers).includes('anna-token'))).toBe(false)
  })
})

describe('the signed document download', () => {
  it('sends no token at all once the session ran out and could not be refreshed', async () => {
    const calls: { url: string; headers: Record<string, string> }[] = []
    vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
      calls.push({ url, headers: (init.headers ?? {}) as Record<string, string> })
      return new Response(JSON.stringify({ code: 'fireberry.session_expired', message: 'x' }), { status: 401 })
    }))
    const api = await loadApi()
    api.configureSession({ orgId: ORG, userId: ANNA, onSignedOut: () => undefined })
    // Run out: within the half minute a token is no longer used for.
    api.setSession({ token: 'stale-token', expires_at: Math.floor(Date.now() / 1000) + 10 })

    await expect(api.api.returnFile(7)).rejects.toMatchObject({ status: 401 })

    const download = calls.find((call) => call.url.includes('/returns/7/file'))
    expect(download?.headers['X-Formy-Fireberry-Session']).toBe('')
  })
})

describe('field metadata from Fireberry', () => {
  type GetField = (objectType: number, name: string) => Promise<unknown>

  function fakeSdk(userId: string, getField: GetField) {
    return class {
      context: unknown = null
      api = {
        metadata: {
          getFields: async () => ['accountname'],
          getField: async (objectType: number, name: string) => getField(objectType, name),
        },
      }

      async initializeContext(): Promise<void> {
        this.context = { user: { id: userId, organizationId: ORG, fullName: 'x', permissions: { objects: {}, features: {} } } }
      }
    }
  }

  async function loadSdk(userId: string, getField: GetField) {
    vi.resetModules()
    vi.doMock('@fireberry/sdk/client', () => ({ default: fakeSdk(userId, getField) }))
    Object.defineProperty(window, 'parent', { value: {}, configurable: true })
    Object.defineProperty(document, 'referrer', { value: 'https://app.fireberry.com/', configurable: true })
    const sdk = await import('../../src/core/sdk')
    await sdk.connectToHost()
    return sdk
  }

  it('is kept per organization and person, and the unscoped cache of older builds is dropped', async () => {
    localStorage.setItem('formy:meta:1', JSON.stringify({ at: Date.now(), value: { accountname: { name: 'accountname', label: 'מישהו אחר', type: 'text' } } }))
    const getField = vi.fn(async (_objectType: number, _name: string) => ({ name: 'accountname', label: 'שם לקוח', type: 'text' }))

    const anna = await loadSdk(ANNA, getField)
    expect(localStorage.getItem('formy:meta:1')).toBeNull()
    expect((await anna.fieldsMeta(1, ['accountname']))[0]?.label).toBe('שם לקוח')
    expect(localStorage.getItem(`formy:meta:${ORG}:${ANNA}:1`)).not.toBeNull()
    expect(getField).toHaveBeenCalledTimes(1)

    // Anna again: answered from her cache.
    await anna.fieldsMeta(1, ['accountname'])
    expect(getField).toHaveBeenCalledTimes(1)

    // Ben in the same browser: asked afresh, never answered from Anna's.
    const ben = await loadSdk(BEN, getField)
    await ben.fieldsMeta(1, ['accountname'])
    expect(getField).toHaveBeenCalledTimes(2)
  })
})
