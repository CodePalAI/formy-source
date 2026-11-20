import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { chromium, firefox, webkit, type Browser, type Page } from '@playwright/test'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { compileScript, compileStyle, parse } from '@vue/compiler-sfc'
import { build } from 'esbuild'
import postcss from 'postcss'
import tailwind from '@tailwindcss/postcss'

const clientRoot = resolve(__dirname, '../..')
const engine = [chromium, firefox, webkit].find(candidate =>
  candidate.name() === (process.env.FORM_LOGO_BROWSER || 'chromium'),
)
if (!engine) throw new Error('Unknown FORM_LOGO_BROWSER')

type SurfaceOptions = {
  viewport?: number
  container?: number
  height?: number
  questionHeight?: number
  media?: 'background' | 'left-small' | 'right-small' | 'left-split' | 'right-split'
  view?: 'question' | 'password' | 'alerts' | 'success'
  logo?: boolean
  cover?: boolean
  transparent?: boolean
  direction?: 'rtl' | 'ltr'
  fontSize?: number
  brokenLogo?: boolean
  reducedMotion?: boolean
}

let browser: Browser
let bundle: string
let css: string
let pageErrors: string[] = []

beforeAll(async () => {
  const componentCss: string[] = []
  const result = await build({
    stdin: {
      resolveDir: clientRoot,
      contents: `
        import { createApp, h, ref, reactive, shallowRef, computed, nextTick } from 'vue'
        import OpenFormFocused from './components/open/forms/OpenFormFocused.vue'
        let app
        const image = (width, height) => 'data:image/svg+xml,' + encodeURIComponent(
          '<svg xmlns="http://www.w3.org/2000/svg" width="' + width + '" height="' + height
          + '"><rect width="100%" height="100%" fill="#d88c23"/></svg>'
        )
        window.renderFocusedLogoFixture = async (options) => {
          app?.unmount()
          const state = reactive({ currentPage: 0, isSubmitted: options.view === 'success' })
          const fields = [0, 1].map(index => ({
            id: 'question-' + index, type: 'text', height: options.questionHeight ?? 260,
            image: options.media ? { layout: options.media, url: image(600, 400) } : null,
          }))
          const manager = {
            config: ref({
              logo_picture: options.logo === false ? null
                : options.brokenLogo ? 'https://fixtures.invalid/missing-logo.png' : image(541, 177),
              cover_picture: options.cover ? image(1600, 400) : null,
              presentation_style: 'focused', properties: fields,
              is_password_protected: options.view === 'password',
              color: '#1d4ed8', border_radius: 'small', size: 'md',
              no_branding: true, auto_focus: false,
              transparent_background: !!options.transparent,
              settings: { navigation_arrows: false },
              translations: { focused_next_button_text: 'Next' },
              submit_button_text: 'Submit',
            }),
            state,
            mode: ref('live'),
            strategy: ref({ display: { showBranding: false } }),
            structure: shallowRef({
              getPageFields: index => [fields[index]],
              pageCount: ref(2),
              isLastPage: computed(() => state.currentPage === 1),
            }),
            nextPage: () => { state.currentPage++; return Promise.resolve(true) },
          }
          window.setFocusedLogo = async (enabled) => {
            manager.config.value.logo_picture = enabled ? image(541, 177) : null
            await nextTick()
          }
          const slots = {
            'after-submit': () => h('p', { 'data-testid': 'exclusive-view' }, 'Thank you'),
          }
          if (options.view === 'password') slots.password = () => h('div', { 'data-testid': 'exclusive-view' }, [
            h('label', { for: 'password' }, 'Password'),
            h('input', { id: 'password', type: 'password', class: 'block h-11 w-full border' }),
          ])
          if (options.view === 'alerts') slots.alerts = () =>
            h('p', { 'data-testid': 'exclusive-view', role: 'status' }, 'This form is closed')
          app = createApp({
            setup: () => () => h(OpenFormFocused, {
              formManager: manager, scrollPage: false, class: 'flex flex-col grow',
              onSubmit: () => { state.isSubmitted = true },
            }, slots),
          })
          app.config.globalProperties.$t = key => key
          app.component('UButton', {
            props: ['type', 'disabled', 'color', 'size', 'icon', 'loading'],
            setup: (props, { slots }) => () => h('button', {
              type: props.type || 'button', disabled: props.disabled,
            }, slots.default?.()),
          })
          app.mount('#app')
          await nextTick()
        }
      `,
    },
    bundle: true,
    write: false,
    format: 'iife',
    alias: { '~': clientRoot },
    define: {
      'process.env.NODE_ENV': '"production"',
      'import.meta.client': 'true',
      'import.meta.server': 'false',
      __VUE_OPTIONS_API__: 'true',
      __VUE_PROD_DEVTOOLS__: 'false',
      __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: 'false',
    },
    plugins: [{
      name: 'real-focused-renderer-and-layouts',
      setup(builder) {
        // Keep the real form script, card, transition, buttons and media layouts.
        // Only network/app boundaries and variable-height field contents are doubles.
        builder.onResolve({ filter: /(?:BlockRenderer|BlockMediaLayout|OpenFormCaptchaBlock|CaptchaWrapper|PoweredBy|FormBrandingFooter)\.vue$/ }, args => ({
          path: args.path, namespace: 'logo-double',
        }))
        builder.onResolve({ filter: /useFormImagePreloader\.js$/ }, args => ({
          path: args.path, namespace: 'logo-preloader',
        }))
        builder.onResolve({ filter: /useIsIframe$/ }, args => ({
          path: args.path, namespace: 'logo-iframe',
        }))
        builder.onLoad({ filter: /.*/, namespace: 'logo-preloader' }, () => ({
          contents: 'export const useFormImagePreloader = () => ({})',
        }))
        builder.onLoad({ filter: /.*/, namespace: 'logo-iframe' }, () => ({
          contents: "import { ref } from 'vue'; export const useIsIframe = () => ref(false)",
          resolveDir: clientRoot,
        }))
        builder.onLoad({ filter: /.*/, namespace: 'logo-double' }, ({ path }) => ({
          contents: path.endsWith('/BlockRenderer.vue') ? `
            import { h } from 'vue'
            export default {
              props: ['block'],
              setup: props => () => h('div', { 'data-testid': 'question', 'data-step': props.block.id }, [
                h('label', { for: props.block.id }, 'Your response'),
                h('textarea', {
                  id: props.block.id, class: 'block w-full border',
                  style: { height: props.block.height + 'px' },
                }),
              ]),
            }
          ` : path.endsWith('/BlockMediaLayout.vue') ? `
            import { h } from 'vue'
            export default {
              props: ['image', 'imgClass', 'alt'],
              setup: props => () => h('img', {
                src: props.image?.url, alt: props.alt || '',
                class: props.imgClass || 'w-full h-full object-cover',
              }),
            }
          ` : "export default { render: () => null }",
          resolveDir: clientRoot,
        }))
        builder.onLoad({ filter: /\.vue$/ }, ({ path }) => {
          const { descriptor } = parse(readFileSync(path, 'utf8'), { filename: path })
          const id = `data-v-${createHash('sha256').update(path).digest('hex').slice(0, 8)}`
          const component = compileScript(descriptor, { id, inlineTemplate: true, genDefaultAs: 'Component' })
          // Stand in for Nuxt's auto-imports. A name the real component
          // imports itself is skipped, so this only fills the gaps.
          const imports = [
            'computed', 'ref', 'shallowRef', 'watch', 'watchEffect',
            'onMounted', 'onBeforeUnmount', 'onUnmounted',
            'nextTick', 'toValue', 'useSlots', 'inject', 'provide',
            'defineAsyncComponent',
          ].filter(name => !component.imports?.[name])
          for (const style of descriptor.styles) {
            const result = compileStyle({ id, source: style.content, filename: path, scoped: style.scoped })
            if (result.errors.length) throw new Error(result.errors.join('\n'))
            componentCss.push(result.code)
          }
          return {
            contents: `
              import { ${imports.join(', ')} } from 'vue'
              const useI18n = () => ({ t: key => key })
              const useFeatureFlag = () => false
              ${component.content}
              ${descriptor.styles.some(style => style.scoped) ? `Component.__scopeId = '${id}'` : ''}
              export default Component
            `,
            resolveDir: dirname(path),
          }
        })
      },
    }],
  })
  bundle = result.outputFiles[0].text
  const stylesheet = resolve(clientRoot, 'css/app.css')
  css = (await postcss([tailwind({ base: clientRoot })])
    .process(readFileSync(stylesheet, 'utf8'), { from: stylesheet })).css + componentCss.join('\n')
  browser = await engine.launch()
}, 120_000)

afterAll(async () => {
  await browser?.close()
})

afterEach(() => {
  expect(pageErrors).toEqual([])
})

declare global {
  interface Window {
    renderFocusedLogoFixture: (options: SurfaceOptions) => Promise<void>
    setFocusedLogo: (enabled: boolean) => Promise<void>
  }
}

async function openForm(options: SurfaceOptions = {}) {
  const viewport = options.viewport ?? 1280
  const height = options.height ?? 320
  const page = await browser.newPage({
    viewport: { width: viewport, height },
    reducedMotion: options.reducedMotion ? 'reduce' : 'no-preference',
  })
  expect(pageErrors).toEqual([])
  pageErrors = []
  page.on('pageerror', error => pageErrors.push(error.message))
  await page.route('**/*', route => route.abort())
  await page.setContent(`<!doctype html><html dir="${options.direction ?? 'rtl'}" style="font-size:${options.fontSize ?? 16}px">
    <head><meta name="viewport" content="width=device-width, initial-scale=1"><style>${css}</style></head>
    <body><div class="flex flex-col" style="width:${options.container ? `${options.container}px` : '100%'};min-height:${height}px">
      <div class="w-full mx-auto flex flex-col grow h-full">
        <div id="app" class="open-complete-form flex flex-col min-h-full w-full grow min-h-0"></div>
      </div>
    </div></body></html>`)
  await page.addScriptTag({ content: bundle })
  await page.evaluate(options => window.renderFocusedLogoFixture(options), options)
  if (options.logo !== false && !options.brokenLogo) {
    await page.getByAltText('forms.logo_alt', { exact: true }).evaluate((image: HTMLImageElement) => image.decode())
  }
  return page
}

async function expectBelowLogo(page: Page, selector = '[data-testid="question"]') {
  await expect.poll(() => page.evaluate(selector => {
    const logo = document.querySelector<HTMLImageElement>('img[alt="forms.logo_alt"]')!
    const content = document.querySelector(selector)!
    return content.getBoundingClientRect().top - logo.getBoundingClientRect().bottom
  }, selector)).toBeGreaterThanOrEqual(16)
}

describe(`${engine.name()} focused logo in the complete layout`, () => {
  it.each([1280, 390, 320])('does not cover a tall question in a short %ipx viewport', async (viewport) => {
    const page = await openForm({ viewport })
    try {
      await expectBelowLogo(page)
      await page.getByLabel('Your response').fill('An answer')
    } finally { await page.close() }
  })

  it.each(['background', 'left-small', 'right-small', 'left-split', 'right-split'] as const)(
    'keeps %s questions clear of the centered logo',
    async (media) => {
      for (const viewport of [1280, 390]) {
        const page = await openForm({ media, viewport, questionHeight: 420 })
        try { await expectBelowLogo(page) } finally { await page.close() }
      }
    },
  )

  it.each(['password', 'alerts', 'success'] as const)('keeps the %s view below the logo', async (view) => {
    const page = await openForm({ view, height: 180 })
    try { await expectBelowLogo(page, '[data-testid="exclusive-view"]') } finally { await page.close() }
  })

  it.each([false, true])('reserves no logo header when there is no logo (cover: %s)', async (cover) => {
    const page = await openForm({ logo: false, cover })
    try {
      expect(await page.getByAltText('forms.logo_alt', { exact: true }).count()).toBe(0)
      const question = await page.getByTestId('question').boundingBox()
      expect(question!.y).toBeLessThan(80)
    } finally { await page.close() }
  })

  it('keeps enlarged-text, transparent forms readable beneath the logo', async () => {
    const page = await openForm({ viewport: 390, fontSize: 24, transparent: true, cover: true })
    try { await expectBelowLogo(page) } finally { await page.close() }
  })

  it('keeps the form usable when the logo image cannot load', async () => {
    const page = await openForm({ viewport: 390, brokenLogo: true })
    try {
      await expectBelowLogo(page)
      await page.getByLabel('Your response').fill('Still able to answer')
      expect(await page.getByLabel('Your response').inputValue()).toBe('Still able to answer')
    } finally { await page.close() }
  })

  it('keeps answers when the author removes and restores the preview logo', async () => {
    const page = await openForm({ viewport: 390 })
    try {
      await page.getByLabel('Your response').fill('Keep this answer')
      await page.evaluate(() => window.setFocusedLogo(false))
      expect(await page.getByAltText('forms.logo_alt', { exact: true }).count()).toBe(0)
      expect(await page.getByLabel('Your response').inputValue()).toBe('Keep this answer')
      await page.evaluate(() => window.setFocusedLogo(true))
      await page.getByAltText('forms.logo_alt', { exact: true }).evaluate((image: HTMLImageElement) => image.decode())
      await expectBelowLogo(page)
      expect(await page.getByLabel('Your response').inputValue()).toBe('Keep this answer')
    } finally { await page.close() }
  })

  it('re-centers on resize without losing the answer', async () => {
    const page = await openForm({ height: 640, questionHeight: 80 })
    try {
      await page.getByLabel('Your response').fill('Keep this answer')
      for (const width of [390, 320, 1280]) {
        await page.setViewportSize({ width, height: 640 })
        await expectBelowLogo(page)
        const offset = await page.getByAltText('forms.logo_alt', { exact: true }).evaluate(image => {
          const logo = image.getBoundingClientRect()
          const form = image.closest('form')!.getBoundingClientRect()
          return (logo.left + logo.right - form.left - form.right) / 2
        })
        expect(Math.abs(offset)).toBeLessThan(0.5)
        expect(await page.getByLabel('Your response').inputValue()).toBe('Keep this answer')
      }
    } finally { await page.close() }
  })

  it.each(['left-split', 'right-split'] as const)('does not add page scrolling to a short %s question', async (media) => {
    for (const logo of [true, false]) {
      const page = await openForm({ media, logo, height: 800, questionHeight: 80 })
      try {
        if (logo) await expectBelowLogo(page)
        expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBeLessThanOrEqual(800)
      } finally { await page.close() }
    }
  })

  it('keeps split content reachable when enlarged text makes the header taller than the viewport', async () => {
    const page = await openForm({ media: 'left-split', height: 180, fontSize: 32 })
    try {
      await expectBelowLogo(page)
      const question = page.getByLabel('Your response')
      await question.fill('An answer in a small window')
      expect(await question.inputValue()).toBe('An answer in a small window')
      expect((await question.boundingBox())!.height).toBeGreaterThan(0)
    } finally { await page.close() }
  })

  it.each([false, true])('preserves keyboard entry, next, and submit (reduced motion: %s)', async (reducedMotion) => {
    const page = await openForm({ viewport: 390, height: 640, questionHeight: 120, reducedMotion })
    try {
      await page.keyboard.press('Tab')
      expect(await page.getByLabel('Your response').evaluate(element => element === document.activeElement)).toBe(true)
      await page.keyboard.type('First answer')
      await page.getByRole('button', { name: 'Next', exact: true }).click()
      await page.waitForFunction(() => document.querySelectorAll('[data-testid="question"]').length === 1
        && document.querySelector('[data-testid="question"]')?.getAttribute('data-step') === 'question-1')
      await expectBelowLogo(page)
      await page.getByLabel('Your response').fill('Second answer')
      await page.getByRole('button', { name: 'Submit', exact: true }).click()
      await page.getByText('Thank you', { exact: true }).waitFor()
    } finally { await page.close() }
  })
})
