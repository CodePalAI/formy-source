// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, defineComponent, h, nextTick, ref } from 'vue'
import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia, storeToRefs } from 'pinia'
import FormFieldsEditor from '~/components/open/forms/components/FormFieldsEditor.vue'
import { PiniaHistory } from '~/plugins/pinia-history.js'
import { useForm } from '~/composables/useForm.js'
import { useFormFieldSelection } from '~/composables/forms/useFormFieldSelection.js'
import { useWorkingFormStore } from '~/stores/working_form.js'

vi.mock('~/composables/useAlert', () => ({
  useAlert: () => ({ success: vi.fn(), error: vi.fn() }),
}))

vi.mock('~/composables/query/useCurrentWorkspace', () => ({
  useCurrentWorkspace: () => ({ current: ref(null) }),
}))

const translate = (key: string, params?: Record<string, unknown>) => (
  params ? `${key}:${Object.values(params).join(',')}` : key
)

const initialFields = [
  { id: 'name', type: 'text', name: 'Full name' },
  { id: 'break', type: 'nf-page-break', name: 'Next page' },
  { id: 'email', type: 'email', name: 'Email' },
]

let store: ReturnType<typeof useWorkingFormStore>
const wrappers: ReturnType<typeof mount>[] = []

function mountEditor(properties: Record<string, unknown>[] = initialFields, showFields = ref(true)) {
  store.set(useForm({ title: 'Draft', properties: structuredClone(properties) }))
  const wrapper = mount(defineComponent({
    setup() {
      useFormFieldSelection(store)
      return () => showFields.value ? h(FormFieldsEditor) : null
    },
  }), {
    attachTo: document.body,
    global: {
      mocks: { $t: translate },
      stubs: {
        Icon: true,
        BlockTypeIcon: true,
        UButton: { template: '<button><slot /></button>' },
        UTooltip: { template: '<span><slot /></span>' },
        VueDraggable: {
          name: 'VueDraggable',
          emits: ['add', 'update'],
          template: '<div><slot /></div>',
        },
      },
    },
  })
  wrappers.push(wrapper)
  return wrapper
}

function fieldIds() {
  return store.content.properties.map((field: { id: string }) => field.id)
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.spyOn(console, 'info').mockImplementation(() => {})
  vi.spyOn(console, 'debug').mockImplementation(() => {})
  const pinia = createPinia()
  pinia.use(PiniaHistory)
  createApp({}).use(pinia)
  setActivePinia(pinia)
  store = useWorkingFormStore()
  vi.stubGlobal('useWorkingFormStore', () => store)
  vi.stubGlobal('storeToRefs', storeToRefs)
  vi.stubGlobal('useI18n', () => ({ t: translate, locale: ref('en') }))
  Element.prototype.scrollIntoView = vi.fn()
})

afterEach(() => {
  wrappers.splice(0).forEach(wrapper => wrapper.unmount())
  store.$dispose()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('field list editing', () => {
  it('clears browser saving when hiding a field without opening its settings, and restores both on undo', async () => {
    const wrapper = mountEditor([
      { id: 'name', type: 'text', name: 'Name', remember_on_device: true },
      { id: 'email', type: 'email', name: 'Email' },
    ])
    store.openSettingsForField(1)
    await nextTick()

    await wrapper.get('[data-field-id="name"] button[aria-label="editor.form_field.hide_field"]').trigger('click')
    expect(store.selectedFieldIndex).toBe(1)
    expect(store.content.properties[0]).toMatchObject({ hidden: true, remember_on_device: false })

    store.undo()
    await nextTick()
    expect(store.content.properties[0]).toMatchObject({ remember_on_device: true })
    expect(store.content.properties[0].hidden).not.toBe(true)
    store.redo()
    await nextTick()
    expect(store.content.properties[0]).toMatchObject({ hidden: true, remember_on_device: false })

    await wrapper.get('[data-field-id="name"] button[aria-label="editor.form_field.show_field"]').trigger('click')
    expect(store.content.properties[0]).toMatchObject({ hidden: false, remember_on_device: false })
    await wrapper.get('[data-field-id="email"] button[aria-label="editor.form_field.hide_field"]').trigger('click')
    expect(store.content.properties[1]).not.toHaveProperty('remember_on_device')
  })

  it('copies only the browser-saving configuration onto a new field identity', async () => {
    mountEditor([{ id: 'name', type: 'text', name: 'Name', remember_on_device: true }])
    store.duplicateField(0)
    await nextTick()
    expect(store.content.properties).toHaveLength(2)
    expect(store.content.properties[0]).toEqual({ id: 'name', type: 'text', name: 'Name', remember_on_device: true })
    expect(store.content.properties[1].id).not.toBe('name')
    expect(store.content.properties[1].remember_on_device).toBe(true)
  })

  it('renders complete, bidirectional names and an explicit hidden state without changing fields', async () => {
    const hiddenName = 'מזהה מעקב פנימי למבקש hidden_customer_reference_12345678901234567890'
    const visibleName = 'שם מלא של המבקש או המבקשת כפי שמופיע בתעודת הזהות'
    const fields = [
      { id: 'hidden', type: 'text', name: hiddenName, hidden: true },
      { id: 'visible', type: 'text', name: visibleName },
    ]
    const wrapper = mountEditor(fields)
    await nextTick()
    const labels = wrapper.findAll('.ff-field-label')
    expect(labels.map(label => label.text())).toEqual([hiddenName, visibleName])
    expect(labels.every(label => label.attributes('dir') === 'auto')).toBe(true)
    expect(wrapper.get('[data-field-id="hidden"] .ff-field-name').text()).toContain(
      'editor.form_field.hidden_short',
    )
    expect(wrapper.get('[data-field-id="visible"] .ff-field-name').text()).not.toContain(
      'editor.form_field.hidden_short',
    )
    expect(store.content.properties).toEqual(fields)
    expect(store.canUndo).toBe(false)

    await wrapper.get('[data-field-id="hidden"] .field-settings-button').trigger('click')
    expect(store.selectedFieldIndex).toBe(0)
    await wrapper.get('[data-field-id="hidden"] .field-drag-handle')
      .trigger('keydown', { key: 'ArrowDown' })
    expect(fieldIds()).toEqual(['visible', 'hidden'])
    expect(store.selectedFieldIndex).toBe(1)
    expect(wrapper.get('[data-field-id="hidden"] .ff-field-label').text()).toBe(hiddenName)
    store.removeField(1)
    await nextTick()
    expect(wrapper.find('[data-field-id="hidden"]').exists()).toBe(false)
    expect(store.showEditFieldSidebar).toBe(false)
  })

  it('does not rewrite prefill values or create an undo step when mounted', async () => {
    const fields = [
      { id: 'zero', type: 'number', name: 'Quantity', prefill: 0 },
      { id: 'false', type: 'checkbox', name: 'Subscribe', prefill: false },
    ]
    mountEditor(fields)
    await nextTick()

    expect(store.content.properties).toEqual(fields)
    expect(store.canUndo).toBe(false)
  })

  it('keeps one reachable tour target as an empty list becomes short, overflowing and short again', async () => {
    const observed: Element[] = []
    let resized: () => void = () => {}
    vi.stubGlobal('ResizeObserver', class {
      constructor(callback: () => void) { resized = callback }
      observe(element: Element) { observed.push(element) }
      unobserve() {}
      disconnect() {}
    })
    const wrapper = mountEditor([])
    await nextTick()
    expect(wrapper.findAll('[data-tour="add-field"]')).toHaveLength(1)
    expect(wrapper.get('[data-tour="add-field"]').text()).toBe('editor.form_field.add_first_field')
    store.addBlock('text')
    await nextTick()

    const scroller = wrapper.get('.overscroll-contain')
    expect(observed).toContain(scroller.element)
    expect(wrapper.findAll('[data-tour="add-field"]')).toHaveLength(1)
    expect(wrapper.get('[data-tour="add-field"]').classes()).toContain('ff-add-cta')
    Object.defineProperties(scroller.element, {
      scrollHeight: { configurable: true, value: 600 },
      clientHeight: { configurable: true, value: 200 },
    })
    resized()
    await nextTick()

    expect(wrapper.findAll('button').filter(button => (
      button.text() === 'editor.field_panel.add_field'
    ))).toHaveLength(2)
    expect(wrapper.findAll('[data-tour="add-field"]')).toHaveLength(1)
    expect(wrapper.get('[data-tour="add-field"]').classes()).not.toContain('ff-add-cta')
    await wrapper.get('[data-tour="add-field"]').trigger('click')
    expect(store.showAddFieldSidebar).toBe(true)

    Object.defineProperty(scroller.element, 'scrollHeight', { configurable: true, value: 100 })
    resized()
    await nextTick()
    expect(wrapper.findAll('[data-tour="add-field"]')).toHaveLength(1)
    expect(wrapper.get('[data-tour="add-field"]').classes()).toContain('ff-add-cta')
  })

  it('opens settings from the row without intercepting rename or state controls', async () => {
    const wrapper = mountEditor()
    const row = wrapper.get('[data-field-index="0"]')

    await row.get('[role="button"]').trigger('click')
    expect(row.find('input').exists()).toBe(true)
    expect(store.showEditFieldSidebar).not.toBe(true)

    await row.get('input').trigger('blur')
    await row.get('button[aria-pressed]').trigger('click')
    expect(store.content.properties[0].required).toBe(true)
    expect(store.showEditFieldSidebar).not.toBe(true)

    await row.trigger('click')
    expect(store.selectedFieldIndex).toBe(0)
    expect(store.showEditFieldSidebar).toBe(true)
    expect(row.get('.field-settings-button').attributes()).toMatchObject({
      'aria-label': 'editor.form_field.settings_for_field:Full name',
      'aria-expanded': 'true',
    })
  })

  it('keeps settings on the same field when another field is moved past it', async () => {
    const wrapper = mountEditor()
    store.openSettingsForField(2)
    wrapper.getComponent({ name: 'VueDraggable' }).vm.$emit('update', {
      oldIndex: 0,
      newIndex: 2,
    })
    await nextTick()

    expect(fieldIds()).toEqual(['break', 'email', 'name'])
    expect(store.selectedFieldIndex).toBe(1)
    expect(store.content.properties[store.selectedFieldIndex].id).toBe('email')
  })

  it('moves a page break with arrow keys and keeps focus on its grip', async () => {
    const wrapper = mountEditor()
    const grip = wrapper.get('[data-field-index="1"] .field-drag-handle')
    ;(grip.element as HTMLElement).focus()
    await grip.trigger('keydown', { key: 'ArrowUp' })
    await nextTick()

    expect(fieldIds()).toEqual(['break', 'name', 'email'])
    expect(document.activeElement).toBe(
      wrapper.get('[data-field-index="0"] .field-drag-handle').element,
    )
    expect(wrapper.get('[role="status"]').text()).toBe(
      'editor.form_field.field_moved:Next page,1,3',
    )
    expect(store.showEditFieldSidebar).not.toBe(true)
  })

  it('undoes and redoes keyboard moves without changing the selected field', async () => {
    const wrapper = mountEditor()
    store.openSettingsForField(0)

    await wrapper.get('[data-field-index="0"] .field-drag-handle')
      .trigger('keydown', { key: 'ArrowDown' })
    await wrapper.get('[data-field-index="1"] .field-drag-handle')
      .trigger('keydown', { key: 'ArrowDown' })

    expect(fieldIds()).toEqual(['break', 'email', 'name'])
    expect(store.selectedFieldIndex).toBe(2)

    store.undo()
    await nextTick()
    expect(fieldIds()).toEqual(['break', 'name', 'email'])
    expect(store.selectedFieldIndex).toBe(1)
    expect(document.activeElement).toBe(
      wrapper.get('[data-field-index="1"] .field-drag-handle').element,
    )

    store.redo()
    await nextTick()
    expect(fieldIds()).toEqual(['break', 'email', 'name'])
    expect(store.selectedFieldIndex).toBe(2)
    expect(document.activeElement).toBe(
      wrapper.get('[data-field-index="2"] .field-drag-handle').element,
    )
  })

  it('ignores out-of-range moves and modified arrow keys', async () => {
    const wrapper = mountEditor()
    const move = vi.spyOn(store, 'moveField')
    const firstGrip = wrapper.get('[data-field-index="0"] .field-drag-handle')

    await firstGrip.trigger('keydown', { key: 'ArrowUp' })
    await firstGrip.trigger('keydown', { key: 'ArrowDown', ctrlKey: true })
    await firstGrip.trigger('keydown', { key: 'ArrowDown', isComposing: true })
    wrapper.getComponent({ name: 'VueDraggable' }).vm.$emit('update', {
      oldIndex: Number.NaN,
      newIndex: 1,
    })
    wrapper.getComponent({ name: 'VueDraggable' }).vm.$emit('update', {
      oldIndex: 0,
      newIndex: 9,
    })

    expect(move).not.toHaveBeenCalled()
    expect(fieldIds()).toEqual(['name', 'break', 'email'])
  })

  it('keeps the inspector on its field while the field list is unmounted in Design', async () => {
    const showFields = ref(true)
    const wrapper = mountEditor(initialFields, showFields)
    store.openSettingsForField(0)
    store.moveField(0, 1)
    await nextTick()
    showFields.value = false
    await nextTick()
    expect(wrapper.findComponent(FormFieldsEditor).exists()).toBe(false)

    store.undo()
    await nextTick()
    expect(fieldIds()).toEqual(['name', 'break', 'email'])
    expect(store.selectedFieldIndex).toBe(0)
    store.redo()
    await nextTick()
    expect(fieldIds()).toEqual(['break', 'name', 'email'])
    expect(store.selectedFieldIndex).toBe(1)

    store.removeField(0)
    await nextTick()
    expect(store.selectedFieldIndex).toBe(0)
    store.removeField(0)
    await nextTick()
    expect(store.selectedFieldIndex).toBeNull()
    expect(store.showEditFieldSidebar).toBe(false)
  })

  it('inserts a dropped block at the list position, not the preview page offset', () => {
    const wrapper = mountEditor()
    const remapDrop = vi.fn(() => 3)
    store.setStructureService({
      currentPage: ref(1),
      getTargetDropIndex: remapDrop,
      determineInsertIndex: (_selected: unknown, _page: unknown, index: number) => index,
      setPageForField: vi.fn(),
    })

    wrapper.getComponent({ name: 'VueDraggable' }).vm.$emit('add', {
      newIndex: 1,
      clonedData: 'text',
    })

    expect(fieldIds()[0]).toBe('name')
    expect(store.content.properties[1].type).toBe('text')
    expect(fieldIds().slice(2)).toEqual(['break', 'email'])
    expect(remapDrop).not.toHaveBeenCalled()
  })

  it('ignores an empty drag clone rather than inserting a field with no type', () => {
    const wrapper = mountEditor()
    const add = vi.spyOn(store, 'addBlock')
    wrapper.getComponent({ name: 'VueDraggable' }).vm.$emit('add', { newIndex: 1 })

    expect(add).not.toHaveBeenCalled()
    expect(fieldIds()).toEqual(['name', 'break', 'email'])
  })

  it('preserves explicit selection of a newly added or duplicated field', async () => {
    mountEditor()
    store.openSettingsForField(2)
    store.addBlock('text', 0)
    await nextTick()
    expect(store.selectedFieldIndex).toBe(0)
    expect(store.content.properties[0].type).toBe('text')

    store.duplicateField(2)
    await nextTick()
    expect(store.selectedFieldIndex).toBe(3)
    expect(store.content.properties[3].type).toBe('nf-page-break')
    expect(store.content.properties[3].id).not.toBe('break')
  })

  it('tracks selection when another field is deleted and closes it when that field is removed', async () => {
    const wrapper = mountEditor()
    store.openSettingsForField(2)
    store.removeField(0)
    await nextTick()

    expect(store.selectedFieldIndex).toBe(1)
    expect(store.content.properties[1].id).toBe('email')

    store.removeField(1)
    await nextTick()
    expect(store.selectedFieldIndex).toBeNull()
    expect(store.showEditFieldSidebar).toBe(false)
    expect(document.activeElement).toBe(
      wrapper.get('[data-field-index="0"] .field-settings-button').element,
    )
  })

  it('focuses the add button after deleting the only field', async () => {
    const wrapper = mountEditor([initialFields[0]])
    store.openSettingsForField(0)
    store.removeField(0)
    await nextTick()

    expect(store.selectedFieldIndex).toBeNull()
    expect(store.showEditFieldSidebar).toBe(false)
    expect(document.activeElement).toBe(wrapper.get('[data-tour="add-field"]').element)
  })

  it('makes a disabled field fillable when it is made required', async () => {
    const wrapper = mountEditor([{ ...initialFields[0], disabled: true }])
    await wrapper.get('button[aria-label="editor.form_field.make_required"]').trigger('click')

    expect(store.content.properties[0]).toMatchObject({
      required: true,
      hidden: false,
      disabled: false,
    })
  })

  it('clears conflicting disabled and required states when hiding a field', async () => {
    const wrapper = mountEditor([{ ...initialFields[0], disabled: true, required: true }])
    await wrapper.get('button[aria-label="editor.form_field.hide_field"]').trigger('click')

    expect(store.content.properties[0]).toMatchObject({
      required: false,
      hidden: true,
      disabled: false,
    })
  })

  it.each(['generates_uuid', 'generates_auto_increment_id'])(
    'does not bypass the hidden-field lock for %s',
    async (generatedFlag) => {
      const wrapper = mountEditor([{
        ...initialFields[0],
        hidden: true,
        required: false,
        [generatedFlag]: true,
      }])
      const toggles = wrapper.findAll('button[aria-pressed]')
      expect(toggles).toHaveLength(2)
      for (const toggle of toggles) {
        expect((toggle.element as HTMLButtonElement).disabled).toBe(true)
        await toggle.trigger('click')
      }
      expect(store.content.properties[0]).toMatchObject({
        hidden: true,
        required: false,
        [generatedFlag]: true,
      })
    },
  )
})
