import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() }))
vi.mock('~/api/base', () => ({ apiService: api }))

import { formsApi } from '../../api/forms'
import {
  GUEST_AI_CAPABILITY_KEY,
  GUEST_AI_CLAIM_PATH,
  GUEST_AI_DEVICE_KEY,
  guestDeviceId,
  isGuestCapability,
  peekGuestCapability,
  rememberGuestCapability,
  takeGuestCapability,
} from '../../lib/forms/guest-ai-capability.js'
import { CREATE_ENTRY_STEPS, CREATE_START_METHODS, resolveCreateEntry, resolveCreateStartMethod } from '../../lib/forms/createFlow.js'
import { isGuestAiClaimDestination, isPostAuthLandingUrl, resolvePostAuthDestination } from '../../lib/auth/post-auth-destination'
import { GUEST_AI_STATES, useGuestAiConverter } from '../../composables/forms/useGuestAiConverter.js'

/*
 * The no-signup converter in the browser: the API calls carry the capability
 * in a header and never in a URL, the capability lives in this tab only and is
 * used once, the create screen claims it on arrival, and the widget's states
 * follow what the API answers.
 */

const TOKEN = `fgc_${'a'.repeat(43)}`

class MemoryStorage {
  store = new Map<string, string>()
  getItem(key: string) { return this.store.has(key) ? this.store.get(key)! : null }
  setItem(key: string, value: string) { this.store.set(key, String(value)) }
  removeItem(key: string) { this.store.delete(key) }
  clear() { this.store.clear() }
  key(index: number) { return [...this.store.keys()][index] ?? null }
  get length() { return this.store.size }
}

let session: MemoryStorage
let local: MemoryStorage
const originals: Record<string, PropertyDescriptor | undefined> = {}

beforeEach(() => {
  Object.values(api).forEach((mock) => mock.mockReset())
  session = new MemoryStorage()
  local = new MemoryStorage()
  for (const [name, value] of [['sessionStorage', session], ['localStorage', local]] as const) {
    originals[name] = Object.getOwnPropertyDescriptor(globalThis, name)
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value })
  }
})

afterEach(() => {
  vi.useRealTimers()
  for (const name of ['sessionStorage', 'localStorage']) {
    if (originals[name]) Object.defineProperty(globalThis, name, originals[name]!)
    else Reflect.deleteProperty(globalThis, name)
  }
})

describe('guest converter API calls', () => {
  it('sends the file, the consent and the CAPTCHA, with the device in a header', () => {
    const file = new File(['%PDF'], 'טופס.pdf', { type: 'application/pdf' })
    formsApi.aiGuest.generate(file, { captchaToken: 'solved', consentVersion: '2026-10-17', deviceId: 'device-aaaaaaaaaaaaaaaa' })

    const [url, body, options] = api.post.mock.calls[0]
    expect(url).toBe('/forms/ai-guest/generate')
    expect(body.get('file')).toBe(file)
    expect(body.get('consent')).toBe('1')
    expect(body.get('consent_version')).toBe('2026-10-17')
    expect(body.get('g-recaptcha-response')).toBe('solved')
    expect(options).toEqual({ headers: { 'X-Formy-Guest-Device': 'device-aaaaaaaaaaaaaaaa' }, retry: 0 })
  })

  it('reads and claims with the capability in a header, never in the URL', () => {
    formsApi.aiGuest.get(TOKEN)
    formsApi.aiGuest.claim(TOKEN)

    expect(api.get).toHaveBeenCalledWith('/forms/ai-guest/completion', { headers: { 'X-Formy-Guest-Capability': TOKEN } })
    expect(api.post).toHaveBeenCalledWith('/forms/ai-guest/claim', {}, { headers: { 'X-Formy-Guest-Capability': TOKEN }, retry: 0 })
    expect(JSON.stringify([...api.get.mock.calls[0].slice(0, 1), ...api.post.mock.calls[0].slice(0, 1)])).not.toContain(TOKEN)
  })
})

describe('the capability in this tab', () => {
  it('keeps it in session storage until its claim window closes, and hands it out once', () => {
    expect(rememberGuestCapability({ token: TOKEN, claimableUntil: '2026-10-17T13:00:00Z' })).toBe(true)
    expect(session.getItem(GUEST_AI_CAPABILITY_KEY)).toContain(TOKEN)
    expect(local.getItem(GUEST_AI_CAPABILITY_KEY)).toBeNull()

    const before = Date.parse('2026-10-17T12:59:00Z')
    expect(peekGuestCapability(before)).toBe(TOKEN)
    expect(peekGuestCapability(Date.parse('2026-10-17T13:00:01Z'))).toBeNull()

    expect(takeGuestCapability(before)).toBe(TOKEN)
    expect(takeGuestCapability(before)).toBeNull()
  })

  it('refuses anything that is not a capability', () => {
    expect(rememberGuestCapability({ token: 'fgc_short' })).toBe(false)
    session.setItem(GUEST_AI_CAPABILITY_KEY, '{not json')
    expect(takeGuestCapability()).toBeNull()
    session.setItem(GUEST_AI_CAPABILITY_KEY, JSON.stringify({ token: 'https://evil.example' }))
    expect(takeGuestCapability()).toBeNull()
    expect(isGuestCapability(TOKEN)).toBe(true)
  })

  it('makes this browser one random id, once', () => {
    const id = guestDeviceId()

    expect(id).toMatch(/^[A-Za-z0-9_-]{16,64}$/)
    expect(local.getItem(GUEST_AI_DEVICE_KEY)).toBe(id)
    expect(guestDeviceId()).toBe(id)
  })
})

describe('the claim on the create screen', () => {
  it('opens the claim directly for a signed-in author, never for a guest', () => {
    expect(resolveCreateEntry({ from: 'guest-ai' }, { isAuthenticated: true }))
      .toMatchObject({ step: CREATE_ENTRY_STEPS.DIRECT, method: CREATE_START_METHODS.GUEST_AI })
    expect(resolveCreateEntry({ from: 'guest-ai' }, { isAuthenticated: false }).method).not.toBe(CREATE_START_METHODS.GUEST_AI)
    expect(resolveCreateStartMethod({ from: 'guest-ai' }, { isAuthenticated: false })).toBe(CREATE_START_METHODS.CHOOSE)
  })

  it('takes a brand-new account straight to the claim, and only to exactly it', () => {
    expect(GUEST_AI_CLAIM_PATH).toBe('/forms/create?from=guest-ai')
    expect(isGuestAiClaimDestination(GUEST_AI_CLAIM_PATH)).toBe(true)
    expect(resolvePostAuthDestination({ isNewUser: true, intendedUrl: GUEST_AI_CLAIM_PATH })).toBe(GUEST_AI_CLAIM_PATH)
    expect(resolvePostAuthDestination({ isNewUser: true, intendedUrl: '/forms/create?from=guest-ai&x=1' })).toEqual({ name: 'forms-create' })
    expect(resolvePostAuthDestination({ isNewUser: true, intendedUrl: '/forms/create?from=hero' })).toEqual({ name: 'forms-create' })
    // A returning account that logged in to save it comes back to it too.
    expect(isPostAuthLandingUrl(GUEST_AI_CLAIM_PATH)).toBe(true)
    expect(resolvePostAuthDestination({ intendedUrl: GUEST_AI_CLAIM_PATH })).toBe(GUEST_AI_CLAIM_PATH)
  })
})

function fakeGuestApi(overrides: Record<string, unknown> = {}) {
  return {
    status: vi.fn().mockResolvedValue({
      enabled: true,
      reason: null,
      consent_version: '2026-10-17',
      limits: { max_bytes: 5 * 1024 * 1024, max_pages: 3 },
    }),
    generate: vi.fn().mockResolvedValue({ capability: TOKEN, claimable_until: '2099-01-01T00:00:00Z' }),
    get: vi.fn().mockResolvedValue({ status: 'completed', result: { title: 'טופס', properties: [] } }),
    ...overrides,
  }
}

function refusal(status: number, data: Record<string, unknown>) {
  return Object.assign(new Error('refused'), { status, data })
}

const flush = () => new Promise((resolve) => setImmediate(resolve))

describe('the converter widget’s states', () => {
  it('opens when the API says so, and stays out of the way when it does not', async () => {
    const open = useGuestAiConverter({ api: fakeGuestApi() })
    await open.check()
    expect(open.state.value).toBe(GUEST_AI_STATES.IDLE)

    const paused = useGuestAiConverter({ api: fakeGuestApi({ status: vi.fn().mockResolvedValue({ enabled: false, reason: 'paused' }) }) })
    await paused.check()
    expect(paused.state.value).toBe(GUEST_AI_STATES.PAUSED)

    const unreachable = useGuestAiConverter({ api: fakeGuestApi({ status: vi.fn().mockRejectedValue(new Error('offline')) }) })
    await unreachable.check()
    expect(unreachable.state.value).toBe(GUEST_AI_STATES.CLOSED)
  })

  it('uploads, waits, and shows the form when it is ready', async () => {
    vi.useFakeTimers()
    const get = vi.fn()
      .mockResolvedValueOnce({ status: 'processing', result: null })
      .mockResolvedValueOnce({ status: 'completed', result: { title: 'טופס הרשמה', properties: [{ name: 'שם' }] } })
    const guestApi = fakeGuestApi({ get })
    const converter = useGuestAiConverter({ api: guestApi, pollIntervalMs: 10 })
    await converter.check()

    await converter.convert(new File(['%PDF'], 'a.pdf', { type: 'application/pdf' }), 'solved')
    expect(converter.state.value).toBe(GUEST_AI_STATES.WORKING)
    expect(guestApi.generate.mock.calls[0][1]).toMatchObject({ captchaToken: 'solved', consentVersion: '2026-10-17' })
    expect(peekGuestCapability()).toBe(TOKEN)

    await vi.advanceTimersByTimeAsync(10)
    await vi.advanceTimersByTimeAsync(10)

    expect(converter.state.value).toBe(GUEST_AI_STATES.READY)
    expect(converter.structure.value.title).toBe('טופס הרשמה')
    expect(get).toHaveBeenCalledWith(TOKEN)
  })

  it('says why an upload was refused, and points past a limit to an account', async () => {
    const converter = useGuestAiConverter({
      api: fakeGuestApi({ generate: vi.fn().mockRejectedValue(refusal(429, { reason: 'device_limit', message: 'עד 2 ביום' })) }),
    })
    await converter.check()
    await converter.convert(new File(['%PDF'], 'a.pdf'), 'solved')

    expect(converter.state.value).toBe(GUEST_AI_STATES.REFUSED)
    expect(converter.reason.value).toBe('device_limit')
    expect(converter.message.value).toBe('עד 2 ביום')
    expect(peekGuestCapability()).toBeNull()

    const budget = useGuestAiConverter({
      api: fakeGuestApi({ generate: vi.fn().mockRejectedValue(refusal(503, { reason: 'budget_exhausted', message: 'נגמרה המכסה' })) }),
    })
    await budget.check()
    await budget.convert(new File(['%PDF'], 'a.pdf'), 'solved')
    expect(budget.state.value).toBe(GUEST_AI_STATES.PAUSED)
  })

  it('ends with the reason when the conversion fails or its window closes', async () => {
    vi.useFakeTimers()
    const failed = useGuestAiConverter({
      api: fakeGuestApi({ get: vi.fn().mockResolvedValue({ status: 'failed', message: 'לא הצלחנו', error_code: 'generation_failed' }) }),
      pollIntervalMs: 10,
    })
    await failed.check()
    await failed.convert(new File(['%PDF'], 'a.pdf'), 'solved')
    await vi.advanceTimersByTimeAsync(10)
    expect(failed.state.value).toBe(GUEST_AI_STATES.FAILED)
    expect(failed.message.value).toBe('לא הצלחנו')
    expect(peekGuestCapability()).toBeNull()

    const expired = useGuestAiConverter({
      api: fakeGuestApi({ get: vi.fn().mockRejectedValue(refusal(410, { reason: 'expired', message: 'עבר הזמן' })) }),
      pollIntervalMs: 10,
    })
    await expired.check()
    await expired.convert(new File(['%PDF'], 'a.pdf'), 'solved')
    await vi.advanceTimersByTimeAsync(10)
    expect(expired.state.value).toBe(GUEST_AI_STATES.EXPIRED)
    expect(expired.message.value).toBe('עבר הזמן')
  })

  it('starts over with nothing left behind', async () => {
    const converter = useGuestAiConverter({ api: fakeGuestApi() })
    await converter.check()
    await converter.convert(new File(['%PDF'], 'a.pdf'), 'solved')
    await flush()

    converter.reset()

    expect(converter.state.value).toBe(GUEST_AI_STATES.IDLE)
    expect(converter.capability.value).toBeNull()
    expect(peekGuestCapability()).toBeNull()
  })
})
