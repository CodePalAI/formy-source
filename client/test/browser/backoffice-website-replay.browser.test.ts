import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { chromium, type Browser } from '@playwright/test'
import { build } from 'esbuild'
import { resolve } from 'node:path'

let browser: Browser
let bundle: string

beforeAll(async () => {
  const result = await build({
    stdin: {
      contents: `
        import { Replayer } from '@rrweb/replay';
        import { readWebsiteReplay } from './lib/backoffice/website-journey.js';
        window.websiteReplayTest = { Replayer, readWebsiteReplay };
      `,
      resolveDir: resolve(__dirname, '../..'),
    },
    bundle: true, write: false, format: 'iife', platform: 'browser',
  })
  bundle = result.outputFiles[0].text
  browser = await chromium.launch()
})
afterAll(async () => { await browser?.close() })

describe('website replay browser isolation', () => {
  it.each([true, false])('blocks hostile snapshot/mutation network, scripts, forms and navigation (Meta: %s)', async (withMetadata) => {
    const page = await browser.newPage()
    const attempted: string[] = []
    await page.route('**/*', async (route) => {
      if (route.request().url() === 'https://admin.test/') {
        return route.fulfill({ contentType: 'text/html', body: '<!doctype html><html><body><div id="replay"></div></body></html>' })
      }
      attempted.push(route.request().url())
      return route.abort()
    })
    await page.goto('https://admin.test/')
    await page.addScriptTag({ content: bundle })
    const result = await page.evaluate(async (withMetadata) => {
      const { Replayer, readWebsiteReplay } = (window as any).websiteReplayTest
      const element = (id, tagName, attributes = {}, childNodes = []) => ({ id, type: 2, tagName, attributes, childNodes })
      const text = (id, textContent) => ({ id, type: 3, textContent })
      const hostile = [
        element(5, 'script', { src: 'https://attacker.test/script.js' }, [text(51, 'parent.compromised = true')]),
        element(6, 'img', { src: 'https://attacker.test/image', srcset: '/credentialed-read 2x', onerror: 'parent.compromised=true' }),
        element(7, 'link', { rel: 'stylesheet', href: 'https://attacker.test/style.css' }),
        element(8, 'style', { _cssText: '@import "https://attacker.test/import";div{background:url(/credentialed-css)}' }),
        element(9, 'a', { href: 'https://attacker.test/navigate', target: '_top' }, [text(91, 'secret link')]),
        element(10, 'form', { action: '/admin/delete', method: 'post' }, [element(11, 'input', { name: 'token', value: 'secret' })]),
        element(12, 'iframe', { srcdoc: '<script>parent.compromised=true</script>', src: '/credentialed-frame' }),
        element(13, 'meta', { 'http-equiv': 'refresh', content: '0;url=https://attacker.test/redirect' }),
        element(14, 'div', { style: 'background-image:url(/credentialed-style);width:100px' }, [text(141, 'private answer')]),
        element(15, 'svg', {}, [element(151, 'image', { 'xlink:href': '/credentialed-svg' })]),
      ]
      const events = readWebsiteReplay({ data: { events: [
        { type: 4, timestamp: 1000, data: { href: 'https://attacker.test', width: 800, height: 600 } },
        { type: 2, timestamp: 1001, data: { node: { type: 0, id: 1, childNodes: [
          element(2, 'html', {}, [element(3, 'head'), element(4, 'body', {}, hostile)]),
        ] }, initialOffset: { top: 0, left: 0 } } },
        { type: 3, timestamp: 1100, data: {
          source: 0, adds: [{ parentId: 4, nextId: null, node: element(20, 'img', { src: '/incremental-read' }) }],
          removes: [], texts: [{ id: 141, value: 'new secret' }],
          attributes: [{ id: 14, attributes: { style: 'background:url(https://attacker.test/mutation)', onclick: 'parent.compromised=true' } }],
        } },
        { type: 3, timestamp: 1200, data: { source: 3, id: 1, x: 0, y: 0 } },
      ].filter((event) => withMetadata || event.type !== 4) } }).events
      const player = new Replayer(events, {
        root: document.getElementById('replay'), triggerFocus: false, UNSAFE_replayCanvas: false,
        mouseTail: false, useVirtualDom: false, showWarning: false,
      }, withMetadata)
      player.pause(150)
      await new Promise((resolve) => setTimeout(resolve, 50))
      const frame = player.iframe
      const doc = frame.contentDocument
      const initialFrameUrl = frame.contentWindow.location.href
      const policy = doc.querySelector('meta[http-equiv="content-security-policy" i]')?.content
      // Defense in depth: even if a passive resource survived sanitization,
      // the reconstructed document's CSP must prevent its request.
      const image = doc.createElement('img')
      image.src = '/csp-credentialed-read'
      doc.body.appendChild(image)
      const script = doc.createElement('script')
      script.textContent = 'parent.compromised=true'
      doc.body.appendChild(script)
      const form = doc.createElement('form')
      form.action = '/csp-form-navigation'
      doc.body.appendChild(form)
      form.submit()
      const anchorCount = doc.querySelectorAll('a[href],iframe,object,embed,link').length
      await new Promise((resolve) => setTimeout(resolve, 300))
      const result = {
        sandbox: frame.getAttribute('sandbox'), policy, anchorCount,
        compromised: Boolean((window as any).compromised),
        url: location.href, frameUrl: frame.contentWindow.location.href, initialFrameUrl,
        text: doc.body.textContent,
      }
      player.destroy()
      return result
    })
    expect(result.sandbox).toBe('allow-same-origin')
    expect(result.policy).toContain("default-src 'none'")
    expect(result.policy).toContain("form-action 'none'")
    expect(result.compromised).toBe(false)
    expect(result.anchorCount).toBe(0)
    expect(result.url).toBe('https://admin.test/')
    expect(result.frameUrl).toBe(result.initialFrameUrl)
    expect(result.text).not.toContain('private answer')
    expect(result.text).not.toContain('new secret')
    expect(attempted).toEqual([])
    await page.close()
  })
})
