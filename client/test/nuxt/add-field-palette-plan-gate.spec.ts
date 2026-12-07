// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount, shallowMount } from '@vue/test-utils'
import { computed, ref } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import AddFormBlock from '~/components/open/forms/components/form-components/AddFormBlock.vue'
import OpenForm from '~/components/open/forms/OpenForm.vue'
import blocksTypes from '~/data/blocks_types.json'
import { FALLBACK_PLAN_MATRIX } from '~/lib/billing/plan-matrix'
import { translateWith } from '../support/i18n'

const workspace = ref({
  id: 1,
  plan_tier: 'free',
  features: { ...FALLBACK_PLAN_MATRIX.tiers.free.features },
})
const deploymentEnabled = ref(true)
const billingEnabled = ref(true)
const openUpgrade = vi.fn()
const logEvent = vi.fn()
const wrappers: ReturnType<typeof mount>[] = []
const store = {
  content: { properties: [], presentation_style: 'classic' },
  draggingNewBlock: false,
  sidebarBounce: false,
  addFieldSearchFocusNonce: 0,
  addBlock: vi.fn(),
  closeAddFieldSidebar: vi.fn(),
  resetBlockForm: vi.fn(),
  // The real store's preset registry, which the palette fills in.
  presets: new Map<string, () => { field: Record<string, unknown>, settingsGroup?: string }>(),
  registerBlockPreset(name: string, preset: () => { field: Record<string, unknown>, settingsGroup?: string }) {
    this.presets.set(name, preset)
  },
  blockPreset(type: unknown) {
    return typeof type === 'string' ? this.presets.get(type)?.() ?? null : null
  },
}

vi.mock('~/composables/query/useCurrentWorkspace', () => ({
  useCurrentWorkspace: () => ({ current: workspace }),
}))
vi.mock('~/composables/useFeatureFlag', () => ({
  useFeatureFlag: (key: string, fallback = false) => (
    key === 'billing.enabled' ? billingEnabled.value : fallback
  ),
  useFeatureFlagRef: (key: string, fallback = false) => computed(() => (
    key === 'repeatable_groups' ? deploymentEnabled.value
      : key === 'billing.enabled' ? billingEnabled.value : fallback
  )),
}))
vi.mock('~/composables/usePlanLimitUpgrade', () => ({
  openPlanLimitUpgrade: (...args: unknown[]) => openUpgrade(...args),
}))
vi.mock('~/composables/useAmplitude', () => ({
  useAmplitude: () => ({ logEvent }),
}))
vi.mock('~/stores/working_form', () => ({
  useWorkingFormStore: () => store,
}))
vi.mock('~/components/open/forms/OpenFormField.vue', () => ({
  default: { name: 'OpenFormField', template: '<div />' },
}))

const translate = (key: string, named?: Record<string, unknown>) => translateWith('he', key, named)

function useTier(tier: keyof typeof FALLBACK_PLAN_MATRIX.tiers) {
  workspace.value = {
    id: 1,
    plan_tier: tier,
    features: { ...FALLBACK_PLAN_MATRIX.tiers[tier].features },
  }
}

function mountPalette() {
  const wrapper = mount(AddFormBlock, {
    global: {
      mocks: { $t: translate },
      stubs: {
        Icon: true,
        UButton: { template: '<button><slot /></button>' },
        UBadge: { template: '<span><slot /></span>' },
        UInput: {
          props: ['modelValue'],
          emits: ['update:modelValue'],
          template: '<div><input :value="modelValue" @input="$emit(\'update:modelValue\', $event.target.value)"><slot name="trailing" /></div>',
        },
        AiFieldGenerator: true,
        BlockTypeIcon: true,
        VueDraggable: {
          name: 'VueDraggable',
          props: ['clone'],
          template: '<div><slot /></div>',
        },
      },
    },
  })
  wrappers.push(wrapper)
  return wrapper
}

function itemListRow(wrapper: ReturnType<typeof mount>) {
  const row = wrapper.findAll('button[data-block-index]')
    .find(button => button.text().includes(blocksTypes.repeater.title))
  expect(row).toBeDefined()
  return row!
}

function mountPreview() {
  const getTargetDropIndex = vi.fn((index: number) => index + 2)
  const wrapper = shallowMount(OpenForm, {
    props: {
      formManager: {
        config: ref({ title: 'Preview', properties: [] }),
        state: { currentPage: 0 },
        strategy: ref({ admin: { allowDragging: true }, display: { showBranding: false } }),
        structure: ref({ getTargetDropIndex }),
      },
    },
    global: {
      provide: { 'formy:editor:workspace': workspace },
      mocks: { $t: translate },
      stubs: {
        Icon: true,
        VueDraggable: {
          name: 'VueDraggable',
          emits: ['add'],
          template: '<div><slot /></div>',
        },
      },
    },
  })
  wrappers.push(wrapper)
  return { wrapper, getTargetDropIndex }
}

function expectBasicUpgrade() {
  expect(store.addBlock).not.toHaveBeenCalled()
  expect(logEvent).not.toHaveBeenCalled()
  expect(openUpgrade).toHaveBeenCalledOnce()
  expect(openUpgrade).toHaveBeenCalledWith(
    {
      type: 'plan_limit', code: 'repeatable_groups', feature: 'repeatable_groups', target_plan: 'basic',
      context: { workspace_id: 1 },
    },
  )
}

beforeEach(() => {
  setActivePinia(createPinia())
  vi.clearAllMocks()
  store.addBlock.mockImplementation(type => ({ type }))
  useTier('free')
  deploymentEnabled.value = true
  billingEnabled.value = true
  vi.stubGlobal('useWorkingFormStore', () => store)
  vi.stubGlobal('useIsAuthenticated', () => ({ isAuthenticated: ref(true) }))
  vi.stubGlobal('useI18n', () => ({ t: translate, locale: ref('he') }))
})

afterEach(() => {
  wrappers.splice(0).forEach(wrapper => wrapper.unmount())
  vi.unstubAllGlobals()
})

describe.each(['classic', 'focused'])('item list access in the %s palette', (style) => {
  beforeEach(() => { store.content.presentation_style = style })

  it.each(['free', 'lite'] as const)('shows a localized Basic badge and offers an upgrade on %s', async (tier) => {
    useTier(tier)
    const row = itemListRow(mountPalette())

    expect(row.text()).toContain(translate('plan_limits.plan_labels.basic'))
    await row.trigger('click')

    expectBasicUpgrade()
  })

  it.each(['basic', 'pro', 'enterprise'] as const)('allows %s without an account flag or badge', async (tier) => {
    useTier(tier)
    const wrapper = mountPalette()
    const row = itemListRow(wrapper)

    expect(row.text()).not.toContain(translate('plan_limits.plan_labels.basic'))
    await row.trigger('click')

    expect(store.addBlock).toHaveBeenCalledExactlyOnceWith('repeater', null, true, workspace.value)
    expect(logEvent).toHaveBeenCalledExactlyOnceWith('repeatable_group_added')
    expect(openUpgrade).not.toHaveBeenCalled()
    expect(wrapper.getComponent({ name: 'VueDraggable' }).props('clone')(blocksTypes.repeater))
      .toBe('repeater')
  })

  it.each(['free', 'lite'] as const)('honors an account flag granted to %s', async (tier) => {
    useTier(tier)
    workspace.value.features.repeatable_groups = true
    const row = itemListRow(mountPalette())

    expect(row.text()).not.toContain(translate('plan_limits.plan_labels.basic'))
    await row.trigger('click')

    expect(store.addBlock).toHaveBeenCalledExactlyOnceWith('repeater', null, true, workspace.value)
    expect(openUpgrade).not.toHaveBeenCalled()
  })

  it('offers Basic instead of adding an item list from keyboard search', async () => {
    useTier('lite')
    const wrapper = mountPalette()
    await wrapper.get('input').setValue('repeater')
    expect(wrapper.findAll('button[data-block-index]')).toHaveLength(1)

    await wrapper.get('input').trigger('keydown', { key: 'Enter' })

    expectBasicUpgrade()
  })

  it.each(['free', 'lite'] as const)('refuses a drag clone on %s and offers Basic', (tier) => {
    useTier(tier)
    const wrapper = mountPalette()
    const clone = wrapper.getComponent({ name: 'VueDraggable' }).props('clone')

    expect(clone(blocksTypes.repeater)).toBeUndefined()
    expectBasicUpgrade()
  })

  it('updates the badge and access after an upgrade without remounting', async () => {
    useTier('lite')
    const wrapper = mountPalette()
    expect(itemListRow(wrapper).text()).toContain(translate('plan_limits.plan_labels.basic'))

    useTier('basic')
    await wrapper.vm.$nextTick()
    const row = itemListRow(wrapper)
    expect(row.text()).not.toContain(translate('plan_limits.plan_labels.basic'))
    await row.trigger('click')

    expect(store.addBlock).toHaveBeenCalledExactlyOnceWith('repeater', null, true, workspace.value)
    expect(openUpgrade).not.toHaveBeenCalled()
  })

  it('preserves unrestricted access when billing is disabled', async () => {
    billingEnabled.value = false
    const row = itemListRow(mountPalette())
    expect(row.text()).not.toContain(translate('plan_limits.plan_labels.basic'))
    await row.trigger('click')
    expect(store.addBlock).toHaveBeenCalledExactlyOnceWith('repeater', null, true, workspace.value)
    expect(openUpgrade).not.toHaveBeenCalled()
  })

  it('still respects the deployment kill switch', () => {
    useTier('basic')
    deploymentEnabled.value = false
    const wrapper = mountPalette()
    expect(wrapper.text()).not.toContain(blocksTypes.repeater.title)
  })
})

describe('item list drops into the live preview', () => {
  it.each(['free', 'lite'] as const)('does not insert an empty field after refusing a %s drag', (tier) => {
    useTier(tier)
    const palette = mountPalette()
    const clone = palette.getComponent({ name: 'VueDraggable' }).props('clone')(blocksTypes.repeater)
    const { wrapper, getTargetDropIndex } = mountPreview()

    wrapper.getComponent({ name: 'VueDraggable' }).vm.$emit('add', { newIndex: 1, clonedData: clone })

    expect(getTargetDropIndex).not.toHaveBeenCalled()
    expectBasicUpgrade()
  })

  it('still inserts an allowed Basic item list at the preview drop position', () => {
    useTier('basic')
    const palette = mountPalette()
    const clone = palette.getComponent({ name: 'VueDraggable' }).props('clone')(blocksTypes.repeater)
    const { wrapper, getTargetDropIndex } = mountPreview()

    wrapper.getComponent({ name: 'VueDraggable' }).vm.$emit('add', { newIndex: 1, clonedData: clone })

    expect(getTargetDropIndex).toHaveBeenCalledWith(1, 0)
    expect(store.addBlock).toHaveBeenCalledExactlyOnceWith('repeater', 3, false, workspace.value)
    expect(openUpgrade).not.toHaveBeenCalled()
  })
})

describe('the "מספר רץ" row', () => {
  function runningNumberRow(wrapper: ReturnType<typeof mount>) {
    const row = wrapper.find('button[data-block-type="auto_number"]')
    expect(row.exists()).toBe(true)
    return row
  }

  it('sits beside "מספר" and says what it is for', () => {
    const wrapper = mountPalette()
    const types = wrapper.findAll('button[data-block-index]').map(button => button.attributes('data-block-type'))
    expect(types[types.indexOf('number') + 1]).toBe('auto_number')
    const row = runningNumberRow(wrapper)
    expect(row.text()).toContain(translate('editor.auto_number_block.title'))
    expect(row.text()).toContain(translate('editor.auto_number_block.description'))
  })

  it('offers Lite on free, as the numbering switch does, and adds nothing', async () => {
    const row = runningNumberRow(mountPalette())
    expect(row.text()).toContain(translate('plan_limits.plan_labels.lite'))
    await row.trigger('click')
    expect(store.addBlock).not.toHaveBeenCalled()
    expect(openUpgrade).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      code: 'generated_ids', feature: 'generated_ids', target_plan: 'lite',
    }))
  })

  it('adds the preset on a plan with generated ids, by click and by drag', async () => {
    useTier('lite')
    const wrapper = mountPalette()
    await runningNumberRow(wrapper).trigger('click')
    expect(store.addBlock).toHaveBeenCalledExactlyOnceWith('auto_number', null, true, workspace.value)
    expect(openUpgrade).not.toHaveBeenCalled()
    expect(wrapper.getComponent({ name: 'VueDraggable' }).props('clone')({ name: 'auto_number' }))
      .toBe('auto_number')
  })

  it('tells the store how to add it, so the store and the gates need no palette code', () => {
    store.presets.clear()
    mountPalette()
    expect(store.blockPreset('auto_number')).toEqual({
      field: { type: 'text', name: 'מספר רץ', generates_auto_increment_id: true, generates_uuid: false, hidden: true },
      settingsGroup: 'advanced',
    })
  })

  it('is found by "מספר קבלה"', async () => {
    const wrapper = mountPalette()
    await wrapper.find('input').setValue('מספר קבלה')
    const types = wrapper.findAll('button[data-block-index]').map(button => button.attributes('data-block-type'))
    expect(types[0]).toBe('auto_number')
  })
})
