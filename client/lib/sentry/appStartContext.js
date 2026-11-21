/**
 * Context for app-start and module-load errors (FORMY-PHP-5Q).
 *
 * The event that opened 5Q read "The requested module './sIxrWnFt.js' does not
 * provide an export named 'i'" and nothing else: a module link error carries no
 * stack, so the event named neither the chunk that did the importing nor the
 * build either chunk came from, and it could not say whether the browser was a
 * person or automation. This adds what the browser does know, so the next one
 * shows whether the page mixed chunks from two builds, loaded a cut-short
 * chunk, or was driven by a bot. It only adds data; it never drops or samples.
 */

import { isAutomatedClient } from '../browser/automated-client.js'
import { appHasMounted } from '../browser/app-start-state.js'

// Chromium / Firefox / WebKit wording of a static import whose binding is
// missing from the module that was loaded.
const MISSING_EXPORT = [
  /requested module '([^']+)' does not provide an export named '([^']+)'/,
  /import not found: (\S+)/i,
  /Importing binding name '([^']+)' is not found/,
]

// Same messages the chunk filter in sentry.client.config.ts and the reload in
// plugins/0.error-handler.client.js recognise, in lower case.
const CHUNK_LOAD = [
  'failed to fetch dynamically imported module',
  'error loading dynamically imported module',
  'importing a module script failed',
  'module source uri is not allowed',
  'loading chunk',
  'loading css chunk',
  'is not a valid javascript mime type',
  'failed to load resource',
  'error fetching app manifest',
]

const CHUNK_PATH = /\/_nuxt\/[^/?#\s'"]+\.(?:m?js|css)/
const URL_IN_TEXT = /https?:\/\/[^\s'"()]+/
const MAX_LOADED_CHUNKS = 80

function exceptionValues (event) {
  return (event?.exception?.values || []).map(v => v?.value || '').filter(Boolean)
}

/** The missing-export binding and specifier, if any value is a link error. */
export function parseMissingExport (values) {
  for (const value of values) {
    const chrome = value.match(MISSING_EXPORT[0])
    if (chrome) return { specifier: chrome[1], exportName: chrome[2] }
    for (const pattern of MISSING_EXPORT.slice(1)) {
      const other = value.match(pattern)
      if (other) return { specifier: null, exportName: other[1] }
    }
  }
  return null
}

/** 'missing_export', 'chunk_load' or null. */
export function moduleErrorKind (values) {
  if (parseMissingExport(values)) return 'missing_export'
  const text = values.join(' | ').toLowerCase()
  return CHUNK_LOAD.some(pattern => text.includes(pattern)) ? 'chunk_load' : null
}

function assetBase (config, origin) {
  const app = config?.app || {}
  const dir = app.buildAssetsDir || '/_nuxt/'
  try {
    return new URL(dir.endsWith('/') ? dir : `${dir}/`, app.cdnURL || origin).href
  } catch {
    return null
  }
}

/**
 * Vite emits every chunk flat in buildAssetsDir and imports siblings as
 * './<name>.js', so a relative specifier resolves against that directory.
 */
function resolveModuleUrl (specifier, base) {
  if (!specifier) return null
  try {
    return new URL(specifier, base || undefined).href
  } catch {
    return null
  }
}

function failingUrlFromMessage (values) {
  for (const value of values) {
    const match = value.match(URL_IN_TEXT)
    if (match && CHUNK_PATH.test(match[0])) return match[0]
  }
  return null
}

/** The newest `/_nuxt/` frame, i.e. the chunk that ran the failing import. */
function importerFrame (event) {
  for (const value of event?.exception?.values || []) {
    const frames = value?.stacktrace?.frames || []
    for (let i = frames.length - 1; i >= 0; i--) {
      const filename = frames[i]?.filename || ''
      if (CHUNK_PATH.test(filename)) return filename
    }
  }
  return null
}

function timing (entry) {
  if (!entry) return null
  return {
    status: entry.responseStatus ?? null,
    encoded_bytes: entry.encodedBodySize ?? null,
    decoded_bytes: entry.decodedBodySize ?? null,
    transfer_bytes: entry.transferSize ?? null,
    delivery: entry.deliveryType ?? null,
    content_type: entry.contentType ?? null,
    initiator: entry.initiatorType ?? null,
    duration_ms: typeof entry.duration === 'number' ? Math.round(entry.duration) : null,
  }
}

function resourceEntries (perf) {
  try {
    return perf?.getEntriesByType?.('resource') || []
  } catch {
    return []
  }
}

function lastEntryNamed (entries, url) {
  for (let i = entries.length - 1; i >= 0; i--) {
    if (entries[i]?.name === url) return entries[i]
  }
  return null
}

function fileName (url) {
  const match = String(url).match(/\/_nuxt\/([^/?#]+)/)
  return match ? match[1] : String(url)
}

/**
 * Every `/_nuxt/` script the page fetched, one compact line each:
 * "<file> <status> <decoded>/<encoded>/<transfer> <delivery>". The importer of
 * a module whose link failed is one of these; a zero transfer means it came
 * from the browser cache, and a decoded size that differs from the deployed
 * file means a cut-short or foreign copy.
 */
function loadedChunks (entries) {
  const lines = entries
    .filter(entry => /\/_nuxt\/[^/?#]+\.m?js(?:[?#]|$)/.test(entry?.name || ''))
    .map(entry => [
      fileName(entry.name),
      entry.responseStatus ?? '-',
      `${entry.decodedBodySize ?? '-'}/${entry.encodedBodySize ?? '-'}/${entry.transferSize ?? '-'}`,
      entry.deliveryType || '-',
    ].join(' '))
  return {
    count: lines.length,
    list: lines.slice(0, MAX_LOADED_CHUNKS),
  }
}

function documentEntryScripts (doc) {
  try {
    return Array.from(doc?.querySelectorAll?.('script[type="module"][src]') || [])
      .map(script => script.getAttribute('src'))
      .filter(Boolean)
      .slice(0, 5)
  } catch {
    return []
  }
}

function webdriverTag (nav) {
  if (!nav || typeof nav.webdriver === 'undefined') return 'unknown'
  return nav.webdriver === true ? 'true' : 'false'
}

/**
 * Adds tags and a `module_load` context to an app-start or module-load error.
 * Every other event is returned untouched. Never returns null.
 *
 * @param {object} event Sentry event
 * @param {object} env
 * @param {object} [env.config] useRuntimeConfig(), parsed from the page HTML
 * @param {string} [env.runningModule] import.meta.url of the running bundle
 * @param {boolean} [env.mounted] whether the Vue app has mounted
 */
export function withAppStartContext (event, env = {}) {
  if (!event?.exception?.values?.length) return event

  const values = exceptionValues(event)
  const kind = moduleErrorKind(values)
  const mounted = env.mounted ?? appHasMounted()
  if (!kind && mounted) return event

  const nav = 'navigator' in env ? env.navigator : globalThis.navigator
  const doc = 'document' in env ? env.document : globalThis.document
  const perf = 'performance' in env ? env.performance : globalThis.performance
  const win = 'window' in env ? env.window : globalThis.window
  const config = env.config || {}

  event.tags = {
    ...event.tags,
    webdriver: webdriverTag(nav),
    automated_client: String(isAutomatedClient(nav)),
    app_mounted: String(Boolean(mounted)),
    ...(kind ? { module_error: kind } : {}),
  }

  const base = assetBase(config, win?.location?.origin)
  const missing = parseMissingExport(values)
  const failingUrl = missing
    ? resolveModuleUrl(missing.specifier, base)
    : failingUrlFromMessage(values)
  const entries = resourceEntries(perf)
  const failingEntry = failingUrl ? lastEntryNamed(entries, failingUrl) : null
  const importer = importerFrame(event)

  const context = {
    // The build the page HTML was rendered with: runtime config is read from
    // the HTML, so this is the server's build, not the cached chunks'.
    html_build_id: config.app?.buildId ?? null,
    html_release: config.public?.appVersion ?? null,
    html_entry_scripts: documentEntryScripts(doc),
    // The content-hashed chunk this reporting code was loaded from.
    running_module: env.runningModule ?? null,
    asset_base: base,
  }

  if (kind) {
    Object.assign(context, {
      failing_module: missing?.specifier ?? (failingUrl ? fileName(failingUrl) : null),
      failing_module_url: failingUrl,
      missing_export: missing?.exportName ?? null,
      failing_module_fetch: timing(failingEntry),
      importer: importer || null,
      importer_note: importer
        ? null
        : 'The browser does not expose the importing module for this error; it is one of loaded_chunks.',
      loaded_chunks: loadedChunks(entries),
    })
  }

  event.contexts = { ...event.contexts, module_load: context }
  return event
}
