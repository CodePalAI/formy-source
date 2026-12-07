import { afterEach, describe, expect, it, vi } from 'vitest'
import fixture from '../fixtures/audit-send-steps.json'
import { SEND_STEPS, SEND_STEP_CONTRACT, SEND_STEP_EVENT, SEND_STEP_PATH, sendStepPayload } from '../../lib/audit/send-step.js'

describe('send-step payload', () => {
  it('lists the same steps and actions as the API (fixture shared with Pest)', () => {
    expect(JSON.parse(JSON.stringify(SEND_STEPS))).toEqual(fixture)
  })

  it('rebuilds a payload from the share page with only the step and action', () => {
    expect(sendStepPayload('/forms/my-form/show/share', { formId: 42, step: 'share', action: 'whatsapp' })).toEqual({
      url: SEND_STEP_PATH,
      path: SEND_STEP_PATH,
      targetId: 42,
      properties: { send_contract: SEND_STEP_CONTRACT, step: 'share', action: 'whatsapp' },
    })
  })

  it.each([
    ['/forms/my-form/edit', 42, 'ready_to_send', 'viewed'],
    ['/forms/my-form/show/share/extra', 42, 'ready_to_send', 'viewed'],
    ['/forms/%2e%2e/show/share', 42, 'ready_to_send', 'viewed'],
    ['/forms/my-form/show/share', 42, 'share', 'viewed'],
    ['/forms/my-form/show/share', 42, 'ready_to_send', 'sent'],
    ['/forms/my-form/show/share', 42, 'constructor', 'viewed'],
    ['/forms/my-form/show/share', 0, 'ready_to_send', 'viewed'],
    ['/forms/my-form/show/share', '42', 'ready_to_send', 'viewed'],
  ])('refuses %s with form %s, %s/%s', (path, formId, step, action) => {
    expect(sendStepPayload(path, { formId: formId as number, step, action })).toBeNull()
  })
})

describe('send-step transport', () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.resetModules() })

  async function setup({ path = '/forms/PRIVATE-SLUG/show/share', allowed = true } = {}) {
    vi.resetModules()
    const fetch = vi.fn().mockResolvedValue({ ok: true })
    const sendBeacon = vi.fn().mockReturnValue(true)
    const location = new URL(path, 'https://example.test')
    vi.stubGlobal('window', { location, innerWidth: 1280, innerHeight: 800 })
    vi.stubGlobal('document', { cookie: '', title: 'PRIVATE TITLE', referrer: 'https://example.test/forms/PRIVATE' })
    vi.stubGlobal('navigator', { sendBeacon })
    vi.stubGlobal('fetch', fetch)
    const track = await import('../../lib/audit/track.js')
    track.configureAuditTracking({ baseUrl: 'https://api.example.test', token: () => 'synthetic-bearer', authoringAllowed: () => allowed })
    return { ...track, fetch, sendBeacon, bodies: () => fetch.mock.calls.map(([, request]) => JSON.parse(request.body)) }
  }

  it('sends a rebuilt event with the bearer and no page details', async () => {
    const t = await setup()
    t.trackAuditEvent(SEND_STEP_EVENT, {
      targetId: 42, title: 'PRIVATE TITLE', search: 'PRIVATE', referrer: '/forms/PRIVATE',
      properties: { send_contract: SEND_STEP_CONTRACT, step: 'ready_to_send', action: 'publish', phone: 'PRIVATE' },
    }, { beacon: true })
    expect(t.sendBeacon).not.toHaveBeenCalled()
    expect(t.fetch).toHaveBeenCalledTimes(1)
    const [, request] = t.fetch.mock.calls[0]
    expect(request.headers.Authorization).toBe('Bearer synthetic-bearer')
    expect(request.referrerPolicy).toBe('no-referrer')
    const body = t.bodies()[0]
    expect(body).toMatchObject({ event: SEND_STEP_EVENT, url: SEND_STEP_PATH, path: SEND_STEP_PATH, target_id: '42' })
    expect(body.properties).toEqual({ send_contract: SEND_STEP_CONTRACT, step: 'ready_to_send', action: 'publish' })
    for (const key of ['title', 'referrer', 'search', 'viewport', 'locale']) expect(body).not.toHaveProperty(key)
    expect(JSON.stringify(body)).not.toContain('PRIVATE')
  })

  it('drops the event off the share page, for an unknown action, or when authoring is not allowed', async () => {
    let t = await setup({ path: '/forms/PRIVATE-SLUG/edit' })
    t.trackAuditEvent(SEND_STEP_EVENT, { targetId: 42, properties: { send_contract: SEND_STEP_CONTRACT, step: 'share', action: 'whatsapp' } })
    t.trackAuditEvent(SEND_STEP_EVENT, { targetId: 42, properties: { send_contract: SEND_STEP_CONTRACT, step: 'share', action: 'sent' } })
    expect(t.fetch).not.toHaveBeenCalled()

    t = await setup({ allowed: false })
    t.trackAuditEvent(SEND_STEP_EVENT, { targetId: 42, properties: { send_contract: SEND_STEP_CONTRACT, step: 'share', action: 'whatsapp' } })
    expect(t.fetch).not.toHaveBeenCalled()

    t = await setup()
    t.trackAuditEvent('navigation.page_view', { targetId: 42, properties: { send_contract: SEND_STEP_CONTRACT, step: 'share', action: 'whatsapp' } })
    expect(t.fetch).not.toHaveBeenCalled()
  })
})
