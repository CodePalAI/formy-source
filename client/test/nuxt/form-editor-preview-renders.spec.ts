// @vitest-environment nuxt
import { describe, expect, it, beforeEach, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { defineComponent, h, nextTick, reactive, ref, shallowRef } from 'vue'
import { SelectContent, SelectItem, SelectItemText, SelectPortal, SelectRoot, SelectTrigger, SelectValue, SelectViewport } from 'reka-ui'
import { useFormStructure } from '../../lib/forms/composables/useFormStructure'

/**
 * Third of the mount smoke tests, written after a `<script setup>` line that
 * no check in the repository ever executed took down every public form with a
 * phone field.
 *
 * This component hosts the editor's PDF preview: it owns page navigation, the
 * download button, and the snapshot reconciliation that feeds
 * `buildPdfDocument`. Its collaborators are well covered on their own —
 * `form-pdf-download.test.ts`, `measured-pagination.test.ts`, and the
 * `PdfDocumentRenderer` mount test beside this one — but nothing had ever
 * instantiated the component that wires them together.
 *
 * The store is the real `working_form` store rather than a hand-written stub.
 * The component reads a dozen fields off it, and a stub shaped to today's
 * dozen would quietly stop covering anything the moment a thirteenth appears.
 */

vi.mock('~/composables/useCrisp.js', () => ({
  useCrisp: () => ({ hideChat: vi.fn(), showChat: vi.fn() }),
}))

vi.mock('~/composables/query/useCurrentWorkspace', () => ({
  useCurrentWorkspace: () => ({ current: ref(null) }),
}))

// Stubs replace a component at render, not at import, so the static
// `OpenCompleteForm` import still pulls the whole respondent tree in — and
// with it the Stripe composables, whose `useI18n` auto-import unimport cannot
// resolve under the nuxt test environment. The full respondent form is not
// what this file is testing, so the module is cut here.
vi.mock('../../components/open/forms/OpenCompleteForm.vue', () => ({
  default: { name: 'OpenCompleteForm', template: '<div class="open-complete-form-stub" />' },
}))

const form = {
  id: 257,
  slug: 'bgu-dorm-consent',
  title: 'הסכמה רשות לאיכסון סטודנט במעונות',
  presentation_style: 'classic',
  properties: [
    { id: 'intro', type: 'nf-text', name: 'Intro', content: `<p>${'א'.repeat(1200)}</p>` },
    { id: 'name', type: 'text', name: 'שם ומשפחה', width: '1/2' },
    { id: 'date', type: 'date', name: 'תאריך', width: '1/2' },
    { id: 'phone', type: 'phone_number', name: 'טלפון נייד', width: '1/3' },
    { id: 'brk', type: 'nf-page-break', name: 'מעבר עמוד' },
    { id: 'terms', type: 'nf-text', name: 'Terms', content: '<p>תנאים</p>' },
  ],
}

let FormEditorPreview: unknown
let useWorkingFormStore: unknown
const scrollPreview = vi.fn()

const PageSelect = defineComponent({
  props: ['modelValue', 'items', 'disabled', 'portal'],
  emits: ['update:modelValue'],
  template: `
    <select :value="modelValue" :disabled="disabled" @change="$emit('update:modelValue', Number($event.target.value))">
      <option v-for="item in items" :key="item.value" :value="item.value">{{ item.label }}</option>
    </select>
  `,
})

function createPreviewManager() {
  const config = ref({
    ...structuredClone(form),
    properties: [
      { id: 'first', type: 'text', name: 'First', required: true },
      { id: 'break-one', type: 'nf-page-break', name: 'Page break', hidden: false },
      { id: 'second', type: 'text', name: 'Second' },
      { id: 'break-two', type: 'nf-page-break', name: 'Page break', hidden: false },
      { id: 'third', type: 'text', name: 'Third' },
    ],
  })
  const state = reactive({ currentPage: 0, isProcessing: false, isUploading: false })
  const data = ref({ first: '', second: 'Sample answer', third: '' })
  const structure = shallowRef(useFormStructure(config, state, data, {
    getState: (field: { hidden?: boolean }) => ({ hidden: Boolean(field.hidden) }),
  }))
  return { config, state, data, structure, nextPage: vi.fn(), previousPage: vi.fn() }
}

beforeEach(async () => {
  setActivePinia(createPinia())
  scrollPreview.mockClear()
  vi.stubGlobal('useI18n', () => ({
    locale: ref('he'),
    t: (key: string, values?: { current: number; total: number }) => key === 'forms.page_announcement'
      ? `Page ${values?.current} of ${values?.total}`
      : key,
  }))
  // jsdom has no layout, so these never exist. The preview calls both from
  // lifecycle hooks, where a throw surfaces as an unhandled rejection instead
  // of a failing assertion.
  Element.prototype.scrollIntoView = vi.fn()
  window.matchMedia = window.matchMedia ?? (() => ({
    matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn(),
  }))
  // Nuxt UI installs `defineShortcuts` as an auto-import via its runtime
  // plugin, which does not run under the test environment.
  vi.stubGlobal('defineShortcuts', vi.fn())

  ;({ default: FormEditorPreview } = await import(
    '../../components/open/forms/components/form-components/FormEditorPreview.vue'
  ))
  ;({ useWorkingFormStore } = await import('~/stores/working_form'))
})

// The nuxt project drops @nuxt/ui, and `PageSelect` above never teleports, so
// it cannot see where the menu goes. This mirrors USelect's own wiring: its
// `portal` prop becomes reka-ui's `SelectPortal` target the way Nuxt UI's
// `usePortal` does it (`true` means body, `false` renders in place).
const RekaPageSelect = defineComponent({
  name: 'RekaPageSelect',
  inheritAttrs: false,
  props: {
    modelValue: { type: Number, default: undefined },
    items: { type: Array, default: () => [] },
    disabled: { type: Boolean, default: false },
    portal: { type: null, default: true },
  },
  emits: ['update:modelValue'],
  setup(props, { emit, attrs }) {
    return () => h(SelectRoot, {
      'modelValue': props.modelValue,
      'disabled': props.disabled,
      'onUpdate:modelValue': (value: unknown) => emit('update:modelValue', value),
    }, {
      default: () => [
        h(SelectTrigger, { 'aria-label': attrs['aria-label'] }, { default: () => h(SelectValue) }),
        h(SelectPortal, {
          to: typeof props.portal === 'boolean' ? 'body' : props.portal,
          disabled: props.portal === false,
        }, {
          default: () => h(SelectContent, { position: 'popper' }, {
            default: () => h(SelectViewport, null, {
              default: () => (props.items as Array<{ label: string, value: number }>).map(item => h(
                SelectItem,
                { key: item.value, value: item.value },
                { default: () => h(SelectItemText, null, { default: () => item.label }) },
              )),
            }),
          }),
        }),
      ],
    })
  },
})

function mountPreview(
  props: Record<string, unknown> = {},
  manager?: ReturnType<typeof createPreviewManager>,
  nativeScroll = false,
  { select = PageSelect as unknown, errorHandler }: { select?: unknown, errorHandler?: (error: unknown) => void } = {},
) {
  const store = (useWorkingFormStore as () => Record<string, unknown>)()
  store.content = manager ? manager.config.value : structuredClone(form)

  return mount(FormEditorPreview as never, {
    props,
    global: {
      ...(errorHandler ? { config: { errorHandler } } : {}),
      mocks: { $t: (key: string) => key },
      stubs: {
        OpenCompleteForm: defineComponent({
          name: 'OpenCompleteForm',
          props: ['scrollPage'],
          setup(_props, { expose }) {
            expose({ formManager: manager })
            return () => h('div', { class: 'open-complete-form-stub' })
          },
        }),
        OverlayScrollbarsComponent: defineComponent({
          setup(_props, { expose, slots }) {
            const viewport = { scrollTo: scrollPreview }
            expose({
              osInstance: () => nativeScroll ? null : { elements: () => ({ viewport }) },
              getElement: () => viewport,
            })
            return () => h('div', slots.default?.())
          },
        }),
        USelect: select,
        TrackClick: { template: '<div><slot /></div>' },
        UButton: { template: '<button><slot /></button>' },
        UIcon: true,
        UButtonGroup: { template: '<div><slot /></div>' },
        UModal: true,
        UTooltip: { template: '<div><slot /></div>' },
        UDropdownMenu: { template: '<div><slot /></div>' },
      },
    },
  })
}

describe('FormEditorPreview renders', () => {
  it('mounts against a real working-form store without throwing', () => {
    const wrapper = mountPreview()
    expect(wrapper.exists()).toBe(true)
    wrapper.unmount()
  })

  it('mounts in the mobile variant', () => {
    const wrapper = mountPreview({ showOnMobile: true })
    expect(wrapper.exists()).toBe(true)
    wrapper.unmount()
  })

  it('handles Escape within the expanded preview without registering a global Escape shortcut', async () => {
    const wrapper = mountPreview()
    expect(vi.mocked(defineShortcuts).mock.calls[0][0]).not.toHaveProperty('escape')
    await wrapper.get('[aria-label="editor.preview.expand"]').trigger('click')
    expect(wrapper.get('.form-editor-preview').attributes('role')).toBe('dialog')
    await wrapper.get('.form-editor-preview').trigger('keydown', { key: 'Escape' })
    expect(wrapper.get('.form-editor-preview').attributes('role')).toBeUndefined()
    wrapper.unmount()
  })

  it('lets an inner floating layer handle Escape without collapsing the preview', async () => {
    const wrapper = mountPreview()
    await wrapper.get('[aria-label="editor.preview.expand"]').trigger('click')
    const layer = document.createElement('div')
    layer.setAttribute('data-dismissable-layer', '')
    wrapper.get('.form-editor-preview').element.appendChild(layer)
    const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
    layer.dispatchEvent(event)
    expect(event.defaultPrevented).toBe(false)
    expect(wrapper.get('.form-editor-preview').attributes('role')).toBe('dialog')
    wrapper.unmount()
  })

  // A form with no fields at all reaches this component every time an author
  // creates one from scratch, and it is the shape most likely to divide by a
  // zero page count.
  it('mounts an empty form', () => {
    const store = (useWorkingFormStore as () => Record<string, unknown>)()
    store.content = { id: 1, slug: 'empty', title: 'ריק', properties: [] }

    const wrapper = mount(FormEditorPreview as never, {
      global: {
        mocks: { $t: (key: string) => key },
        stubs: {
          OpenCompleteForm: { template: '<div />' },
          TrackClick: { template: '<div><slot /></div>' },
          UButton: { template: '<button><slot /></button>' },
          UTooltip: { template: '<div><slot /></div>' },
          UDropdownMenu: { template: '<div><slot /></div>' },
        },
      },
    })
    expect(wrapper.exists()).toBe(true)
    wrapper.unmount()
  })
})

describe('web preview page navigation', () => {
  it('moves freely between actual pages without validating or losing sample answers', async () => {
    const manager = createPreviewManager()
    const wrapper = mountPreview({}, manager)
    await nextTick()
    const navigation = wrapper.get('[data-testid="web-preview-pagination"]')
    const previous = navigation.get('[aria-label="editor.preview.page_prev"]')
    const next = navigation.get('[aria-label="editor.preview.page_next"]')
    const picker = navigation.get('select')

    expect(navigation.attributes('aria-label')).toBe('editor.preview.page_navigation')
    expect(previous.attributes('disabled')).toBeDefined()
    expect(navigation.get('[role="status"]').text()).toBe('Page 1 of 3')
    expect(picker.findAll('option')).toHaveLength(3)

    await next.trigger('click')
    expect(manager.state.currentPage).toBe(1)
    expect(navigation.get('[role="status"]').text()).toBe('Page 2 of 3')
    expect(scrollPreview).toHaveBeenCalledWith({ top: 0, behavior: 'smooth' })

    await picker.setValue('2')
    expect(manager.state.currentPage).toBe(2)
    expect(next.attributes('disabled')).toBeDefined()

    await previous.trigger('click')
    expect(manager.state.currentPage).toBe(1)
    expect(manager.data.value).toEqual({ first: '', second: 'Sample answer', third: '' })
    expect(manager.nextPage).not.toHaveBeenCalled()
    expect(manager.previousPage).not.toHaveBeenCalled()
    expect(wrapper.findComponent({ name: 'OpenCompleteForm' }).props('scrollPage')).toBe(false)
    wrapper.unmount()
  })

  it('follows page changes from the renderer and editor field selection', async () => {
    const manager = createPreviewManager()
    const wrapper = mountPreview({}, manager)
    await nextTick()

    manager.state.currentPage = 1
    await nextTick()
    expect(wrapper.get('[role="status"]').text()).toBe('Page 2 of 3')

    manager.structure.value.setPageForField(4)
    await nextTick()
    expect(wrapper.get('[role="status"]').text()).toBe('Page 3 of 3')
    expect(wrapper.get('select').element.value).toBe('2')
    wrapper.unmount()
  })

  // FORMY-PHP-45/46. Opened from another page, the editor mounts while the
  // outgoing page is still fading out, so its DOM is not in the document yet.
  // The picker portalled its menu by `#id`, which finds nothing then: Vue
  // skipped mounting the menu, and the next page change (selecting a field on
  // another page) crashed the editor. A test mount is detached the same way.
  it('mounts its page menu inside the preview even when the preview mounts detached', async () => {
    const errors: unknown[] = []
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const manager = createPreviewManager()
    const wrapper = mountPreview({}, manager, false, {
      select: RekaPageSelect,
      errorHandler: error => errors.push(error),
    })
    await nextTick()
    const preview = wrapper.get('.form-editor-preview').element
    expect(preview.isConnected).toBe(false)
    expect(wrapper.findComponent(RekaPageSelect).props('portal')).toBe(preview)

    manager.structure.value.setPageForField(4)
    await flushPromises()
    expect(errors).toEqual([])
    expect(wrapper.get('[role="status"]').text()).toBe('Page 3 of 3')

    // The transition ends and the author opens the picker.
    document.body.appendChild(preview.parentElement!)
    await wrapper.get('[aria-label="editor.preview.page_select"]').trigger('keydown', { key: 'Enter' })
    await flushPromises()
    const listbox = preview.querySelector('[role="listbox"]')
    expect(listbox).not.toBeNull()
    expect(listbox!.querySelectorAll('[role="option"]')).toHaveLength(3)

    expect(errors).toEqual([])
    expect(warn.mock.calls.flat().map(String).filter(message => message.includes('Teleport'))).toEqual([])
    warn.mockRestore()
    wrapper.unmount()
    preview.parentElement?.remove()
  })

  it('uses rendered pages when breaks are hidden, consecutive, or trailing', async () => {
    const manager = createPreviewManager()
    manager.config.value.properties.splice(4, 1)
    manager.config.value.properties.splice(2, 0, {
      id: 'extra-break', type: 'nf-page-break', name: 'Page break', hidden: false,
    })
    const wrapper = mountPreview({}, manager)
    await nextTick()

    expect(wrapper.get('[role="status"]').text()).toBe('Page 1 of 2')
    expect(wrapper.findAll('select option')).toHaveLength(2)

    manager.config.value.properties[1].hidden = true
    manager.config.value.properties[2].hidden = true
    await nextTick()
    expect(wrapper.find('[data-testid="web-preview-pagination"]').exists()).toBe(false)
    wrapper.unmount()
  })

  it('keeps its page across Web/PDF, phone, and expanded preview switches', async () => {
    const manager = createPreviewManager()
    const wrapper = mountPreview({ showOnMobile: true }, manager)
    await nextTick()
    await wrapper.get('select').setValue('2')
    await wrapper.get('[aria-label="editor.preview.expand"]').trigger('click')
    expect(wrapper.get('[role="status"]').text()).toBe('Page 3 of 3')

    const store = (useWorkingFormStore as () => Record<string, unknown>)()
    store.previewMode = 'pdf'
    await nextTick()
    expect(wrapper.find('[data-testid="web-preview-pagination"]').exists()).toBe(false)
    expect(manager.state.currentPage).toBe(2)
    store.previewMode = 'web'
    await nextTick()
    expect(wrapper.get('[role="status"]').text()).toBe('Page 3 of 3')
    wrapper.unmount()
  })

  it('does not add page controls to focused or submitted forms', async () => {
    const manager = createPreviewManager()
    const wrapper = mountPreview({}, manager)
    await nextTick()

    manager.config.value.presentation_style = 'focused'
    await nextTick()
    expect(wrapper.find('[data-testid="web-preview-pagination"]').exists()).toBe(false)

    manager.config.value.presentation_style = 'classic'
    await nextTick()
    expect(wrapper.find('[data-testid="web-preview-pagination"]').exists()).toBe(true)
    wrapper.findComponent({ name: 'OpenCompleteForm' }).vm.$emit('submitted')
    await nextTick()
    expect(wrapper.find('[data-testid="web-preview-pagination"]').exists()).toBe(false)
    wrapper.findComponent({ name: 'OpenCompleteForm' }).vm.$emit('restarted')
    await nextTick()
    expect(wrapper.find('[data-testid="web-preview-pagination"]').exists()).toBe(true)
    wrapper.unmount()
  })

  it.each(['isProcessing', 'isUploading'] as const)('disables navigation while %s', async (flag) => {
    const manager = createPreviewManager()
    const wrapper = mountPreview({}, manager)
    manager.state[flag] = true
    await nextTick()
    const navigation = wrapper.get('[data-testid="web-preview-pagination"]')
    expect(navigation.get('select').attributes('disabled')).toBeDefined()
    expect(navigation.findAll('button').every(button => button.attributes('disabled') !== undefined)).toBe(true)

    wrapper.findComponent(PageSelect).vm.$emit('update:modelValue', 1)
    await nextTick()
    expect(manager.state.currentPage).toBe(0)
    wrapper.unmount()
  })

  it('rejects stale or invalid page-picker values', async () => {
    const manager = createPreviewManager()
    const wrapper = mountPreview({}, manager)
    await nextTick()
    const warning = vi.spyOn(console, 'warn').mockImplementation(() => {})
    for (const index of [-1, 3, 1.5, NaN]) {
      wrapper.findComponent(PageSelect).vm.$emit('update:modelValue', index)
    }
    expect(manager.state.currentPage).toBe(0)
    expect(warning).toHaveBeenCalledTimes(4)
    warning.mockRestore()
    wrapper.unmount()
  })

  it('respects reduced motion when scrolling to a new page', async () => {
    const manager = createPreviewManager()
    const wrapper = mountPreview({}, manager)
    await nextTick()
    const matchMedia = vi.spyOn(window, 'matchMedia').mockImplementation(query => ({
      matches: query === '(prefers-reduced-motion: reduce)',
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(() => true),
    }))
    await wrapper.get('select').setValue('1')
    await flushPromises()
    expect(scrollPreview).toHaveBeenCalledWith({ top: 0, behavior: 'auto' })
    matchMedia.mockRestore()
    wrapper.unmount()
  })

  it('scrolls the native preview container when overlay scrollbars are disabled', async () => {
    const manager = createPreviewManager()
    const wrapper = mountPreview({}, manager, true)
    await nextTick()
    await wrapper.get('select').setValue('1')
    await flushPromises()
    expect(scrollPreview).toHaveBeenCalledWith({ top: 0, behavior: 'smooth' })
    wrapper.unmount()
  })
})
