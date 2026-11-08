// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, cloneVNode, defineComponent, h, nextTick, ref, shallowRef, computed, watch } from 'vue'
import { mount, shallowMount } from '@vue/test-utils'
import { createPinia, setActivePinia, storeToRefs } from 'pinia'
import { PiniaHistory } from '~/plugins/pinia-history.js'
import { useForm } from '~/composables/useForm.js'
import { useWorkingFormStore } from '~/stores/working_form.js'
import { useFormFieldSelection } from '~/composables/forms/useFormFieldSelection.js'
import FormFieldsEditor from '~/components/open/forms/components/FormFieldsEditor.vue'
import FormEditorNavbar from '~/components/open/forms/components/FormEditorNavbar.vue'
import OpenForm from '~/components/open/forms/OpenForm.vue'
import RepeaterMoveMenu from '~/components/open/forms/components/RepeaterMoveMenu.vue'
import RepeaterMoveDropTarget from '~/components/open/forms/components/RepeaterMoveDropTarget.vue'
import FormFieldEdit from '~/components/open/forms/fields/FormFieldEdit.vue'
import FieldOptions from '~/components/open/forms/fields/components/FieldOptions.vue'
import RepeaterFieldOptions from '~/components/open/forms/fields/components/RepeaterFieldOptions.vue'
import { FormMode, createFormModeStrategy } from '~/lib/forms/FormModeStrategy.js'

const dependencies = vi.hoisted(() => ({ entries: undefined as unknown, failed: false }))
const alerts = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }))
vi.mock('~/composables/useAlert', () => ({
  useAlert: () => alerts,
}))
vi.mock('~/composables/useAppDirection', () => ({
  useAppDirection: () => ({ isRtl: ref(true) }),
}))
vi.mock('~/composables/query/useCurrentWorkspace', () => ({
  useCurrentWorkspace: () => ({ current: ref(null) }),
}))
vi.mock('~/composables/usePlanFeatureGate', () => ({
  usePlanFeatureGate: () => ({
    isAllowed: ref(true),
    minimumPlanLabel: ref('Pro'),
    requestUpgrade: vi.fn(),
  }),
}))
vi.mock('~/composables/query/forms/useFormIntegrations', () => ({
  useFormIntegrations: () => ({
    list: () => ({
      data: ref(dependencies.entries),
      isError: ref(dependencies.failed),
      isFetching: ref(false),
      refetch: vi.fn(),
    }),
  }),
}))

const translate = (key: string, params?: Record<string, unknown>) => (
  params ? `${key}:${Object.values(params).join(',')}` : key
)
const fields = [
  { id: 'source', name: 'שדה עם שם ארוך מאוד לבדיקה', type: 'text' },
  { id: 'items', name: 'רשימת הפריטים', type: 'repeater', repeater: { fields: [{ id: 'existing', name: 'Existing', type: 'text' }] } },
  { id: 'last', name: 'Last', type: 'text' },
]
const draggableStub = defineComponent({
  name: 'VueDraggable',
  props: ['modelValue', 'group', 'disabled'],
  emits: ['add', 'update', 'start', 'end', 'update:modelValue', 'remove'],
  template: '<div><slot /></div>',
})
const stubs = {
  VueDraggable: draggableStub,
  Icon: true,
  BlockTypeIcon: true,
  UButton: { template: '<button><slot />{{ $attrs.label }}</button>' },
  UTooltip: { template: '<span><slot /></span>' },
  UPopover: defineComponent({
    props: ['open'],
    emits: ['update:open'],
    setup(props, { slots, emit }) {
      return () => h('div', [
        ...(slots.default?.() || []).map(vnode => cloneVNode(vnode, {
          onClick: () => emit('update:open', !props.open),
        })),
        props.open ? slots.content?.() : null,
      ])
    },
  }),
  OpenFormField: { props: ['field'], template: '<div><input :aria-label="field.name" /></div>' },
  OpenFormCaptchaBlock: true,
  FormProgressbar: true,
  OpenFormButton: true,
  FormBrandingFooter: true,
  SigningRespondentNotice: true,
  VTransition: { template: '<div><slot /></div>' },
}

let store: ReturnType<typeof useWorkingFormStore>
const wrappers: ReturnType<typeof mount>[] = []
beforeEach(() => {
  vi.useFakeTimers()
  dependencies.entries = []
  dependencies.failed = false
  alerts.success.mockClear()
  alerts.error.mockClear()
  vi.spyOn(console, 'info').mockImplementation(() => {})
  const pinia = createPinia()
  pinia.use(PiniaHistory)
  createApp({}).use(pinia)
  setActivePinia(pinia)
  store = useWorkingFormStore()
  store.set(useForm({ title: 'Move', properties: structuredClone(fields), width: 'full' }))
  vi.stubGlobal('useWorkingFormStore', () => store)
  vi.stubGlobal('storeToRefs', storeToRefs)
  vi.stubGlobal('useCurrentWorkspace', () => ({ current: ref(null) }))
  vi.stubGlobal('useI18n', () => ({ t: translate, locale: ref('he') }))
  vi.stubGlobal('useFeatureFlag', (_key: string, fallback = false) => fallback)
  vi.stubGlobal('useFeatureFlagRef', (_key: string, fallback = false) => ref(fallback))
  vi.stubGlobal('useCrisp', () => ({ isEnabled: false }))
  vi.stubGlobal('useSupport', () => ({ open: vi.fn() }))
  vi.stubGlobal('defineShortcuts', vi.fn())
  vi.stubGlobal('extractShortcuts', () => ({}))
  Element.prototype.scrollIntoView = vi.fn()
})
afterEach(() => {
  wrappers.splice(0).forEach(wrapper => wrapper.unmount())
  store.$dispose()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

function editor() {
  const wrapper = mount(defineComponent({
    setup() {
      useFormFieldSelection(store)
      return () => h(FormFieldsEditor)
    },
  }), { attachTo: document.body, global: { stubs, mocks: { $t: translate } } })
  wrappers.push(wrapper)
  return wrapper
}

function preview(renderedFields: { value: unknown[] } = computed(() => store.content.properties)) {
  const mode = ref(FormMode.PREVIEW)
  const manager = {
    state: { currentPage: 0 },
    config: computed(() => store.content),
    mode,
    strategy: computed(() => createFormModeStrategy(mode.value)),
    structure: shallowRef({
      getPageFields: () => renderedFields.value,
      getTargetDropIndex: (index: number) => index,
      pageCount: ref(1),
      isLastPage: ref(true),
    }),
  }
  const wrapper = mount(OpenForm, {
    attachTo: document.body,
    props: { formManager: manager },
    global: { stubs, mocks: { $t: translate } },
  })
  wrappers.push(wrapper)
  return wrapper
}

describe('shared nested move interactions', () => {
  it.each([['list', editor], ['preview', preview]])(
    '%s accepts nested drop events without applying intermediate drag arrays',
    async (_surface, mountSurface) => {
      const wrapper = mountSurface()
      const move = vi.spyOn(store, 'moveFieldToRepeater')
      const root = wrapper.findAllComponents(draggableStub)[0]
      if (_surface === 'preview') expect(root.props('disabled')).toBe(false)
      root.vm.$emit('start', { oldIndex: 0, data: fields[0] })
      await nextTick()
      const target = wrapper.getComponent(RepeaterMoveDropTarget)
      expect(target.get('[data-repeater-drop-target="items"]').text()).toContain(
        'editor.field_options.repeater.move_drop_target',
      )
      const nested = target.getComponent(draggableStub)
      expect(nested.props('group').put()).toBe(true)

      root.vm.$emit('update:modelValue', [fields[1], fields[2]])
      nested.vm.$emit('update:modelValue', [fields[0]])
      expect(store.content.properties).toEqual(fields)
      nested.vm.$emit('add', { data: fields[0], clonedData: fields[0], newIndex: 0 })
      root.vm.$emit('remove', { oldIndex: 0 })
      root.vm.$emit('end', {})
      await nextTick()

      expect(move).toHaveBeenCalledTimes(1)
      expect(move).toHaveBeenCalledWith('source', 'items', expect.any(Object))
      expect(store.content.properties.map(field => field.id)).toEqual(['items', 'last'])
      expect(store.content.properties[0].repeater.fields.at(-1).id).toBe('source')
      expect(store.selectedRepeaterChild).toEqual({ repeaterId: 'items', fieldId: 'source' })
    },
  )

  it.each([['list', editor], ['preview', preview]])('%s keeps ordinary top-level reorder', async (_surface, mountSurface) => {
    const wrapper = mountSurface()
    wrapper.findAllComponents(draggableStub)[0].vm.$emit('update', { oldIndex: 0, newIndex: 2 })
    await nextTick()
    expect(store.content.properties.map(field => field.id)).toEqual(['items', 'last', 'source'])
    expect(store.content.properties[0].repeater.fields).toHaveLength(1)
  })

  it('cancels a drag without changing data or creating an undo step', async () => {
    const wrapper = editor()
    const root = wrapper.findAllComponents(draggableStub)[0]
    root.vm.$emit('start', { oldIndex: 0, data: fields[0] })
    await nextTick()
    expect(wrapper.find('[data-repeater-drop-target]').exists()).toBe(true)
    root.vm.$emit('end', {})
    await nextTick()
    expect(store.content.properties).toEqual(fields)
    expect(store.canUndo).toBe(false)
    expect(wrapper.find('[data-repeater-drop-target]').exists()).toBe(false)
  })

  it.each([['list', editor], ['preview', preview]])('%s rejects a nested drop without falling back to a top-level reorder', async (_surface, mountSurface) => {
    store.content.properties[2].help = '<span mention-field-id="source">Source</span>'
    store.clearHistory()
    const wrapper = mountSurface()
    wrapper.findAllComponents(draggableStub)[0].vm.$emit('start', { oldIndex: 0, data: fields[0] })
    await nextTick()
    const target = wrapper.getComponent(RepeaterMoveDropTarget)
    expect(target.getComponent(draggableStub).props('group').put()).toBe(false)
    expect(target.text()).toContain('Last')
    target.getComponent(draggableStub).vm.$emit('add', { data: fields[0] })
    wrapper.findAllComponents(draggableStub)[0].vm.$emit('update', {
      oldIndex: 0, newIndex: 1, originalEvent: { type: 'drop', target: target.element },
    })
    expect(store.content.properties[0].id).toBe('source')
    expect(store.canUndo).toBe(false)
  })

  it.each([['list', editor], ['preview', preview]])('%s cancels even after entering a nested target', async (_surface, mountSurface) => {
    const wrapper = mountSurface()
    const root = wrapper.findAllComponents(draggableStub)[0]
    root.vm.$emit('start', { oldIndex: 0, data: fields[0] })
    await nextTick()
    const originalEvent = { type: 'dragend', dataTransfer: { dropEffect: 'none' } }
    wrapper.getComponent(RepeaterMoveDropTarget).getComponent(draggableStub).vm.$emit('add', {
      data: fields[0], originalEvent,
    })
    root.vm.$emit('update', { oldIndex: 0, newIndex: 1, originalEvent })
    root.vm.$emit('end', {})
    await nextTick()
    expect(store.content.properties).toEqual(fields)
    expect(store.canUndo).toBe(false)
  })

  it('offers the same command from a labelled, touch-sized keyboard menu', async () => {
    const wrapper = mount(RepeaterMoveMenu, {
      attachTo: document.body,
      props: { fieldId: 'source' },
      global: { stubs, mocks: { $t: translate } },
    })
    wrappers.push(wrapper)
    const trigger = wrapper.get('[data-repeater-move-menu]')
    expect(trigger.element.tagName).toBe('BUTTON')
    expect(trigger.attributes('aria-label')).toBe('editor.field_options.repeater.move_action')
    expect(trigger.classes()).toContain('min-h-11')
    ;(trigger.element as HTMLButtonElement).click()
    await nextTick()
    expect(wrapper.text()).toContain('editor.field_options.repeater.move_history_help')
    const move = vi.spyOn(store, 'moveFieldToRepeater')
    const choice = wrapper.get('[data-repeater-move-to="items"]')
    expect(choice.attributes('disabled')).toBeUndefined()
    ;(choice.element as HTMLButtonElement).click()
    await nextTick()
    expect(move).toHaveBeenCalledTimes(1)
    expect(store.selectedRepeaterChild?.fieldId).toBe('source')
  })

  it('makes an unavailable integration inventory a recoverable no-op', async () => {
    store.content.id = 10
    store.content.integrations = []
    dependencies.entries = undefined
    dependencies.failed = true
    const wrapper = editor()
    const menu = wrapper.findAllComponents(RepeaterMoveMenu)[0]
    await menu.get('[data-repeater-move-menu]').trigger('click')
    expect(menu.get('[data-repeater-move-to="items"]').attributes('disabled')).toBeDefined()
    expect(menu.get('[role="alert"]').text()).toContain('editor.field_options.repeater.move_blocked_dependencies')
    expect(store.content.properties).toEqual(fields)
  })

  it.each(['list', 'preview'])('announces a %s move only once with both surfaces mounted', async (origin) => {
    const list = editor()
    const renderedPreview = preview()
    store.moveFieldToRepeater('source', 'items', { origin })
    await nextTick()
    const announcement = 'editor.field_options.repeater.move_moved'
    const announced = (wrapper: ReturnType<typeof mount>) => wrapper.findAll('[role="status"]')
      .some(status => status.text().includes(announcement))
    expect(announced(list)).toBe(origin === 'list')
    expect(announced(renderedPreview)).toBe(origin === 'preview')
  })

  it.each(['immediate', 'after-save', 'after-edit'])('keeps toast undo specific to the move: %s', async (when) => {
    const wrapper = mount(RepeaterMoveMenu, {
      attachTo: document.body,
      props: { fieldId: 'source' },
      global: { stubs, mocks: { $t: translate } },
    })
    wrappers.push(wrapper)
    await wrapper.get('[data-repeater-move-menu]').trigger('click')
    await wrapper.get('[data-repeater-move-to="items"]').trigger('click')
    const undoMove = alerts.success.mock.calls.at(-1)?.[2].actions[0].onClick
    expect(undoMove).toBeTypeOf('function')
    if (when === 'after-save') {
      store.content.removed_properties = [structuredClone(fields[0])]
      store.syncHistory()
    } else if (when === 'after-edit') {
      store.content.title = 'Another edit'
    }
    undoMove()
    await nextTick()
    if (when === 'after-edit') {
      expect(store.content.title).toBe('Another edit')
      expect(store.content.properties[0].id).toBe('items')
      expect(alerts.error).toHaveBeenCalledWith('editor.field_options.repeater.move_undo_changed', 10000)
    } else {
      expect(store.content.properties).toEqual(fields)
    }
  })

  it('forwards only the selected parent’s child through both inspector wrappers', async () => {
    store.moveFieldToRepeater('source', 'items')
    const dropdown = defineComponent({
      props: ['items'],
      template: '<div><slot /></div>',
    })
    const inspector = shallowMount(FormFieldEdit, {
      global: { stubs: { ...stubs, UDropdownMenu: dropdown }, mocks: { $t: translate } },
    })
    wrappers.push(inspector)
    const optionsProps = inspector.getComponent(FieldOptions).props()
    expect(optionsProps.selectedChildId).toBe('source')
    const parentActions = inspector.getComponent(dropdown).props('items')
    expect(parentActions[0][0]).toEqual({
      type: 'label',
      label: translate('editor.field_options.repeater.parent_actions', { name: fields[1].name }),
    })
    const options = shallowMount(FieldOptions, {
      props: optionsProps,
      global: { stubs, mocks: { $t: translate } },
    })
    wrappers.push(options)
    expect(options.getComponent(RepeaterFieldOptions).props('selectedChildId')).toBe('source')
    await options.setProps({ selectedChildId: 'existing' })
    expect(options.getComponent(RepeaterFieldOptions).props('selectedChildId')).toBe('existing')
    store.selectedRepeaterChild = { repeaterId: 'another-list', fieldId: 'source' }
    await nextTick()
    expect(inspector.getComponent(FieldOptions).props('selectedChildId')).toBeNull()
  })

  it('opens normal repeater settings after a preceding field with the full form context', async () => {
    const list = editor()
    const inspector = shallowMount(FormFieldEdit, {
      global: { stubs, mocks: { $t: translate } },
    })
    wrappers.push(inspector)
    await list.get('[data-field-id="items"] .field-settings-button').trigger('click')
    expect(store.selectedFieldIndex).toBe(1)
    expect(store.showEditFieldSidebar).toBe(true)
    const options = inspector.getComponent(FieldOptions)
    expect(options.props('field')).toBe(store.content.properties[1])
    expect(options.props('form')).toBe(store.content)
    expect(options.props('selectedChildId')).toBeNull()
    store.openSettingsForRepeaterChild('items', 'existing')
    await nextTick()
    expect(options.props('selectedChildId')).toBe('existing')
    expect(options.props('form').properties.map(field => field.id)).toEqual(['source', 'items', 'last'])
  })

  it('expands and focuses move and redo selections through the mounted inspector wrappers', async () => {
    const inspector = shallowMount(defineComponent({
      setup: () => () => store.showEditFieldSidebar ? h(FormFieldEdit) : null,
    }), {
      attachTo: document.body,
      global: {
        mocks: { $t: translate },
        stubs: {
          ...stubs,
          FormFieldEdit: false,
          FieldOptions: false,
          RepeaterFieldOptions: false,
          FieldSettingsGroup: { template: '<section><slot /></section>' },
          UCollapsible: {
            name: 'UCollapsible',
            props: ['open'],
            emits: ['update:open'],
            template: '<div data-move-test-collapsible :data-open="open"><slot /><slot name="content" /></div>',
          },
        },
      },
    })
    wrappers.push(inspector)

    store.moveFieldToRepeater('source', 'items')
    await nextTick()
    await nextTick()
    const assertSelection = () => {
      const repeater = inspector.getComponent(RepeaterFieldOptions)
      expect(repeater.props('form')).toBe(store.content)
      expect(repeater.props('selectedChildId')).toBe('source')
      const child = inspector.get('[data-repeater-id="items"] [data-repeater-child-id="source"]')
      expect(child.get('[data-move-test-collapsible]').attributes('data-open')).toBe('true')
      expect(child.element.contains(document.activeElement)).toBe(true)
      expect(inspector.get('[data-repeater-child-context]').text()).toContain(fields[1].name)
      expect(inspector.get('[data-repeater-child-context]').text()).toContain(fields[0].name)
    }
    assertSelection()

    const revision = store.contentRevision
    const before = JSON.stringify(store.content.data())
    inspector.get('[data-repeater-child-id="source"]').getComponent({ name: 'UCollapsible' })
      .vm.$emit('update:open', false)
    await nextTick()
    expect(inspector.get('[data-repeater-child-context]').text()).not.toContain(fields[0].name)
    inspector.get('[data-repeater-child-id="existing"]').getComponent({ name: 'UCollapsible' })
      .vm.$emit('update:open', true)
    await nextTick()
    expect(inspector.get('[data-repeater-child-context]').text()).toContain('Existing')
    expect(inspector.get('[data-repeater-child-context]').text()).not.toContain(fields[0].name)
    expect(store.contentRevision).toBe(revision)
    expect(JSON.stringify(store.content.data())).toBe(before)

    store.undo()
    await nextTick()
    expect(inspector.findComponent(FormFieldEdit).exists()).toBe(false)
    store.redo()
    await nextTick()
    await nextTick()
    assertSelection()
  })

  it('lets move history keep focus when the compact menu closes but preserves ordinary menu restoration', async () => {
    const dropdown = defineComponent({
      props: ['items', 'content'],
      emits: ['update:open'],
      template: '<div><slot /></div>',
    })
    const navbar = shallowMount(FormEditorNavbar, {
      props: { updateFormLoading: false },
      global: { stubs: { ...stubs, UDropdownMenu: dropdown }, mocks: { $t: translate } },
    })
    wrappers.push(navbar)
    const menu = navbar.findAllComponents(dropdown)[1]
    store.moveFieldToRepeater('source', 'items')
    store.undo()
    await nextTick()

    menu.vm.$emit('update:open', true)
    menu.props('items')[0][1].onSelect()
    const moveClose = new Event('close-auto-focus', { cancelable: true })
    menu.props('content').onCloseAutoFocus(moveClose)
    expect(moveClose.defaultPrevented).toBe(true)
    expect(store.selectedRepeaterChild).toEqual({ repeaterId: 'items', fieldId: 'source' })

    menu.vm.$emit('update:open', true)
    const ordinaryClose = new Event('close-auto-focus', { cancelable: true })
    menu.props('content').onCloseAutoFocus(ordinaryClose)
    expect(ordinaryClose.defaultPrevented).toBe(false)
  })

  it('keeps opening the destination inspector inside the single move undo step', async () => {
    store.moveFieldToRepeater('source', 'items')
    const revision = store.contentRevision
    const options = shallowMount(FieldOptions, {
      props: { field: store.content.properties[0], form: store.content, selectedChildId: 'source' },
      global: { stubs, mocks: { $t: translate } },
    })
    wrappers.push(options)
    await nextTick()
    await vi.advanceTimersByTimeAsync(301)
    expect(store.contentRevision).toBe(revision)
    store.undo()
    await nextTick()
    expect(store.content.properties).toEqual(fields)
    expect(store.canUndo).toBe(false)
  })

  it('preserves focus when the nested editor has already focused a child control', async () => {
    const focusingOptions = defineComponent({
      props: ['field', 'form', 'selectedChildId'],
      setup(props) {
        const root = ref<HTMLElement | null>(null)
        watch(() => props.selectedChildId, (id) => {
          if (id) nextTick(() => root.value?.querySelector<HTMLInputElement>('input')?.focus())
        }, { immediate: true })
        return () => h('div', { ref: root, 'data-repeater-id': props.field.id },
          props.selectedChildId
            ? h('div', { 'data-repeater-child-id': props.selectedChildId, tabindex: -1 }, [h('input')])
            : null,
        )
      },
    })
    store.openSettingsForField(0)
    const inspector = shallowMount(FormFieldEdit, {
      attachTo: document.body,
      global: { stubs: { ...stubs, FieldOptions: focusingOptions }, mocks: { $t: translate } },
    })
    wrappers.push(inspector)
    store.moveFieldToRepeater('source', 'items')
    await nextTick()
    await nextTick()
    const childInput = inspector.get('[data-repeater-child-id="source"] input')
    expect(document.activeElement).toBe(childInput.element)
  })

  it('restores preview focus once its delayed field structure has caught up with undo', async () => {
    const rendered = shallowRef(store.content.properties)
    const wrapper = preview(rendered)
    store.moveFieldToRepeater('source', 'items', { origin: 'preview' })
    rendered.value = store.content.properties
    await nextTick()
    store.undo()
    await nextTick()
    await nextTick()
    expect(store.repeaterMoveNotice.focusPending).toBe(true)
    rendered.value = store.content.properties
    await nextTick()
    await nextTick()
    const input = wrapper.get('[data-field-id="source"] input')
    expect(document.activeElement).toBe(input.element)
    expect(store.repeaterMoveNotice.focusPending).toBe(false)
    const last = wrapper.get('[data-field-id="last"] input')
    ;(last.element as HTMLInputElement).focus()
    rendered.value = [...store.content.properties]
    await nextTick()
    await nextTick()
    expect(document.activeElement).toBe(last.element)
  })
})
