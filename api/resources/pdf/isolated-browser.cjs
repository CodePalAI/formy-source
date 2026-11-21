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
 *     (names only, never loopback, private, link-local or internal ones). The
 *     document's fonts and styles are embedded in it, so no font or stylesheet
 *     is fetched from anywhere. Everything else is refused: any navigation of the
 *     page or of a frame (refresh, location, form submit, a frame's own
 *     document) is answered with 204, so it does not happen; any other request
 *     is aborted, including every redirect hop that leaves the allowlist.
 *   - Aborted requests are reported in `failedRequests` with status 0.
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
  if (isUnsafeHost(parsed.hostname) || !allowedHosts.has(parsed.hostname.toLowerCase())) return 'host'
  if (!ALLOWED_RESOURCE_TYPES.has(req.resourceType())) return 'type'
  return null
}

const output = async (page) => {
  const out = { requestsList: [], consoleMessages, failedRequests, redirectHistory: [], pageErrors }
  if (page) {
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

const run = async () => {
  let browser
  try {
    const html = fs.readFileSync(new URL(request.url), 'utf8')
    const puppeteer = require('puppeteer')
    browser = await puppeteer.launch({
      headless: 'shell',
      executablePath: options.executablePath,
      args: options.args || [],
      env: process.env,
      protocolTimeout: options.protocolTimeout ?? 30000,
    })
    const page = await browser.newPage()

    await page.setRequestInterception(true)
    page.on('request', (req) => {
      const reason = refusal(req)
      if (reason === null) {
        req.continue()
        return
      }
      failedRequests.push({ status: 0, url: req.url().slice(0, 300), reason, type: req.resourceType() })
      // A navigation answered with 204 does not happen: the page or frame
      // keeps what it has, so the document still renders.
      if (reason === 'navigation') req.respond({ status: 204, body: '' })
      else req.abort('blockedbyclient')
    })
    page.on('console', (message) => consoleMessages.push({ type: message.type(), message: message.text() }))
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

    console.log(JSON.stringify(await output(page)))
    await browser.close()
  } catch (exception) {
    if (browser) await browser.close().catch(() => {})
    const out = await output(null)
    out.exception = String(exception)
    console.error(exception)
    console.log(JSON.stringify(out))
    process.exit(1)
  }
}

run()
