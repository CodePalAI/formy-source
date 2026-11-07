/*
  The signer's copy page, measured.

  A signer opens this page from an email on a phone, often in Hebrew, to take
  away the only copy of what they signed. The component suite covers requests
  and polling; it cannot see whether a long form title pushes the page sideways,
  whether "Sent to …" is cut off so the signer can't tell where the copy went,
  or whether the expiry date reads backwards in a right-to-left page. Those are
  properties of real CSS in a real browser, so they are asked of one.

  The page and panel templates, the copy and the stylesheet are the real ones.
  Nuxt UI children are stood in by elements carrying Nuxt UI's generated md
  classes (client/.nuxt/ui/button.ts and badge.ts), so truncation and sizing
  behave as they do in production.
*/
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { chromium, type Browser, type Page } from '@playwright/test'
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
import { evidenceStatusKey } from '../../lib/signing/evidence.js'
import { formatHeDateTimeSlash } from '../../lib/formatDate.js'

const clientRoot = resolve(__dirname, '../..')
let browser: Browser
let css: string
let pageRender: Vue.RenderFunction
let panelRender: Vue.RenderFunction

function templateRender(relativePath: string): Vue.RenderFunction {
  const filename = resolve(clientRoot, relativePath)
  const { descriptor } = parse(readFileSync(filename, 'utf8'), { filename })
  if (!descriptor.template) throw new Error(`Missing template in ${relativePath}`)
  return new Function('Vue', compile(descriptor.template.content, {
    mode: 'function', prefixIdentifiers: true,
  }).code)(Vue)
}

beforeAll(async () => {
  pageRender = templateRender('pages/evidence/copies/[token].vue')
  panelRender = templateRender('components/evidence/EvidenceCopyPanel.vue')
  const cssPath = resolve(clientRoot, 'css/app.css')
  css = (await postcss([tailwind({ base: clientRoot })]).process(
    readFileSync(cssPath, 'utf8'), { from: cssPath },
  )).css
  browser = await chromium.launch()
})

afterAll(async () => { await browser?.close() })

type Language = 'he' | 'en'
type Copy = Record<string, unknown> | null

const LONG_HEBREW_TITLE = 'הצהרת בריאות ואישור השתתפות בפעילות קיץ לילדים ובני נוער בעמותה הקהילתית, כולל אישור איסוף'
// A title imported from a file name: underscores offer the browser no place to break the line.
const UNBROKEN_TITLE = 'Service_agreement_2026_final_version_approved_by_legal_department_v12'

const completedCopy = (title: string): Copy => ({
  status: 'completed',
  profile: 'protected',
  form_title: title,
  expires_at: '2026-09-30T05:53:23.940000Z',
  files: { package: true, certificate: true },
  // The shape EvidenceCopyController::maskEmail returns, with a long real-world domain.
  email_copy: { available: true, sent_at: '2026-09-23T06:01:02.000000Z', recipient_masked: 'a***@subdomain.example-organisation.org.il' },
})

const pendingCopy: Copy = {
  status: 'processing',
  profile: 'protected',
  form_title: LONG_HEBREW_TITLE,
  expires_at: '2026-09-30T05:53:23.940000Z',
  files: { package: false, certificate: false },
  email_copy: { available: true, sent_at: null, recipient_masked: null },
}

function translator(language: Language) {
  const messages = language === 'he' ? he : en
  return (key: string, params: Record<string, string> = {}) => {
    const value = key.split('.').reduce<unknown>(
      (current, part) => current && typeof current === 'object' ? Reflect.get(current, part) : undefined, messages,
    )
    if (typeof value !== 'string') return key
    return value.replace(/\{(\w+)\}/g, (_, name) => params[name] ?? `{${name}}`)
  }
}

async function markup(language: Language, copy: Copy, errorMessage = '') {
  const t = translator(language)
  const app = Vue.createSSRApp({ render: pageRender, setup: () => ({ t, token: 'copy-token' }) })
  app.component('EvidenceCopyPanel', Vue.defineComponent({
    props: ['token'],
    setup: () => ({
      t,
      copy,
      isLoading: copy === null,
      errorMessage,
      emailPending: false,
      profileLabel: copy?.profile === 'protected' ? t('evidence.labels.protected') : t('evidence.labels.standard'),
      statusText: t(`evidence.status.${evidenceStatusKey(copy?.status)}`),
      expiresAtLabel: formatHeDateTimeSlash(copy?.expires_at),
      download() {},
      sendEmailCopy() {},
    }),
    render: panelRender,
  }))
  app.component('UButton', Vue.defineComponent({
    props: ['color', 'variant', 'icon', 'label', 'loading', 'disabled'],
    setup: props => () => Vue.h('button', {
      type: 'button',
      disabled: props.disabled || undefined,
      class: 'rounded-md font-medium inline-flex items-center disabled:cursor-not-allowed disabled:opacity-75 transition-colors px-2.5 py-1.5 text-sm gap-1.5 border border-neutral-300',
    }, [
      Vue.h('span', { class: 'shrink-0 size-5', 'aria-hidden': 'true' }),
      Vue.h('span', { class: 'truncate', 'data-button-label': '' }, props.label),
    ]),
  }))
  app.component('UBadge', Vue.defineComponent({
    props: ['color', 'variant'],
    setup: (_, { slots }) => () => Vue.h('span', { class: 'font-medium inline-flex items-center text-xs px-2 py-1 gap-1 rounded-md', 'data-badge': '' }, slots.default?.()),
  }))
  app.component('UAlert', Vue.defineComponent({
    props: ['title', 'color', 'variant', 'icon'],
    setup: props => () => Vue.h('div', { role: 'alert', class: 'relative overflow-hidden w-full rounded-lg p-4 flex gap-2.5' }, [
      Vue.h('div', { class: 'min-w-0 flex-1 flex flex-col' }, [Vue.h('div', { class: 'text-sm font-medium' }, props.title)]),
    ]),
  }))
  app.component('USkeleton', Vue.defineComponent({ setup: () => () => Vue.h('div', { class: 'animate-pulse rounded-md bg-neutral-200' }) }))
  // vue-i18n's <i18n-t>: the message split at its placeholders, each filled by the named slot.
  app.component('i18n-t', Vue.defineComponent({
    props: ['keypath', 'tag'],
    setup: (props, { slots }) => () => Vue.h(props.tag || 'span', t(props.keypath).split(/(\{\w+\})/).map((part) => {
      const name = /^\{(\w+)\}$/.exec(part)?.[1]
      return name ? slots[name]?.() : part
    })),
  }))
  return `<!doctype html><html dir="${language === 'he' ? 'rtl' : 'ltr'}" lang="${language}">
    <head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
    <base href="http://formy.test/"><style>${css}</style></head><body>${await renderToString(app)}</body></html>`
}

async function open(width: number, html: string): Promise<Page> {
  const page = await browser.newPage({ viewport: { width, height: 900 } })
  await page.route('**/*', route => {
    const { pathname } = new URL(route.request().url())
    if (pathname.startsWith('/fonts/')) {
      return route.fulfill({ body: readFileSync(resolve(clientRoot, `public${pathname}`)) })
    }
    return route.abort()
  })
  await page.setContent(html, { waitUntil: 'load' })
  await page.evaluate(() => document.fonts.ready)
  return page
}

async function expectContained(page: Page, width: number) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
  for (const element of await page.locator('[data-testid="evidence-copy-panel"] :is(button, dd, h2, p, [data-badge])').all()) {
    const bounds = await element.boundingBox()
    expect(bounds).not.toBeNull()
    expect(bounds!.x).toBeGreaterThanOrEqual(0)
    expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(width)
  }
  for (const value of await page.locator('[data-testid="evidence-copy-panel"] dd').all()) {
    expect(await value.evaluate(element => element.scrollWidth <= element.clientWidth + 1)).toBe(true)
  }
}

describe('signer copy page in a real browser', () => {
  for (const language of ['he', 'en'] as const) {
    for (const [name, title] of [['a long Hebrew', LONG_HEBREW_TITLE], ['an unbroken', UNBROKEN_TITLE]] as const) {
      it.each([320, 390, 1280])(`keeps a completed ${language} copy with ${name} title readable at %ipx`, async width => {
        const page = await open(width, await markup(language, completedCopy(title)))
        try {
          await expectContained(page, width)

          // Where the copy went must be readable in full, not cut to an ellipsis inside a button.
          const sent = page.locator('[data-testid="evidence-copy-panel"] [role="status"]')
          expect(await sent.textContent()).toContain('a***@subdomain.example-organisation.org.il')
          expect(await sent.evaluate(element => element.scrollWidth <= element.clientWidth + 1)).toBe(true)
          expect(await sent.locator('bdi').evaluate(element => getComputedStyle(element).direction)).toBe('ltr')
          for (const label of await page.locator('[data-testid="evidence-copy-panel"] [data-button-label]').all()) {
            expect(await label.evaluate(element => element.scrollWidth <= element.clientWidth + 1)).toBe(true)
          }

          // Controls meet the WCAG 2.2 AA minimum target size (2.5.8).
          for (const button of await page.locator('[data-testid="evidence-copy-panel"] button').all()) {
            const bounds = await button.boundingBox()
            expect(bounds!.height).toBeGreaterThanOrEqual(24)
            expect(bounds!.width).toBeGreaterThanOrEqual(24)
          }

          // The expiry is a human date that reads left to right, aligned with its label at the reading start.
          const expiry = page.locator('[data-testid="evidence-copy-panel"] dd').nth(1).locator('span[dir="ltr"]')
          expect((await expiry.textContent())!.trim()).toMatch(/^\d{2}\/\d{2}\/\d{4} \d{2}:\d{2}$/)
          expect(await expiry.evaluate(element => getComputedStyle(element).direction)).toBe('ltr')
          const expiryBox = await expiry.boundingBox()
          const expiryLabel = await page.locator('[data-testid="evidence-copy-panel"] dt').nth(1).boundingBox()
          if (language === 'he') {
            expect(Math.abs((expiryBox!.x + expiryBox!.width) - (expiryLabel!.x + expiryLabel!.width))).toBeLessThanOrEqual(1)
          } else {
            expect(Math.abs(expiryBox!.x - expiryLabel!.x)).toBeLessThanOrEqual(1)
          }

          // Headings sit at the reading start: the right edge in Hebrew, the left in English.
          const panel = await page.locator('[data-testid="evidence-copy-panel"]').boundingBox()
          const heading = await page.locator('[data-testid="evidence-copy-panel"] h2').boundingBox()
          if (language === 'he') {
            expect(Math.abs((panel!.x + panel!.width) - (heading!.x + heading!.width))).toBeLessThanOrEqual(17)
          } else {
            expect(Math.abs(heading!.x - panel!.x)).toBeLessThanOrEqual(17)
          }

          // Keyboard order follows the reading order of the three actions.
          await page.keyboard.press('Tab')
          await expect.poll(() => page.evaluate(() => document.activeElement?.textContent?.trim())).toBe(translator(language)('evidence.copy.download_package'))
        } finally {
          await page.close()
        }
      })
    }

    it.each([320, 390, 1280])(`keeps a pending ${language} copy and its error readable at %ipx`, async width => {
      const t = translator(language)
      const page = await open(width, await markup(language, pendingCopy, t('evidence.copy.email_failed')))
      try {
        await expectContained(page, width)
        await expect.poll(() => page.locator('[role="alert"]').textContent()).toContain(t('evidence.copy.email_failed'))
        const disabled = page.locator('[data-testid="evidence-copy-panel"] button[disabled]')
        expect(await disabled.count()).toBe(2)
        // Disabled downloads are skipped; the first stop is the email action.
        await page.keyboard.press('Tab')
        await expect.poll(() => page.evaluate(() => document.activeElement?.textContent?.trim())).toBe(t('evidence.copy.email_button'))
      } finally {
        await page.close()
      }
    })
  }
})
