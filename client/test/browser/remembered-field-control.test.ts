import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { chromium, type Browser, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { compileScript, parse } from '@vue/compiler-sfc'
import { build } from 'esbuild'
import postcss from 'postcss'
import tailwind from '@tailwindcss/postcss'
import colors from 'tailwindcss/colors'
import he from '../../i18n/lang/he.json'
import en from '../../i18n/lang/en.json'

const clientRoot = resolve(__dirname, '../..')
const compileOnly = process.env.FORMY_BROWSER_COMPILE_ONLY === '1'
let browser: Browser
let bundle: string
let css: string

beforeAll(async () => {
  const result = await build({
    stdin: {
      resolveDir: clientRoot,
      contents: `
        import { computed, createApp, h, reactive, ref } from 'vue'
        import Control from './components/open/forms/components/RememberedFieldControl.vue'
        import { useRememberedFields } from './lib/forms/composables/useRememberedFields.js'
        import { useFieldState } from './lib/forms/composables/useFieldState.js'
        import { createFormModeStrategy } from './lib/forms/FormModeStrategy.js'
        import he from './i18n/lang/he.json'
        import en from './i18n/lang/en.json'
        const messages = document.documentElement.dir === 'rtl' ? he : en
        const t = (key, params = {}) => {
          const text = key.split('.').reduce((value, part) => value?.[part], messages)
          return typeof text === 'string' ? text.replace(/\\{(\\w+)\\}/g, (_, name) => params[name] ?? '') : key
        }
        globalThis.useI18n = () => ({ t })
        createApp({
          setup() {
            const choice = document.documentElement.dataset.kind === 'choice'
            const field = choice
              ? { id: 'reporter', name: 'Reported by', type: 'select', remember_on_device: true, allow_other: true,
                select: { options: [{ id: 'a', name: 'דנה לוי' }, { id: 'b', name: 'Yossi Cohen' }] } }
              : { id: 'reporter', name: 'Reported by', type: 'text', remember_on_device: true }
            const config = ref({ id: 7, properties: [field] })
            const form = reactive({})
            const mode = ref('live')
            const state = useFieldState(computed(() => form), config, computed(() => createFormModeStrategy(mode.value)))
            const memory = useRememberedFields(config, form, mode, state)
            function initialize() {
              delete form.reporter
              memory.load()
              memory.apply()
            }
            globalThis.memoryFixture = { form, config, mode, initialize }
            initialize()
            return () => h('main', { class: 'mx-auto max-w-xl bg-white p-4 dark:bg-notion-dark-light' }, choice ? [
              h('fieldset', { class: 'text-neutral-900 dark:text-neutral-100' }, [
                h('legend', field.name),
                ...field.select.options.map(option => h('label', { class: 'flex min-h-11 items-center gap-2 px-2' }, [
                  h('input', {
                    type: 'radio', name: 'reporter', value: option.name, checked: form.reporter === option.name,
                    onChange: () => { form.reporter = option.name },
                  }),
                  option.name,
                ])),
              ]),
              h(Control, { field, memory }),
            ] : [
              h('label', { for: 'reporter', class: 'block text-neutral-900 dark:text-neutral-100' }, field.name),
              h('input', {
                id: 'reporter', value: form.reporter ?? '', class: 'w-full border border-neutral-400 bg-white p-3 text-neutral-900 dark:bg-notion-dark-light dark:text-neutral-100',
                onInput: event => { form.reporter = event.target.value },
              }),
              h(Control, { field, memory }),
            ])
          },
        }).mount('#app')
      `,
    },
    bundle: true, write: false, format: 'iife',
    define: {
      'process.env.NODE_ENV': '"production"', 'import.meta.client': 'true', 'import.meta.server': 'false',
      __VUE_OPTIONS_API__: 'true', __VUE_PROD_DEVTOOLS__: 'false', __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: 'false',
    },
    plugins: [{
      name: 'remembered-field-ui',
      setup(builder) {
        builder.onResolve({ filter: /^~\// }, ({ path, kind }) => builder.resolve(
          resolve(clientRoot, path.slice(2)), { resolveDir: clientRoot, kind },
        ))
        builder.onLoad({ filter: /\.vue$/ }, ({ path }) => {
          const { descriptor } = parse(readFileSync(path, 'utf8'), { filename: path })
          const script = compileScript(descriptor, { id: 'remembered-field', inlineTemplate: true })
          return {
            contents: `import { computed, ref, useId, nextTick } from 'vue';\n${script.content}`,
            resolveDir: dirname(path),
          }
        })
      },
    }],
  })
  bundle = result.outputFiles[0].text
  const stylesheet = resolve(clientRoot, 'css/app.css')
  css = (await postcss([tailwind({ base: clientRoot })])
    .process(readFileSync(stylesheet, 'utf8'), { from: stylesheet })).css
  // Nuxt UI injects this configured palette at runtime, outside app.css.
  css += `:root { ${Object.entries(colors.neutral).map(([shade, color]) => `--ui-color-neutral-${shade}: ${color};`).join(' ')} }`
  const rubik = readFileSync(resolve(clientRoot, 'public/fonts/rubik/Rubik-Hebrew-Latin-subset.woff2')).toString('base64')
  css += `@font-face { font-family: Rubik; font-style: normal; font-weight: 300 900;
    src: url(data:font/woff2;base64,${rubik}) format('woff2'); }`
  if (!compileOnly) {
    browser = process.env.PLAYWRIGHT_CDP_URL
      ? await chromium.connectOverCDP(process.env.PLAYWRIGHT_CDP_URL)
      : await chromium.launch()
  }
}, 120_000)

afterAll(async () => { await browser?.close() })

it('compiles the real respondent control, memory controller, and production styles', () => {
  expect(bundle).toContain('remembered-field-control')
  expect(bundle).toContain('formy:remembered-fields:v1:')
  expect(css).toContain('underline-offset')
})

async function fixture(width: number, rtl = true, dark = false, zoom = 1, kind = 'text') {
  const page = await browser.newPage({ viewport: { width, height: 900 } })
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  await page.route('**/*', route => route.fulfill({
    contentType: 'text/html',
    body: `<!doctype html><html dir="${rtl ? 'rtl' : 'ltr'}" lang="${rtl ? 'he' : 'en'}" data-kind="${kind}" style="font-size:${16 * zoom}px">
      <head><meta charset="utf-8"><style>${css}</style></head><body class="${dark ? 'dark' : ''}"><div id="app"></div></body></html>`,
  }))
  await page.goto('http://127.0.0.1/remember-fixture')
  await page.addScriptTag({ content: bundle })
  await page.getByTestId('remembered-field-control').waitFor()
  return { page, errors }
}

async function assertFits(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  const bounds = await page.getByTestId('remembered-field-control').boundingBox()
  const controls = await page.getByRole('button').all()
  for (const control of controls) {
    const rect = (await control.boundingBox())!
    expect(rect.height).toBeGreaterThanOrEqual(44)
    expect(rect.x).toBeGreaterThanOrEqual(bounds!.x)
    expect(rect.x + rect.width).toBeLessThanOrEqual(bounds!.x + bounds!.width + 1)
  }
}

async function assertTextContrast(page: Page) {
  const samples = await page.getByTestId('remembered-field-control').evaluate(root => {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 1
    const context = canvas.getContext('2d')!
    function luminance() {
      const channels = Array.from(context.getImageData(0, 0, 1, 1).data).slice(0, 3).map(value => {
        const srgb = value / 255
        return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4
      })
      return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722
    }
    return Array.from(root.querySelectorAll('button, p, span'))
      .filter(node => !(node instanceof HTMLButtonElement && node.disabled))
      .map(node => {
        const style = getComputedStyle(node)
        const backgrounds: string[] = []
        for (let ancestor: Element | null = node; ancestor; ancestor = ancestor.parentElement) {
          backgrounds.push(getComputedStyle(ancestor).backgroundColor)
        }
        context.fillStyle = '#ffffff'
        context.fillRect(0, 0, 1, 1)
        for (const color of backgrounds.reverse()) {
          context.fillStyle = color
          context.fillRect(0, 0, 1, 1)
        }
        const background = luminance()
        context.fillStyle = style.color
        context.fillRect(0, 0, 1, 1)
        const foreground = luminance()
        return {
          text: node.textContent,
          color: style.color,
          backgrounds,
          contrast: (Math.max(foreground, background) + 0.05) / (Math.min(foreground, background) + 0.05),
          fontSize: Number.parseFloat(style.fontSize),
        }
      })
  })
  expect(samples.length).toBeGreaterThan(0)
  for (const sample of samples) {
    expect(sample.contrast, JSON.stringify(sample)).toBeGreaterThanOrEqual(4.5)
    expect(sample.fontSize).toBeGreaterThanOrEqual(14)
  }
}

describe.skipIf(compileOnly)('remembering is explicit and readable', () => {
  it.each([[320, true], [390, true], [1280, true], [390, false]])('supports keyboard opt-in and forgetting at %ipx RTL=%s', async (width, rtl) => {
    const { page, errors } = await fixture(Number(width), Boolean(rtl))
    try {
      expect(await page.getByRole('button').isDisabled()).toBe(true)
      await page.getByRole('textbox', { name: 'Reported by', exact: true }).fill('דנה לוי')
      expect(await page.evaluate(() => localStorage.length)).toBe(0)
      await assertFits(page)
      await page.getByRole('button').press('Enter')
      expect(await page.evaluate(() => localStorage.length)).toBe(1)
      expect(await page.locator('[tabindex="-1"]').first().evaluate(node => node === document.activeElement)).toBe(true)
      await assertFits(page)
      await page.getByRole('textbox', { name: 'Reported by', exact: true }).fill('Another person')
      await assertFits(page)
      expect(await page.getByRole('button').count()).toBe(2)
      await page.getByRole('button').last().press('Enter')
      expect(await page.evaluate(() => localStorage.length)).toBe(0)
      expect(await page.getByRole('textbox', { name: 'Reported by', exact: true }).inputValue()).toBe('Another person')
      expect(await page.getByRole('button').evaluate(node => node === document.activeElement)).toBe(true)
      await assertTextContrast(page)
      if (process.env.FORMY_BROWSER_SCREENSHOT_DIR) {
        await page.screenshot({ path: resolve(process.env.FORMY_BROWSER_SCREENSHOT_DIR, `remembered-field-${width}-${rtl ? 'rtl' : 'ltr'}.png`), fullPage: true })
      }
      expect(errors).toEqual([])
    } finally { await page.close() }
  })

  it('restores only on a new response and makes blocked storage recoverable', async () => {
    const { page, errors } = await fixture(390)
    try {
      await page.getByRole('textbox', { name: 'Reported by', exact: true }).fill('Dana')
      await page.getByRole('button').press('Enter')
      await page.reload()
      await page.addScriptTag({ content: bundle })
      await expect.poll(() => page.getByRole('textbox', { name: 'Reported by', exact: true }).inputValue()).toBe('Dana')
      await page.evaluate(() => {
        Storage.prototype.removeItem = () => { throw new Error('Blocked') }
      })
      await page.getByRole('button').press('Enter')
      expect(await page.getByRole('alert').isVisible()).toBe(true)
      expect(await page.evaluate(() => localStorage.length)).toBe(1)
      await assertFits(page)
      expect(errors).toEqual([])
    } finally { await page.close() }
  })

  it.each([
    { width: 320, rtl: true, dark: true, zoom: 1 },
    { width: 390, rtl: true, dark: false, zoom: 2 },
    { width: 390, rtl: false, dark: true, zoom: 2 },
    { width: 1280, rtl: false, dark: true, zoom: 1 },
  ])('keeps controls readable at $width px, dark=$dark, zoom=$zoom, RTL=$rtl', async ({ width, rtl, dark, zoom }) => {
    const { page, errors } = await fixture(width, rtl, dark, zoom)
    try {
      await page.getByRole('textbox', { name: 'Reported by', exact: true }).fill('Dana Levy')
      await assertFits(page)
      if (process.env.FORMY_BROWSER_SCREENSHOT_DIR) {
        await page.screenshot({ path: resolve(process.env.FORMY_BROWSER_SCREENSHOT_DIR, `remembered-field-initial-${width}-${rtl ? 'rtl' : 'ltr'}-${dark ? 'dark' : 'light'}-${zoom}x.png`), fullPage: true })
      }
      await assertTextContrast(page)
      await page.getByRole('button').press('Enter')
      await assertFits(page)
      await assertTextContrast(page)
      await page.getByRole('textbox', { name: 'Reported by', exact: true }).fill('Another reporter')
      await assertFits(page)
      await assertTextContrast(page)
      expect(errors).toEqual([])
      if (process.env.FORMY_BROWSER_SCREENSHOT_DIR) {
        await page.screenshot({ path: resolve(process.env.FORMY_BROWSER_SCREENSHOT_DIR, `remembered-field-${width}-${rtl ? 'rtl' : 'ltr'}-${dark ? 'dark' : 'light'}-${zoom}x.png`), fullPage: true })
      }
    } finally { await page.close() }
  })
})

describe.skipIf(compileOnly)('remembering a single choice is explicit and readable', () => {
  it.each([
    { width: 320, rtl: true, dark: false },
    { width: 390, rtl: true, dark: true },
    { width: 1280, rtl: false, dark: false },
  ])('saves a picked option and preselects it next time at $width px, RTL=$rtl, dark=$dark', async ({ width, rtl, dark }) => {
    const copy = (rtl ? he : en).forms.remembered_field.choice
    const { page, errors } = await fixture(width, rtl, dark, 1, 'choice')
    try {
      const save = page.getByRole('button', { name: copy.save_aria.replace('{field}', 'Reported by') })
      expect(await save.isDisabled()).toBe(true)
      expect(await page.getByTestId('remembered-field-control').textContent()).toContain(copy.help_listed_only)
      await page.getByRole('radio', { name: 'דנה לוי' }).check()
      expect(await page.evaluate(() => localStorage.length)).toBe(0)
      expect(await save.textContent()).toBe(copy.save)
      await assertFits(page)
      await assertTextContrast(page)
      if (process.env.FORMY_BROWSER_SCREENSHOT_DIR) {
        await page.screenshot({ path: resolve(process.env.FORMY_BROWSER_SCREENSHOT_DIR, `remembered-choice-initial-${width}-${rtl ? 'rtl' : 'ltr'}-${dark ? 'dark' : 'light'}.png`), fullPage: true })
      }
      await save.press('Enter')
      expect(await page.evaluate(() => localStorage.length)).toBe(1)
      expect(await page.getByText(copy.current_saved).evaluate(node => node === document.activeElement)).toBe(true)
      await assertFits(page)
      await assertTextContrast(page)

      await page.reload()
      await page.addScriptTag({ content: bundle })
      await expect.poll(() => page.getByRole('radio', { name: 'דנה לוי' }).isChecked()).toBe(true)
      await page.getByRole('radio', { name: 'Yossi Cohen' }).check()
      expect(await page.getByRole('button').allTextContents()).toEqual([copy.update, copy.forget])
      await assertFits(page)
      await assertTextContrast(page)
      if (process.env.FORMY_BROWSER_SCREENSHOT_DIR) {
        await page.screenshot({ path: resolve(process.env.FORMY_BROWSER_SCREENSHOT_DIR, `remembered-choice-changed-${width}-${rtl ? 'rtl' : 'ltr'}-${dark ? 'dark' : 'light'}.png`), fullPage: true })
      }
      await page.evaluate(() => { (globalThis as unknown as { memoryFixture: { form: Record<string, string> } }).memoryFixture.form.reporter = 'Someone else' })
      expect(await page.getByRole('button').first().isDisabled()).toBe(true)
      expect(errors).toEqual([])
    } finally { await page.close() }
  })
})
