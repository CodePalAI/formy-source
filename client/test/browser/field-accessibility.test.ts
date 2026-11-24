import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { chromium, firefox, webkit, type Browser, type BrowserContext, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { basename, dirname, resolve } from 'node:path'
import { compileScript, compileTemplate, parse } from '@vue/compiler-sfc'
import { build } from 'esbuild'
import postcss from 'postcss'
import tailwind from '@tailwindcss/postcss'
import colors from 'tailwindcss/colors'
import { contrastRatio, relativeLuminance } from '../../lib/forms/readable-text.js'

const clientRoot = resolve(__dirname, '../..')
let browser: Browser
let context: BrowserContext
let bundle: string
let styles: string
const browserName = process.env.PLAYWRIGHT_BROWSER || 'chromium'

beforeAll(async () => {
  const result = await build({
    stdin: {
      resolveDir: clientRoot,
      contents: `
        import * as Vue from 'vue'
        import InputWrapper from './components/forms/core/components/InputWrapper.vue'
        import InputHelp from './components/forms/core/components/InputHelp.vue'
        import InputLabel from './components/forms/core/components/InputLabel.vue'
        import HasError from './components/forms/core/validation/HasError.vue'
        import TextInput from './components/forms/core/TextInput.vue'
        import TextAreaInput from './components/forms/core/TextAreaInput.vue'
        import CheckboxInput from './components/forms/core/CheckboxInput.vue'
        import ToggleSwitchInput from './components/forms/core/ToggleSwitchInput.vue'
        import ScaleInput from './components/forms/core/ScaleInput.vue'
        import RatingInput from './components/forms/heavy/RatingInput.vue'
        import OptionSelectorInput from './components/forms/core/OptionSelectorInput.vue'
        import FocusedSelectorInput from './components/forms/core/FocusedSelectorInput.vue'
        import MaskInput from './components/forms/heavy/MaskInput.vue'
        import SignatureInput from './components/forms/heavy/SignatureInput.vue'
        import CaptchaInput from './components/forms/heavy/components/CaptchaInput.vue'
        import USwitch from '@nuxt/ui/components/Switch.vue'
        import { useInputMask } from './composables/useInputMask.js'
        import Errors from './composables/lib/vForm/Errors.js'
        import he from './i18n/lang/he.json'
        import en from './i18n/lang/en.json'
        const { createApp, h, ref, reactive } = Vue
        const params = new URLSearchParams(location.search)
        const language = document.documentElement.lang
        const messages = language === 'he' ? he : en
        const t = (key, params = {}) => {
          const value = key.split('.').reduce((value, part) => value?.[part], messages) || key
          return typeof value === 'string'
            ? value.replace(/\\{(\\w+)\\}/g, (_, name) => params[name] ?? '')
            : key
        }
        Object.assign(globalThis, Vue, {
          fixtureErrors: [],
          useInputMask,
          useI18n: () => ({ t, locale: ref(language) }),
          useRuntimeConfig: () => ({ public: { defaultDirection: document.documentElement.dir } }),
        })
        const components = { InputWrapper, InputHelp, InputLabel, HasError, USwitch }
        const app = createApp({
          setup() {
            const form = reactive({ text: '', notes: '', terms: false, updates: false, masked: '', signature: null, errors: new Errors() })
            const changes = reactive([])
            const selection = ref(null)
            Object.assign(globalThis, { fixtureForm: form, fixtureChanges: changes, fixtureSelection: selection })
            const kind = params.get('kind')
            const disabled = params.get('disabled') === 'true'
            const props = { form, disabled }
            return () => h('main', [
              h('h1', 'Field accessibility fixture'),
              kind === 'help' ? [
                h(TextInput, { ...props, name: 'text', id: 'text', label: 'שם מלא', hideFieldName: true }, { help: () => h('p', 'הקלידו את השם המלא') }),
                h(TextInput, { ...props, name: 'plain', label: 'שדה נוסף', help: 'הסבר נוסף' }),
                h(CheckboxInput, { ...props, name: 'terms', label: 'אישור תנאים', help: 'קראו את התנאים לפני אישור', required: true }),
                h(ToggleSwitchInput, { ...props, name: 'updates', label: 'עדכונים', help: 'אפשר לשנות בחירה בהמשך', helpPosition: 'above_input', required: true,
                  'onUpdate:modelValue': value => changes.push(value) }),
              ] : null,
              kind === 'radios' ? [
                h(ScaleInput, { name: 'scale', label: 'רמת שביעות רצון', modelValue: 3, minScale: 1, maxScale: 5, disabled }),
                h(RatingInput, { name: 'rating', label: 'דירוג השירות', modelValue: 3, disabled }),
              ] : null,
              kind === 'options' ? h(OptionSelectorInput, {
                name: 'options', label: 'סגנון', modelValue: selection.value, disabled,
                'onUpdate:modelValue': value => { selection.value = value },
                options: [
                  { name: 'a', label: 'ראשון' }, { name: 'b', label: 'לא זמין', disabled: true },
                  { name: 'c', label: 'שלישי' }, { name: 'd', label: 'רביעי' },
                ],
              }) : null,
              kind === 'focused' ? h(FocusedSelectorInput, {
                name: 'focused', label: 'בחירה', modelValue: selection.value, multiple: true, disabled,
                'onUpdate:modelValue': value => { selection.value = value },
                options: [
                  { value: 'a', name: 'לא זמין ראשון', disabled: true }, { value: 'b', name: 'שני' },
                  { value: 'c', name: 'לא זמין שלישי', disabled: true }, { value: 'd', name: 'רביעי' },
                ],
              }) : null,
              kind === 'text' ? [
                h(TextInput, { ...props, name: 'text', label: 'שם', placeholder: 'שם מלא' }),
                h(TextAreaInput, { ...props, name: 'notes', label: 'הערות', placeholder: 'מידע נוסף' }),
                h(MaskInput, { ...props, name: 'masked', label: 'מספר זהות', mask: '999999999', required: true }),
              ] : null,
              kind === 'signature' ? h(SignatureInput, { ...props, name: 'signature', label: 'חתימת העובד', help: 'אפשר לצרף קובץ קיים', required: true }) : null,
              kind === 'captcha' ? h(CaptchaInput, { provider: params.get('provider'), form, siteKey: 'fixture-key', language }) : null,
              h('input', { type: 'text', id: 'after', 'aria-label': 'אחרי השדה' }),
            ])
          },
        })
        for (const [name, component] of Object.entries(components)) app.component(name, component)
        app.component('VTransition', { setup: (_, { slots }) => () => slots.default?.() })
        app.component('UTooltip', { setup: (_, { slots }) => () => h('div', slots.default?.()) })
        app.component('Icon', { setup: () => () => h('span', { 'aria-hidden': 'true' }) })
        app.component('Loader', { setup: () => () => h('span', { 'aria-hidden': 'true' }) })
        app.config.globalProperties.$t = t
        app.config.errorHandler = error => fixtureErrors.push(error.message)
        app.mount('#app')
      `,
    },
    bundle: true,
    write: false,
    format: 'iife',
    define: {
      'process.env.NODE_ENV': '"production"',
      'import.meta.client': 'true',
      'import.meta.server': 'false',
      __VUE_OPTIONS_API__: 'true',
      __VUE_PROD_DEVTOOLS__: 'false',
      __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: 'false',
    },
    plugins: [{
      name: 'field-fixture',
      setup(builder) {
        builder.onResolve({ filter: /^#build\/ui\/switch$/ }, () => ({
          path: resolve(clientRoot, 'node_modules/@nuxt/ui/.nuxt/ui/switch.ts'),
        }))
        builder.onResolve({ filter: /^#imports$/ }, () => ({ path: 'imports', namespace: 'fixture' }))
        builder.onResolve({ filter: /^#build\/app\.config$/ }, () => ({ path: 'config', namespace: 'fixture' }))
        builder.onResolve({ filter: /^vue-i18n$/ }, () => ({ path: 'i18n', namespace: 'fixture' }))
        builder.onResolve({ filter: /file-uploads\.js$/ }, () => ({ path: 'uploads', namespace: 'fixture' }))
        builder.onResolve({ filter: /(BlockMediaLayout|SignerIdentityVerification)\.vue$/ }, () => ({ path: 'unrendered', namespace: 'fixture' }))
        builder.onLoad({ filter: /.*/, namespace: 'fixture' }, ({ path }) => ({
          resolveDir: clientRoot,
          contents: path === 'imports' ? 'export const useAppConfig = () => ({ ui: { icons: {} } })'
            : path === 'config' ? 'export default { ui: { tv: {} } }'
              : path === 'i18n' ? 'export const useI18n = () => globalThis.useI18n()'
                : path === 'uploads' ? 'export const storeFile = () => Promise.reject(new Error("fixture upload failed"))'
                  : 'export default { render: () => null }',
        }))
        builder.onResolve({ filter: /^~\// }, ({ path, kind }) =>
          builder.resolve(resolve(clientRoot, path.slice(2)), { resolveDir: clientRoot, kind }),
        )
        builder.onLoad({ filter: /\.vue$/ }, ({ path }) => {
          const { descriptor } = parse(readFileSync(path, 'utf8'), { filename: path })
          const id = `field-${basename(path, '.vue')}`
          const script = compileScript(descriptor, { id, genDefaultAs: 'Component' })
          const template = compileTemplate({
            source: descriptor.template!.content, filename: path, id,
            compilerOptions: { bindingMetadata: script.bindings },
          })
          if (template.errors.length) throw new Error(template.errors.join('\n'))
          const declaredImports = new Set([
            ...(script.scriptAst || []), ...(script.scriptSetupAst || []),
          ].filter(node => node.type === 'ImportDeclaration').flatMap(node =>
            node.type === 'ImportDeclaration' ? node.specifiers.map(specifier => specifier.local.name) : [],
          ))
          const imports = [
            'computed', 'ref', 'watch', 'inject', 'unref', 'useId', 'useSlots',
            'nextTick', 'onMounted', 'onBeforeUnmount',
          ].filter(name => !declaredImports.has(name) && !script.bindings?.[name])
          return {
            contents: `import { ${imports.join(', ')} } from 'vue'\n${script.content}\n${template.code}\nComponent.render = render\nexport default Component`,
            resolveDir: dirname(path),
          }
        })
      },
    }],
  })
  bundle = result.outputFiles[0].text
  const cssPath = resolve(clientRoot, 'css/app.css')
  styles = (await postcss([tailwind({ base: clientRoot })]).process(
    readFileSync(cssPath, 'utf8'), { from: cssPath },
  )).css
  // Mirrors ui.colors.neutral in app.config: Nuxt normally injects these at boot.
  styles += `:root{${Object.entries(colors.neutral).map(([tone, color]) => `--ui-color-neutral-${tone}:${color}`).join(';')}}`
  styles += 'body{background:var(--color-white);color:var(--color-neutral-800)}main{max-width:40rem;margin:auto;padding:1rem}.dark body{background:var(--color-notion-dark);color:var(--color-neutral-50)}'
  const engines = { chromium, firefox, webkit }
  const engine = engines[browserName as keyof typeof engines]
  if (!engine) throw new Error(`Unsupported PLAYWRIGHT_BROWSER: ${browserName}`)
  browser = await engine.launch()
  context = await browser.newContext({ reducedMotion: 'reduce' })
}, 120_000)

afterAll(async () => { await browser?.close() })

async function fixture(kind: string, options: Record<string, string> = {}) {
  const page = await context.newPage()
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  await page.route('**/*', route => {
    const url = new URL(route.request().url())
    if (url.pathname.endsWith('/api.js') && options.provider) {
      const callback = url.searchParams.get('onload')
      return route.fulfill({
        contentType: 'application/javascript',
        body: `window.${options.provider === 'hcaptcha' ? 'hcaptcha' : 'grecaptcha'} = {
          render: (element, callbacks) => { window.captchaCallbacks = callbacks; return 1 },
          reset: () => {}, remove: () => {}
        }; ${callback ? `window[${JSON.stringify(callback)}]()` : ''}`,
      })
    }
    if (url.hostname !== 'field.test') return route.abort()
    const language = options.language || 'he'
    return route.fulfill({
      contentType: 'text/html; charset=utf-8',
      body: `<!doctype html><html lang="${language}" dir="${language === 'he' ? 'rtl' : 'ltr'}" class="${options.dark === 'true' ? 'dark' : ''}">
        <head><meta charset="utf-8"><title>Field fixture</title><style>${styles}</style></head>
        <body><div id="app"></div><script>${bundle}</script></body></html>`,
    })
  })
  await page.goto(`https://field.test/?${new URLSearchParams({ kind, ...options })}`)
  await page.locator('#after').waitFor()
  expect(errors).toEqual([])
  expect(await page.evaluate(() => Reflect.get(window, 'fixtureErrors'))).toEqual([])
  return page
}

async function expectFocus(page: Page, selector: string) {
  expect(await page.locator(selector).evaluate(node => node === document.activeElement)).toBe(true)
}

describe('field instructions and native semantics', () => {
  it('connects hidden labels, custom help and checkbox/switch help to the live controls', async () => {
    const page = await fixture('help')
    try {
      expect(await page.getByLabel('שם מלא').count()).toBe(1)
      for (const [id, help] of [
        ['text', 'הקלידו את השם המלא'],
        ['terms', 'קראו את התנאים לפני אישור'],
        ['updates', 'אפשר לשנות בחירה בהמשך'],
      ]) {
        expect(await page.locator(`#${id}`).getAttribute('aria-describedby')).toContain(`${id}-help`)
        expect(await page.locator(`[id="${id}-help"]`).count()).toBe(1)
        expect(await page.locator(`[id="${id}-help"]`).innerText()).toContain(help)
      }
      await page.evaluate(() => Reflect.get(window, 'fixtureForm').errors.set('terms', 'יש לאשר את התנאים'))
      expect(await page.locator('#terms').getAttribute('aria-invalid')).toBe('true')
      expect(await page.locator('#terms').getAttribute('aria-describedby')).toContain('terms-error')
      expect(await page.locator('#terms-error').innerText()).toContain('יש לאשר')
    } finally { await page.close() }
  })

  it('lets the real Nuxt/Reka switch toggle once per key and exposes required state', async () => {
    const page = await fixture('help')
    try {
      const toggle = page.locator('#updates')
      expect(await toggle.getAttribute('aria-required')).toBe('true')
      await toggle.focus()
      await page.keyboard.press('Enter')
      expect(await toggle.getAttribute('aria-checked')).toBe('true')
      await page.keyboard.press('Space')
      expect(await toggle.getAttribute('aria-checked')).toBe('false')
      expect(await page.evaluate(() => Reflect.get(window, 'fixtureChanges'))).toEqual([true, false])
    } finally { await page.close() }
  })

  it('keeps masked text fields natively required', async () => {
    const page = await fixture('text')
    try {
      expect(await page.locator('#masked').evaluate((node: HTMLInputElement) => node.required)).toBe(true)
      expect(await page.locator('#masked').evaluate((node: HTMLInputElement) => node.validity.valueMissing)).toBe(true)
      await page.locator('#masked').fill('123')
      expect(await page.locator('#masked').evaluate((node: HTMLInputElement) => node.validity.valueMissing)).toBe(false)
      await page.locator('#masked').fill('')
      expect(await page.locator('#masked').evaluate((node: HTMLInputElement) => node.validity.valueMissing)).toBe(true)
    } finally { await page.close() }
  })

  it.each(['false', 'true'])('renders readable helper text (dark=%s)', async (dark) => {
    const page = await fixture('help', { dark })
    try {
      for (const id of ['plain', 'terms', 'updates']) {
        expect(await page.locator(`#${id}-help small`).count()).toBe(1)
        const ratio = await page.locator(`#${id}-help small`).evaluate(node => {
          const canvas = document.createElement('canvas')
          const context = canvas.getContext('2d')!
          const luminance = (color: string) => {
            context.fillStyle = color
            context.fillRect(0, 0, 1, 1)
            const [r, g, b] = [...context.getImageData(0, 0, 1, 1).data].slice(0, 3).map(channel => {
              const value = channel / 255
              return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
            })
            return 0.2126 * r + 0.7152 * g + 0.0722 * b
          }
          const foreground = luminance(getComputedStyle(node).color)
          const background = luminance(getComputedStyle(document.body).backgroundColor)
          return (Math.max(foreground, background) + 0.05) / (Math.min(foreground, background) + 0.05)
        })
        expect(ratio, `${id} helper`).toBeGreaterThanOrEqual(4.5)
      }
    } finally { await page.close() }
  })

  // WebKit returns the input's own color for ::placeholder, not its painted color.
  it.skipIf(browserName === 'webkit').each(['false', 'true'])('renders readable placeholder defaults (dark=%s)', async (dark) => {
    const page = await fixture('text', { dark })
    try {
      for (const id of ['text', 'notes', 'masked']) {
        const colors = await page.locator(`#${id}`).evaluate(node => {
          const canvas = document.createElement('canvas')
          const context = canvas.getContext('2d')!
          const hex = (color: string) => {
            context.clearRect(0, 0, 1, 1)
            context.fillStyle = color
            context.fillRect(0, 0, 1, 1)
            return '#' + [...context.getImageData(0, 0, 1, 1).data].slice(0, 3).map(channel => channel.toString(16).padStart(2, '0')).join('')
          }
          return {
            foreground: hex(getComputedStyle(node, '::placeholder').color),
            background: hex(getComputedStyle(node).backgroundColor),
            rawPlaceholder: getComputedStyle(node, '::placeholder').color,
            webkitPlaceholder: getComputedStyle(node, '::-webkit-input-placeholder').color,
            inputColor: getComputedStyle(node).color,
            classes: node.className,
          }
        })
        expect(contrastRatio(relativeLuminance(colors.foreground), relativeLuminance(colors.background)), `${id}: ${JSON.stringify(colors)}`).toBeGreaterThanOrEqual(4.5)
      }
    } finally { await page.close() }
  })
})

describe('direction-aware composite field navigation', () => {
  it.each(['he', 'en'])('moves scales and ratings visually in %s without changing selection until activation', async (language) => {
    const page = await fixture('radios', { language })
    try {
      for (const id of ['scale', 'rating']) {
        const radios = page.locator(`#${id} [role="radio"]`)
        await radios.nth(2).focus()
        await page.keyboard.press(language === 'he' ? 'ArrowLeft' : 'ArrowRight')
        await expectFocus(page, `#${id} [role="radio"]:nth-child(4)`)
        expect(await radios.nth(2).getAttribute('aria-checked')).toBe('true')
        await page.keyboard.press('Home')
        await expectFocus(page, `#${id} [role="radio"]:first-child`)
        await page.keyboard.press('End')
        await expectFocus(page, `#${id} [role="radio"]:last-child`)
        await page.keyboard.press('Space')
        expect(await radios.last().getAttribute('aria-checked')).toBe('true')
      }
    } finally { await page.close() }
  })

  it('announces disabled scales and ratings without leaving dead tab stops', async () => {
    const page = await fixture('radios', { disabled: 'true' })
    try {
      expect(await page.locator('[role="radio"][tabindex="0"]').count()).toBe(0)
      expect(await page.locator('[role="radio"][aria-disabled="true"]').count()).toBe(10)
    } finally { await page.close() }
  })

  it('keeps option activation on keyboard focus despite pointer hover, and supports RTL/Home/End', async () => {
    const page = await fixture('options')
    try {
      const choices = page.locator('#options [role="option"]')
      await choices.first().focus()
      await choices.last().hover()
      await page.keyboard.press('Enter')
      expect(await choices.first().getAttribute('aria-selected')).toBe('true')
      await page.keyboard.press('ArrowLeft')
      await expectFocus(page, '#options [role="option"]:is(button[aria-label="שלישי"])')
      await page.keyboard.press('End')
      await expectFocus(page, '#options button[aria-label="רביעי"]')
      await page.keyboard.press('Home')
      await expectFocus(page, '#options button[aria-label="ראשון"]')
      await page.keyboard.press('ArrowRight')
      await expectFocus(page, '#options button[aria-label="רביעי"]')
      await page.keyboard.press('Tab')
      await expectFocus(page, '#after')
    } finally { await page.close() }
  })

  it('skips disabled focused choices and supports Home/End, wrapping, selection and Tab exit', async () => {
    const page = await fixture('focused')
    try {
      const choices = page.locator('#focused [role="option"]')
      await page.locator('#focused').focus()
      await page.keyboard.press('ArrowDown')
      expect(await choices.nth(1).evaluate(node => node === document.activeElement)).toBe(true)
      await page.keyboard.press('ArrowDown')
      expect(await choices.nth(3).evaluate(node => node === document.activeElement)).toBe(true)
      await page.keyboard.press('ArrowDown')
      expect(await choices.nth(1).evaluate(node => node === document.activeElement)).toBe(true)
      await page.keyboard.press('End')
      expect(await choices.nth(3).evaluate(node => node === document.activeElement)).toBe(true)
      await page.keyboard.press('Home')
      await page.keyboard.press('Space')
      expect(await choices.nth(1).getAttribute('aria-selected')).toBe('true')
      await page.keyboard.press('Tab')
      await expectFocus(page, '#after')
    } finally { await page.close() }
  })
})

describe('signature and CAPTCHA recovery', () => {
  it('keeps read-only signature actions disabled and out of the tab order', async () => {
    const page = await fixture('signature', { disabled: 'true' })
    try {
      const actions = page.getByRole('button')
      expect(await actions.count()).toBe(2)
      expect(await actions.nth(0).isDisabled()).toBe(true)
      expect(await actions.nth(1).isDisabled()).toBe(true)
      await page.keyboard.press('Tab')
      await expectFocus(page, '#after')
    } finally { await page.close() }
  })

  it('connects signature errors to the keyboard-operated upload alternative', async () => {
    const page = await fixture('signature')
    try {
      await page.evaluate(() => Reflect.get(window, 'fixtureForm').errors.set('signature', 'נדרשת חתימה'))
      const upload = page.getByRole('button', { name: /חתימת העובד.*העל/ })
      expect(await upload.count()).toBe(1)
      expect(await upload.getAttribute('aria-describedby')).toContain('signature-error')
      // Assert what makes a browser open its picker, a click on the field's file
      // input during a user gesture, rather than waiting for Playwright's
      // `filechooser` interception, which one fast key press can outrun on CI.
      await page.evaluate(() => {
        const inputs = document.querySelectorAll('input[type="file"]')
        if (inputs.length !== 1) throw new Error(`expected one file input, found ${inputs.length}`)
        const requests: boolean[] = []
        Reflect.set(window, 'pickerRequests', requests)
        inputs[0].addEventListener('click', (event) => {
          requests.push(navigator.userActivation.isActive)
          event.preventDefault()
        })
      })
      await upload.focus()
      await page.keyboard.press('Enter', { delay: 50 })
      await page.waitForFunction(() => Reflect.get(window, 'pickerRequests').length > 0)
      expect(await page.evaluate(() => Reflect.get(window, 'pickerRequests'))).toEqual([true])
      await expectFocus(page, `button[aria-label="${await upload.getAttribute('aria-label')}"]`)
    } finally { await page.close() }
  })

  it.each(['recaptcha', 'hcaptcha'])('announces %s expiration and provider errors without bypassing verification', async (provider) => {
    const page = await fixture('captcha', { provider })
    try {
      await page.waitForFunction(() => Boolean(Reflect.get(window, 'captchaCallbacks')))
      expect(await page.getByRole('status').count()).toBe(1)
      await page.evaluate(() => Reflect.get(window, 'captchaCallbacks')['expired-callback']())
      expect(await page.getByRole('status').innerText()).not.toBe('')
      await page.evaluate(() => Reflect.get(window, 'captchaCallbacks')['error-callback']())
      expect(await page.getByRole('button', { name: /נסו שוב/ }).count()).toBe(1)
      expect(await page.evaluate(provider => Reflect.get(window, 'fixtureForm')[provider === 'recaptcha' ? 'g-recaptcha-response' : 'h-captcha-response'], provider)).toBeNull()
    } finally { await page.close() }
  })
})
