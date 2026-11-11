// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { ref } from 'vue'
import { translateWith, type Locale } from '../support/i18n'
import { attachSubmissionVersion } from '../../lib/forms/submission-revision.js'

enableAutoUnmount(afterEach)

const workspace = ref({ id: 1, plan_tier: 'free' })
const locale = ref<Locale>('en')
const billingEnabled = ref(true)
const upgrade = vi.fn()
const copy = vi.fn()
const update = vi.fn()
const t = (key: string, params?: Record<string, unknown>) => translateWith(locale.value, key, params)

vi.mock('~/components/open/forms/OpenForm.vue', () => ({
  default: { template: '<div><slot name="submit-btn" :loading="false" /></div>' },
}))
vi.mock('~/components/open/forms/components/FormSummary.vue', () => ({
  default: { name: 'FormSummary', template: '<div data-testid="free-summary">Response summary</div>' },
}))
vi.mock('~/lib/forms/composables/useFormManager', () => ({
  useFormManager: () => ({
    initialize: vi.fn(() => Promise.resolve()),
    config: ref(null),
    state: { isProcessing: false, isUploading: false },
    form: { errors: { clear: vi.fn(), set: vi.fn() }, data: () => ({ name: 'Updated answer' }) },
  }),
}))
vi.mock('~/composables/forms/useFormValidationToast', () => ({
  useFormValidationToast: () => ({ clear: vi.fn(), show: vi.fn() }),
}))
vi.mock('~/composables/query/forms/useFormSubmissions', () => ({
  useFormSubmissions: () => ({
    updateSubmission: () => ({ mutateAsync: update, isPending: ref(false) }),
  }),
}))
vi.mock('~/composables/query/useCurrentWorkspace', () => ({
  useCurrentWorkspace: () => ({ current: workspace }),
}))
vi.mock('~/composables/useFeatureFlag', () => ({
  useFeatureFlag: (key: string) => key === 'billing.enabled' && billingEnabled.value,
}))
vi.mock('~/composables/usePlanLimitUpgrade', () => ({
  openPlanLimitUpgrade: (...args: unknown[]) => upgrade(...args),
}))
vi.mock('~/composables/useOpnSeoMeta', () => ({ useOpnSeoMeta: vi.fn() }))
vi.mock('~/composables/useAlert', () => ({
  useAlert: () => ({ success: vi.fn(), error: vi.fn() }),
}))

import EditSubmissionModal from '../../components/open/components/EditSubmissionModal.vue'
import SummaryPage from '../../pages/forms/[slug]/show/summary.vue'

const form = {
  id: 7, workspace_id: 1, slug: 'sample', share_url: 'https://forms.example.test/sample',
  editable_submissions: false, properties: [], definition_revision: 5,
}
// Owner edits carry the optimistic-concurrency version the update mutation
// requires, so the modal edits a known revision rather than clobbering one.
const submissionVersion = {
  id: 12, form_id: 7, form_revision: 5, submission_revision: 3, etag: '"submission-7-12-v3"',
}
const submission = attachSubmissionVersion(
  { id: 12, submission_id: 'public-response-id' }, submissionVersion,
)
const stubs = {
  UModal: { template: '<div><slot name="actions" /><slot name="body" /></div>' },
  UButton: { props: ['label', 'disabled', 'loading'], template: '<button type="button" :disabled="disabled || loading"><slot>{{ label }}</slot></button>' },
  UTooltip: { template: '<span><slot /></span>' },
  TrackClick: { template: '<span><slot /></span>' },
}

beforeEach(() => {
  workspace.value = { id: 1, plan_tier: 'free' }
  locale.value = 'en'
  billingEnabled.value = true
  vi.clearAllMocks()
  update.mockResolvedValue({ message: 'Saved' })
  vi.stubGlobal('useI18n', () => ({ t, locale }))
  vi.stubGlobal('useClipboard', () => ({ copy }))
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe.each(['en', 'he'] as const)('owner editing versus respondent edit links in %s', language => {
  beforeEach(() => { locale.value = language })

  it('shows a locked Basic edit-link action even when the form flag was stripped, without copying', async () => {
    workspace.value = { id: 1, plan_tier: 'pro' }
    const wrapper = mount(EditSubmissionModal, {
      props: { show: true, form: { ...form, workspace_id: 2, workspace: { id: 2, plan_tier: 'free' } }, submission },
      global: { stubs, mocks: { $t: t } },
    })
    const button = wrapper.get(`button[aria-label="${t('forms.edit_submission_modal.copy_link')}"]`)
    expect(button.text()).toContain(t('plan_limits.plan_labels.basic'))
    expect(button.attributes('disabled')).toBeUndefined()
    expect(button.find('button').exists()).toBe(false)
    await button.trigger('click')
    expect(upgrade).toHaveBeenCalledWith(
      expect.objectContaining({ feature: 'editable_submissions', target_plan: 'basic' }), expect.any(Object),
    )
    expect(copy).not.toHaveBeenCalled()
    expect(update).not.toHaveBeenCalled()
  })

  it('keeps updating the owner’s existing answer free', async () => {
    const wrapper = mount(EditSubmissionModal, {
      props: { show: true, form, submission }, global: { stubs, mocks: { $t: t } },
    })
    // The editor resolves the submission version asynchronously before it will
    // submit, so let that settle rather than clicking into an uninitialized modal.
    await flushPromises()
    await wrapper.findAll('button').find(button => button.text() === t('forms.edit_submission_modal.submit'))!.trigger('click')
    await flushPromises()
    expect(update).toHaveBeenCalledWith({
      formId: 7, submissionId: 12, data: { name: 'Updated answer' },
      version: { formId: 7, formRevision: 5, submissionId: 12, revision: 3, etag: '"submission-7-12-v3"' },
    })
    expect(upgrade).not.toHaveBeenCalled()
    expect(wrapper.emitted('close')).toEqual([[]])
  })
})

describe('included sharing and answer summary', () => {
  it('copies the existing respondent link on Basic, while respecting the form’s opt-in flag', async () => {
    vi.useFakeTimers()
    workspace.value = { id: 1, plan_tier: 'basic' }
    const wrapper = mount(EditSubmissionModal, {
      props: { show: true, form, submission }, global: { stubs, mocks: { $t: t } },
    })
    expect(wrapper.find(`button[aria-label="${t('forms.edit_submission_modal.copy_link')}"]`).exists()).toBe(false)
    await wrapper.setProps({ form: { ...form, editable_submissions: true } })
    await wrapper.get(`button[aria-label="${t('forms.edit_submission_modal.copy_link')}"]`).trigger('click')
    expect(copy).toHaveBeenCalledWith('https://forms.example.test/sample?submission_id=public-response-id')
    expect(upgrade).not.toHaveBeenCalled()
    vi.runOnlyPendingTimers()
  })

  it('does not gate the per-question Summary page', () => {
    const wrapper = mount(SummaryPage, { props: { form }, global: { stubs, mocks: { $t: t } } })
    expect(wrapper.get('[data-testid="free-summary"]').element.closest('[inert]')).toBeNull()
    expect(wrapper.find('button').exists()).toBe(false)
    expect(upgrade).not.toHaveBeenCalled()
  })
})
