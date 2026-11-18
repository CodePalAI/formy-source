import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { chromium, type Browser } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { compile } from '@vue/compiler-dom'
import { parse } from '@vue/compiler-sfc'
import * as Vue from 'vue'
import { renderToString } from 'vue/server-renderer'
import postcss from 'postcss'
import tailwind from '@tailwindcss/postcss'
import en from '../../i18n/lang/en.json'
import he from '../../i18n/lang/he.json'

const clientRoot = resolve(__dirname, '../..')
let browser: Browser
let css: string
let render: Vue.RenderFunction

beforeAll(async () => {
  const filename = resolve(clientRoot, 'pages/verify.vue')
  const { descriptor } = parse(readFileSync(filename, 'utf8'), { filename })
  if (!descriptor.template) throw new Error('Missing verification template')
  render = new Function('Vue', compile(descriptor.template.content, {
    mode: 'function', prefixIdentifiers: true,
  }).code)(Vue)
  const cssPath = resolve(clientRoot, 'css/app.css')
  css = (await postcss([tailwind({ base: clientRoot })]).process(
    readFileSync(cssPath, 'utf8'), { from: cssPath },
  )).css
  browser = await chromium.launch()
})

afterAll(async () => { await browser?.close() })

async function markup(language: 'he' | 'en') {
  const messages = language === 'he' ? he : en
  const translate = (key: string) => {
    const value = key.split('.').reduce<unknown>(
      (current, part) => current && typeof current === 'object' ? Reflect.get(current, part) : undefined, messages,
    )
    return typeof value === 'string' ? value : key
  }
  const app = Vue.createSSRApp({
    render,
    setup: () => ({
      reference: '00000000-0000-4000-8000-000000000019',
      ready: true,
      loading: false,
      fileReading: false,
      referenceError: null,
      pdfError: null,
      pdfHash: '1'.repeat(64),
      notFound: false,
      error: null,
      result: { pdf_artifact: { provenance: 'signing_snapshot' } },
      verdictClass: 'border-emerald-200 bg-emerald-50 text-emerald-800',
      verdictIcon: { name: 'i-heroicons-check-circle', color: 'text-emerald-600' },
      verdictTitle: messages.verify.verdict.validTitle,
      verdictSubtitle: messages.verify.verdict.validSubtitle,
      detailRows: [
        { label: messages.verify.fields.document, value: 'Agreement'.repeat(30) },
        { label: messages.verify.fields.reference, value: '00000000-0000-4000-8000-000000000019', mono: true, ltr: true },
        { label: messages.verify.fields.verifiedSigner, value: `${'s'.repeat(100)}@example.test`, ltr: true },
        { label: messages.verify.fields.pdfHash, value: 'a'.repeat(64), mono: true, ltr: true },
        { label: messages.verify.fields.seal, value: messages.verify.state.sealUnknown },
      ],
      verify() {},
      selectPdf() {},
      clearPdf() {},
    }),
  })
  app.config.globalProperties.$t = translate
  // Keep the real page template, copy and CSS. Child boundaries only supply
  // native controls; request/file behavior is covered by the component suite.
  app.component('UInput', Vue.defineComponent({
    props: ['modelValue', 'ui', 'size'],
    setup: props => () => Vue.h('input', { value: props.modelValue, class: props.ui?.base }),
  }))
  app.component('UButton', Vue.defineComponent({
    props: ['color', 'variant', 'size', 'loading'],
    setup: (_, { slots }) => () => Vue.h('button', {}, slots.default?.()),
  }))
  app.component('UAlert', Vue.defineComponent({
    props: ['title', 'description'],
    setup: props => () => Vue.h('div', { role: 'alert' }, [props.title, props.description]),
  }))
  app.component('UIcon', Vue.defineComponent({
    props: ['name'],
    setup: props => () => Vue.h('span', { 'data-icon': props.name }),
  }))
  app.component('SiteFooter', Vue.defineComponent({ setup: () => () => null }))
  return `<!doctype html><html dir="${language === 'he' ? 'rtl' : 'ltr'}" lang="${language}">
    <head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
    <base href="http://formy.test/"><style>${css}</style></head><body>${await renderToString(app)}</body></html>`
}

describe('signature record layout in a real browser', () => {
  for (const language of ['he', 'en'] as const) {
    it.each([320, 390, 768, 1280])(`keeps ${language} controls and long evidence readable at %ipx`, async width => {
      const page = await browser.newPage({ viewport: { width, height: 900 } })
      try {
        await page.route('**/*', route => {
          const { pathname } = new URL(route.request().url())
          if (pathname.startsWith('/fonts/')) {
            return route.fulfill({ body: readFileSync(resolve(clientRoot, `public${pathname}`)) })
          }
          return route.abort()
        })
        await page.setContent(await markup(language), { waitUntil: 'load' })
        await page.evaluate(() => document.fonts.ready)
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
        for (const control of await page.locator('form input, form button').all()) {
          const bounds = await control.boundingBox()
          expect(bounds).not.toBeNull()
          expect(bounds!.height).toBeGreaterThanOrEqual(44)
          expect(bounds!.x).toBeGreaterThanOrEqual(0)
          expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(width)
        }
        for (const input of await page.locator('form input').all()) {
          expect(await input.evaluate(element => (element as HTMLInputElement).labels?.length)).toBe(1)
          expect(await input.evaluate(element => parseFloat(getComputedStyle(element).fontSize))).toBeGreaterThanOrEqual(16)
        }
        for (const value of await page.locator('dd').all()) {
          expect(await value.evaluate(element => element.scrollWidth <= element.clientWidth + 1)).toBe(true)
        }
        await page.keyboard.press('Tab')
        await expect.poll(() => page.locator('#verification-reference').evaluate(element => element === document.activeElement)).toBe(true)
        await page.keyboard.press('Tab')
        await expect.poll(() => page.locator('#verification-pdf').evaluate(element => element === document.activeElement)).toBe(true)
      } finally {
        await page.close()
      }
    })
  }
})
