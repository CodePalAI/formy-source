// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { config, enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { computed, defineComponent, h, nextTick, reactive, ref, Teleport, toValue } from 'vue'
import registry from '../../data/forms/integrations.json'
import { FALLBACK_PLAN_MATRIX } from '../../lib/billing/plan-matrix'
import { translateWith, type Locale } from '../support/i18n'

enableAutoUnmount(afterEach)

type Tier = keyof typeof FALLBACK_PLAN_MATRIX.tiers
type Workspace = {
  id: number
  plan_tier: Tier
  features?: Record<string, boolean>
  overridden_features?: string[]
  is_readonly?: boolean
  is_admin?: boolean
  morning_available?: boolean
  morning_plan_required?: boolean
}
type StoredIntegration = {
  id: number
  integration_id: string
  status: string
  data: Record<string, unknown>
}

const workspace = ref<Workspace>({ id: 1, plan_tier: 'free' })
const workspaces = ref<Workspace[]>([])
const locale = ref<Locale>('en')
const flags = reactive<Record<string, boolean>>({})
const stored = ref<StoredIntegration[]>([])
const upgrade = vi.fn()
const mutate = vi.fn()
const statusMutation = vi.fn()
const deleteMutation = vi.fn()
const connect = vi.fn()
const refetchProviders = vi.fn()
const providerData = ref<Record<string, unknown>[]>([])
const providers = vi.fn()
const issuanceList = vi.fn()
const issuanceRetry = vi.fn()
const issuanceReprocess = vi.fn()
const issuanceReconcile = vi.fn()
const issuanceLink = vi.fn()
const morningConnections = vi.fn()
const requestMorningSetup = vi.fn()
const morningConnectionTest = vi.fn()
const morningMoveForms = vi.fn()
const morningConnect = { options: vi.fn(), request: vi.fn(), status: vi.fn(), cancel: vi.fn(), resend: vi.fn() }
const morningPreview = vi.fn()
const sampleSubmissions = vi.fn()
const warning = vi.fn()
const confirmAction = vi.fn()
const t = (key: string, params?: Record<string, unknown>) => translateWith(locale.value, key, params)
const originalMocks = { ...config.global.mocks }
const featureFlag = (key: string, fallback = false) => flags[key] ?? fallback

vi.mock('~/composables/query/useCurrentWorkspace', () => ({
  useCurrentWorkspace: () => ({ current: workspace, workspaces }),
}))
vi.mock('~/composables/useFeatureFlag', () => ({
  useFeatureFlag: (key: string, fallback?: boolean) => featureFlag(key, fallback),
  useFeatureFlagRef: (key: string) => computed(() => featureFlag(key)),
}))
vi.mock('~/composables/usePlanLimitUpgrade', () => ({
  openPlanLimitUpgrade: (...args: unknown[]) => upgrade(...args),
  isPlanLimitError: () => false,
  handlePlanLimitError: vi.fn(),
}))
vi.mock('~/composables/useAppModals', () => ({
  useAppModals: () => ({ openSubscriptionModal: vi.fn(), openWorkspaceSettings: vi.fn() }),
}))
vi.mock('~/composables/useCrisp', () => ({
  useCrisp: () => ({ isEnabled: false }),
}))
vi.mock('~/composables/useOpnSeoMeta', () => ({ useOpnSeoMeta: vi.fn() }))
vi.mock('~/composables/useAlert', () => ({
  useAlert: () => ({
    error: vi.fn(), success: vi.fn(), warning,
    confirm: (_message: string, action: () => void) => action(),
  }),
}))
vi.mock('~/composables/query/useAuth', () => ({
  useAuth: () => ({ user: () => ({ data: ref({ email: 'owner@example.test' }) }) }),
}))
vi.mock('~/composables/query/forms/useFormIntegrations', () => ({
  useFormIntegrations: () => ({
    list: () => ({
      data: stored, isLoading: ref(false), isSuccess: ref(true), isFetching: ref(false),
      isError: ref(false), refetch: vi.fn(),
    }),
    createIntegration: () => ({ mutateAsync: mutate, isPending: ref(false) }),
    updateIntegration: () => ({ mutateAsync: mutate, isPending: ref(false) }),
    deleteIntegration: () => ({ mutateAsync: deleteMutation, isPending: ref(false) }),
    setIntegrationStatus: () => ({ mutateAsync: statusMutation, isPending: ref(false) }),
  }),
}))
vi.mock('~/composables/query/useOAuth', () => ({
  useOAuth: () => ({
    providers: (options: Record<string, unknown>) => {
      providers(options)
      return {
        data: providerData, isLoading: ref(false), isError: ref(false),
        isFetching: ref(false), refetch: refetchProviders,
      }
    },
    canUseGoogleFiles: (provider: Record<string, unknown>) => provider.usable === true,
    connect,
  }),
}))
vi.mock('~/api/morning', () => ({
  morningApi: {
    connections: {
      list: (...args: unknown[]) => morningConnections(...args),
      requestSetup: (...args: unknown[]) => requestMorningSetup(...args),
      test: (...args: unknown[]) => morningConnectionTest(...args),
      moveForms: (...args: unknown[]) => morningMoveForms(...args),
    },
    connect: {
      options: (...args: unknown[]) => morningConnect.options(...args),
      request: (...args: unknown[]) => morningConnect.request(...args),
      status: (...args: unknown[]) => morningConnect.status(...args),
      cancel: (...args: unknown[]) => morningConnect.cancel(...args),
      resend: (...args: unknown[]) => morningConnect.resend(...args),
    },
    preview: (...args: unknown[]) => morningPreview(...args),
    issuances: {
      list: (...args: unknown[]) => issuanceList(...args),
      retry: (...args: unknown[]) => issuanceRetry(...args),
      reprocess: (...args: unknown[]) => issuanceReprocess(...args),
      reconcile: (...args: unknown[]) => issuanceReconcile(...args),
      link: (...args: unknown[]) => issuanceLink(...args),
    },
  },
}))
vi.mock('~/api/forms', () => ({
  formsApi: { submissions: { list: (...args: unknown[]) => sampleSubmissions(...args) } },
}))
vi.mock('~/components/open/editors/GoogleFontPicker.vue', () => ({
  default: { name: 'GoogleFontPicker', template: '<div />' },
}))
vi.mock('~/components/forms/heavy/RichTextAreaInput.client.vue', () => ({
  default: { props: ['name', 'form'], setup: props => () => h(Field, props) },
}))
vi.mock('~/components/open/forms/components/form-logic-components/ConditionEditor.client.vue', () => ({
  default: { template: '<input data-testid="integration-logic-preview" />' },
}))
vi.mock('~/composables/components/useComponentRegistry', () => ({
  useComponentRegistry: () => ({
    getActionComponent: () => null,
    getIntegrationComponent: (id: string) => id === 'email' ? EmailIntegration
      : id === 'morning' ? MorningIntegration
        : { template: '<label>Saved configuration<input value="Saved value" /></label>' },
    getIntegrationRecordComponent: () => ({
      template: '<div data-testid="record-preview">Existing issuance history</div>',
    }),
  }),
}))

import IntegrationListOption from '../../components/open/integrations/components/IntegrationListOption.vue'
import ProTag from '../../components/app/ProTag.vue'
import IntegrationCard from '../../components/open/integrations/components/IntegrationCard.vue'
import IntegrationModal from '../../components/open/integrations/components/IntegrationModal.vue'
import EmailIntegration from '../../components/open/integrations/EmailIntegration.vue'
import SmsIntegration from '../../components/open/integrations/SmsIntegration.vue'
import GoogleDriveIntegration from '../../components/open/integrations/GoogleDriveIntegration.vue'
import GoogleAccountPicker from '../../components/open/integrations/components/GoogleAccountPicker.vue'
import MorningIssuanceHistory from '../../components/open/integrations/components/MorningIssuanceHistory.vue'
import MorningIntegration from '../../components/open/integrations/MorningIntegration.vue'
import NotificationsMessageActions from '../../components/open/integrations/components/NotificationsMessageActions.vue'
import IntegrationsPage from '../../pages/forms/[slug]/show/integrations/index.vue'
import FirstSubmissionModal from '../../components/open/forms/components/FirstSubmissionModal.vue'
import { integrationHasPlanFeature, integrationUnavailableWithoutUpgrade, useIntegrationCatalog } from '../../components/open/integrations/components/useIntegrationCatalog'

const PassThrough = { template: '<div><slot name="status" /><slot /></div>' }
const Field = defineComponent({
  props: ['form', 'name', 'label', 'disabled', 'modelValue'],
  emits: ['update:modelValue'],
  setup(props, { emit }) {
    const value = computed({
      get: () => props.form && props.name
        ? props.name.split('.').reduce((node: Record<string, unknown>, key: string) => node?.[key], props.form)
        : props.modelValue,
      set: value => {
        if (!props.form || !props.name) {
          emit('update:modelValue', value)
          return
        }
        const keys = props.name.split('.')
        const key = keys.pop()
        const target = keys.reduce((node: Record<string, unknown>, key: string) => node[key], props.form)
        target[key] = value
      },
    })
    return { value }
  },
  template: '<label><slot name="label">{{ label }}</slot><input :name="name" :disabled="disabled" v-model="value" /><slot name="help" /></label>',
})
const PortaledField = defineComponent({
  props: ['name', 'form', 'modelValue'],
  setup(props) {
    const open = ref(false)
    return () => h('div', [
      h('button', {
        type: 'button',
        'data-open-portal': props.name,
        onClick: () => { open.value = true },
      }, 'Open picker'),
      open.value
        ? h(Teleport, { to: 'body' }, h('div', { 'data-plan-portal': props.name }, [h(Field, props)]))
        : null,
    ])
  },
})
const portal = (name: string) => document.querySelector(`[data-plan-portal="${name}"]`)
const stubs = {
  IntegrationWrapper: PassThrough,
  UModal: { template: '<div><slot /><slot name="header" /><slot name="title" /><slot name="actions" /><slot name="body" /><slot name="footer" /></div>' },
  UButton: { props: ['label', 'disabled', 'loading'], template: '<button type="button" :disabled="disabled || loading"><slot>{{ label }}</slot></button>' },
  UTooltip: PassThrough,
  UBadge: PassThrough,
  UAlert: { props: ['title', 'description'], template: '<aside>{{ title }} {{ description }}<slot name="actions" /></aside>' },
  USwitch: { props: ['modelValue', 'disabled'], emits: ['update:modelValue'], template: '<button role="switch" :disabled="disabled" @click="$emit(\'update:modelValue\', !modelValue)" />' },
  UDropdownMenu: { name: 'UDropdownMenu', props: ['items'], template: '<div><slot /></div>' },
  UCheckbox: true,
  USkeleton: true,
  UIcon: true,
  Icon: true,
  Loader: true,
  TrackClick: PassThrough,
  OverlayScrollbarsComponent: PassThrough,
  VForm: { template: '<form><slot /></form>' },
  VTransition: PassThrough,
  Collapse: { template: '<section><slot name="title" /><slot /></section>' },
  MentionInput: Field,
  TextInput: Field,
  TextareaInput: Field,
  RichTextAreaInput: Field,
  ToggleSwitchInput: Field,
  ToggleSwitch: true,
  ImageInput: Field,
  ColorInput: Field,
  FlatSelectInput: Field,
  SelectInput: Field,
  MorningMappingInput: Field,
  InputHelp: PassThrough,
  CopyContent: true,
}

const modalHosts: HTMLElement[] = []
function mountModal(options: Parameters<typeof mount>[1]) {
  const host = document.createElement('div')
  document.body.append(host)
  modalHosts.push(host)
  return mount(IntegrationModal, { ...options, attachTo: host })
}

const form = (ownWorkspace = workspace.value) => ({
  id: 7, slug: 'form-plan', workspace_id: ownWorkspace.id, workspace: ownWorkspace, properties: [],
})
const entry = (id: keyof typeof registry) => ({ ...registry[id], id, is_configured: true })
function useTier(tier: Tier) {
  workspace.value = { id: 1, plan_tier: tier, ...FALLBACK_PLAN_MATRIX.tiers[tier] }
}

beforeEach(() => {
  useTier('free')
  workspaces.value = []
  locale.value = 'en'
  Object.keys(flags).forEach(key => { delete flags[key] })
  Object.assign(flags, { 'billing.enabled': true, managed_mail_transport: true, 'integrations_configured.sms': true })
  stored.value = []
  providerData.value = []
  vi.clearAllMocks()
  mutate.mockResolvedValue({ message: 'Saved' })
  statusMutation.mockResolvedValue({})
  deleteMutation.mockResolvedValue({})
  connect.mockResolvedValue({})
  issuanceList.mockResolvedValue({
    data: [
      { id: 1, state: 'failed_safe', can_retry: true, reference: 'Safe retry' },
      { id: 2, state: 'uncertain', can_reconcile: true, needs_review: true, reference: 'Unknown outcome' },
      { id: 3, state: 'skipped_plan', reference: 'Paused' },
    ],
    counts: { skipped_plan: 1, failed_safe: 1, uncertain: 1 },
  })
  issuanceReconcile.mockResolvedValue({ result: { outcome: 'resolved' } })
  issuanceLink.mockResolvedValue({})
  requestMorningSetup.mockResolvedValue({ message: 'Request received' })
  morningConnections.mockResolvedValue({ data: [] })
  morningConnectionTest.mockReset().mockResolvedValue({})
  morningMoveForms.mockReset().mockResolvedValue({ message: 'moved', moved: 2 })
  Object.values(morningConnect).forEach(fn => fn.mockReset())
  morningConnect.options.mockResolvedValue({ data: { mode: 'approval', environments: ['production'], staff: false, default_email: 'owner@example.com', attempt: null } })
  sampleSubmissions.mockResolvedValue({ data: [] })
  vi.stubGlobal('useI18n', () => ({ t, locale }))
  config.global.mocks = { ...originalMocks, $t: t }
  vi.stubGlobal('confirm', confirmAction)
  vi.stubGlobal('defineShortcuts', () => {})
})
afterEach(() => {
  modalHosts.splice(0).forEach(host => host.remove())
  config.global.mocks = originalMocks
  vi.unstubAllGlobals()
})

describe.each(['en', 'he'] as const)('integration discoverability in %s', language => {
  beforeEach(() => { locale.value = language })

  it.each([
    ['sms', 'phone_delivery', 'lite'],
    ['google_drive', 'file_upload', 'lite'],
    ['slack', 'pro_integrations', 'basic'],
    ['discord', 'pro_integrations', 'basic'],
    ['telegram', 'pro_integrations', 'basic'],
    ['morning', 'morning_integration', 'basic'],
  ] as const)('keeps %s selectable and directs each activation to its actual minimum plan', async (id, feature, tier) => {
    const ownWorkspace: Workspace = { id: 2, plan_tier: 'free' }
    useTier('pro')
    const wrapper = mount(IntegrationListOption, {
      props: { integration: entry(id), workspace: ownWorkspace },
      global: { stubs },
    })
    const plan = t(`plan_limits.plan_labels.${tier}`)
    const badge = wrapper.getComponent(ProTag)
    expect(badge.text()).toBe(plan)
    expect(badge.attributes('title')).toBe(t('plan_limits.feature_badge_tooltip', { plan }))
    const tile = wrapper.get('[role="button"]')
    expect(tile.attributes('aria-disabled')).toBe('false')
    expect(tile.attributes('tabindex')).toBe('0')
    await tile.trigger('click')
    await tile.trigger('keydown', { key: 'Enter' })
    await tile.trigger('keydown', { key: ' ' })
    expect(upgrade).toHaveBeenCalledTimes(3)
    expect(upgrade).toHaveBeenLastCalledWith(
      expect.objectContaining({ feature, target_plan: tier }), expect.any(Object),
    )
    expect(wrapper.emitted('select')).toBeUndefined()
  })
})

describe('integration catalog boundaries', () => {
  it('preserves free integrations and included paid capabilities', async () => {
    for (const id of ['email', 'webhook', 'google_sheets', 'zapier'] as const) {
      const wrapper = mount(IntegrationListOption, { props: { integration: entry(id) }, global: { stubs } })
      await wrapper.get('[role="button"]').trigger('click')
      expect(wrapper.emitted('select')).toEqual([[id]])
    }
    useTier('basic')
    const wrapper = mount(IntegrationListOption, { props: { integration: entry('slack') }, global: { stubs } })
    await wrapper.get('[role="button"]').trigger('click')
    expect(wrapper.emitted('select')).toEqual([['slack']])
    expect(upgrade).not.toHaveBeenCalled()
  })

  it('honors deployment switches and only the form workspace explicit override', () => {
    flags['integrations.google_drive'] = false
    const owner = reactive<Workspace>({ id: 2, plan_tier: 'basic' })
    useTier('pro')
    workspace.value.overridden_features = ['file_upload']
    const catalog = useIntegrationCatalog(() => form(owner))
    expect(catalog.availableIntegrations.value.has('google_drive')).toBe(false)
    owner.overridden_features = ['file_upload']
    expect(catalog.availableIntegrations.value.has('google_drive')).toBe(true)
  })

  it('respects billing-disabled deployments but never advertises Free SMS as included', () => {
    flags['billing.enabled'] = false
    const catalog = useIntegrationCatalog(() => form())
    expect(catalog.availableIntegrations.value.get('slack')?.requires_subscription).toBe(false)
    expect(catalog.availableIntegrations.value.get('sms')?.requires_subscription).toBe(true)
    useTier('lite')
    expect(catalog.availableIntegrations.value.get('sms')?.requires_subscription).toBe(false)
  })

  it('prices an additional email notification as Lite without relabeling the first notification', async () => {
    const catalog = useIntegrationCatalog(() => form(), stored)
    expect(catalog.availableIntegrations.value.get('email')?.required_feature).toBeFalsy()
    stored.value = [{ id: 1, integration_id: 'email', status: 'active', data: { send_to: 'owner@example.test' } }]
    const wrapper = mount(IntegrationsPage, {
      props: { form: form() },
      global: { stubs: { ...stubs, FormAutomationReference: true, IntegrationCard: true, IntegrationCatalogModal: true } },
    })
    const email = catalog.availableIntegrations.value.get('email')
    expect(email?.required_feature).toBe('email_advanced_recipients')
    expect(email?.requires_subscription).toBe(true)
    wrapper.getComponent({ name: 'IntegrationCatalogModal' }).vm.$emit('select', 'email')
    await nextTick()
    expect(upgrade).toHaveBeenCalledWith(
      expect.objectContaining({ feature: 'email_advanced_recipients', target_plan: 'lite' }), expect.any(Object),
    )
    expect(mutate).not.toHaveBeenCalled()
    flags.self_hosted = true
    flags.managed_mail_transport = false
    expect(catalog.availableIntegrations.value.get('email')?.required_feature).toBeFalsy()
  })

  it('keeps first-response recommendations visible and respects deployment hiding', async () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null)
    const wrapper = mount(FirstSubmissionModal, {
      props: { show: true, form: form() }, global: { stubs },
    })
    const tiles = wrapper.findAllComponents(IntegrationListOption)
    const slack = tiles.find(tile => tile.props('integration').id === 'slack')!
    await slack.get('[role="button"]').trigger('click')
    expect(upgrade).toHaveBeenCalledWith(expect.objectContaining({ target_plan: 'basic' }), expect.any(Object))
    expect(open).not.toHaveBeenCalled()
    flags['integrations.slack'] = false
    await nextTick()
    expect(wrapper.findAllComponents(IntegrationListOption).some(tile => tile.props('integration').id === 'slack')).toBe(false)
    open.mockRestore()
  })

  it('updates a new email modal when the existing-notification list arrives before Save', async () => {
    const wrapper = mountModal({
      props: { show: true, form: form(), integrationKey: 'email', integration: entry('email') },
      global: { stubs },
    })
    stored.value = [{ id: 1, integration_id: 'email', status: 'active', data: { send_to: 'owner@example.test' } }]
    await nextTick()
    const save = wrapper.findAll('button').find(button => button.text().startsWith(t('common.save')))!
    expect(save.text()).toContain(t('plan_limits.plan_labels.lite'))
    await save.trigger('click')
    expect(upgrade).toHaveBeenCalledWith(expect.objectContaining({ feature: 'email_advanced_recipients', target_plan: 'lite' }), expect.any(Object))
    expect(mutate).not.toHaveBeenCalled()
  })

  it('removes a stale extra-email upsell when the last stored notification is deleted', async () => {
    stored.value = [{ id: 1, integration_id: 'email', status: 'active', data: { send_to: 'owner@example.test' } }]
    const wrapper = mountModal({
      props: {
        show: true, form: form(), integrationKey: 'email',
        integration: { ...entry('email'), required_feature: 'email_advanced_recipients', required_tier: 'lite' },
      },
      global: { stubs },
    })
    expect(wrapper.vm.isPlanLocked).toBe(true)
    stored.value = []
    await flushPromises()

    expect(wrapper.vm.requiredFeature).toBeNull()
    expect(wrapper.vm.isPlanLocked).toBe(false)
    expect(wrapper.vm.draftReady).toBe(true)
    expect(upgrade).not.toHaveBeenCalled()
  })
})

describe('existing integrations after downgrade', () => {
  function card(status = 'inactive') {
    return mount(IntegrationCard, {
      props: {
        form: form(),
        integration: { id: 8, integration_id: 'morning', status, data: {} },
      },
      global: {
        stubs: { ...stubs, IntegrationModal: true, IntegrationEventsModal: true, IntegrationRecordModal: true },
      },
    })
  }

  it('preflights resume and edit, but leaves pause, delete, read-only settings and records usable', async () => {
    const wrapper = card()
    await wrapper.get('[role="switch"]').trigger('click')
    await wrapper.get('[data-testid="integration-settings-trigger"]').trigger('click')
    expect(upgrade).toHaveBeenCalledTimes(2)
    expect(statusMutation).not.toHaveBeenCalled()
    const menu = wrapper.getComponent({ name: 'UDropdownMenu' }).props('items')
    menu.find((item: { label: string }) => item.label === t('forms.submissions.actions.view')).onClick()
    menu.find((item: { label: string }) => item.label === t('integrations.card.records')).onClick()
    await nextTick()
    expect(wrapper.getComponent({ name: 'IntegrationModal' }).props('show')).toBe(true)
    expect(wrapper.getComponent({ name: 'IntegrationRecordModal' }).props('show')).toBe(true)
    menu.find((item: { label: string }) => item.label === t('integrations.card.delete')).onClick()
    await flushPromises()
    expect(deleteMutation).toHaveBeenCalledOnce()
    await wrapper.setProps({ integration: { id: 8, integration_id: 'morning', status: 'active', data: {} } })
    await wrapper.get('[role="switch"]').trigger('click')
    expect(statusMutation).toHaveBeenCalledWith(expect.objectContaining({ status: 'inactive' }))
    expect(upgrade).toHaveBeenCalledTimes(2)
  })

  it('keeps locked settings visible and records outside the inert paid configuration', async () => {
    stored.value = [{ id: 8, integration_id: 'morning', status: 'inactive', data: {} }]
    const wrapper = mountModal({
      props: { show: true, form: form(), integrationKey: 'morning', integration: entry('morning'), formIntegrationId: 8 },
      global: { stubs },
    })
    expect(wrapper.get('input[name="data.document_type"]').element.closest('[inert]')).not.toBeNull()
    expect(wrapper.get('[data-testid="record-preview"]').element.closest('[inert]')).toBeNull()
    const save = wrapper.findAll('button').find(button => button.text().startsWith(t('common.save')))!
    expect(save.attributes('disabled')).toBeUndefined()
    await save.trigger('click')
    expect(upgrade).toHaveBeenCalledWith(expect.objectContaining({ target_plan: 'basic' }), expect.any(Object))
    expect(mutate).not.toHaveBeenCalled()
  })
})

describe('nested paid configuration', () => {
  it('keeps respondent edit links discoverable without gating ordinary notification links', async () => {
    const data = reactive({ message: 'Existing message', link_edit_submission: true })
    const wrapper = mount(NotificationsMessageActions, {
      props: { form: { ...form(), editable_submissions: false }, modelValue: data },
      global: { stubs },
    })
    expect(wrapper.get('input[name="link_edit_submission"]').element.closest('[inert]')).not.toBeNull()
    expect(wrapper.get('input[name="link_open_form"]').element.closest('[inert]')).toBeNull()
    expect(wrapper.get('input[name="link_edit_form"]').element.closest('[inert]')).toBeNull()
    await wrapper.get('button[aria-label*="Basic"]').trigger('click')
    expect(upgrade).toHaveBeenCalledWith(expect.objectContaining({ feature: 'editable_submissions', target_plan: 'basic' }), expect.any(Object))
    expect(data.link_edit_submission).toBe(true)
  })

  it('previews recipients and appearance while keeping ordinary email content free', async () => {
    const wrapper = mountModal({
      props: { show: true, form: form(), integrationKey: 'email', integration: entry('email') },
      global: { stubs },
    })
    expect(wrapper.get('input[name="data.send_to"]').element.closest('[inert]')).not.toBeNull()
    expect(wrapper.get('input[name="data.font_color"]').attributes('disabled')).toBeUndefined()
    expect(wrapper.get('input[name="data.font_color"]').element.closest('[inert]')).not.toBeNull()
    const subject = wrapper.get('input[name="data.subject"]')
    expect(subject.element.closest('[inert]')).toBeNull()
    await subject.setValue('Free notification content')
    await wrapper.findAll('button').find(button => button.text() === t('common.save'))!.trigger('click')
    expect(mutate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ subject: 'Free notification content', send_to: 'owner@example.test' }),
    }))
    expect(upgrade).not.toHaveBeenCalled()
  })

  it('preflights changed paid email values before Save can invoke the mutation', async () => {
    const wrapper = mountModal({
      props: { show: true, form: form(), integrationKey: 'email', integration: entry('email') },
      global: { stubs },
    })
    // An input popup opened before a downgrade can deliver its final value
    // after the inert overlay appeared. Save needs its own defensive guard.
    const editor = wrapper.getComponent(EmailIntegration)
    editor.props('integrationData').data.send_to = 'other@example.test'
    await nextTick()
    await wrapper.findAll('button').find(button => button.text() === t('common.save'))!.trigger('click')
    expect(upgrade).toHaveBeenCalledWith(expect.objectContaining({ feature: 'email_advanced_recipients', target_plan: 'lite' }), expect.any(Object))
    expect(mutate).not.toHaveBeenCalled()
  })

  it.each(['subject', 'email_content', 'sender_name', 'reply_to'])(
    'saves free %s edits after downgrade without erasing the stored email design',
    async field => {
      const appearance = {
        logo_url: 'https://example.test/BrandLogo.png', font_family: 'Rubik',
        font_color: '#112233', outer_background_color: '#445566', inner_background_color: '#778899',
      }
      stored.value = [{
        id: 8, integration_id: 'email', status: 'active',
        data: { send_to: 'owner@example.test', ...appearance },
      }]
      const wrapper = mountModal({
        props: { show: true, form: form(), integrationKey: 'email', integration: entry('email'), formIntegrationId: 8 },
        global: { stubs },
      })
      await flushPromises()
      expect(wrapper.get('input[name="data.font_color"]').element.closest('[inert]')).not.toBeNull()
      const input = wrapper.get(`input[name="data.${field}"]`)
      expect(input.element.closest('[inert]')).toBeNull()
      await input.setValue('Free content edit')
      await wrapper.findAll('button').find(button => button.text() === t('common.save'))!.trigger('click')
      await flushPromises()

      expect(mutate).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({ [field]: 'Free content edit', ...appearance }),
      }))
      expect(stored.value[0].data).toEqual({ send_to: 'owner@example.test', ...appearance })
      expect(upgrade).not.toHaveBeenCalled()
    },
  )

  it.each([false, true])('guards newly changed appearance with a saved notification=%s', async saved => {
    if (saved) {
      stored.value = [{
        id: 8, integration_id: 'email', status: 'active',
        data: { send_to: 'owner@example.test', font_color: '#112233' },
      }]
    }
    const wrapper = mountModal({
      props: {
        show: true, form: form(), integrationKey: 'email', integration: entry('email'),
        formIntegrationId: saved ? 8 : null,
      },
      global: { stubs },
    })
    const editor = wrapper.getComponent(EmailIntegration)
    editor.props('integrationData').data.font_color = '#445566'
    await nextTick()
    await wrapper.findAll('button').find(button => button.text() === t('common.save'))!.trigger('click')

    expect(mutate).not.toHaveBeenCalled()
    expect(upgrade).toHaveBeenCalledWith(
      expect.objectContaining({ feature: 'email_appearance', target_plan: 'lite' }),
      expect.objectContaining({ workspaceId: 1 }),
    )
    if (saved) expect(stored.value[0].data.font_color).toBe('#112233')
  })

  it('does not reinterpret unsaved paid changes as the saved design during a downgrade', async () => {
    useTier('lite')
    stored.value = [{
      id: 8, integration_id: 'email', status: 'active',
      data: { send_to: 'owner@example.test', font_color: '#112233' },
    }]
    const wrapper = mountModal({
      props: { show: true, form: form(), integrationKey: 'email', integration: entry('email'), formIntegrationId: 8 },
      global: { stubs },
    })
    wrapper.getComponent(EmailIntegration).props('integrationData').data.font_color = '#445566'
    useTier('free')
    await nextTick()
    await wrapper.findAll('button').find(button => button.text() === t('common.save'))!.trigger('click')

    expect(mutate).not.toHaveBeenCalled()
    expect(upgrade).toHaveBeenCalledWith(
      expect.objectContaining({ feature: 'email_appearance', target_plan: 'lite' }), expect.any(Object),
    )
    expect(stored.value[0].data.font_color).toBe('#112233')
  })

  it('allows unmanaged self-hosted recipients without granting unrelated appearance options', () => {
    flags.self_hosted = true
    flags.managed_mail_transport = false
    const wrapper = mount(EmailIntegration, {
      props: { integration: entry('email'), form: form(), integrationData: reactive({ data: {}, status: 'active' }) },
      global: { stubs },
    })
    expect(wrapper.get('input[name="data.send_to"]').element.closest('[inert]')).toBeNull()
    expect(wrapper.get('input[name="data.font_color"]').element.closest('[inert]')).not.toBeNull()
  })

  it('keeps Lite Drive root delivery separate from Basic routing', async () => {
    useTier('lite')
    const data = reactive({ oauth_id: 5, data: { folder_path: 'Saved routing' } })
    const wrapper = mount(GoogleDriveIntegration, {
      props: { integration: entry('google_drive'), form: form(), integrationData: data },
      global: { stubs },
    })
    const path = wrapper.get('input[name="data.folder_path"]')
    expect(path.element.closest('[inert]')).not.toBeNull()
    expect(path.attributes('disabled')).toBeUndefined()
    expect(wrapper.get('input[name="data.root_folder_name"]').element.closest('[inert]')).toBeNull()
    await wrapper.get('button[aria-label*="Basic"]').trigger('click')
    expect(upgrade).toHaveBeenCalledWith(expect.objectContaining({ feature: 'drive_folder_routing', target_plan: 'basic' }), expect.any(Object))
    expect(data.data.folder_path).toBe('Saved routing')
  })

  it('does not fetch OAuth providers or clear a stored connection while the integration is locked', async () => {
    providerData.value = [{ id: 5, provider: 'google', email: 'owner@example.test', usable: false }]
    const data = reactive({ oauth_id: 5, data: {} })
    const wrapper = mount(GoogleAccountPicker, {
      props: { integrationData: data, label: 'Google account', feature: 'file_upload', workspace: workspace.value },
      global: { stubs },
    })
    expect(toValue(providers.mock.calls[0][0].enabled)).toBe(false)
    expect(data.oauth_id).toBe(5)
    await wrapper.findAll('button').find(button => button.text() === t('integrations.google_account.reconnect_action'))!.trigger('click')
    expect(upgrade).toHaveBeenCalledWith(expect.objectContaining({ feature: 'file_upload', target_plan: 'lite' }), expect.any(Object))
    expect(connect).not.toHaveBeenCalled()
    expect(refetchProviders).not.toHaveBeenCalled()
  })
})

describe('Morning plan-only availability', () => {
  const authoritativeCases = [
    { tier: 'free', required: false },
    { tier: 'basic', required: true },
  ] as const

  function setAvailability(available: boolean, planRequired: boolean) {
    workspace.value = {
      ...workspace.value, is_admin: true,
      morning_available: available, morning_plan_required: planRequired,
    }
  }

  it('uses only an explicit admin reason, not a redacted or legacy availability value', () => {
    const integration = entry('morning')
    setAvailability(false, false)
    expect(integrationUnavailableWithoutUpgrade(integration, workspace.value)).toBe(true)
    expect(integrationUnavailableWithoutUpgrade(integration, { ...workspace.value, is_admin: false })).toBe(false)
    expect(integrationUnavailableWithoutUpgrade(integration, { ...workspace.value, morning_plan_required: undefined })).toBe(false)
    setAvailability(false, true)
    expect(integrationUnavailableWithoutUpgrade(integration, workspace.value)).toBe(false)
    setAvailability(true, false)
    expect(integrationUnavailableWithoutUpgrade(integration, workspace.value)).toBe(false)
    expect(integrationHasPlanFeature('morning_integration', workspace.value, false)).toBe(true)
    expect(integrationHasPlanFeature('morning_integration', { ...workspace.value, is_admin: false }, false)).toBe(false)
    expect(integrationHasPlanFeature('morning_integration', { ...workspace.value, morning_plan_required: undefined }, false)).toBe(false)
    expect(integrationHasPlanFeature('pro_integrations', workspace.value, false)).toBe(false)
    expect(integrationUnavailableWithoutUpgrade(integration, {
      ...workspace.value, morning_available: undefined,
    })).toBe(true)
  })

  it('keeps Morning catalog and retry pricing visible when the deployment flag is stale', async () => {
    setAvailability(false, true)
    flags['integrations.morning'] = false
    const catalog = useIntegrationCatalog(ref(form()))
    const integration = catalog.availableIntegrations.value.get('morning')
    expect(integration?.requires_subscription).toBe(true)
    const tile = mount(IntegrationListOption, {
      props: { integration, workspace: workspace.value }, global: { stubs },
    })
    await tile.get('[role="button"]').trigger('click')
    const history = mount(MorningIssuanceHistory, { props: { formId: 7 }, global: { stubs } })
    await flushPromises()
    await history.findAll('button').find(button => button.text().startsWith('ניסיון חוזר'))!.trigger('click')
    expect(upgrade).toHaveBeenCalledTimes(2)
    expect(issuanceRetry).not.toHaveBeenCalled()
    expect(mutate).not.toHaveBeenCalled()
  })

  it('waits for affirmative private availability and hydrates the actual form workspace', async () => {
    useTier('pro')
    const partial: Workspace = { id: 8, plan_tier: 'basic', is_admin: true, morning_plan_required: false }
    const ownForm = ref(form(partial))
    const catalog = useIntegrationCatalog(ownForm)
    const wrapper = mountModal({
      props: { show: true, form: ownForm.value, integrationKey: 'morning', integration: entry('morning') },
      global: { stubs: { ...stubs, IntegrationWrapper: false } },
    })
    await flushPromises()
    expect(catalog.availableIntegrations.value.get('morning')?.unavailable_without_upgrade).toBe(true)
    expect(morningConnections).not.toHaveBeenCalled()
    expect(sampleSubmissions).not.toHaveBeenCalled()
    expect(wrapper.getComponent(MorningIntegration).vm.guardSave()).toBe(false)
    expect(upgrade).not.toHaveBeenCalled()
    workspaces.value = [workspace.value, { ...partial, morning_available: true }]
    await flushPromises()
    expect(catalog.workspace.value.id).toBe(8)
    expect(catalog.availableIntegrations.value.get('morning')?.unavailable_without_upgrade).toBe(false)
    expect(wrapper.getComponent(MorningIntegration).vm.guardSave()).toBe(true)
    expect(morningConnections).toHaveBeenCalledWith(8)
    expect(sampleSubmissions).toHaveBeenCalledWith(7, expect.any(Object))
    expect(upgrade).not.toHaveBeenCalled()
  })

  it.each(authoritativeCases)('uses plan_required=$required over cached $tier entitlement in catalog and tiles', async ({ tier, required }) => {
    useTier(tier)
    setAvailability(!required, required)
    const catalog = useIntegrationCatalog(ref(form()))
    const integration = catalog.availableIntegrations.value.get('morning')
    expect(integration.requires_subscription).toBe(required)
    const wrapper = mount(IntegrationListOption, {
      props: { integration, workspace: workspace.value },
      global: { stubs },
    })
    expect(wrapper.getComponent(ProTag).props('allowed')).toBe(!required)
    await wrapper.get('[role="button"]').trigger('click')
    if (required) {
      expect(upgrade).toHaveBeenCalledWith(expect.objectContaining({ target_plan: 'basic' }), expect.any(Object))
      expect(wrapper.emitted('select')).toBeUndefined()
    } else {
      expect(wrapper.emitted('select')).toEqual([['morning']])
      expect(upgrade).not.toHaveBeenCalled()
    }
  })

  it.each(authoritativeCases)('uses plan_required=$required over cached $tier entitlement before page entry and resume', async ({ tier, required }) => {
    useTier(tier)
    setAvailability(!required, required)
    const page = mount(IntegrationsPage, {
      props: { form: form() },
      global: { stubs: { ...stubs, IntegrationModal: true, IntegrationCard: true, IntegrationCatalogModal: true } },
    })
    page.getComponent({ name: 'IntegrationCatalogModal' }).vm.$emit('select', 'morning')
    await nextTick()
    if (required) {
      expect(upgrade).toHaveBeenCalledWith(expect.objectContaining({ target_plan: 'basic' }), expect.any(Object))
      expect(page.findComponent({ name: 'IntegrationModal' }).exists()).toBe(false)
    } else {
      expect(page.getComponent({ name: 'IntegrationModal' }).props('show')).toBe(true)
      expect(upgrade).not.toHaveBeenCalled()
    }
    const card = mount(IntegrationCard, {
      props: { form: form(), integration: { id: 8, integration_id: 'morning', status: 'inactive', data: {} } },
      global: { stubs: { ...stubs, IntegrationModal: true, IntegrationEventsModal: true, IntegrationRecordModal: true } },
    })
    expect(card.getComponent(ProTag).props('allowed')).toBe(!required)
    await card.get('[role="switch"]').trigger('click')
    if (required) {
      expect(statusMutation).not.toHaveBeenCalled()
    } else {
      expect(statusMutation).toHaveBeenCalledWith(expect.objectContaining({ status: 'active' }))
      expect(upgrade).not.toHaveBeenCalled()
    }
  })

  it.each(authoritativeCases)('uses plan_required=$required over cached $tier entitlement for editor reads and Save', async ({ tier, required }) => {
    useTier(tier)
    setAvailability(!required, required)
    const wrapper = mountModal({
      props: { show: true, form: form(), integrationKey: 'morning', integration: entry('morning') },
      global: { stubs: { ...stubs, IntegrationWrapper: false } },
    })
    await flushPromises()
    const documentInput = wrapper.get('input[name="data.document_type"]')
    expect(documentInput.element.closest('[inert]') !== null).toBe(required)
    expect(wrapper.get('[data-testid="integration-logic-preview"]').element.closest('[inert]') !== null).toBe(required)
    expect(morningConnections).toHaveBeenCalledTimes(required ? 0 : 1)
    expect(sampleSubmissions).toHaveBeenCalledTimes(required ? 0 : 1)
    expect(wrapper.getComponent(MorningIntegration).vm.guardSave()).toBe(!required)
    await wrapper.findAll('button').find(button => button.text().startsWith(t('common.save')))!.trigger('click')
    await flushPromises()
    if (required) {
      expect(mutate).not.toHaveBeenCalled()
      expect(upgrade).toHaveBeenCalledWith(expect.objectContaining({ target_plan: 'basic' }), expect.any(Object))
    } else {
      expect(mutate).toHaveBeenCalledOnce()
      expect(upgrade).not.toHaveBeenCalled()
    }
  })

  it.each(authoritativeCases)('uses plan_required=$required over cached $tier entitlement before issuance retry', async ({ tier, required }) => {
    useTier(tier)
    setAvailability(!required, required)
    const wrapper = mount(MorningIssuanceHistory, { props: { formId: 7 }, global: { stubs } })
    await flushPromises()
    expect(issuanceList).toHaveBeenCalled()
    await wrapper.findAll('button').find(button => button.text().startsWith('ניסיון חוזר'))!.trigger('click')
    await flushPromises()
    if (required) {
      expect(issuanceRetry).not.toHaveBeenCalled()
      expect(upgrade).toHaveBeenCalledWith(expect.objectContaining({ target_plan: 'basic' }), expect.any(Object))
    } else {
      expect(issuanceRetry).toHaveBeenCalledWith(7, 1)
      expect(upgrade).not.toHaveBeenCalled()
    }
  })

  it('offers Basic for plan denial, but opens the support preview without pricing for pilot denial', async () => {
    setAvailability(false, true)
    const catalog = useIntegrationCatalog(ref(form()))
    const wrapper = mount(IntegrationListOption, {
      props: { integration: catalog.availableIntegrations.value.get('morning'), workspace: workspace.value },
      global: { stubs },
    })
    expect(catalog.availableIntegrations.value.get('morning')?.requires_subscription).toBe(true)
    await wrapper.get('[role="button"]').trigger('click')
    expect(upgrade).toHaveBeenCalledOnce()
    expect(upgrade).toHaveBeenCalledWith(expect.objectContaining({ target_plan: 'basic' }), expect.any(Object))
    expect(wrapper.emitted('select')).toBeUndefined()
    setAvailability(false, false)
    await wrapper.setProps({ integration: catalog.availableIntegrations.value.get('morning'), workspace: workspace.value })
    expect(catalog.availableIntegrations.value.get('morning')?.requires_subscription).toBe(false)
    expect(wrapper.findComponent(ProTag).exists()).toBe(false)
    await wrapper.get('[role="button"]').trigger('click')
    expect(wrapper.emitted('select')).toEqual([['morning']])
    expect(upgrade).toHaveBeenCalledOnce()
    expect(mutate).not.toHaveBeenCalled()
  })

  it('keeps the page entry to free support available without bypassing a genuine plan denial', async () => {
    setAvailability(false, false)
    const wrapper = mount(IntegrationsPage, {
      props: { form: form() },
      global: { stubs: { ...stubs, IntegrationModal: true, IntegrationCard: true, IntegrationCatalogModal: true } },
    })
    wrapper.getComponent({ name: 'IntegrationCatalogModal' }).vm.$emit('select', 'morning')
    await nextTick()
    expect(wrapper.getComponent({ name: 'IntegrationModal' }).props('show')).toBe(true)
    expect(upgrade).not.toHaveBeenCalled()
    setAvailability(false, true)
    wrapper.getComponent({ name: 'IntegrationCatalogModal' }).vm.$emit('select', 'morning')
    await nextTick()
    expect(upgrade).toHaveBeenCalledWith(expect.objectContaining({ target_plan: 'basic' }), expect.any(Object))
    expect(mutate).not.toHaveBeenCalled()
  })

  it('blocks unavailable resume without an upsell while retaining pause and read-only settings', async () => {
    setAvailability(false, false)
    const wrapper = mount(IntegrationCard, {
      props: { form: form(), integration: { id: 8, integration_id: 'morning', status: 'inactive', data: {} } },
      global: { stubs: { ...stubs, IntegrationModal: true, IntegrationEventsModal: true, IntegrationRecordModal: true } },
    })
    await wrapper.get('[role="switch"]').trigger('click')
    expect(statusMutation).not.toHaveBeenCalled()
    expect(warning).toHaveBeenCalledWith(t('plan_limits.unavailable.description'))
    expect(wrapper.findComponent(ProTag).exists()).toBe(false)
    await wrapper.get('[data-testid="integration-settings-trigger"]').trigger('click')
    expect(wrapper.getComponent({ name: 'IntegrationModal' }).props('show')).toBe(true)
    await wrapper.setProps({ integration: { id: 8, integration_id: 'morning', status: 'active', data: {} } })
    await wrapper.get('[role="switch"]').trigger('click')
    expect(statusMutation).toHaveBeenCalledWith(expect.objectContaining({ status: 'inactive' }))
    expect(upgrade).not.toHaveBeenCalled()
  })

  it('reconnects a form whose connection was cancelled in Morning right in its step, and moves its forms after one confirmation', async () => {
    useTier('basic')
    workspace.value = { ...workspace.value, is_admin: true, morning_available: true, morning_plan_required: false }
    const broken = {
      id: 11, name: 'Studio', morning_email: 'books@example.com', environment: 'production', status: 'invalid',
      is_usable: false, last_error_code: 'partner_cancelled', forms_count: 3, business: { vat_rate: 0.18 },
    }
    const fresh = { ...broken, id: 12, status: 'verified', is_usable: true, last_error_code: null, forms_count: 0 }
    morningConnections.mockResolvedValue({ data: [broken] })
    const data = reactive({ data: { connection_id: 11 }, status: 'inactive' })
    const wrapper = mount(MorningIntegration, {
      props: { integration: entry('morning'), form: form(), integrationData: data },
      global: { stubs: { ...stubs, UModal: { props: ['open', 'title'], template: '<div v-if="open" role="dialog"><h2>{{ title }}</h2><slot name="body" /><slot name="footer" /></div>' } } },
    })
    await flushPromises()

    expect(wrapper.text()).toContain('החיבור בוטל במורנינג')
    expect(wrapper.text()).toContain('מחברים מחדש את "Studio"')

    morningConnect.request.mockResolvedValue({
      outcome: 'sent',
      data: { id: 40, status: 'consumed', email: 'books@example.com', reconnect_connection_id: 11, connection: fresh },
    })
    morningConnections.mockResolvedValue({ data: [fresh, broken] })
    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(morningConnect.request).toHaveBeenCalledWith(1, expect.objectContaining({ reconnect_connection_id: 11 }))
    const dialog = wrapper.get('[role="dialog"]')
    expect(dialog.text()).toContain('להעביר את הטפסים לחיבור החדש?')
    await dialog.findAll('button').find(button => button.text() === 'העברת 3 הטפסים')!.trigger('click')
    await flushPromises()

    expect(morningMoveForms).toHaveBeenCalledWith(1, 11, 12)
    // The open editor follows the move, so saving it cannot undo it.
    expect(data.data.connection_id).toBe(12)
  })

  it('offers a re-check first for a connection that only needs one, with reconnecting one tap away', async () => {
    useTier('basic')
    workspace.value = { ...workspace.value, is_admin: true, morning_available: true, morning_plan_required: false }
    const lapsed = {
      id: 11, name: 'Studio', morning_email: 'books@example.com', environment: 'production', status: 'invalid',
      is_usable: false, last_error_code: 'subscription_inactive', forms_count: 1,
    }
    morningConnections.mockResolvedValue({ data: [lapsed] })
    const wrapper = mount(MorningIntegration, {
      props: { integration: entry('morning'), form: form(), integrationData: reactive({ data: { connection_id: 11 }, status: 'inactive' }) },
      global: { stubs },
    })
    await flushPromises()

    expect(wrapper.text()).toContain('אין מנוי פעיל במורנינג')
    expect(wrapper.find('input[name="morning_connect_email"]').exists()).toBe(false)
    await wrapper.findAll('button').find(button => button.text() === 'בדיקה מחדש')!.trigger('click')
    await flushPromises()
    expect(morningConnectionTest).toHaveBeenCalledWith(1, 11)
  })

  it('does not flash a missing-connection badge before Morning connections load', async () => {
    useTier('basic')
    workspace.value = { ...workspace.value, is_admin: true, morning_available: true, morning_plan_required: false }
    let resolveConnections: (value: unknown) => void = () => {}
    morningConnections.mockReturnValue(new Promise(resolve => { resolveConnections = resolve }))

    const wrapper = mount(MorningIntegration, {
      props: {
        integration: entry('morning'),
        form: form(),
        integrationData: reactive({ data: { connection_id: 11 }, status: 'inactive' }),
      },
      global: { stubs },
    })
    await flushPromises()

    expect(wrapper.text()).not.toContain('החיבור לא נמצא')

    resolveConnections({ data: [] })
    await flushPromises()
    expect(wrapper.text()).toContain('החיבור לא נמצא')
  })

  it('preselects the only usable Morning connection for a new integration', async () => {
    useTier('basic')
    workspace.value = { ...workspace.value, is_admin: true, morning_available: true, morning_plan_required: false }
    morningConnections.mockResolvedValue({ data: [{
      id: 41, name: 'Books', morning_email: 'books@example.com', environment: 'production',
      status: 'verified', is_usable: true, is_additional_key: false, forms_count: 0,
    }] })
    const data = reactive({ data: {}, status: 'inactive' })

    mount(MorningIntegration, {
      props: { integration: entry('morning'), form: form(), integrationData: data },
      global: { stubs },
    })
    await flushPromises()

    expect(data.data.connection_id).toBe(41)
  })

  it('renders sample submission labels without a dangling separator when there is no date', async () => {
    useTier('basic')
    workspace.value = { ...workspace.value, is_admin: true, morning_available: true, morning_plan_required: false }
    morningConnections.mockResolvedValue({ data: [] })
    sampleSubmissions.mockResolvedValue({ data: [{ id: 1235, created_at: null }] })
    const optionStub = {
      props: ['options', 'displayKey', 'label'],
      template: '<label>{{ label }}<span v-for="option in options" :key="option.id">{{ option[displayKey || "label"] }}</span></label>',
    }

    const wrapper = mount(MorningIntegration, {
      props: { integration: entry('morning'), form: form(), integrationData: reactive({ data: {}, status: 'inactive' }) },
      global: { stubs: { ...stubs, SelectInput: optionStub } },
    })
    await flushPromises()

    expect(wrapper.text()).toContain('#1235')
    expect(wrapper.text()).not.toContain('#1235 ·')
  })

  it('keeps unavailable configuration inert, prevents protected reads and Save, and preserves free support', async () => {
    setAvailability(false, false)
    const wrapper = mountModal({
      props: { show: true, form: form(), integrationKey: 'morning', integration: entry('morning') },
      global: { stubs: { ...stubs, IntegrationWrapper: false } },
    })
    await nextTick()
    for (const name of ['status', 'data.connection_id', 'data.document_type']) {
      expect(wrapper.get(`input[name="${name}"]`).element.closest('[inert]')).not.toBeNull()
    }
    expect(wrapper.get('[data-testid="integration-logic-preview"]').element.closest('[inert]')).not.toBeNull()
    expect(wrapper.findComponent(ProTag).exists()).toBe(false)
    expect(morningConnections).not.toHaveBeenCalled()
    expect(sampleSubmissions).not.toHaveBeenCalled()
    await wrapper.findAll('button').find(button => button.text() === t('common.save'))!.trigger('click')
    expect(mutate).not.toHaveBeenCalled()
    expect(warning).toHaveBeenCalledWith(t('plan_limits.unavailable.description'))
    const support = wrapper.findAll('button').find(button => button.text() === 'שליחת בקשה לתמיכה')!
    expect(support.element.closest('[inert]')).toBeNull()
    await support.trigger('click')
    await flushPromises()
    expect(requestMorningSetup).toHaveBeenCalledWith(1, { form_id: 7 })
    expect(upgrade).not.toHaveBeenCalled()
  })

  it('preserves issuance history and recovery, and rechecks pilot availability after confirmation', async () => {
    useTier('basic')
    setAvailability(true, false)
    const wrapper = mount(MorningIssuanceHistory, { props: { formId: 7 }, global: { stubs } })
    await flushPromises()
    const paused = wrapper.findAllComponents({ name: 'UCheckbox' })[0]
    paused.vm.$emit('update:modelValue', true)
    await nextTick()
    confirmAction.mockImplementationOnce(() => {
      setAvailability(false, false)
      return true
    })
    await wrapper.findAll('button').find(button => button.text().startsWith('הפקה לנבחרות'))!.trigger('click')
    await flushPromises()
    expect(issuanceReprocess).not.toHaveBeenCalled()
    expect(warning).toHaveBeenCalledWith(t('plan_limits.unavailable.description'))
    expect(wrapper.text()).toContain('Unknown outcome')
    expect(wrapper.findAll('button').some(button => button.text().startsWith('ניסיון חוזר'))).toBe(false)
    await wrapper.findAll('button').find(button => button.text().includes('בדיקה מול מורנינג'))!.trigger('click')
    await flushPromises()
    expect(issuanceReconcile).toHaveBeenCalledWith(7, 2)
    expect(upgrade).not.toHaveBeenCalled()
  })
})

describe('paid integration portals', () => {
  it('closes SMS selectors without remounting the integration or resetting consent and draft values', async () => {
    useTier('lite')
    const draft = reactive({
      status: 'active', logic: null,
      data: { recipient_mode: 'fixed', recipients: '0522345678', fixed_consent_confirmed: false },
    })
    const wrapper = mount(SmsIntegration, {
      props: { integration: entry('sms'), form: form(), integrationData: draft },
      global: { stubs: { ...stubs, IntegrationWrapper: false, SelectInput: PortaledField, CheckboxInput: Field } },
    })
    await nextTick()
    draft.data.fixed_consent_confirmed = true
    const before = JSON.parse(JSON.stringify(draft))
    await wrapper.get('[data-open-portal="data.recipient_mode"]').trigger('click')
    expect(portal('data.recipient_mode')).not.toBeNull()
    useTier('free')
    await nextTick()
    expect(portal('data.recipient_mode')).toBeNull()
    expect(draft).toEqual(before)
    expect(draft.data.fixed_consent_confirmed).toBe(true)
    expect(upgrade).not.toHaveBeenCalled()
  })

  it('closes paid email pickers while retaining free reply-to editing and the same draft', async () => {
    useTier('lite')
    const draft = reactive({
      status: 'active', logic: null,
      data: { send_to: 'owner@example.test', reply_to: 'replies@example.test', font_color: '#112233' },
    })
    const wrapper = mount(EmailIntegration, {
      props: { integration: entry('email'), form: form(), integrationData: draft },
      global: { stubs: { ...stubs, IntegrationWrapper: false, MentionInput: PortaledField, ColorInput: PortaledField } },
    })
    await nextTick()
    const before = JSON.parse(JSON.stringify(draft))
    for (const name of ['data.send_to', 'data.font_color', 'data.reply_to']) {
      await wrapper.get(`[data-open-portal="${name}"]`).trigger('click')
      expect(portal(name)).not.toBeNull()
    }
    useTier('free')
    await nextTick()
    expect(portal('data.send_to')).toBeNull()
    expect(portal('data.font_color')).toBeNull()
    expect(portal('data.reply_to')).not.toBeNull()
    expect(draft).toEqual(before)
    expect(upgrade).not.toHaveBeenCalled()
  })

  it('closes only Drive routing on Basic-to-Lite downgrade, then all paid controls on Free', async () => {
    useTier('basic')
    providerData.value = [
      { id: 5, provider: 'google', email: 'owner@example.test', usable: true },
      { id: 6, provider: 'google', email: 'second@example.test', usable: true },
    ]
    const draft = reactive({
      status: 'active', logic: null, oauth_id: 5,
      data: { root_folder_name: 'Archive', folder_path: 'Saved route' },
    })
    const wrapper = mount(GoogleDriveIntegration, {
      props: { integration: entry('google_drive'), form: form(), integrationData: draft },
      global: { stubs: { ...stubs, IntegrationWrapper: false, MentionInput: PortaledField, FlatSelectInput: PortaledField } },
    })
    await nextTick()
    const before = JSON.parse(JSON.stringify(draft))
    for (const name of ['data.folder_path', 'oauth_id']) {
      await wrapper.get(`[data-open-portal="${name}"]`).trigger('click')
      expect(portal(name)).not.toBeNull()
    }
    useTier('lite')
    await nextTick()
    expect(portal('data.folder_path')).toBeNull()
    expect(portal('oauth_id')).not.toBeNull()
    expect(draft).toEqual(before)
    useTier('free')
    await nextTick()
    expect(portal('oauth_id')).toBeNull()
    expect(draft).toEqual(before)
    expect(connect).not.toHaveBeenCalled()
    expect(upgrade).not.toHaveBeenCalled()
  })

  it('closes a standalone paid account picker without clearing its stored account', async () => {
    useTier('lite')
    providerData.value = [
      { id: 5, provider: 'google', email: 'owner@example.test', usable: true },
      { id: 6, provider: 'google', email: 'second@example.test', usable: true },
    ]
    const draft = reactive({ oauth_id: 5, data: {} })
    const wrapper = mount(GoogleAccountPicker, {
      props: { integrationData: draft, label: 'Account', feature: 'file_upload', workspace: workspace.value },
      global: { stubs: { ...stubs, FlatSelectInput: PortaledField } },
    })
    await wrapper.get('[data-open-portal="oauth_id"]').trigger('click')
    expect(portal('oauth_id')).not.toBeNull()
    useTier('free')
    await wrapper.setProps({ workspace: workspace.value })
    expect(portal('oauth_id')).toBeNull()
    expect(draft.oauth_id).toBe(5)
    expect(connect).not.toHaveBeenCalled()
  })
})

describe('Morning irreversible actions versus historical recovery', () => {
  it('keeps setup support outside paid fields without fetching protected connections or previews', async () => {
    const wrapper = mountModal({
      props: { show: true, form: form(), integrationKey: 'morning', integration: entry('morning') },
      global: { stubs: { ...stubs, IntegrationWrapper: false } },
    })
    await flushPromises()
    const support = wrapper.findAll('button').find(button => button.text() === 'שליחת בקשה לתמיכה')!
    expect(support.element.closest('[inert]')).toBeNull()
    expect(wrapper.get('input[name="data.document_type"]').element.closest('[inert]')).not.toBeNull()
    expect(wrapper.get('[data-testid="integration-logic-preview"]').element.closest('[inert]')).not.toBeNull()
    expect(morningConnections).not.toHaveBeenCalled()
    expect(morningPreview).not.toHaveBeenCalled()
    await support.trigger('click')
    expect(requestMorningSetup).toHaveBeenCalledWith(1, { form_id: 7 })
    expect(upgrade).not.toHaveBeenCalled()
    expect(mutate).not.toHaveBeenCalled()
  })

  it('blocks retry and reprocess before requests or confirmation, but still reconciles and links', async () => {
    const wrapper = mount(MorningIssuanceHistory, {
      props: { formId: 7, formIntegrationId: 8, workspace: workspace.value },
      global: { stubs },
    })
    await flushPromises()
    expect(issuanceList).toHaveBeenCalledWith(7)
    const retry = wrapper.findAll('button').find(button => button.text().startsWith('ניסיון חוזר'))!
    const reprocess = wrapper.findAll('button').find(button => button.text().startsWith('הפקה לנבחרות'))!
    expect(reprocess.attributes('disabled')).toBeUndefined()
    await retry.trigger('click')
    await reprocess.trigger('click')
    expect(upgrade).toHaveBeenCalledTimes(2)
    expect(issuanceRetry).not.toHaveBeenCalled()
    expect(issuanceReprocess).not.toHaveBeenCalled()
    expect(confirmAction).not.toHaveBeenCalled()
    await wrapper.findAll('button').find(button => button.text() === 'בדיקה מול מורנינג')!.trigger('click')
    await flushPromises()
    expect(issuanceReconcile).toHaveBeenCalledWith(7, 2)
    await wrapper.findAll('button').find(button => button.text() === 'קישור למסמך קיים')!.trigger('click')
    await wrapper.get('input[name="link_document_id"]').setValue('existing-document')
    await wrapper.findAll('button').find(button => button.text() === 'קישור')!.trigger('click')
    expect(issuanceLink).toHaveBeenCalledWith(7, 2, { document_id: 'existing-document' })
    expect(upgrade).toHaveBeenCalledTimes(2)
  })

  it('hides issuance when deployment-disabled without hiding history or reconciliation', async () => {
    flags['integrations.morning'] = false
    const wrapper = mount(MorningIssuanceHistory, {
      props: { formId: 7, formIntegrationId: 8, workspace: workspace.value }, global: { stubs },
    })
    await flushPromises()
    expect(wrapper.text()).toContain('Unknown outcome')
    expect(wrapper.findAll('button').some(button => button.text().startsWith('ניסיון חוזר'))).toBe(false)
    expect(wrapper.findAll('button').some(button => button.text().startsWith('הפקה לנבחרות'))).toBe(false)
    expect(wrapper.findAll('button').some(button => button.text() === 'בדיקה מול מורנינג')).toBe(true)
  })

  it('checks a changed deployment switch again before a rendered retry can send a request', async () => {
    useTier('basic')
    const wrapper = mount(MorningIssuanceHistory, {
      props: { formId: 7, formIntegrationId: 8 }, global: { stubs },
    })
    await flushPromises()
    const retry = wrapper.findAll('button').find(button => button.text().startsWith('ניסיון חוזר'))!
    flags['integrations.morning'] = false
    await retry.trigger('click')
    expect(issuanceRetry).not.toHaveBeenCalled()
    expect(upgrade).not.toHaveBeenCalled()
  })
})

describe('the Morning lock after customer connection opens', () => {
  // Morning is usable from Basic, so lower-plan owners see the prompt's own
  // upgrade CTA and copy about the approval-email flow.
  const Lock = {
    props: ['title', 'description', 'actions'],
    template: '<aside>{{ title }} {{ description }}<button v-for="action in actions || []" :key="action.label" type="button" data-lock-action @click="action.onClick">{{ action.label }}</button><slot name="actions" /></aside>',
  }
  const lockOf = (wrapper: ReturnType<typeof mountModal>, title: string) =>
    wrapper.findAll('aside').find(aside => aside.text().includes(title))!

  it.each(['he', 'en'] as const)('sells the Basic upgrade honestly, in %s', async (language) => {
    locale.value = language
    const wrapper = mountModal({
      props: { show: true, form: form(), integrationKey: 'morning', integration: entry('morning') },
      global: { stubs: { ...stubs, IntegrationWrapper: false, UAlert: Lock } },
    })
    await flushPromises()

    const lock = lockOf(wrapper, t('plan_limits.scenarios.morning_integration.title'))
    expect(lock.text()).toContain(t('plan_limits.scenarios.morning_integration.description'))
    expect(lock.text()).toMatch(language === 'he' ? /מייל שמורנינג שולחת/ : /email Morning sends/)
    const actions = lock.findAll('[data-lock-action]')
    expect(actions.map(action => action.text())).toEqual([t('plan_limits.scenarios.morning_integration.cta')])
    expect(lock.text()).not.toContain(t('plan_limits.upgrade_cta'))

    // It opens the plan flow with the prompt's own CTA.
    await actions[0].trigger('click')
    expect(upgrade).toHaveBeenCalledWith(
      expect.objectContaining({ feature: 'morning_integration', target_plan: 'basic' }), expect.any(Object),
    )
  })

  it('leaves every other paid integration on the ordinary upgrade call to action', async () => {
    const wrapper = mountModal({
      props: { show: true, form: form(), integrationKey: 'slack', integration: entry('slack') },
      global: { stubs: { ...stubs, UAlert: Lock } },
    })
    await flushPromises()

    const lock = lockOf(wrapper, t('plan_limits.scenarios.pro_integration.title'))
    expect(lock.findAll('[data-lock-action]').map(action => action.text())).toEqual([t('plan_limits.upgrade_cta')])
  })
})
