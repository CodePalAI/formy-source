import { afterEach, describe, expect, it, vi } from 'vitest'

/**
 * Session Replay's recorder snapshots the page as it starts and serializes
 * every DOM change after that. A document that opens on an indexable marketing
 * page (where search visitors land) starts without it and adds it on the first
 * page of the app the visitor reaches. See
 * docs/seo/decision-log/2026-11-04-page-experience.md.
 */
const sentry = vi.hoisted(() => ({
  init: vi.fn(),
  browserTracingIntegration: vi.fn(() => ({ name: 'BrowserTracing' })),
  replayIntegration: vi.fn(() => ({ name: 'Replay' })),
  addIntegration: vi.fn(),
  addEventProcessor: vi.fn(),
}))

vi.mock('@sentry/nuxt', () => sentry)

type Route = { path: string, fullPath: string }
type AfterEachHook = (to: Route, from: Route, failure?: unknown) => void

const TOKEN = 'LIVE-TOKEN-5f2c'

async function loadConfigOn (path: string, { sessionReplayRate = 0.02, errorReplayRate = 1, withRouter = true } = {}) {
  vi.resetModules()
  Object.values(sentry).forEach((mock) => mock.mockClear())
  const hooks: AfterEachHook[] = []
  const url = new URL(path, 'https://formy.co.il')
  vi.stubGlobal('window', { location: { pathname: url.pathname, search: url.search, href: url.href, hostname: url.hostname } })
  vi.stubGlobal('useRuntimeConfig', () => ({
    public: {
      env: 'production',
      appVersion: 'abc123',
      appUrl: 'https://formy.co.il',
      apiBase: 'https://formy.co.il/api',
      SENTRY_DSN_PUBLIC: 'https://public@o1.ingest.sentry.io/1',
      // The production defaults (infra/terraform/variables.tf).
      SENTRY_REPLAY_SAMPLE_RATE: sessionReplayRate,
      SENTRY_ERROR_REPLAY_SAMPLE_RATE: errorReplayRate,
      journey: { enabled: true, replay: false },
    },
  }))
  if (withRouter) {
    vi.stubGlobal('useRouter', () => ({
      afterEach (hook: AfterEachHook) {
        hooks.push(hook)
        return () => { hooks.splice(hooks.indexOf(hook), 1) }
      },
    }))
  }
  await import('../../sentry.client.config')
  expect(sentry.init).toHaveBeenCalledTimes(1)

  let from: Route = { path: url.pathname, fullPath: `${url.pathname}${url.search}` }
  const navigate = (target: string, failure?: unknown) => {
    const next = new URL(target, 'https://formy.co.il')
    const to = { path: next.pathname, fullPath: `${next.pathname}${next.search}` }
    ;[...hooks].forEach((hook) => hook(to, from, failure))
    if (!failure) from = to
  }

  return { options: sentry.init.mock.calls[0][0], navigate, hooks }
}

const integrationNames = (options: { integrations: { name: string }[] }) => options.integrations.map((integration) => integration.name)

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('Session Replay on a document opened on a marketing page', () => {
  it.each([
    '/',
    '/blog/rental-agreement-guide',
    '/templates/form-116',
    '/templates/car-sale-agreement-form-template',
    '/templates/industries/real_estate_forms',
    '/tools/signature-maker',
    '/pricing',
  ])('starts without the recorder on %s', async (path) => {
    const { options } = await loadConfigOn(path)

    expect(sentry.replayIntegration).not.toHaveBeenCalled()
    expect(integrationNames(options)).toEqual(['BrowserTracing'])
    // The rates stay in the client options for the recorder added later.
    expect(options.replaysSessionSampleRate).toBe(0.02)
    expect(options.replaysOnErrorSampleRate).toBe(1)
  })

  it('adds the recorder once, on the first page of the app the visitor reaches', async () => {
    const { navigate, hooks } = await loadConfigOn('/templates/form-116?utm_source=google')

    navigate('/templates/form-116?utm_source=google')
    navigate('/blog/digital-stamp-guide')
    expect(sentry.addIntegration).not.toHaveBeenCalled()

    navigate('/forms/create?template=form-116')
    expect(sentry.addIntegration).toHaveBeenCalledTimes(1)
    expect(sentry.addIntegration.mock.calls[0][0]).toEqual({ name: 'Replay' })
    expect(hooks).toHaveLength(0)

    navigate('/home')
    expect(sentry.addIntegration).toHaveBeenCalledTimes(1)
  })

  it('records with the same credential scrubbing as a recorder started at load', async () => {
    const { navigate } = await loadConfigOn('/blog/rental-agreement-guide')

    navigate('/home')
    const { beforeAddRecordingEvent } = sentry.replayIntegration.mock.calls[0][0]
    const recorded = beforeAddRecordingEvent({
      data: { tag: 'breadcrumb', payload: { category: 'navigation', data: { to: `/signing/${TOKEN}` } } },
    })
    expect(JSON.stringify(recorded)).not.toContain(TOKEN)
  })

  it.each([
    ['a public form opened with answers in its query', '/forms/contact-us?name=%D7%93%D7%A0%D7%94&phone=0501234567'],
    ['a credential page', `/signing/${TOKEN}`],
  ])('does not start the recorder on %s', async (_label, target) => {
    const { navigate } = await loadConfigOn('/templates/form-116')

    navigate(target)
    expect(sentry.addIntegration).not.toHaveBeenCalled()

    navigate('/home')
    expect(sentry.addIntegration).toHaveBeenCalledTimes(1)
  })

  it('ignores a navigation that did not happen', async () => {
    // The credential-route isolation aborts the client navigation and loads a
    // new document instead.
    const { navigate } = await loadConfigOn('/blog/rental-agreement-guide')

    navigate('/home', { type: 4 })
    expect(sentry.addIntegration).not.toHaveBeenCalled()
  })

  it('watches no navigation when both replay rates are 0', async () => {
    const { navigate, hooks } = await loadConfigOn('/templates/form-116', { sessionReplayRate: 0, errorReplayRate: 0 })

    expect(hooks).toHaveLength(0)
    navigate('/home')
    expect(sentry.replayIntegration).not.toHaveBeenCalled()
    expect(sentry.addIntegration).not.toHaveBeenCalled()
  })

  it('loads without a router', async () => {
    const { options } = await loadConfigOn('/templates/form-116', { withRouter: false })

    expect(integrationNames(options)).toEqual(['BrowserTracing'])
    expect(sentry.addIntegration).not.toHaveBeenCalled()
  })
})

describe('Session Replay on a document opened in the app', () => {
  it.each([
    '/home',
    '/forms/create',
    '/forms/contact-us?utm_source=whatsapp',
    '/templates/my-templates',
    '/login',
  ])('starts the recorder at load on %s, as before', async (path) => {
    const { options, hooks } = await loadConfigOn(path)

    expect(sentry.replayIntegration).toHaveBeenCalledTimes(1)
    expect(integrationNames(options)).toEqual(['BrowserTracing', 'Replay'])
    expect(hooks).toHaveLength(0)
  })
})
