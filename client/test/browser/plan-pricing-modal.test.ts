import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { chromium, type Browser } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { basename, dirname, resolve } from 'node:path'
import { compileScript, parse } from '@vue/compiler-sfc'
import { build } from 'esbuild'
import postcss from 'postcss'
import tailwind from '@tailwindcss/postcss'

const clientRoot = resolve(__dirname, '../..')
const modalPath = resolve(clientRoot, 'node_modules/@nuxt/ui/dist/runtime/components/Modal.vue')
let browser: Browser
let bundle: string
let styles: string

beforeAll(async () => {
  const result = await build({
    stdin: {
      resolveDir: clientRoot,
      contents: `
        import { computed, createApp, defineAsyncComponent, h, markRaw, reactive, ref } from 'vue'
        import { useAppModals } from './composables/useAppModals.js'
        import { FALLBACK_PLAN_MATRIX } from './lib/billing/plan-matrix.js'
        import he from './i18n/lang/he.json'
        import en from './i18n/lang/en.json'
        const language = document.documentElement.lang
        const messages = language === 'he' ? he : en
        const t = (key, params = {}) => {
          const value = key.split('.').reduce((node, part) => node?.[part], messages)
          if (typeof value !== 'string') throw new Error('Missing translation: ' + key)
          return value.replace(/\\{(\\w+)\\}/g, (_, name) => params[name])
        }
        const entries = reactive([])
        const fixtureErrors = []
        window.fixtureErrors = fixtureErrors
        const route = reactive({ query: {}, params: {}, hash: '/', path: '/' })
        const router = { replace: ({ query }) => { route.query = query; return Promise.resolve() } }
        const workspace = ref({ id: 1, plan_tier: 'free', ...FALLBACK_PLAN_MATRIX.tiers.free })
        const overlay = {
          create(component) {
            // esbuild's dynamic fixture namespaces lack Vue's expected ES-module marker.
            const pane = defineAsyncComponent(() => component.__asyncLoader().then(loaded => loaded.default || loaded))
            const entry = reactive({ component: markRaw(pane), open: false, props: {} })
            entries.push(entry)
            return {
              open(props) { entry.props = props; entry.open = true; return Promise.resolve() },
              close() { entry.open = false },
            }
          },
        }
        Object.assign(globalThis, {
          computed,
          useI18n: () => ({ t, locale: ref(language) }),
          useNuxtApp: () => ({ $i18n: { t } }),
          useCurrentWorkspace: () => ({ current: workspace }),
          useFeatureFlag: () => true,
          useIsAuthenticated: () => ({ isAuthenticated: ref(true) }),
          useOverlay: () => overlay,
          useRoute: () => route,
          useRouter: () => router,
          useAlert: () => ({ warning: () => {} }),
        })
        const app = createApp({
          setup() {
            const modals = useAppModals()
            globalThis.useAppModals = () => modals
            return () => h('main', [
              h('button', { onClick: () => modals.openUserSettings('profile') }, 'Open user settings'),
              h('button', { onClick: () => modals.openWorkspaceSettings('custom-code') }, 'Open workspace settings'),
              ...entries.map((entry, index) => h(entry.component, {
                ...entry.props, key: index, open: entry.open,
                onClose: () => { entry.open = false; entry.props.onClose?.() },
              })),
            ])
          },
        })
        app.component('UTooltip', { setup: (_, { slots }) => () => h('span', slots.default?.()) })
        app.config.errorHandler = error => fixtureErrors.push(error.message)
        app.mount('#app')
      `,
    },
    bundle: true,
    write: false,
    format: 'iife',
    plugins: [{
      name: 'pricing-modal-components',
      setup(builder) {
        builder.onResolve({ filter: /components\/(users|workspaces)\/settings\/Modal\.vue$/ }, ({ path }) => ({
          path: path.includes('/users/') ? 'user' : 'workspace', namespace: 'settings-fixture',
        }))
        builder.onLoad({ filter: /.*/, namespace: 'settings-fixture' }, ({ path }) => ({
          resolveDir: clientRoot,
          contents: `
            import { h, ref } from 'vue'
            import UModal from ${JSON.stringify(modalPath)}
            import PlanFeatureGate from './components/app/PlanFeatureGate.vue'
            import ProTag from './components/app/ProTag.vue'
            const SettingsPane = {
              setup() {
                const draft = ref('')
                return () => h('div', { class: 'space-y-4' }, [
                  h('label', ['Draft', h('input', {
                    value: draft.value, onInput: event => draft.value = event.target.value,
                  })]),
                  h('h3', ['CSS', h(ProTag, { feature: 'custom_css', interactive: false })]),
                  h(PlanFeatureGate, { feature: 'custom_css', label: 'CSS', 'data-testid': 'feature' }, {
                    default: () => h('textarea', { 'aria-label': 'CSS', value: 'body { color: blue }' }),
                  }),
                ])
              },
            }
            export default {
              props: ['open', 'activeTab'], emits: ['close'],
              setup(props, { emit }) {
                return () => h(UModal, {
                  open: props.open, title: '${path} settings', transition: false, close: false,
                  'onUpdate:open': open => { if (!open) emit('close') },
                }, { body: () => props.open && h(SettingsPane) })
              },
            }
          `,
        }))
        builder.onResolve({ filter: /components\/pages\/pricing\/SubscriptionModal\.vue$/ }, () => ({
          path: 'pricing', namespace: 'pricing-fixture',
        }))
        builder.onLoad({ filter: /.*/, namespace: 'pricing-fixture' }, () => ({
          resolveDir: clientRoot,
          contents: `
            import { h } from 'vue'
            import UModal from ${JSON.stringify(modalPath)}
            export default {
              props: ['open'], emits: ['close'],
              setup(props, { emit }) {
                return () => h(UModal, {
                  open: props.open, title: 'Pricing', transition: false, close: false,
                  'onUpdate:open': open => { if (!open) emit('close') },
                }, { body: () => h('button', { onClick: () => emit('close') }, 'Close pricing') })
              },
            }
          `,
        }))
        builder.onResolve({ filter: /^#build\/ui\/modal$/ }, () => ({
          path: resolve(clientRoot, 'node_modules/@nuxt/ui/.nuxt/ui/modal.ts'),
        }))
        builder.onResolve({ filter: /^#imports$/ }, () => ({ path: 'imports', namespace: 'nuxt-fixture' }))
        builder.onResolve({ filter: /^#build\/app\.config$/ }, () => ({ path: 'config', namespace: 'nuxt-fixture' }))
        builder.onResolve({ filter: /^\.\/Button\.vue$/ }, () => ({ path: 'button', namespace: 'nuxt-fixture' }))
        builder.onResolve({ filter: /TrackClick\.vue$/ }, () => ({ path: 'tracking', namespace: 'nuxt-fixture' }))
        builder.onLoad({ filter: /.*/, namespace: 'nuxt-fixture' }, ({ path }) => ({
          contents: path === 'imports'
            ? 'export const useAppConfig = () => ({ ui: { icons: {} } })'
            : path === 'config'
              ? 'export default { ui: { tv: {} } }'
              : "export default { render() { return this.$slots.default?.() } }",
        }))
        builder.onResolve({ filter: /^~\// }, ({ path, kind }) => builder.resolve(
          resolve(clientRoot, path.slice(2)), { resolveDir: clientRoot, kind },
        ))
        builder.onLoad({ filter: /\.vue$/ }, ({ path }) => {
          const { descriptor } = parse(readFileSync(path, 'utf8'), { filename: path })
          const script = compileScript(descriptor, {
            id: 'pricing-' + basename(path, '.vue'), inlineTemplate: true, genDefaultAs: 'Component',
          })
          return { contents: `${script.content}\nexport default Component`, resolveDir: dirname(path) }
        })
      },
    }],
    define: {
      'process.env.NODE_ENV': '"production"',
      'import.meta.server': 'false',
      'import.meta.client': 'true',
      __VUE_OPTIONS_API__: 'true',
      __VUE_PROD_DEVTOOLS__: 'false',
      __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: 'false',
    },
  })
  bundle = result.outputFiles[0].text
  const cssPath = resolve(clientRoot, 'css/app.css')
  styles = (await postcss([tailwind({ base: clientRoot })])
    .process(readFileSync(cssPath, 'utf8'), { from: cssPath })).css
  browser = await chromium.launch()
}, 120_000)

afterAll(async () => { await browser?.close() })

describe('pricing over settings in real Nuxt UI dialogs', () => {
  it.each(['user', 'workspace'])('returns to the %s draft and activation point after dismissal', async kind => {
    for (const language of ['en', 'he']) {
      const page = await browser.newPage({ viewport: { width: 390, height: 800 } })
      try {
        await page.route('**/*', route => route.abort())
        await page.setContent(`<!doctype html><html lang="${language}" dir="${language === 'he' ? 'rtl' : 'ltr'}"><head><meta charset="utf-8"><style>${styles}</style></head><body><div id="app"></div></body></html>`)
        await page.addScriptTag({ content: bundle })
        await page.getByRole('button', { name: `Open ${kind} settings` }).click()
        await page.waitForFunction(() => (
          Reflect.get(window, 'fixtureErrors').length || document.querySelector('[role="dialog"]')
        ), undefined, { timeout: 5000 })
        expect(await page.evaluate(() => Reflect.get(window, 'fixtureErrors'))).toEqual([])
        const settings = page.getByRole('dialog', { name: `${kind} settings` })
        const draft = settings.getByLabel('Draft')
        const gate = settings.getByTestId('feature').getByRole('button')
        await draft.fill('Keep my unsaved draft')
        await gate.focus()
        await page.keyboard.press('Enter')
        const pricing = page.getByRole('dialog', { name: 'Pricing' })
        await pricing.waitFor({ state: 'visible' })
        expect(await pricing.evaluate(node => node.contains(document.activeElement))).toBe(true)
        await page.keyboard.press('Escape')
        await pricing.waitFor({ state: 'hidden' })
        expect(await settings.isVisible()).toBe(true)
        expect(await draft.inputValue()).toBe('Keep my unsaved draft')
        expect(await gate.evaluate(node => node === document.activeElement)).toBe(true)
        await page.keyboard.press('Enter')
        await pricing.getByRole('button', { name: 'Close pricing' }).click()
        await pricing.waitFor({ state: 'hidden' })
        expect(await draft.inputValue()).toBe('Keep my unsaved draft')
        expect(await gate.evaluate(node => node === document.activeElement)).toBe(true)
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
        expect(await page.evaluate(() => Reflect.get(window, 'fixtureErrors'))).toEqual([])
      } finally {
        await page.close()
      }
    }
  })
})
