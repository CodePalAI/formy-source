import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { isExclusivelyThirdPartyEvent } from '../../lib/sentry/thirdPartyCode'

/**
 * Only errors Formy's own code took part in reach Sentry. A script a WebView
 * host evaluates into our document reports through our window.onerror, and
 * Sentry files it against a Formy route; with no Formy frame in it there is
 * nothing to fix. An error with any Formy frame must still be reported.
 *
 * Frames are oldest-first, as the browser SDK hands them to `beforeSend`.
 */

const PAGE = 'https://formy.co.il/forms/vvbynr-legal-mind-x-nbv-hqvnqtvr-b-claude-1112026-3jnyhh'
const CDN = 'https://assets.formy.co.il/br'
const OWN_ORIGINS = [PAGE, CDN, 'https://formy.co.il', 'https://formy.co.il/api']

/** Sentry's wrapper around timer and listener callbacks, as minified in production. */
const sdkWrapper = { function: 'r', filename: `${CDN}/_nuxt/DBsuU9P2.js`, lineno: 35, colno: 46641 }

const formyFrame = (fn = 'setup', file = `${CDN}/_nuxt/C0TbRUHx.js`) => ({
  function: fn,
  filename: file,
  lineno: 12,
  colno: 3401,
})

const anonymousFrame = (fn = '?', colno = 209126) => ({
  function: fn,
  filename: '<anonymous>',
  lineno: 1,
  colno,
})

function event(frames: object[] | undefined, mechanism: object = { type: 'onerror', handled: false }) {
  return {
    exception: {
      values: [
        {
          type: 'TypeError',
          value: "Cannot read properties of null (reading 'userId')",
          mechanism,
          ...(frames ? { stacktrace: { frames } } : {}),
        },
      ],
    },
  }
}

const timer = { type: 'instrument', handled: false, data: { function: 'setTimeout' } }

/**
 * FORMY-PHP-2J (event 45ea887250234652b8bd87f2ba67f783): WPS Office's Android
 * WebView, release d340b6a91. These are the frames before symbolication: the
 * oldest is Sentry's own `sentryWrapped`, bundled into one of our chunks.
 */
const wpsWebViewEvent = () =>
  event([sdkWrapper, anonymousFrame('?', 209126), anonymousFrame('Object.privateUserId', 114409)], timer)

const drops = (e: unknown, options = {}) =>
  isExclusivelyThirdPartyEvent(e, { ownOrigins: OWN_ORIGINS, ...options })

describe('errors with no Formy frame are dropped', () => {
  it('drops the WPS Office WebView script thrown from a timer (FORMY-PHP-2J)', () => {
    expect(drops(wpsWebViewEvent())).toBe(true)
  })

  it('drops a stack made only of anonymous injected script', () => {
    expect(drops(event([anonymousFrame('?', 209126), anonymousFrame('Object.privateUserId', 114409)]))).toBe(true)
  })

  it('drops code from another origin', () => {
    expect(drops(event([formyFrame('init', 'https://cdn.thirdparty.example/widget.js')]))).toBe(true)
  })

  it('drops code served from an extension or host-app scheme', () => {
    expect(drops(event([formyFrame('connect', 'chrome-extension://abc/inpage.js')]))).toBe(true)
    expect(drops(event([formyFrame('send', 'iabjs://navigation_performance_logger_android')]))).toBe(true)
  })

  it('reads the mechanism SDK 10 gives the same wrapper', () => {
    const sdk10 = { type: 'auto.browser.browserapierrors.setTimeout', handled: false }

    expect(drops(event([sdkWrapper, anonymousFrame()], sdk10))).toBe(true)
  })

  it('drops the event as the Sentry API stores it, with abs_path set', () => {
    const normalised = event(
      [{ function: 'Object.privateUserId', filename: '<anonymous>', abs_path: '<anonymous>', lineno: 1, colno: 114409 }],
    )

    expect(drops(normalised)).toBe(true)
  })
})

describe('errors with any Formy frame are kept', () => {
  it('keeps a Formy-only stack', () => {
    expect(drops(event([formyFrame('rows'), formyFrame('render')]))).toBe(false)
  })

  it('keeps a stack mixing injected and Formy frames', () => {
    expect(drops(event([formyFrame('submit'), anonymousFrame()]))).toBe(false)
    expect(drops(event([anonymousFrame(), formyFrame('submit')]))).toBe(false)
  })

  it('keeps a timer callback of ours that called into third-party code', () => {
    expect(drops(event([sdkWrapper, formyFrame('poll'), anonymousFrame()], timer))).toBe(false)
  })

  it('keeps an inline script on the page itself', () => {
    // Nuxt and app.vue put inline scripts in the document, which report the
    // page URL. Line 1 of a Formy page is ours unless proven otherwise.
    expect(drops(event([{ function: 'global code', filename: PAGE, lineno: 1, colno: 12 }]))).toBe(false)
  })

  it('keeps code from the asset CDN outside /_nuxt/', () => {
    expect(drops(event([formyFrame('boot', `${CDN}/widgets/embed.js`)]))).toBe(false)
  })

  it('keeps a /_nuxt/ chunk on any origin', () => {
    expect(drops(event([formyFrame('setup', 'https://forms.customer.example/_nuxt/abc.js')]))).toBe(false)
  })

  it('keeps a form served on a custom domain', () => {
    const customPage = 'https://forms.customer.example/forms/contact'
    const custom = event([{ function: 'x', filename: customPage, lineno: 1, colno: 40 }, anonymousFrame()])

    expect(isExclusivelyThirdPartyEvent(custom, { ownOrigins: [customPage, CDN] })).toBe(false)
  })

  it('keeps a same-origin blob: script', () => {
    expect(drops(event([formyFrame('work', 'blob:https://formy.co.il/0f6c1f1e-6f1a-4c1e-9a55-1d1f0c3a2b10'), anonymousFrame()]))).toBe(false)
  })
})

describe('the SDK wrapper frame is set aside only when it is provably the wrapper', () => {
  it('keeps a truncated stack, whose oldest frame may be ours', () => {
    // V8 keeps the newest 10 frames, so the wrapper is gone and the oldest
    // frame left could be the Formy callback that called the injected code.
    const truncated = event([sdkWrapper, ...Array.from({ length: 9 }, (_, i) => anonymousFrame('?', 100 + i))], timer)

    expect(drops(truncated)).toBe(false)
  })

  it('keeps a stack the page has made shorter by lowering Error.stackTraceLimit', () => {
    expect(drops(wpsWebViewEvent(), { stackTraceLimit: 3 })).toBe(false)
    expect(drops(wpsWebViewEvent(), { stackTraceLimit: 4 })).toBe(true)
  })

  it('keeps an uninstrumented error whose oldest frame is a short-named Formy function', () => {
    expect(drops(event([sdkWrapper, anonymousFrame()], { type: 'onerror', handled: false }))).toBe(false)
  })

  it('keeps a timer error whose oldest frame does not look like the minified wrapper', () => {
    expect(drops(event([formyFrame('onTick'), anonymousFrame()], timer))).toBe(false)
    expect(drops(event([formyFrame('?'), anonymousFrame()], timer))).toBe(false)
  })

  it('keeps a Formy frame that dispatched to an injected listener', () => {
    // Formy code calling dispatchEvent sits below the wrapper. Setting aside
    // the oldest frame leaves the wrapper itself, which counts as ours.
    const dispatched = event([formyFrame('Xe'), sdkWrapper, anonymousFrame()], {
      type: 'instrument',
      handled: false,
      data: { function: 'addEventListener' },
    })

    expect(drops(dispatched)).toBe(false)
  })

  it('keeps a chained exception, whose wrapper frame cannot be pinned down', () => {
    const chained = wpsWebViewEvent()
    chained.exception.values.unshift({
      type: 'Error',
      value: 'cause',
      mechanism: timer,
      stacktrace: { frames: [anonymousFrame()] },
    })

    expect(drops(chained)).toBe(false)
  })
})

describe('events without third-party evidence keep their current behaviour', () => {
  it('keeps an event with no stack', () => {
    expect(drops(event(undefined))).toBe(false)
    expect(drops(event([]))).toBe(false)
  })

  it('keeps a stack made only of built-ins', () => {
    // Chrome reports built-ins as `<anonymous>` with no line or column.
    const builtIns = event([{ function: 'JSON.parse', filename: '<anonymous>' }, { function: 'Array.forEach', filename: '<anonymous>' }])

    expect(drops(builtIns)).toBe(false)
  })

  it('keeps an event whose frames carry no usable path', () => {
    expect(drops(event([{ function: 'x', filename: '[native code]' }, { function: 'y' }]))).toBe(false)
  })

  it('tolerates malformed and empty events', () => {
    expect(isExclusivelyThirdPartyEvent(undefined)).toBe(false)
    expect(isExclusivelyThirdPartyEvent(null)).toBe(false)
    expect(isExclusivelyThirdPartyEvent({})).toBe(false)
    expect(isExclusivelyThirdPartyEvent({ exception: { values: [] } })).toBe(false)
    expect(isExclusivelyThirdPartyEvent({ exception: { values: [null] } })).toBe(false)
  })
})

/**
 * The real browser config, against a mocked SDK: the filter must be wired into
 * `beforeSend` with Formy's actual origins, and leave every other path alone.
 */
const sentry = vi.hoisted(() => ({
  init: vi.fn(),
  browserTracingIntegration: vi.fn(() => ({ name: 'BrowserTracing' })),
  replayIntegration: vi.fn(() => ({ name: 'Replay' })),
  addEventProcessor: vi.fn(),
}))

vi.mock('@sentry/nuxt', () => sentry)

async function loadConfig () {
  vi.resetModules()
  Object.values(sentry).forEach((mock) => mock.mockClear())
  const url = new URL(PAGE)
  vi.stubGlobal('window', {
    location: { origin: url.origin, pathname: url.pathname, search: url.search, href: url.href, hostname: url.hostname },
  })
  vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 (Linux; Android 11; SM-A725F; wv) Chrome/156.0.8078.47 Mobile Safari/537.36 WpsMoffice/26.10.0' })
  vi.stubGlobal('useRuntimeConfig', () => ({
    app: { cdnURL: CDN },
    public: {
      env: 'production',
      appVersion: 'abc123',
      appUrl: 'https://formy.co.il',
      apiBase: 'https://formy.co.il/api',
      SENTRY_DSN_PUBLIC: 'https://public@o1.ingest.sentry.io/1',
      journey: { enabled: true, replay: false },
    },
  }))
  await import('../../sentry.client.config')
  expect(sentry.init).toHaveBeenCalledTimes(1)
  return sentry.init.mock.calls[0][0]
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('beforeSend', () => {
  it('drops FORMY-PHP-2J', async () => {
    const options = await loadConfig()

    expect(options.beforeSend(wpsWebViewEvent(), {})).toBeNull()
  })

  it('reports a Formy error and a mixed stack', async () => {
    const options = await loadConfig()

    expect(options.beforeSend(event([formyFrame('rows')]), {})).not.toBeNull()
    expect(options.beforeSend(event([sdkWrapper, formyFrame('poll'), anonymousFrame()], timer), {})).not.toBeNull()
  })

  it('reads Formy code from the CDN in runtime config, not only /_nuxt/', async () => {
    const options = await loadConfig()

    expect(options.beforeSend(event([formyFrame('boot', `${CDN}/widgets/embed.js`), anonymousFrame()]), {})).not.toBeNull()
  })

  it('still reports an error with no stack', async () => {
    const options = await loadConfig()

    expect(options.beforeSend(event(undefined), {})).not.toBeNull()
  })
})

describe('the premise that makes `<anonymous>` third-party', () => {
  // A located `<anonymous>` frame is a script evaluated without a URL. If Formy
  // ever ran code from a string, its own errors could look like that and be
  // dropped, so the filter has to change with it.
  const clientRoot = resolve(__dirname, '../..')
  const sourceRoots = [
    'app.vue',
    'error.vue',
    'components',
    'composables',
    'layouts',
    'lib',
    'middleware',
    'mixins',
    'pages',
    'plugins',
    'server',
    'stores',
  ]

  function sourceFiles(path: string): string[] {
    const full = resolve(clientRoot, path)
    if (/\.(?:js|mjs|ts|vue)$/.test(full)) return [full]

    return readdirSync(full, { withFileTypes: true }).flatMap((entry) =>
      entry.isDirectory()
        ? sourceFiles(relative(clientRoot, join(full, entry.name)))
        : /\.(?:js|mjs|ts|vue)$/.test(entry.name)
          ? [join(full, entry.name)]
          : [],
    )
  }

  it('finds no Formy source that evaluates code from a string', () => {
    const evaluatesStrings = /\bnew Function\s*\(|(?:^|[^.\w])eval\s*\(|\bset(?:Timeout|Interval)\(\s*['"`]/m
    const offenders = sourceRoots
      .flatMap(sourceFiles)
      .filter((file) => evaluatesStrings.test(readFileSync(file, 'utf8')))
      .map((file) => relative(clientRoot, file))

    expect(offenders).toEqual([])
  })
})
