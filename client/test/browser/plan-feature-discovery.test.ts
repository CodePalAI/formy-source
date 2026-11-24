import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { chromium, type Browser } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { basename, dirname, resolve } from 'node:path'
import { compileScript, parse } from '@vue/compiler-sfc'
import { build } from 'esbuild'
import postcss from 'postcss'
import tailwind from '@tailwindcss/postcss'

const clientRoot = resolve(__dirname, '../..')
let browser: Browser
let bundle: string
let styles: string

beforeAll(async () => {
  const result = await build({
    stdin: {
      contents: `
        import { computed, createApp, h, ref } from 'vue'
        import PlanFeatureGate from './components/app/PlanFeatureGate.vue'
        import ProTag from './components/app/ProTag.vue'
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
        const workspace = ref({ id: 1, plan_tier: 'free', ...FALLBACK_PLAN_MATRIX.tiers.free })
        window.upgradeRequests = []
        window.choosePlan = tier => {
          workspace.value = { id: 1, plan_tier: tier, ...FALLBACK_PLAN_MATRIX.tiers[tier] }
        }
        Object.assign(globalThis, {
          computed,
          useI18n: () => ({ t, locale: ref(language) }),
          useCurrentWorkspace: () => ({ current: workspace }),
          useFeatureFlag: () => true,
          useAppModals: () => ({ openSubscriptionModal: () => {} }),
        })
        const draft = ref('body { color: blue; }')
        const app = createApp({
          setup: () => () => h('main', { class: 'mx-auto max-w-2xl space-y-4 p-6' }, [
            h('button', { id: 'before', type: 'button' }, 'Before'),
            h('h1', { class: 'flex items-center gap-2 text-lg font-semibold' }, [
              'CSS', h(ProTag, { feature: 'custom_css' }),
            ]),
            h(PlanFeatureGate, { feature: 'custom_css', label: 'CSS', 'data-testid': 'preview' }, {
              default: () => h('label', { class: 'block space-y-2' }, [
                'CSS',
                h('textarea', {
                  id: 'css',
                  class: 'block h-36 w-full resize-none rounded-md border p-3',
                  value: draft.value,
                  onInput: event => draft.value = event.target.value,
                }),
              ]),
            }),
            h('label', { class: 'block' }, ['Free setting', h('input', { id: 'free', class: 'block w-full border p-2' })]),
          ]),
        })
        app.component('UTooltip', { setup: (_, { slots }) => () => h('span', slots.default?.()) })
        app.mount('#app')
      `,
      resolveDir: clientRoot,
    },
    bundle: true,
    write: false,
    format: 'iife',
    plugins: [{
      name: 'plan-discovery-components',
      setup(builder) {
        builder.onResolve({ filter: /usePlanLimitUpgrade$/ }, () => ({ path: 'upgrade', namespace: 'fixture' }))
        builder.onResolve({ filter: /TrackClick\.vue$/ }, () => ({ path: 'tracking', namespace: 'fixture' }))
        builder.onLoad({ filter: /.*/, namespace: 'fixture' }, ({ path }) => ({
          contents: path === 'upgrade'
            ? 'export const openPlanLimitUpgrade = payload => window.upgradeRequests.push(payload)'
            : "export default { render() { return this.$slots.default?.() } }",
        }))
        builder.onResolve({ filter: /^~\// }, ({ path, kind }) => builder.resolve(
          resolve(clientRoot, path.slice(2)), { resolveDir: clientRoot, kind },
        ))
        builder.onLoad({ filter: /\.vue$/ }, ({ path }) => {
          const { descriptor } = parse(readFileSync(path, 'utf8'), { filename: path })
          const script = compileScript(descriptor, {
            id: 'plan-' + basename(path, '.vue'), inlineTemplate: true, genDefaultAs: 'Component',
          })
          return { contents: `${script.content}\nexport default Component`, resolveDir: dirname(path) }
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
  bundle = result.outputFiles[0].text
  const cssPath = resolve(clientRoot, 'css/app.css')
  styles = (await postcss([tailwind({ base: clientRoot })])
    .process(readFileSync(cssPath, 'utf8'), { from: cssPath })).css
  browser = await chromium.launch()
}, 120_000)

afterAll(async () => { await browser?.close() })

describe('real browser plan discovery', () => {
  it.each([390, 1280])('keeps locked controls visible and keyboard-safe at %ipx in both directions', async width => {
    for (const language of ['he', 'en']) {
      const page = await browser.newPage({ viewport: { width, height: 800 }, hasTouch: width < 500 })
      try {
        await page.route('**/*', route => route.abort())
        await page.setContent(`<!doctype html><html lang="${language}" dir="${language === 'he' ? 'rtl' : 'ltr'}"><head><meta charset="utf-8"><style>${styles}</style></head><body><div id="app"></div></body></html>`)
        await page.addScriptTag({ content: bundle })
        const preview = page.getByTestId('preview')
        const gate = preview.getByRole('button')
        const field = page.locator('#css')
        expect(await field.isVisible()).toBe(true)
        expect(await field.inputValue()).toBe('body { color: blue; }')
        expect(await page.locator('h1').innerText()).toContain(language === 'he' ? 'פרו' : 'Pro')

        if (width < 500) await gate.tap()
        else await gate.click()
        expect(await page.evaluate(() => Reflect.get(window, 'upgradeRequests'))).toMatchObject([{ target_plan: 'pro' }])

        await page.locator('#before').focus()
        await page.keyboard.press('Tab')
        expect(await page.locator('h1 button').evaluate(node => node === document.activeElement)).toBe(true)
        await page.keyboard.press('Tab')
        expect(await gate.evaluate(node => node === document.activeElement)).toBe(true)
        await page.keyboard.press('Enter')
        await page.keyboard.press('Space')
        expect(await page.evaluate(() => Reflect.get(window, 'upgradeRequests').length)).toBe(3)
        await page.keyboard.press('Tab')
        expect(await page.locator('#free').evaluate(node => node === document.activeElement)).toBe(true)
        await page.locator('#free').fill('Keep my draft')
        await field.evaluate(node => node.focus())
        expect(await field.evaluate(node => node === document.activeElement)).toBe(false)
        expect(await field.inputValue()).toBe('body { color: blue; }')

        await page.evaluate(() => Reflect.get(window, 'choosePlan')('pro'))
        await page.waitForFunction(() => !document.querySelector('[inert]'))
        expect(await preview.getByRole('button').count()).toBe(0)
        expect(await page.locator('h1 button').count()).toBe(0)
        await field.fill('body { color: red; }')
        expect(await field.inputValue()).toBe('body { color: red; }')
        expect(await page.locator('#free').inputValue()).toBe('Keep my draft')
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
      } finally {
        await page.close()
      }
    }
  })
})
