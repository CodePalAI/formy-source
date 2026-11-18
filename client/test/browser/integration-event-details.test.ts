import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { chromium, type Browser } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { basename, dirname, resolve } from 'node:path'
import { compileScript, parse } from '@vue/compiler-sfc'
import { build } from 'esbuild'
import postcss from 'postcss'
import tailwind from '@tailwindcss/postcss'
import he from '../../i18n/lang/he.json'
import en from '../../i18n/lang/en.json'

const clientRoot = resolve(__dirname, '../..')
let browser: Browser
let bundle: string
let styles: string

beforeAll(async () => {
  const result = await build({
    stdin: {
      resolveDir: clientRoot,
      contents: `
        import { computed, createApp, h, ref } from 'vue'
        import History from './components/open/integrations/components/IntegrationEventsModal.vue'
        import UModal from '@nuxt/ui/components/Modal.vue'
        import UCollapsible from '@nuxt/ui/components/Collapsible.vue'
        import icons from '@iconify-json/heroicons/icons.json'
        import he from './i18n/lang/he.json'
        import en from './i18n/lang/en.json'
        const messages = document.documentElement.lang === 'he' ? he : en
        Object.assign(globalThis, {
          computed, ref,
          useI18n: () => ({ t: (key, params = {}) => {
            const text = key.split('.').reduce((node, part) => node?.[part], messages)
            return typeof text === 'string' ? text.replace(/\\{(\\w+)\\}/g, (_, name) => params[name]) : key
          } }),
        })
        const app = createApp({ render: () => h(History, { show: true, form: { id: 1 }, formIntegrationId: 1 }) })
        app.component('UModal', UModal)
        app.component('UCollapsible', UCollapsible)
        app.component('UButton', {
          props: ['label', 'icon', 'trailingIcon', 'loading', 'variant'],
          setup: (props, { slots }) => () => {
            const icon = name => name && h('svg', {
              viewBox: '0 0 24 24', class: 'size-4 shrink-0', 'aria-hidden': 'true',
              innerHTML: icons.icons[name.replace('i-heroicons-', '')]?.body || '',
            })
            return h('button', {
              disabled: props.loading,
              class: 'inline-flex items-center justify-center gap-2 rounded-md text-sm font-medium text-neutral-700 dark:text-neutral-200 hover:text-neutral-950 focus-visible:outline-2 focus-visible:outline-blue-600 ' +
                (props.variant === 'outline' ? 'border border-neutral-300 px-3 py-2' : ''),
            }, [icon(props.icon), props.label || slots.default?.(), icon(props.trailingIcon)])
          },
        })
        app.component('UBadge', {
          props: ['label', 'color'],
          setup: props => () => h('span', {
            class: 'inline-flex rounded-md px-2 py-1 text-xs font-medium ' +
              ({ error: 'bg-red-50 text-red-700', success: 'bg-green-50 text-green-700', warning: 'bg-amber-50 text-amber-800', neutral: 'bg-neutral-100 text-neutral-700' }[props.color]),
          }, props.label),
        })
        app.component('USkeleton', { render: () => h('div') })
        app.component('UAlert', { render: () => h('div') })
        app.mount('#app')
      `,
    },
    bundle: true,
    write: false,
    format: 'iife',
    plugins: [{
      name: 'integration-history-fixture',
      setup(builder) {
        builder.onResolve({ filter: /useFormIntegrations\.js$/ }, () => ({ path: 'query', namespace: 'fixture' }))
        builder.onLoad({ filter: /.*/, namespace: 'fixture' }, () => ({
          contents: `
            import { ref } from 'vue'
            export const useFormIntegrations = () => ({
              integrationEvents: () => ({
                data: ref([
                  { date: '2026-09-15 09:10', created_at: '2026-09-15T09:10:00.000000Z', status: 'error', data: {
                    reason: 'Invalid data[1]: Range (גיליון1!V1) exceeds grid limits. Max rows: 1012, max columns: 21',
                    status: 400, message: 'Integration failed',
                  } },
                  { date: '2026-09-15 08:10', status: 'error', data: {
                    reason: '<script>untrusted_provider_error</script>' + 'x'.repeat(2000),
                  } },
                  { date: '2026-09-14 10:00', status: 'success', data: {} },
                ]),
                isFetching: ref(false), isError: ref(false), refetch: () => {},
              }),
            })
          `,
          resolveDir: clientRoot,
        }))
        builder.onResolve({ filter: /^#build\/ui\/(modal|collapsible)$/ }, ({ path }) => ({
          path: resolve(clientRoot, 'node_modules/@nuxt/ui/.nuxt/ui', path.split('/').at(-1) + '.ts'),
        }))
        builder.onResolve({ filter: /^#imports$/ }, () => ({ path: 'imports', namespace: 'nuxt' }))
        builder.onResolve({ filter: /^#build\/app\.config$/ }, () => ({ path: 'config', namespace: 'nuxt' }))
        builder.onResolve({ filter: /^\.\/Button\.vue$/ }, () => ({ path: 'button', namespace: 'nuxt' }))
        builder.onLoad({ filter: /.*/, namespace: 'nuxt' }, ({ path }) => ({
          contents: path === 'imports'
            ? 'export const useAppConfig = () => ({ ui: { icons: {} } })'
            : path === 'config'
              ? 'export default { ui: { tv: {} } }'
              : "import { h } from 'vue'; export default { render: () => h('button', { 'aria-label': 'Close' }, '×') }",
          resolveDir: clientRoot,
        }))
        builder.onResolve({ filter: /^~\// }, ({ path, kind }) => builder.resolve(
          resolve(clientRoot, path.slice(2)), { resolveDir: clientRoot, kind },
        ))
        builder.onLoad({ filter: /\.vue$/ }, ({ path }) => {
          const { descriptor } = parse(readFileSync(path, 'utf8'), { filename: path })
          const script = compileScript(descriptor, {
            id: 'history-' + basename(path, '.vue'), inlineTemplate: true, genDefaultAs: 'Component',
          })
          return { contents: script.content + '\nexport default Component', resolveDir: dirname(path) }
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
  browser = process.env.PLAYWRIGHT_CDP_URL
    ? await chromium.connectOverCDP(process.env.PLAYWRIGHT_CDP_URL)
    : await chromium.launch()
}, 120_000)

afterAll(async () => { await browser?.close() })

describe('integration history disclosure in real dialogs', () => {
  it.each([320, 390, 1280])('works with keyboard, RTL and long diagnostics at %ipx', async width => {
    for (const language of ['he', 'en']) {
      const messages = (language === 'he' ? he : en).integrations.events
      const page = await browser.newPage({ viewport: { width, height: 900 }, timezoneId: 'Asia/Jerusalem' })
      const errors: string[] = []
      page.on('pageerror', error => errors.push(error.message))
      try {
        await page.route('**/*', route => route.abort())
        await page.setContent(`<!doctype html><html lang="${language}" dir="${language === 'he' ? 'rtl' : 'ltr'}"><head><meta charset="utf-8"><style>${styles}</style></head><body><div id="app"></div></body></html>`)
        await page.addScriptTag({ content: bundle })
        const dialog = page.getByRole('dialog', { name: messages.title })
        await dialog.waitFor()
        expect(await dialog.getByText(messages.time_zone.replace('{zone}', 'Asia/Jerusalem'), { exact: true }).isVisible()).toBe(true)
        expect(await dialog.locator('time').first().innerText()).toBe('15/09/2026 12:10')
        expect(await dialog.locator('time').nth(1).innerText()).toBe('15/09/2026 11:10')
        expect(await dialog.getByText(messages.messages.sheets_grid, { exact: true }).isVisible()).toBe(true)
        expect(await dialog.locator('pre').count()).toBe(0)
        if (process.env.INTEGRATION_SCREENSHOT_DIR && [390, 1280].includes(width)) {
          await page.screenshot({ path: resolve(process.env.INTEGRATION_SCREENSHOT_DIR, `history-${language}-${width}.png`) })
        }
        const toggle = dialog.getByRole('listitem').first().getByRole('button').first()
        expect(await toggle.getAttribute('aria-expanded')).toBe('false')
        await toggle.focus()
        await page.keyboard.press('Enter')
        const details = dialog.locator('pre')
        await details.waitFor()
        expect(await details.innerText()).toContain('max columns: 21')
        expect(await details.getAttribute('dir')).toBe('ltr')
        expect(await toggle.getAttribute('aria-expanded')).toBe('true')
        expect(await toggle.evaluate(node => node === document.activeElement)).toBe(true)
        if (process.env.INTEGRATION_SCREENSHOT_DIR && [390, 1280].includes(width)) {
          await page.screenshot({ path: resolve(process.env.INTEGRATION_SCREENSHOT_DIR, `history-details-${language}-${width}.png`) })
        }
        await page.keyboard.press('Space')
        await details.waitFor({ state: 'hidden' })
        await dialog.getByRole('button', { name: messages.show_details }).nth(1).click()
        await dialog.locator('pre').waitFor()
        expect(await dialog.locator('script').count()).toBe(0)
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
        expect(await dialog.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true)
        expect(errors).toEqual([])
      } finally {
        await page.close()
      }
    }
  })
})
