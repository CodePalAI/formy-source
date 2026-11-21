import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { chromium, firefox, webkit, type Browser, type Page } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { readFileSync } from 'node:fs'
import { basename, dirname, resolve } from 'node:path'
import { compileScript, parse } from '@vue/compiler-sfc'
import { build } from 'esbuild'
import postcss from 'postcss'
import tailwind from '@tailwindcss/postcss'

const clientRoot = resolve(__dirname, '../..')
let browser: Browser
let fixturePage: Page
let bundle: string
let styles: string

beforeAll(async () => {
  // Exercise the real components, Nuxt UI controls and Reka focus management.
  // Only routing, analytics, billing badges and decorative icons are fixtures.
  const result = await build({
    stdin: {
      resolveDir: clientRoot,
      contents: `
        import * as Vue from 'vue'
        import BaseSidebar from './components/layouts/BaseSidebar.vue'
        import FormSidebar from './components/layouts/FormSidebar.vue'
        import NavigationList from './components/global/NavigationList.vue'
        import SegmentedControl from './components/global/SegmentedControl.vue'
        import UModal from '@nuxt/ui/components/Modal.vue'
        import UPopover from '@nuxt/ui/components/Popover.vue'
        import UButton from '@nuxt/ui/components/Button.vue'
        import { defineShortcuts } from '@nuxt/ui/composables/defineShortcuts.js'
        import { useAppDirection } from './composables/useAppDirection.js'
        import he from './i18n/lang/he.json'
        import en from './i18n/lang/en.json'
        const { createApp, h, ref, reactive } = Vue
        const locale = ref(document.documentElement.lang)
        const messages = locale.value === 'he' ? he : en
        const t = key => key.split('.').reduce((value, part) => value?.[part], messages) || key
        const fixtureErrors = []
        const route = reactive({ name: 'home', fullPath: '/home', query: {} })
        Object.assign(globalThis, Vue, {
          fixtureErrors, defineShortcuts, useAppDirection,
          useI18n: () => ({ locale, t }),
          useRuntimeConfig: () => ({ public: { defaultDirection: document.documentElement.dir } }),
          useRoute: () => route,
          useCurrentWorkspace: () => ({ current: ref({ id: 1 }) }),
          useFeatureFlagRef: () => ref(true),
          useSupport: () => ({ open: () => {} }),
          preloadRouteComponents: () => Promise.resolve(),
        })
        window.navigationEvents = []
        window.headerMounts = 0
        window.formSubmissions = 0
        const sidebar = ref(null)
        const showSidebar = ref(true)
        const detailsOpen = ref(false)
        const selection = ref(false)
        const options = ref([
          { value: false, label: 'First' },
          { value: 'disabled', label: 'Disabled', disabled: true },
          { value: true, label: 'Third' },
          { value: 7, icon: 'i-heroicons-eye', srLabel: 'Last' },
        ])
        const navigationLoading = ref(false)
        window.changeSelection = value => { selection.value = value }
        window.changeOptions = value => { options.value = value }
        window.readSelection = () => selection.value
        window.hideSidebar = () => { showSidebar.value = false }
        window.setNavigationLoading = value => { navigationLoading.value = value }
        const items = [
          { label: 'Forms', to: '/forms', active: true, kbd: ['N'] },
          { label: 'Details', onClick: () => { detailsOpen.value = true } },
          { label: 'External', href: 'https://example.invalid/navigation-test', target: '_blank', kbd: ['E'] },
          { label: 'Disabled action', disabled: true, kbd: ['D'], onClick: () => window.navigationEvents.push('disabled') },
          { label: 'Loading action', loading: true, kbd: ['L'], onClick: () => window.navigationEvents.push('loading') },
        ]
        const Header = {
          setup() {
            window.headerMounts++
            const draft = ref('')
            return () => h('div', { class: 'flex min-w-0 items-center gap-1' }, [
              h('label', { class: 'min-w-0' }, [
                h('span', { class: 'sr-only' }, 'Header draft'),
                h('input', { id: 'header-draft', class: 'w-20 border', value: draft.value,
                  onInput: event => { draft.value = event.target.value } }),
              ]),
              h(UPopover, { content: { 'aria-label': 'Workspace switcher' } }, {
                default: () => h('button', { type: 'button', id: 'workspace-trigger' }, 'Workspace'),
                content: () => h('button', { type: 'button', id: 'workspace-choice' }, 'Workspace choice'),
              }),
            ])
          },
        }
        const onItemClick = item => {
          window.navigationEvents.push('click:' + item.label)
          if (sidebar.value) sidebar.value.isMobileMenuOpen = false
        }
        const navigation = () => h(NavigationList, {
          items, loading: navigationLoading.value, trackingEnabled: false, onItemClick,
        })
        const mode = document.documentElement.dataset.mode
        const app = createApp({
          setup: () => () => [
            mode === 'sidebar' && showSidebar.value ? h(BaseSidebar, {
              ref: sidebar, navigationId: 'primary-navigation',
            }, {
              header: () => h(Header),
              navigation,
              footer: () => h('button', { type: 'button', id: 'sidebar-last' }, 'Last sidebar control'),
            }) : null,
            mode === 'form-sidebar' ? h(FormSidebar, {
              form: { id: 42, slug: 'fixture', title: 'Form title' },
            }) : null,
            h('main', { id: 'main', class: mode === 'sidebar' || mode === 'form-sidebar' ? 'p-4 sm:ms-64' : 'p-4' }, [
              h('h1', 'Navigation accessibility fixture'),
              h('button', { type: 'button', id: 'before', tabindex: 0 }, 'Before'),
              mode === 'segmented' ? h('form', {
                onSubmit: event => { event.preventDefault(); window.formSubmissions++ },
              }, [
                h(SegmentedControl, { options: options.value, modelValue: selection.value,
                  ariaLabel: 'Display mode', 'onUpdate:modelValue': value => { selection.value = value } }),
              ]) : null,
              mode === 'navigation' ? navigation() : null,
              h('button', { type: 'button', id: 'after', tabindex: 0 }, 'After'),
              mode === 'sidebar' || mode === 'form-sidebar' ? h('section', {
                id: 'background-panel', role: 'tabpanel', tabindex: 0, 'aria-label': 'Background results',
              }, [
                h('p', { role: 'status', 'aria-live': 'polite' }, 'Three forms'),
              ]) : null,
            ]),
            h(UModal, { open: detailsOpen.value, 'onUpdate:open': value => { detailsOpen.value = value },
              title: 'Details dialog', description: 'A synthetic draft', transition: false,
              close: { 'aria-label': 'Close details' },
            }, { body: () => h('label', [
              'Details draft', h('input', { id: 'details-draft' }),
            ]) }),
          ],
        })
        app.config.globalProperties.$t = t
        app.config.errorHandler = error => fixtureErrors.push(error.message)
        app.component('UButton', UButton)
        app.component('UModal', UModal)
        app.component('UIcon', { render: () => h('span', { 'aria-hidden': 'true' }) })
        app.component('UKbd', { props: ['value'], setup: props => () => h('kbd', props.value) })
        app.component('USkeleton', { render: () => h('div', { 'data-testid': 'navigation-skeleton' }) })
        app.component('NuxtLink', {
          props: ['to', 'custom', 'target', 'rel'],
          setup: (props, { slots }) => () => {
            const href = typeof props.to === 'object' ? '/' + props.to.name : props.to
            return slots.default?.({
              href, target: props.target, rel: props.rel,
              route: { path: href, query: {} }, isExternal: /^https:/.test(href),
              isActive: false, isExactActive: false,
              navigate: event => {
                if (event.defaultPrevented) return
                event.preventDefault()
                window.navigationEvents.push('navigate:' + href)
              },
            })
          },
        })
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
      name: 'navigation-accessibility-fixture',
      setup(builder) {
        builder.onResolve({ filter: /(?:TrackClick|ProTag)\.vue$/ }, ({ path }) => ({
          path: basename(path), namespace: 'presentation',
        }))
        builder.onResolve({ filter: /\/(?:Icon|Avatar)\.vue$/ }, ({ path }) => ({
          path: basename(path), namespace: 'presentation',
        }))
        builder.onLoad({ filter: /.*/, namespace: 'presentation' }, ({ path }) => ({
          contents: path === 'TrackClick.vue'
            ? 'export default { setup: (_, { slots }) => () => slots.default?.() }'
            : "import { h } from 'vue'; export default { render: () => h('span', { 'aria-hidden': 'true' }) }",
          resolveDir: clientRoot,
        }))
        builder.onResolve({ filter: /^#build\/ui\// }, ({ path }) => ({
          path: resolve(clientRoot, 'node_modules/@nuxt/ui/.nuxt/ui', path.split('/').at(-1) + '.ts'),
        }))
        builder.onResolve({ filter: /^#imports$/ }, () => ({ path: 'imports', namespace: 'nuxt' }))
        builder.onResolve({ filter: /^#build\/app\.config$/ }, () => ({ path: 'config', namespace: 'nuxt' }))
        builder.onLoad({ filter: /.*/, namespace: 'nuxt' }, ({ path }) => ({
          contents: path === 'imports'
            ? `import config from './app.config.ts';
               export const useAppConfig = () => config;
               export const useRoute = () => ({ query: {} });
               export const useState = (_key, init) => ({ value: init?.() });
               export const useNuxtApp = () => ({ isHydrating: false, payload: {} });`
            : `import config from './app.config.ts'; export default { ...config, ui: { tv: {}, ...config.ui } };`,
          resolveDir: clientRoot,
        }))
        builder.onLoad({ filter: /\/app\.config\.ts$/ }, ({ path }) => ({
          contents: 'const defineAppConfig = value => value;\n' + readFileSync(path, 'utf8'),
          loader: 'ts',
          resolveDir: dirname(path),
        }))
        builder.onResolve({ filter: /^~\// }, ({ path, kind }) => builder.resolve(
          resolve(clientRoot, path.slice(2)), { resolveDir: clientRoot, kind },
        ))
        builder.onLoad({ filter: /\.vue$/ }, ({ path }) => {
          const { descriptor } = parse(readFileSync(path, 'utf8'), { filename: path })
          const script = compileScript(descriptor, {
            id: 'navigation-' + basename(path, '.vue'), inlineTemplate: true, genDefaultAs: 'Component',
          })
          return { contents: script.content + '\nexport default Component', resolveDir: dirname(path) }
        })
      },
    }],
  })
  bundle = result.outputFiles[0].text
  const cssPath = resolve(clientRoot, 'css/app.css')
  styles = (await postcss([tailwind({ base: clientRoot })])
    .process(readFileSync(cssPath, 'utf8'), { from: cssPath })).css
  styles += ':root { --ui-bg: #fff; --ui-bg-elevated: #fff; --ui-text-highlighted: #15151c; }'
  const engine = process.env.NAVIGATION_A11Y_BROWSER || 'chromium'
  const browserType = engine === 'chromium' ? chromium : engine === 'firefox' ? firefox : engine === 'webkit' ? webkit : null
  if (!browserType) throw new Error(`Unsupported navigation browser: ${engine}`)
  browser = await browserType.launch()
  const context = await browser.newContext({ reducedMotion: 'reduce' })
  context.setDefaultTimeout(10_000)
  context.setDefaultNavigationTimeout(15_000)
  await context.route('**/*', route => {
    if (route.request().resourceType() !== 'document') return route.abort()
    return route.fulfill({
      contentType: 'text/html; charset=utf-8',
      body: '<!doctype html><html><head><title>External fixture</title></head><body>External fixture</body></html>',
    })
  })
  fixturePage = await context.newPage()
}, 120_000)

afterAll(async () => { await browser?.close() })

async function fixture(mode: string, width = 390, language = 'he') {
  const page = fixturePage
  // A fresh document resets Vue and all listeners without another OS WebProcess.
  await page.goto('about:blank')
  await page.setViewportSize({ width, height: 800 })
  const errors: string[] = []
  page.removeAllListeners('pageerror')
  page.on('pageerror', error => errors.push(error.message))
  await page.setContent(`<!doctype html><html lang="${language}" dir="${language === 'he' ? 'rtl' : 'ltr'}" data-mode="${mode}">
    <head><meta charset="utf-8"><title>Navigation fixture</title><style>${styles}</style></head>
    <body><div id="app"></div></body></html>`)
  await page.addScriptTag({ content: bundle })
  await page.locator('#after').waitFor().catch(async error => {
    const fixtureErrors = await page.evaluate(() => Reflect.get(window, 'fixtureErrors'))
    throw new Error(`${error.message}\n${JSON.stringify({ errors, fixtureErrors })}`)
  })
  expect(errors).toEqual([])
  expect(await page.evaluate(() => Reflect.get(window, 'fixtureErrors'))).toEqual([])
  return page
}

async function resetFixture(page: Page) {
  const errors = await page.evaluate(() => Reflect.get(window, 'fixtureErrors'))
  await page.goto('about:blank')
  await Promise.all(page.context().pages().filter(candidate => candidate !== page).map(popup => popup.close()))
  expect(errors).toEqual([])
}

async function focused(page: Page, selector: string) {
  await page.waitForFunction(selector => document.querySelector(selector) === document.activeElement, selector).catch(async error => {
    const state = await page.evaluate(selector => ({
      active: document.activeElement?.outerHTML.slice(0, 900),
      expected: document.querySelector(selector)?.outerHTML,
      errors: Reflect.get(window, 'fixtureErrors'),
    }), selector)
    throw new Error(`${error.message}\n${JSON.stringify(state)}`)
  })
}

/**
 * Selection follows arrow-key focus in a radio group only while the key is
 * still down: Reka checks the newly focused item from a `setTimeout(0)` and
 * gives up if a `keyup` beat the timer. `press()` defaults to `delay: 0`, which
 * releases the key in the same input burst that moved focus, so the timer loses
 * that race on Chromium and focus moves without selection. No keyboard, and no
 * hand, emits a press that short; hold the key for a human beat instead. This
 * only simulates the physical duration of the press, so every assertion about
 * what the control does still stands.
 */
const KEY_HOLD = 50

async function arrow(page: Page, key: string) {
  await page.keyboard.press(key, { delay: KEY_HOLD })
}

/**
 * A bare `waitForFunction` on the model reports only "timed out", which cannot
 * distinguish the ways a roving radio group fails: the key never reached the
 * group, it moved the wrong way, or it landed on the disabled item and the
 * control correctly refused to select it. Each leaves a different DOM, so dump
 * that DOM instead of the timeout alone.
 */
async function selection(page: Page, expected: unknown) {
  await page.waitForFunction(
    expected => Object.is(Reflect.get(window, 'readSelection')(), expected.value),
    { value: expected },
  ).catch(async error => {
    const state = await page.evaluate(() => ({
      selection: String(Reflect.get(window, 'readSelection')()),
      active: document.activeElement?.outerHTML.slice(0, 300),
      radios: [...document.querySelectorAll('[role="radio"]')].map(radio => ({
        name: radio.textContent?.trim(),
        checked: radio.getAttribute('aria-checked'),
        disabled: radio.hasAttribute('disabled'),
        focused: radio === document.activeElement,
      })),
      dir: document.querySelector('[role="radiogroup"]')?.getAttribute('dir'),
      errors: Reflect.get(window, 'fixtureErrors'),
    }))
    throw new Error(`${error.message}\nexpected ${String(expected)}, got ${JSON.stringify(state)}`)
  })
}

async function semanticAudit(page: Page) {
  const result = await new AxeBuilder({ page }).withRules([
    'aria-allowed-attr', 'aria-required-attr', 'aria-valid-attr-value',
    'aria-required-children', 'aria-roles', 'button-name', 'link-name',
  ]).analyze()
  expect(result.violations).toEqual([])
  // Reka deliberately unmounts a closed popover's target. Review that one
  // incomplete result explicitly; its open relationship is tested below.
  for (const resultToReview of result.incomplete) {
    expect(resultToReview.id).toBe('aria-valid-attr-value')
    for (const node of resultToReview.nodes) {
      expect(node.target).toEqual(['#workspace-trigger'])
      expect(await page.locator('#workspace-trigger').getAttribute('aria-expanded')).toBe('false')
      const controls = await page.locator('#workspace-trigger').getAttribute('aria-controls')
      expect(await page.locator(`[id="${controls}"]`).count()).toBe(0)
    }
  }
}

describe('responsive sidebar keyboard behavior', () => {
  it.each([320, 390])('contains focus only in the fullscreen menu at %ipx and preserves mounted drafts', async width => {
    const page = await fixture('sidebar', width)
    try {
      await page.locator('#header-draft').fill('Unsubmitted draft')
      const toggle = page.locator('button[aria-controls="primary-navigation"]')
      expect(await toggle.getAttribute('aria-expanded')).toBe('false')
      expect(await page.locator('#primary-navigation').isVisible()).toBe(false)
      await toggle.focus()
      await page.keyboard.press('Enter')
      const dialog = page.getByRole('dialog', { name: 'ניווט ראשי', exact: true })
      await dialog.waitFor()
      await focused(page, 'button[aria-controls="primary-navigation"]')
      expect(await toggle.getAttribute('aria-expanded')).toBe('true')
      expect(await page.getByRole('navigation', { name: 'ניווט ראשי', exact: true }).count()).toBe(1)
      expect(await dialog.locator('aside').evaluate(element => !!element.closest('[aria-hidden="true"], [inert]'))).toBe(false)
      expect(await page.getByRole('main').count()).toBe(0)
      expect(await page.getByRole('tabpanel').count()).toBe(0)
      expect(await page.locator('#main').evaluate(element => element.inert)).toBe(true)
      expect(await page.locator('body').evaluate(element => getComputedStyle(element).overflow)).toBe('hidden')
      await page.locator('#before').evaluate(element => (element as HTMLElement).focus())
      await focused(page, 'button[aria-controls="primary-navigation"]')
      await page.locator('#sidebar-last').focus()
      await page.keyboard.press('Tab')
      await focused(page, '#header-draft')
      await page.keyboard.press('Shift+Tab')
      await focused(page, '#sidebar-last')
      await semanticAudit(page)
      await page.keyboard.press('Escape')
      await focused(page, 'button[aria-controls="primary-navigation"]')
      expect(await toggle.getAttribute('aria-expanded')).toBe('false')
      expect(await page.getByRole('dialog').count()).toBe(0)
      expect(await page.locator('#header-draft').inputValue()).toBe('Unsubmitted draft')
      expect(await page.evaluate(() => Reflect.get(window, 'headerMounts'))).toBe(1)
      await page.keyboard.press('Tab')
      await focused(page, '#before')
      expect(await page.locator('#main').evaluate(element => !!element.closest('[aria-hidden="true"]'))).toBe(false)
      expect(await page.locator('#main').evaluate(element => element.inert)).toBe(false)
      expect(await page.locator('body').evaluate(element => getComputedStyle(element).overflow)).not.toBe('hidden')
      await toggle.click()
      await page.keyboard.press('Escape')
      await focused(page, 'button[aria-controls="primary-navigation"]')
    } finally {
      await resetFixture(page)
    }
  })

  it('keeps nested popovers usable and hands focus to an action dialog without stealing it back', async () => {
    const page = await fixture('sidebar')
    try {
      await page.locator('button[aria-controls="primary-navigation"]').click()
      await page.locator('#workspace-trigger').click()
      const controls = await page.locator('#workspace-trigger').getAttribute('aria-controls')
      expect(await page.locator(`[id="${controls}"]`).getAttribute('role')).toBe('dialog')
      await page.locator('#workspace-choice').focus()
      await page.keyboard.press('Escape')
      await focused(page, '#workspace-trigger')
      expect(await page.locator('button[aria-controls="primary-navigation"]').getAttribute('aria-expanded')).toBe('true')
      await page.getByRole('button', { name: 'Details', exact: true }).click()
      const details = page.getByRole('dialog', { name: 'Details dialog' })
      await details.waitFor()
      await page.locator('#details-draft').fill('Keep this action draft')
      await focused(page, '#details-draft')
      expect(await page.locator('button[aria-controls="primary-navigation"]').getAttribute('aria-expanded')).toBe('false')
      expect(await page.getByRole('dialog').count()).toBe(1)
      expect(await page.locator('body').evaluate(element => getComputedStyle(element).overflow)).toBe('hidden')
    } finally {
      await resetFixture(page)
    }
  })

  it('releases modality on desktop resize and on unmount', async () => {
    const page = await fixture('sidebar')
    try {
      const toggle = page.locator('button[aria-controls="primary-navigation"]')
      await toggle.click()
      await page.setViewportSize({ width: 1280, height: 800 })
      await page.waitForFunction(() => !document.querySelector('[role="dialog"]'))
      expect(await page.locator('#primary-navigation').isVisible()).toBe(true)
      expect(await page.locator('#main').evaluate(element => !!element.closest('[aria-hidden="true"]'))).toBe(false)
      expect(await page.locator('#main').evaluate(element => element.inert)).toBe(false)
      await page.locator('#sidebar-last').focus()
      await page.keyboard.press('Tab')
      await focused(page, '#before')
      await page.setViewportSize({ width: 390, height: 800 })
      await toggle.click()
      await page.getByRole('dialog').waitFor()
      await page.evaluate(() => Reflect.get(window, 'hideSidebar')())
      await page.waitForFunction(() => !document.querySelector('[role="dialog"]'))
      expect(await page.locator('body').evaluate(element => getComputedStyle(element).overflow)).not.toBe('hidden')
      expect(await page.locator('#main').evaluate(element => !!element.closest('[aria-hidden="true"]'))).toBe(false)
      expect(await page.locator('#main').evaluate(element => element.inert)).toBe(false)
    } finally {
      await resetFixture(page)
    }
  })

  it('closes the form-specific mobile navigation after a native link activation', async () => {
    const page = await fixture('form-sidebar')
    try {
      await page.locator('button[aria-controls="form-navigation"]').click()
      await page.getByRole('link', { name: 'הטפסים שלי', exact: true }).click()
      await page.waitForFunction(() => !document.querySelector('[role="dialog"]'))
      expect(await page.locator('button[aria-controls="form-navigation"]').getAttribute('aria-expanded')).toBe('false')
      expect(await page.evaluate(() => Reflect.get(window, 'navigationEvents'))).toEqual(['navigate:/home'])
    } finally {
      await resetFixture(page)
    }
  })

  it('restores pre-existing background isolation instead of unlocking another owner', async () => {
    const page = await fixture('sidebar')
    try {
      await page.locator('#main').evaluate(element => {
        element.inert = true
        element.setAttribute('aria-hidden', 'false')
      })
      await page.locator('button[aria-controls="primary-navigation"]').click()
      await page.getByRole('dialog').waitFor()
      expect(await page.locator('#main').getAttribute('aria-hidden')).toBe('true')
      await page.keyboard.press('Escape')
      await page.waitForFunction(() => !document.querySelector('[role="dialog"]'))
      expect(await page.locator('#main').evaluate(element => element.inert)).toBe(true)
      expect(await page.locator('#main').getAttribute('aria-hidden')).toBe('false')
    } finally {
      await resetFixture(page)
    }
  })
})

describe('segmented single-choice controls', () => {
  it.each(['he', 'en'])('moves DOM focus and selection in %s while skipping disabled items and wrapping', async language => {
    const page = await fixture('segmented', 390, language)
    try {
      const first = page.getByRole('radio', { name: 'First', exact: true })
      const third = page.getByRole('radio', { name: 'Third', exact: true })
      const last = page.getByRole('radio', { name: 'Last', exact: true })
      await page.locator('#before').focus()
      await page.keyboard.press('Tab')
      await focused(page, '[role="radio"][aria-checked="true"]')
      expect(await first.getAttribute('aria-checked')).toBe('true')
      await last.hover()
      const forward = language === 'he' ? 'ArrowLeft' : 'ArrowRight'
      const back = language === 'he' ? 'ArrowRight' : 'ArrowLeft'
      await arrow(page, forward)
      await selection(page, true)
      expect(await third.evaluate(element => element === document.activeElement)).toBe(true)
      await arrow(page, forward)
      await selection(page, 7)
      expect(await last.evaluate(element => element === document.activeElement)).toBe(true)
      await arrow(page, forward)
      await selection(page, false)
      await arrow(page, back)
      await selection(page, 7)
      await page.keyboard.press('Home')
      expect(await first.evaluate(element => element === document.activeElement)).toBe(true)
      await page.keyboard.press('Space')
      await selection(page, false)
      await page.keyboard.press('End')
      expect(await last.evaluate(element => element === document.activeElement)).toBe(true)
      await page.keyboard.press('Enter')
      await selection(page, 7)
      await page.keyboard.press('Tab')
      await focused(page, '#after')
      expect(await page.evaluate(() => Reflect.get(window, 'formSubmissions'))).toBe(0)
      await semanticAudit(page)
    } finally {
      await resetFixture(page)
    }
  })

  it.each([null, 'disabled'])('stays keyboard reachable with an unavailable selection (%s)', async value => {
    const page = await fixture('segmented')
    try {
      await page.evaluate(value => Reflect.get(window, 'changeSelection')(value), value)
      await page.locator('#before').focus()
      await page.keyboard.press('Tab')
      expect(await page.getByRole('radio', { name: 'First', exact: true }).evaluate(element => element === document.activeElement)).toBe(true)
      await page.keyboard.press('Space')
      await selection(page, false)
      await page.evaluate(() => Reflect.get(window, 'changeOptions')([
        { value: false, label: 'Only disabled option', disabled: true },
      ]))
      await page.locator('#before').focus()
      await page.keyboard.press('Tab')
      await focused(page, '#after')
      await page.evaluate(() => Reflect.get(window, 'changeOptions')([
        { value: false, label: 'Enabled again' },
      ]))
      await page.locator('#before').focus()
      await page.keyboard.press('Tab')
      expect(await page.getByRole('radio', { name: 'Enabled again' }).evaluate(element => element === document.activeElement)).toBe(true)
      await page.evaluate(() => Reflect.get(window, 'changeOptions')([]))
      await page.locator('#before').focus()
      await page.keyboard.press('Tab')
      await focused(page, '#after')
    } finally {
      await resetFixture(page)
    }
  })
})

describe('navigation semantics and character shortcuts', () => {
  it('only activates shortcuts from focused navigation and respects unavailable items', async () => {
    const page = await fixture('navigation', 1280)
    try {
      const forms = page.getByRole('link', { name: 'Forms', exact: true })
      expect(await forms.getAttribute('aria-current')).toBe('page')
      expect(await forms.getAttribute('aria-keyshortcuts')).toBe('N')
      expect(await page.getByRole('button', { name: 'Details', exact: true }).getAttribute('type')).toBe('button')
      await page.locator('#before').focus()
      await page.keyboard.press('n')
      expect(await page.evaluate(() => Reflect.get(window, 'navigationEvents'))).toEqual([])
      await forms.focus()
      await page.keyboard.press('n')
      expect(await page.evaluate(() => Reflect.get(window, 'navigationEvents'))).toEqual(['click:Forms', 'navigate:/forms'])
      await page.keyboard.press('d')
      await page.keyboard.press('l')
      expect(await page.evaluate(() => Reflect.get(window, 'navigationEvents'))).toHaveLength(2)
      await page.evaluate(() => Reflect.get(window, 'setNavigationLoading')(true))
      await page.getByTestId('navigation-skeleton').first().waitFor({ state: 'attached' })
      await page.keyboard.press('n')
      expect(await page.evaluate(() => Reflect.get(window, 'navigationEvents'))).toHaveLength(2)
    } finally {
      await resetFixture(page)
    }
  })

  it('opens an external destination once through its native anchor', async () => {
    const page = await fixture('navigation', 1280)
    try {
      const popups: Page[] = []
      page.on('popup', popup => popups.push(popup))
      const popupPromise = page.waitForEvent('popup', { timeout: 90_000 })
      await page.getByRole('link', { name: 'External', exact: true }).click()
      const popup = await popupPromise
      await popup.waitForLoadState()
      expect(popups).toHaveLength(1)
      expect(await page.evaluate(() => Reflect.get(window, 'navigationEvents'))).toEqual(['click:External'])
    } finally {
      await resetFixture(page)
    }
  })
})
