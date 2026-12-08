// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { computed, reactive, ref } from 'vue'
import { FALLBACK_PLAN_MATRIX } from '~/lib/billing/plan-matrix'
import { translateWith, type Locale } from '../support/i18n'
import PlanFeatureGate from '~/components/app/PlanFeatureGate.vue'
import ProTag from '~/components/app/ProTag.vue'
import Domains from '~/components/workspaces/settings/Domains.vue'
import CreateWorkspaceModal from '~/components/workspaces/CreateWorkspaceModal.vue'
import WorkspaceDropdown from '~/components/dashboard/WorkspaceDropdown.vue'

enableAutoUnmount(afterEach)

const actions = vi.hoisted(() => ({
  upgrade: vi.fn(), saveDomains: vi.fn(), configureDomains: vi.fn(), createWorkspace: vi.fn(), setCurrentId: vi.fn(),
  invalidate: vi.fn(), error: vi.fn(), warning: vi.fn(), success: vi.fn(), info: vi.fn(),
}))
const matrix = ref(structuredClone(FALLBACK_PLAN_MATRIX))
const billingEnabled = ref(true)
const domainService = ref<boolean | null>(true)
const fullMode = ref(true)
const localActor = ref(false)
const workspace = ref<Record<string, unknown>>({})
const user = ref({ plan_tier: 'free' })
const workspaces = ref([{ id: 1, name: 'Existing workspace' }])
const locale = ref<Locale>('en')
const t = (key: string, params?: Record<string, unknown>) => translateWith(locale.value, key, params)

vi.mock('~/composables/query/useCurrentWorkspace', () => ({
  useCurrentWorkspace: () => ({ current: workspace, currentId: computed(() => workspace.value.id) }),
}))
vi.mock('~/composables/query/useAuth', () => ({
  useAuth: () => ({ user: () => ({ data: user }) }),
}))
vi.mock('~/composables/query/useWorkspaces', () => ({
  useWorkspaces: () => ({
    list: () => ({ data: workspaces }),
    updateCustomDomains: (id: unknown) => {
      actions.configureDomains(id)
      return { mutateAsync: actions.saveDomains }
    },
    create: () => ({ mutateAsync: actions.createWorkspace }),
    invalidateAll: actions.invalidate,
  }),
}))
vi.mock('~/composables/query/forms/useForms.js', () => ({
  useForms: () => ({ invalidateAll: actions.invalidate }),
}))
vi.mock('~/stores/app', () => ({
  useAppStore: () => ({ setCurrentId: actions.setCurrentId }),
}))
vi.mock('~/composables/useFeatureFlag', () => ({
  useFeatureFlag: (key: string) => key === 'billing.enabled' && billingEnabled.value,
  useFeatureFlagRef: (key: string, fallback: unknown) => (
    key === 'plans' ? matrix : key === 'custom_domains' ? domainService : ref(fallback)
  ),
}))
vi.mock('~/composables/useDashboardFullMode', () => ({
  useDashboardFullMode: () => ({ enabled: fullMode }),
}))
vi.mock('~/composables/useCurrentActor', () => ({
  useCurrentActor: () => ({ isLocalActorMode: localActor }),
}))
vi.mock('~/composables/usePlanLimitUpgrade', () => ({
  openPlanLimitUpgrade: actions.upgrade,
  handlePlanLimitError: () => false,
  isPlanLimitError: () => false,
}))
vi.mock('~/composables/useAppModals', () => ({
  useAppModals: () => ({ openSubscriptionModal: vi.fn(), openWorkspaceSettings: vi.fn() }),
}))
vi.mock('~/composables/useAlert', () => ({ useAlert: () => actions }))
vi.mock('~/composables/useCrisp', () => ({ useCrisp: () => ({ isEnabled: false }) }))
vi.mock('~/composables/useForm', () => ({
  useForm: (values: Record<string, unknown>) => {
    const form = reactive({
      ...values,
      busy: false,
      reset: vi.fn(),
      mutate: () => actions.createWorkspace({ name: form.name, emoji: form.emoji }),
    })
    form.reset.mockImplementation(() => Object.assign(form, values))
    return form
  },
}))

const stubs = {
  UPopover: { template: '<div><slot /><slot name="content" /></div>' },
  UModal: {
    props: ['open', 'title'],
    template: '<section v-if="open"><h2><slot name="title">{{ title }}</slot></h2><slot name="body" /><footer><slot name="footer" /></footer></section>',
  },
  UAlert: {
    props: ['title', 'description', 'actions'],
    template: '<aside><h4>{{ title }}</h4><p>{{ description }}</p><button v-for="action in actions" :key="action.label" @click="action.onClick">{{ action.label }}</button></aside>',
  },
  UButton: {
    props: ['label', 'icon', 'disabled', 'loading'],
    template: '<button :disabled="disabled || loading" :data-icon="icon">{{ label }}<slot /><slot name="leading" /><slot name="trailing" /></button>',
  },
  UInput: {
    props: ['modelValue', 'disabled'],
    emits: ['update:modelValue'],
    template: '<input :value="modelValue" :disabled="disabled" @input="$emit(\'update:modelValue\', $event.target.value)" />',
  },
  TextInput: {
    props: ['form', 'name', 'disabled'],
    template: '<input v-model="form[name]" :name="name" :disabled="disabled" />',
  },
  VForm: { template: '<div><slot /></div>' },
  UTooltip: { template: '<span><slot /></span>' },
  TrackClick: { template: '<span><slot /></span>' },
}

function useTier(tier: keyof typeof FALLBACK_PLAN_MATRIX.tiers, domains: string[] = []) {
  workspace.value = {
    id: 1, name: 'Existing workspace', is_admin: true, plan_tier: tier,
    features: { ...FALLBACK_PLAN_MATRIX.tiers[tier].features },
    limits: { ...FALLBACK_PLAN_MATRIX.tiers[tier].limits },
    custom_domains: domains,
  }
}

async function renderDomains() {
  const wrapper = mount(Domains, { global: { stubs } })
  await flushPromises()
  return wrapper
}

function renderCreate() {
  return mount(CreateWorkspaceModal, {
    props: { modelValue: true },
    global: { stubs, mocks: { $t: t } },
  })
}

function renderDropdown() {
  return mount(WorkspaceDropdown, {
    global: {
      mocks: { $t: t },
      stubs: {
        ...stubs,
        WorkspaceIcon: true,
        ScrollableContainer: { template: '<div><slot /></div>' },
        CreateWorkspaceModal: {
          props: ['modelValue'],
          template: '<div data-create-modal :data-open="modelValue" />',
        },
        WorkspacesSettingsInviteUser: {
          props: ['modelValue'],
          template: '<div data-invite-modal :data-open="modelValue" />',
        },
      },
    },
  })
}

beforeEach(() => {
  locale.value = 'en'
  useTier('free')
  user.value = { plan_tier: 'free' }
  workspaces.value = [{ id: 1, name: 'Existing workspace' }]
  matrix.value = structuredClone(FALLBACK_PLAN_MATRIX)
  billingEnabled.value = true
  domainService.value = true
  fullMode.value = true
  localActor.value = false
  Object.values(actions).forEach(action => action.mockReset())
  actions.saveDomains.mockResolvedValue({})
  actions.createWorkspace.mockResolvedValue({ workspace: { id: 2, name: 'New workspace' } })
  vi.stubGlobal('useI18n', () => ({ t, locale }))
  vi.stubGlobal('useAppStore', () => ({ setCurrentId: actions.setCurrentId }))
  vi.stubGlobal('useForms', () => ({ invalidateAll: actions.invalidate }))
})
afterEach(() => vi.unstubAllGlobals())

describe('workspace custom-domain numeric gates', () => {
  it.each(['en', 'he'] as const)('keeps the add input visible and offers Basic pricing in %s', async (language) => {
    locale.value = language
    const wrapper = await renderDomains()
    const addGate = wrapper.findAllComponents(PlanFeatureGate)[0]
    expect(wrapper.get('h3').text()).toContain(t('plan_limits.plan_labels.basic'))
    expect(wrapper.getComponent(ProTag).props('feature')).toBeNull()
    expect(addGate.props('feature')).toBeNull()
    expect(addGate.get('[inert]').find('input').exists()).toBe(true)
    expect(wrapper.get('input').attributes('disabled')).toBeUndefined()
    expect(addGate.get('button[aria-label]').attributes('aria-label')).toBe(t('plan_limits.feature_pricing_label', {
      feature: t('workspaces.settings.domains.add'), plan: t('plan_limits.plan_labels.basic'),
    }))
    await addGate.get('button[aria-label]').trigger('click')
    expect(actions.upgrade).toHaveBeenCalledWith(
      expect.objectContaining({ code: 'custom_domain', target_plan: 'basic' }), expect.any(Object),
    )
    expect(actions.saveDomains).not.toHaveBeenCalled()
    expect((wrapper.get('input').element as HTMLInputElement).value).toBe('')
  })

  it('offers Unlimited, not Basic or Pro, for a second domain and blocks draft changes', async () => {
    useTier('basic', ['existing.example.test'])
    const wrapper = await renderDomains()
    const addGate = wrapper.findAllComponents(PlanFeatureGate)[0]

    expect(addGate.text()).toContain('Unlimited')
    expect(addGate.get('button[aria-label]').attributes('aria-label')).toContain('Unlimited')
    await addGate.get('button[aria-label]').trigger('click')
    expect(actions.upgrade).toHaveBeenCalledWith(
      expect.objectContaining({ code: 'custom_domain', target_plan: 'enterprise' }), expect.any(Object),
    )
    expect(wrapper.text()).toContain('existing.example.test')
    expect(wrapper.findAll('[data-icon="i-heroicons-x-mark"]')).toHaveLength(1)
    expect(actions.saveDomains).not.toHaveBeenCalled()
  })

  it('preserves Basic domain creation and saving within the numeric allowance', async () => {
    useTier('basic')
    const wrapper = await renderDomains()
    await wrapper.get('input').setValue('forms.example.test')
    await wrapper.get('[data-icon="i-heroicons-plus"]').trigger('click')
    expect(wrapper.text()).toContain('forms.example.test')
    await wrapper.get('button[type="submit"]').trigger('click')
    await flushPromises()

    expect(actions.configureDomains).toHaveBeenCalledWith(1)
    expect(actions.saveDomains).toHaveBeenCalledWith({ custom_domains: ['forms.example.test'] })
    expect(actions.upgrade).not.toHaveBeenCalled()
  })

  it('retains prepared domains when upgrading unlocks another domain', async () => {
    useTier('basic')
    const wrapper = await renderDomains()
    await wrapper.get('input').setValue('first.example.test')
    await wrapper.get('[data-icon="i-heroicons-plus"]').trigger('click')
    workspace.value = {
      ...workspace.value,
      plan_tier: 'enterprise',
      features: { ...FALLBACK_PLAN_MATRIX.tiers.enterprise.features },
      limits: { ...FALLBACK_PLAN_MATRIX.tiers.enterprise.limits },
    }
    await flushPromises()
    expect(wrapper.text()).toContain('first.example.test')
    await wrapper.get('input').setValue('second.example.test')
    await wrapper.get('[data-icon="i-heroicons-plus"]').trigger('click')
    await wrapper.get('button[type="submit"]').trigger('click')
    await flushPromises()
    expect(actions.saveDomains).toHaveBeenCalledWith({
      custom_domains: ['first.example.test', 'second.example.test'],
    })
  })

  it('retains domains after a downgrade and leaves complete removal available', async () => {
    useTier('free', ['first.example.test', 'second.example.test'])
    const wrapper = await renderDomains()
    expect(wrapper.text()).toContain('first.example.test')
    expect(wrapper.text()).toContain('second.example.test')

    await wrapper.findAll('[data-icon="i-heroicons-x-mark"]')[0].trigger('click')
    const saveGate = wrapper.findAllComponents(PlanFeatureGate)[1]
    await saveGate.get('button[aria-label]').trigger('click')
    expect(actions.saveDomains).not.toHaveBeenCalled()
    await wrapper.get('[data-icon="i-heroicons-x-mark"]').trigger('click')
    expect(saveGate.find('[inert]').exists()).toBe(false)
    await wrapper.get('button[type="submit"]').trigger('click')
    await flushPromises()
    expect(actions.saveDomains).toHaveBeenCalledWith({ custom_domains: [] })
  })

  it.each([false, null])('does not offer a purchase when custom-domain service availability is %s', async (availability) => {
    domainService.value = availability
    useTier('basic', ['existing.example.test'])
    const wrapper = await renderDomains()

    expect(wrapper.findAllComponents(ProTag)).toHaveLength(0)
    expect(wrapper.get('input').attributes('disabled')).toBeDefined()
    expect(wrapper.find('[inert]').exists()).toBe(false)
    expect(wrapper.text()).toContain('existing.example.test')
    await wrapper.get('[data-icon="i-heroicons-x-mark"]').trigger('click')
    await wrapper.get('button[type="submit"]').trigger('click')
    expect(actions.saveDomains).toHaveBeenCalledWith({ custom_domains: [] })
    expect(actions.upgrade).not.toHaveBeenCalled()
  })
})

describe('workspace creation quotas and entry points', () => {
  it('shows a Pro badge at the Free cap and opens pricing instead of the create modal', async () => {
    const wrapper = renderDropdown()
    const button = wrapper.get('[data-testid="workspace-create-btn"]')
    expect(button.text()).toContain('Pro')
    expect(button.getComponent(ProTag).props('feature')).toBeNull()
    expect(button.findAll('button')).toHaveLength(0)
    expect(button.attributes('disabled')).toBeUndefined()
    await button.trigger('click')

    expect(wrapper.get('[data-create-modal]').attributes('data-open')).toBe('false')
    expect(actions.upgrade).toHaveBeenCalledWith(expect.objectContaining({
      feature: 'workspaces', current: 1, limit: 1, target_plan: 'pro',
    }))
    expect(actions.createWorkspace).not.toHaveBeenCalled()
  })

  it('uses the account tier rather than borrowing the selected workspace admin plan', async () => {
    useTier('pro')
    const wrapper = renderDropdown()
    await wrapper.get('[data-testid="workspace-create-btn"]').trigger('click')
    expect(wrapper.get('[data-create-modal]').attributes('data-open')).toBe('false')
    expect(actions.upgrade).toHaveBeenCalledWith(expect.objectContaining({ target_plan: 'pro', limit: 1 }))
  })

  it('uses the actual next qualifying tier when a paid numeric cap is reached', async () => {
    user.value.plan_tier = 'pro'
    useTier('pro')
    matrix.value.tiers.pro.limits.workspaces = 1
    const wrapper = renderDropdown()
    expect(wrapper.get('[data-testid="workspace-create-btn"]').text()).toContain('Unlimited')
    await wrapper.get('[data-testid="workspace-create-btn"]').trigger('click')
    expect(actions.upgrade).toHaveBeenCalledWith(expect.objectContaining({ target_plan: 'enterprise' }))
  })

  it('guards a directly opened creation dialog without mutating fields or submitting', async () => {
    const wrapper = renderCreate()
    const gate = wrapper.getComponent(PlanFeatureGate)
    expect(gate.props('feature')).toBeNull()
    expect(wrapper.findAllComponents(ProTag).every(badge => badge.props('feature') === null)).toBe(true)
    expect(gate.get('[inert]').find('input[name="name"]').exists()).toBe(true)
    expect(wrapper.get('input[name="name"]').attributes('disabled')).toBeUndefined()
    await gate.get('button[aria-label]').trigger('click')
    await wrapper.get('form').trigger('submit')
    await wrapper.get('footer button[type="submit"]').trigger('click')
    expect(actions.upgrade).toHaveBeenCalledTimes(3)
    expect(actions.createWorkspace).not.toHaveBeenCalled()
    expect((wrapper.get('input[name="name"]').element as HTMLInputElement).value).toBe('')
  })

  it('locks an open draft when its account reaches the cap without clearing it', async () => {
    user.value.plan_tier = 'pro'
    useTier('pro')
    const wrapper = renderCreate()
    await wrapper.get('input[name="name"]').setValue('Keep this draft')
    matrix.value.tiers.pro.limits.workspaces = 1
    await flushPromises()

    expect(wrapper.find('[inert]').exists()).toBe(true)
    expect((wrapper.get('input[name="name"]').element as HTMLInputElement).value).toBe('Keep this draft')
    await wrapper.get('form').trigger('submit')
    expect(actions.createWorkspace).not.toHaveBeenCalled()
  })

  it('preserves unlimited account creation even in a Free selected workspace', async () => {
    user.value.plan_tier = 'pro'
    const wrapper = renderCreate()
    expect(wrapper.find('[inert]').exists()).toBe(false)
    await wrapper.get('input[name="name"]').setValue('New workspace')
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(actions.createWorkspace).toHaveBeenCalledWith({ name: 'New workspace', emoji: '' })
    expect(actions.setCurrentId).toHaveBeenCalledWith(2)
    expect(actions.upgrade).not.toHaveBeenCalled()
  })

  it('keeps LocalActor and disabled-billing bypasses while preserving deployment-hidden creation', async () => {
    localActor.value = true
    const wrapper = renderDropdown()
    await wrapper.get('[data-testid="workspace-create-btn"]').trigger('click')
    expect(wrapper.get('[data-create-modal]').attributes('data-open')).toBe('true')
    expect(actions.upgrade).not.toHaveBeenCalled()

    localActor.value = false
    billingEnabled.value = false
    const create = renderCreate()
    expect(create.find('[inert]').exists()).toBe(false)
    fullMode.value = false
    await flushPromises()
    expect(wrapper.find('[data-testid="workspace-create-btn"]').exists()).toBe(false)
  })

  it('keeps invitations visible with Basic badges only for admins', async () => {
    const wrapper = renderDropdown()
    const invite = wrapper.findAll('button').find(button => button.text().includes(t('dashboard.workspace.invite_members')))!
    expect(invite.text()).toContain('Basic')
    await invite.trigger('click')
    expect(wrapper.get('[data-invite-modal]').attributes('data-open')).toBe('false')
    expect(actions.upgrade).toHaveBeenCalledWith(
      expect.objectContaining({ feature: 'team_invites', target_plan: 'basic' }), expect.any(Object),
    )
    workspace.value.is_admin = false
    await flushPromises()
    expect(wrapper.text()).not.toContain(t('dashboard.workspace.invite_members'))
  })
})
