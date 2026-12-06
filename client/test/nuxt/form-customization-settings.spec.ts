// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, defineComponent, ref } from 'vue'
import { createPinia, setActivePinia, storeToRefs } from 'pinia'
import { shallowMount } from '@vue/test-utils'
import FormCustomization from '~/components/open/forms/components/form-components/FormCustomization.vue'
import { useForm } from '~/composables/useForm'
import { useWorkingFormStore } from '~/stores/working_form'
import { PiniaHistory } from '~/plugins/pinia-history'

const flags = vi.hoisted(() => ({ autoNext: true }))

vi.mock('~/composables/query/useCurrentWorkspace', () => ({
  useCurrentWorkspace: () => ({ current: ref({ id: 1 }) }),
}))
vi.mock('~/composables/usePlanFeatureGate', () => ({
  usePlanFeatureGate: () => ({ isAllowed: ref(true), requestUpgrade: vi.fn() }),
}))
vi.mock('~/composables/useConfetti', () => ({
  useConfetti: () => ({ play: vi.fn() }),
}))
vi.mock('~/composables/useAlert', () => ({
  useAlert: () => ({ success: vi.fn(), error: vi.fn(), warning: vi.fn(), confirm: vi.fn() }),
}))
vi.mock('~/composables/query/useWorkspaces', () => ({
  useWorkspaces: () => ({ saveBrand: vi.fn() }),
}))
vi.mock('~/composables/useFeatureFlag', () => ({
  useFeatureFlag: () => flags.autoNext,
  useFeatureFlagRef: () => ref(flags.autoNext),
}))

const toggleStub = defineComponent({
  props: { name: String, modelValue: Boolean },
  emits: ['update:modelValue'],
  template: '<button type="button" :data-setting="name" :aria-pressed="modelValue" @click="$emit(\'update:modelValue\', !modelValue)"><slot /></button>',
})

/*
  The design tab groups its controls inside FieldSettingsGroup disclosures.
  shallowMount stubs that wrapper and drops its default slot with it, which
  would hide every switch this file asserts on. Stubbing it as a pass-through
  keeps the tab's real control tree reachable while leaving the disclosure
  chrome itself out of scope here — FieldSettingsGroup has its own tests.
*/
const settingsGroupStub = defineComponent({
  props: {
    id: String,
    icon: String,
    iconClass: String,
    title: String,
    description: String,
    first: Boolean,
    collapsible: Boolean,
    defaultOpen: { type: Boolean, default: true },
    badge: [String, Number],
  },
  template: '<section :data-settings-group="id"><slot /></section>',
})

let store: ReturnType<typeof useWorkingFormStore>
const wrappers: ReturnType<typeof shallowMount>[] = []

function mountDesign(presentationStyle: string, settings: unknown) {
  store.set(useForm({ title: 'Draft', properties: [], presentation_style: presentationStyle, settings }))
  const wrapper = shallowMount(FormCustomization, {
    global: {
      mocks: { $t: (key: string) => key },
      stubs: { ToggleSwitchInput: toggleStub, FieldSettingsGroup: settingsGroupStub },
    },
  })
  wrappers.push(wrapper)
  return wrapper
}

beforeEach(() => {
  vi.useFakeTimers()
  const pinia = createPinia()
  pinia.use(PiniaHistory)
  createApp({}).use(pinia)
  setActivePinia(pinia)
  store = useWorkingFormStore()
  flags.autoNext = true
  vi.stubGlobal('storeToRefs', storeToRefs)
  vi.stubGlobal('useI18n', () => ({ t: (key: string) => key }))
})

afterEach(() => {
  wrappers.splice(0).forEach(wrapper => wrapper.unmount())
  store.$dispose()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('Design settings without mount-time edits', () => {
  it.each([undefined, null, []])('leaves classic settings %j unchanged on opening', (settings) => {
    mountDesign('classic', settings)
    expect(store.content.settings).toEqual(settings)
    expect(store.canUndo).toBe(false)
  })

  it('shows the focused renderer defaults without changing an empty API settings array', async () => {
    const wrapper = mountDesign('focused', [])
    const arrows = wrapper.get('[data-setting="settings.navigation_arrows"]')
    const autoNext = wrapper.get('[data-setting="settings.auto_next"]')
    expect(arrows.attributes('aria-pressed')).toBe('true')
    expect(autoNext.attributes('aria-pressed')).toBe('true')
    expect(store.content.settings).toEqual([])
    expect(store.canUndo).toBe(false)

    await arrows.trigger('click')
    expect(store.content.settings).toEqual({ navigation_arrows: false })
    await autoNext.trigger('click')
    expect(store.content.settings).toEqual({ navigation_arrows: false, auto_next: false })
    expect(store.canUndo).toBe(true)
  })

  it('preserves explicit false values and unrelated settings when a switch changes', async () => {
    const settings = { navigation_arrows: false, auto_next: false, other: 'keep' }
    const wrapper = mountDesign('focused', { ...settings })
    const arrows = wrapper.get('[data-setting="settings.navigation_arrows"]')
    expect(arrows.attributes('aria-pressed')).toBe('false')
    expect(wrapper.get('[data-setting="settings.auto_next"]').attributes('aria-pressed')).toBe('false')
    expect(store.content.settings).toEqual(settings)
    expect(store.canUndo).toBe(false)

    await arrows.trigger('click')
    expect(store.content.settings).toEqual({ ...settings, navigation_arrows: true })
  })

  it('keeps auto-next behind its feature flag without clearing a saved preference', () => {
    flags.autoNext = false
    const wrapper = mountDesign('focused', { auto_next: false })
    expect(wrapper.find('[data-setting="settings.auto_next"]').exists()).toBe(false)
    expect(store.content.settings).toEqual({ auto_next: false })
    expect(store.canUndo).toBe(false)
  })
})
