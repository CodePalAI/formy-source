/*
| Formy — the PDF document's content security policy, in a real browser.
|
| The document is built from owner-written text, so it carries its own CSP as
| the first element of <head>: it runs only its own script, pinned by hash, and
| loads no frames, objects or local files. The sanitizer is meant to make any
| other markup impossible; this test checks the CSP on its own, by placing raw
| markup in the finished document as if the sanitizer had let it through, and
| checks that the document's own script still runs under it.
|
| The print iframe (usePdfExport) is sandboxed without allow-same-origin, so
| the document prints itself once ready and tells the page when it is done.
| That handshake is checked here too.
*/

import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { chromium, type Browser } from '@playwright/test'

import { buildPdfDocument } from '../../lib/forms/pdf/PdfDocumentModel.js'
import { buildPdfHtml } from '../../lib/forms/pdf/buildPdfHtml.js'

const t = (key: string, params: Record<string, unknown> = {}) => (
  key === 'editor.preview.pdf.page_counter' ? `${params.page} / ${params.total}` : key
)

const form = {
  title: 'CSP',
  properties: [
    { id: 'name', name: 'Name', type: 'text', hidden: false, help: '<p>Help <strong>text</strong></p>' },
  ],
}

// A marker, not an exploit: proof that injected script ran is one character.
const MARKER_ATTR = 'onerror="document.title=\'INJECTED\'"'

let browser: Browser

beforeAll(async () => {
  browser = await chromium.launch()
}, 120_000)

afterAll(async () => {
  await browser?.close()
})

describe('the PDF document under its own CSP', () => {
  it('runs its own pagination script', async () => {
    const html = buildPdfHtml(buildPdfDocument(form, { isRtl: false }), { t })
    expect(html.indexOf('<meta http-equiv="Content-Security-Policy"')).toBeLessThan(html.indexOf('<meta charset'))
    const page = await browser.newPage()
    try {
      await page.setContent(html, { waitUntil: 'load' })
      await page.waitForFunction(() => document.documentElement.getAttribute('data-pdf-paginated') === 'ready', null, { timeout: 20_000 })
    } finally {
      await page.close()
    }
  })

  it('blocks markup that got past the sanitizer: inline handlers, scripts, frames and local files', async () => {
    const html = buildPdfHtml(buildPdfDocument(form, { isRtl: false }), { t }).replace(
      '<div class="pdf-document"',
      `<img src="x" ${MARKER_ATTR}><script>document.title='INJECTED'</script><iframe src="/etc/os-release"></iframe><object data="/etc/os-release"></object><div class="pdf-document"`,
    )
    const page = await browser.newPage()
    const requests: string[] = []
    page.on('request', request => requests.push(request.url()))
    const violations: string[] = []
    page.on('console', message => { if (/Content Security Policy/i.test(message.text())) violations.push(message.text()) })
    try {
      await page.setContent(html, { waitUntil: 'load' })
      await page.waitForFunction(() => document.documentElement.getAttribute('data-pdf-paginated') === 'ready', null, { timeout: 20_000 })
      expect(await page.title()).not.toBe('INJECTED')
      const frameLoaded = await page.evaluate(() => {
        const frame = document.querySelector('iframe') as HTMLIFrameElement | null
        try { return !!frame?.contentDocument?.body?.textContent } catch { return false }
      })
      expect(frameLoaded).toBe(false)
      expect(requests.filter(url => url.includes('os-release'))).toEqual([])
      expect(violations.length).toBeGreaterThan(0)
    } finally {
      await page.close()
    }
  })

  it('prints itself in a sandboxed frame and tells the page when it is done', async () => {
    const html = buildPdfHtml(buildPdfDocument(form, { isRtl: false }), { t, printWhenReady: true })
    const page = await browser.newPage()
    try {
      await page.setContent('<!doctype html><html><body></body></html>')
      const result = await page.evaluate((srcdoc) => new Promise<{ message: unknown, reachable: boolean }>((resolve) => {
        const iframe = document.createElement('iframe')
        iframe.setAttribute('sandbox', 'allow-scripts allow-modals')
        window.addEventListener('message', (event) => {
          if (event.source !== iframe.contentWindow) return
          let reachable = true
          try { void iframe.contentWindow!.document.body } catch { reachable = false }
          resolve({ message: event.data, reachable })
        })
        iframe.srcdoc = srcdoc
        document.body.appendChild(iframe)
      }), html)
      expect(result.message).toEqual({ type: 'formy-pdf-print-done' })
      expect(result.reachable).toBe(false)
    } finally {
      await page.close()
    }
  }, 30_000)
})
