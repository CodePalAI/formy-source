import { randomUUID } from 'node:crypto'
import { resolve } from 'node:path'
import { build } from 'esbuild'
import { expect, test } from '@playwright/test'

test('plays real masked capture after API ingestion, private storage and admin serialization', async ({ page, request }) => {
  test.skip(process.env.JOURNEY_TEST_REPLAY !== '1', 'Requires replay enabled on an isolated API')
  test.setTimeout(60000)
  const api = new URL(process.env.PLAYWRIGHT_API_BASE_URL!)
  expect(api.protocol).toBe('http:')
  expect(['127.0.0.1', 'localhost']).toContain(api.hostname)
  const registration = await request.post(`${api.origin}/register`, {
    data: {
      name: 'Synthetic replay user', email: `replay-${randomUUID()}@example.test`,
      password: 'Synthetic-Replay-Only-123!', password_confirmation: 'Synthetic-Replay-Only-123!', agree_terms: true,
    },
  })
  expect(registration.ok(), await registration.text()).toBe(true)
  const { user, token } = await registration.json()
  const headers = { Authorization: `Bearer ${token}`, Accept: 'application/json' }
  try {
    const context = await request.post(`${api.origin}/journey/contexts`, { headers, data: {} })
    expect(context.ok(), await context.text()).toBe(true)
    const { token: contextToken, policy } = await context.json()
    expect(policy.replay_enabled).toBe(true)
    const visitId = randomUUID()
    const started = new Date().toISOString()
    const bundle = await build({
      stdin: {
        contents: `
          import { createJourneyRecorder } from './lib/journey/replay.js';
          import { readWebsiteReplay } from './lib/backoffice/website-journey.js';
          import { Replayer } from '@rrweb/replay';
          window.roundtrip = { createJourneyRecorder, readWebsiteReplay, Replayer };
        `,
        resolveDir: resolve(process.cwd()),
      },
      bundle: true, write: false, format: 'iife', platform: 'browser',
    })
    await page.setContent('<!doctype html><html><head></head><body><h1>PRIVATE SYNTHETIC HEADING</h1><input value="PRIVATE ANSWER"><p>Example</p></body></html>')
    const script = await page.addScriptTag({ content: bundle.outputFiles[0].text })
    await script.evaluate(node => node.remove())
    const segments = await page.evaluate(async (visitId) => {
      const harness = (window as Window & { roundtrip: { createJourneyRecorder: (options: object) => { stop: () => void } } }).roundtrip
      const uploaded: Array<{ visit_id: string; sequence: number; events: object[] }> = []
      let recording = false
      let ready = false
      const recorder = harness.createJourneyRecorder({
        visit: { id: visitId, path: '/pricing' }, document, now: () => 0,
        window: {
          navigator: { hardwareConcurrency: 8 },
          requestIdleCallback: callback => window.requestIdleCallback(() => callback({ timeRemaining: () => 50 })),
          cancelIdleCallback: id => window.cancelIdleCallback(id),
          setInterval: () => 1, clearInterval: () => {},
        },
        upload: async body => { uploaded.push(body) },
        status: value => { recording ||= value === 'recording'; ready ||= value === 'ready' },
      })
      const until = async (condition: () => boolean) => {
        for (let i = 0; i < 100 && !condition(); i++) await new Promise(resolve => setTimeout(resolve, 20))
        if (!condition()) throw new Error('Synthetic recorder failed to reach the expected state')
      }
      await until(() => recording)
      document.querySelector('p')!.textContent = 'PRIVATE MUTATION'
      await new Promise(resolve => setTimeout(resolve, 30))
      recorder.stop()
      await until(() => ready)
      return uploaded
    }, visitId)
    expect(segments).toHaveLength(1)
    const observed = new Date().toISOString()
    const admitted = await request.post(`${api.origin}/journey/events`, {
      headers, data: { context_token: contextToken, events: [{
        type: 'visit', id: visitId, session_id: randomUUID(), tab_id: randomUUID(),
        path: '/pricing', route: 'pricing', started_at: started, observed_at: observed,
        active_ms: 0, ended: true, replay_status: 'recording',
      }] },
    })
    expect(admitted.status(), await admitted.text()).toBe(202)
    const stored = await request.post(`${api.origin}/journey/replay-segments`, {
      headers, data: { context_token: contextToken, ...segments[0] },
    })
    expect(stored.status(), await stored.text()).toBe(202)
    const adminLogin = await request.post(`${api.origin}/login`, {
      data: { email: 'e2e@example.test', password: 'Abcd@1234', remember: false },
    })
    expect(adminLogin.ok()).toBe(true)
    const adminHeaders = { Authorization: `Bearer ${(await adminLogin.json()).token}` }
    const journey = await request.get(`${api.origin}/admin/users/${user.id}/journey`, { headers: adminHeaders })
    expect(journey.ok()).toBe(true)
    const visit = (await journey.json()).data[0].visits[0]
    expect(visit.replay_status).toBe('ready')
    const replay = await request.get(`${api.origin}/admin/users/${user.id}/journey/replay/${visit.replay_segments[0].id}`, { headers: adminHeaders })
    expect(replay.ok()).toBe(true)
    const wire = await replay.json()
    expect(JSON.stringify(wire)).not.toContain('PRIVATE')
    const rendered = await page.evaluate(async (wire) => {
      const { readWebsiteReplay, Replayer } = (window as Window & { roundtrip: {
        readWebsiteReplay: (response: object) => { events: object[] },
        Replayer: new (events: object[], options: object) => {
          iframe: HTMLIFrameElement; pause: (at: number) => void; destroy: () => void
        },
      } }).roundtrip
      const root = document.createElement('div')
      document.body.append(root)
      const player = new Replayer(readWebsiteReplay(wire).events, { root, useVirtualDom: false, triggerFocus: false })
      player.pause(0)
      await new Promise(resolve => setTimeout(resolve, 100))
      const result = {
        sandbox: player.iframe.getAttribute('sandbox'),
        policy: player.iframe.contentDocument?.querySelector('meta[http-equiv="content-security-policy" i]')?.getAttribute('content'),
        text: player.iframe.contentDocument?.body.textContent,
      }
      player.destroy()
      return result
    }, wire)
    expect(rendered.sandbox).toBe('allow-same-origin')
    expect(rendered.policy).toContain("default-src 'none'")
    expect(rendered.text).toBeTruthy()
    expect(rendered.text).not.toContain('PRIVATE')
  } finally {
    const removed = await request.delete(`${api.origin}/user`, { headers })
    expect(removed.ok(), await removed.text()).toBe(true)
  }
})
