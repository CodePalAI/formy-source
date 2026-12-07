// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { computed, ref } from 'vue'
import { createPinia, setActivePinia, storeToRefs } from 'pinia'
import { useWorkingFormStore } from '~/stores/working_form'
import { FALLBACK_PLAN_MATRIX } from '~/lib/billing/plan-matrix'

const workspace = ref({ features: { ai_generation: true } })
const quota = ref<{ used: number, limit: number, remaining: number, target_plan?: string } | null>(null)
const openPlanLimitUpgrade = vi.fn()
const openUserSettings = vi.fn()
const generateFields = vi.fn()
const wrappers: ReturnType<typeof mount>[] = []

vi.mock('~/api/forms', () => ({
  formsApi: { ai: { generateFields: (...args: unknown[]) => generateFields(...args) } },
}))
vi.mock('~/composables/usePlanLimitUpgrade', () => ({
  openPlanLimitUpgrade: (...args: unknown[]) => openPlanLimitUpgrade(...args),
  handlePlanLimitError: () => false,
}))
vi.mock('~/composables/useAppModals', () => ({
  useAppModals: () => ({ openUserSettings }),
}))
vi.mock('~/composables/query/useCurrentWorkspace', () => ({
  useCurrentWorkspace: () => ({ current: workspace }),
}))
vi.mock('~/composables/useAuthFlow', () => ({
  useIsAuthenticated: () => ({ isAuthenticated: ref(true) }),
}))
vi.mock('~/composables/useFeatureFlag', () => ({
  useFeatureFlagRef: () => ref(true),
}))
vi.mock('~/composables/forms/useAiQuota', () => ({
  useAiQuota: () => ({
    quota,
    remaining: computed(() => quota.value?.remaining ?? null),
    isExhausted: computed(() => quota.value?.remaining === 0),
    apply: vi.fn(),
    refresh: vi.fn(),
  }),
}))

import AiFieldGenerator from '../../components/open/forms/components/form-components/components/AiFieldGenerator.vue'

function mountGenerator() {
  const wrapper = mount(AiFieldGenerator, {
    global: {
      mocks: { $t: (key: string) => key },
      stubs: {
        UTooltip: { name: 'UTooltip', props: ['text'], template: '<div><slot /></div>' },
        UPopover: { template: '<div><slot /><slot name="content" /></div>' },
        UButton: {
          props: ['label', 'disabled', 'loading'],
          emits: ['click'],
          template: '<button :disabled="disabled" @click="$emit(\'click\')">{{ label }}</button>',
        },
        TextAreaInput: {
          props: ['form', 'name'],
          template: '<textarea v-model="form[name]" />',
        },
      },
    },
  })
  wrappers.push(wrapper)
  return wrapper
}

beforeEach(() => {
  setActivePinia(createPinia())
  vi.stubGlobal('useWorkingFormStore', useWorkingFormStore)
  vi.stubGlobal('storeToRefs', storeToRefs)
  useWorkingFormStore().set({ title: 'Contact', properties: [] })
  workspace.value = { features: { ai_generation: true } }
  quota.value = null
  openPlanLimitUpgrade.mockReset()
  openUserSettings.mockReset()
  generateFields.mockReset()
})

afterEach(() => {
  wrappers.splice(0).forEach(wrapper => wrapper.unmount())
})

describe('AI field generator plan guidance', () => {
  it.each(Object.entries(FALLBACK_PLAN_MATRIX.tiers))('keeps the generator available on %s', (_tier, plan) => {
    workspace.value = { features: plan.features }

    expect(mountGenerator().find('textarea').exists()).toBe(true)
  })

  it('opens the backend-selected quota upgrade when requests are exhausted', async () => {
    quota.value = { used: 100, limit: 100, remaining: 0, target_plan: 'basic' }
    const wrapper = mountGenerator()
    expect(wrapper.find('textarea').exists()).toBe(false)
    await wrapper.get('[data-testid="ai-field-exhausted-upgrade"]').trigger('click')

    expect(openPlanLimitUpgrade).toHaveBeenCalledWith({
      type: 'plan_limit',
      code: 'ai_generations',
      target_plan: 'basic',
    })
    expect(openUserSettings).not.toHaveBeenCalled()
    expect(generateFields).not.toHaveBeenCalled()
  })

  it('explains disabled AI without claiming that Lite unlocks it', async () => {
    workspace.value = { features: { ai_generation: false } }
    quota.value = { used: 100, limit: 100, remaining: 0, target_plan: 'basic' }
    const wrapper = mountGenerator()

    expect(wrapper.find('textarea').exists()).toBe(false)
    expect(wrapper.getComponent({ name: 'UTooltip' }).props('text')).toBe('editor.ai_chat.locked_body')
    expect(wrapper.get('button').attributes('aria-label')).toBe('editor.ai_chat.locked_cta')
    await wrapper.get('button').trigger('click')

    expect(openUserSettings).toHaveBeenCalledWith('billing')
    expect(openPlanLimitUpgrade).not.toHaveBeenCalled()
    expect(generateFields).not.toHaveBeenCalled()
  })

  it('checks access again when a previously available generate button is pressed', async () => {
    const wrapper = mountGenerator()
    await wrapper.get('textarea').setValue('Add a phone field')
    const generate = wrapper.findAll('button').at(-1)!
    workspace.value = { features: { ai_generation: false } }

    await generate.trigger('click')

    expect(openUserSettings).toHaveBeenCalledWith('billing')
    expect(openPlanLimitUpgrade).not.toHaveBeenCalled()
    expect(generateFields).not.toHaveBeenCalled()
  })

  it('checks the allowance again before submitting a field-generation request', async () => {
    const wrapper = mountGenerator()
    await wrapper.get('textarea').setValue('Add a phone field')
    const generate = wrapper.findAll('button').at(-1)!
    quota.value = { used: 100, limit: 100, remaining: 0, target_plan: 'basic' }

    await generate.trigger('click')

    expect(openPlanLimitUpgrade).toHaveBeenCalledWith({
      type: 'plan_limit',
      code: 'ai_generations',
      target_plan: 'basic',
    })
    expect(openUserSettings).not.toHaveBeenCalled()
    expect(generateFields).not.toHaveBeenCalled()
  })
})
