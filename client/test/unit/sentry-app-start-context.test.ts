import { describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { moduleErrorKind, parseMissingExport, withAppStartContext } from '../../lib/sentry/appStartContext.js'

/**
 * FORMY-PHP-5Q: "The requested module './sIxrWnFt.js' does not provide an
 * export named 'i'" on /templates/alumni-yearbook-submission-form-template,
 * Chrome 148, release 654c6038c. The two exception values are transcribed from
 * the latest production event: neither carries a single stack frame, so the
 * event could not say which chunk imported sIxrWnFt.js, which build the page
 * came from, or whether a person or a bot loaded it.
 */
function fiveQEvent () {
  return {
    exception: {
      values: [
        {
          type: 'SyntaxError',
          value: "The requested module './sIxrWnFt.js' does not provide an export named 'i'",
          mechanism: { type: 'chained', source: 'cause', exception_id: 1, parent_id: 0 },
        },
        {
          type: 'Error',
          value: "The requested module './sIxrWnFt.js' does not provide an export named 'i'",
          mechanism: { type: 'generic', handled: true, exception_id: 0 },
        },
      ],
    },
    tags: { route: '/templates/[slug]' },
  }
}

const config = {
  app: { buildId: '654c6038c', cdnURL: '', buildAssetsDir: '/_nuxt/' },
  public: { appVersion: '654c6038c' },
}

function resource (name: string, extra: Record<string, unknown> = {}) {
  return {
    name,
    initiatorType: 'script',
    responseStatus: 200,
    encodedBodySize: 40_000,
    decodedBodySize: 129_457,
    transferSize: 40_300,
    deliveryType: '',
    contentType: 'text/javascript',
    duration: 84.6,
    ...extra,
  }
}

function page ({ webdriver, userAgent = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/148.0.0.0 Safari/537.36', entries = [] as object[] } = {} as { webdriver?: boolean, userAgent?: string, entries?: object[] }) {
  return {
    navigator: { webdriver, userAgent },
    window: { location: { origin: 'https://formy.co.il' } },
    document: {
      querySelectorAll: (selector: string) => selector === 'script[type="module"][src]'
        ? [{ getAttribute: () => '/_nuxt/BvF2c1aQ.js' }]
        : [],
    },
    performance: { getEntriesByType: (type: string) => (type === 'resource' ? entries : []) },
  }
}

describe('parsing the module error', () => {
  it('reads the specifier and the export from each engine', () => {
    expect(parseMissingExport(["The requested module './sIxrWnFt.js' does not provide an export named 'i'"]))
      .toEqual({ specifier: './sIxrWnFt.js', exportName: 'i' })
    expect(parseMissingExport(['import not found: i'])).toEqual({ specifier: null, exportName: 'i' })
    expect(parseMissingExport(["Importing binding name 'i' is not found."])).toEqual({ specifier: null, exportName: 'i' })
    expect(parseMissingExport(['Cannot read properties of undefined'])).toBeNull()
  })

  it.each([
    ["The requested module './a.js' does not provide an export named 'x'", 'missing_export'],
    ['Failed to fetch dynamically imported module: https://formy.co.il/_nuxt/Ab12.js', 'chunk_load'],
    ['Importing a module script failed.', 'chunk_load'],
    ['error loading dynamically imported module: https://formy.co.il/_nuxt/Ab12.js', 'chunk_load'],
    ['Loading chunk 12 failed', 'chunk_load'],
    ["'text/html' is not a valid JavaScript MIME type.", 'chunk_load'],
    ['Cannot read properties of undefined (reading "id")', null],
  ])('classifies %s', (message, kind) => {
    expect(moduleErrorKind([message])).toBe(kind)
  })
})

describe('the 5Q event', () => {
  it('names the failing module, its fetch, the HTML build and every loaded chunk', () => {
    const entries = [
      resource('https://formy.co.il/_nuxt/BvF2c1aQ.js', { decodedBodySize: 512_000 }),
      resource('https://formy.co.il/_nuxt/sIxrWnFt.js', { transferSize: 0, deliveryType: 'cache' }),
      resource('https://formy.co.il/_nuxt/entry.CSS.css', { initiatorType: 'link' }),
      resource('https://formy.co.il/api/templates/alumni', { initiatorType: 'fetch' }),
    ]
    const event = withAppStartContext(fiveQEvent(), {
      ...page({ webdriver: true, entries }),
      config,
      runningModule: 'https://formy.co.il/_nuxt/BvF2c1aQ.js',
      mounted: false,
    })

    expect(event.tags).toEqual({
      route: '/templates/[slug]',
      webdriver: 'true',
      automated_client: 'true',
      app_mounted: 'false',
      module_error: 'missing_export',
    })
    expect(event.contexts.module_load).toEqual({
      html_build_id: '654c6038c',
      html_release: '654c6038c',
      html_entry_scripts: ['/_nuxt/BvF2c1aQ.js'],
      running_module: 'https://formy.co.il/_nuxt/BvF2c1aQ.js',
      asset_base: 'https://formy.co.il/_nuxt/',
      failing_module: './sIxrWnFt.js',
      failing_module_url: 'https://formy.co.il/_nuxt/sIxrWnFt.js',
      missing_export: 'i',
      failing_module_fetch: {
        status: 200,
        encoded_bytes: 40_000,
        decoded_bytes: 129_457,
        transfer_bytes: 0,
        delivery: 'cache',
        content_type: 'text/javascript',
        initiator: 'script',
        duration_ms: 85,
      },
      importer: null,
      importer_note: 'The browser does not expose the importing module for this error; it is one of loaded_chunks.',
      loaded_chunks: {
        count: 2,
        list: [
          'BvF2c1aQ.js 200 512000/40000/40300 -',
          'sIxrWnFt.js 200 129457/40000/0 cache',
        ],
      },
    })
  })

  it('tags a person as a person', () => {
    const event = withAppStartContext(fiveQEvent(), { ...page({ webdriver: false }), config, mounted: false })

    expect(event.tags.webdriver).toBe('false')
    expect(event.tags.automated_client).toBe('false')
  })

  it('says so when the browser does not report webdriver at all', () => {
    const event = withAppStartContext(fiveQEvent(), { ...page({}), config, mounted: true })

    expect(event.tags.webdriver).toBe('unknown')
    expect(event.tags.app_mounted).toBe('true')
  })

  it('resolves against the CDN when assets are served from one', () => {
    const event = withAppStartContext(fiveQEvent(), {
      ...page({ webdriver: false }),
      config: { ...config, app: { ...config.app, cdnURL: 'https://cdn.formy.co.il' } },
      mounted: false,
    })

    expect(event.contexts.module_load.failing_module_url).toBe('https://cdn.formy.co.il/_nuxt/sIxrWnFt.js')
  })
})

describe('a dynamic import that failed', () => {
  it('takes the URL from the message and the importer from the stack', () => {
    const url = 'https://formy.co.il/_nuxt/Cq9xZ.js'
    const event = withAppStartContext({
      exception: {
        values: [{
          type: 'TypeError',
          value: `Failed to fetch dynamically imported module: ${url}`,
          stacktrace: {
            frames: [
              { filename: 'https://formy.co.il/_nuxt/BvF2c1aQ.js' },
              { filename: 'https://formy.co.il/_nuxt/DpL0k.js' },
            ],
          },
        }],
      },
    }, {
      ...page({ webdriver: false, entries: [resource(url, { responseStatus: 404, decodedBodySize: 0 })] }),
      config,
      mounted: true,
    })

    expect(event.tags.module_error).toBe('chunk_load')
    expect(event.contexts.module_load.failing_module).toBe('Cq9xZ.js')
    expect(event.contexts.module_load.failing_module_url).toBe(url)
    expect(event.contexts.module_load.failing_module_fetch.status).toBe(404)
    expect(event.contexts.module_load.importer).toBe('https://formy.co.il/_nuxt/DpL0k.js')
    expect(event.contexts.module_load.importer_note).toBeNull()
  })
})

describe('other errors', () => {
  it('leaves an error in a mounted app untouched', () => {
    const event = { exception: { values: [{ type: 'TypeError', value: 'x is undefined' }] }, tags: { a: 'b' } }

    expect(withAppStartContext(structuredClone(event), { ...page({ webdriver: true }), config, mounted: true })).toEqual(event)
  })

  it('tags an error raised before the app mounted, without module details', () => {
    const event = withAppStartContext(
      { exception: { values: [{ type: 'TypeError', value: 'x is undefined' }] } },
      { ...page({ webdriver: true }), config, mounted: false },
    )

    expect(event.tags).toEqual({ webdriver: 'true', automated_client: 'true', app_mounted: 'false' })
    expect(event.contexts.module_load).toEqual({
      html_build_id: '654c6038c',
      html_release: '654c6038c',
      html_entry_scripts: ['/_nuxt/BvF2c1aQ.js'],
      running_module: null,
      asset_base: 'https://formy.co.il/_nuxt/',
    })
  })

  it('leaves messages and transactions alone', () => {
    expect(withAppStartContext({ message: 'hi' }, { config, mounted: false })).toEqual({ message: 'hi' })
    expect(withAppStartContext({ type: 'transaction' }, { config, mounted: false })).toEqual({ type: 'transaction' })
  })

  it('keeps the loaded chunk list bounded', () => {
    const entries = Array.from({ length: 200 }, (_, i) => resource(`https://formy.co.il/_nuxt/c${i}.js`))
    const event = withAppStartContext(fiveQEvent(), { ...page({ webdriver: false, entries }), config, mounted: false })

    expect(event.contexts.module_load.loaded_chunks.count).toBe(200)
    expect(event.contexts.module_load.loaded_chunks.list).toHaveLength(80)
  })

  it('survives a browser without resource timing or a DOM', () => {
    const event = withAppStartContext(fiveQEvent(), {
      navigator: undefined,
      window: undefined,
      document: undefined,
      performance: undefined,
      config: {},
      mounted: false,
    })

    expect(event.tags.webdriver).toBe('unknown')
    expect(event.contexts.module_load.failing_module_fetch).toBeNull()
    expect(event.contexts.module_load.loaded_chunks).toEqual({ count: 0, list: [] })
  })
})

describe('wiring', () => {
  const sentry = readFileSync(resolve(__dirname, '../../sentry.client.config.ts'), 'utf8')

  it('adds the context before any filter in beforeSend can drop the event', () => {
    const add = sentry.indexOf('event = withAppStartContext(event')
    const scrub = sentry.indexOf('event = scrubCredentialUrls(event)')
    const firstFilter = sentry.indexOf('if (event.exception?.values?.length)')

    expect(add).toBeGreaterThan(scrub)
    expect(add).toBeLessThan(firstFilter)
  })

  it('marks the app mounted from the chunk-recovery plugin', () => {
    const plugin = readFileSync(resolve(__dirname, '../../plugins/0.error-handler.client.js'), 'utf8')

    expect(plugin).toMatch(/'app:mounted'\(\) \{\s*markAppMounted\(\)/)
  })

  it('reports mount state per document', async () => {
    vi.resetModules()
    const state = await import('../../lib/browser/app-start-state.js')
    expect(state.appHasMounted()).toBe(false)
    state.markAppMounted()
    expect(state.appHasMounted()).toBe(true)
  })
})
