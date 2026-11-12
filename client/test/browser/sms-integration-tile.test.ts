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
        import { computed, createApp, h, nextTick, ref, watch } from 'vue'
        import IntegrationsPage from './pages/forms/[slug]/show/integrations/index.vue'
        import { usePlanFeatureGate } from './composables/usePlanFeatureGate.js'
        import heroicons from '@iconify-json/heroicons/icons.json'
        import he from './i18n/lang/he.json'
        import en from './i18n/lang/en.json'
        const language = document.documentElement.lang
        const dictionary = language === 'he' ? he : en
        const t = (key, params = {}) => {
          let value = key.split('.').reduce((node, part) => node?.[part], dictionary) ?? key
          for (const [name, replacement] of Object.entries(params)) value = value.replaceAll('{' + name + '}', replacement)
          return value
        }
        const workspace = ref({ id: 1, plan_tier: 'free', is_pro: false, features: { phone_delivery: false } })
        window.upgradeRequests = []
        window.integrationSetups = []
        window.selectSmsPlan = tier => {
          workspace.value = { id: 1, plan_tier: tier, is_pro: tier !== 'free', features: { phone_delivery: tier !== 'free' } }
        }
        Object.assign(globalThis, {
          computed, ref, watch, nextTick,
          definePageMeta: () => {},
          useOpnSeoMeta: () => {},
          useI18n: () => ({ t, locale: ref(language) }),
          useAmplitude: () => ({ logEvent: () => {} }),
          useAppModals: () => ({ openSubscriptionModal: () => {} }),
          useCurrentWorkspace: () => ({ current: workspace }),
          useFeatureFlag: (key, fallback = false) => {
            if (key === 'billing.enabled') return true
            if (key === 'integrations_configured.sms') return false
            return fallback
          },
          useAlert: () => ({ error: message => { throw new Error(message) }, warning: () => {} }),
          useRoute: () => ({ query: {} }),
          useRouter: () => ({ replace: () => Promise.resolve() }),
          usePlanFeatureGate,
          useFormIntegrations: () => ({
            list: () => ({ data: ref([]), isLoading: ref(false), isSuccess: ref(true), isFetching: ref(false) }),
          }),
        })
        const app = createApp({ setup: () => () => h(IntegrationsPage, { form: { id: 1, workspace_id: 1, title: 'SMS', properties: [] } }) })
        app.component('UTooltip', { setup: (_, { slots }) => () => h('span', slots.default?.()) })
        app.component('VTransition', { setup: (_, { slots }) => () => slots.default?.() })
        app.component('UButton', {
          props: ['label'],
          setup: (props, { slots }) => () => h('button', slots.default?.() ?? props.label),
        })
        const Icon = {
          props: ['name'],
          setup: props => () => {
            const name = props.name.replace(/^(?:heroicons:|i-heroicons-)/, '')
            const icon = heroicons.icons[name]
            return h('svg', { viewBox: '0 0 24 24', innerHTML: icon?.body || '', 'data-icon': props.name })
          },
        }
        app.component('Icon', Icon)
        app.component('UIcon', Icon)
        app.mount('#app')
      `,
      resolveDir: clientRoot,
    },
    bundle: true,
    write: false,
    format: 'iife',
    plugins: [{
      name: 'sms-tile-components',
      setup(builder) {
        builder.onResolve({ filter: /usePlanLimitUpgrade(?:\.js)?$/ }, () => ({ path: 'upgrade', namespace: 'fixture' }))
        builder.onLoad({ filter: /.*/, namespace: 'fixture' }, () => ({
          contents: 'export const openPlanLimitUpgrade = request => window.upgradeRequests.push(request)',
        }))
        builder.onResolve({
          filter: /(?:FormAutomationReference|IntegrationModal|IntegrationCatalogModal|IntegrationCard|IntegrationCardSkeleton)\.vue$/,
        }, ({ path }) => ({ path, namespace: 'secondary-component' }))
        builder.onLoad({ filter: /.*/, namespace: 'secondary-component' }, ({ path }) => ({
          contents: path.endsWith('/IntegrationModal.vue')
            ? `export default {
                props: ['show', 'integrationKey'],
                setup(props) {
                  window.integrationSetups.push(props.integrationKey)
                  return () => props.show ? 'SMS setup opened' : null
                },
              }`
            : 'export default { render() { return null } }',
        }))
        builder.onResolve({ filter: /^~\// }, ({ path, kind }) => builder.resolve(
          resolve(clientRoot, path.slice(2)), { resolveDir: clientRoot, kind },
        ))
        builder.onLoad({ filter: /\.vue$/ }, ({ path }) => {
          const { descriptor } = parse(readFileSync(path, 'utf8'), { filename: path })
          const id = 'sms-tile-' + basename(path, '.vue')
          const script = compileScript(descriptor, { id, inlineTemplate: true, genDefaultAs: 'Component' })
          return { contents: `${script.content}\nexport default Component`, resolveDir: dirname(path) }
        })
      },
    }],
    define: {
      'process.env.NODE_ENV': '"production"',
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

describe('rendered SMS common tile', () => {
  it.each([390, 835, 1280])('keeps the fourth tile and its Lite badge usable at %ipx', async (width) => {
    for (const language of ['he', 'en']) {
      const page = await browser.newPage({ viewport: { width, height: 1000 }, hasTouch: width === 390 })
      const errors: string[] = []
      page.on('pageerror', error => errors.push(error.message))
      try {
        await page.route('**/*', route => route.abort())
        await page.setContent(`<!doctype html><html lang="${language}" dir="${language === 'he' ? 'rtl' : 'ltr'}"><head><meta charset="utf-8"><style>${styles}</style></head><body><div id="app"></div></body></html>`)
        await page.addScriptTag({ content: bundle })
        const tiles = page.locator('[role="button"][tabindex="0"]')
        expect(await tiles.count()).toBe(4)
        const tile = tiles.nth(3)
        await tile.waitFor()
        expect(await tile.innerText()).toContain(language === 'he' ? 'התראת SMS' : 'SMS notification')
        const badge = tile.locator('span[title]')
        const messages = JSON.parse(readFileSync(resolve(clientRoot, `i18n/lang/${language}.json`), 'utf8'))
        const plan = messages.plan_limits.plan_labels.lite
        expect(await badge.innerText()).toBe(plan)
        expect(await badge.getAttribute('title')).toBe(
          messages.plan_limits.feature_badge_tooltip.replaceAll('{plan}', plan),
        )
        expect(await badge.getAttribute('tabindex')).toBeNull()
        expect(await tile.getByRole('button').count()).toBe(0)
        expect(await tile.getAttribute('aria-disabled')).toBe('false')
        expect(await tile.getAttribute('aria-label')).toContain(plan)
        const bounds = await tile.evaluate(element => {
          const icon = element.querySelector('svg')
          const badge = element.querySelector('span[title]')
          if (!icon || !badge) throw new Error('Missing SMS icon or plan badge')
          return { tile: element.getBoundingClientRect().toJSON(), icon: icon.getBoundingClientRect().toJSON(), badge: badge.getBoundingClientRect().toJSON() }
        })
        expect(bounds.badge.bottom).toBeLessThanOrEqual(bounds.icon.top)
        expect(bounds.badge.left).toBeGreaterThanOrEqual(bounds.tile.left)
        expect(bounds.badge.right).toBeLessThanOrEqual(bounds.tile.right)

        const request = { type: 'plan_limit', code: 'phone_delivery', feature: 'phone_delivery', target_plan: 'lite' }
        const expectPricingOnly = async (count: number) => {
          expect(await page.evaluate(() => Reflect.get(window, 'upgradeRequests')))
            .toEqual(Array.from({ length: count }, () => request))
          expect(await page.evaluate(() => Reflect.get(window, 'integrationSetups'))).toEqual([])
          expect(await page.getByText('SMS setup opened').count()).toBe(0)
        }
        await tile.focus()
        expect(await tile.evaluate(element => document.activeElement === element)).toBe(true)
        await page.keyboard.press('Enter')
        await expectPricingOnly(1)
        await page.keyboard.press('Space')
        await expectPricingOnly(2)
        await tile.click()
        await expectPricingOnly(3)
        await badge.click()
        await expectPricingOnly(4)
        if (width === 390) {
          await tile.tap()
          await expectPricingOnly(5)
        }
        const lockedActivations = width === 390 ? 5 : 4
        await page.evaluate(() => Reflect.get(window, 'selectSmsPlan')('lite'))
        await badge.waitFor({ state: 'detached' })
        expect(await tile.getAttribute('aria-disabled')).toBe('false')
        expect(await tile.getAttribute('aria-label')).toContain(messages.integrations.sms.unavailable_title)
        expect(await tile.getByRole('button').count()).toBe(0)
        await tile.click()
        expect(await page.getByText('SMS setup opened').isVisible()).toBe(true)
        expect(await page.evaluate(() => Reflect.get(window, 'integrationSetups'))).toEqual(['sms'])
        expect(await page.evaluate(() => Reflect.get(window, 'upgradeRequests')))
          .toEqual(Array.from({ length: lockedActivations }, () => request))
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
        expect(errors).toEqual([])
      } finally {
        await page.close()
      }
    }
  })
})
