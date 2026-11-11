import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { chromium, type Browser, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { createHash } from 'node:crypto'
import { compileScript, compileStyleAsync, parse } from '@vue/compiler-sfc'
import { build } from 'esbuild'
import postcss from 'postcss'
import tailwind from '@tailwindcss/postcss'

// A real field list, EditableTag, Sortable and resize control in the editor's
// flex layout. No API, seeded account or customer form is used.
const clientRoot = resolve(__dirname, '../..')
const compileOnly = process.env.FORMY_BROWSER_COMPILE_ONLY === '1'
let browser: Browser
let bundle: string
let css: string
const hiddenName = 'מזהה פנימי של המבקש hidden_customer_reference_123456789012345678901234567890'
const visibleName = 'שם מלא של המבקש או המבקשת כפי שמופיע בתעודת הזהות ובמסמכי הבקשה'

beforeAll(async () => {
  const componentCss: string[] = []
  const result = await build({
    stdin: {
      resolveDir: clientRoot,
      contents: `
        import { computed, createApp, h, reactive, ref } from 'vue'
        import { useBreakpoints, breakpointsTailwind } from '@vueuse/core'
        import FormFieldsEditor from './components/open/forms/components/FormFieldsEditor.vue'
        import ResizeHandle from './components/global/ResizeHandle.vue'
        import { useResizable } from './composables/components/useResizable.js'
        import he from './i18n/lang/he.json'
        import en from './i18n/lang/en.json'
        const rtl = document.documentElement.dir === 'rtl'
        const messages = rtl ? he : en
        const t = (key, params = {}) => {
          const text = key.split('.').reduce((value, part) => value?.[part], messages)
          return typeof text === 'string' ? text.replace(/\\{(\\w+)\\}/g, (_, name) => params[name] ?? '') : key
        }
        Object.assign(globalThis, {
          computed,
          useI18n: () => ({ locale: ref(rtl ? 'he' : 'en'), t }),
          useRuntimeConfig: () => ({ public: { defaultDirection: rtl ? 'rtl' : 'ltr' } }),
          useCurrentWorkspace: () => ({ current: ref(null) }),
        })
        const store = reactive({
          content: { title: 'Synthetic editor fixture', properties: [
            { id: 'hidden', type: 'text', name: ${JSON.stringify(hiddenName)}, hidden: true },
            { id: 'visible', type: 'text', name: ${JSON.stringify(visibleName)} },
            { id: 'short', type: 'text', name: 'Email' },
          ] },
          selectedFieldIndex: null,
          showEditFieldSidebar: false,
          showAddFieldSidebar: false,
          openSettingsForField(index) { this.selectedFieldIndex = index; this.showEditFieldSidebar = true },
          moveField(from, to) {
            const selectedId = this.content.properties[this.selectedFieldIndex]?.id
            const fields = [...this.content.properties]
            fields.splice(to, 0, fields.splice(from, 1)[0])
            this.content.properties = fields
            if (selectedId) this.selectedFieldIndex = fields.findIndex(field => field.id === selectedId)
          },
          beginExistingFieldDrag() {},
          endExistingFieldDrag() {},
        })
        globalThis.railStore = store
        const app = createApp({
          setup() {
            const breakpoints = useBreakpoints(breakpointsTailwind)
            const inlineInspector = breakpoints.greaterOrEqual('xl')
            const inspectorWidth = ref(315)
            globalThis.setInspectorWidth = value => { inspectorWidth.value = value }
            const resize = useResizable({
              storageKey: 'formEditorSidebarWidth', defaultWidth: 344, direction: 'left', isRtl: rtl,
              maxWidth: container => Math.min(600, container - (inlineInspector.value ? inspectorWidth.value : 0) - 320),
            })
            return () => h('div', { id: 'workspace', class: 'flex h-screen w-full overflow-hidden' }, [
              h('div', {
                id: 'rail', ref: resize.elementRef,
                class: 'relative h-full w-full shrink-0 border-e border-ink-100 md:w-1/2 md:max-w-xs lg:max-w-none',
                style: resize.dynamicStyles.value,
              }, [
                h(ResizeHandle, {
                  show: resize.isResizable.value, direction: 'left', isRtl: rtl,
                  valueNow: resize.width.value, valueMax: resize.maxWidth.value, controls: 'rail',
                  onStartResize: resize.startResize, onResize: resize.resizeBy,
                  onReset: resize.resetWidth, onSetWidth: resize.setWidth,
                }),
                h(FormFieldsEditor),
              ]),
              h('main', { id: 'preview', class: 'hidden min-w-0 flex-1 bg-surface-muted md:block' }, 'Preview'),
              h('aside', {
                id: 'inspector', class: 'hidden shrink-0 border-s border-ink-100 xl:block',
                style: { width: inspectorWidth.value + 'px' },
              }, 'Inspector'),
            ])
          },
        })
        app.config.globalProperties.$t = t
        app.component('Icon', { setup: (_, { attrs }) => () => h('span', { ...attrs, 'aria-hidden': 'true' }) })
        app.component('UButton', { setup: (_, { slots }) => () => h('button', slots.default?.()) })
        app.component('UTooltip', { setup: (_, { slots }) => () => slots.default?.() })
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
      name: 'real-editor-rail',
      setup(builder) {
        builder.onResolve({ filter: /^(?:~\/stores\/working_form|pinia)$|RepeaterMove(?:Menu|DropTarget)\.vue$/ }, ({ path }) => ({
          path, namespace: 'fixture',
        }))
        builder.onLoad({ filter: /.*/, namespace: 'fixture' }, ({ path }) => ({
          contents: path === 'pinia'
            ? `import { toRef } from 'vue'; export const storeToRefs = store => ({ content: toRef(store, 'content') });`
            : path.includes('working_form')
              ? `export const useWorkingFormStore = () => globalThis.railStore;`
              : 'export default { render: () => null };',
          resolveDir: clientRoot,
        }))
        builder.onResolve({ filter: /^~\// }, ({ path, kind }) => builder.resolve(
          resolve(clientRoot, path.slice(2)), { resolveDir: clientRoot, kind },
        ))
        builder.onLoad({ filter: /\.vue$/ }, async ({ path }) => {
          const { descriptor } = parse(readFileSync(path, 'utf8'), { filename: path })
          const id = `data-v-${createHash('sha256').update(path).digest('hex').slice(0, 8)}`
          const script = compileScript(descriptor, { id, inlineTemplate: true, genDefaultAs: 'Component' })
          const imports = ['computed', 'ref', 'watch', 'onMounted', 'onBeforeUnmount', 'nextTick', 'useId', 'inject']
            .filter(name => !script.imports?.[name])
          for (const style of descriptor.styles) {
            const compiled = await compileStyleAsync({
              id, source: style.content, filename: path, scoped: style.scoped, preprocessLang: style.lang,
            })
            if (compiled.errors.length) throw new Error(compiled.errors.join('\n'))
            componentCss.push(compiled.code)
          }
          return {
            contents: `import { ${imports.join(', ')} } from 'vue';\n${script.content}
              ${descriptor.styles.some(style => style.scoped) ? `Component.__scopeId = '${id}';` : ''}
              export default Component;`,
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

it('compiles the real rail components and production stylesheet', () => {
  expect(bundle).toContain('ff-field-label')
  expect(css).toContain('overflow-wrap: anywhere')
  expect(css).toContain('@container (max-width: 259px)')
  expect(css).toContain('.edge-clip')
})

async function fixture(width: number, rtl = true) {
  const page = await browser.newPage({ viewport: { width, height: 900 } })
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  // Give localStorage a local origin; all requests stay intercepted.
  await page.route('**/*', route => route.fulfill({
    contentType: 'text/html',
    body: `<!doctype html><html lang="${rtl ? 'he' : 'en'}" dir="${rtl ? 'rtl' : 'ltr'}">
      <head><meta charset="utf-8"><style>${css}</style></head><body><div id="app"></div></body></html>`,
  }))
  await page.goto('http://127.0.0.1/rail-fixture')
  await page.addScriptTag({ content: bundle })
  await page.locator('.ff-field-label').first().waitFor()
  await page.evaluate(() => document.fonts.ready)
  return { page, errors }
}

async function assertReadable(page: Page) {
  expect(await page.locator('.ff-field-label').allTextContents()).toEqual([hiddenName, visibleName, 'Email'])
  const measured = await page.locator('.ff-field-label').evaluateAll(labels => labels.map(label => {
    const rect = label.getBoundingClientRect()
    const rail = document.querySelector('#rail')!.getBoundingClientRect()
    return {
      fits: label.scrollWidth <= label.clientWidth + 1 && label.scrollHeight <= label.clientHeight + 1,
      insideRail: rect.left >= rail.left && rect.right <= rail.right,
      wrap: getComputedStyle(label).whiteSpace,
    }
  }))
  expect(measured.every(label => label.fits && label.insideRail && label.wrap === 'normal')).toBe(true)
  expect(await page.getByTestId('field-hidden-indicator').isVisible()).toBe(true)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  // The controls share the name's first line at every rail width the editor
  // allows, so a one-line name makes a one-line row, not a name plus an
  // almost empty line holding a lone asterisk or cog.
  const rows = await page.locator('.ff-field-row').evaluateAll(rows => rows.map(row => {
    const box = row.getBoundingClientRect()
    const name = row.querySelector('.ff-field-name')!.getBoundingClientRect()
    const actions = row.querySelector('.ff-actions')!.getBoundingClientRect()
    return {
      height: box.height,
      sameLine: Math.abs(actions.top - name.top) <= 4,
      overlap: actions.left < name.right - 1 && name.left < actions.right - 1,
      text: row.querySelector('.ff-field-label')!.textContent!.trim(),
    }
  }))
  expect(rows.every(row => row.sameLine && !row.overlap)).toBe(true)
  expect(rows.find(row => row.text === 'Email')!.height).toBeLessThanOrEqual(52)
  // The card's outline is redrawn above the rows it clips.
  expect(await page.locator('.edge-clip').first().evaluate(card => {
    const after = getComputedStyle(card, '::after')
    return after.content !== 'none' && after.pointerEvents === 'none' && after.borderTopLeftRadius === getComputedStyle(card).borderTopLeftRadius
  })).toBe(true)
}

describe.skipIf(compileOnly)('editor field rail in a browser', () => {
  it.each([true, false])('drags the inner edge and supports keyboard resizing in RTL=%s', async (rtl) => {
    const { page, errors } = await fixture(1440, rtl)
    try {
      const handle = page.getByRole('separator')
      const rail = page.locator('#rail')
      const start = (await rail.boundingBox())!
      const grip = (await handle.boundingBox())!
      expect(Math.abs(grip.x + grip.width / 2 - (rtl ? start.x : start.x + start.width))).toBeLessThan(2)
      await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2)
      await page.mouse.down()
      await page.mouse.move(grip.x + grip.width / 2 + (rtl ? -120 : 120), grip.y + grip.height / 2)
      await page.mouse.up()
      expect((await rail.boundingBox())!.width).toBeCloseTo(start.width + 120, 0)
      await handle.focus()
      await handle.press('Home')
      expect((await rail.boundingBox())!.width).toBe(315)
      await assertReadable(page)
      await handle.press('End')
      expect((await rail.boundingBox())!.width).toBe(600)
      await handle.press('Enter')
      expect((await rail.boundingBox())!.width).toBe(344)
      expect(await handle.evaluate(node => node === document.activeElement)).toBe(true)
      expect(errors).toEqual([])
    } finally { await page.close() }
  })

  it.each([320, 390, 768, 1024, 1280])('keeps full labels, hidden status and preview space at %ipx', async (width) => {
    const { page, errors } = await fixture(width)
    try {
      await assertReadable(page)
      if (width >= 1024) {
        await page.getByRole('separator').press('End')
        expect((await page.locator('#preview').boundingBox())!.width).toBeGreaterThanOrEqual(320)
        if (width >= 1280) {
          await page.evaluate(() => (globalThis as unknown as { setInspectorWidth: (width: number) => void }).setInspectorWidth(600))
          const availableWidth = (await page.locator('#workspace').boundingBox())!.width
          await expect.poll(async () => (await page.locator('#rail').boundingBox())!.width).toBeCloseTo(availableWidth - 600 - 320, 0)
          expect((await page.locator('#preview').boundingBox())!.width).toBeGreaterThanOrEqual(320)
        }
      } else {
        expect(await page.getByRole('separator').count()).toBe(0)
      }
      await assertReadable(page)
      expect(errors).toEqual([])
    } finally { await page.close() }
  })
})
