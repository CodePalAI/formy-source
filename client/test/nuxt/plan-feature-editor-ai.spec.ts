// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { computed, ref } from 'vue'
import type { Component } from 'vue'
import { createPinia, setActivePinia, storeToRefs } from 'pinia'
import { useWorkingFormStore } from '~/stores/working_form'
import { FALLBACK_PLAN_MATRIX } from '~/lib/billing/plan-matrix'
import { translateWith } from '../support/i18n'

const workspace = ref<Record<string, unknown>>({})
const quota = ref<{ used: number, limit: number, remaining: number, target_plan?: string } | null>(null)
const aiEnabled = ref(true)
const authenticated = ref(true)
const locale = ref<'en' | 'he'>('en')
const openUpgrade = vi.fn()
const openUserSettings = vi.fn()
const generate = vi.fn()
const getJob = vi.fn()
const uploadAttachment = vi.fn(() => Promise.resolve({
  attachment: { id: 'att-1', name: 'form.pdf', size: 1024, mime_type: 'application/pdf' },
}))
const alertSuccess = vi.fn()
const send = vi.fn()
const read = vi.fn()
const refreshQuota = vi.fn()
const wrappers: ReturnType<typeof mount>[] = []
const t = (key: string, params?: Record<string, unknown>) => translateWith(locale.value, key, params)

vi.mock('~/api/forms', () => ({
  formsApi: {
    ai: {
      generateFields: (...args: unknown[]) => generate(...args),
      generateFormula: (...args: unknown[]) => generate(...args),
      get: (...args: unknown[]) => getJob(...args),
      uploadAttachment: (...args: unknown[]) => uploadAttachment(...args),
      // The chat asks the server what request this form was built from as soon
      // as it mounts. Nothing here is about that.
      origin: () => Promise.resolve({ ai_origin: null }),
    },
  },
}))
vi.mock('~/composables/usePlanLimitUpgrade', () => ({
  openPlanLimitUpgrade: (...args: unknown[]) => openUpgrade(...args),
  handlePlanLimitError: () => false,
}))
vi.mock('~/composables/useAppModals', () => ({
  useAppModals: () => ({ openUserSettings, openSubscriptionModal: vi.fn() }),
}))
vi.mock('~/composables/query/useCurrentWorkspace', () => ({
  useCurrentWorkspace: () => ({ current: workspace }),
}))
vi.mock('~/composables/query/forms/useFormIntegrations', () => ({
  useFormIntegrations: () => ({
    invalidateIntegrations: vi.fn(),
    invalidateEmailFieldStatuses: vi.fn(),
  }),
}))
vi.mock('~/composables/useAuthFlow', () => ({
  useIsAuthenticated: () => ({ isAuthenticated: authenticated }),
}))
vi.mock('~/composables/useFeatureFlag', () => ({
  useFeatureFlag: (key: string) => key === 'billing.enabled' || (key === 'ai_features' && aiEnabled.value),
  useFeatureFlagRef: (key: string) => computed(() => key === 'billing.enabled' || (key === 'ai_features' && aiEnabled.value)),
}))
vi.mock('~/composables/forms/useAiQuota', () => ({
  useAiQuota: () => ({
    quota,
    remaining: computed(() => quota.value?.remaining ?? null),
    limits: computed(() => null),
    isExhausted: computed(() => quota.value?.remaining === 0),
    hasLoaded: ref(true),
    apply: vi.fn(),
    refresh: refreshQuota,
  }),
}))
vi.mock('~/composables/forms/useAiFormChat', () => ({
  useAiFormChat: () => ({
    status: ref('idle'),
    elapsedSeconds: ref(0),
    isRunning: ref(false),
    wasAccepted: ref(true),
    send,
    cancel: vi.fn(),
  }),
}))
vi.mock('~/composables/forms/useAiDocumentReader', () => ({
  AI_DOCUMENT_ACCEPT: 'application/pdf',
  AI_DOCUMENT_MAX_BYTES: 15 * 1024 * 1024,
  validateAiDocument: () => null,
  useAiDocumentReader: () => ({
    status: ref('idle'),
    elapsedSeconds: ref(0),
    progress: ref(0),
    isSlow: ref(false),
    isRunning: ref(false),
    file: ref(null),
    error: ref(null),
    read,
    cancel: vi.fn(),
    reset: vi.fn(),
    validate: () => null,
    accepts: () => true,
  }),
}))
vi.mock('~/composables/useAlert', () => ({
  useAlert: () => ({ success: alertSuccess, error: vi.fn(), warning: vi.fn() }),
}))
vi.mock('~/composables/useAmplitude', () => ({
  useAmplitude: () => ({ logEvent: vi.fn() }),
}))

import AiFieldGenerator from '../../components/open/forms/components/form-components/components/AiFieldGenerator.vue'
import AiFormulaGenerator from '../../components/open/forms/fields/components/AiFormulaGenerator.vue'
import AiFormChatModal from '../../components/open/forms/components/form-components/AiFormChatModal.vue'
import ProTag from '../../components/app/ProTag.vue'

const stubs = {
  UTooltip: { template: '<span><slot /></span>' },
  UPopover: {
    props: ['open'],
    emits: ['update:open'],
    template: '<div><div data-testid="quota-ai-trigger" @click="$emit(\'update:open\', !open)"><slot /></div><div v-if="open"><slot name="content" /></div></div>',
  },
  UButton: {
    props: ['label', 'disabled', 'loading'],
    template: '<button type="button" :disabled="disabled"><slot>{{ label }}</slot></button>',
  },
  UModal: { template: '<div><slot name="content" /></div>' },
  TextAreaInput: {
    props: ['form', 'name', 'disabled'],
    template: '<textarea :name="name" v-model="form[name]" :disabled="disabled" />',
  },
  UIcon: true,
  Icon: true,
  Loader: true,
}

function useTier(tier: keyof typeof FALLBACK_PLAN_MATRIX.tiers) {
  const plan = FALLBACK_PLAN_MATRIX.tiers[tier]
  workspace.value = { id: 1, plan_tier: tier, features: { ...plan.features }, limits: { ...plan.limits } }
}

function render(component: Component, props: Record<string, unknown> = {}) {
  const wrapper = mount(component, {
    props,
    attachTo: document.body,
    global: { stubs, mocks: { $t: t } },
  })
  wrappers.push(wrapper)
  return wrapper
}

async function requestUpload(kind: 'fields' | 'chat', beforeResult: () => void = () => {}) {
  const store = useWorkingFormStore()
  const uploaded = { id: 'files', type: 'files', name: 'Attachment' }
  const appliedProperties = kind === 'fields' ? [uploaded] : [...store.content.properties, uploaded]
  const apply = vi.spyOn(store, kind === 'fields' ? 'addGeneratedFields' : 'applyAiChatProperties')
  let wrapper: ReturnType<typeof render>
  if (kind === 'fields') {
    generate.mockResolvedValue({ ai_form_completion_id: 7 })
    getJob.mockImplementation(() => {
      beforeResult()
      return Promise.resolve({
        ai_form_completion: { status: 'completed', result: JSON.stringify(appliedProperties) },
      })
    })
    wrapper = render(AiFieldGenerator)
    await wrapper.get('[data-testid="quota-ai-trigger"] button').trigger('click')
    await wrapper.get('textarea').setValue('Add an upload field')
    await wrapper.findAll('button').at(-1)!.trigger('click')
  } else {
    send.mockImplementation(() => {
      beforeResult()
      return Promise.resolve({
        summary: 'Added an upload field.',
        form_title: 'Renamed form',
        properties: appliedProperties,
        changes: [{ type: 'added', id: 'files', name: 'Attachment' }],
        proposals: [],
        followUps: [],
      })
    })
    wrapper = render(AiFormChatModal, { open: true })
    await wrapper.get('[data-testid="ai-chat-prompt"]').setValue('Add an upload field')
    await wrapper.get('form').trigger('submit')
  }
  await flushPromises()
  return { wrapper, apply, uploaded, appliedProperties }
}

beforeEach(() => {
  uploadAttachment.mockClear()
  setActivePinia(createPinia())
  useWorkingFormStore().set({
    id: 1, workspace_id: 1, title: 'Contact',
    properties: [{ id: 'amount', type: 'number', name: 'Amount' }],
  })
  useTier('free')
  quota.value = null
  aiEnabled.value = true
  authenticated.value = true
  locale.value = 'en'
  openUpgrade.mockReset()
  openUserSettings.mockReset()
  generate.mockReset()
  getJob.mockReset()
  alertSuccess.mockReset()
  send.mockReset()
  read.mockReset().mockResolvedValue({ document: { fields: [] } })
  refreshQuota.mockReset()
  vi.stubGlobal('useWorkingFormStore', useWorkingFormStore)
  vi.stubGlobal('storeToRefs', storeToRefs)
  vi.stubGlobal('useI18n', () => ({ t, locale }))
  vi.stubGlobal('useAppDirection', () => ({ isRtl: computed(() => locale.value === 'he') }))
})

afterEach(() => {
  wrappers.splice(0).forEach(wrapper => wrapper.unmount())
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe.each([
  ['fields', AiFieldGenerator],
  ['formula', AiFormulaGenerator],
] as const)('AI %s entry points', (_name, component) => {
  it.each([
    ['free', 'lite'],
    ['lite', 'basic'],
    ['basic', 'pro'],
    ['pro', 'enterprise'],
  ] as const)('shows the real next plan after %s quota exhaustion before opening a draft', async (tier, nextTier) => {
    locale.value = 'he'
    useTier(tier)
    const limit = FALLBACK_PLAN_MATRIX.tiers[tier].limits.ai_generations_per_month
    quota.value = { used: limit, limit, remaining: 0 }
    const wrapper = render(component)
    const trigger = wrapper.get('[data-testid="quota-ai-trigger"] button')
    expect(trigger.text()).toContain(t(`plan_limits.plan_labels.${nextTier}`))
    expect(trigger.find('button').exists()).toBe(false)
    expect(trigger.attributes('disabled')).toBeUndefined()
    await trigger.trigger('click')
    expect(openUpgrade).toHaveBeenLastCalledWith({
      type: 'plan_limit', code: 'ai_generations', target_plan: nextTier,
    })
    expect(wrapper.find('textarea').exists()).toBe(false)
    expect(generate).not.toHaveBeenCalled()
    expect(openUserSettings).not.toHaveBeenCalled()
  })

  it.each(['free', 'lite', 'basic', 'pro', 'enterprise'] as const)('keeps normal AI drafting available on %s', async tier => {
    useTier(tier)
    const wrapper = render(component)
    expect(wrapper.findComponent(ProTag).exists()).toBe(false)
    await wrapper.get('[data-testid="quota-ai-trigger"] button').trigger('click')
    expect(wrapper.get('textarea').attributes('disabled')).toBeUndefined()
    await wrapper.get('textarea').setValue('Draft only')
    expect(openUpgrade).not.toHaveBeenCalled()
    expect(generate).not.toHaveBeenCalled()
  })

  it('uses a backend-selected target rather than assuming the next tier', async () => {
    quota.value = { used: 10, limit: 10, remaining: 0, target_plan: 'pro' }
    const wrapper = render(component)
    expect(wrapper.text()).toContain('Pro')
    await wrapper.get('[data-testid="quota-ai-trigger"] button').trigger('click')
    expect(openUpgrade).toHaveBeenLastCalledWith({
      type: 'plan_limit', code: 'ai_generations', target_plan: 'pro',
    })
  })

  it.each(['deployment', 'authentication'])('hides the generator when unavailable through %s', reason => {
    if (reason === 'deployment') aiEnabled.value = false
    else authenticated.value = false
    const wrapper = render(component)
    expect(wrapper.find('button').exists()).toBe(false)
    expect(openUpgrade).not.toHaveBeenCalled()
  })
})

describe('document and chat quota boundaries', () => {
  it('preserves a generated-field draft when the store rejects the paid result', async () => {
    const store = useWorkingFormStore()
    const original = JSON.stringify(store.content.properties)
    const apply = vi.spyOn(store, 'addGeneratedFields').mockImplementation(() => false)
    generate.mockResolvedValue({ ai_form_completion_id: 7 })
    getJob.mockResolvedValue({
      ai_form_completion: {
        status: 'completed',
        result: JSON.stringify([{ id: 'files', type: 'files', name: 'Attachment' }]),
      },
    })
    const wrapper = render(AiFieldGenerator)
    await wrapper.get('[data-testid="quota-ai-trigger"] button').trigger('click')
    await wrapper.get('textarea').setValue('Add an upload field')
    await wrapper.findAll('button').at(-1)!.trigger('click')
    await flushPromises()
    expect(apply).toHaveBeenCalledOnce()
    expect(apply).toHaveBeenCalledWith(expect.any(Array), workspace.value)
    expect(JSON.stringify(store.content.properties)).toBe(original)
    expect(wrapper.get('textarea').element.value).toBe('Add an upload field')
    expect(alertSuccess).not.toHaveBeenCalled()
  })

  it('does not rename the form or claim success after the store rejects a chat result', async () => {
    const store = useWorkingFormStore()
    const original = JSON.stringify(store.content.properties)
    const apply = vi.spyOn(store, 'applyAiChatProperties').mockImplementation(() => false)
    send.mockResolvedValue({
      summary: 'Added an upload field.',
      form_title: 'Renamed form',
      properties: [...store.content.properties, { id: 'files', type: 'files', name: 'Attachment' }],
      changes: [{ type: 'added', id: 'files', name: 'Attachment' }],
      proposals: [],
      followUps: [],
    })
    const wrapper = render(AiFormChatModal, { open: true })
    await wrapper.get('[data-testid="ai-chat-prompt"]').setValue('Add an upload field')
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(apply).toHaveBeenCalledOnce()
    // An ordinary chat edit, not a whole document: it is held to the plan's field cap.
    expect(apply).toHaveBeenCalledWith(expect.any(Array), workspace.value, { allowFieldOverage: false })
    expect(JSON.stringify(store.content.properties)).toBe(original)
    expect(store.content.title).toBe('Contact')
    expect(wrapper.get('[data-testid="ai-chat-prompt"]').element.value).toBe('Add an upload field')
    expect(wrapper.text()).not.toContain('Added an upload field.')
  })

  it('offers quota pricing for a dropped file before reading it or editing the form', async () => {
    useTier('basic')
    quota.value = { used: 400, limit: 400, remaining: 0 }
    const wrapper = render(AiFormChatModal, { open: true })
    const original = JSON.stringify(useWorkingFormStore().content.properties)
    expect(wrapper.get('[data-testid="ai-chat-exhausted-upgrade"]').text()).toContain('Pro')
    await wrapper.get('[data-testid="ai-chat-transcript"]').trigger('drop', {
      dataTransfer: { files: [new File(['document'], 'form.pdf', { type: 'application/pdf' })], types: ['Files'] },
    })
    expect(openUpgrade).toHaveBeenLastCalledWith({
      type: 'plan_limit', code: 'ai_generations', target_plan: 'pro',
    })
    expect(uploadAttachment).not.toHaveBeenCalled()
    expect(send).not.toHaveBeenCalled()
    expect(JSON.stringify(useWorkingFormStore().content.properties)).toBe(original)
  })

  it('rechecks quota when a file is pasted into a previously available composer', async () => {
    const wrapper = render(AiFormChatModal, { open: true })
    const prompt = wrapper.get('[data-testid="ai-chat-prompt"]')
    await prompt.setValue('Keep this draft')
    quota.value = { used: 10, limit: 10, remaining: 0 }
    await prompt.trigger('paste', {
      clipboardData: {
        files: [new File(['document'], 'form.pdf', { type: 'application/pdf' })],
        items: [],
      },
    })
    expect(openUpgrade).toHaveBeenLastCalledWith({
      type: 'plan_limit', code: 'ai_generations', target_plan: 'lite',
    })
    expect(uploadAttachment).not.toHaveBeenCalled()
    expect(send).not.toHaveBeenCalled()
  })
})

describe.each(['fields', 'chat'] as const)('AI %s application workspace context', kind => {
  // The chat also says whether the result is a whole document, which alone may
  // go over the plan's field cap. These edits are not.
  const applyArgs = (properties: unknown) => kind === 'chat'
    ? [properties, workspace.value, { allowFieldOverage: false }]
    : [properties, workspace.value]

  it.each(['missing', 'stale'] as const)('applies paid fields using live entitlement with %s form metadata', async metadata => {
    const store = useWorkingFormStore()
    const staleWorkspace = { ...workspace.value }
    store.set({
      title: 'Paid draft',
      properties: [{ id: 'amount', type: 'number', name: 'Amount' }],
      ...(metadata === 'stale' ? { workspace_id: 1, workspace: staleWorkspace } : {}),
    })
    useTier('lite')
    const { apply, uploaded, appliedProperties } = await requestUpload(kind)
    expect(apply).toHaveBeenCalledWith(...applyArgs(appliedProperties))
    expect(store.content.properties).toContainEqual(uploaded)
    expect(openUpgrade).not.toHaveBeenCalled()
    if (kind === 'fields') expect(alertSuccess).toHaveBeenCalledOnce()
    else expect(store.content.title).toBe('Renamed form')
  })

  it('rechecks a downgrade before applying the result without losing the prompt', async () => {
    const store = useWorkingFormStore()
    useTier('lite')
    store.content.workspace = { ...workspace.value }
    const original = JSON.stringify(store.content)
    const { wrapper, apply, appliedProperties } = await requestUpload(kind, () => useTier('free'))
    expect(apply).toHaveBeenCalledWith(...applyArgs(appliedProperties))
    expect(JSON.stringify(store.content)).toBe(original)
    expect(openUpgrade).toHaveBeenLastCalledWith(expect.objectContaining({
      code: 'file_upload', target_plan: 'lite',
    }))
    expect(wrapper.get(kind === 'fields' ? 'textarea' : '[data-testid="ai-chat-prompt"]').element.value)
      .toBe('Add an upload field')
    expect(alertSuccess).not.toHaveBeenCalled()
  })

  it('does not borrow a different workspace entitlement for a foreign form', async () => {
    const store = useWorkingFormStore()
    store.content.workspace_id = 2
    store.content.workspace = { ...workspace.value, id: 2 }
    const original = JSON.stringify(store.content)
    useTier('lite')
    await requestUpload(kind)
    expect(JSON.stringify(store.content)).toBe(original)
    expect(openUpgrade).toHaveBeenLastCalledWith(expect.objectContaining({
      code: 'file_upload', target_plan: 'lite',
    }))
  })
})
