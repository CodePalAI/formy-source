// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { computed, reactive, ref } from 'vue'
import he from '../../i18n/lang/he.json'
import en from '../../i18n/lang/en.json'

enableAutoUnmount(afterEach)

/**
 * The assistant edits a form the author already has open, so the behaviours
 * worth pinning are the ones that make that safe: the editor is locked while a
 * turn runs, an applied turn keeps the block list it replaced so it can be
 * undone exactly, and a turn that only answered a question does not touch the
 * form at all.
 */

const send = vi.fn()
const cancel = vi.fn()
const logEvent = vi.fn()
const alertSuccess = vi.fn()
const openUserSettings = vi.fn()
const apiChat = vi.fn()
const apiGet = vi.fn()
const applyAutoNumberingMock = vi.fn()
let useRealChat = false
let messageLocale: 'he' | 'en' | null = null

const isRunning = ref(false)
const elapsedSeconds = ref(0)
// Whether the server took the turn. Accepted by default: every test here that
// fails a turn fails it after the POST landed, which is the path where the
// worker owns the staged files.
const chatWasAccepted = ref(true)
const usage = ref<{
  used: number
  limit: number
  remaining: number
  target_plan?: string
} | null>(null)

vi.mock('~/api/forms', async (importOriginal) => {
  const actual = await importOriginal<typeof import('~/api/forms')>()
  return {
    ...actual,
    formsApi: {
      ...actual.formsApi,
      ai: { ...actual.formsApi.ai, chat: (...args: unknown[]) => apiChat(...args), get: (...args: unknown[]) => apiGet(...args) },
      integrations: {
        ...actual.formsApi.integrations,
        list: (...args: unknown[]) => integrationsList(...args),
        create: (...args: unknown[]) => integrationsCreate(...args),
      },
    },
  }
})

vi.mock('~/composables/forms/useAiFormChat', async (importOriginal) => {
  const actual = await importOriginal<typeof import('~/composables/forms/useAiFormChat')>()
  return {
    ...actual,
    useAiFormChat: () => useRealChat ? actual.useAiFormChat() : ({
      status: ref('idle'),
      elapsedSeconds,
      isRunning: computed(() => isRunning.value),
      wasAccepted: computed(() => chatWasAccepted.value),
      send,
      cancel,
    }),
  }
})

// The signing builder's endpoints, which a confirmed round is saved through.
const signingGet = vi.fn()
const signingUpdate = vi.fn()
// The integrations endpoints a confirmed connection is saved through.
const integrationsList = vi.fn()
const integrationsCreate = vi.fn()

vi.mock('~/api/signing', () => ({
  signingApi: {
    steps: {
      get: (...args: unknown[]) => signingGet(...args),
      update: (...args: unknown[]) => signingUpdate(...args),
    },
  },
}))

vi.mock('~/lib/forms/auto-number-apply', () => ({
  applyAutoNumbering: (...args: unknown[]) => applyAutoNumberingMock(...args),
}))

const applyQuota = vi.fn()
const refreshQuota = vi.fn()
const invalidateIntegrations = vi.fn()
const invalidateEmailFieldStatuses = vi.fn()

vi.mock('~/composables/query/forms/useFormIntegrations', () => ({
  useFormIntegrations: () => ({
    invalidateIntegrations,
    invalidateEmailFieldStatuses,
  }),
}))

vi.mock('~/composables/forms/useAiQuota', () => ({
  useAiQuota: () => ({
    quota: computed(() => usage.value),
    remaining: computed(() => usage.value?.remaining ?? null),
    isExhausted: computed(() => usage.value?.remaining === 0),
    hasLoaded: ref(true),
    apply: applyQuota,
    refresh: refreshQuota,
  }),
}))

vi.mock('~/composables/usePlanLimitUpgrade', () => ({
  handlePlanLimitError: vi.fn(() => false),
  openPlanLimitUpgrade: vi.fn(),
}))
vi.mock('~/composables/useAppModals', () => ({
  useAppModals: () => ({ openUserSettings }),
}))

vi.mock('~/composables/useAlert', () => ({
  useAlert: () => ({ success: alertSuccess, error: vi.fn(), warning: vi.fn() }),
}))

// The modal reaches analytics through an auto-import, which a global stub
// does not intercept. Mocked at the module so an event can be asserted on —
// and so it can be asserted that a link's address never becomes one.
vi.mock('~/composables/useAmplitude', () => ({
  useAmplitude: () => ({ logEvent: (...args: unknown[]) => logEvent(...args), setUser: vi.fn(), amplitude: null }),
}))

const workspace = ref({ features: { ai_generation: true } })

vi.mock('~/composables/query/useCurrentWorkspace', () => ({
  useCurrentWorkspace: () => ({ current: workspace }),
}))

const formContent = ref<Record<string, unknown>>({})
const store = reactive({
  selectedFieldIndex: null as number | null,
  historySessionId: 0,
  saveError: null as string | null,
  isSaving: false,
  setAiChatBusy: vi.fn(),
  applyAiChatProperties: vi.fn(),
  restoreProperties: vi.fn(),
  // A turn is undone from a whole-form snapshot rather than a block list,
  // because a confirmed mode switch also moves `presentation_style`, `size`
  // and the navigation settings.
  captureFormSnapshot: vi.fn(),
  restoreFormSnapshot: vi.fn(),
  trackAiCompletion: vi.fn(),
  closeAllSidebars: vi.fn(),
  openSettingsForField: vi.fn(),
  setPendingAutoNumberNext: vi.fn(),
})

;(globalThis as unknown as Record<string, unknown>).useWorkingFormStore = () => store
;(globalThis as unknown as Record<string, unknown>).storeToRefs = () => ({ content: formContent })
;(globalThis as unknown as Record<string, unknown>).useI18n = () => ({
  locale: ref(messageLocale || 'he'),
  t: (key: string, params?: Record<string, unknown>) => {
    if (messageLocale) {
      const messages = messageLocale === 'he' ? he : en
      const translated = key.split('.').reduce((value, part) => value?.[part], messages)
      if (typeof translated === 'string') return translated
    }
    return params ? `${key}:${JSON.stringify(params)}` : key
  },
})
;(globalThis as unknown as Record<string, unknown>).useAppDirection = () => ({ isRtl: ref(true) })
;(globalThis as unknown as Record<string, unknown>).useAmplitude = () => ({ logEvent })
;(globalThis as unknown as Record<string, unknown>).useAlert = () => ({ success: alertSuccess })

import { openPlanLimitUpgrade } from '~/composables/usePlanLimitUpgrade'
import {
  AI_CHAT_MAX_ATTEMPTS,
  AI_CHAT_MAX_CONSECUTIVE_POLL_ERRORS,
  AI_CHAT_POLL_INTERVAL_MS,
} from '~/composables/forms/useAiFormChat'
import AiFormChatModal from '../../components/open/forms/components/form-components/AiFormChatModal.vue'

function mountModal() {
  return mount(AiFormChatModal, {
    props: { open: true },
    global: {
      stubs: {
        // UModal teleports and traps focus; the content slot is what this suite
        // is about, so it is rendered inline.
        UModal: { template: '<div><slot name="content" /></div>' },
        UButton: {
          props: ['label', 'disabled', 'type', 'icon'],
          emits: ['click'],
          template: '<button :type="type || \'button\'" :disabled="disabled" @click="$emit(\'click\')">{{ label }}<slot /></button>',
        },
        UIcon: { template: '<i />' },
        I18nT: { template: '<span><slot name="value" /><slot name="next" /></span>' },
        'i18n-t': { template: '<span><slot name="value" /><slot name="next" /></span>' },
        loader: { template: '<span />' },
      },
    },
    attachTo: document.body,
  })
}

/**
 * The tags the composer is currently drawing, read off the mirror that paints
 * them.
 *
 * A tag is nothing but characters in a textarea, so there is no element that
 * "is" the tag and nothing to query for it — the pill is a span behind the
 * text. Reading the mirror is therefore how you ask "does this look like a tag
 * to the person typing it", which is exactly what these tests are about.
 */
function taggedText(wrapper: ReturnType<typeof mountModal>): string[] {
  return wrapper.findAll('[data-testid="ai-chat-mirror"] .ai-chat-mirror-tag')
    .map(node => node.text())
}

const FORM = {
  title: 'טופס יצירת קשר',
  presentation_style: 'classic',
  properties: [
    { id: 'field-1', type: 'text', name: 'שם מלא' },
    { id: 'field-2', type: 'email', name: 'אימייל' },
  ],
}

const FORM_SNAPSHOT = {
  properties: FORM.properties,
  presentation_style: 'classic',
  size: 'md',
  settings: null,
}

beforeEach(() => {
  useRealChat = false
  messageLocale = null
  apiChat.mockReset()
  apiGet.mockReset()
  applyAutoNumberingMock.mockReset()
  signingGet.mockReset()
  signingUpdate.mockReset()
  integrationsList.mockReset()
  integrationsCreate.mockReset()
  send.mockReset()
  cancel.mockReset()
  logEvent.mockReset()
  alertSuccess.mockReset()
  store.setAiChatBusy.mockReset()
  store.applyAiChatProperties.mockReset()
  store.restoreProperties.mockReset()
  store.captureFormSnapshot.mockReset()
  store.restoreFormSnapshot.mockReset()
  store.trackAiCompletion.mockReset()
  store.closeAllSidebars.mockReset()
  store.openSettingsForField.mockReset()
  store.setPendingAutoNumberNext.mockReset()
  store.selectedFieldIndex = null
  store.historySessionId = 0
  store.saveError = null
  store.isSaving = false
  vi.mocked(openPlanLimitUpgrade).mockReset()
  openUserSettings.mockReset()
  applyQuota.mockReset()
  refreshQuota.mockReset()
  invalidateIntegrations.mockReset()
  invalidateEmailFieldStatuses.mockReset()
  isRunning.value = false
  elapsedSeconds.value = 0
  usage.value = null
  workspace.value = { features: { ai_generation: true } }
  formContent.value = JSON.parse(JSON.stringify(FORM))
  send.mockResolvedValue({ summary: 'הוספתי שדה טלפון.', properties: [], changes: [] })
  store.applyAiChatProperties.mockReturnValue(FORM.properties)
  localStorage.clear()
  store.captureFormSnapshot.mockReturnValue(FORM_SNAPSHOT)
})

describe('chat execution contract through the real composable', () => {
  let wrapper: ReturnType<typeof mountModal> | null = null
  const execution = (status: string, counts = { applied: 1, no_change: 0, rejected: 0 }) => ({
    contract_version: 1, status, counts, reason_codes: [], persistence: 'not_observed',
  })
  const operation = (status: string, overrides = {}) => ({
    operation_index: 0, action: 'update_field', ref: 'field-1', status, reason: null,
    id: 'field-1', name: 'שם מלא', changed_keys: ['required'], ...overrides,
  })
  const respond = (result: Record<string, unknown>) => {
    apiGet.mockResolvedValue({ ai_form_completion: { status: 'completed', result: JSON.stringify(result) } })
  }
  const sendRequest = async () => {
    wrapper = mountModal()
    await wrapper.get('[data-testid="ai-chat-prompt"]').setValue('עדכנו את הטופס')
    await wrapper.get('form').trigger('submit')
  }
  const settle = () => vi.advanceTimersByTimeAsync(2500)
  const useLiveSnapshots = () => {
    store.captureFormSnapshot.mockImplementation(() => JSON.parse(JSON.stringify(formContent.value)))
    store.restoreFormSnapshot.mockImplementation(snapshot => {
      Object.assign(formContent.value, JSON.parse(JSON.stringify(snapshot)))
      return true
    })
  }

  beforeEach(() => {
    useRealChat = true
    vi.useFakeTimers()
    apiChat.mockResolvedValue({ ai_form_completion_id: 215 })
    store.applyAiChatProperties.mockImplementation((properties) => {
      formContent.value.properties = JSON.parse(JSON.stringify(properties))
    })
  })

  afterEach(() => {
    wrapper?.unmount()
    wrapper = null
    vi.useRealTimers()
  })

  describe.each(['en', 'he'] as const)('uncertain completion status in %s', (language) => {
    it.each([
      { label: 'failing status reads', readStatus: 500, reads: AI_CHAT_MAX_CONSECUTIVE_POLL_ERRORS, key: 'poll_error' },
      { label: 'missing status reads', readStatus: 404, reads: AI_CHAT_MAX_CONSECUTIVE_POLL_ERRORS, key: 'poll_error' },
      // An unavailable API is waited out, so it ends where a slow job does.
      { label: 'status reads that stay unavailable', readStatus: 503, reads: AI_CHAT_MAX_ATTEMPTS, key: 'timeout_error' },
      { label: 'the polling deadline', readStatus: null, reads: AI_CHAT_MAX_ATTEMPTS, key: 'timeout_error' },
    ])('keeps the prompt recoverable after $label without a refund assurance', async ({ readStatus, reads, key }) => {
      messageLocale = language
      apiChat.mockResolvedValueOnce({
        ai_form_completion_id: 215,
        ai_usage: { used: 30, limit: 30, remaining: 0 },
      })
      if (readStatus) {
        apiGet.mockRejectedValue(Object.assign(new Error('Status unavailable'), {
          response: { status: readStatus },
        }))
      } else {
        apiGet.mockResolvedValue({ ai_form_completion: { status: 'pending' } })
      }
      const before = JSON.parse(JSON.stringify(formContent.value))
      await sendRequest()
      expect(store.setAiChatBusy).toHaveBeenLastCalledWith(true)

      await vi.advanceTimersByTimeAsync(reads * AI_CHAT_POLL_INTERVAL_MS)

      const messages = language === 'he' ? he.editor.ai_chat : en.editor.ai_chat
      const error = wrapper!.get('[data-testid="ai-chat-error"]').text()
      expect(error).toBe(messages[key])
      expect(error).toContain(language === 'he' ? 'עשויה עדיין' : 'may still')
      expect(error).toContain(language === 'he' ? 'להיספר בנפרד' : 'may count separately')
      expect(error).not.toMatch(/not counted|did not count|לא נספרה|לא חויבה/)
      expect(formContent.value).toEqual(before)
      expect(store.applyAiChatProperties).not.toHaveBeenCalled()
      expect(store.trackAiCompletion).not.toHaveBeenCalled()
      expect(store.setAiChatBusy).toHaveBeenLastCalledWith(false)
      const prompt = wrapper!.get('[data-testid="ai-chat-prompt"]').element as HTMLTextAreaElement
      expect(prompt.value).toBe('עדכנו את הטופס')
      expect(prompt.disabled).toBe(false)
      expect(wrapper!.get('[data-testid="ai-chat-close"]').attributes('disabled')).toBeUndefined()
      await vi.advanceTimersByTimeAsync(10000)
      expect(apiGet).toHaveBeenCalledTimes(reads)
      expect(apiChat).toHaveBeenCalledOnce()
    })
  })

  it('applies a parsed rename and explicitly does not certify that it was saved', async () => {
    respond({
      summary: 'הוכן שם חדש.', properties: null, form_title: 'דיווח חופשה',
      changes: [{ type: 'renamed', name: 'דיווח חופשה' }],
      outcomes: [operation('applied', { action: 'rename_form', changed_keys: ['title'] })],
      execution: execution('changed'),
    })
    await sendRequest()
    await settle()

    expect(formContent.value.title).toBe('דיווח חופשה')
    expect(wrapper!.get('[data-testid="ai-chat-persistence-2"]').text()).toContain('outcomes.save_separate')
    expect(wrapper!.vm.messages[1].execution.persistence).toBe('not_observed')
    expect(wrapper!.vm.messages[1].completionId).toBe(215)
  })

  it.each([
    { label: 'a saved form with notification receipts', formId: 17, hasNotifications: true, invalidates: true },
    { label: 'a saved form without notification receipts', formId: 17, hasNotifications: false, invalidates: false },
    { label: 'an unsaved form', formId: null, hasNotifications: true, invalidates: false },
  ])('invalidates email caches only for persisted notification changes: $label', async ({ formId, hasNotifications, invalidates }) => {
    formContent.value.id = formId
    respond({
      summary: 'Notification settings checked.',
      properties: null,
      changes: [],
      notifications: hasNotifications ? [{ action: 'pause_notifications', target: 'all' }] : [],
    })
    await sendRequest()
    await settle()

    expect(wrapper!.find('[data-testid="ai-chat-error"]').exists()).toBe(false)
    expect(invalidateIntegrations.mock.calls).toEqual(invalidates ? [[formId]] : [])
    expect(invalidateEmailFieldStatuses.mock.calls).toEqual(invalidates ? [[formId]] : [])
  })

  it('shows plan rejection and limitations without applying an unsupported repeater', async () => {
    respond({
      summary: 'לא הוכן שינוי.', form_title: 'Do not apply this either',
      properties: [...FORM.properties, { id: 'group', type: 'repeater', name: 'תאריכי חופשה' }],
      changes: [{ type: 'added', id: 'group', name: 'תאריכי חופשה' }],
      outcomes: [operation('rejected', { reason: 'capability_unavailable', name: 'תאריכי חופשה' })],
      execution: execution('blocked', { applied: 0, no_change: 0, rejected: 1 }),
      limitations: ['קבוצה חוזרת אינה זמינה במסלול הנוכחי.'],
    })
    await sendRequest()
    await settle()

    expect(store.applyAiChatProperties).not.toHaveBeenCalled()
    expect(formContent.value.title).toBe(FORM.title)
    expect(wrapper!.text()).toContain('outcomes.blocked')
    expect(wrapper!.text()).toContain('outcomes.reasons.plan')
    expect(wrapper!.get('[data-testid="ai-chat-limitations"]').text()).toContain('קבוצה חוזרת אינה זמינה')
    expect(wrapper!.find('[data-testid="ai-chat-rollback-2"]').exists()).toBe(false)
    expect(wrapper!.find('[data-testid="ai-chat-persistence-2"]').exists()).toBe(false)
  })

  it('shows no-op outcomes without applying an identical list or creating undo', async () => {
    respond({
      summary: 'לא נוצר שינוי.', properties: FORM.properties, changes: [],
      outcomes: [operation('no_change', { reason: 'no_effective_change', changed_keys: [] })],
      execution: execution('no_change', { applied: 0, no_change: 1, rejected: 0 }),
    })
    await sendRequest()
    await settle()

    expect(store.applyAiChatProperties).not.toHaveBeenCalled()
    expect(store.captureFormSnapshot).not.toHaveBeenCalled()
    expect(wrapper!.text()).toContain('outcomes.operation_no_change')
    expect(wrapper!.find('[data-testid="ai-chat-rollback-2"]').exists()).toBe(false)
  })

  it('independently detects identical properties even if generation claims a change', async () => {
    respond({
      summary: 'הוכנו שינויים.', properties: FORM.properties,
      changes: [{ type: 'updated', id: 'field-1', name: 'שם מלא' }],
      outcomes: [operation('applied')], execution: execution('changed'),
    })
    await sendRequest()
    await settle()

    expect(store.applyAiChatProperties).not.toHaveBeenCalled()
    expect(store.captureFormSnapshot).not.toHaveBeenCalled()
    expect(wrapper!.vm.messages[1].applicationStatus).toBe('not_applied')
    expect(wrapper!.vm.messages[1].changes).toEqual([])
    expect(wrapper!.find('[data-testid="ai-chat-rollback-2"]').exists()).toBe(false)
  })

  it('sends draft workspace context and retains its transcript after first-save identity promotion', async () => {
    formContent.value.workspace_id = 9
    respond({
      summary: 'הוכנו שינויים.', properties: [{ ...FORM.properties[0], required: true }, FORM.properties[1]],
      changes: [{ type: 'updated', id: 'field-1', name: 'שם מלא' }],
      outcomes: [operation('applied')], execution: execution('changed'),
    })
    await sendRequest()
    expect(apiChat.mock.calls[0][0].workspace_id).toBe(9)
    expect(apiChat.mock.calls[0][0]).not.toHaveProperty('form_id')
    formContent.value.id = 77
    await settle()

    expect(store.applyAiChatProperties).toHaveBeenCalledTimes(1)
    expect(wrapper!.vm.messages[1].applicationStatus).toBe('applied')
    const persisted = JSON.parse(localStorage.getItem('formy:ai-chat:77')!)
    expect(persisted[1].outcomes[0].status).toBe('applied')
    expect(persisted[1].execution.persistence).toBe('not_observed')

    wrapper!.unmount()
    wrapper = mountModal()
    await wrapper.vm.$nextTick()
    expect(wrapper.get('[data-testid="ai-chat-persistence-2"]').text()).toContain('outcomes.save_unverified')
    expect(wrapper.find('[data-testid="ai-chat-rollback-2"]').exists()).toBe(false)
  })

  it('persists a finished draft conversation when first save promotes the form without another message', async () => {
    respond({
      summary: 'הוכן שינוי בשדה.', properties: [{ ...FORM.properties[0], required: true }, FORM.properties[1]],
      changes: [{ type: 'updated', id: 'field-1', name: 'שם מלא' }],
      outcomes: [operation('applied')], execution: execution('changed'),
    })
    await sendRequest()
    await settle()
    expect(localStorage.getItem('formy:ai-chat:89')).toBeNull()

    formContent.value = JSON.parse(JSON.stringify({ ...formContent.value, id: 89, slug: 'monthly-vacation' }))
    await wrapper!.vm.$nextTick()

    const persisted = JSON.parse(localStorage.getItem('formy:ai-chat:89')!)
    expect(persisted).toHaveLength(2)
    expect(persisted[1].applicationStatus).toBe('applied')
    expect(persisted[1].execution.persistence).toBe('not_observed')
    expect(persisted[1]).not.toHaveProperty('beforeState')
    expect(persisted[1]).not.toHaveProperty('afterState')
    expect(wrapper!.vm.messages).toHaveLength(2)
    expect(wrapper!.find('[data-testid="ai-chat-rollback-2"]').exists()).toBe(true)
  })

  it('keeps a replacement form transcript separate from first-save promotion', async () => {
    formContent.value.id = 87
    respond({ summary: 'תשובה על הטופס הישן.', properties: null, changes: [], execution: execution('answer') })
    await sendRequest()
    await settle()
    localStorage.setItem('formy:ai-chat:88', JSON.stringify([
      { role: 'user', content: 'שאלה על טופס 88' },
      { role: 'assistant', content: 'תשובה ששייכת לטופס 88' },
    ]))

    // The store establishes the new history session before replacing content.
    store.historySessionId += 1
    formContent.value = { ...JSON.parse(JSON.stringify(FORM)), id: 88 }
    await wrapper!.vm.$nextTick()

    expect(wrapper!.text()).toContain('תשובה ששייכת לטופס 88')
    expect(wrapper!.text()).not.toContain('תשובה על הטופס הישן.')
    expect(localStorage.getItem('formy:ai-chat:87')).toContain('תשובה על הטופס הישן.')
    expect(localStorage.getItem('formy:ai-chat:88')).not.toContain('תשובה על הטופס הישן.')
  })

  it.each(['properties', 'title', 'presentation_style'])('rejects a result computed before a manual %s edit', async (key) => {
    respond({ summary: 'הוכנו שינויים.', properties: [FORM.properties[0]], changes: [{ type: 'removed', id: 'field-2' }], execution: execution('changed') })
    await sendRequest()
    const manual = key === 'properties'
      ? [...FORM.properties, { id: 'manual', type: 'text', name: 'עריכה ידנית' }]
      : (key === 'title' ? 'שם שנערך ידנית' : 'focused')
    formContent.value[key] = manual
    await settle()

    expect(store.applyAiChatProperties).not.toHaveBeenCalled()
    expect(formContent.value[key]).toEqual(manual)
    expect(wrapper!.text()).toContain('editor.ai_chat.stale_result')
    expect(wrapper!.vm.messages[1].applicationStatus).toBe('stale')
    expect((wrapper!.get('[data-testid="ai-chat-prompt"]').element as HTMLTextAreaElement).value).toBe('עדכנו את הטופס')
    expect(apiChat.mock.calls[0][0].current_form_structure.properties).toEqual(FORM.properties)
  })

  it('keeps partial outcomes and save failure distinct in the reply and next request history', async () => {
    respond({
      summary: 'הוכנו חלק מהשינויים.',
      properties: [{ ...FORM.properties[0], required: true }, FORM.properties[1]],
      changes: [{ type: 'updated', id: 'field-1', name: 'שם מלא' }],
      outcomes: [operation('applied'), operation('rejected', { operation_index: 1, action: 'add_field', reason: 'plan_feature_unavailable', name: 'תאריכי חופשה', changed_keys: [] })],
      execution: execution('partial', { applied: 1, no_change: 0, rejected: 1 }),
      limitations: ['קבוצה חוזרת אינה זמינה במסלול.'],
    })
    await sendRequest()
    await settle()
    expect(wrapper!.text()).toContain('outcomes.partial')
    expect((formContent.value.properties as any[])[0].required).toBe(true)

    store.isSaving = true
    await wrapper!.vm.$nextTick()
    expect(wrapper!.get('[data-testid="ai-chat-persistence-2"]').text()).toContain('outcomes.save_pending')
    store.isSaving = false
    store.saveError = 'validation_error'
    await wrapper!.vm.$nextTick()
    expect(wrapper!.get('[data-testid="ai-chat-persistence-2"]').text()).toContain('outcomes.save_failed')

    await wrapper!.get('[data-testid="ai-chat-prompt"]').setValue('ומה נשאר לשנות?')
    await wrapper!.get('form').trigger('submit')
    const history = apiChat.mock.calls[1][0].history[1].content
    expect(history).toContain('Generation: partial')
    expect(history).toContain('editor application: applied')
    expect(history).toContain('generated=rejected')
    expect(history).toContain('plan_feature_unavailable')
    expect(history).toContain('save: unverified')
  })

  it('separates a mixed turn answer from the edit receipt and preserves it across reload and follow-up', async () => {
    const answer = 'אפשר להעביר ערכים לשדות דרך קישור שמכיל את מזהי השדות.'
    const summary = 'הוכן שינוי בשדה.'
    formContent.value.id = 82
    respond({
      summary, answer, properties: [{ ...FORM.properties[0], required: true }, FORM.properties[1]],
      changes: [{ type: 'updated', id: 'field-1', name: 'שם מלא' }],
      outcomes: [operation('applied')],
      execution: { ...execution('changed'), validation: 'passed' },
    })
    await sendRequest()
    await settle()

    expect(wrapper!.vm.messages[1].content).toBe(summary)
    expect(wrapper!.get('[data-testid="ai-chat-answer-2"]').text()).toContain(answer)
    expect(wrapper!.get('[data-testid="ai-chat-outcome-2"]').text()).not.toContain(answer)
    expect(wrapper!.find('[data-testid="ai-chat-validation-2"]').exists()).toBe(false)
    expect(wrapper!.get('[data-testid="ai-chat-persistence-2"]').text()).toContain('outcomes.save_separate')

    wrapper!.unmount()
    wrapper = mountModal()
    await wrapper.vm.$nextTick()
    expect(wrapper.get('[data-testid="ai-chat-answer-2"]').text()).toContain(answer)
    expect(wrapper.vm.messages[1].execution.validation).toBe('passed')
    await wrapper.get('[data-testid="ai-chat-prompt"]').setValue('תנו דוגמה לקישור')
    await wrapper.get('form').trigger('submit')
    const history = apiChat.mock.calls[1][0].history[1].content
    expect(history).toContain(`Informational answer: ${answer}`)
    expect(history).toContain('Field validation: passed')
    expect(history).toContain('save: unverified')
  })

  it.each(['answer', 'plan'])('preserves a pure %s summary without creating edits or a duplicate answer section', async (status) => {
    const summary = 'אפשר להוסיף בחירת חודש ולאחריה שדה לתאריכי חופשה.'
    respond({ summary, answer: summary, properties: null, changes: [], execution: execution(status, { applied: 0, no_change: 0, rejected: 0 }) })
    await sendRequest()
    await settle()

    expect(wrapper!.vm.messages[1].content).toBe(summary)
    expect(wrapper!.text()).toContain(summary)
    expect(wrapper!.find('[data-testid="ai-chat-answer-2"]').exists()).toBe(false)
    expect(store.applyAiChatProperties).not.toHaveBeenCalled()
    expect(store.captureFormSnapshot).not.toHaveBeenCalled()
  })

  it('does not apply validation-rejected properties while allowing a separately accepted rename', async () => {
    respond({
      summary: 'הוכן שם חדש, אך שינויי השדות נפסלו.',
      answer: null, form_title: 'דיווח חופשה חודשי',
      properties: [{ ...FORM.properties[0], type: 'number', formula: 'invalid(' }],
      changes: [{ type: 'renamed', name: 'דיווח חופשה חודשי' }],
      outcomes: [
        operation('applied', { action: 'rename_form', changed_keys: ['title'] }),
        operation('rejected', { reason: 'invalid_form', changed_keys: [] }),
      ],
      execution: { ...execution('partial', { applied: 1, no_change: 0, rejected: 1 }), validation: 'rejected' },
    })
    await sendRequest()
    await settle()

    expect(store.applyAiChatProperties).not.toHaveBeenCalled()
    expect(formContent.value.properties).toEqual(FORM.properties)
    expect(formContent.value.title).toBe('דיווח חופשה חודשי')
    expect(wrapper!.get('[data-testid="ai-chat-validation-2"]').text()).toContain('validation_rejected')
    // The rejected operation and the validation verdict now sit in one group:
    // stacked as three amber lists they said the same refusal three ways.
    expect(wrapper!.get('[data-testid="ai-chat-limitations"]').text()).toContain('reasons.invalid_form')
    expect(wrapper!.vm.messages[1].applicationStatus).toBe('applied')
    expect(store.saveError).toBeNull()
  })

  it('distinguishes preexisting validation errors from rejected edits', async () => {
    respond({
      summary: 'הוכן שינוי בשדה.',
      properties: [{ ...FORM.properties[0], required: true }, FORM.properties[1]],
      changes: [{ type: 'updated', id: 'field-1', name: 'שם מלא' }],
      outcomes: [operation('applied')],
      execution: { ...execution('changed'), validation: 'preexisting_errors' },
    })
    await sendRequest()
    await settle()

    expect(store.applyAiChatProperties).toHaveBeenCalledTimes(1)
    expect(wrapper!.get('[data-testid="ai-chat-validation-2"]').text()).toContain('validation_preexisting_errors')
    expect(wrapper!.get('[data-testid="ai-chat-persistence-2"]').text()).toContain('outcomes.save_separate')
    expect(store.saveError).toBeNull()
  })

  it('applies clear_logic using the existing logic receipt and retains the precise action in history', async () => {
    formContent.value.properties = [
      { ...FORM.properties[0], logic: { conditions: [{ identifier: 'field-2', operator: 'is_not_empty' }] } },
      FORM.properties[1],
    ]
    respond({
      summary: 'הוכן שינוי בתנאי השדה.',
      properties: FORM.properties,
      changes: [{ type: 'logic', id: 'field-1', name: 'שם מלא' }],
      outcomes: [operation('applied', { action: 'clear_logic', changed_keys: ['logic'] })],
      execution: { ...execution('changed'), validation: 'passed' },
    })
    await sendRequest()
    await settle()

    expect(formContent.value.properties).toEqual(FORM.properties)
    expect(wrapper!.get('[data-testid="ai-chat-review-field-1"]').text()).toContain('editor.ai_chat.changes.logic')
    expect(wrapper!.vm.messages[1].outcomes[0].action).toBe('clear_logic')
    await wrapper!.get('[data-testid="ai-chat-prompt"]').setValue('מה השתנה?')
    await wrapper!.get('form').trigger('submit')
    expect(apiChat.mock.calls[1][0].history[1].content).toContain('clear_logic')
  })

  it('rejects a pending destructive confirmation after an intervening manual edit', async () => {
    formContent.value.submissions_count = 5
    respond({ summary: 'הוכנה מחיקה.', properties: [FORM.properties[0]], changes: [{ type: 'removed', id: 'field-2' }], execution: execution('changed') })
    await sendRequest()
    await settle()
    expect(wrapper!.find('[data-testid="ai-chat-confirm-2"]').exists()).toBe(true)

    const manual = [...FORM.properties, { id: 'manual', type: 'text', name: 'שדה נוסף' }]
    formContent.value.properties = manual
    await wrapper!.get('[data-testid="ai-chat-confirm-2"]').trigger('click')

    expect(store.applyAiChatProperties).not.toHaveBeenCalled()
    expect(formContent.value.properties).toEqual(manual)
    expect(wrapper!.vm.messages[1].confirmation.status).toBe('expired')
    expect(wrapper!.vm.messages[1].applicationStatus).toBe('stale')
  })

  it('keeps harmless edits in history when a destructive style proposal is declined', async () => {
    const pageBreak = { id: 'page', type: 'nf-page-break', name: 'מעבר עמוד' }
    formContent.value.properties = [FORM.properties[0], pageBreak]
    respond({
      summary: 'הוכן שינוי בשדה, והמעבר לרציף ממתין לאישור.',
      properties: [{ ...FORM.properties[0], required: true }, pageBreak],
      changes: [{ type: 'updated', id: 'field-1', name: 'שם מלא' }],
      proposals: [{ action: 'set_presentation_style', style: 'focused' }],
      outcomes: [operation('applied')], execution: execution('pending_confirmation'),
    })
    await sendRequest()
    await settle()
    expect(wrapper!.text()).toContain('outcomes.partial_pending')
    await wrapper!.get('[data-testid="ai-chat-decline-2"]').trigger('click')
    expect(wrapper!.get('[data-testid="ai-chat-status-2"]').text()).toBe('editor.ai_chat.outcomes.partial')
    expect((formContent.value.properties as any[])[0].required).toBe(true)
    expect(formContent.value.presentation_style).toBe('classic')

    await wrapper!.get('[data-testid="ai-chat-prompt"]').setValue('מה השתנה?')
    await wrapper!.get('form').trigger('submit')
    const history = apiChat.mock.calls[1][0].history[1].content
    expect(history).toContain('editor application: applied; confirmation: declined')
    expect(history).toContain('history_partially_declined')
    expect(history).not.toContain('editor.ai_chat.history_declined')
  })

  it('does not let chat rollback discard a later manual title edit', async () => {
    respond({ summary: 'הוכנו שינויים.', properties: [{ ...FORM.properties[0], required: true }, FORM.properties[1]], changes: [{ type: 'updated', id: 'field-1' }], execution: execution('changed') })
    await sendRequest()
    await settle()
    formContent.value.title = 'שינוי ידני מאוחר'
    await wrapper!.get('[data-testid="ai-chat-rollback-2"]').trigger('click')

    expect(store.restoreFormSnapshot).not.toHaveBeenCalled()
    expect(formContent.value.title).toBe('שינוי ידני מאוחר')
    expect(wrapper!.find('[data-testid="ai-chat-rollback-stale"]').exists()).toBe(true)
  })

  it.each([false, true])('protects interleaved manual edits when rolling back older AI turns (confirmation: %s)', async (confirmSecondTurn) => {
    useLiveSnapshots()
    formContent.value.id = 71
    formContent.value.submissions_count = 5
    const firstProperties = [{ ...FORM.properties[0], required: true }, FORM.properties[1]]
    respond({
      summary: 'הוכן שינוי ראשון.', properties: firstProperties,
      changes: [{ type: 'updated', id: 'field-1' }], outcomes: [operation('applied')], execution: execution('changed'),
    })
    await sendRequest()
    await settle()
    formContent.value.title = 'שם שנערך ידנית בין בקשות'

    const secondProperties = confirmSecondTurn
      ? [firstProperties[0]]
      : [{ ...firstProperties[0], help: 'עזרה מהבקשה השנייה' }, firstProperties[1]]
    respond({
      summary: 'הוכן שינוי שני.', properties: secondProperties,
      changes: [{ type: confirmSecondTurn ? 'removed' : 'updated', id: confirmSecondTurn ? 'field-2' : 'field-1' }],
      outcomes: [operation('applied')], execution: execution('changed'),
    })
    await wrapper!.get('[data-testid="ai-chat-prompt"]').setValue('שינוי נוסף')
    await wrapper!.get('form').trigger('submit')
    await settle()
    if (confirmSecondTurn) await wrapper!.get('[data-testid="ai-chat-confirm-4"]').trigger('click')

    await wrapper!.get('[data-testid="ai-chat-rollback-2"]').trigger('click')

    expect(store.restoreFormSnapshot).not.toHaveBeenCalled()
    expect(formContent.value.title).toBe('שם שנערך ידנית בין בקשות')
    expect(formContent.value.properties).toEqual(secondProperties)
    expect(wrapper!.find('[data-testid="ai-chat-rollback-stale"]').exists()).toBe(true)

    await wrapper!.get('[data-testid="ai-chat-rollback-4"]').trigger('click')
    expect(store.restoreFormSnapshot).toHaveBeenCalledTimes(1)
    expect(formContent.value.title).toBe('שם שנערך ידנית בין בקשות')
    expect(formContent.value.properties).toEqual(firstProperties)
  })

  it('still rolls back consecutive AI turns when no manual edit separates them', async () => {
    useLiveSnapshots()
    const firstProperties = [{ ...FORM.properties[0], required: true }, FORM.properties[1]]
    respond({
      summary: 'הוכן שינוי ראשון.', properties: firstProperties,
      changes: [{ type: 'updated', id: 'field-1' }], outcomes: [operation('applied')], execution: execution('changed'),
    })
    await sendRequest()
    await settle()
    respond({
      summary: 'הוכן שינוי שני.', properties: [{ ...firstProperties[0], help: 'עזרה נוספת' }, firstProperties[1]],
      changes: [{ type: 'updated', id: 'field-1' }], outcomes: [operation('applied')], execution: execution('changed'),
    })
    await wrapper!.get('[data-testid="ai-chat-prompt"]').setValue('שינוי נוסף')
    await wrapper!.get('form').trigger('submit')
    await settle()
    await wrapper!.get('[data-testid="ai-chat-rollback-2"]').trigger('click')

    expect(store.restoreFormSnapshot).toHaveBeenCalledTimes(1)
    expect(formContent.value.properties).toEqual(FORM.properties)
    expect(wrapper!.vm.messages.filter(message => message.role === 'assistant').every(message => message.rolledBack)).toBe(true)
  })

  it('records a later pending confirmation as not applied when an earlier turn is rolled back', async () => {
    useLiveSnapshots()
    formContent.value.submissions_count = 5
    const changed = [{ ...FORM.properties[0], required: true }, FORM.properties[1]]
    respond({
      summary: 'הוכן שינוי.', properties: changed,
      changes: [{ type: 'updated', id: 'field-1' }], outcomes: [operation('applied')], execution: execution('changed'),
    })
    await sendRequest()
    await settle()
    respond({
      summary: 'הוכנה מחיקה.', properties: [changed[0]],
      changes: [{ type: 'removed', id: 'field-2' }], outcomes: [operation('applied')], execution: execution('changed'),
    })
    await wrapper!.get('[data-testid="ai-chat-prompt"]').setValue('מחקו את שדה האימייל')
    await wrapper!.get('form').trigger('submit')
    await settle()
    expect(wrapper!.vm.messages[3].applicationStatus).toBe('pending_confirmation')
    await wrapper!.get('[data-testid="ai-chat-rollback-2"]').trigger('click')

    expect(wrapper!.vm.messages[3].confirmation.status).toBe('declined')
    expect(wrapper!.vm.messages[3].applicationStatus).toBe('not_applied')
    expect(formContent.value.properties).toEqual(FORM.properties)
  })

  it('keeps Stop available when accepting the request spends the final allowance', async () => {
    apiChat.mockResolvedValue({ ai_form_completion_id: 215, ai_usage: { used: 30, remaining: 0, limit: 30 } })
    applyQuota.mockImplementation(payload => { usage.value = payload })
    apiGet.mockResolvedValue({ ai_form_completion: { status: 'processing' } })
    await sendRequest()
    await vi.advanceTimersByTimeAsync(100)

    expect(wrapper!.find('[data-testid="ai-chat-stop"]').exists()).toBe(true)
    expect(wrapper!.find('[data-testid="ai-chat-exhausted"]').exists()).toBe(false)
    await wrapper!.get('[data-testid="ai-chat-stop"]').trigger('click')
    expect(store.setAiChatBusy).toHaveBeenLastCalledWith(false)
  })
})

describe('AiFormChatModal', () => {
  it('discards an old-form result already queued for delivery when the running flag has cleared', async () => {
    let finish!: (result: Record<string, unknown>) => void
    send.mockReturnValue(new Promise(resolve => { finish = resolve }))
    formContent.value.id = 91
    const wrapper = mountModal()
    await wrapper.get('[data-testid="ai-chat-prompt"]').setValue('עדכנו את הטופס הישן')
    await wrapper.get('form').trigger('submit')
    expect(isRunning.value).toBe(false)

    store.historySessionId += 1
    formContent.value = { ...JSON.parse(JSON.stringify(FORM)), id: 92 }
    finish({ summary: 'תוצאה לטופס הישן', answer: 'מידע על הטופס הישן', properties: [], changes: [] })
    await Promise.resolve()
    await wrapper.vm.$nextTick()
    await Promise.resolve()

    expect(wrapper.vm.messages).toEqual([])
    expect(store.applyAiChatProperties).not.toHaveBeenCalled()
    expect(store.setAiChatBusy).toHaveBeenLastCalledWith(false)
    expect(localStorage.getItem('formy:ai-chat:92')).toBeNull()
  })

  it('sends the live form so the turn reasons about unsaved edits', async () => {
    const wrapper = mountModal()

    await wrapper.get('[data-testid="ai-chat-prompt"]').setValue('הוסיפו שדה טלפון')
    await wrapper.get('form').trigger('submit')

    expect(send).toHaveBeenCalledTimes(1)
    expect(send.mock.calls[0][0]).toMatchObject({
      prompt: 'הוסיפו שדה טלפון',
      formStructure: { title: 'טופס יצירת קשר', properties: FORM.properties },
      presentationStyle: 'classic',
    })
  })

  it('keeps a successful unsaved-form prompt for the first save', async () => {
    send.mockResolvedValue({
      summary: 'הוספתי שדה טלפון.',
      properties: FORM.properties,
      changes: [],
      completionId: 73,
    })

    const wrapper = mountModal()
    await wrapper.get('[data-testid="ai-chat-prompt"]').setValue('הוסיפו שדה טלפון')
    await wrapper.get('form').trigger('submit')
    await Promise.resolve()
    await wrapper.vm.$nextTick()

    expect(store.trackAiCompletion).toHaveBeenCalledWith(73)
  })

  it('locks the editor for the length of a turn and releases it afterwards', async () => {
    // An answer is computed against the form as it was when the message was
    // sent, so an edit made meanwhile would be silently overwritten.
    const wrapper = mountModal()

    await wrapper.get('[data-testid="ai-chat-prompt"]').setValue('הוסיפו שדה טלפון')
    await wrapper.get('form').trigger('submit')

    expect(store.setAiChatBusy).toHaveBeenCalledWith(true)

    await Promise.resolve()
    await Promise.resolve()
    await wrapper.vm.$nextTick()

    expect(store.setAiChatBusy).toHaveBeenLastCalledWith(false)
  })

  it('applies the new block list and keeps the one it replaced', async () => {
    const nextProperties = [{ id: 'field-1', type: 'text', name: 'שם מלא' }]
    send.mockResolvedValue({
      summary: 'מחקתי את שדה האימייל.',
      properties: nextProperties,
      changes: [{ type: 'removed', name: 'אימייל', id: 'field-2' }],
    })

    const wrapper = mountModal()
    await wrapper.get('[data-testid="ai-chat-prompt"]').setValue('מחקו את שדה האימייל')
    await wrapper.get('form').trigger('submit')
    await Promise.resolve()
    await Promise.resolve()
    await wrapper.vm.$nextTick()

    expect(store.applyAiChatProperties).toHaveBeenCalledWith(nextProperties, workspace.value, { allowFieldOverage: false })
    expect(wrapper.text()).toContain('מחקתי את שדה האימייל.')
    expect(wrapper.text()).toContain('editor.ai_chat.changes.removed')
  })

  it('restores the captured block list when a turn is rolled back', async () => {
    send.mockResolvedValue({
      summary: 'מחקתי את שדה האימייל.',
      properties: [],
      changes: [{ type: 'removed', name: 'אימייל', id: 'field-2' }],
    })

    const wrapper = mountModal()
    await wrapper.get('[data-testid="ai-chat-prompt"]').setValue('מחקו את שדה האימייל')
    await wrapper.get('form').trigger('submit')
    await Promise.resolve()
    await Promise.resolve()
    await wrapper.vm.$nextTick()

    await wrapper.get('[data-testid="ai-chat-rollback-2"]').trigger('click')

    expect(store.restoreFormSnapshot).toHaveBeenCalledWith(FORM_SNAPSHOT)
    // The offer is not repeated: the form is already back where it was.
    expect(wrapper.find('[data-testid="ai-chat-rollback-2"]').exists()).toBe(false)
  })

  it('tells a later turn that a rolled-back change is no longer in the form', async () => {
    // Leaving the summary intact would have the next turn reasoning about a
    // change the author has already undone.
    send.mockResolvedValue({
      summary: 'מחקתי את שדה האימייל.',
      properties: [],
      changes: [{ type: 'removed', name: 'אימייל', id: 'field-2' }],
    })

    const wrapper = mountModal()
    await wrapper.get('[data-testid="ai-chat-prompt"]').setValue('מחקו את שדה האימייל')
    await wrapper.get('form').trigger('submit')
    await Promise.resolve()
    await Promise.resolve()
    await wrapper.vm.$nextTick()

    await wrapper.get('[data-testid="ai-chat-rollback-2"]').trigger('click')

    await wrapper.get('[data-testid="ai-chat-prompt"]').setValue('ומה עם הטלפון?')
    await wrapper.get('form').trigger('submit')

    const history = send.mock.calls[1][0].history
    expect(history[1].content).toContain('editor.ai_chat.history_reverted')
  })

  it('leaves the form alone when the turn only answered a question', async () => {
    // Swapping the block list for an identical one would register an undo step
    // for nothing and mark the form dirty.
    send.mockResolvedValue({ summary: 'הטופס אוסף שם ואימייל.', properties: null, changes: [] })

    const wrapper = mountModal()
    await wrapper.get('[data-testid="ai-chat-prompt"]').setValue('מה הטופס אוסף?')
    await wrapper.get('form').trigger('submit')
    await Promise.resolve()
    await Promise.resolve()
    await wrapper.vm.$nextTick()

    expect(store.applyAiChatProperties).not.toHaveBeenCalled()
    expect(wrapper.text()).toContain('הטופס אוסף שם ואימייל.')
    expect(wrapper.find('[data-testid="ai-chat-rollback-2"]').exists()).toBe(false)
  })

  it('applies a mode switch outright when it costs nothing', async () => {
    // Same rule the manual switch in the editor settings follows: a change that
    // destroys nothing does not need permission, and asking anyway teaches the
    // author to click through the prompts that do matter.
    send.mockResolvedValue({
      summary: 'עברתי לשאלה בכל פעם.',
      properties: null,
      changes: [],
      proposals: [{ action: 'set_presentation_style', style: 'focused' }],
    })

    const wrapper = mountModal()
    await wrapper.get('[data-testid="ai-chat-prompt"]').setValue('עברו לשאלה בכל פעם')
    await wrapper.get('form').trigger('submit')
    await Promise.resolve()
    await Promise.resolve()
    await wrapper.vm.$nextTick()

    expect(formContent.value.presentation_style).toBe('focused')
    expect(wrapper.find('[data-testid="ai-chat-confirmation-2"]').exists()).toBe(false)
  })

  it('asks before a mode switch that would prune blocks, and changes nothing until told', async () => {
    formContent.value = {
      ...JSON.parse(JSON.stringify(FORM)),
      properties: [
        { id: 'field-1', type: 'text', name: 'שם מלא' },
        { id: 'field-3', type: 'nf-page-break', name: 'מעבר עמוד' },
      ],
    }
    send.mockResolvedValue({
      summary: 'אפשר לעבור לרציף, צריך את האישור שלך.',
      properties: null,
      changes: [],
      proposals: [{ action: 'set_presentation_style', style: 'focused' }],
    })

    const wrapper = mountModal()
    await wrapper.get('[data-testid="ai-chat-prompt"]').setValue('עברו לשאלה בכל פעם')
    await wrapper.get('form').trigger('submit')
    await Promise.resolve()
    await Promise.resolve()
    await wrapper.vm.$nextTick()

    expect(wrapper.find('[data-testid="ai-chat-confirmation-2"]').exists()).toBe(true)
    // Named, not counted: "1 block will be removed" is not a decision anyone
    // can make.
    expect(wrapper.text()).toContain('מעבר עמוד')
    expect(formContent.value.presentation_style).toBe('classic')

    await wrapper.get('[data-testid="ai-chat-confirm-2"]').trigger('click')
    await wrapper.vm.$nextTick()

    expect(formContent.value.presentation_style).toBe('focused')
    expect((formContent.value.properties as unknown[])).toHaveLength(1)
    expect(wrapper.text()).toContain('editor.ai_chat.confirm.applied')
  })

  it('leaves the form untouched when the author declines', async () => {
    formContent.value = {
      ...JSON.parse(JSON.stringify(FORM)),
      properties: [
        { id: 'field-1', type: 'text', name: 'שם מלא' },
        { id: 'field-3', type: 'nf-page-break', name: 'מעבר עמוד' },
      ],
    }
    send.mockResolvedValue({
      summary: 'אפשר לעבור, צריך אישור.',
      properties: null,
      changes: [],
      proposals: [{ action: 'set_presentation_style', style: 'focused' }],
    })

    const wrapper = mountModal()
    await wrapper.get('[data-testid="ai-chat-prompt"]').setValue('עברו לשאלה בכל פעם')
    await wrapper.get('form').trigger('submit')
    await Promise.resolve()
    await Promise.resolve()
    await wrapper.vm.$nextTick()

    await wrapper.get('[data-testid="ai-chat-decline-2"]').trigger('click')
    await wrapper.vm.$nextTick()

    expect(formContent.value.presentation_style).toBe('classic')
    expect((formContent.value.properties as unknown[])).toHaveLength(2)
    expect(wrapper.text()).toContain('editor.ai_chat.confirm.declined')
    expect(wrapper.find('[data-testid="ai-chat-confirm-2"]').exists()).toBe(false)
  })

  it('withdraws an unanswered question once the conversation moves on', async () => {
    // The held change was computed against a form that no longer exists.
    // Applying it later would put the older block list back and silently undo
    // whatever the newer turn did.
    formContent.value = {
      ...JSON.parse(JSON.stringify(FORM)),
      properties: [
        { id: 'field-1', type: 'text', name: 'שם מלא' },
        { id: 'field-3', type: 'nf-page-break', name: 'מעבר עמוד' },
      ],
    }
    send.mockResolvedValue({
      summary: 'אפשר לעבור, צריך אישור.',
      properties: null,
      changes: [],
      proposals: [{ action: 'set_presentation_style', style: 'focused' }],
    })

    const wrapper = mountModal()
    await wrapper.get('[data-testid="ai-chat-prompt"]').setValue('עברו לשאלה בכל פעם')
    await wrapper.get('form').trigger('submit')
    await Promise.resolve()
    await Promise.resolve()
    await wrapper.vm.$nextTick()

    expect(wrapper.find('[data-testid="ai-chat-confirm-2"]').exists()).toBe(true)

    await wrapper.get('[data-testid="ai-chat-prompt"]').setValue('הוסיפו שדה טלפון')
    await wrapper.get('form').trigger('submit')
    await wrapper.vm.$nextTick()

    expect(wrapper.find('[data-testid="ai-chat-confirm-2"]').exists()).toBe(false)
    expect(wrapper.text()).toContain('editor.ai_chat.confirm.expired')
  })

  it('holds back a deletion that would take submitted answers with it', async () => {
    formContent.value = { ...JSON.parse(JSON.stringify(FORM)), submissions_count: 42 }
    send.mockResolvedValue({
      summary: 'אפשר למחוק את שדה האימייל.',
      properties: [FORM.properties[0]],
      changes: [{ type: 'removed', name: 'אימייל', id: 'field-2' }],
      proposals: [],
    })

    const wrapper = mountModal()
    await wrapper.get('[data-testid="ai-chat-prompt"]').setValue('מחקו את שדה האימייל')
    await wrapper.get('form').trigger('submit')
    await Promise.resolve()
    await Promise.resolve()
    await wrapper.vm.$nextTick()

    expect(store.applyAiChatProperties).not.toHaveBeenCalled()
    expect(wrapper.find('[data-testid="ai-chat-confirmation-2"]').exists()).toBe(true)
    expect(wrapper.text()).toContain('editor.ai_chat.confirm.body_with_answers')
    // The change list describes the form; it stays empty until it does.
    expect(wrapper.text()).not.toContain('editor.ai_chat.changes.removed')

    await wrapper.get('[data-testid="ai-chat-confirm-2"]').trigger('click')
    await wrapper.vm.$nextTick()

    expect(store.applyAiChatProperties).toHaveBeenCalledWith([FORM.properties[0]], workspace.value, { allowFieldOverage: false })
    expect(wrapper.text()).toContain('editor.ai_chat.changes.removed')
  })

  it('deletes without asking while the form has no answers to lose', async () => {
    send.mockResolvedValue({
      summary: 'מחקתי את שדה האימייל.',
      properties: [FORM.properties[0]],
      changes: [{ type: 'removed', name: 'אימייל', id: 'field-2' }],
      proposals: [],
    })

    const wrapper = mountModal()
    await wrapper.get('[data-testid="ai-chat-prompt"]').setValue('מחקו את שדה האימייל')
    await wrapper.get('form').trigger('submit')
    await Promise.resolve()
    await Promise.resolve()
    await wrapper.vm.$nextTick()

    expect(store.applyAiChatProperties).toHaveBeenCalledWith([FORM.properties[0]], workspace.value, { allowFieldOverage: false })
    expect(wrapper.find('[data-testid="ai-chat-confirmation-2"]').exists()).toBe(false)
  })

  it('tells the next turn that a question was refused, not left open', async () => {
    // The summary was written before the owner answered, so on its own it reads
    // as still pending. Sending it unqualified is the same false-state bug this
    // whole step exists to end, one message later.
    formContent.value = {
      ...JSON.parse(JSON.stringify(FORM)),
      properties: [
        { id: 'field-1', type: 'text', name: 'שם מלא' },
        { id: 'field-3', type: 'nf-page-break', name: 'מעבר עמוד' },
      ],
    }
    send.mockResolvedValue({
      summary: 'ביקשתי לעבור לשאלה בכל פעם — צריך את האישור שלכם.',
      properties: null,
      changes: [],
      proposals: [{ action: 'set_presentation_style', style: 'focused' }],
    })

    const wrapper = mountModal()
    await wrapper.get('[data-testid="ai-chat-prompt"]').setValue('עברו לשאלה בכל פעם')
    await wrapper.get('form').trigger('submit')
    await Promise.resolve()
    await Promise.resolve()
    await wrapper.vm.$nextTick()

    await wrapper.get('[data-testid="ai-chat-decline-2"]').trigger('click')
    await wrapper.vm.$nextTick()

    await wrapper.get('[data-testid="ai-chat-prompt"]').setValue('אז מה יש בטופס?')
    await wrapper.get('form').trigger('submit')

    const history = send.mock.calls[1][0].history
    expect(history[1].content).toContain('editor.ai_chat.history_declined')
  })

  it('tells the next turn that an approved change really happened', async () => {
    formContent.value = {
      ...JSON.parse(JSON.stringify(FORM)),
      properties: [
        { id: 'field-1', type: 'text', name: 'שם מלא' },
        { id: 'field-3', type: 'nf-page-break', name: 'מעבר עמוד' },
      ],
    }
    send.mockResolvedValue({
      summary: 'ביקשתי לעבור לשאלה בכל פעם — צריך את האישור שלכם.',
      properties: null,
      changes: [],
      proposals: [{ action: 'set_presentation_style', style: 'focused' }],
    })

    const wrapper = mountModal()
    await wrapper.get('[data-testid="ai-chat-prompt"]').setValue('עברו לשאלה בכל פעם')
    await wrapper.get('form').trigger('submit')
    await Promise.resolve()
    await Promise.resolve()
    await wrapper.vm.$nextTick()

    await wrapper.get('[data-testid="ai-chat-confirm-2"]').trigger('click')
    await wrapper.vm.$nextTick()

    await wrapper.get('[data-testid="ai-chat-prompt"]').setValue('אז מה יש בטופס?')
    await wrapper.get('form').trigger('submit')

    const history = send.mock.calls[1][0].history
    expect(history[1].content).toContain('editor.ai_chat.history_confirmed')
  })

  it('scopes the turn to the blocks the author tagged in the sentence', async () => {
    const wrapper = mountModal()

    await wrapper.get('[data-testid="ai-chat-prompt"]').setValue('הפכו את @אימייל לחובה')
    await wrapper.get('form').trigger('submit')

    expect(send.mock.calls[0][0].focusFieldIds).toEqual(['field-2'])
  })

  it('offers the form blocks once an "@" is typed', async () => {
    const wrapper = mountModal()

    await wrapper.get('[data-testid="ai-chat-prompt"]').setValue('הפכו את @אימ')
    await wrapper.vm.$nextTick()

    expect(wrapper.find('[data-testid="ai-chat-mention-field-2"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="ai-chat-mention-field-1"]').exists()).toBe(false)
  })

  it('keeps out of the way of an email address', async () => {
    // Authors paste addresses into instructions constantly. The domain here
    // deliberately collides with a block name — without that collision the
    // picker would stay shut because nothing matched, and the rule that
    // actually protects addresses would never be exercised.
    const wrapper = mountModal()

    await wrapper.get('[data-testid="ai-chat-prompt"]').setValue('שלחו לomer@אימייל')
    await wrapper.vm.$nextTick()

    expect(wrapper.find('[data-testid="ai-chat-mentions"]').exists()).toBe(false)
    expect(taggedText(wrapper)).toEqual([])
  })

  it('writes the chosen block into the sentence', async () => {
    const wrapper = mountModal()

    await wrapper.get('[data-testid="ai-chat-prompt"]').setValue('הפכו את @אימ')
    await wrapper.get('[data-testid="ai-chat-mention-field-2"]').trigger('mousedown')
    await wrapper.vm.$nextTick()

    expect(wrapper.get('[data-testid="ai-chat-prompt"]').element.value).toBe('הפכו את @אימייל ')
    expect(wrapper.find('[data-testid="ai-chat-mentions"]').exists()).toBe(false)
  })

  it('ignores stray spaces around a block label', async () => {
    // Labels are typed by hand, and a trailing space is invisible in the
    // editor. Written into the sentence verbatim it would produce "@name  "
    // and then stop resolving the moment another word followed it.
    formContent.value = {
      ...JSON.parse(JSON.stringify(FORM)),
      properties: [{ id: 'field-1', type: 'text', name: '  שם מלא  ' }],
    }

    const wrapper = mountModal()
    await wrapper.get('[data-testid="ai-chat-prompt"]').setValue('הפכו את @שם')
    await wrapper.get('[data-testid="ai-chat-mention-field-1"]').trigger('mousedown')
    await wrapper.vm.$nextTick()

    expect(wrapper.get('[data-testid="ai-chat-prompt"]').element.value).toBe('הפכו את @שם מלא ')
    expect(taggedText(wrapper)).toContain('@שם מלא')
  })

  it('takes Enter as "choose this block", not as "send"', async () => {
    const wrapper = mountModal()
    const field = wrapper.get('[data-testid="ai-chat-prompt"]')

    await field.setValue('הפכו את @אימ')
    await field.trigger('keydown', { key: 'Enter' })
    await wrapper.vm.$nextTick()

    expect(send).not.toHaveBeenCalled()
    expect(field.element.value).toBe('הפכו את @אימייל ')
  })

  it('sends on Enter once the picker has closed', async () => {
    const wrapper = mountModal()
    const field = wrapper.get('[data-testid="ai-chat-prompt"]')

    await field.setValue('הפכו את @אימ')
    await field.trigger('keydown', { key: 'Enter' })
    await wrapper.vm.$nextTick()
    await field.trigger('keydown', { key: 'Enter' })

    expect(send).toHaveBeenCalledTimes(1)
  })

  it('dismisses the picker on Escape without closing the conversation', async () => {
    // Escape closes the modal, and losing a half-written message because
    // someone changed their mind about a tag would be its own bug.
    const wrapper = mountModal()
    const field = wrapper.get('[data-testid="ai-chat-prompt"]')

    await field.setValue('הפכו את @אימ')
    await field.trigger('keydown', { key: 'Escape' })
    await wrapper.vm.$nextTick()

    expect(wrapper.find('[data-testid="ai-chat-mentions"]').exists()).toBe(false)
    expect(field.element.value).toBe('הפכו את @אימ')
    expect(wrapper.emitted('update:open')).toBeUndefined()
  })

  it('moves the highlight with the arrow keys', async () => {
    const wrapper = mountModal()
    const field = wrapper.get('[data-testid="ai-chat-prompt"]')

    await field.setValue('עדכנו את @')
    await field.trigger('keydown', { key: 'ArrowDown' })
    await field.trigger('keydown', { key: 'Enter' })
    await wrapper.vm.$nextTick()

    expect(field.element.value).toBe('עדכנו את @אימייל ')
  })

  it('draws a tag as a tag, and deletes it as one', async () => {
    // The tag used to be identified by a separate row of chips under the box —
    // "Referring to: [Email ×]" — which meant the one part of the sentence with
    // machinery behind it looked, in the sentence, exactly like the words
    // around it. It is now drawn as a pill where it is written, and backspace
    // at its end takes the whole thing rather than nibbling it into a name that
    // still looks like a tag and no longer resolves.
    const wrapper = mountModal()
    const field = wrapper.get('[data-testid="ai-chat-prompt"]')

    await field.setValue('הפכו את @אימייל')
    await wrapper.vm.$nextTick()
    expect(taggedText(wrapper)).toEqual(['@אימייל'])

    field.element.selectionStart = 'הפכו את @אימייל'.length
    field.element.selectionEnd = 'הפכו את @אימייל'.length
    await field.trigger('keydown', { key: 'Backspace' })
    await wrapper.vm.$nextTick()

    expect(field.element.value).toBe('הפכו את ')
    expect(taggedText(wrapper)).toEqual([])
  })

  it('leaves an ordinary backspace alone', async () => {
    // Only the caret sitting at the end of a tag deletes a whole tag. Anywhere
    // else — including one character past it — backspace is backspace, and
    // swallowing a word because it happened to be near a tag would be worse
    // than the problem this solves.
    const wrapper = mountModal()
    const field = wrapper.get('[data-testid="ai-chat-prompt"]')

    await field.setValue('הפכו את @אימייל לחובה')
    await wrapper.vm.$nextTick()

    field.element.selectionStart = 'הפכו את @אימייל לחובה'.length
    field.element.selectionEnd = 'הפכו את @אימייל לחובה'.length
    const event = { key: 'Backspace' }
    await field.trigger('keydown', event)
    await wrapper.vm.$nextTick()

    // Untouched: the browser's own handling applies, which the test harness
    // does not simulate, so the value is unchanged rather than one shorter.
    expect(field.element.value).toBe('הפכו את @אימייל לחובה')
    expect(taggedText(wrapper)).toEqual(['@אימייל'])
  })

  it('seeds the tag from the field already selected in the editor', async () => {
    // Clicking a field and then opening the assistant is the most direct way to
    // say "this one".
    store.selectedFieldIndex = 1
    const wrapper = mount(AiFormChatModal, {
      props: { open: false },
      global: { stubs: { UModal: { template: '<div><slot name="content" /></div>' }, UButton: true, UIcon: true, loader: true } },
    })

    await wrapper.setProps({ open: true })
    await wrapper.vm.$nextTick()

    expect(wrapper.get('[data-testid="ai-chat-prompt"]').element.value).toBe('@אימייל ')
  })

  it('sends the prior turns so a follow-up can say "make it required too"', async () => {
    const wrapper = mountModal()

    await wrapper.get('[data-testid="ai-chat-prompt"]').setValue('הוסיפו שדה טלפון')
    await wrapper.get('form').trigger('submit')
    await Promise.resolve()
    await Promise.resolve()
    await wrapper.vm.$nextTick()

    await wrapper.get('[data-testid="ai-chat-prompt"]').setValue('הפכו אותו לחובה')
    await wrapper.get('form').trigger('submit')

    expect(send.mock.calls[1][0].history).toEqual([
      { role: 'user', content: 'הוסיפו שדה טלפון' },
      { role: 'assistant', content: expect.stringContaining('הוספתי שדה טלפון.') },
    ])
    expect(send.mock.calls[1][0].history[1].content).toContain('editor application: applied')
    expect(send.mock.calls[1][0].history[1].content).toContain('save: unverified')
  })

  it('keeps the message in the box when the turn fails, so it can be resent', async () => {
    send.mockRejectedValueOnce(new Error('chat_timeout'))

    const wrapper = mountModal()
    await wrapper.get('[data-testid="ai-chat-prompt"]').setValue('הוסיפו שדה טלפון')
    await wrapper.get('form').trigger('submit')
    await Promise.resolve()
    await Promise.resolve()
    await wrapper.vm.$nextTick()

    expect(wrapper.get('[data-testid="ai-chat-error"]').text()).toContain('editor.ai_chat.timeout_error')
    expect((wrapper.get('[data-testid="ai-chat-prompt"]').element as HTMLTextAreaElement).value)
      .toBe('הוסיפו שדה טלפון')
    expect(store.setAiChatBusy).toHaveBeenLastCalledWith(false)
  })

  // The failure surface. A turn that did not happen used to be announced
  // three times over: a red bubble for the reply, a second red bubble when a
  // retry failed, and a persistent red panel wedged between the transcript and
  // the composer that pushed the whole screen down and never went away until
  // the next send. Owners read that as "the product is broken" rather than as
  // "say that another way", which is what it actually meant.
  it('reports a failed turn once, and inside the scrolling transcript', async () => {
    send.mockRejectedValueOnce(new Error('chat_timeout'))

    const wrapper = mountModal()
    await wrapper.get('[data-testid="ai-chat-prompt"]').setValue('הוסיפו שדה טלפון')
    await wrapper.get('form').trigger('submit')
    await Promise.resolve()
    await Promise.resolve()
    await wrapper.vm.$nextTick()

    // One surface, not two.
    expect(wrapper.findAll('[data-testid="ai-chat-error"]')).toHaveLength(1)

    // And it lives in the transcript, which is the region that scrolls. That
    // is what makes the layout stable: a message here can never move the
    // composer out from under the author's hands, however long it is.
    const transcript = wrapper.get('[data-testid="ai-chat-transcript"]').element
    const error = wrapper.get('[data-testid="ai-chat-error"]').element
    expect(transcript.contains(error)).toBe(true)
  })

  it('states a failure quietly rather than colouring it like an alarm', async () => {
    send.mockRejectedValueOnce(new Error('chat_timeout'))

    const wrapper = mountModal()
    await wrapper.get('[data-testid="ai-chat-prompt"]').setValue('הוסיפו שדה טלפון')
    await wrapper.get('form').trigger('submit')
    await Promise.resolve()
    await Promise.resolve()
    await wrapper.vm.$nextTick()

    // Same bubble as any other reply. The outcome is carried by one small
    // line of text, not by turning the message red.
    const bubbles = wrapper.findAll('[data-testid="ai-chat-message-assistant"]')
    expect(bubbles.at(-1)!.classes().join(' ')).not.toContain('bg-red')

    expect(wrapper.get('[data-testid="ai-chat-error-label"]').text())
      .toContain('editor.ai_chat.not_applied')
  })

  it('speaks Hebrew when the rate limiter answers, not Laravel English', async () => {
    // The throttle replies "Too Many Attempts.", which would put English in
    // front of a Hebrew-only audience at the one moment they are already
    // frustrated.
    send.mockRejectedValueOnce(Object.assign(new Error('rate limited'), {
      response: { status: 429 },
      data: { message: 'Too Many Attempts.' },
    }))

    const wrapper = mountModal()
    await wrapper.get('[data-testid="ai-chat-prompt"]').setValue('הוסיפו שדה טלפון')
    await wrapper.get('form').trigger('submit')
    await Promise.resolve()
    await Promise.resolve()
    await wrapper.vm.$nextTick()

    const error = wrapper.get('[data-testid="ai-chat-error"]').text()
    expect(error).toContain('editor.ai_chat.rate_limited')
    expect(error).not.toContain('Too Many Attempts')
  })

  it('describes a server fault in its own words rather than relaying framework English', async () => {
    // A 500 is answered by Laravel with `{"message": "Server Error"}`, and an
    // unhandled exception can put its own English in the same field. Relaying
    // it shows internals to an audience that cannot act on them and, in this
    // product, does not read English either.
    send.mockRejectedValueOnce(Object.assign(new Error('chat_failed'), {
      response: { status: 500 },
      data: { message: 'Server Error' },
    }))

    const wrapper = mountModal()
    await wrapper.get('[data-testid="ai-chat-prompt"]').setValue('הוסיפו שדה טלפון')
    await wrapper.get('form').trigger('submit')
    await Promise.resolve()
    await Promise.resolve()
    await wrapper.vm.$nextTick()

    const error = wrapper.get('[data-testid="ai-chat-error"]').text()
    expect(error).toContain('editor.ai_chat.service_error')
    expect(error).not.toContain('Server Error')
  })

  // The line this replaces ended "try describing it differently", which is
  // advice for a request the model could not act on. When a schema bug failed
  // every chat turn, that sentence told each author their wording was at fault
  // and sent them rewriting a request that could never have succeeded. A
  // completion the server marks `failed` threw inside our job. That identifies
  // a service failure, but does not itself prove a quota refund.
  it('does not blame the wording when the failure was on our side', async () => {
    send.mockRejectedValueOnce(new Error('chat_failed'))

    const wrapper = mountModal()
    await wrapper.get('[data-testid="ai-chat-prompt"]').setValue('הוסיפו שדה טלפון')
    await wrapper.get('form').trigger('submit')
    await Promise.resolve()
    await Promise.resolve()
    await wrapper.vm.$nextTick()

    const error = wrapper.get('[data-testid="ai-chat-error"]').text()
    expect(error).toContain('editor.ai_chat.service_error')
    expect(error).not.toContain('editor.ai_chat.generic_error')
  })

  it('does not promise a refund for a service error in either locale', () => {
    expect(en.editor.ai_chat.service_error).toContain('has not been confirmed')
    expect(he.editor.ai_chat.service_error).toContain('לא התקבל אישור לזיכוי')
    for (const messages of [en.editor.ai_chat, he.editor.ai_chat]) {
      expect(messages.service_error).not.toMatch(/not counted|did not count|לא נספרה|לא חויבה/)
    }
  })

  it('still relays a server message the product wrote itself', async () => {
    // The pass-through exists for a reason: our own errors are Hebrew and say
    // something specific that a generic line would throw away.
    send.mockRejectedValueOnce(Object.assign(new Error('chat_failed'), {
      response: { status: 422 },
      data: { message: 'הטופס נמחק בזמן שעבדתם עליו.' },
    }))

    const wrapper = mountModal()
    await wrapper.get('[data-testid="ai-chat-prompt"]').setValue('הוסיפו שדה טלפון')
    await wrapper.get('form').trigger('submit')
    await Promise.resolve()
    await Promise.resolve()
    await wrapper.vm.$nextTick()

    expect(wrapper.get('[data-testid="ai-chat-error"]').text())
      .toContain('הטופס נמחק בזמן שעבדתם עליו.')
  })

  it('refuses to send an empty message', async () => {
    const wrapper = mountModal()

    await wrapper.get('form').trigger('submit')

    expect(send).not.toHaveBeenCalled()
  })

  it('explains disabled AI without selling an allowance upgrade', async () => {
    workspace.value = { features: { ai_generation: false } }
    usage.value = { used: 100, limit: 100, remaining: 0, target_plan: 'basic' }
    const wrapper = mountModal()

    expect(wrapper.find('[data-testid="ai-chat-prompt"]').exists()).toBe(false)
    await wrapper.get('[data-testid="ai-chat-upgrade"]').trigger('click')

    expect(openUserSettings).toHaveBeenCalledWith('billing')
    expect(openPlanLimitUpgrade).not.toHaveBeenCalled()
    expect(logEvent).not.toHaveBeenCalledWith('ai_chat_upgrade_requested')
  })

  it('checks access again before submitting a previously available chat composer', async () => {
    const wrapper = mountModal()
    await wrapper.get('[data-testid="ai-chat-prompt"]').setValue('הוסיפו שדה טלפון')
    const composer = wrapper.get('form')
    workspace.value = { features: { ai_generation: false } }

    await composer.trigger('submit')

    expect(openUserSettings).toHaveBeenCalledWith('billing')
    expect(openPlanLimitUpgrade).not.toHaveBeenCalled()
    expect(send).not.toHaveBeenCalled()
  })

  it('checks the allowance again before sending a chat request', async () => {
    const wrapper = mountModal()
    await wrapper.get('[data-testid="ai-chat-prompt"]').setValue('הוסיפו שדה טלפון')
    const composer = wrapper.get('form')
    usage.value = { used: 100, limit: 100, remaining: 0, target_plan: 'basic' }

    await composer.trigger('submit')

    expect(openPlanLimitUpgrade).toHaveBeenCalledWith({
      type: 'plan_limit',
      code: 'ai_generations',
      target_plan: 'basic',
    })
    expect(openUserSettings).not.toHaveBeenCalled()
    expect(send).not.toHaveBeenCalled()
  })

  it('takes the author to a changed field, closing so they can actually see it', async () => {
    // The assistant covers the very form it just edited, so reviewing a change
    // with the modal in the way is not reviewing anything.
    send.mockResolvedValue({
      summary: 'שדה השם הוגדר כחובה.',
      properties: [{ ...FORM.properties[0], required: true }, FORM.properties[1]],
      changes: [{ type: 'updated', name: 'שם מלא', id: 'field-1' }],
    })

    const wrapper = mountModal()
    await wrapper.get('[data-testid="ai-chat-prompt"]').setValue('הוסיפו שדה טלפון')
    await wrapper.get('form').trigger('submit')
    await Promise.resolve()
    await Promise.resolve()
    await wrapper.vm.$nextTick()

    await wrapper.get('[data-testid="ai-chat-review-field-1"]').trigger('click')

    expect(store.openSettingsForField).toHaveBeenCalledWith({ id: 'field-1' })
    expect(wrapper.emitted('update:open')?.at(-1)).toEqual([false])
  })

  it('offers no way to follow a change to a field that was removed', async () => {
    send.mockResolvedValue({
      summary: 'מחקתי את שדה האימייל.',
      properties: FORM.properties,
      changes: [{ type: 'removed', name: 'אימייל', id: 'field-2' }],
    })

    const wrapper = mountModal()
    await wrapper.get('[data-testid="ai-chat-prompt"]').setValue('מחקו את שדה האימייל')
    await wrapper.get('form').trigger('submit')
    await Promise.resolve()
    await Promise.resolve()
    await wrapper.vm.$nextTick()

    expect(wrapper.find('[data-testid="ai-chat-review-field-2"]').exists()).toBe(false)
  })

  it('says how many later turns a rollback will take with it', async () => {
    // Rolling back an older turn necessarily discards the ones built on top of
    // it. Saying so on the button beats surprising the author afterwards.
    const wrapper = mountModal()

    for (const message of ['הוסיפו שדה טלפון', 'הפכו אותו לחובה']) {
      await wrapper.get('[data-testid="ai-chat-prompt"]').setValue(message)
      await wrapper.get('form').trigger('submit')
      await Promise.resolve()
      await Promise.resolve()
      await wrapper.vm.$nextTick()
    }

    expect(wrapper.get('[data-testid="ai-chat-rollback-2"]').text())
      .toContain('editor.ai_chat.rollback_with_later')
    expect(wrapper.get('[data-testid="ai-chat-rollback-4"]').text())
      .toContain('editor.ai_chat.rollback')
  })

  it('shows what is left of the monthly allowance once the server reports it', async () => {
    usage.value = { used: 12, limit: 30, remaining: 18 }
    const wrapper = mountModal()
    await wrapper.vm.$nextTick()

    const quota = wrapper.get('[data-testid="ai-chat-quota"]')

    // Beside the send button that spends it, and short enough to live there:
    // it used to be a full sentence in a row of small print under the box,
    // which is the part of the panel that read as unfinished.
    expect(quota.get('[aria-hidden="true"]').text()).toBe('18/30')
    // The bare figure is never the only explanation of what it counts. The
    // sentence is given to assistive technology directly rather than through
    // `title`, which is not a dependable accessible name on a generic span and
    // does not exist at all on a phone.
    expect(quota.get('.sr-only').text()).toContain('ai_quota.remaining')
    expect(quota.attributes('title')).toContain('ai_quota.remaining')
  })

  it('says the allowance is nearly gone in words, not only in amber', async () => {
    // Colour was carrying this alone. An owner who cannot separate the two
    // greys read the same "3/30" whether three were left or thirteen, and on a
    // phone there is no tooltip to resolve it either.
    usage.value = { used: 27, limit: 30, remaining: 3 }
    const wrapper = mountModal()
    await wrapper.vm.$nextTick()

    const quota = wrapper.get('[data-testid="ai-chat-quota"]')

    expect(quota.get('[aria-hidden="true"]').text()).toContain('ai_quota.remaining_short')
    expect(quota.get('[aria-hidden="true"]').text()).not.toContain('/')
    expect(quota.classes()).toContain('text-amber-700')
  })

  it('does not call an unmetered allowance low', async () => {
    // `remaining` is null on a tier with no limit, and `null <= 3` is true —
    // so the loose comparison this replaced showed an owner with no ceiling the
    // wording and the amber of someone about to hit one.
    usage.value = { used: 0, limit: 30, remaining: null }
    const wrapper = mountModal()
    await wrapper.vm.$nextTick()

    const quota = wrapper.get('[data-testid="ai-chat-quota"]')

    expect(quota.classes()).not.toContain('text-amber-700')
    expect(quota.get('[aria-hidden="true"]').text()).not.toContain('ai_quota.remaining_short')
  })

  it('reads the allowance when it opens, so the count is known before the first message', async () => {
    const wrapper = mount(AiFormChatModal, {
      props: { open: false },
      global: { stubs: { UModal: { template: '<div><slot name="content" /></div>' }, UButton: true, UIcon: true, loader: true } },
    })

    await wrapper.setProps({ open: true })

    expect(refreshQuota).toHaveBeenCalled()
  })

  it('asks for an upgrade instead of a doomed request when the allowance is spent', async () => {
    // Letting the request go would have the server refuse it, and the refusal
    // lands as an error — which reads as the feature breaking rather than as a
    // limit being reached.
    usage.value = { used: 30, limit: 30, remaining: 0, target_plan: 'basic' }
    const wrapper = mountModal()
    await wrapper.vm.$nextTick()

    expect(wrapper.find('[data-testid="ai-chat-prompt"]').exists()).toBe(false)

    const exhausted = wrapper.get('[data-testid="ai-chat-exhausted"]')
    expect(exhausted.text()).toContain('ai_quota.exhausted_title')

    await wrapper.get('[data-testid="ai-chat-exhausted-upgrade"]').trigger('click')

    expect(openPlanLimitUpgrade).toHaveBeenCalledWith({
      type: 'plan_limit',
      code: 'ai_generations',
      target_plan: 'basic',
    })
    expect(openUserSettings).not.toHaveBeenCalled()
    expect(send).not.toHaveBeenCalled()
  })

  it('keeps rollback reachable after the allowance runs out', async () => {
    // Running out must not strand a change the author wants undone.
    send.mockResolvedValue({
      summary: 'מחקתי את שדה האימייל.',
      properties: [],
      changes: [{ type: 'removed', name: 'אימייל', id: 'field-2' }],
    })

    const wrapper = mountModal()
    await wrapper.get('[data-testid="ai-chat-prompt"]').setValue('מחקו את שדה האימייל')
    await wrapper.get('form').trigger('submit')
    await Promise.resolve()
    await Promise.resolve()
    await wrapper.vm.$nextTick()

    // The charge is recorded by the composable the moment the server accepts
    // the turn, so by now the shared counter already reflects it.
    usage.value = { used: 30, limit: 30, remaining: 0 }
    await wrapper.vm.$nextTick()

    expect(wrapper.find('[data-testid="ai-chat-exhausted"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="ai-chat-rollback-2"]').exists()).toBe(true)
  })

  it('retires the conversation when a different form is loaded into the editor', async () => {
    // The snapshots behind every rollback button describe the previous form.
    // Restoring one here would overwrite this form's blocks with another's.
    send.mockResolvedValue({
      summary: 'מחקתי את שדה האימייל.',
      properties: [],
      changes: [{ type: 'removed', name: 'אימייל', id: 'field-2' }],
    })

    const wrapper = mountModal()
    await wrapper.get('[data-testid="ai-chat-prompt"]').setValue('מחקו את שדה האימייל')
    await wrapper.get('form').trigger('submit')
    await Promise.resolve()
    await Promise.resolve()
    await wrapper.vm.$nextTick()

    expect(wrapper.find('[data-testid="ai-chat-rollback-2"]').exists()).toBe(true)

    store.historySessionId += 1
    await wrapper.vm.$nextTick()

    expect(wrapper.find('[data-testid="ai-chat-rollback-2"]').exists()).toBe(false)
    expect(wrapper.text()).toContain('editor.ai_chat.empty_state')
  })

  it('stops pointing at a block the form no longer has', async () => {
    // A turn that deleted the block leaves its name written in the draft, which
    // would otherwise tell the next turn to focus on a field nobody can see.
    const wrapper = mountModal()

    await wrapper.get('[data-testid="ai-chat-prompt"]').setValue('עדכנו את @אימייל')
    await wrapper.vm.$nextTick()
    expect(taggedText(wrapper)).toEqual(['@אימייל'])

    formContent.value = { ...FORM, properties: [FORM.properties[0]] }
    await wrapper.vm.$nextTick()

    expect(taggedText(wrapper)).toEqual([])

    await wrapper.get('form').trigger('submit')

    expect(send.mock.calls[0][0].focusFieldIds).toEqual([])
    // The author's words are left alone: rewriting someone's sentence for them
    // would be worse than a name that reads as ordinary prose.
    expect(send.mock.calls[0][0].prompt).toBe('עדכנו את @אימייל')
  })

  it('releases the editor lock when a running turn is stopped', async () => {
    const wrapper = mountModal()
    isRunning.value = true
    await wrapper.vm.$nextTick()

    await wrapper.get('[data-testid="ai-chat-stop"]').trigger('click')

    expect(cancel).toHaveBeenCalled()
    expect(store.setAiChatBusy).toHaveBeenLastCalledWith(false)
  })

  it('does not let a stopped turn unlock the editor while a newer one runs', async () => {
    // `cancel()` cannot settle a request that has not started polling yet, so a
    // stopped turn's handlers run late — by which time the author may have sent
    // another message. A stale chain releasing the lock would reopen exactly
    // the window the lock exists to close.
    let settleFirst: (value: unknown) => void = () => {}
    send.mockImplementationOnce(() => new Promise((_resolve, reject) => {
      settleFirst = () => reject(new Error('chat_cancelled'))
    }))

    const wrapper = mountModal()
    await wrapper.get('[data-testid="ai-chat-prompt"]').setValue('הוסיפו שדה טלפון')
    await wrapper.get('form').trigger('submit')

    isRunning.value = true
    await wrapper.vm.$nextTick()
    await wrapper.get('[data-testid="ai-chat-stop"]').trigger('click')

    isRunning.value = false
    await wrapper.vm.$nextTick()
    await wrapper.get('[data-testid="ai-chat-prompt"]').setValue('מחקו את שדה האימייל')
    await wrapper.get('form').trigger('submit')

    store.setAiChatBusy.mockClear()
    settleFirst(null)
    await Promise.resolve()
    await Promise.resolve()
    await wrapper.vm.$nextTick()

    // The stale chain wrote nothing: no unlock, and no second "stopped" line.
    expect(store.setAiChatBusy).not.toHaveBeenCalledWith(false)
    expect(wrapper.findAll('[data-testid="ai-chat-message-assistant"]')
      .filter(node => node.text().includes('editor.ai_chat.stopped'))).toHaveLength(1)
  })

  /**
   * Two concerns that share a cause: a turn used to print every edit it made,
   * and the whole conversation vanished on reload. Between them the panel was
   * both too loud in the moment and empty the moment after.
   */
  describe('reading a long conversation', () => {
    function turnWithChanges(count: number) {
      return {
        summary: 'עדכנתי את הטופס.',
        properties: [],
        changes: Array.from({ length: count }, (_, index) => ({
          type: 'updated',
          id: `field-${index + 1}`,
          name: `שדה ${index + 1}`,
          title: 'טקסט',
        })),
      }
    }

    it('leaves a short list of edits open', async () => {
      // Hiding two items behind a button costs more attention than it saves.
      send.mockResolvedValue(turnWithChanges(3))

      const wrapper = mountModal()
      await wrapper.get('[data-testid="ai-chat-prompt"]').setValue('עדכנו')
      await wrapper.get('form').trigger('submit')
      await Promise.resolve()
      await Promise.resolve()
      await wrapper.vm.$nextTick()

      expect(wrapper.find('[data-testid="ai-chat-changes-toggle-2"]').exists()).toBe(false)
      expect(wrapper.text()).toContain('שדה 3')
    })

    it('folds a long list behind its own count', async () => {
      send.mockResolvedValue(turnWithChanges(8))

      const wrapper = mountModal()
      await wrapper.get('[data-testid="ai-chat-prompt"]').setValue('בנו טופס יצירת קשר')
      await wrapper.get('form').trigger('submit')
      await Promise.resolve()
      await Promise.resolve()
      await wrapper.vm.$nextTick()

      const toggle = wrapper.get('[data-testid="ai-chat-changes-toggle-2"]')
      expect(toggle.text()).toContain('editor.ai_chat.changes_count')
      expect(wrapper.text()).not.toContain('שדה 8')

      await toggle.trigger('click')
      expect(wrapper.text()).toContain('שדה 8')

      await toggle.trigger('click')
      expect(wrapper.text()).not.toContain('שדה 8')
    })
  })

  describe('suggesting what comes next', () => {
    const FOLLOW_UPS = [
      { label: 'לשנות גם את סעיף 4', prompt: 'שנה גם את סעיף 4 לאותו נוסח' },
      { label: 'להפוך את הטלפון לחובה', prompt: 'הפוך את שדה הטלפון לשדה חובה' },
    ]

    async function turnWithFollowUps(extra: Record<string, unknown> = {}) {
      send.mockResolvedValue({
        summary: 'שיניתי את סעיף 3.',
        properties: FORM.properties,
        changes: [],
        followUps: FOLLOW_UPS,
        ...extra,
      })

      const wrapper = mountModal()
      await wrapper.get('[data-testid="ai-chat-prompt"]').setValue('שנה את סעיף 3')
      await wrapper.get('form').trigger('submit')
      await Promise.resolve()
      await wrapper.vm.$nextTick()

      return wrapper
    }

    it('offers them under the reply', async () => {
      const wrapper = await turnWithFollowUps()

      expect(wrapper.text()).toContain('לשנות גם את סעיף 4')
      expect(wrapper.text()).toContain('להפוך את הטלפון לחובה')
    })

    // Every message costs part of a monthly allowance. A chip that sent on
    // click would make the cheapest-looking control on screen the only one
    // that spends money, so it fills the box and leaves the send button - and
    // the decision - exactly where they were.
    it('fills the message box instead of sending', async () => {
      const wrapper = await turnWithFollowUps()
      const callsBefore = send.mock.calls.length

      await wrapper.get('[data-testid^="ai-chat-follow-up-"]').trigger('click')

      expect(send).toHaveBeenCalledTimes(callsBefore)
      expect((wrapper.get('[data-testid="ai-chat-prompt"]').element as HTMLTextAreaElement).value)
        .toBe('שנה גם את סעיף 4 לאותו נוסח')
    })

    // A confirmation is asking for a decision. Offering a different next step
    // beside it is how a confirmation gets clicked through unread.
    it('offers none while a confirmation is waiting', async () => {
      // A page break cannot survive the focused experience, so this switch has
      // something to destroy and therefore has to ask.
      formContent.value = {
        ...JSON.parse(JSON.stringify(FORM)),
        properties: [
          { id: 'field-1', type: 'text', name: 'שם מלא' },
          { id: 'field-3', type: 'nf-page-break', name: 'מעבר עמוד' },
        ],
      }

      const wrapper = await turnWithFollowUps({
        properties: null,
        proposals: [{ action: 'set_presentation_style', style: 'focused' }],
      })

      expect(wrapper.find('[data-testid^="ai-chat-confirmation-"]').exists()).toBe(true)
      expect(wrapper.find('[data-testid^="ai-chat-follow-ups-"]').exists()).toBe(false)
    })

    // `follow_ups` is the field the model omits most often — it has the least
    // bearing on the answer, so it is the first thing dropped. Leaving the space
    // empty means the commonest way this conversation ends is an owner who does
    // not know what to type next, so the chips fall back to standing ideas.
    it('falls back to standing ideas when the turn suggested none', async () => {
      send.mockResolvedValue({ summary: 'הוספתי שדה טלפון.', properties: FORM.properties, changes: [] })

      const wrapper = mountModal()
      await wrapper.get('[data-testid="ai-chat-prompt"]').setValue('הוסיפו שדה טלפון')
      await wrapper.get('form').trigger('submit')
      await Promise.resolve()
      await wrapper.vm.$nextTick()

      expect(wrapper.find('[data-testid^="ai-chat-follow-ups-"]').exists()).toBe(true)
    })

    // The fallback still fills the box rather than sending, so it cannot spend
    // an allowance on one click any more than a model-written chip can.
    it('spends nothing when a fallback chip is chosen', async () => {
      send.mockResolvedValue({ summary: 'הוספתי שדה טלפון.', properties: FORM.properties, changes: [] })

      const wrapper = mountModal()
      await wrapper.get('[data-testid="ai-chat-prompt"]').setValue('הוסיפו שדה טלפון')
      await wrapper.get('form').trigger('submit')
      await Promise.resolve()
      await wrapper.vm.$nextTick()

      const callsBefore = send.mock.calls.length
      await wrapper.get('[data-testid^="ai-chat-follow-up-"]').trigger('click')

      expect(send).toHaveBeenCalledTimes(callsBefore)
      expect((wrapper.get('[data-testid="ai-chat-prompt"]').element as HTMLTextAreaElement).value)
        .not.toBe('')
    })

    // A failed turn needs the same request tried again, not a change of subject.
    it('offers no fallback under a failure', async () => {
      send.mockRejectedValue(new Error('chat_failed'))

      const wrapper = mountModal()
      await wrapper.get('[data-testid="ai-chat-prompt"]').setValue('הוסיפו שדה טלפון')
      await wrapper.get('form').trigger('submit')
      await Promise.resolve()
      await Promise.resolve()
      await wrapper.vm.$nextTick()

      expect(wrapper.find('[data-testid^="ai-chat-follow-ups-"]').exists()).toBe(false)
    })
  })

  describe('coming back to a form', () => {
    const SAVED_FORM = { ...FORM, id: 7 }

    it('keeps nothing for a form that has never been saved', () => {
      // There is no stable identity to file it against, and guessing one would
      // risk showing this conversation inside a different unsaved form.
      const wrapper = mountModal()
      wrapper.unmount()

      expect(localStorage.length).toBe(0)
    })

    it('restores what was said about a saved form', async () => {
      formContent.value = JSON.parse(JSON.stringify(SAVED_FORM))
      send.mockResolvedValue({
        summary: 'הוספתי שדה טלפון.',
        properties: [],
        changes: [{ type: 'added', id: 'field-9', name: 'טלפון', title: 'טלפון' }],
      })

      const first = mountModal()
      await first.get('[data-testid="ai-chat-prompt"]').setValue('הוסיפו שדה טלפון')
      await first.get('form').trigger('submit')
      await Promise.resolve()
      await Promise.resolve()
      await first.vm.$nextTick()
      first.unmount()

      // A fresh mount is what a page reload looks like from here.
      const second = mountModal()
      await second.vm.$nextTick()

      expect(second.text()).toContain('הוסיפו שדה טלפון')
      expect(second.text()).toContain('הוספתי שדה טלפון.')
    })

    // Message ids key both Vue's list rendering and the follow-up chips, so no
    // two messages may share one. Two independent things hold that line: the
    // transcript deserializer drops the stored `id`, and the modal renumbers on
    // restore. Either alone is enough, which is why this fails only when both
    // are removed — a conversation past MAX_PERSISTED_MESSAGES keeps a slice
    // starting partway up the sequence, and the next message sent would then be
    // handed an id a restored message already holds.
    it('gives every restored and new message a distinct identity', async () => {
      formContent.value = JSON.parse(JSON.stringify(SAVED_FORM))

      // A conversation that outgrew the cap: 41 messages were said, the last 40
      // were kept, so the stored ids run 2..41 rather than 1..40.
      const trimmed = Array.from({ length: 40 }, (unused, index) => ({
        id: index + 2,
        role: index % 2 === 0 ? 'user' : 'assistant',
        content: `הודעה ${index + 2}`,
      }))
      localStorage.setItem(`formy:ai-chat:${SAVED_FORM.id}`, JSON.stringify(trimmed))

      send.mockResolvedValue({ summary: 'הוספתי שדה טלפון.', properties: [], changes: [] })

      const wrapper = mountModal()
      await wrapper.vm.$nextTick()
      await wrapper.get('[data-testid="ai-chat-prompt"]').setValue('הוסיפו שדה טלפון')
      await wrapper.get('form').trigger('submit')
      await Promise.resolve()
      await Promise.resolve()
      await wrapper.vm.$nextTick()

      const ids = wrapper.vm.messages.map((message: { id: number }) => message.id)

      expect(ids.length).toBeGreaterThan(40)
      expect(new Set(ids).size).toBe(ids.length)
    })

    it('offers no rollback for a turn it cannot actually undo', async () => {
      // The snapshot is deliberately not persisted, so a restored turn must not
      // present a button that would overwrite the form with a stale copy.
      formContent.value = JSON.parse(JSON.stringify(SAVED_FORM))

      const first = mountModal()
      await first.get('[data-testid="ai-chat-prompt"]').setValue('הוסיפו שדה טלפון')
      await first.get('form').trigger('submit')
      await Promise.resolve()
      await Promise.resolve()
      await first.vm.$nextTick()
      expect(first.find('[data-testid="ai-chat-rollback-2"]').exists()).toBe(true)
      first.unmount()

      const second = mountModal()
      await second.vm.$nextTick()

      expect(second.text()).toContain('הוספתי שדה טלפון.')
      expect(second.findAll('[data-testid^="ai-chat-rollback-"]')).toHaveLength(0)
    })

    it('never restores a confirmation as still answerable', async () => {
      // The payload behind a confirmation is deliberately not persisted, so a
      // restored "pending" card would offer a Confirm button that applies
      // nothing and then reports success. It has to come back resolved — and
      // labelled for the reload, not with the in-session line that claims the
      // form has changed since.
      formContent.value = {
        ...JSON.parse(JSON.stringify(SAVED_FORM)),
        properties: [
          { id: 'field-1', type: 'text', name: 'שם מלא' },
          { id: 'field-3', type: 'nf-page-break', name: 'מעבר עמוד' },
        ],
      }
      send.mockResolvedValue({
        summary: 'אפשר לעבור לרציף, צריך את האישור שלך.',
        properties: null,
        changes: [],
        proposals: [{ action: 'set_presentation_style', style: 'focused' }],
      })

      const first = mountModal()
      await first.get('[data-testid="ai-chat-prompt"]').setValue('עברו לרציף')
      await first.get('form').trigger('submit')
      await Promise.resolve()
      await Promise.resolve()
      await first.vm.$nextTick()
      expect(first.find('[data-testid="ai-chat-confirm-2"]').exists()).toBe(true)
      first.unmount()

      const second = mountModal()
      await second.vm.$nextTick()

      expect(second.findAll('[data-testid^="ai-chat-confirm-"]')).toHaveLength(0)
      expect(second.findAll('[data-testid^="ai-chat-decline-"]')).toHaveLength(0)
      expect(second.text()).toContain('editor.ai_chat.confirm.expired_restored')
    })

    it('keeps each form\'s conversation to itself', async () => {
      formContent.value = { ...JSON.parse(JSON.stringify(FORM)), id: 7 }
      const first = mountModal()
      await first.get('[data-testid="ai-chat-prompt"]').setValue('שאלה על טופס שבע')
      await first.get('form').trigger('submit')
      await Promise.resolve()
      await Promise.resolve()
      await first.vm.$nextTick()
      first.unmount()

      formContent.value = { ...JSON.parse(JSON.stringify(FORM)), id: 8 }
      const second = mountModal()
      await second.vm.$nextTick()

      expect(second.text()).not.toContain('שאלה על טופס שבע')
    })
  })
})

describe('a form copied whole from a file', () => {
  // The customer's report: a long paper form came back as "just the first
  // page". A copy that ran past the plan's field cap was cut or refused, and
  // nothing said so. It now lands whole, and the notice carries the numbers.
  const copied = (count: number) => Array.from({ length: count }, (_, index) => ({
    id: `q${index}`, type: 'text', name: `שאלה ${index + 1}`,
  }))
  const importTurn = (count: number, overrides: Record<string, unknown> = {}) => ({
    summary: `העתקתי מהקובץ ${count} שאלות.`,
    properties: copied(count),
    changes: copied(count).map(field => ({ type: 'added', id: field.id, name: field.name })),
    documentImport: { imported: count, fields: count, limit: 3, over_limit: count > 3, pages_read: 6, pages_total: 6 },
    ...overrides,
  })
  const run = async (wrapper: ReturnType<typeof mountModal>) => {
    await wrapper.get('[data-testid="ai-chat-prompt"]').setValue('תעתיקו את הטופס מהקובץ')
    await wrapper.get('form').trigger('submit')
    await Promise.resolve()
    await Promise.resolve()
    await wrapper.vm.$nextTick()
  }

  beforeEach(() => {
    useState<Record<string, unknown>>('featureFlags', () => ({})).value = { billing: { enabled: true } }
    workspace.value = { id: 7, plan_tier: 'free', features: { ai_generation: true }, limits: { fields_per_form: 3 } } as never
    store.applyAiChatProperties.mockImplementation((properties) => {
      formContent.value.properties = JSON.parse(JSON.stringify(properties))
      return FORM.properties
    })
  })

  afterEach(() => {
    useState<Record<string, unknown>>('featureFlags', () => ({})).value = {}
  })

  it('lands every copied question past the cap, and says by how much with the live count', async () => {
    send.mockResolvedValue(importTurn(5))
    const wrapper = mountModal()
    await run(wrapper)

    expect(store.applyAiChatProperties).toHaveBeenCalledWith(copied(5), workspace.value, { allowFieldOverage: true })
    expect(wrapper.get('[data-testid="ai-chat-import-receipt"]').text())
      .toContain('editor.ai_chat.import.receipt:{"count":5}')
    expect(wrapper.get('[data-testid="ai-chat-import-receipt"]').text())
      .toContain('editor.ai_chat.import.pages:{"read":6,"total":6}')
    const notice = wrapper.get('[data-testid="ai-chat-import-over-limit"]')
    expect(notice.text()).toContain('editor.ai_chat.import.over_limit_title:{"fields":5,"limit":3}')
    expect(notice.text()).toContain('editor.ai_chat.import.over_limit_body:{"excess":2}')

    await wrapper.get('[data-testid="ai-chat-import-upgrade"]').trigger('click')
    expect(openPlanLimitUpgrade).toHaveBeenCalledWith(expect.objectContaining({
      code: 'fields_per_form', current: 5, limit: 3, context: { workspace_id: 7 },
    }))

    // Counted from the form, not the reply: two fewer questions and it fits.
    formContent.value.properties = copied(3)
    await wrapper.vm.$nextTick()
    expect(wrapper.find('[data-testid="ai-chat-import-over-limit"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="ai-chat-import-receipt"]').exists()).toBe(true)
  })

  it('keeps the notice for the form as it is, after the owner has removed some of the questions', async () => {
    send.mockResolvedValue(importTurn(6))
    const wrapper = mountModal()
    await run(wrapper)

    formContent.value.properties = copied(4)
    await wrapper.vm.$nextTick()
    expect(wrapper.get('[data-testid="ai-chat-import-over-limit"]').text())
      .toContain('editor.ai_chat.import.over_limit_body:{"excess":1}')
  })

  it('takes the notice and the receipt away with an undone copy', async () => {
    send.mockResolvedValue(importTurn(5))
    store.restoreFormSnapshot.mockImplementation(() => {
      formContent.value.properties = JSON.parse(JSON.stringify(FORM.properties))
      return true
    })
    const wrapper = mountModal()
    await run(wrapper)

    await wrapper.get('[data-testid="ai-chat-rollback-2"]').trigger('click')
    await wrapper.vm.$nextTick()
    expect(wrapper.find('[data-testid="ai-chat-import-2"]').exists()).toBe(false)
  })

  it('still holds an ordinary turn to the cap', async () => {
    send.mockResolvedValue({
      summary: 'הוספתי חמש שאלות.',
      properties: copied(5),
      changes: copied(5).map(field => ({ type: 'added', id: field.id, name: field.name })),
    })
    store.applyAiChatProperties.mockReturnValue(false)
    const wrapper = mountModal()
    await run(wrapper)

    expect(store.applyAiChatProperties).toHaveBeenCalledWith(copied(5), workspace.value, { allowFieldOverage: false })
    expect(wrapper.find('[data-testid="ai-chat-import-over-limit"]').exists()).toBe(false)
  })

  it('does not count layout alone as a copied form', async () => {
    send.mockResolvedValue(importTurn(0, {
      properties: [...FORM.properties, { id: 'h1', type: 'nf-text', name: 'כותרת' }],
      changes: [{ type: 'added', id: 'h1', name: 'כותרת' }],
      documentImport: { imported: 0, fields: 2, limit: 3, over_limit: false, pages_read: 1, pages_total: 1 },
    }))
    const wrapper = mountModal()
    await run(wrapper)

    expect(store.applyAiChatProperties).toHaveBeenCalledWith(expect.any(Array), workspace.value, { allowFieldOverage: false })
    expect(wrapper.find('[data-testid="ai-chat-import-2"]').exists()).toBe(false)
  })
})

describe('renaming the form', () => {
  /**
   * Owners ask for this constantly. Until the assistant could actually do it,
   * the honest answer was "that lives in the form settings" — and the
   * dishonest one, which is what tended to happen, was to say it was done.
   *
   * Applied outright rather than proposed: it destroys nothing and rides in
   * the same undo step as the turn's block edits.
   */
  it('puts the new name on the form', async () => {
    send.mockResolvedValue({
      summary: 'שיניתי את שם הטופס.',
      properties: null,
      changes: [{ type: 'renamed', name: 'אישור התקשרות' }],
      form_title: 'אישור התקשרות',
    })

    const wrapper = mountModal()
    await wrapper.get('[data-testid="ai-chat-prompt"]').setValue('שנה את שם הטופס לאישור התקשרות')
    await wrapper.get('form').trigger('submit')
    await Promise.resolve()
    await Promise.resolve()
    await wrapper.vm.$nextTick()

    expect(formContent.value.title).toBe('אישור התקשרות')
    expect(wrapper.text()).toContain('editor.ai_chat.changes.renamed')
  })

  it('offers the rename back as an undo step', async () => {
    // A rename with no block edits still has to be reversible; before the
    // snapshot carried the title there was nothing to put back.
    send.mockResolvedValue({
      summary: 'שיניתי את שם הטופס.',
      properties: null,
      changes: [{ type: 'renamed', name: 'שם חדש' }],
      form_title: 'שם חדש',
    })

    const wrapper = mountModal()
    await wrapper.get('[data-testid="ai-chat-prompt"]').setValue('שנה שם')
    await wrapper.get('form').trigger('submit')
    await Promise.resolve()
    await Promise.resolve()
    await wrapper.vm.$nextTick()

    expect(store.captureFormSnapshot).toHaveBeenCalled()
  })

  it('leaves the name alone when a turn does not rename', async () => {
    const before = formContent.value.title

    send.mockResolvedValue({
      summary: 'הוספתי שדה.',
      properties: [{ id: 'field-1', type: 'text', name: 'שם מלא' }],
      changes: [{ type: 'added', name: 'טלפון', id: 'field-3' }],
      form_title: null,
    })

    const wrapper = mountModal()
    await wrapper.get('[data-testid="ai-chat-prompt"]').setValue('הוסף שדה טלפון')
    await wrapper.get('form').trigger('submit')
    await Promise.resolve()
    await Promise.resolve()
    await wrapper.vm.$nextTick()

    expect(formContent.value.title).toBe(before)
  })
})

describe('what the first screen offers', () => {
  /**
   * The incident this feature was rebuilt around was a form owner asking where
   * a field ID lives, four times, in a chat that only ever offered to edit his
   * form. The assistant could have answered him. Nothing on the screen said so.
   *
   * A chip is the cheapest possible fix, so it is worth a test: if it is ever
   * dropped in a refactor, the capability goes silent again the same way.
   */
  it('offers a product question, not only edits, before the first message', () => {
    const wrapper = mountModal()

    expect(wrapper.find('[data-testid="ai-chat-idea-how_to"]').exists()).toBe(true)
  })

  it('loads the product question into the composer when it is chosen', async () => {
    const wrapper = mountModal()
    await wrapper.get('[data-testid="ai-chat-idea-how_to"]').trigger('click')

    expect(wrapper.get('[data-testid="ai-chat-prompt"]').element.value)
      .toBe('editor.ai_chat.ideas.how_to.prompt')
  })
})

describe('AiFormChatModal — the way out', () => {
  it('offers support once a conversation has started, not before', async () => {
    // An assistant that answers confidently and wrongly leaves an author with
    // nowhere to go. On the empty state the idea chips are the guidance; the
    // escape hatch belongs where someone has already tried and not got there.
    const wrapper = mountModal()
    expect(wrapper.find('[data-testid="ai-chat-support"]').exists()).toBe(false)

    send.mockResolvedValue({ summary: 'לא הצלחתי.', properties: null, changes: [], proposals: [] })
    await wrapper.get('[data-testid="ai-chat-prompt"]').setValue('איך ממלאים שדה מראש')
    await wrapper.get('form').trigger('submit')
    await wrapper.vm.$nextTick()

    expect(wrapper.find('[data-testid="ai-chat-support"]').exists()).toBe(true)
  })

  it('carries the form into the mail so nobody has to explain which one', async () => {
    // Support's first two questions are "which form" and "what were you trying
    // to do", and the author who needs support is least able to answer them.
    send.mockResolvedValue({ summary: 'לא הצלחתי.', properties: null, changes: [], proposals: [] })
    const wrapper = mountModal()
    await wrapper.get('[data-testid="ai-chat-prompt"]').setValue('שאלה')
    await wrapper.get('form').trigger('submit')
    await wrapper.vm.$nextTick()

    const href = wrapper.get('[data-testid="ai-chat-support"]').attributes('href')
    expect(href).toContain('mailto:support@formy.co.il')
    expect(decodeURIComponent(href)).toContain(FORM.title)
    // A placeholder that survived into the mail would be worse than no mail.
    expect(decodeURIComponent(href)).not.toContain('{form}')
  })

  it('is reachable by keyboard and says enough on its own', async () => {
    // A screen reader reads the link text and nothing else, so "כתבו לתמיכה"
    // has to make sense with no surrounding sentence. And an author who does
    // not use a mouse has to be able to get to it at all.
    send.mockResolvedValue({ summary: 'לא הצלחתי.', properties: null, changes: [], proposals: [] })
    const wrapper = mountModal()
    await wrapper.get('[data-testid="ai-chat-prompt"]').setValue('שאלה')
    await wrapper.get('form').trigger('submit')
    await wrapper.vm.$nextTick()

    const link = wrapper.get('[data-testid="ai-chat-support"]')
    expect(link.element.tagName).toBe('A')
    expect(link.text().trim().length).toBeGreaterThan(8)
    // Focus has to be *seen*, not merely received. The file's convention is a
    // brand ring; an anchor styled only on :hover strands a keyboard user.
    expect(link.classes().join(' ')).toContain('focus-visible:ring-2')
  })

  it('never renders readable text in the non-text tone', () => {
    // `css/tokens.css` is explicit: ink-400 is for borders, disabled states and
    // decorative icons at 2.7:1 on white, and "ink-500+ for any text a user
    // must read". The footer row broke that at 11px while carrying the keyboard
    // hint, the "@" hint, the way out to support and the remaining allowance —
    // the last two wanted most by whoever is already having a bad time.
    const wrapper = mountModal()

    const offenders = wrapper.findAll('.text-ink-400')
      .filter(el => el.element.getAttribute('aria-hidden') !== 'true')
      .filter(el => (el.text() || '').trim().length > 0)
      .map(el => `<${el.element.tagName.toLowerCase()}> ${el.text().trim().slice(0, 40)}`)

    expect(offenders).toEqual([])
  })

  it('keeps the mail short enough that no client eats the link', async () => {
    // A title may be 255 characters and Hebrew percent-encodes to nine each, so
    // a maximal one produced a 3,600 character mailto — past the ~2,000 where
    // Outlook truncates. What it drops is the tail, and the tail is the link:
    // the one thing support cannot reconstruct from the rest.
    const shouted = 'א'.repeat(255)
    send.mockResolvedValue({ summary: 'לא הצלחתי.', properties: null, changes: [], proposals: [] })
    formContent.value = { ...JSON.parse(JSON.stringify(FORM)), title: shouted }
    const wrapper = mountModal()
    await wrapper.get('[data-testid="ai-chat-prompt"]').setValue('שאלה')
    await wrapper.get('form').trigger('submit')
    await wrapper.vm.$nextTick()

    const decoded = decodeURIComponent(wrapper.get('[data-testid="ai-chat-support"]').attributes('href'))

    // The title arrives cut short but still recognisable, and the link — the
    // reason for cutting it — is still there beside it.
    expect(decoded).toContain(`${'א'.repeat(79)}…`)
    expect(decoded).not.toContain('א'.repeat(81))
    expect(decoded).toContain('"url"')

    // `t()` is stubbed in this suite, and its output is shorter than the real
    // Hebrew it stands in for, so asserting on the mounted href would flatter
    // the result. Measure the shipped strings instead.
    const chat = (he as Record<string, any>).editor.ai_chat
    const fill = (s: string) => s.replace('{form}', `${'א'.repeat(79)}…`)
      .replace('{url}', `https://formy.co.il/forms/${'x'.repeat(80)}/edit`)
    const real = `mailto:support@formy.co.il?subject=${encodeURIComponent(fill(chat.support_subject))}`
      + `&body=${encodeURIComponent(fill(chat.support_body))}`

    expect(real.length).toBeLessThan(2000)
  })

  it('survives the allowance running out, when upgrading is the only other offer', async () => {
    // Exhaustion replaces the composer with an upgrade panel. Someone whose
    // whole allowance went on turns that did not get them what they wanted
    // should be able to ask a person before being asked to pay more — so the
    // link shows here even with nothing in the transcript.
    usage.value = { used: 30, limit: 30, remaining: 0, target_plan: 'basic' }
    const wrapper = mountModal()
    await wrapper.vm.$nextTick()

    expect(wrapper.find('[data-testid="ai-chat-prompt"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="ai-chat-exhausted"]').exists()).toBe(true)
    expect(wrapper.get('[data-testid="ai-chat-support"]').attributes('href'))
      .toContain('mailto:support@formy.co.il')
  })
})

describe('a personal prefilled link the assistant prepared', () => {
  let wrapper: ReturnType<typeof mountModal> | null = null
  const linkUrl = 'https://formy.co.il/forms/intake?package=%D7%97%D7%91%D7%99%D7%9C%D7%94+2&price=13000'
  const execution = (status: string, counts = { applied: 1, no_change: 0, rejected: 0 }) => ({
    contract_version: 1, status, counts, reason_codes: [], persistence: 'not_observed', validation: 'passed',
  })
  const prefillLink = (locked = false) => ({
    recipient: 'דנה כהן',
    url: linkUrl,
    fields: [
      { id: 'package', name: 'חבילה', type: 'select', value: 'חבילה 2', locked },
      { id: 'price', name: 'מחיר', type: 'number', value: '13000', locked },
    ],
  })
  const respond = (result: Record<string, unknown>) => {
    apiGet.mockResolvedValue({ ai_form_completion: { status: 'completed', result: JSON.stringify({
      answer: null, properties: null, form_title: null, changes: [], outcomes: [], limitations: [],
      proposals: [], follow_ups: [], ...result,
    }) } })
  }
  const sendRequest = async (message = 'תכין לי קישור לדנה כהן עם חבילה 2 ומחיר 13,000') => {
    wrapper = mountModal()
    await wrapper.get('[data-testid="ai-chat-prompt"]').setValue(message)
    await wrapper.get('form').trigger('submit')
    await vi.advanceTimersByTimeAsync(2500)
    await wrapper.vm.$nextTick()
  }
  let writeText: ReturnType<typeof vi.fn>

  beforeEach(() => {
    useRealChat = true
    messageLocale = 'he'
    vi.useFakeTimers()
    apiChat.mockResolvedValue({ ai_form_completion_id: 316 })
    store.applyAiChatProperties.mockImplementation((properties) => {
      formContent.value.properties = JSON.parse(JSON.stringify(properties))
    })
    store.captureFormSnapshot.mockImplementation(() => JSON.parse(JSON.stringify(formContent.value)))
    store.restoreFormSnapshot.mockImplementation((snapshot) => {
      Object.assign(formContent.value, JSON.parse(JSON.stringify(snapshot)))
      return true
    })
    writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
  })

  afterEach(() => {
    wrapper?.unmount()
    wrapper = null
    vi.useRealTimers()
  })

  it('hands over the link to copy, says nothing was sent, and leaves the form alone', async () => {
    const before = JSON.parse(JSON.stringify(formContent.value))
    respond({
      summary: 'הוכן קישור אישי עבור דנה כהן.',
      outcomes: [{ operation_index: 0, action: 'prefill_link', ref: null, status: 'applied', reason: null, id: null, name: 'דנה כהן', changed_keys: [] }],
      execution: execution('link_ready'),
      prefill_links: [prefillLink()],
      prefill_notices: [{ code: 'values_visible' }],
    })

    await sendRequest()

    const card = wrapper!.get('[data-testid="ai-chat-prefill-link"]')
    expect(card.get('[data-testid="ai-chat-prefill-link-recipient"]').text()).toBe('הקישור של {recipient}')
    expect(card.text()).toContain(he.editor.ai_chat.prefill_links.send_yourself)
    expect(card.findAll('[data-testid="ai-chat-prefill-link-field"]').map(row => [row.get('dt').text(), row.get('dd').text()]))
      .toEqual([['חבילה:', 'חבילה 2'], ['מחיר:', '13000']])
    expect(card.get('[data-testid="ai-chat-prefill-link-url"]').text()).toBe(linkUrl)
    expect(card.get('[data-testid="ai-chat-prefill-link-url"]').attributes('dir')).toBe('ltr')
    expect(card.find('[data-testid="ai-chat-prefill-link-locked"]').exists()).toBe(false)
    expect(wrapper!.get('[data-testid="ai-chat-prefill-notice-values_visible"]').text())
      .toBe(he.editor.ai_chat.prefill_links.notices.values_visible)
    expect(wrapper!.find('[data-testid="ai-chat-limitations"]').exists()).toBe(false)
    // Nothing reached the form: a link is handed over, not applied.
    expect(store.applyAiChatProperties).not.toHaveBeenCalled()
    expect(formContent.value).toEqual(before)
    expect(logEvent).toHaveBeenCalledWith('ai_chat_turn_finished', expect.objectContaining({ prefill_links: 1 }))
  })

  it('copies exactly the link and confirms only once it is on the clipboard', async () => {
    respond({
      summary: 'הוכן קישור אישי.', execution: execution('link_ready'),
      prefill_links: [prefillLink()], prefill_notices: [{ code: 'values_visible' }],
    })
    await sendRequest()

    await wrapper!.get('[data-testid="ai-chat-prefill-link-copy"]').trigger('click')
    await vi.advanceTimersByTimeAsync(0)

    expect(writeText).toHaveBeenCalledWith(linkUrl)
    expect(wrapper!.get('[data-testid="ai-chat-prefill-link-copy"]').text()).toContain(he.editor.ai_chat.prefill_links.copied)
    expect(logEvent).toHaveBeenCalledWith('ai_chat_prefill_link_copied', { links: 1 })
    // The address itself never goes to analytics.
    expect(JSON.stringify(logEvent.mock.calls)).not.toContain('formy.co.il/forms/intake')
  })

  it('says so, and selects the address, when the browser refuses to copy', async () => {
    writeText.mockRejectedValue(new Error('denied'))
    const execCommand = vi.fn().mockReturnValue(false)
    Object.defineProperty(document, 'execCommand', { value: execCommand, configurable: true })
    respond({ summary: 'הוכן קישור אישי.', execution: execution('link_ready'), prefill_links: [prefillLink()] })
    await sendRequest()

    await wrapper!.get('[data-testid="ai-chat-prefill-link-copy"]').trigger('click')
    await vi.advanceTimersByTimeAsync(0)

    expect(wrapper!.get('[data-testid="ai-chat-prefill-link-copy-failed"]').text()).toBe(he.editor.ai_chat.prefill_links.copy_failed)
    expect(wrapper!.get('[data-testid="ai-chat-prefill-link-copy"]').text()).not.toContain(he.editor.ai_chat.prefill_links.copied)
    // Selected and focused, so one keyboard copy takes it.
    expect(document.activeElement).toBe(wrapper!.get('[data-testid="ai-chat-prefill-link-url"]').element)
    expect(window.getSelection()?.rangeCount).toBe(1)
    expect(logEvent).not.toHaveBeenCalledWith('ai_chat_prefill_link_copied', expect.anything())
  })

  it('applies the lock it was asked for, shows it on the card, and takes it back on undo', async () => {
    const locked = FORM.properties.map(field => (field.id === 'field-1' ? { ...field, disabled: true } : field))
    respond({
      summary: 'השינויים המפורטים מוכנים לעורך.',
      properties: locked,
      changes: [{ type: 'updated', id: 'field-1', name: 'שם מלא' }],
      outcomes: [
        { operation_index: 0, action: 'update', ref: 'b1', status: 'applied', reason: null, id: 'field-1', name: 'שם מלא', changed_keys: ['disabled'] },
        { operation_index: 0, action: 'prefill_link', ref: null, status: 'applied', reason: null, id: null, name: 'דנה כהן', changed_keys: [] },
      ],
      execution: execution('changed', { applied: 2, no_change: 0, rejected: 0 }),
      prefill_links: [prefillLink(true)],
      prefill_notices: [
        { code: 'values_visible' },
        { code: 'lock_after_save_required', fields: ['שם מלא'] },
        { code: 'lock_not_tamper_proof_no_flow' },
      ],
    })
    await sendRequest()

    expect(store.applyAiChatProperties).toHaveBeenCalledWith(locked, expect.anything(), expect.anything())
    expect(wrapper!.findAll('[data-testid="ai-chat-prefill-link-locked"]')).toHaveLength(2)
    // The one that can cost the owner a client is not small print.
    expect(wrapper!.get('[data-testid="ai-chat-prefill-notice-lock_after_save_required"]').html()).toContain('text-amber-800')
    expect(wrapper!.get('[data-testid="ai-chat-prefill-notice-lock_after_save_required"]').text())
      .toBe(he.editor.ai_chat.prefill_links.notices.lock_after_save_required)

    const assistant = wrapper!.vm.messages.find((message: { role: string }) => message.role === 'assistant')
    await wrapper!.get(`[data-testid="ai-chat-rollback-${assistant.id}"]`).trigger('click')
    await wrapper!.vm.$nextTick()

    expect(wrapper!.find('[data-testid="ai-chat-prefill-link"]').exists()).toBe(true)
    expect(wrapper!.findAll('[data-testid="ai-chat-prefill-link-locked"]')).toHaveLength(0)
    expect(wrapper!.find('[data-testid="ai-chat-prefill-notice-lock_after_save_required"]').exists()).toBe(false)
    expect(wrapper!.find('[data-testid="ai-chat-prefill-notice-lock_not_tamper_proof_no_flow"]').exists()).toBe(false)
    expect(wrapper!.find('[data-testid="ai-chat-prefill-notice-values_visible"]').exists()).toBe(true)
  })

  it('says exactly why a link was not built, with the options that would work', async () => {
    respond({
      summary: 'לא הוכנו שינויים.',
      outcomes: [{
        operation_index: 0, action: 'prefill_link', ref: 'b2', status: 'rejected', reason: 'link_invalid_option',
        id: 'package', name: 'יוסי לוי', changed_keys: [], field: 'חבילה', value: 'חבילה 5',
        options: ['חבילה 1', 'חבילה 2', 'חבילה 3'],
      }],
      execution: { ...execution('blocked', { applied: 0, no_change: 0, rejected: 1 }), reason_codes: ['link_invalid_option'] },
      prefill_links: [],
    })
    await sendRequest('תכין קישור ליוסי לוי עם חבילה 5')

    expect(wrapper!.find('[data-testid="ai-chat-prefill-link"]').exists()).toBe(false)
    expect(wrapper!.get('[data-testid="ai-chat-limitations"]').text())
      .toContain(he.editor.ai_chat.prefill_links.reasons.link_invalid_option)
  })

  const sendWhileEditing = async () => {
    wrapper = mountModal()
    await wrapper.get('[data-testid="ai-chat-prompt"]').setValue('תכין לי קישור לדנה כהן עם חבילה 2 ומחיר 13,000')
    await wrapper.get('form').trigger('submit')
    // The owner keeps working while the turn runs.
    formContent.value.title = 'שם שהשתנה בינתיים'
    await vi.advanceTimersByTimeAsync(2500)
    await wrapper.vm.$nextTick()
  }

  it('still hands over a link when the form moved on, since it has nothing to apply', async () => {
    respond({
      summary: 'הוכן קישור אישי.', execution: execution('link_ready'),
      prefill_links: [prefillLink()], prefill_notices: [{ code: 'values_visible' }],
    })
    await sendWhileEditing()

    expect(wrapper!.find('[data-testid="ai-chat-prefill-link"]').exists()).toBe(true)
    const prompt = wrapper!.get('[data-testid="ai-chat-prompt"]').element as HTMLTextAreaElement
    expect(prompt.value).toBe('')
    expect(wrapper!.vm.messages.at(-1).applicationStatus).not.toBe('stale')
  })

  it('keeps a paid-for link on a stale turn, without the lock that was not applied', async () => {
    respond({
      summary: 'השינויים המפורטים מוכנים לעורך.',
      properties: FORM.properties.map(field => ({ ...field, disabled: true })),
      changes: [{ type: 'updated', id: 'field-1', name: 'שם מלא' }],
      execution: execution('changed'),
      prefill_links: [prefillLink(true)],
      prefill_notices: [{ code: 'values_visible' }, { code: 'lock_after_save_required', fields: ['שם מלא'] }],
    })
    await sendWhileEditing()

    expect(wrapper!.vm.messages.at(-1).applicationStatus).toBe('stale')
    expect(store.applyAiChatProperties).not.toHaveBeenCalled()
    expect(wrapper!.find('[data-testid="ai-chat-prefill-link"]').exists()).toBe(true)
    expect(wrapper!.findAll('[data-testid="ai-chat-prefill-link-locked"]')).toHaveLength(0)
    expect(wrapper!.find('[data-testid="ai-chat-prefill-notice-lock_after_save_required"]').exists()).toBe(false)
    expect(wrapper!.find('[data-testid="ai-chat-prefill-notice-values_visible"]').exists()).toBe(true)
  })

  it('never offers something that is not a web address as a link to open', async () => {
    respond({
      summary: 'הוכן קישור אישי.', execution: execution('link_ready'),
      prefill_links: [{ ...prefillLink(), url: 'javascript:alert(document.cookie)' }],
    })
    await sendRequest()

    expect(wrapper!.find('[data-testid="ai-chat-prefill-link"]').exists()).toBe(false)
  })

  it('brings a link back after a reload, marked as from an earlier conversation', async () => {
    formContent.value.id = 77
    respond({
      summary: 'הוכן קישור אישי.', execution: execution('link_ready'),
      prefill_links: [prefillLink()], prefill_notices: [{ code: 'values_visible' }],
    })
    await sendRequest()
    wrapper!.unmount()

    wrapper = mountModal()
    await wrapper.vm.$nextTick()

    expect(wrapper.get('[data-testid="ai-chat-prefill-link-url"]').text()).toBe(linkUrl)
    expect(wrapper.text()).toContain(he.editor.ai_chat.prefill_links.restored)
  })
})

describe('a signing round the assistant prepared', () => {
  let wrapper: ReturnType<typeof mountModal> | null = null
  const execution = (status: string, counts = { applied: 0, no_change: 0, rejected: 0 }) => ({
    contract_version: 1, status, counts, reason_codes: [], persistence: 'not_observed', validation: 'passed',
  })
  const savedStep = {
    id: 11, routing_order: 1, action: 'approve', assignment_mode: 'fixed', assigned_email: 'manager@example.com',
    assigned_name: 'דנה', assigned_field_id: null, assigned_locale: null, delivery_channel: 'email',
    assigned_phone: null, assigned_phone_field_id: null, label: null, can_request_changes: true,
    require_identity_verification: true, reminder_after_hours: 24, expires_after_hours: null,
  }
  const proposal = () => ({
    action: 'set_signing_round',
    form_id: 77,
    basis: { revision: 4, enabled: true, notify_respondent: true, start_conditions: null, steps: [savedStep] },
    enabled: true,
    notify_respondent: true,
    start_conditions: null,
    steps: [
      { ...savedStep, display: { action: 'approve', label: null, name: 'דנה', email: 'manager@example.com', field: null, me: false, respondent: false } },
      {
        id: null, routing_order: 2, action: 'sign', assignment_mode: 'fixed', assigned_email: 'owner@example.com',
        assigned_name: null, assigned_field_id: null, assigned_locale: null, delivery_channel: 'email',
        assigned_phone: null, assigned_phone_field_id: null, label: null, can_request_changes: true,
        require_identity_verification: false, reminder_after_hours: null, expires_after_hours: null,
        display: { action: 'sign', label: null, name: null, email: 'owner@example.com', field: null, me: true, respondent: false },
      },
    ],
    removed: [{ action: 'cc', label: null, name: null, email: 'old@example.com', field: null, me: false, respondent: false }],
    metered: true,
  })
  const current = (overrides = {}) => ({
    definition_revision: 6, etag: '"form-77-v6"', signing_flow_enabled: true, notify_respondent: true,
    start_conditions: null, max_steps: 5, steps: [{ ...savedStep }], ...overrides,
  })
  const respond = (result: Record<string, unknown>) => {
    apiGet.mockResolvedValue({ ai_form_completion: { status: 'completed', result: JSON.stringify({
      answer: null, properties: null, form_title: null, changes: [], outcomes: [], limitations: [],
      proposals: [], follow_ups: [], ...result,
    }) } })
  }
  const sendRequest = async (message = 'אחרי שהמנהלת מאשרת, גם אני חותם') => {
    wrapper = mountModal()
    await wrapper.get('[data-testid="ai-chat-prompt"]').setValue(message)
    await wrapper.get('form').trigger('submit')
    await vi.advanceTimersByTimeAsync(2500)
    await wrapper.vm.$nextTick()
  }
  const proposed = () => respond({
    summary: 'השינוי המוצע ממתין לאישור שלכם.',
    execution: execution('pending_confirmation'),
    proposals: [proposal()],
    follow_ups: [{ label: 'להוסיף עוד מאשר', prompt: 'תוסיף עוד מאשר' }],
  })

  beforeEach(() => {
    useRealChat = true
    messageLocale = 'he'
    vi.useFakeTimers()
    apiChat.mockResolvedValue({ ai_form_completion_id: 318 })
    formContent.value = { ...JSON.parse(JSON.stringify(FORM)), id: 77, definition_revision: 6, etag: '"form-77-v6"', signing_flow_enabled: true, signing_flow_settings: { notify_respondent: true } }
  })

  afterEach(() => {
    wrapper?.unmount()
    wrapper = null
    vi.useRealTimers()
  })

  it('shows who the round goes to, in order, and saves nothing until the owner says yes', async () => {
    const before = JSON.parse(JSON.stringify(formContent.value))
    proposed()

    await sendRequest()

    const card = wrapper!.get('[data-testid="ai-chat-signing-round"]')
    expect(card.get('[data-testid="ai-chat-signing-round-title"]').text()).toBe(he.editor.ai_chat.signing_round.title)
    const steps = card.findAll('[data-testid="ai-chat-signing-round-step"]').map(row => row.text())
    expect(steps[0]).toContain(he.editor.signing.action_approve)
    expect(steps[1]).toContain(he.editor.signing.action_sign)
    expect(card.text()).toContain(he.editor.signing.respondent)
    expect(card.get('[data-testid="ai-chat-signing-round-removed"]').text()).toContain('old@example.com')
    expect(card.get('[data-testid="ai-chat-signing-round-cost"]').text()).toBe(he.editor.signing.cost_per_submission)
    // Asking, not done: no save, no form change, no suggestion competing with the question.
    expect(signingUpdate).not.toHaveBeenCalled()
    expect(signingGet).not.toHaveBeenCalled()
    expect(formContent.value).toEqual(before)
    expect(wrapper!.find('[data-testid^="ai-chat-follow-ups-"]').exists()).toBe(false)
    expect(wrapper!.vm.messages.at(-1).applicationStatus).toBe('pending_confirmation')
    expect(wrapper!.text()).toContain(he.editor.ai_chat.outcomes.pending_confirmation)
  })

  it('saves exactly the proposed round through the builder\'s endpoint once confirmed', async () => {
    proposed()
    signingGet.mockResolvedValue(current())
    signingUpdate.mockResolvedValue(current({ definition_revision: 7, etag: '"form-77-v7"' }))
    await sendRequest()

    await wrapper!.get('[data-testid="ai-chat-signing-round-confirm"]').trigger('click')
    await vi.advanceTimersByTimeAsync(0)
    await wrapper!.vm.$nextTick()

    expect(signingGet).toHaveBeenCalledWith(77)
    expect(signingUpdate).toHaveBeenCalledTimes(1)
    const [formId, payload] = signingUpdate.mock.calls[0]
    expect(formId).toBe(77)
    expect(payload.expected_revision).toBe(6)
    expect(payload.signing_flow_enabled).toBe(true)
    expect(payload.steps.map((step: { action: string }) => step.action)).toEqual(['approve', 'sign'])
    expect(payload.steps[0]).toMatchObject({ id: 11, require_identity_verification: true, reminder_after_hours: 24 })
    expect(Object.hasOwn(payload.steps[1], 'id')).toBe(false)
    expect(wrapper!.get('[data-testid="ai-chat-signing-round-status"]').text()).toBe(he.editor.ai_chat.signing_round.applied)
    // The editor takes the round's revision, so its next save is not a conflict.
    expect(formContent.value.definition_revision).toBe(7)
    expect(wrapper!.text()).toContain(he.editor.ai_chat.outcomes.signing_saved)
    expect(logEvent).toHaveBeenCalledWith('ai_chat_signing_round_saved', { steps: 2, enabled: true })
  })

  it('writes nothing over a round that changed since it was proposed', async () => {
    proposed()
    signingGet.mockResolvedValue(current({ steps: [{ ...savedStep, assigned_email: 'someone-else@example.com' }] }))
    await sendRequest()

    await wrapper!.get('[data-testid="ai-chat-signing-round-confirm"]').trigger('click')
    await vi.advanceTimersByTimeAsync(0)
    await wrapper!.vm.$nextTick()

    expect(signingUpdate).not.toHaveBeenCalled()
    expect(wrapper!.get('[data-testid="ai-chat-signing-round-status"]').text()).toBe(he.editor.ai_chat.signing_round.expired)
  })

  it('keeps the question open with the builder\'s reason when the save is refused', async () => {
    proposed()
    signingGet.mockResolvedValue(current())
    signingUpdate.mockRejectedValue({ status: 422, data: { errors: { 'steps.1.assigned_email': ['כתובת לא תקינה'] } } })
    await sendRequest()

    await wrapper!.get('[data-testid="ai-chat-signing-round-confirm"]').trigger('click')
    await vi.advanceTimersByTimeAsync(0)
    await wrapper!.vm.$nextTick()

    expect(wrapper!.get('[data-testid="ai-chat-signing-round-error"]').text()).toBe('כתובת לא תקינה')
    expect(wrapper!.find('[data-testid="ai-chat-signing-round-confirm"]').exists()).toBe(true)
    expect(formContent.value.definition_revision).toBe(6)
  })

  it('declines without touching anything, and the next turn is told so', async () => {
    proposed()
    await sendRequest()

    await wrapper!.get('[data-testid="ai-chat-signing-round-decline"]').trigger('click')
    await wrapper!.vm.$nextTick()

    expect(signingGet).not.toHaveBeenCalled()
    expect(signingUpdate).not.toHaveBeenCalled()
    expect(wrapper!.get('[data-testid="ai-chat-signing-round-status"]').text()).toBe(he.editor.ai_chat.confirm.declined)
    expect(logEvent).toHaveBeenCalledWith('ai_chat_signing_round_declined', { steps: 2 })

    respond({ summary: 'בסדר.', execution: execution('answer'), answer: null })
    await wrapper!.get('[data-testid="ai-chat-prompt"]').setValue('אז מה כן אפשר?')
    await wrapper!.get('form').trigger('submit')
    await vi.advanceTimersByTimeAsync(2500)

    const history = apiChat.mock.calls.at(-1)?.[0]?.history ?? apiChat.mock.calls.at(-1)?.[1]?.history
    expect(JSON.stringify(history)).toContain('the owner declined it; the round did not change')
  })

  it('withdraws an unanswered round once the conversation moves on', async () => {
    proposed()
    await sendRequest()

    respond({ summary: 'בסדר.', execution: execution('answer') })
    await wrapper!.get('[data-testid="ai-chat-prompt"]').setValue('בעצם, עוד לא')
    await wrapper!.get('form').trigger('submit')
    await vi.advanceTimersByTimeAsync(2500)
    await wrapper!.vm.$nextTick()

    const round = wrapper!.vm.messages.find((message: { signingRound?: unknown }) => message.signingRound)?.signingRound
    expect(round.status).toBe('expired')
    expect(wrapper!.find('[data-testid="ai-chat-signing-round-confirm"]').exists()).toBe(false)
  })

  it('says exactly why a round was refused', async () => {
    respond({
      summary: 'לא הוכנו שינויים.',
      outcomes: [{
        operation_index: 0, action: 'set_signing_round', ref: null, status: 'rejected', reason: 'unvouched_recipient',
        id: null, name: '', changed_keys: [], value: 'ohad@example.com',
      }],
      execution: { ...execution('blocked', { applied: 0, no_change: 0, rejected: 1 }), reason_codes: ['unvouched_recipient'] },
    })
    await sendRequest('תוסיף את אוהד מהמשרד לאישור')

    expect(wrapper!.find('[data-testid="ai-chat-signing-round"]').exists()).toBe(false)
    expect(wrapper!.get('[data-testid="ai-chat-limitations"]').text())
      .toContain(he.editor.ai_chat.signing_round.reasons.unvouched_recipient)
  })
})

describe('a connection or a change to whether the form is open', () => {
  let wrapper: ReturnType<typeof mountModal> | null = null
  const url = 'https://hook.eu1.make.com/formyevalabcdefghijklmnop'
  const execution = (status: string) => ({
    contract_version: 1, status, counts: { applied: 0, no_change: 0, rejected: 0 }, reason_codes: [], persistence: 'not_observed', validation: 'passed',
  })
  const connection = {
    action: 'connect_integration', form_id: 77, service: 'make', integration_id: 'make', url, host: 'hook.eu1.make.com',
    payload: { integration_id: 'make', status: 'active', data: { webhook_url: url }, logic: null },
  }
  const lifecycle = (changes: Record<string, unknown>) => ({
    action: 'set_form_lifecycle', changes, before: { visibility: 'public', closes_at: null, has_password: false },
    closes_at_local: changes.closes_at ? '2027-12-01 18:00' : null,
  })
  const numbering = (overrides: Record<string, unknown> = {}) => ({
    action: 'set_numbering',
    next: 1044,
    saved: true,
    fields: [{ ref: 'b1', id: 'receipt', name: 'מספר קבלה', prefix: '2027-', min_digits: 4, next_value: '2027-1044' }],
    preview: {
      next: 1044,
      fields: [{ id: 'receipt', value: '2027-1044' }],
      conflict: null,
      next_free: 1044,
      next_free_values: [{ id: 'receipt', value: '2027-1044' }],
      shared: false,
    },
    ...overrides,
  })
  const respond = (proposals: unknown[]) => {
    apiGet.mockResolvedValue({ ai_form_completion: { status: 'completed', result: JSON.stringify({
      summary: 'השינוי המוצע ממתין לאישור שלכם.', answer: null, properties: null, form_title: null, changes: [],
      outcomes: [], limitations: [], proposals, follow_ups: [], execution: execution('pending_confirmation'),
    }) } })
  }
  const sendRequest = async (message: string) => {
    wrapper = mountModal()
    await wrapper.get('[data-testid="ai-chat-prompt"]').setValue(message)
    await wrapper.get('form').trigger('submit')
    await vi.advanceTimersByTimeAsync(2500)
    await wrapper.vm.$nextTick()
  }

  beforeEach(() => {
    useRealChat = true
    messageLocale = 'he'
    vi.useFakeTimers()
    apiChat.mockResolvedValue({ ai_form_completion_id: 319 })
    formContent.value = { ...JSON.parse(JSON.stringify(FORM)), id: 77, visibility: 'public', password: null, closes_at: null }
    formContent.value.slug = 'numbered-form'
    store.applyAiChatProperties.mockImplementation((properties) => {
      formContent.value.properties = JSON.parse(JSON.stringify(properties))
    })
    store.captureFormSnapshot.mockImplementation(({ lifecycleKeys = [] }: { lifecycleKeys?: string[] } = {}) => ({
      ...FORM_SNAPSHOT,
      properties: JSON.parse(JSON.stringify(formContent.value.properties)),
      ...(lifecycleKeys.length ? { lifecycle: Object.fromEntries(lifecycleKeys.map(key => [key, formContent.value[key] ?? null])) } : {}),
    }))
    store.restoreFormSnapshot.mockImplementation((snapshot) => {
      for (const [key, value] of Object.entries(snapshot.lifecycle || {})) formContent.value[key] = value
      formContent.value.properties = JSON.parse(JSON.stringify(snapshot.properties))
      return true
    })
  })

  afterEach(() => {
    wrapper?.unmount()
    wrapper = null
    vi.useRealTimers()
  })

  it('shows the pasted address and connects only on a yes, through the integrations endpoint', async () => {
    respond([connection])
    integrationsList.mockResolvedValue([])
    integrationsCreate.mockResolvedValue({ message: 'ok', form_integration: { id: 5 } })
    await sendRequest(`תחבר את הטופס ל-Make: ${url}`)

    const card = wrapper!.get('[data-testid="ai-chat-request-connect_integration"]')
    expect(card.get('[data-testid="ai-chat-request-url"]').text()).toBe(url)
    expect(integrationsCreate).not.toHaveBeenCalled()
    expect(wrapper!.find('[data-testid^="ai-chat-follow-ups-"]').exists()).toBe(false)

    await card.get('[data-testid="ai-chat-request-confirm"]').trigger('click')
    await vi.advanceTimersByTimeAsync(0)
    await wrapper!.vm.$nextTick()

    expect(integrationsCreate).toHaveBeenCalledWith(77, { integration_id: 'make', status: 'active', data: { webhook_url: url }, logic: null, oauth_id: null })
    expect(invalidateIntegrations).toHaveBeenCalledWith(77)
    expect(wrapper!.get('[data-testid="ai-chat-request-status"]').text()).toBe(he.editor.ai_chat.requests.applied_connection)
  })

  it('does not connect an address twice', async () => {
    respond([connection])
    integrationsList.mockResolvedValue({ data: [{ integration_id: 'make', data: { webhook_url: `${url}/` } }] })
    await sendRequest(`תחבר את הטופס ל-Make: ${url}`)

    await wrapper!.get('[data-testid="ai-chat-request-confirm"]').trigger('click')
    await vi.advanceTimersByTimeAsync(0)
    await wrapper!.vm.$nextTick()

    expect(integrationsCreate).not.toHaveBeenCalled()
    expect(wrapper!.get('[data-testid="ai-chat-request-error"]').text()).toBe(he.editor.ai_chat.requests.already_connected)
  })

  it('sets an unpublish and a password on the editor\'s form only when confirmed, in an undo step of its own', async () => {
    respond([lifecycle({ visibility: 'draft', password: 'Kfar-2026' })])
    await sendRequest('תוריד מפרסום ותשים סיסמה Kfar-2026')

    const card = wrapper!.get('[data-testid="ai-chat-request-set_form_lifecycle"]')
    expect(card.get('[data-testid="ai-chat-request-change-password"]').text()).toContain('Kfar-2026')
    expect(formContent.value.visibility).toBe('public')

    await card.get('[data-testid="ai-chat-request-confirm"]').trigger('click')
    await wrapper!.vm.$nextTick()

    expect(formContent.value.visibility).toBe('draft')
    expect(formContent.value.password).toBe('Kfar-2026')
    expect(store.captureFormSnapshot).toHaveBeenCalledWith({ lifecycleKeys: ['visibility', 'password'] })
    const assistant = wrapper!.vm.messages.at(-1)
    expect(assistant.snapshot).toBeTruthy()
    expect(wrapper!.find(`[data-testid="ai-chat-rollback-${assistant.id}"]`).exists()).toBe(true)
    expect(wrapper!.emitted('request-publish')).toBeUndefined()
  })

  const editAndLock = () => {
    apiGet.mockResolvedValue({ ai_form_completion: { status: 'completed', result: JSON.stringify({
      summary: 'השינויים המפורטים מוכנים לעורך.', answer: null, form_title: null, limitations: [], follow_ups: [],
      properties: FORM.properties.map(field => (field.id === 'field-1' ? { ...field, name: 'שם מלא של העובד' } : field)),
      changes: [{ type: 'updated', id: 'field-1', name: 'שם מלא של העובד' }],
      outcomes: [{ operation_index: 0, action: 'update', ref: 'b1', status: 'applied', reason: null, id: 'field-1', name: 'שם מלא של העובד', changed_keys: ['name'] }],
      proposals: [lifecycle({ password: 'Kfar-2026' })],
      execution: { ...execution('changed'), counts: { applied: 1, no_change: 0, rejected: 0 } },
    }) } })
  }

  it('undoing a turn takes back the lifecycle change confirmed on it, as it was before', async () => {
    editAndLock()
    await sendRequest('שנה את שם השדה ותשים סיסמה Kfar-2026')
    const assistant = wrapper!.vm.messages.at(-1)
    expect(assistant.snapshot).toBeTruthy()

    await wrapper!.get('[data-testid="ai-chat-request-confirm"]').trigger('click')
    await wrapper!.vm.$nextTick()
    expect(formContent.value.password).toBe('Kfar-2026')

    await wrapper!.get(`[data-testid="ai-chat-rollback-${assistant.id}"]`).trigger('click')
    await wrapper!.vm.$nextTick()

    expect(formContent.value.password).toBeNull()
    expect(formContent.value.properties[0].name).toBe('שם מלא')
  })

  it('does not undo a lifecycle value the owner has changed by hand since', async () => {
    editAndLock()
    await sendRequest('שנה את שם השדה ותשים סיסמה Kfar-2026')
    const assistant = wrapper!.vm.messages.at(-1)
    await wrapper!.get('[data-testid="ai-chat-request-confirm"]').trigger('click')
    await wrapper!.vm.$nextTick()
    formContent.value.password = 'chosen-by-hand'

    await wrapper!.get(`[data-testid="ai-chat-rollback-${assistant.id}"]`).trigger('click')
    await wrapper!.vm.$nextTick()

    expect(formContent.value.password).toBe('chosen-by-hand')
    expect(wrapper!.find('[data-testid="ai-chat-rollback-stale"]').exists()).toBe(true)
  })

  it('keeps no pasted address or password in the saved conversation', async () => {
    respond([connection, lifecycle({ password: 'Kfar-2026' })])
    await sendRequest(`תחבר ל-Make: ${url} ותשים סיסמה Kfar-2026`)

    const stored = Array.from({ length: localStorage.length }, (_, index) => localStorage.getItem(localStorage.key(index) as string)).join('')
    expect(stored).toContain('תחבר ל-Make')
    expect(stored).not.toContain('formyevalabcdefghijklmnop')
    expect(stored).not.toContain('Kfar-2026')
  })

  it('publishes a draft through the editor\'s own publish button', async () => {
    formContent.value.visibility = 'draft'
    respond([lifecycle({ visibility: 'public' })])
    await sendRequest('תפרסם את הטופס')

    await wrapper!.get('[data-testid="ai-chat-request-confirm"]').trigger('click')
    await wrapper!.vm.$nextTick()

    // Not flipped here: the button flips it, after its own checks.
    expect(formContent.value.visibility).toBe('draft')
    expect(wrapper!.emitted('request-publish')).toHaveLength(1)
    expect(wrapper!.get('[data-testid="ai-chat-request-status"]').text()).toBe(he.editor.ai_chat.requests.applied_publish)
  })

  it('declines without touching anything', async () => {
    respond([lifecycle({ visibility: 'closed' }), connection])
    await sendRequest(`תסגור את הטופס ותחבר ל-Make: ${url}`)

    for (const button of wrapper!.findAll('[data-testid="ai-chat-request-decline"]')) await button.trigger('click')
    await wrapper!.vm.$nextTick()

    expect(formContent.value.visibility).toBe('public')
    expect(integrationsCreate).not.toHaveBeenCalled()
    expect(wrapper!.findAll('[data-testid="ai-chat-request-status"]').map(status => status.text()))
      .toEqual([he.editor.ai_chat.confirm.declined, he.editor.ai_chat.confirm.declined])
  })

  it('confirms numbering for a saved form and shows it as applied', async () => {
    respond([numbering()])
    applyAutoNumberingMock.mockResolvedValue({ fields: [{ id: 'receipt', next_value: '2027-1045' }] })
    await sendRequest('תמשיך מספרי קבלה מ-1044')

    const card = wrapper!.get('[data-testid="ai-chat-request-set_numbering"]')
    expect(card.text()).toContain('2027-1044')

    await card.get('[data-testid="ai-chat-request-confirm"]').trigger('click')
    await flushPromises()
    await wrapper!.vm.$nextTick()

    expect(applyAutoNumberingMock).toHaveBeenCalledWith(
      expect.objectContaining({ id: 77 }),
      { next: 1044, fields: [{ id: 'receipt', prefix: '2027-', min_digits: 4 }] },
      store,
    )
    const request = wrapper!.vm.messages.at(-1).requests[0]
    expect(request.status).toBe('applied')
    expect(request.fields[0].next_value).toBe('2027-1045')
    expect(wrapper!.get('[data-testid="ai-chat-request-status"]').text()).toBe(he.editor.ai_chat.requests.auto_number.applied_saved)
  })

  it('shows a precheck numbering conflict and continues from the next free number', async () => {
    respond([numbering({
      preview: {
        next: 44,
        fields: [{ id: 'receipt', value: '2027-0044' }],
        conflict: { field_id: 'receipt', value: '2027-0044' },
        next_free: 45,
        next_free_values: [{ id: 'receipt', value: '2027-0045' }],
        shared: false,
      },
    })])
    applyAutoNumberingMock.mockResolvedValue({ fields: [{ id: 'receipt', next_value: '2027-0045' }] })
    await sendRequest('המספר הבא 44')

    const card = wrapper!.get('[data-testid="ai-chat-request-set_numbering"]')
    expect(card.get('[data-testid="ai-chat-request-conflict"]').text()).toContain('2027-0044')
    expect(card.get('[data-testid="ai-chat-request-confirm"]').attributes('disabled')).toBeDefined()
    expect(card.get('[data-testid="ai-chat-request-next-free"]').text()).toContain('2027-0045')

    await card.get('[data-testid="ai-chat-request-next-free"]').trigger('click')
    await flushPromises()

    expect(applyAutoNumberingMock).toHaveBeenCalledWith(
      expect.objectContaining({ id: 77 }),
      { next: 45, fields: [{ id: 'receipt', prefix: '2027-', min_digits: 4 }] },
      store,
    )
  })

  it('offers the next free number after a saved numbering conflict', async () => {
    respond([numbering()])
    applyAutoNumberingMock.mockRejectedValue({
      response: {
        status: 422,
        data: {
          code: 'auto_number_taken',
          conflict: { field_id: 'receipt', value: '2027-1044' },
          next_free: 1045,
          next_free_values: [{ id: 'receipt', value: '2027-1045' }],
        },
      },
    })
    await sendRequest('המספר הבא 1044')

    const card = wrapper!.get('[data-testid="ai-chat-request-set_numbering"]')
    await card.get('[data-testid="ai-chat-request-confirm"]').trigger('click')
    await flushPromises()
    await wrapper!.vm.$nextTick()

    expect(card.get('[data-testid="ai-chat-request-error"]').text()).toContain(he.editor.ai_chat.requests.auto_number.taken.replace('{value}', '').trim())
    expect(card.get('[data-testid="ai-chat-request-next-free"]').text()).toContain('2027-1045')
  })

  it('applies numbering locally for an unsaved form', async () => {
    formContent.value.id = null
    formContent.value.properties = [
      { id: 'receipt', type: 'text', name: 'מספר קבלה', generates_auto_increment_id: true },
      ...FORM.properties,
    ]
    respond([numbering({ saved: false })])
    await sendRequest('התחל מספור קבלות')

    const card = wrapper!.get('[data-testid="ai-chat-request-set_numbering"]')
    expect(card.text()).toContain(he.editor.ai_chat.requests.auto_number.note_unsaved)
    await card.get('[data-testid="ai-chat-request-confirm"]').trigger('click')
    await wrapper!.vm.$nextTick()

    const receipt = (formContent.value.properties as Record<string, unknown>[]).find(field => field.id === 'receipt')
    expect(receipt).toMatchObject({ auto_increment_prefix: '2027-', auto_increment_min_digits: 4 })
    expect(store.setPendingAutoNumberNext).toHaveBeenCalledWith(1044)
    expect(card.get('[data-testid="ai-chat-request-status"]').text()).toBe(he.editor.ai_chat.requests.auto_number.applied_unsaved)
    expect(applyAutoNumberingMock).not.toHaveBeenCalled()
  })

  it('keeps the counter where it is for a format-only change on a saved form', async () => {
    respond([numbering({ next: null, fields: [{ ref: 'b1', id: 'receipt', name: 'מספר קבלה', prefix: '2027-', min_digits: 5, next_value: '2027-00045' }] })])
    applyAutoNumberingMock.mockResolvedValue({ fields: [{ id: 'receipt', next_value: '2027-00048' }] })
    await sendRequest('חמש ספרות במספר הקבלה')

    const card = wrapper!.get('[data-testid="ai-chat-request-set_numbering"]')
    await card.get('[data-testid="ai-chat-request-confirm"]').trigger('click')
    await flushPromises()

    expect(applyAutoNumberingMock).toHaveBeenCalledWith(
      expect.objectContaining({ id: 77 }),
      { next: null, fields: [{ id: 'receipt', prefix: '2027-', min_digits: 5 }] },
      store,
    )
  })

  it('keeps an earlier start number when a format-only change applies to an unsaved form', async () => {
    formContent.value.id = null
    formContent.value.properties = [
      { id: 'receipt', type: 'text', name: 'מספר קבלה', generates_auto_increment_id: true },
      ...FORM.properties,
    ]
    respond([numbering({ saved: false, next: null, preview: null })])
    await sendRequest('הוסף קידומת 2027-')

    const card = wrapper!.get('[data-testid="ai-chat-request-set_numbering"]')
    await card.get('[data-testid="ai-chat-request-confirm"]').trigger('click')
    await wrapper!.vm.$nextTick()

    const receipt = (formContent.value.properties as Record<string, unknown>[]).find(field => field.id === 'receipt')
    expect(receipt).toMatchObject({ auto_increment_prefix: '2027-', auto_increment_min_digits: 4 })
    expect(store.setPendingAutoNumberNext).not.toHaveBeenCalled()
  })

  it('renders a summary link only when the saved form has a slug', async () => {
    apiGet.mockResolvedValue({ ai_form_completion: { status: 'completed', result: JSON.stringify({
      summary: 'פתחו את לשונית הסיכום.',
      answer: null,
      properties: null,
      form_title: null,
      changes: [],
      outcomes: [],
      limitations: [],
      proposals: [],
      follow_ups: [],
      open_page: 'summary',
      execution: execution('answer'),
    }) } })
    await sendRequest('איך רואים סיכום?')

    expect(wrapper!.find('[data-testid="ai-chat-open-summary"]').exists()).toBe(true)

    formContent.value.slug = null
    await sendRequest('איך רואים סיכום?')
    expect(wrapper!.find('[data-testid="ai-chat-open-summary"]').exists()).toBe(false)
  })
})
