import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { chromium, type Browser } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { basename, resolve } from 'node:path'
import { compileScript, compileStyle, parse } from '@vue/compiler-sfc'
import { build } from 'esbuild'
import postcss from 'postcss'
import tailwind from '@tailwindcss/postcss'

const clientRoot = resolve(__dirname, '../..')
let browser: Browser
let bundle: string
let styles: string

// Render real components rather than copies of their DOM. Icon data is local;
// no API, authentication or external network.
beforeAll(async () => {
  const componentStyles: string[] = []
  const result = await build({
    stdin: {
      contents: `
        import { computed, createApp, h, ref } from 'vue'
        import { useAppDirection } from './composables/useAppDirection.js'
        import CreateWizardShell from './components/pages/forms/create/wizard/CreateWizardShell.vue'
        import FormImportSourcePicker from './components/forms/import/FormImportSourcePicker.vue'
        import LandingTopicHubs from './components/landing/LandingTopicHubs.vue'
        import heroicons from '@iconify-json/heroicons/icons.json'
        import lucide from '@iconify-json/lucide/icons.json'
        import he from './i18n/lang/he.json'
        import en from './i18n/lang/en.json'

        const locale = ref(document.documentElement.lang)
        globalThis.computed = computed
        globalThis.useRuntimeConfig = () => ({ public: { defaultDirection: 'rtl' } })
        globalThis.useI18n = () => ({
          locale,
          t: key => key.split('.').reduce((value, part) => value[part], locale.value === 'he' ? he : en),
        })
        globalThis.useAppDirection = useAppDirection
        window.changeLanguage = language => {
          locale.value = language
          document.documentElement.lang = language
          document.documentElement.dir = language === 'he' ? 'rtl' : 'ltr'
        }
        window.arrowActions = []
        const app = createApp({
          setup: () => () => h('div', [
            h(CreateWizardShell, {
              stage: 'experience',
              stages: [{ id: 'method', label: '1' }, { id: 'experience', label: '2' }],
              canGoBack: true,
              onExit: () => window.arrowActions.push('exit'),
              onBack: () => window.arrowActions.push('back'),
            }, {
              default: () => h(FormImportSourcePicker, {
                onSelect: source => window.arrowActions.push(source),
              }),
            }),
            h(LandingTopicHubs),
          ]),
        })
        const Icon = {
          props: ['name'],
          setup: props => () => {
            if (!/arrow-|chevron-/.test(props.name)) return h('span')
            const library = props.name.startsWith('i-heroicons-') ? heroicons : lucide
            const icon = library.icons[props.name.replace(/^i-(?:heroicons-|lucide:)/, '')]
            if (!icon) throw new Error('Missing navigation icon: ' + props.name)
            return h('svg', {
              viewBox: '0 0 24 24',
              innerHTML: icon.body,
              'data-icon': props.name,
            })
          },
        }
        app.component('UIcon', Icon)
        app.component('Icon', Icon)
        app.component('NuxtLink', {
          props: ['to'],
          setup: (props, { slots }) => () => h('a', { href: props.to }, slots.default()),
        })
        app.mount('#app')
      `,
      resolveDir: clientRoot,
    },
    bundle: true,
    write: false,
    format: 'iife',
    plugins: [{
      name: 'navigation-components',
      setup(builder) {
        builder.onLoad({ filter: /\.vue$/ }, ({ path }) => {
          const { descriptor } = parse(readFileSync(path, 'utf8'), { filename: path })
          const id = 'arrow-' + basename(path, '.vue').toLowerCase()
          const script = compileScript(descriptor, { id, inlineTemplate: true, genDefaultAs: 'Component' })
          for (const style of descriptor.styles) {
            const compiled = compileStyle({ source: style.content, filename: path, id: `data-v-${id}`, scoped: style.scoped })
            if (compiled.errors.length) throw compiled.errors[0]
            componentStyles.push(compiled.code)
          }
          return {
            contents: `${script.content}\nComponent.__scopeId = 'data-v-${id}';\nexport default Component`,
            resolveDir: clientRoot,
          }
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
  const compiled = await postcss([tailwind({ base: clientRoot })])
    .process(readFileSync(cssPath, 'utf8'), { from: cssPath })
  styles = `${compiled.css}\n${componentStyles.join('\n')}`
  browser = await chromium.launch()
}, 120_000)

afterAll(async () => {
  await browser?.close()
})

describe('rendered navigation arrows', () => {
  it.each([390, 835, 1280])('points away from the label in both reading directions at %ipx', async (width) => {
    const page = await browser.newPage({ viewport: { width, height: 900 } })
    try {
      await page.setContent(`<!doctype html><html dir="rtl" lang="he"><head>
        <meta charset="utf-8"><style>${styles}</style></head>
        <body><div id="app"></div></body></html>`)
      await page.addScriptTag({ content: bundle })

      for (const language of ['he', 'en']) {
        await page.evaluate(language => {
          const changeLanguage = Reflect.get(window, 'changeLanguage')
          changeLanguage(language)
        }, language)
        const backDirection = language === 'he' ? 'right' : 'left'
        for (const action of ['exit', 'back']) {
          const button = page.getByTestId(`wizard-${action}`)
          const icon = button.locator('svg')
          expect(await icon.getAttribute('data-icon')).toBe(`i-heroicons-arrow-${backDirection}`)

          const bounds = await button.evaluate(element => {
            const icon = element.querySelector('svg')
            if (!icon) throw new Error('Missing back arrow')
            const range = document.createRange()
            range.selectNodeContents(element)
            range.setStartAfter(icon)
            return { icon: icon.getBoundingClientRect().toJSON(), label: range.getBoundingClientRect().toJSON() }
          })
          expect(bounds.label.width).toBeGreaterThan(0)
          if (language === 'he') expect(bounds.icon.left).toBeGreaterThanOrEqual(bounds.label.right)
          else expect(bounds.icon.right).toBeLessThanOrEqual(bounds.label.left)
          await button.click()
        }
        const forwardDirection = language === 'he' ? 'left' : 'right'
        expect(await page.locator(`button svg[data-icon="i-heroicons-arrow-${forwardDirection}"]`).count()).toBe(4)

        const spokes = await page.locator('[class~="group/spoke"]').evaluateAll(links => links.map(link => {
          const icon = link.querySelector('svg')
          const label = link.querySelector('span')
          if (!icon || !label) throw new Error('Missing topic label or arrow')
          return {
            icon: icon.getBoundingClientRect().toJSON(),
            label: label.getBoundingClientRect().toJSON(),
            rotation: getComputedStyle(icon).rotate,
          }
        }))
        expect(spokes.length).toBeGreaterThan(0)
        for (const spoke of spokes) {
          expect(spoke.label.width).toBeGreaterThan(0)
          if (language === 'he') expect(spoke.icon.right).toBeLessThanOrEqual(spoke.label.left)
          else expect(spoke.icon.left).toBeGreaterThanOrEqual(spoke.label.right)
          expect(spoke.rotation).toBe(language === 'he' ? 'none' : '180deg')
        }
      }
      expect(await page.evaluate(() => Reflect.get(window, 'arrowActions'))).toEqual(['exit', 'back', 'exit', 'back'])
    } finally {
      await page.close()
    }
  })
})
