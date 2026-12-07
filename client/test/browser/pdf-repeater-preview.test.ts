import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { chromium, type Browser, type Page } from '@playwright/test'
import { createServer, type Server } from 'node:http'
import { mkdirSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { compileScript, parse } from '@vue/compiler-sfc'
import { build } from 'esbuild'
import { buildPdfDocument, PDF_REPEATER_BLANK_ROWS } from '../../lib/forms/pdf/PdfDocumentModel.js'
import { buildPdfHtml } from '../../lib/forms/pdf/buildPdfHtml.js'
import { translateHe as t } from '../support/i18n'

const clientRoot = resolve(__dirname, '../..')
const group = {
  id: 'items', name: 'פירוט פריטים', type: 'repeater', required: true,
  total_field: 'amount', total_label: 'סכום כולל',
  repeater: { fields: [
    { id: 'description', name: 'תיאור הפריט', type: 'text' },
    { id: 'amount', name: 'סכום', type: 'number', decimal_places: 2 },
  ] },
}
const entries = (count: number) => Array.from({ length: count }, (_, index) => ({
  description: `פריט ${index + 1} - ABC-${index + 1} / 050-1234567`,
  amount: 125.5,
}))
const makeDocument = (rows: Array<Record<string, unknown>>, isSubmission = true) => buildPdfDocument({
  title: 'טופס בדיקה מקומי', properties: [group],
}, {
  submission: { id: 'local-fixture', items: rows },
  isSubmission, isRtl: true, translate: t,
})

let browser: Browser
let server: Server
let origin: string
let bundle: string
const fontCss = `@font-face{font-family:Rubik;font-weight:300 900;src:url(data:font/woff2;base64,${
  readFileSync(resolve(clientRoot, 'public/fonts/rubik/Rubik-Hebrew-Latin-subset.woff2')).toString('base64')
}) format('woff2');}`

beforeAll(async () => {
  const result = await build({
    stdin: {
      resolveDir: clientRoot,
      contents: `
        import { createApp, h, nextTick } from 'vue'
        import Renderer from './components/open/forms/components/form-components/PdfDocumentRenderer.vue'
        import he from './i18n/lang/he.json'
        window.pdfTranslate = (key, params = {}) => {
          let text = key.split('.').reduce((value, part) => value?.[part], he) || key
          for (const [name, value] of Object.entries(params)) text = text.replaceAll('{' + name + '}', String(value))
          return text
        }
        let app
        window.renderPdfFixture = async (document, editable) => {
          app?.unmount()
          app = createApp({ render: () => h(Renderer, { document, editable }) })
          app.mount('#app')
          await documentReady()
        }
        async function documentReady() {
          await document.fonts.ready
          await nextTick()
          await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
        }
      `,
    },
    bundle: true, write: false, format: 'iife',
    alias: { '~': clientRoot },
    define: {
      'process.env.NODE_ENV': '"production"',
      __VUE_OPTIONS_API__: 'true', __VUE_PROD_DEVTOOLS__: 'false',
      __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: 'false',
    },
    plugins: [{
      name: 'real-pdf-preview',
      setup(builder) {
        builder.onLoad({ filter: /\.css$/ }, () => ({ contents: '', loader: 'js' }))
        builder.onLoad({ filter: /\.vue$/ }, ({ path }) => {
          const { descriptor } = parse(readFileSync(path, 'utf8'), { filename: path })
          const script = compileScript(descriptor, { id: path, inlineTemplate: true })
          return {
            contents: `function useI18n() { return { t: (...args) => window.pdfTranslate(...args) } }\n${script.content}`,
            resolveDir: dirname(path),
          }
        })
      },
    }],
  })
  bundle = result.outputFiles[0].text
  const css = fontCss + readFileSync(resolve(clientRoot, 'css/pdf.css'), 'utf8')
  server = createServer((request, response) => {
    if (request.url === '/preview.js') {
      response.setHeader('Content-Type', 'text/javascript')
      return response.end(bundle)
    }
    response.setHeader('Content-Type', 'text/html; charset=utf-8')
    response.end(`<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8"><style>${css}</style></head>
      <body><main id="app"></main><script src="/preview.js"></script></body></html>`)
  })
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('Missing PDF fixture server address')
  origin = `http://127.0.0.1:${address.port}`
  browser = await chromium.launch({ headless: true })
})

afterAll(async () => {
  await browser?.close()
  if (server) await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()))
})

async function preview(page: Page, document: ReturnType<typeof makeDocument>, editable = false) {
  await page.goto(origin)
  await page.evaluate(async ({ document, editable }) => {
    const render = Reflect.get(window, 'renderPdfFixture') as (document: unknown, editable: boolean) => Promise<void>
    await render(document, editable)
  }, { document, editable })
}

async function capture(page: Page, name: string) {
  const directory = process.env.PDF_AUDIT_ARTIFACTS
  if (!directory) return
  mkdirSync(directory, { recursive: true })
  await page.locator('.pdf-page').first().screenshot({ path: join(directory, `${name}.png`) })
  await page.pdf({ path: join(directory, `${name}.pdf`), format: 'A4', printBackground: true, preferCSSPageSize: true })
}

describe('repeatable groups in the real PDF preview', () => {
  it('shows the same cells, numbers, archived values and total as the export', async () => {
    const page = await browser.newPage({ viewport: { width: 900, height: 1200 } })
    try {
      const rows = entries(3)
      rows[1].description = 'שם ארוך בעברית עם פרטים נוספים '.repeat(8) + 'sample@example.test'
      const document = makeDocument([rows[0], { ...rows[1], removed: 'ערך היסטורי' }, rows[2]])
      const exported = buildPdfHtml(document, { t }).replace('</head>', `<style>${fontCss}</style></head>`)
      await page.setContent(exported)
      await page.evaluate(() => document.fonts.ready)
      await capture(page, 'repeater-export')
      await preview(page, document)
      await capture(page, 'repeater-preview')
      expect(await page.locator('.pdf-block__repeater').count()).toBe(1)
      const table = page.locator('.pdf-block__repeater')
      expect(await table.locator('tbody tr').count()).toBe(3)
      expect(await table.innerText()).not.toContain('[object Object]')
      expect(await table.innerText()).toContain('ערך היסטורי')
      expect(await table.locator('tfoot').innerText()).toContain('376.50')
      const previewText = await table.innerText()
      const previewWidth = await table.evaluate(el => el.getBoundingClientRect().width)
      expect(await table.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
      expect(await table.locator('thead th').nth(1).locator('span').getAttribute('dir')).toBe('auto')
      expect(await table.locator('tfoot span').last().getAttribute('dir')).toBe('ltr')

      await page.setContent(exported)
      await page.evaluate(() => document.fonts.ready)
      await capture(page, 'repeater-export')
      expect(await page.locator('.pdf-block__repeater').innerText()).toBe(previewText)
      expect(await page.locator('.pdf-block__repeater').evaluate(el => el.getBoundingClientRect().width)).toBeCloseTo(previewWidth, 0)
    } finally {
      await page.close()
    }
  })

  it('shows writing rows for a blank form, but not for an unanswered submission', async () => {
    const page = await browser.newPage()
    try {
      await preview(page, makeDocument([], false), true)
      await capture(page, 'repeater-blank-preview')
      expect(await page.locator('.pdf-block__repeater tbody tr').count()).toBe(PDF_REPEATER_BLANK_ROWS)
      await preview(page, makeDocument([]))
      expect(await page.locator('.pdf-block__repeater').count()).toBe(0)
      expect(await page.locator('.pdf-block__repeater-empty').innerText()).toBe(t('editor.preview.pdf.no_answer'))
    } finally {
      await page.close()
    }
  })

  it('keeps every entry, repeats headers and shows the total once across pages', async () => {
    const page = await browser.newPage()
    try {
      await preview(page, makeDocument(entries(120)))
      expect(await page.locator('.pdf-page').count()).toBeGreaterThan(1)
      expect(await page.locator('.pdf-block__repeater tbody th[scope="row"]').allTextContents())
        .toEqual(Array.from({ length: 120 }, (_, index) => String(index + 1)))
      expect(await page.locator('.pdf-block__repeater tfoot').count()).toBe(1)
      expect(await page.locator('.pdf-block__repeater thead').count()).toBe(await page.locator('.pdf-block__repeater').count())
      expect(await page.locator('.pdf-block__label-continued').count()).toBeGreaterThan(0)
    } finally {
      await page.close()
    }
  })
})
