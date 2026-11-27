import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { chromium, type Browser, type Page } from '@playwright/test'
import { readFileSync, writeFileSync } from 'node:fs'
import { basename, dirname, resolve } from 'node:path'
import { compileScript, parse } from '@vue/compiler-sfc'
import { build } from 'esbuild'
import postcss from 'postcss'
import tailwind from '@tailwindcss/postcss'
import he from '../../i18n/lang/he.json'
import en from '../../i18n/lang/en.json'

declare global {
  var fixtureCalls: string[]
  var finishSheetsDelivery: () => void
  var finishPickerVerification: () => void
  var attemptSheetsSave: () => void
  var sheetsDraft: { oauth_id: number | null, status: string, data: Record<string, unknown> }
  var sheetsEditorMounts: number
}

const clientRoot = resolve(__dirname, '../..')
let browser: Browser
let bundle: string
let styles: string

beforeAll(async () => {
  // Reuse production bindings: a copied overlay or modal flag can hide a real
  // stacking/focus regression while this isolated editor fixture stays green.
  const modalSource = readFileSync(resolve(clientRoot, 'components/open/integrations/components/IntegrationModal.vue'), 'utf8')
  const modalTag = modalSource.match(/<UModal\b[\s\S]*?>/)?.[0] || ''
  const modalBinding = (name: string) => {
    const expression = modalTag.match(new RegExp(`:${name}="([^"]+)"`))?.[1]
    expect(expression, `IntegrationModal must expose its ${name} binding to the browser fixture`).toBeTruthy()
    return expression
  }
  const overlayClass = modalSource.match(/<Teleport\b[\s\S]*?<div class="([^"]+)"/)?.[1]
  expect(overlayClass, 'IntegrationModal must have its independent Sheets overlay').toBeTruthy()
  const modalMode = modalBinding('modal')
  const modalContent = modalBinding('content')
  const modalUi = modalBinding('ui')
  const result = await build({
    stdin: {
      resolveDir: clientRoot,
      contents: `
        import { computed, createApp, h, inject, nextTick, onBeforeUnmount, onMounted, provide, reactive, ref, Teleport, watch } from 'vue'
        import Sheets from './components/open/integrations/GoogleSheetsIntegration.vue'
        import GoogleSheetsDialogSurface from './components/open/integrations/components/GoogleSheetsDialogSurface.vue'
        import SpreadsheetLink from './components/open/integrations/components/GoogleSheetsSpreadsheetLink.vue'
        import DeliveryProgress from './components/open/integrations/components/GoogleSheetsDeliveryProgress.vue'
        import { QueryClient, VueQueryPlugin, useQuery } from '@tanstack/vue-query'
        import { integrationListRefreshInterval } from './lib/integrations/health.js'
        import Errors from './composables/lib/vForm/Errors.js'
        import UModal from '@nuxt/ui/components/Modal.vue'
        import UButton from '@nuxt/ui/components/Button.vue'
        import UAlert from '@nuxt/ui/components/Alert.vue'
        import installUiColors from './node_modules/@nuxt/ui/dist/runtime/plugins/colors.js'
        import he from './i18n/lang/he.json'
        import en from './i18n/lang/en.json'
        const messages = document.documentElement.lang === 'he' ? he : en
        const lookup = key => key.split('.').reduce((node, part) => node?.[part], messages)
        const translate = (key, params = {}) => {
          const text = lookup(key)
          return typeof text === 'string' ? text.replace(/\\{(\\w+)\\}/g, (_, name) => params[name]) : key
        }
        const setupMode = document.documentElement.dataset.mode === 'setup'
        const saved = {
          id: 51, oauth_id: 9, status: 'inactive', sheets_capabilities: { column_removal: true },
          data: {
            row_mode: 'items', repeater_field_id: 'lines', sheet_id: 0,
            spreadsheet_id: 'synthetic-only', setup_status: 'ready', delivery_protocol: 2,
            spreadsheet_name: 'Synthetic spreadsheet', sheet_name: 'Items',
            item_header_style: 'field', show_technical_columns: false,
          },
        }
        const draft = reactive(setupMode
          ? { oauth_id: null, status: 'active', data: {}, errors: new Errors() }
          : { ...saved, data: { ...saved.data } })
        globalThis.sheetsDraft = draft
        globalThis.sheetsEditorMounts = 0
        const directoryState = document.documentElement.dataset.directory || 'ready'
        const initialFiles = [
          { spreadsheet_id: 'known-file', spreadsheet_name: 'Existing project responses' },
          { spreadsheet_id: 'second-file', spreadsheet_name: 'Another responses file' },
        ]
        const directory = {
          data: ref(directoryState === 'ready' ? initialFiles : undefined),
          isError: ref(directoryState === 'error'),
          isFetching: ref(directoryState === 'loading'),
          picker: ref(directoryState === 'ready' ? { available: true } : undefined),
          refetch: () => Promise.resolve(),
        }
        globalThis.sheetsDirectory = directory
        const picker = { phase: ref(null), error: ref(null), dialogOpen: ref(false) }
        let externalDialog
        let resolveChoice
        const closeExternalDialog = () => {
          externalDialog?.remove()
          externalDialog = null
          picker.dialogOpen.value = false
        }
        const settleChoice = (id = null) => {
          closeExternalDialog()
          picker.phase.value = null
          const resolve = resolveChoice
          resolveChoice = null
          resolve?.(id)
        }
        picker.cancel = () => {
          picker.error.value = null
          settleChoice()
        }
        picker.choose = () => {
          if (picker.phase.value) return Promise.resolve(null)
          globalThis.fixtureCalls.push('picker-open')
          picker.error.value = null
          picker.phase.value = 'choosing'
          picker.dialogOpen.value = true
          const result = new Promise(resolve => { resolveChoice = resolve })
          nextTick(() => {
            externalDialog = document.createElement('section')
            externalDialog.setAttribute('role', 'dialog')
            externalDialog.setAttribute('aria-modal', 'true')
            externalDialog.setAttribute('aria-label', 'Synthetic Google Picker')
            externalDialog.style.cssText = 'position:fixed;inset:24px;z-index:10000;padding:24px;background:white;border:2px solid #777;overflow:auto'
            externalDialog.innerHTML = '<h2>Synthetic Google Picker — no Google network</h2><label>Search Google files<input aria-label="Search Google files" style="display:block;width:100%;border:1px solid;padding:12px;margin:16px 0"></label>'
            const addButton = (text, action) => {
              const button = document.createElement('button')
              button.textContent = text
              button.style.cssText = 'display:block;min-height:44px;margin:12px 0;padding:8px;border:1px solid'
              button.addEventListener('click', action)
              externalDialog.append(button)
            }
            addButton('Select synthetic spreadsheet', () => {
              closeExternalDialog()
              picker.phase.value = 'checking'
              globalThis.fixtureCalls.push('picker-verify')
            })
            addButton('Cancel Google Picker', () => settleChoice())
            addButton('Simulate Google error', () => {
              picker.error.value = translate('integrations.google_sheets.picker_error')
              settleChoice()
            })
            externalDialog.addEventListener('keydown', event => {
              if (event.key === 'Escape') { event.stopPropagation(); settleChoice() }
            })
            document.body.append(externalDialog)
            externalDialog.querySelector('input').focus()
          })
          return result
        }
        globalThis.finishPickerVerification = () => {
          directory.data.value = [
            ...(directory.data.value || []).filter(file => file.spreadsheet_id !== 'verified-file'),
            { spreadsheet_id: 'verified-file', spreadsheet_name: 'Verified synthetic spreadsheet' },
          ]
          directory.isError.value = false
          directory.isFetching.value = false
          settleChoice('verified-file')
        }
        const progressMode = document.documentElement.dataset.mode === 'progress'
        let currentDelivery = {
          ...saved, status: 'active', integration_id: 'google_sheets',
          data: { ...saved.data, columns: [], drive_integration_id: 11 },
          sheets_delivery_summary: { drive_waiting: 1 },
        }
        globalThis.finishSheetsDelivery = () => { currentDelivery = { ...currentDelivery, sheets_delivery_summary: {} } }
        const progressList = (_form, options = {}) => useQuery({
          queryKey: ['forms', 1, 'integrations'],
          queryFn: () => {
            globalThis.fixtureCalls.push('status-read')
            return Promise.resolve([currentDelivery])
          },
          initialData: [currentDelivery],
          refetchOnMount: false, retry: false,
          refetchInterval: integrationListRefreshInterval, refetchIntervalInBackground: false,
          ...options,
        })
        globalThis.fixtureCalls = []
        Object.assign(globalThis, {
          ref, reactive, computed, watch, inject, nextTick, onBeforeUnmount, onMounted, provide,
          useForm: values => reactive({ ...values, errors: new Errors() }),
          useI18n: () => ({
            t: translate,
            te: key => typeof lookup(key) === 'string',
            locale: ref(document.documentElement.lang),
          }),
          useFeatureFlagRef: () => ref(true),
          useSupport: () => ({ open: () => { globalThis.fixtureCalls.push('support-draft') } }),
          usePlanFeatureGate: () => ({ isAllowed: ref(true), guard: () => true }),
          useGoogleSheetsPicker: () => picker,
          useOAuth: () => ({
            providers: () => ({
              data: ref(setupMode ? [{ id: 9, provider: 'google', email: 'sheets-owner@example.test' }] : []),
              isLoading: ref(false), isError: ref(false), isFetching: ref(false),
              refetch: () => Promise.resolve(),
            }),
            canUseGoogleFiles: provider => provider.id === 9,
            connect: () => Promise.resolve(),
          }),
          useFormIntegrations: () => ({
            list: progressMode ? progressList : () => ({ data: ref([saved]), isFetching: ref(false), isError: ref(false) }),
            sheetsColumnAction: (_form, _id, action) => ({
              isPending: ref(false),
              mutateAsync: () => {
                globalThis.fixtureCalls.push(action)
                return Promise.reject({ data: { code: 'shared_tab', sharing_connections: [{
                  id: 72, form_slug: 'another-form', status: 'active',
                  form_title: document.documentElement.lang === 'he'
                    ? 'טופס נוסף עם שם ארוך שממשיך לכתוב לאותה לשונית'
                    : 'Another form with a long name that still writes to the same tab',
                }] } })
              },
            }),
          }),
        })
        const selected = ref(null)
        const pickerMode = document.documentElement.dataset.mode === 'picker'
        const ProgressFixture = {
          setup: () => {
            const { data } = progressList()
            return () => h('section', { class: 'mx-auto max-w-2xl p-4', 'aria-label': 'Google Sheets' }, [
              h('h2', { class: 'text-lg font-semibold' }, 'Google Sheets'),
              data.value[0].sheets_delivery_summary.drive_waiting
                ? h(DeliveryProgress, { integration: data.value[0], form: { id: 1, slug: 'synthetic-form' } })
                : h('p', { role: 'status', 'data-testid': 'delivery-complete' }, lookup('integrations.health.state.delivering')),
            ])
          },
        }
        const SetupFixture = {
          setup: () => {
            const pickerOpen = ref(false)
            const integrationKey = 'google_sheets'
            const restoreFocus = () => {}
            const editor = ref(null)
            provide('googleSheetsPickerOpen', pickerOpen)
            globalThis.attemptSheetsSave = () => {
              if (editor.value?.guardSave()) globalThis.fixtureCalls.push('save')
            }
            return () => {
              const externalPickerOpen = pickerOpen.value
              return [
              h('button', { 'data-testid': 'outside-wizard' }, 'Outside wizard'),
              h(Teleport, { to: 'body' }, h('div', {
                class: ${JSON.stringify(overlayClass)}, 'aria-hidden': 'true', 'data-testid': 'sheets-overlay',
              })),
              h(UModal, {
                open: true, title: 'Google Sheets', dismissible: false, close: false,
                modal: ${modalMode},
                content: ${modalContent},
                ui: ${modalUi},
              }, {
                body: () => h(Sheets, {
                  ref: editor, integration: {}, integrationData: draft,
                  form: { id: 1, slug: 'synthetic-form', title: 'Synthetic form', properties: [] },
                  onExternalPickerOpen: value => { pickerOpen.value = value },
                  onVnodeMounted: () => { globalThis.sheetsEditorMounts++ },
                }),
                footer: () => h(UButton, {
                  class: 'min-h-11 max-w-full', ui: { label: 'whitespace-normal' },
                  label: translate('integrations.google_sheets.save_connection'),
                  onClick: globalThis.attemptSheetsSave,
                }),
              }),
              ]
            }
          },
        }
        const app = createApp({ render: () => setupMode ? h(SetupFixture) : progressMode ? h(ProgressFixture) : h(UModal, {
          open: true, title: 'Google Sheets', ui: { content: 'sm:max-w-2xl' },
        }, { body: () => pickerMode ? h('div', [
          h(SpreadsheetLink, {
            spreadsheets: Array.from({ length: 10 }, (_, index) => ({
              spreadsheet_id: 'file-' + index, spreadsheet_name: 'Same file name',
            })),
            selectedId: selected.value,
            onSelect: id => { selected.value = id },
          }),
          h('p', { 'data-testid': 'selected-file' }, selected.value),
        ]) : h(Sheets, {
          integration: {}, form: { id: 1, slug: 'synthetic-form', properties: [
            { id: 'lines', name: 'Items', type: 'repeater', repeater: { fields: [{ id: 'amount', name: 'Amount', type: 'number' }] } },
          ] },
          integrationData: draft, formIntegration: saved, formIntegrationId: 51,
        }) }) })
        app.use(VueQueryPlugin, { queryClient: new QueryClient() })
        app.config.globalProperties.$t = translate
        app.component('UButton', UButton)
        app.component('UAlert', UAlert)
        app.component('UModal', UModal)
        app.component('UCheckbox', { render: () => h('input', { type: 'checkbox' }) })
        app.component('Icon', { render: () => h('span', { 'aria-hidden': 'true' }) })
        app.component('USkeleton', { render: () => h('div', { class: 'h-16 rounded bg-neutral-100' }) })
        app.component('InputHelp', { setup: (_, { slots }) => () => h('p', { class: 'mt-1 text-sm text-neutral-600' }, slots.default?.()) })
        const getField = (form, name) => name?.split('.').reduce((node, key) => node?.[key], form)
        const setField = (form, name, value) => {
          if (!form || !name) return
          const keys = name.split('.')
          const last = keys.pop()
          keys.reduce((node, key) => node[key], form)[last] = value
        }
        app.component('FlatSelectInput', {
          props: ['form', 'name', 'label', 'options'],
          setup: (props, { slots }) => () => h('fieldset', { class: 'my-4 space-y-2', 'aria-label': props.label }, [
            h('legend', { class: 'mb-2 text-sm font-semibold' }, props.label),
            ...props.options.map(option => h('label', {
              class: 'flex min-h-11 items-center gap-3 rounded border border-neutral-300 p-3 text-sm',
            }, [
              h('input', {
                type: 'radio', name: props.name, value: option.value,
                checked: getField(props.form, props.name) === option.value,
                onChange: () => setField(props.form, props.name, option.value),
              }),
              slots.option?.({ option }) || option.name,
            ])),
          ]),
        })
        app.component('TextInput', {
          props: ['form', 'name', 'label', 'help', 'placeholder', 'dir'],
          emits: ['input-filled'],
          setup: (props, { emit }) => () => h('div', { class: 'mb-3' }, [
            h('label', { for: props.name, class: 'block text-sm font-medium mb-1' }, props.label),
            h('input', {
              id: props.name, dir: props.dir, value: props.form[props.name], placeholder: props.placeholder,
              class: 'w-full min-h-11 rounded border border-neutral-300 bg-white px-3 text-base text-neutral-900',
              onInput: event => { props.form[props.name] = event.target.value },
              onKeydown: event => { if (event.key === 'Enter') { event.preventDefault(); emit('input-filled') } },
            }),
            h('p', { class: 'mt-1 text-sm text-neutral-600' }, props.help),
            props.form.errors.has(props.name)
              ? h('p', { role: 'alert', class: 'mt-1 text-sm text-red-700' }, props.form.errors.get(props.name)) : null,
          ]),
        })
        app.component('SelectInput', {
          props: ['form', 'name', 'label', 'options', 'searchable', 'placeholder', 'help'],
          setup: (props, { slots }) => {
            const search = ref('')
            return () => h('div', { class: 'min-w-0 text-sm' }, [
              props.searchable ? h('input', {
                'aria-label': props.label + ' search', placeholder: props.placeholder,
                class: 'mb-2 block min-h-11 w-full rounded border border-neutral-300 px-3',
                value: search.value, onInput: event => { search.value = event.target.value },
              }) : null,
              h('label', { class: 'block' }, [
                props.label, h('select', {
                  value: getField(props.form, props.name) ?? '',
                  class: 'block min-h-11 w-full rounded border border-neutral-300 p-2',
                  onChange: event => setField(props.form, props.name, event.target.value),
                }, [
                  h('option', { value: '', disabled: true }, props.placeholder || '—'),
                  ...props.options.filter(option => option.name.toLowerCase().includes(search.value.toLowerCase()))
                    .map(option => h('option', { value: option.value }, option.name)),
                ]),
              ]),
              slots.help?.(),
              props.help ? h('p', { class: 'mt-1 text-sm text-neutral-600' }, props.help) : null,
            ])
          },
        })
        app.component('ToggleSwitchInput', {
          props: ['label', 'help'],
          setup: props => () => h('div', { class: 'text-sm' }, [
            h('label', [h('input', { type: 'checkbox', class: 'me-2' }), props.label]),
            h('p', { class: 'mt-1 text-neutral-600' }, props.help),
          ]),
        })
        installUiColors()
        app.mount('#app')
      `,
    },
    bundle: true,
    write: false,
    format: 'iife',
    plugins: [{
      name: 'sheets-guidance-fixture',
      setup(builder) {
        builder.onResolve({ filter: /(?:IntegrationWrapper|GoogleSheetsFileLinks|GoogleSheetsRowPreview)\.vue$/ },
          ({ path }) => ({ path: basename(path), namespace: 'fixture' }))
        builder.onResolve({ filter: /useGoogleSheetsDestinations\.js$/ },
          () => ({ path: 'destinations', namespace: 'fixture' }))
        builder.onResolve({ filter: /\/(?:Icon|Avatar|Link|LinkBase)\.vue$/ },
          ({ path }) => ({ path: basename(path), namespace: 'fixture' }))
        builder.onLoad({ filter: /.*/, namespace: 'fixture' }, ({ path }) => ({
          contents: path === 'destinations'
            ? `import { ref } from 'vue';
               export const useGoogleSheetsDestinations = () => ({
                 spreadsheets: () => globalThis.sheetsDirectory,
                 tabs: () => ({ data: ref({ sheets: [{ id: 0, name: 'Existing tab' }] }), isError: ref(false), isFetching: ref(false), refetch: () => Promise.resolve() }),
               });`
            : path === 'Link.vue'
              ? `export default { inheritAttrs: false, props: ['to', 'href', 'target', 'rel', 'type', 'disabled', 'custom'],
                  setup: (p, { attrs, slots }) => () => slots.default?.({ ...attrs, active: false, href: p.to || p.href, target: p.target, rel: p.rel, type: p.type || 'button', disabled: p.disabled }) };`
              : path === 'LinkBase.vue'
                ? `import { h } from 'vue'; export default { inheritAttrs: false,
                    setup: (_, { attrs, slots }) => () => h(attrs.href ? 'a' : 'button', attrs, slots.default?.()) };`
                : path === 'IntegrationWrapper.vue'
                  ? `import { h } from 'vue'; export default {
                      props: ['modelValue'],
                      setup: (props, { slots }) => () => h('div', [
                        document.documentElement.dataset.mode === 'setup'
                          ? h('label', { class: 'mb-4 flex min-h-11 items-center gap-2 text-sm' }, [
                            h('input', { type: 'checkbox', checked: props.modelValue.status === 'active',
                              onChange: event => { props.modelValue.status = event.target.checked ? 'active' : 'inactive' } }),
                            'Connection active',
                          ]) : null,
                        slots.default?.(),
                      ]),
                    };`
                  : `import { h } from 'vue'; export default { render: () => h('span', { 'aria-hidden': 'true' }) };`,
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
               export const useState = (_key, init) => ({ value: init?.() });
               export const defineNuxtPlugin = plugin => plugin;
               export const useNuxtApp = () => ({ isHydrating: false, payload: { serverRendered: false } });
               export const useHead = ({ style = [] }) => style.forEach(entry => {
                 const element = document.createElement('style');
                 element.textContent = typeof entry.innerHTML === 'function' ? entry.innerHTML() : entry.innerHTML;
                 document.head.append(element);
               });`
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
            id: 'guidance-' + basename(path, '.vue'), inlineTemplate: true, genDefaultAs: 'Component',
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
  const appCss = readFileSync(cssPath, 'utf8')
    .replace('@import "@nuxt/ui";', '@import "@nuxt/ui";\n@import "../.nuxt/ui.css";')
  styles = (await postcss([tailwind({ base: clientRoot })])
    .process(appCss, { from: cssPath })).css
  if (process.env.INTEGRATION_SCREENSHOT_DIR) {
    writeFileSync(resolve(process.env.INTEGRATION_SCREENSHOT_DIR, 'sheets-guidance-preview.html'),
      `<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8"><style>${styles}</style></head><body><div id="app"></div><script>${bundle.replace(/<\/script/gi, '<\\/script')}</script></body></html>`)
    writeFileSync(resolve(process.env.INTEGRATION_SCREENSHOT_DIR, 'sheets-progress-preview.html'),
      `<!doctype html><html lang="he" dir="rtl" data-mode="progress"><head><meta charset="utf-8"><style>${styles}</style></head><body><div id="app"></div><script>${bundle.replace(/<\/script/gi, '<\\/script')}</script></body></html>`)
    writeFileSync(resolve(process.env.INTEGRATION_SCREENSHOT_DIR, 'sheets-setup-preview.html'),
      `<!doctype html><html lang="he" dir="rtl" data-mode="setup"><head><meta charset="utf-8"><style>${styles}</style></head><body><div id="app"></div><script>${bundle.replace(/<\/script/gi, '<\\/script')}</script></body></html>`)
  }
  browser = process.env.PLAYWRIGHT_CDP_URL
    ? await chromium.connectOverCDP(process.env.PLAYWRIGHT_CDP_URL)
    : await chromium.launch({ channel: process.env.PLAYWRIGHT_CHROMIUM_CHANNEL })
}, 120_000)

afterAll(async () => { await browser?.close() })

async function openSetup(page: Page, language: string, directory = 'ready') {
  page.setDefaultTimeout(10_000)
  await page.route('**/*', route => route.abort())
  await page.setContent(`<!doctype html><html lang="${language}" dir="${language === 'he' ? 'rtl' : 'ltr'}" data-mode="setup" data-directory="${directory}"><head><meta charset="utf-8"><style>${styles}</style></head><body><div id="app"></div></body></html>`)
  await page.addScriptTag({ content: bundle })
  const dialog = page.getByRole('dialog', { name: 'Google Sheets', exact: true })
  await dialog.waitFor()
  const overlayZ = await page.getByTestId('sheets-overlay').evaluate(node => Number(getComputedStyle(node).zIndex))
  const contentZ = await dialog.evaluate(node => Number(getComputedStyle(node).zIndex))
  expect(contentZ).toBeGreaterThan(overlayZ)
  await expect.poll(() => page.evaluate(() => globalThis.sheetsDraft.oauth_id)).toBe(9)
}

async function screenshotSetup(page: Page, language: string, width: number, state: string) {
  if (process.env.INTEGRATION_SCREENSHOT_DIR && language === 'he' && [390, 1280].includes(width)) {
    await page.screenshot({ path: resolve(process.env.INTEGRATION_SCREENSHOT_DIR, `sheets-setup-${state}-${width}.png`) })
  }
}

describe('Sheets connection and removal guidance in real dialogs', () => {
  it.each([320, 390, 1280])('traps wizard focus before and after the separate Google Picker at %ipx', async width => {
    const observations = []
    for (const language of ['he', 'en']) {
      const messages = (language === 'he' ? he : en).integrations.google_sheets
      const page = await browser.newPage({ viewport: { width, height: 1000 } })
      try {
        await openSetup(page, language)
        const dialog = page.getByRole('dialog', { name: 'Google Sheets', exact: true })
        const first = dialog.getByRole('checkbox', { name: 'Connection active', exact: true })
        const last = dialog.getByRole('button', { name: messages.save_connection, exact: true })
        const boundary = async () => {
          await last.focus()
          await page.keyboard.press('Tab')
          const forwardLoop = await first.evaluate(node => node === document.activeElement)
          await first.focus()
          await page.keyboard.press('Shift+Tab')
          const backwardLoop = await last.evaluate(node => node === document.activeElement)
          await first.focus()
          await page.getByTestId('outside-wizard').evaluate(node => node.focus())
          const blocksOutsideFocus = await dialog.evaluate(node => node.contains(document.activeElement))
          return { forwardLoop, backwardLoop, blocksOutsideFocus }
        }
        const before = await boundary()
        await dialog.getByRole('radio', { name: messages.destination_existing }).focus()
        await page.keyboard.press('Space')
        const browse = dialog.getByTestId('sheets-browse-google')
        await browse.focus()
        await page.keyboard.press('Enter')
        const pickerDialog = page.getByRole('dialog', { name: 'Synthetic Google Picker', exact: true })
        const input = pickerDialog.getByRole('textbox', { name: 'Search Google files', exact: true })
        await pickerDialog.waitFor()
        await expect.poll(() => input.evaluate(node => node === document.activeElement)).toBe(true)
        await page.keyboard.type('Keyboard reaches Google')
        const pickerAcceptsKeyboard = await input.inputValue() === 'Keyboard reaches Google'
        await page.keyboard.press('Escape')
        await pickerDialog.waitFor({ state: 'detached' })
        await expect.poll(() => browse.evaluate(node => node === document.activeElement)).toBe(true)
        const after = await boundary()
        observations.push({
          language, before, pickerAcceptsKeyboard, after,
          editorMounts: await page.evaluate(() => globalThis.sheetsEditorMounts),
        })
      } finally {
        await page.close()
      }
    }
    expect(observations).toEqual(['he', 'en'].map(language => ({
      language,
      before: { forwardLoop: true, backwardLoop: true, blocksOutsideFocus: true },
      pickerAcceptsKeyboard: true,
      after: { forwardLoop: true, backwardLoop: true, blocksOutsideFocus: true },
      editorMounts: 1,
    })))
  })

  it.each([320, 390, 1280])('keeps new-file setup available while the directory loads or fails at %ipx', async width => {
    for (const language of ['he', 'en']) {
      for (const directory of ['loading', 'error']) {
        const messages = (language === 'he' ? he : en).integrations.google_sheets
        const page = await browser.newPage({ viewport: { width, height: 1000 } })
        const errors: string[] = []
        page.on('pageerror', error => errors.push(error.message))
        try {
          await openSetup(page, language, directory)
          const dialog = page.getByRole('dialog', { name: 'Google Sheets', exact: true })
          expect(await dialog.getByText('sheets-owner@example.test', { exact: true }).isVisible()).toBe(true)
          expect(await dialog.getByRole('radio', { name: messages.destination_new }).isChecked()).toBe(true)
          expect(await dialog.getByTestId('sheets-save-summary').textContent()).toContain('Synthetic form')
          expect(await dialog.getByTestId('sheets-browse-google').count()).toBe(0)
          await screenshotSetup(page, language, width, `new-${directory}`)
          await dialog.getByRole('button', { name: messages.save_connection, exact: true }).click()
          expect(await page.evaluate(() => globalThis.fixtureCalls)).toEqual(['save'])
          await dialog.getByRole('radio', { name: messages.destination_existing }).check()
          await dialog.getByRole('button', { name: messages.save_connection, exact: true }).click()
          expect(await dialog.getByRole('alert').filter({ hasText: messages.choose_file }).isVisible()).toBe(true)
          expect(await page.evaluate(() => globalThis.fixtureCalls)).toEqual(['save'])
          if (directory === 'loading') {
            expect(await dialog.getByText(messages.loading_files, { exact: true }).count()).toBe(1)
          } else {
            expect(await dialog.getByTestId('sheets-destinations-retry').isVisible()).toBe(true)
          }
          await dialog.getByRole('radio', { name: messages.destination_new }).check()
          await dialog.getByRole('button', { name: messages.save_connection, exact: true }).click()
          expect(await page.evaluate(() => globalThis.fixtureCalls)).toEqual(['save', 'save'])
          expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
          expect(await dialog.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true)
          expect(errors).toEqual([])
        } finally {
          await page.close()
        }
      }
    }
  })

  it.each([320, 390, 1280])('hands keyboard focus to Google Picker and preserves the verified draft at %ipx', async width => {
    for (const language of ['he', 'en']) {
      const messages = (language === 'he' ? he : en).integrations.google_sheets
      const page = await browser.newPage({ viewport: { width, height: 1000 } })
      const errors: string[] = []
      page.on('pageerror', error => errors.push(error.message))
      try {
        await openSetup(page, language)
        const dialog = page.getByRole('dialog', { name: 'Google Sheets', exact: true })
        expect(await dialog.getAttribute('aria-modal')).toBe('true')
        expect(await dialog.getByRole('radio', { name: messages.destination_new }).isChecked()).toBe(true)
        expect(await dialog.getByText('sheets-owner@example.test', { exact: true }).isVisible()).toBe(true)
        await screenshotSetup(page, language, width, 'new')
        await dialog.getByRole('radio', { name: messages.destination_existing }).focus()
        await page.keyboard.press('Space')
        const browse = dialog.getByTestId('sheets-browse-google')
        expect(await browse.isVisible()).toBe(true)
        expect(await browse.isEnabled()).toBe(true)
        await expect.poll(async () => (await browse.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44)
        const disclosure = dialog.locator('summary').filter({ hasText: messages.spreadsheet_link_disclosure })
        expect(await disclosure.evaluate(node => (node.parentElement as HTMLDetailsElement).open)).toBe(false)
        expect(await dialog.getByRole('button', { name: messages.spreadsheet_link_action }).isVisible()).toBe(false)
        const save = dialog.getByRole('button', { name: messages.save_connection, exact: true })
        await save.focus()
        await page.keyboard.press('Enter')
        expect(await dialog.getByRole('alert').filter({ hasText: messages.choose_file }).isVisible()).toBe(true)
        expect(await page.evaluate(() => globalThis.fixtureCalls)).toEqual([])
        await screenshotSetup(page, language, width, 'existing')

        // The existing form-input adapters are intentionally lightweight; this
        // checks that the real editor supplies searchable, bound fallback data.
        const search = dialog.getByRole('textbox', { name: messages.spreadsheet_label + ' search', exact: true })
        await search.fill('Existing project')
        const files = dialog.getByRole('combobox', { name: messages.spreadsheet_label, exact: true })
        expect(await files.locator('option').allTextContents()).toContain('Existing project responses')
        expect(await files.locator('option').allTextContents()).not.toContain('Another responses file')
        await files.selectOption('known-file')
        const preview = dialog.getByRole('link', { name: messages.spreadsheet_preview, exact: true })
        expect(await preview.getAttribute('href')).toBe('https://docs.google.com/spreadsheets/d/known-file/edit')
        const tabs = dialog.getByRole('combobox', { name: messages.tab_label, exact: true })
        expect(await tabs.inputValue()).toBe('new')
        await tabs.selectOption('0')
        expect(await page.evaluate(() => globalThis.sheetsDraft.data.sheet_id)).toBe(0)
        await search.fill('')
        await dialog.getByRole('checkbox', { name: 'Connection active', exact: true }).focus()
        await page.keyboard.press('Space')

        await browse.focus()
        await page.keyboard.press('Enter')
        const pickerDialog = page.getByRole('dialog', { name: 'Synthetic Google Picker', exact: true })
        const pickerSearch = pickerDialog.getByRole('textbox', { name: 'Search Google files', exact: true })
        await pickerDialog.waitFor()
        await expect.poll(() => pickerSearch.evaluate(node => node === document.activeElement)).toBe(true)
        expect(await dialog.getAttribute('aria-modal')).toBe('false')
        await page.keyboard.type('Synthetic spreadsheet')
        expect(await pickerSearch.inputValue()).toBe('Synthetic spreadsheet')
        await screenshotSetup(page, language, width, 'external-picker')
        await page.keyboard.press('Tab')
        expect(await pickerDialog.getByRole('button', { name: 'Select synthetic spreadsheet', exact: true })
          .evaluate(node => node === document.activeElement)).toBe(true)
        await page.keyboard.press('Enter')
        await pickerDialog.waitFor({ state: 'detached' })
        await dialog.getByRole('button', { name: messages.picker_checking, exact: true }).waitFor()
        expect(await page.evaluate(() => globalThis.sheetsDraft.data.spreadsheet_id)).toBe('known-file')
        await save.focus()
        await page.keyboard.press('Enter')
        expect(await dialog.getByRole('alert').filter({ hasText: messages.wait_for_picker }).isVisible()).toBe(true)
        expect(await page.evaluate(() => globalThis.fixtureCalls)).toEqual(['picker-open', 'picker-verify'])
        await page.evaluate(() => globalThis.finishPickerVerification())
        await expect.poll(() => page.evaluate(() => globalThis.sheetsDraft.data.spreadsheet_id)).toBe('verified-file')
        await expect.poll(() => browse.evaluate(node => node === document.activeElement)).toBe(true)
        expect(await dialog.getAttribute('aria-modal')).toBe('true')
        expect(await preview.getAttribute('href')).toBe('https://docs.google.com/spreadsheets/d/verified-file/edit')
        expect(await dialog.getByRole('status').filter({ hasText: 'Verified synthetic spreadsheet' }).isVisible()).toBe(true)
        expect(await tabs.inputValue()).toBe('new')
        expect(await page.evaluate(() => globalThis.sheetsDraft.data.sheet_id)).toBe(null)
        expect(await page.evaluate(() => globalThis.sheetsEditorMounts)).toBe(1)
        await screenshotSetup(page, language, width, 'verified')
        const draft = await page.evaluate(() => JSON.parse(JSON.stringify(globalThis.sheetsDraft)))
        expect(draft.oauth_id).toBe(9)
        expect(draft.status).toBe('inactive')

        for (const outcome of ['cancel', 'error']) {
          await browse.focus()
          await page.keyboard.press('Enter')
          await pickerDialog.waitFor()
          await expect.poll(() => pickerSearch.evaluate(node => node === document.activeElement)).toBe(true)
          if (outcome === 'cancel') {
            await page.keyboard.press('Escape')
          } else {
            await pickerDialog.getByRole('button', { name: 'Simulate Google error', exact: true }).click()
          }
          await pickerDialog.waitFor({ state: 'detached' })
          await expect.poll(() => browse.evaluate(node => node === document.activeElement)).toBe(true)
          expect(await page.evaluate(() => JSON.parse(JSON.stringify(globalThis.sheetsDraft)))).toEqual(draft)
          expect(await page.evaluate(() => globalThis.sheetsEditorMounts)).toBe(1)
          expect(await dialog.isVisible()).toBe(true)
        }
        expect(await dialog.getByRole('alert').filter({ hasText: messages.picker_error }).isVisible()).toBe(true)
        expect(await page.evaluate(() => globalThis.fixtureCalls.includes('save'))).toBe(false)
        await screenshotSetup(page, language, width, 'error-preserved')
        await save.focus()
        await page.keyboard.press('Enter')
        expect(await page.evaluate(() => globalThis.fixtureCalls)).toEqual([
          'picker-open', 'picker-verify', 'picker-open', 'picker-open', 'save',
        ])
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
        expect(await dialog.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true)
        if (width >= 390) {
          await page.evaluate(() => { document.documentElement.style.fontSize = '32px' })
          expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
          expect(await dialog.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true)
        }
        expect(errors).toEqual([])
      } finally {
        await page.close()
      }
    }
  })

  it.each([320, 390, 1280])('explains automatic file checks and refreshes to success without a resend at %ipx', async width => {
    for (const language of ['he', 'en']) {
      const messages = (language === 'he' ? he : en).integrations.google_sheets
      const page = await browser.newPage({ viewport: { width, height: 1000 } })
      const errors: string[] = []
      page.on('pageerror', error => errors.push(error.message))
      try {
        await page.clock.install()
        await page.route('**/*', route => route.abort())
        await page.setContent(`<!doctype html><html lang="${language}" dir="${language === 'he' ? 'rtl' : 'ltr'}" data-mode="progress"><head><meta charset="utf-8"><style>${styles}</style></head><body><div id="app"></div></body></html>`)
        await page.addScriptTag({ content: bundle })
        const progress = page.getByTestId('sheets-delivery-progress')
        await progress.waitFor()
        expect(await progress.getByText(messages.file_links_waiting_help, { exact: true }).isVisible()).toBe(true)
        const refresh = progress.getByRole('button', { name: messages.delivery_refresh })
        await refresh.focus()
        expect(await refresh.evaluate(node => node === document.activeElement)).toBe(true)
        expect((await refresh.boundingBox())!.height).toBeGreaterThanOrEqual(44)
        await progress.getByRole('button', { name: messages.delivery_waiting_support }).click()
        expect(await page.evaluate(() => globalThis.fixtureCalls)).toEqual(['support-draft'])
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
        await page.evaluate(() => { document.documentElement.style.fontSize = '32px' })
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
        await page.evaluate(() => { document.documentElement.style.fontSize = '' })
        if (process.env.INTEGRATION_SCREENSHOT_DIR && language === 'he' && [390, 1280].includes(width)) {
          await page.screenshot({ path: resolve(process.env.INTEGRATION_SCREENSHOT_DIR, `sheets-auto-check-${width}.png`) })
        }
        await page.evaluate(() => globalThis.finishSheetsDelivery())
        await page.clock.fastForward(15000)
        await page.getByTestId('delivery-complete').waitFor()
        expect(await page.evaluate(() => globalThis.fixtureCalls)).toEqual(['support-draft', 'status-read'])
        await page.clock.fastForward(30000)
        expect(await page.evaluate(() => globalThis.fixtureCalls)).toEqual(['support-draft', 'status-read'])
        expect(errors).toEqual([])
      } finally {
        await page.close()
      }
    }
  })

  it.each([320, 390, 1280])('lets the owner identify a same-named file by link at %ipx', async width => {
    for (const language of ['he', 'en']) {
      const messages = (language === 'he' ? he : en).integrations.google_sheets
      const page = await browser.newPage({ viewport: { width, height: 1000 } })
      const errors: string[] = []
      page.on('pageerror', error => errors.push(error.message))
      try {
        await page.route('**/*', route => route.abort())
        await page.setContent(`<!doctype html><html lang="${language}" dir="${language === 'he' ? 'rtl' : 'ltr'}" data-mode="picker"><head><style>${styles}</style></head><body><div id="app"></div></body></html>`)
        await page.addScriptTag({ content: bundle })
        const dialog = page.getByRole('dialog', { name: 'Google Sheets', exact: true })
        const disclosure = dialog.locator('summary').filter({ hasText: messages.spreadsheet_link_disclosure })
        await disclosure.focus()
        await page.keyboard.press('Enter')
        const input = dialog.getByRole('textbox', { name: messages.spreadsheet_link_label })
        await input.fill('https://docs.google.com/spreadsheets/d/unavailable/edit')
        await dialog.getByRole('button', { name: messages.spreadsheet_link_action }).click()
        expect(await dialog.getByRole('alert').textContent()).toBe(messages.spreadsheet_link_unavailable)
        expect(await dialog.getByTestId('selected-file').textContent()).toBe('')
        await input.fill('https://docs.google.com/spreadsheets/d/file-7/edit#gid=42')
        await input.press('Enter')
        await dialog.getByRole('status').waitFor()
        expect(await dialog.getByTestId('selected-file').textContent()).toBe('file-7')
        expect(await dialog.getByRole('status').textContent()).toBe(messages.spreadsheet_link_selected)
        expect(await page.evaluate(() => globalThis.fixtureCalls)).toEqual([])
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
        expect(await dialog.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true)
        expect(errors).toEqual([])
        if (process.env.INTEGRATION_SCREENSHOT_DIR && language === 'he' && [390, 1280].includes(width)) {
          await page.screenshot({ path: resolve(process.env.INTEGRATION_SCREENSHOT_DIR, `sheets-link-picker-${width}.png`) })
        }
      } finally {
        await page.close()
      }
    }
  })

  it.each([320, 390, 1280])('keeps the safe next actions readable and keyboard-accessible at %ipx', async width => {
    for (const language of ['he', 'en']) {
      const messages = (language === 'he' ? he : en).integrations.google_sheets
      const page = await browser.newPage({ viewport: { width, height: 1000 } })
      const errors: string[] = []
      page.on('pageerror', error => errors.push(error.message))
      try {
        await page.route('**/*', route => route.abort())
        await page.setContent(`<!doctype html><html lang="${language}" dir="${language === 'he' ? 'rtl' : 'ltr'}"><head><meta charset="utf-8"><style>${styles}</style></head><body><div id="app"></div></body></html>`)
        await page.addScriptTag({ content: bundle })
        const dialog = page.getByRole('dialog', { name: 'Google Sheets', exact: true })
        await dialog.waitFor()
        const create = dialog.getByRole('link', { name: messages.new_connection_action })
        expect(await create.getAttribute('href')).toBe('/forms/synthetic-form/show/integrations?integration=google_sheets')
        expect(await create.getAttribute('target')).toBe('_blank')
        await create.focus()
        expect(await create.evaluate(node => node === document.activeElement)).toBe(true)
        expect(await page.evaluate(() => globalThis.fixtureCalls)).toEqual([])
        expect(await dialog.getByText(messages.locked_help, { exact: true }).isVisible()).toBe(true)
        const check = dialog.getByRole('button', { name: messages.removal_check })
        expect(await check.isVisible()).toBe(false)
        const disclosure = dialog.locator('summary')
        await disclosure.focus()
        await page.keyboard.press('Enter')
        await check.click()
        const warning = dialog.getByTestId('sheets-shared-tab-warning')
        await warning.waitFor()
        expect(await warning.getByText(messages.removal_shared_help, { exact: true }).isVisible()).toBe(true)
        const connection = warning.getByRole('link')
        expect(await connection.getAttribute('href')).toBe('/forms/another-form/show/integrations?integration=google_sheets&edit=72')
        expect(await connection.getAttribute('target')).toBe('_blank')
        await connection.focus()
        expect(await connection.evaluate(node => node === document.activeElement)).toBe(true)
        expect(await page.evaluate(() => globalThis.fixtureCalls)).toEqual(['preflight'])
        expect(await page.getByRole('dialog').count()).toBe(1)
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
        expect(await dialog.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true)
        expect(errors).toEqual([])
        if (process.env.INTEGRATION_SCREENSHOT_DIR && language === 'he' && [390, 1280].includes(width)) {
          await page.screenshot({ path: resolve(process.env.INTEGRATION_SCREENSHOT_DIR, `sheets-guidance-${width}.png`) })
        }
      } finally {
        await page.close()
      }
    }
  })
})
