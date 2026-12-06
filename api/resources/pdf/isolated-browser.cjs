/*
 * Formy's Chromium runner for server-side PDFs, used in place of
 * Browsershot's own bin/browser.cjs (Browsershot::setBinPath). It speaks the
 * same protocol: one JSON request with `url` (the temporary file Browsershot
 * wrote), `action` (`pdf` or `evaluate`) and `options`, and one JSON line of
 * output.
 *
 * The documents are built from customer-written text, so the page is closed:
 *
 *   - The document is set as the page's content (page.setContent) rather than
 *     loaded from the temporary file, so the page's origin is not a local file:
 *     relative paths name nothing and Chromium refuses local resources.
 *   - Every request goes through interception. Allowed: data: and blob: URLs,
 *     and https requests for an image to a host on `options.allowedHosts`
 *     (names only, never loopback, private, link-local or internal ones) or
 *     under a place on `options.allowedPathPrefixes` ("host/path/": S3's
 *     path-style hosts serve every bucket, so only Formy's bucket's path). The
 *     document's fonts and styles are embedded in it, so no font or stylesheet
 *     is fetched from anywhere. Everything else is refused: any navigation of the
 *     page or of a frame (refresh, location, form submit, a frame's own
 *     document) is answered with 204, so it does not happen; any other request
 *     is aborted, including every redirect hop that leaves the allowlist.
 *   - Aborted requests are reported in `failedRequests` with status 0, and so
 *     are loads the document's CSP blocked (reason `csp`). Chromium applies
 *     the CSP before interception sees a request, so a redirect to a place
 *     off the CSP (a stored file's route answering with a presigned storage
 *     URL) never reaches the handler above: the console says so, and that
 *     is where it is read from.
 *   - Before printing, every <img> that has a source but did not load is
 *     reported in `failedRequests` (status 0, reason `image_not_loaded`),
 *     with `required: true` when it matches `options.requiredImageSelector`
 *     (a signature): the driver fails such a render rather than print a
 *     document without it. Chromium would print a broken-image icon.
 *
 * A batch of renders can share one Chromium (BrowsershotPdfDriver's
 * withSharedBrowser):
 *
 *   - The `serve` action launches Chromium exactly as a render does (same
 *     launchBrowser()), prints `{"wsEndpoint": ...}` and keeps it running
 *     until stdin closes or the process gets SIGTERM.
 *   - A render given `options.browserWSEndpoint` connects to that Chromium and
 *     renders in a fresh browser context of its own, which Chromium keeps off
 *     the record: no cookies, storage, cache or permissions carry over from
 *     another render. Everything above (setContent, interception, the 204
 *     answer to navigations) applies to that page unchanged. The render closes
 *     its context and disconnects; it never closes the shared browser.
 *
 * Only the options Formy's driver sets are read.
 */

const fs = require('fs')
const { URL } = require('url')

if (typeof global.ReadableStream === 'undefined') {
  global.ReadableStream = require('stream/web').ReadableStream
}

const [, , ...args] = process.argv
const request = args[0].startsWith('-f ')
  ? JSON.parse(fs.readFileSync(new URL(args[0].substring(3))))
  : JSON.parse(args[0])

const options = request.options ?? {}
const consoleMessages = []
const failedRequests = []
const pageErrors = []

const ALLOWED_RESOURCE_TYPES = new Set(['image'])

function isUnsafeHost(hostname) {
  const host = String(hostname).toLowerCase().replace(/^\[|\]$/g, '')
  if (host === '' || host === 'localhost' || host.endsWith('.localhost')) return true
  if (host.endsWith('.local') || host.endsWith('.internal') || host.endsWith('.invalid')) return true
  // Any IP literal: allowlisted hosts are names.
  if (/^[0-9.]+$/.test(host) || host.includes(':')) return true
  return false
}

const allowedHosts = new Set((options.allowedHosts || [])
  .map((host) => String(host).toLowerCase())
  .filter((host) => host && !isUnsafeHost(host)))

// "host/path/": the host part is matched exactly (it ends at the first
// slash), the path as a prefix of the request's normalised path.
const allowedPathPrefixes = (options.allowedPathPrefixes || [])
  .map((prefix) => String(prefix))
  .map((prefix) => {
    const slash = prefix.indexOf('/')
    if (slash <= 0 || !prefix.endsWith('/')) return null
    const host = prefix.slice(0, slash).toLowerCase()
    return isUnsafeHost(host) ? null : { host, path: prefix.slice(slash) }
  })
  .filter(Boolean)

function allowedPlace(parsed) {
  const host = parsed.hostname.toLowerCase()
  if (isUnsafeHost(host)) return 'host'
  // The allowlist names hosts on the default https port only.
  if (parsed.port !== '') return 'port'
  if (allowedHosts.has(host)) return null
  const onHost = allowedPathPrefixes.filter((prefix) => prefix.host === host)
  if (onHost.length === 0) return 'host'
  return onHost.some((prefix) => parsed.pathname.startsWith(prefix.path)) ? null : 'path'
}

function refusal(req) {
  const url = req.url()
  if (req.isNavigationRequest()) return 'navigation'
  if (url.startsWith('data:') || url.startsWith('blob:')) return null
  let parsed
  try {
    parsed = new URL(url)
  } catch {
    return 'unparsable'
  }
  if (parsed.protocol !== 'https:') return 'scheme'
  const place = allowedPlace(parsed)
  if (place !== null) return place
  if (!ALLOWED_RESOURCE_TYPES.has(req.resourceType())) return 'type'
  return null
}

// What a report may say about a URL: its origin and path, never its query or
// fragment (a stored file's link is signed there), and of a data: URL only
// its media type.
function reportedUrl(url) {
  const text = String(url || '')
  if (text.startsWith('data:')) return 'data:' + (/^data:([a-z0-9.+/-]*)/i.exec(text)?.[1] || '')
  if (text.startsWith('blob:')) return 'blob:'
  try {
    const parsed = new URL(text)
    return (parsed.origin + parsed.pathname).slice(0, 300)
  } catch {
    return ''
  }
}

// "Loading the image 'URL' violates the following Content Security Policy
// directive ..." (older Chromium: "Refused to load the image 'URL' because
// it violates ...").
function cspRefusal(text) {
  if (!/Content Security Policy/i.test(text)) return null
  const quoted = /'([^']*)'/.exec(text)
  const directive = /directive:?\s*"([a-z-]+)/i.exec(text)
  return {
    status: 0,
    url: reportedUrl(quoted ? quoted[1] : ''),
    reason: 'csp',
    type: directive ? directive[1] : '',
  }
}

// Every <img> with a source that did not load: blocked, refused, missing or
// undecodable. Read after the page settled, right before printing.
async function unloadedImages(page) {
  const selector = typeof options.requiredImageSelector === 'string' ? options.requiredImageSelector : ''
  const images = await page.evaluate((requiredSelector) => {
    const required = (img) => {
      if (!requiredSelector) return false
      try {
        return img.matches(requiredSelector)
      } catch {
        return false
      }
    }
    return Array.from(document.images)
      .filter((img) => (img.getAttribute('src') || '') !== '' && (!img.complete || img.naturalWidth === 0))
      .slice(0, 50)
      .map((img) => ({
        status: 0,
        url: String(img.currentSrc || img.src || ''),
        reason: 'image_not_loaded',
        type: 'image',
        required: required(img),
      }))
  }, selector)
  return images.map((image) => ({ ...image, url: reportedUrl(image.url) }))
}

const output = async (page) => {
  const out = { requestsList: [], consoleMessages, failedRequests, redirectHistory: [], pageErrors }
  if (page) {
    if (request.action === 'pdf') {
      const unloaded = await unloadedImages(page)
      if (Array.isArray(unloaded)) failedRequests.push(...unloaded)
    }
    if (request.action === 'evaluate') {
      out.result = await page.evaluate(options.pageFunction)
    } else if (request.action === 'pdf') {
      const result = await page.pdf(options)
      out.result = options.path ? '' : Buffer.from(result).toString('base64')
    } else {
      throw new Error(`Unsupported action: ${request.action}`)
    }
  }
  return out
}

function launchBrowser(puppeteer) {
  return puppeteer.launch({
    headless: 'shell',
    executablePath: options.executablePath,
    args: options.args || [],
    env: process.env,
    protocolTimeout: options.protocolTimeout ?? 30000,
  })
}

// The renderer's browser: launched for this render alone, or a fresh browser
// context in the batch's shared Chromium. `release` undoes exactly what was
// set up here and nothing else.
async function openPage(puppeteer) {
  if (options.browserWSEndpoint) {
    const browser = await puppeteer.connect({
      browserWSEndpoint: options.browserWSEndpoint,
      protocolTimeout: options.protocolTimeout ?? 30000,
    })
    let context
    try {
      context = typeof browser.createBrowserContext === 'function'
        ? await browser.createBrowserContext()
        : await browser.createIncognitoBrowserContext()
      const page = await context.newPage()
      return {
        page,
        release: async () => {
          try {
            await context.close()
          } finally {
            await browser.disconnect()
          }
        },
      }
    } catch (exception) {
      // The render fails with `exception`; a cleanup failure on the way is
      // written to stderr, which the driver's error carries.
      if (context) {
        await context.close().catch((closeException) => {
          console.error(`Could not close the render's browser context after it failed to open: ${closeException?.stack ?? closeException}`)
        })
      }
      await browser.disconnect().catch((disconnectException) => {
        console.error(`Could not disconnect from the shared Chromium after the render failed to open: ${disconnectException?.stack ?? disconnectException}`)
      })
      throw exception
    }
  }

  const browser = await launchBrowser(puppeteer)
  try {
    const page = await browser.newPage()
    return { page, release: () => browser.close() }
  } catch (exception) {
    await browser.close().catch((closeException) => {
      console.error(`Could not close the render's browser after it failed to open a page: ${closeException?.stack ?? closeException}`)
    })
    throw exception
  }
}

const serve = async () => {
  const puppeteer = require('puppeteer')
  const browser = await launchBrowser(puppeteer)
  let closing = false
  const shutdown = async () => {
    if (closing) return
    closing = true
    try {
      await browser.close()
    } catch (exception) {
      // ChromeSession::close() reports a non-zero exit with this message.
      console.error(`Shared Chromium did not close cleanly: ${exception?.stack ?? exception}`)
      process.exit(4)
    }
    process.exit(0)
  }
  browser.on('disconnected', () => {
    if (closing) return
    console.error('Shared Chromium disconnected unexpectedly.')
    process.exit(3)
  })
  process.on('SIGTERM', shutdown)
  process.on('SIGINT', shutdown)
  process.stdin.on('end', shutdown)
  process.stdin.on('close', shutdown)
  process.stdin.resume()
  console.log(JSON.stringify({ wsEndpoint: browser.wsEndpoint() }))
}

// A render that runs out of time stops itself: it closes the browser it
// opened, reports the timeout and exits. Browsershot's own process timeout
// comes a few seconds later (IsolatedBrowsershot::timeout()) and kills this
// process outright, which would leave the Chromium it launched running.
const RELEASE_GRACE_MS = 3000

const run = async () => {
  let opened
  let expired = false
  const budgetMs = options.timeout || 30000
  const watchdog = setTimeout(async () => {
    expired = true
    const message = `PDF render exceeded its ${budgetMs} ms budget.`
    console.error(message)
    if (opened) {
      const released = opened.release().catch((exception) => {
        console.error(`Could not close the render's browser after the timeout: ${exception?.stack ?? exception}`)
      })
      await Promise.race([released, new Promise((resolve) => setTimeout(resolve, RELEASE_GRACE_MS))])
    }
    const out = await output(null)
    out.exception = message
    console.log(JSON.stringify(out))
    // A browser still being launched is killed by puppeteer's exit handler.
    process.exit(1)
  }, Math.max(0, budgetMs - process.uptime() * 1000))

  try {
    const html = fs.readFileSync(new URL(request.url), 'utf8')
    const puppeteer = require('puppeteer')
    opened = await openPage(puppeteer)
    const page = opened.page

    await page.setRequestInterception(true)
    page.on('request', (req) => {
      const reason = refusal(req)
      if (reason === null) {
        req.continue()
        return
      }
      failedRequests.push({ status: 0, url: reportedUrl(req.url()), reason, type: req.resourceType() })
      // A navigation answered with 204 does not happen: the page or frame
      // keeps what it has, so the document still renders.
      if (reason === 'navigation') req.respond({ status: 204, body: '' })
      else req.abort('blockedbyclient')
    })
    page.on('console', (message) => {
      const text = message.text()
      consoleMessages.push({ type: message.type(), message: text })
      const refused = cspRefusal(text)
      if (refused !== null) failedRequests.push(refused)
    })
    page.on('pageerror', (error) => pageErrors.push({ name: error?.name || 'error', message: error?.message || String(error) }))

    if (options.emulateMedia) await page.emulateMediaType(options.emulateMedia)
    if (options.viewport) await page.setViewport(options.viewport)
    if (options.timeout) page.setDefaultTimeout(options.timeout)

    await page.setContent(html, {
      waitUntil: options.waitUntil || 'load',
      timeout: options.timeout || 30000,
    })

    if (options.function) {
      await page.waitForFunction(options.function, {
        polling: options.functionPolling,
        timeout: options.functionTimeout || options.timeout,
      })
    }

    const result = await output(page)
    if (expired) return
    clearTimeout(watchdog)
    console.log(JSON.stringify(result))
    await opened.release()
  } catch (exception) {
    if (expired) return
    clearTimeout(watchdog)
    if (opened) {
      await opened.release().catch((releaseException) => {
        console.error(`Could not close the render's browser after it failed: ${releaseException?.stack ?? releaseException}`)
      })
    }
    const out = await output(null)
    out.exception = String(exception)
    console.error(exception)
    console.log(JSON.stringify(out))
    process.exit(1)
  }
}

if (request.action === 'serve') {
  serve().catch((exception) => {
    console.error(exception)
    process.exit(1)
  })
} else {
  run()
}
