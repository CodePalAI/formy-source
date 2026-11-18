import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { chromium, type BrowserContext, type Page } from '@playwright/test'
import { readFileSync, rmSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { basename, resolve } from 'node:path'
import { compileScript, parse } from '@vue/compiler-sfc'
import { build } from 'esbuild'
import postcss from 'postcss'
import tailwind from '@tailwindcss/postcss'
import { documentFixture } from '../utils/document-template'
import en from '../../i18n/lang/en.json'
import he from '../../i18n/lang/he.json'

// Real source bytes, worker, renderer and overlay component. No app server or
// external document service is involved; the only doubles are shell buttons
// and i18n wiring, which do not decide whether the document is ready.
const clientRoot = resolve(__dirname, '../..')
const profilePath = resolve(clientRoot, '.document-browser-profile')
const downloadsPath = resolve(clientRoot, '.document-browser-downloads')
let context: BrowserContext
let server: Server
let origin: string
let fixture: Awaited<ReturnType<typeof documentFixture>>

// What Vite makes of `?worker&inline` (vite/src/node/plugins/worker.ts): the
// worker bundled as a classic script and started from a same-origin Blob, so
// production never asks the asset CDN for a worker file. Vite falls back to a
// data: URL when the Blob cannot start; that worker has an opaque origin and
// is left out so this suite stays on the path Chromium takes.
async function viteInlineWorker(entry: string) {
  const worker = await build({
    entryPoints: [entry],
    bundle: true,
    write: false,
    platform: 'browser',
    format: 'iife',
    plugins: [{
      name: 'unused-pdf-worker-url',
      setup(builder) {
        builder.onResolve({ filter: /pdf\.worker\.mjs\?url$/ }, () => ({ path: 'pdf-worker-url', namespace: 'worker-url' }))
        builder.onLoad({ filter: /.*/, namespace: 'worker-url' }, () => ({ contents: 'export default "/pdf.worker.mjs"' }))
      },
    }],
  })
  return `
    const blob = new Blob(
      ['(self.URL || self.webkitURL).revokeObjectURL(self.location.href);', ${JSON.stringify(worker.outputFiles[0].text)}],
      { type: 'text/javascript;charset=utf-8' },
    )
    export default function WorkerWrapper(options) {
      const url = URL.createObjectURL(blob)
      const worker = new Worker(url, { name: options?.name })
      worker.addEventListener('error', () => URL.revokeObjectURL(url))
      return worker
    }
  `
}

beforeAll(async () => {
  fixture = await documentFixture()
  const messages = {
    en: { document_template: en.document_template, common: { retry: en.common.retry }, forms: { buttons: en.forms.buttons } },
    he: { document_template: he.document_template, common: { retry: he.common.retry }, forms: { buttons: he.forms.buttons } },
  }
  const bundle = await build({
    stdin: {
      resolveDir: clientRoot,
      contents: `
        import { createApp, h, ref } from 'vue'
        import Preview from './components/open/forms/document/DocumentTemplatePreview.vue'
        const messages = ${JSON.stringify(messages)}
        const language = new URLSearchParams(location.search).get('lang') || 'en'
        document.documentElement.lang = language
        document.documentElement.dir = language === 'he' ? 'rtl' : 'ltr'
        window.translate = (key, params = {}) => {
          let text = key.split('.').reduce((value, part) => value?.[part], messages[language]) || key
          for (const [name, value] of Object.entries(params)) text = text.replaceAll('{' + name + '}', String(value))
          return text
        }
        window.documentReview = { ready: null, events: [], error: null }
        const template = ref({
          ...${JSON.stringify(fixture.template)},
          source_url: location.origin + '/source.pdf',
          zones: [{ id: 'zone-one', field_id: 'name', page: 1, x: 0.1, y: 0.15, width: 0.5, height: 0.05, font_size: 14 }],
        })
        window.setDocumentSource = path => { template.value = { ...template.value, source_url: location.origin + path } }
        const app = createApp({
          setup: () => () => h(Preview, {
            template: template.value,
            fields: [{ id: 'name', name: 'Full name', type: 'text' }],
            answers: { name: 'Ada Example' },
            onLoading: () => { window.documentReview.ready = null },
            onError: error => { window.documentReview.ready = null; window.documentReview.error = error },
            onReady: evidence => { window.documentReview.ready = evidence; window.documentReview.error = null; window.documentReview.events.push(evidence) },
          }),
        })
        app.config.globalProperties.$t = window.translate
        app.component('UButton', {
          props: ['color', 'variant', 'loading', 'disabled'],
          setup: (props, { slots }) => () => h('button', { disabled: props.disabled || props.loading }, slots.default?.()),
        })
        app.mount('#app')
      `,
    },
    bundle: true,
    splitting: true,
    write: false,
    platform: 'browser',
    format: 'esm',
    outdir: resolve(clientRoot, '.document-browser-bundle'),
    alias: { '~': clientRoot },
    plugins: [{
      name: 'original-source-vue-components',
      setup(builder) {
        builder.onResolve({ filter: /pdf\.worker\.mjs\?url$/ }, () => ({ path: 'pdf-worker-url', namespace: 'worker-url' }))
        builder.onLoad({ filter: /.*/, namespace: 'worker-url' }, () => ({ contents: 'export default "/pdf.worker.mjs"' }))
        builder.onResolve({ filter: /\?worker&inline$/ }, ({ path, resolveDir }) => ({
          path: resolve(resolveDir, path.slice(0, path.indexOf('?'))),
          namespace: 'inline-worker',
        }))
        builder.onLoad({ filter: /.*/, namespace: 'inline-worker' }, async ({ path }) => ({
          contents: await viteInlineWorker(path),
        }))
        builder.onLoad({ filter: /\.vue$/ }, ({ path }) => {
          const { descriptor } = parse(readFileSync(path, 'utf8'), { filename: path })
          const compiled = compileScript(descriptor, { id: path, inlineTemplate: true })
          return {
            contents: `
              import { ref, computed, watch, onMounted, onBeforeUnmount, nextTick } from 'vue'
              function useI18n() { return { t: (...args) => window.translate(...args) } }
              ${compiled.content}
            `,
            resolveDir: resolve(path, '..'),
          }
        })
      },
    }],
    define: {
      'process.env.NODE_ENV': '"production"',
      __VUE_OPTIONS_API__: 'true',
      __VUE_PROD_DEVTOOLS__: 'false',
      __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: 'false',
    },
  })
  const scripts = new Map(bundle.outputFiles.map(file => [`/${basename(file.path)}`, file.contents]))
  const entry = '/stdin.js'
  const cssPath = resolve(clientRoot, 'css/app.css')
  const css = (await postcss([tailwind({ base: clientRoot })]).process(readFileSync(cssPath, 'utf8'), { from: cssPath })).css
  const worker = readFileSync(resolve(clientRoot, 'node_modules/pdfjs-dist/build/pdf.worker.mjs'))
  const wrongBytes = fixture.bytes.slice()
  wrongBytes[wrongBytes.length - 1] ^= 1
  let flakyAttempts = 0
  server = createServer((request, response) => {
    const pathname = new URL(request.url || '/', 'http://localhost').pathname
    if (scripts.has(pathname)) {
      response.setHeader('Content-Type', 'text/javascript')
      return response.end(scripts.get(pathname))
    }
    if (pathname === '/pdf.worker.mjs') {
      response.setHeader('Content-Type', 'text/javascript')
      return response.end(worker)
    }
    if (pathname === '/flaky.pdf' && flakyAttempts++ === 0) return response.writeHead(503).end()
    if (['/source.pdf', '/wrong.pdf', '/flaky.pdf'].includes(pathname)) {
      response.setHeader('Content-Type', 'application/pdf')
      return response.end(pathname === '/wrong.pdf' ? wrongBytes : fixture.bytes)
    }
    if (pathname === '/style.css') {
      response.setHeader('Content-Type', 'text/css')
      return response.end(css)
    }
    if (pathname.startsWith('/fonts/') && !pathname.includes('..')) {
      const font = resolve(clientRoot, `public${pathname}`)
      response.setHeader('Content-Type', pathname.endsWith('.woff2') ? 'font/woff2' : 'font/ttf')
      return response.end(readFileSync(font))
    }
    if (pathname === '/') {
      response.setHeader('Content-Type', 'text/html; charset=utf-8')
      return response.end(`<!doctype html><html><head><meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1">
        <link rel="stylesheet" href="/style.css"></head>
        <body><main id="app" style="max-width:800px;margin:0 auto;padding:16px"></main>
        <script type="module" src="${entry}"></script></body></html>`)
    }
    return response.writeHead(404).end()
  })
  await new Promise<void>((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve) })
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('Missing isolated browser test port')
  origin = `http://127.0.0.1:${address.port}`
  context = await chromium.launchPersistentContext(profilePath, { headless: true, downloadsPath })
})

afterAll(async () => {
  await context?.close()
  if (server) await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()))
  rmSync(profilePath, { recursive: true, force: true })
  rmSync(downloadsPath, { recursive: true, force: true })
})

async function openPreview(language = 'en', width = 390) {
  const page = await context.newPage()
  await page.setViewportSize({ width, height: 844 })
  const outsideRequests: string[] = []
  await page.addInitScript(() => {
    const originalFetch = window.fetch
    const captured: string[] = []
    Object.assign(window, { capturedDocumentFetches: captured })
    window.fetch = (...args) => {
      captured.push(String(args[0]))
      return originalFetch(...args)
    }
  })
  await page.route('**/*', route => {
    if (new URL(route.request().url()).origin === origin) return route.continue()
    outsideRequests.push(route.request().url())
    return route.abort()
  })
  await page.goto(`${origin}/?lang=${language}`)
  await ready(page)
  return { page, outsideRequests }
}
function ready(page: Page) {
  return page.waitForFunction(() => Boolean((window as unknown as { documentReview: { ready: unknown } }).documentReview?.ready))
}

describe('original PDF in a real mobile browser', () => {
  for (const language of ['he', 'en'] as const) {
    it.each([320, 390, 1024])(`fits the ${language} source at %ipx and supports keyboard pagination`, async width => {
      const { page, outsideRequests } = await openPreview(language, width)
      try {
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
        const canvas = page.locator('canvas')
        const dimensions = await canvas.evaluate(element => ({ width: element.width, height: element.height }))
        expect(dimensions.width * dimensions.height).toBeLessThanOrEqual(4_000_000)
        expect(await canvas.evaluate(element => {
          const data = element.getContext('2d')!.getImageData(0, 0, element.width, element.height).data
          return data.some((value, index) => index % 4 !== 3 && value < 200)
        })).toBe(true)
        const zone = await page.locator('[data-zone-id]').boundingBox()
        const document = await canvas.boundingBox()
        expect(await page.locator('a[href^="http"]').count()).toBe(0)
        await canvas.click({ position: { x: document!.width * 0.1, y: document!.height * 0.05 } })
        expect(zone!.x).toBeGreaterThanOrEqual(document!.x)
        expect(zone!.x + zone!.width).toBeLessThanOrEqual(document!.x + document!.width + 1)
        const nextText = (language === 'he' ? he : en).forms.buttons.next
        const next = page.getByRole('button', { name: nextText, exact: true })
        expect((await next.boundingBox())!.height).toBeGreaterThanOrEqual(44)
        await next.focus()
        await page.keyboard.press('Enter')
        await expect.poll(() => page.evaluate(() => (window as unknown as { documentReview: { ready: { page: number } } }).documentReview.ready?.page)).toBe(2)
        await page.locator('summary').focus()
        await page.keyboard.press('Enter')
        expect(await page.locator('details').getAttribute('open')).not.toBeNull()
        expect(await page.locator('details').textContent()).toContain('Rotated page two')
        const rotated = await canvas.evaluate(element => element.width / element.height)
        expect(rotated).toBeCloseTo(1.5, 1)
        expect(outsideRequests).toEqual([])
        expect(await page.evaluate(() => (window as unknown as { capturedDocumentFetches: string[] }).capturedDocumentFetches
          .some(url => url.includes('source.pdf')))).toBe(false)
      } finally {
        await page.close()
      }
    })
  }

  it('blocks mismatched bytes, offers retry, and recovers from a failed source request', async () => {
    const { page } = await openPreview()
    try {
      await page.evaluate(() => (window as unknown as { setDocumentSource: (path: string) => void }).setDocumentSource('/wrong.pdf'))
      await page.getByRole('alert').waitFor()
      expect(await page.getByRole('alert').textContent()).toContain(en.document_template.hash_mismatch)
      expect(await page.evaluate(() => (window as unknown as { documentReview: { ready: unknown } }).documentReview.ready)).toBeNull()
      expect(await page.locator('a[download]').count()).toBe(0)
      await page.evaluate(() => (window as unknown as { setDocumentSource: (path: string) => void }).setDocumentSource('/flaky.pdf'))
      await expect.poll(() => page.getByRole('alert').textContent()).toContain(en.document_template.load_failed)
      await page.getByRole('button', { name: en.common.retry, exact: true }).click()
      await ready(page)
      expect(await page.getByRole('alert').count()).toBe(0)
      expect(await page.locator('a[download]').getAttribute('href')).toMatch(/^blob:/)
    } finally {
      await page.close()
    }
  })
})
