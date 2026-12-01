// @vitest-environment nuxt
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { computed, ref } from 'vue'

/**
 * The Hebrew formula generator.
 *
 * The assertions here stand for ways an author could be left stuck: a spinner
 * that never stops, a refusal shown as a generic failure, a generated formula
 * silently renaming a field the author already titled, or a paid control shown
 * to someone who cannot use it.
 */

const generateFormula = vi.fn()
const get = vi.fn()
const applyQuota = vi.fn()
const refreshQuota = vi.fn()
const quota = ref<{ used: number, limit: number, remaining: number, target_plan?: string } | null>(null)
const isExhausted = ref(false)
const openPlanLimitUpgrade = vi.fn()
const openUserSettings = vi.fn()

vi.mock('~/api/forms', () => ({
  formsApi: {
    ai: {
      generateFormula: (...args: unknown[]) => generateFormula(...args),
      get: (...args: unknown[]) => get(...args),
    },
  },
}))

vi.mock('~/composables/usePlanLimitUpgrade', () => ({
  handlePlanLimitError: () => false,
  openPlanLimitUpgrade: (...args: unknown[]) => openPlanLimitUpgrade(...args),
}))
vi.mock('~/composables/useAppModals', () => ({
  useAppModals: () => ({ openUserSettings }),
}))

vi.mock('~/composables/forms/useAiQuota', () => ({
  useAiQuota: () => ({
    quota,
    remaining: ref(99),
    isExhausted,
    apply: applyQuota,
    refresh: refreshQuota,
  }),
}))

const workspaceFeatures = ref<Record<string, boolean>>({ ai_generation: true })

vi.mock('~/composables/useAuthFlow', () => ({
  useIsAuthenticated: () => ({ isAuthenticated: ref(true) }),
}))

vi.mock('~/composables/query/useCurrentWorkspace', () => ({
  useCurrentWorkspace: () => ({
    current: computed(() => ({ features: workspaceFeatures.value })),
  }),
}))

vi.mock('~/composables/useFeatureFlag', () => ({
  useFeatureFlagRef: () => ref(true),
}))

const AiFormulaGenerator = (
  await import('~/components/open/forms/fields/components/AiFormulaGenerator.vue')
).default

const translate = (key: string) => key

const mountGenerator = (props: Record<string, unknown> = {}) =>
  mount(AiFormulaGenerator, {
    props: {
      fieldId: 'total',
      formula: '',
      formTitle: 'הזמנה',
      referenceOptions: [
        { id: 'price', name: 'מחיר', type: 'number' },
        { id: 'qty', name: 'כמות', type: 'number' },
      ],
      ...props,
    },
    global: {
      mocks: { $t: translate },
      stubs: {
        UIcon: true,
        UTooltip: { template: '<div><slot /></div>' },
        // Render the popover content inline so the form inside it is testable
        // without driving the popover's open state.
        UPopover: { template: '<div><slot /><slot name="content" /></div>' },
        UButton: {
          props: ['label', 'disabled', 'loading'],
          template: '<button :disabled="disabled" @click="$emit(\'click\')">{{ label }}</button>',
        },
      },
    },
  })

describe('AiFormulaGenerator', () => {
  beforeEach(() => {
    generateFormula.mockReset()
    get.mockReset()
    applyQuota.mockReset()
    refreshQuota.mockReset()
    openPlanLimitUpgrade.mockReset()
    openUserSettings.mockReset()
    quota.value = null
    isExhausted.value = false
    workspaceFeatures.value = { ai_generation: true }
    vi.stubGlobal('useI18n', () => ({ locale: ref('he'), t: translate }))
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('sends the unsaved field list as prompt context', async () => {
    generateFormula.mockResolvedValue({
      ai_form_completion_id: 7,
      ai_usage: { used: 1, limit: 100, remaining: 99 },
    })
    get.mockResolvedValue({
      ai_form_completion: {
        status: 'completed',
        result: JSON.stringify({
          success: true,
          formula: '{price} * {qty}',
          name: 'סך הכול',
          explanation: 'מכפיל את המחיר בכמות.',
        }),
      },
    })

    const wrapper = mountGenerator()
    await wrapper.find('textarea').setValue('מחיר כפול כמות')
    await wrapper.findAll('button').at(-1)!.trigger('click')
    await flushPromises()

    // A formula is normally written against edits that have not been saved yet,
    // so the field list must travel with the request rather than be re-read
    // from the stored form.
    expect(generateFormula).toHaveBeenCalledWith({
      formula_prompt: 'מחיר כפול כמות',
      context: {
        title: 'הזמנה',
        field_id: 'total',
        existing_formula: '',
        available_fields: [
          { id: 'price', name: 'מחיר', type: 'number' },
          { id: 'qty', name: 'כמות', type: 'number' },
        ],
      },
    })
    expect(applyQuota).toHaveBeenCalledWith({ used: 1, limit: 100, remaining: 99 })
    expect(wrapper.emitted('accepted')?.[0]).toEqual([7])
  })

  it('emits the generated formula and its Hebrew explanation', async () => {
    generateFormula.mockResolvedValue({ ai_form_completion_id: 7 })
    get.mockResolvedValue({
      ai_form_completion: {
        status: 'completed',
        result: JSON.stringify({
          success: true,
          formula: '{price} * {qty}',
          name: 'סך הכול',
          explanation: 'מכפיל את המחיר בכמות.',
        }),
      },
    })

    const wrapper = mountGenerator()
    await wrapper.find('textarea').setValue('מחיר כפול כמות')
    await wrapper.findAll('button').at(-1)!.trigger('click')
    await flushPromises()

    expect(wrapper.emitted('generated')?.[0]?.[0]).toEqual({
      formula: '{price} * {qty}',
      name: 'סך הכול',
      explanation: 'מכפיל את המחיר בכמות.',
    })
    expect(wrapper.text()).toContain('מכפיל את המחיר בכמות.')
  })

  it('shows a refusal in Hebrew instead of emitting a formula', async () => {
    generateFormula.mockResolvedValue({ ai_form_completion_id: 7 })
    get.mockResolvedValue({
      ai_form_completion: {
        status: 'completed',
        result: JSON.stringify({
          success: false,
          formula: '',
          name: '',
          explanation: 'לא ניתן לבטא תנאים בנוסחה.',
        }),
      },
    })

    const wrapper = mountGenerator()
    await wrapper.find('textarea').setValue('אם הסכום גדול מ-100 אז הנחה')
    await wrapper.findAll('button').at(-1)!.trigger('click')
    await flushPromises()

    expect(wrapper.emitted('generated')).toBeUndefined()
    expect(wrapper.text()).toContain('לא ניתן לבטא תנאים בנוסחה.')
  })

  it('stops loading when the generation fails', async () => {
    generateFormula.mockResolvedValue({ ai_form_completion_id: 7 })
    get.mockResolvedValue({
      ai_form_completion: { status: 'failed', error: 'נכשל' },
    })

    const wrapper = mountGenerator()
    await wrapper.find('textarea').setValue('משהו')
    await wrapper.findAll('button').at(-1)!.trigger('click')
    await flushPromises()

    expect(wrapper.text()).toContain('נכשל')
    expect(wrapper.emitted('generated')).toBeUndefined()
    expect(refreshQuota).toHaveBeenCalledOnce()
  })

  it('keeps polling through the server job timeout window', async () => {
    vi.useFakeTimers()
    generateFormula.mockResolvedValue({ ai_form_completion_id: 7 })
    get.mockImplementation(async () => ({
      ai_form_completion: get.mock.calls.length < 105
        ? { status: 'pending' }
        : {
            status: 'completed',
            result: JSON.stringify({
              success: true,
              formula: '{price} * {qty}',
              name: 'סך הכול',
              explanation: 'הושלם בקצה חלון העיבוד.',
            }),
          },
    }))

    const wrapper = mountGenerator()
    await wrapper.find('textarea').setValue('מחיר כפול כמות')
    await wrapper.findAll('button').at(-1)!.trigger('click')
    await vi.advanceTimersByTimeAsync(208_000)
    await flushPromises()

    expect(get).toHaveBeenCalledTimes(105)
    expect(wrapper.emitted('generated')?.[0]?.[0]).toMatchObject({
      formula: '{price} * {qty}',
    })
  })

  it('does not leave the button spinning on a malformed result', async () => {
    generateFormula.mockResolvedValue({ ai_form_completion_id: 7 })
    get.mockResolvedValue({
      ai_form_completion: { status: 'completed', result: 'not json' },
    })

    const wrapper = mountGenerator()
    await wrapper.find('textarea').setValue('משהו')
    await wrapper.findAll('button').at(-1)!.trigger('click')
    await flushPromises()

    expect(wrapper.text()).toContain('editor.field_options.computed.ai_failed')
    expect(wrapper.emitted('generated')).toBeUndefined()
  })

  it('warns when the form has no field a formula could reference', () => {
    const wrapper = mountGenerator({ referenceOptions: [] })

    expect(wrapper.text()).toContain('editor.field_options.computed.ai_no_fields')
  })

  it('explains disabled AI without recommending a paid plan', async () => {
    workspaceFeatures.value = { ai_generation: false }
    quota.value = { used: 100, limit: 100, remaining: 0, target_plan: 'basic' }
    isExhausted.value = true

    const wrapper = mountGenerator()

    expect(wrapper.find('textarea').exists()).toBe(false)
    await wrapper.get('button').trigger('click')

    expect(openUserSettings).toHaveBeenCalledWith('billing')
    expect(openPlanLimitUpgrade).not.toHaveBeenCalled()
  })

  it('opens the backend-selected allowance upgrade instead of a request that must fail', async () => {
    quota.value = { used: 100, limit: 100, remaining: 0, target_plan: 'basic' }
    isExhausted.value = true

    const wrapper = mountGenerator()

    expect(wrapper.find('textarea').exists()).toBe(false)
    const upgrade = wrapper.find('[data-testid="ai-formula-exhausted-upgrade"]')
    expect(upgrade.exists()).toBe(true)

    await upgrade.trigger('click')

    expect(openPlanLimitUpgrade).toHaveBeenCalledWith({
      type: 'plan_limit',
      code: 'ai_generations',
      target_plan: 'basic',
    })
    expect(openUserSettings).not.toHaveBeenCalled()
  })

  it('resolves a missing allowance target for the quota badge and dialog', async () => {
    quota.value = { used: 10, limit: 10, remaining: 0 }
    isExhausted.value = true

    const wrapper = mountGenerator()
    await wrapper.get('[data-testid="ai-formula-exhausted-upgrade"]').trigger('click')

    expect(openPlanLimitUpgrade).toHaveBeenCalledWith({
      type: 'plan_limit',
      code: 'ai_generations',
      target_plan: 'lite',
    })
  })

  it('checks access again when a previously available generate button is pressed', async () => {
    const wrapper = mountGenerator()
    await wrapper.get('textarea').setValue('מחיר כפול כמות')
    const generate = wrapper.findAll('button').at(-1)!
    workspaceFeatures.value = { ai_generation: false }

    await generate.trigger('click')

    expect(openUserSettings).toHaveBeenCalledWith('billing')
    expect(openPlanLimitUpgrade).not.toHaveBeenCalled()
    expect(generateFormula).not.toHaveBeenCalled()
  })

  it('checks the allowance again before submitting a formula-generation request', async () => {
    const wrapper = mountGenerator()
    await wrapper.get('textarea').setValue('מחיר כפול כמות')
    const generate = wrapper.findAll('button').at(-1)!
    quota.value = { used: 100, limit: 100, remaining: 0, target_plan: 'basic' }
    isExhausted.value = true

    await generate.trigger('click')

    expect(openPlanLimitUpgrade).toHaveBeenCalledWith({
      type: 'plan_limit',
      code: 'ai_generations',
      target_plan: 'basic',
    })
    expect(openUserSettings).not.toHaveBeenCalled()
    expect(generateFormula).not.toHaveBeenCalled()
  })
})
