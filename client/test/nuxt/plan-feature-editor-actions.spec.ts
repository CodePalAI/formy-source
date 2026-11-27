// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { computed, nextTick, reactive, ref } from 'vue'
import { createPinia, setActivePinia, storeToRefs } from 'pinia'
import { useWorkingFormStore } from '~/stores/working_form'
import { FALLBACK_PLAN_MATRIX } from '~/lib/billing/plan-matrix'
import { translateWith } from '../support/i18n'

const workspace = ref<Record<string, unknown>>({})
const source = ref<Record<string, unknown>>({})
const rows = ref<Record<string, unknown>[]>([])
const status = ref<Record<string, unknown>>({})
const openUpgrade = vi.fn()
const save = vi.fn()
const update = vi.fn()
const feedback = { success: vi.fn(), error: vi.fn(), confirm: vi.fn() }
const wrappers: ReturnType<typeof mount>[] = []
const t = (key: string, params?: Record<string, unknown>) => translateWith('en', key, params)

vi.mock('~/composables/query/useCurrentWorkspace', () => ({
  useCurrentWorkspace: () => ({ current: workspace, currentId: computed(() => workspace.value.id) }),
}))
vi.mock('~/composables/query/forms/useFormsList', () => ({
  useFormsList: () => ({ forms: rows, isError: ref(false), isFetching: ref(false), refetch: vi.fn() }),
}))
vi.mock('~/composables/query/forms/useForms', () => ({
  useForms: () => ({
    detail: () => ({ data: source, isError: ref(false), isFetching: ref(false), refetch: vi.fn() }),
  }),
}))
vi.mock('~/composables/query/forms/useEmailFieldSubmissionCopy', () => ({
  useEmailFieldSubmissionCopy: () => ({
    detail: () => ({
      data: computed(() => ({ submission_copy: status.value })),
      isLoading: ref(false),
      isError: ref(false),
      refetch: vi.fn(),
    }),
    update: () => ({ mutateAsync: (...args: unknown[]) => update(...args), isPending: ref(false) }),
  }),
}))
vi.mock('~/composables/useFeatureFlag', () => ({
  useFeatureFlag: (key: string) => key === 'billing.enabled',
  useFeatureFlagRef: (key: string) => computed(() => key === 'billing.enabled'),
}))
vi.mock('~/composables/usePlanLimitUpgrade', () => ({
  openPlanLimitUpgrade: (...args: unknown[]) => openUpgrade(...args),
  handlePlanLimitError: () => false,
  isPlanLimitError: () => false,
}))
vi.mock('~/composables/useAppModals', () => ({
  useAppModals: () => ({ openSubscriptionModal: vi.fn() }),
}))
vi.mock('~/composables/useAlert', () => ({
  useAlert: () => feedback,
}))

import FormInformation from '../../components/open/forms/components/form-components/FormInformation.vue'
import EmailFieldSubmissionCopySettings from '../../components/open/forms/fields/components/EmailFieldSubmissionCopySettings.vue'
import ProTag from '../../components/app/ProTag.vue'

const Select = {
  props: ['name', 'modelValue', 'options', 'searchable'],
  emits: ['update:modelValue'],
  template: '<select :name="name" :value="modelValue" @change="$emit(\'update:modelValue\', $event.target.value)"><option value="">None</option><option v-for="option in options" :key="option.value" :value="option.value">{{ option.name }}</option></select>',
}
const stubs = {
  VForm: { template: '<div><slot /></div>' },
  UModal: { props: ['open'], template: '<section v-if="open" role="dialog"><slot name="body" /></section>' },
  UButton: {
    props: ['label', 'disabled', 'loading'],
    template: '<button type="button" :disabled="disabled || loading"><slot>{{ label }}</slot></button>',
  },
  UTooltip: { template: '<span><slot /></span>' },
  TextInput: true,
  SelectInput: Select,
  FlatSelectInput: true,
  SettingsSection: { template: '<section><slot /><slot name="actions" /></section>' },
  SettingsTabHeader: { template: '<header><slot name="badge" /><slot name="actions" /></header>' },
  SettingsReveal: { props: ['show'], template: '<div v-if="show"><slot /></div>' },
  UAlert: true,
  Icon: true,
  UIcon: true,
}

function useTier(tier: keyof typeof FALLBACK_PLAN_MATRIX.tiers) {
  const plan = FALLBACK_PLAN_MATRIX.tiers[tier]
  workspace.value = { id: 1, plan_tier: tier, features: { ...plan.features }, limits: { ...plan.limits } }
}

function button(wrapper: ReturnType<typeof mount>, key: string) {
  return wrapper.findAll('button').find(candidate => candidate.text().startsWith(t(key)))!
}

function renderInformation(values: Record<string, unknown> = {}) {
  const store = useWorkingFormStore()
  store.set({
    id: 1, workspace_id: 1, title: 'Destination', color: '#000000',
    properties: [{ id: 'target', type: 'text' }],
    no_branding: false, custom_css: '', seo_meta: {}, ...values,
  })
  const wrapper = mount(FormInformation, { global: { stubs, mocks: { $t: t } } })
  wrappers.push(wrapper)
  return { wrapper, form: store.content }
}

async function chooseSource(wrapper: ReturnType<typeof mount>) {
  await button(wrapper, 'editor.form_settings.information.copy_settings_cta').trigger('click')
  await wrapper.get('select[name="copy_form_id"]').setValue('2')
}

function renderEmail(values: Record<string, unknown> = {}, formValues: Record<string, unknown> = {}) {
  status.value = { state: 'off', can_enable: true, field_persisted: true, ...values }
  const field = reactive({ id: 'email', type: 'email', name: 'Email', required: false })
  const form = reactive({
    id: 1, workspace_id: 1, definition_revision: 1, etag: '"form-1-v1"', properties: [field], ...formValues,
  })
  const wrapper = mount(EmailFieldSubmissionCopySettings, {
    props: { form, field },
    global: { stubs, mocks: { $t: t }, provide: { 'formy:editor:silentSave': save } },
  })
  wrappers.push(wrapper)
  return { wrapper, form, field }
}

beforeEach(() => {
  setActivePinia(createPinia())
  useTier('free')
  source.value = {
    id: 2, workspace_id: 1, slug: 'source', title: 'Source', color: '#123456',
    properties: [{ id: 'source-only', type: 'text' }],
  }
  rows.value = [
    { id: 1, title: 'Destination', slug: 'destination', tags: [] },
    ...Array.from({ length: 6 }, (_, index) => ({
      id: index + 2, title: `Source ${index + 1}`, slug: `source-${index + 1}`, tags: [],
    })),
  ]
  openUpgrade.mockReset()
  save.mockReset().mockResolvedValue({ form: { id: 1, definition_revision: 1, etag: '"form-1-v1"' } })
  update.mockReset().mockResolvedValue({ message: 'Saved', form: { definition_revision: 1, etag: '"form-1-v1"' } })
  Object.values(feedback).forEach(mock => mock.mockReset())
  vi.stubGlobal('useI18n', () => ({ t, locale: ref('en') }))
  vi.stubGlobal('useWorkingFormStore', useWorkingFormStore)
  vi.stubGlobal('storeToRefs', storeToRefs)
})

afterEach(() => {
  wrappers.splice(0).forEach(wrapper => wrapper.unmount())
  vi.unstubAllGlobals()
})

describe('copy-settings plan preflight', () => {
  it('shows a sufficient plan for the complete copy and makes no partial changes', async () => {
    source.value = { ...source.value, no_branding: true, enable_ip_tracking: true, custom_css: 'body { color: navy; }' }
    const { wrapper, form } = renderInformation()
    await chooseSource(wrapper)
    const select = wrapper.findAllComponents(Select).find(component => component.props('name') === 'copy_form_id')!
    expect(select.props('searchable')).toBe(true)
    const copy = button(wrapper, 'editor.form_settings.information.confirm_copy')
    expect(copy.text()).toContain('Pro')
    expect(copy.attributes('disabled')).toBeUndefined()
    expect(copy.find('button').exists()).toBe(false)
    const before = JSON.stringify(form)
    await copy.trigger('click')
    expect(JSON.stringify(form)).toBe(before)
    expect(openUpgrade).toHaveBeenLastCalledWith(expect.objectContaining({
      code: 'custom_css',
      target_plan: 'pro',
    }))
    expect(wrapper.find('[role="dialog"]').exists()).toBe(true)
    expect(feedback.success).not.toHaveBeenCalled()
  })

  it('keeps free, empty and unchanged settings copyable without a pricing detour', async () => {
    source.value = {
      ...source.value, no_branding: false, seo_meta: { page_title: null },
      analytics: { provider: null, tracking_id: '' }, custom_css: 'body { color: navy; }',
    }
    const { wrapper, form } = renderInformation({ custom_css: source.value.custom_css })
    await chooseSource(wrapper)
    await button(wrapper, 'editor.form_settings.information.confirm_copy').trigger('click')
    expect(form.color).toBe('#123456')
    expect(form.title).toBe('Destination')
    expect(form.properties).toEqual([{ id: 'target', type: 'text' }])
    expect(openUpgrade).not.toHaveBeenCalled()
    expect(feedback.success).toHaveBeenCalled()
  })

  it('checks custom-domain allowance independently and accepts the complete copy after upgrade', async () => {
    source.value = { ...source.value, custom_domain: 'forms.example.test', no_branding: true }
    const { wrapper, form } = renderInformation()
    await chooseSource(wrapper)
    expect(button(wrapper, 'editor.form_settings.information.confirm_copy').text()).toContain('Basic')
    await button(wrapper, 'editor.form_settings.information.confirm_copy').trigger('click')
    expect(form.custom_domain).toBeUndefined()
    expect(openUpgrade).toHaveBeenLastCalledWith(expect.objectContaining({ code: 'custom_domain', target_plan: 'basic' }))
    useTier('basic')
    await nextTick()
    openUpgrade.mockClear()
    await button(wrapper, 'editor.form_settings.information.confirm_copy').trigger('click')
    expect(form.custom_domain).toBe('forms.example.test')
    expect(form.no_branding).toBe(true)
    expect(openUpgrade).not.toHaveBeenCalled()
  })

  it.each([
    ['clear_empty_fields_on_update', true, { database_fields_update: ['target'] }, 'database_fields_update', 'lite'],
    ['editable_submissions_button_text', 'Update response', { editable_submissions: true }, 'editable_submissions', 'basic'],
  ] as const)('checks %s when it would modify an already-active paid setting', async (key, value, target, feature, plan) => {
    source.value = { ...source.value, [key]: value }
    const { wrapper, form } = renderInformation(target)
    await chooseSource(wrapper)
    const original = JSON.stringify(form)
    await button(wrapper, 'editor.form_settings.information.confirm_copy').trigger('click')
    expect(JSON.stringify(form)).toBe(original)
    expect(openUpgrade).toHaveBeenLastCalledWith(expect.objectContaining({
      code: feature, target_plan: plan,
    }))
  })

  it('does not upsell inactive paid sub-settings while copying ordinary configuration', async () => {
    source.value = {
      ...source.value,
      editable_submissions: false,
      editable_submissions_button_text: 'Update response',
      clear_empty_fields_on_update: true,
    }
    const { wrapper, form } = renderInformation({ database_fields_update: null })
    await chooseSource(wrapper)
    await button(wrapper, 'editor.form_settings.information.confirm_copy').trigger('click')
    expect(form.color).toBe('#123456')
    expect(openUpgrade).not.toHaveBeenCalled()
  })
})

describe('email-field submission-copy actions', () => {
  it('keeps the interactive badge on the form workspace even with a paid sidebar selection', async () => {
    const ownWorkspace = workspace.value
    useTier('pro')
    workspace.value.id = 9
    const { wrapper } = renderEmail({}, { workspace: ownWorkspace })
    const badge = wrapper.getComponent(ProTag)
    expect(badge.props('workspace').id).toBe(1)
    await badge.get('button').trigger('click')
    expect(openUpgrade).toHaveBeenCalledWith(
      expect.objectContaining({ feature: 'email_advanced_recipients' }),
      expect.objectContaining({ workspaceId: 1 }),
    )
    expect(save).not.toHaveBeenCalled()
    expect(update).not.toHaveBeenCalled()
  })

  it('shows Lite and gates enable before even silently saving the form', async () => {
    const { wrapper, field } = renderEmail()
    expect(wrapper.text()).toContain('Lite')
    const enable = button(wrapper, 'editor.field_panel.submission_copy.enable')
    expect(enable.attributes('disabled')).toBeUndefined()
    await enable.trigger('click')
    expect(openUpgrade).toHaveBeenLastCalledWith(
      expect.objectContaining({ code: 'email_recipients', target_plan: 'lite' }),
      expect.any(Object),
    )
    expect(save).not.toHaveBeenCalled()
    expect(update).not.toHaveBeenCalled()
    openUpgrade.mockClear()
    await button(wrapper, 'editor.field_panel.submission_copy.make_required').trigger('click')
    expect(field.required).toBe(true)
    expect(openUpgrade).not.toHaveBeenCalled()
  })

  it('keeps existing attachment candidates visible on a locked plan', async () => {
    const { wrapper } = renderEmail({
      other_integrations: [{ id: 23, subject: 'Receipt', active: true, send_to: 'owner@example.test' }],
    })
    const candidate = wrapper.get('[data-testid="submission-copy-attach"] button')
    expect(candidate.text()).toContain('Receipt')
    expect(candidate.attributes('disabled')).toBeUndefined()
    await candidate.trigger('click')
    expect(openUpgrade).toHaveBeenCalled()
    expect(save).not.toHaveBeenCalled()
    expect(update).not.toHaveBeenCalled()
  })

  it('rechecks access when an attachment confirmation is accepted after a downgrade', async () => {
    useTier('lite')
    const { wrapper } = renderEmail({
      other_integrations: [{ id: 23, subject: 'Receipt', active: false, send_to: 'owner@example.test' }],
    })
    await wrapper.get('[data-testid="submission-copy-attach"] button').trigger('click')
    expect(feedback.confirm).toHaveBeenCalled()
    useTier('free')
    await nextTick()
    feedback.confirm.mock.calls[0][1]()
    await flushPromises()
    expect(openUpgrade).toHaveBeenCalled()
    expect(save).not.toHaveBeenCalled()
    expect(update).not.toHaveBeenCalled()
  })

  it('rechecks access after an in-flight silent save before enabling delivery', async () => {
    useTier('lite')
    let finishSave!: (value: { form: { id: number; definition_revision: number } }) => void
    save.mockImplementation(() => new Promise(resolve => { finishSave = resolve }))
    const { wrapper } = renderEmail()
    await button(wrapper, 'editor.field_panel.submission_copy.enable').trigger('click')
    expect(save).toHaveBeenCalled()
    useTier('free')
    finishSave({ form: { id: 1, definition_revision: 1 } })
    await flushPromises()
    expect(openUpgrade).toHaveBeenCalled()
    expect(update).not.toHaveBeenCalled()
  })

  it('shows a paused notification and gates resume, not pause or unlink', async () => {
    const { wrapper } = renderEmail({ state: 'managed', integration_id: 23, paused: true, can_enable: false })
    const resume = button(wrapper, 'editor.field_panel.submission_copy.resume')
    expect(resume.attributes('disabled')).toBeUndefined()
    await resume.trigger('click')
    expect(openUpgrade).toHaveBeenCalled()
    expect(update).not.toHaveBeenCalled()
    openUpgrade.mockClear()
    await button(wrapper, 'editor.field_panel.submission_copy.disable').trigger('click')
    feedback.confirm.mock.calls[0][1]()
    await flushPromises()
    expect(update).toHaveBeenLastCalledWith({
      formId: 1, fieldId: 'email', data: { enabled: false, expected_revision: 1 },
    })
    expect(openUpgrade).not.toHaveBeenCalled()

    status.value = { ...status.value, paused: false, enabled: true }
    await nextTick()
    await button(wrapper, 'editor.field_panel.submission_copy.pause').trigger('click')
    feedback.confirm.mock.calls[1][1]()
    await flushPromises()
    expect(update).toHaveBeenLastCalledWith({
      formId: 1, fieldId: 'email', data: { paused: true, expected_revision: 1 },
    })
    expect(openUpgrade).not.toHaveBeenCalled()
  })

  it('honors a server-side restriction even when the current workspace normally qualifies', async () => {
    useTier('pro')
    const { wrapper } = renderEmail({ can_enable: false })
    expect(wrapper.text()).toContain('Lite')
    await button(wrapper, 'editor.field_panel.submission_copy.enable').trigger('click')
    expect(openUpgrade).toHaveBeenCalled()
    expect(save).not.toHaveBeenCalled()
    expect(update).not.toHaveBeenCalled()
  })

  it('does not enable delivery for a different field selected while the form was saving', async () => {
    useTier('lite')
    let finish!: (value: object) => void
    save.mockReturnValue(new Promise(resolve => { finish = resolve }))
    const { wrapper } = renderEmail()
    await button(wrapper, 'editor.field_panel.submission_copy.enable').trigger('click')
    await wrapper.setProps({ field: { id: 'other-email', type: 'email', name: 'Other email' } })
    finish({ form: { id: 1, definition_revision: 1 } })
    await flushPromises()
    expect(update).not.toHaveBeenCalled()
    expect(feedback.success).not.toHaveBeenCalled()
  })

  it('binds an accepted unlink confirmation to its reviewed revision', async () => {
    useTier('lite')
    const { wrapper, form } = renderEmail({ state: 'managed', integration_id: 23, enabled: true })
    await button(wrapper, 'editor.field_panel.submission_copy.disable').trigger('click')
    form.definition_revision = 2
    feedback.confirm.mock.calls[0][1]()
    await flushPromises()
    expect(save).not.toHaveBeenCalled()
    expect(update).not.toHaveBeenCalled()
    expect(wrapper.get('[role="alert"]').text()).toBe(t('editor.save_errors.failure_conflict'))
  })

  it('retains the form draft and does not retry a related-definition conflict', async () => {
    useTier('lite')
    update.mockRejectedValue({ status: 412, data: { code: 'form_revision_conflict', definition_revision: 4 } })
    const { wrapper, form } = renderEmail()
    await button(wrapper, 'editor.field_panel.submission_copy.enable').trigger('click')
    await flushPromises()
    expect(form.definition_revision).toBe(1)
    expect(wrapper.get('[role="alert"]').text()).toBe(t('editor.save_errors.failure_conflict'))
    expect(button(wrapper, 'editor.save_errors.review_latest').exists()).toBe(true)
    await button(wrapper, 'editor.field_panel.submission_copy.enable').trigger('click')
    await flushPromises()
    expect(update).toHaveBeenCalledOnce()
    expect(save).toHaveBeenCalledOnce()
  })
})
