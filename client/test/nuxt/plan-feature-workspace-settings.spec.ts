// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { computed, reactive, ref } from 'vue'
import { FALLBACK_PLAN_MATRIX } from '~/lib/billing/plan-matrix'
import { translateWith } from '../support/i18n'
import PlanFeatureGate from '~/components/app/PlanFeatureGate.vue'
import ProTag from '~/components/app/ProTag.vue'
import Emails from '~/components/workspaces/settings/Emails.vue'
import CustomCode from '~/components/workspaces/settings/CustomCode.vue'
import InviteUser from '~/components/workspaces/settings/InviteUser.vue'

enableAutoUnmount(afterEach)

const actions = vi.hoisted(() => ({
  save: vi.fn(), invite: vi.fn(), upgrade: vi.fn(), warning: vi.fn(),
  success: vi.fn(), error: vi.fn(), help: vi.fn(), invalidate: vi.fn(),
}))
const codeInputStub = vi.hoisted(() => ({
  name: 'CodeInput',
  props: ['form', 'name', 'label', 'help', 'disabled'],
  data: () => ({ fullscreen: false }),
  template: `<label>{{ label }}
    <textarea v-model="form[name]" :name="name" :disabled="disabled" /><span>{{ help }}</span>
    <button type="button" :data-fullscreen="name" @click="fullscreen = true">Fullscreen</button>
    <Teleport v-if="fullscreen" to="body"><textarea :data-fullscreen-editor="name" v-model="form[name]" /></Teleport>
  </label>`,
}))
const locale = ref<'en' | 'he'>('en')
const billingEnabled = ref(true)
const selfHosted = ref(false)
const allowSelfHostedCode = ref(false)
const matrix = ref(structuredClone(FALLBACK_PLAN_MATRIX))
const workspace = ref<Record<string, unknown>>({})
const t = (key: string, params?: Record<string, unknown>) => translateWith(locale.value, key, params)

vi.mock('~/composables/query/useCurrentWorkspace', () => ({
  useCurrentWorkspace: () => ({ current: workspace, currentId: computed(() => workspace.value.id) }),
}))
vi.mock('~/composables/query/useAuth', () => ({
  useAuth: () => ({ user: () => ({ data: ref({ active_license: null }) }) }),
}))
vi.mock('~/composables/query/useWorkspaces', () => ({
  useWorkspaces: () => ({ invalidateAll: actions.invalidate }),
}))
vi.mock('~/composables/query/useWorkspaceUsers', () => ({
  useWorkspaceUsers: () => ({
    addUser: () => ({ isPending: ref(false), mutateAsync: actions.invite }),
  }),
}))
vi.mock('~/composables/useFeatureFlag', () => ({
  useFeatureFlag: (key: string) => ({
    'billing.enabled': billingEnabled.value,
    self_hosted: selfHosted.value,
    'custom_code.enable_self_hosted': allowSelfHostedCode.value,
  })[key],
  useFeatureFlagRef: (key: string, fallback: unknown) => key === 'plans' ? matrix : ref(fallback),
}))
vi.mock('~/composables/usePlanLimitUpgrade', () => ({
  openPlanLimitUpgrade: actions.upgrade,
  handlePlanLimitError: () => false,
  isPlanLimitError: () => false,
}))
vi.mock('~/composables/useAppModals', () => ({
  useAppModals: () => ({ openSubscriptionModal: vi.fn(), openUserSettings: vi.fn() }),
}))
vi.mock('~/composables/useAlert', () => ({ useAlert: () => actions }))
vi.mock('~/composables/useCrisp', () => ({
  useCrisp: () => ({ isEnabled: true, openHelpdeskArticle: actions.help }),
}))
vi.mock('~/composables/useForm', () => ({
  useForm: (values: Record<string, unknown>) => {
    const form = reactive({ ...values, busy: false, put: actions.save, reset: vi.fn() })
    form.reset.mockImplementation(() => Object.assign(form, values))
    return form
  },
}))
vi.mock('~/components/forms/heavy/CodeInput.client.vue', () => ({ default: codeInputStub }))

const stubs = {
  VForm: { template: '<div><slot /></div>' },
  UModal: {
    props: ['open', 'title'],
    template: '<section v-if="open"><h2><slot name="title">{{ title }}</slot></h2><slot name="actions" /><slot name="body" /></section>',
  },
  UAlert: {
    props: ['title', 'description', 'actions'],
    template: `<aside><h4>{{ title }}</h4><p>{{ description }}</p><slot name="description" />
      <button v-for="action in actions" :key="action.label" @click="action.onClick">{{ action.label }}</button>
    </aside>`,
  },
  UButton: {
    props: ['label', 'disabled', 'loading'],
    template: '<button :disabled="disabled || loading">{{ label }}<slot /><slot name="trailing" /></button>',
  },
  TextInput: {
    props: ['form', 'name', 'label', 'disabled'],
    template: '<label>{{ label }}<input v-model="form[name]" :name="name" :disabled="disabled" /></label>',
  },
  CodeInput: codeInputStub,
  OptionSelectorInput: {
    props: ['form', 'name', 'options', 'disabled'],
    template: '<select v-model="form[name]" :name="name" :disabled="disabled"><option v-for="option in options" :key="option.name" :value="option.name">{{ option.label }}</option></select>',
  },
  FlatSelectInput: {
    props: ['form', 'name', 'options', 'disabled'],
    template: '<select v-model="form[name]" :name="name" :disabled="disabled"><option v-for="option in options" :key="option.value" :value="option.value">{{ option.name }}</option></select>',
  },
  UTooltip: { template: '<span><slot /></span>' },
  TrackClick: { template: '<span><slot /></span>' },
  NuxtLink: { template: '<a><slot /></a>' },
}

function useTier(tier: keyof typeof FALLBACK_PLAN_MATRIX.tiers) {
  workspace.value = {
    id: 1,
    is_admin: true,
    plan_tier: tier,
    features: { ...FALLBACK_PLAN_MATRIX.tiers[tier].features },
    limits: { ...FALLBACK_PLAN_MATRIX.tiers[tier].limits },
    custom_domains: ['forms.example.test'],
    settings: {
      email_settings: {
        host: 'smtp.saved.example.test', port: '587', encryption: 'tls',
        username: 'saved-user', password: 'saved-password', sender_address: 'sender@example.test',
      },
      custom_code: '<script>saved()</script>',
      custom_css: 'body { color: navy }',
    },
  }
}

function renderSettings(component: typeof Emails | typeof CustomCode) {
  return mount(component, { global: { stubs } })
}

function renderInvite() {
  return mount(InviteUser, {
    props: { modelValue: true },
    global: {
      stubs: { ...stubs, VForm: { template: '<form><slot /></form>' } },
    },
  })
}

it('preserves custom-code drafts when an upgrade refreshes workspace entitlements', async () => {
  useTier('pro')
  const wrapper = renderSettings(CustomCode)
  await wrapper.get('textarea[name="custom_code"]').setValue('<script>draft()</script>')
  await wrapper.get('textarea[name="custom_css"]').setValue('body { color: red }')
  workspace.value = {
    ...workspace.value, plan_tier: 'basic', features: { ...FALLBACK_PLAN_MATRIX.tiers.basic.features },
  }
  await flushPromises()
  workspace.value = {
    ...workspace.value, plan_tier: 'pro', features: { ...FALLBACK_PLAN_MATRIX.tiers.pro.features },
  }
  await flushPromises()
  expect((wrapper.get('textarea[name="custom_code"]').element as HTMLTextAreaElement).value).toBe('<script>draft()</script>')
  expect((wrapper.get('textarea[name="custom_css"]').element as HTMLTextAreaElement).value).toBe('body { color: red }')
  expect(actions.save).not.toHaveBeenCalled()
})

beforeEach(() => {
  useTier('free')
  locale.value = 'en'
  billingEnabled.value = true
  selfHosted.value = false
  allowSelfHostedCode.value = false
  matrix.value = structuredClone(FALLBACK_PLAN_MATRIX)
  Object.values(actions).forEach(action => action.mockReset())
  actions.save.mockResolvedValue({})
  actions.invite.mockResolvedValue({})
  vi.stubGlobal('useI18n', () => ({ t, locale }))
})
afterEach(() => vi.unstubAllGlobals())

describe('workspace SMTP plan discovery', () => {
  it.each(['en', 'he'] as const)('keeps saved settings readable and offers Pro without editing in %s', async (language) => {
    locale.value = language
    const wrapper = renderSettings(Emails)
    await flushPromises()
    const gate = wrapper.getComponent(PlanFeatureGate)

    expect(wrapper.get('h3').text()).toContain(t('plan_limits.plan_labels.pro'))
    expect(gate.get('[inert]').find('input[name="host"]').exists()).toBe(true)
    expect(wrapper.get('input[name="host"]').attributes('disabled')).toBeUndefined()
    expect((wrapper.get('input[name="host"]').element as HTMLInputElement).value).toBe('smtp.saved.example.test')

    await gate.get('button[aria-label]').trigger('click')
    expect(actions.upgrade).toHaveBeenCalledWith(
      expect.objectContaining({ feature: 'custom_smtp', target_plan: 'pro' }),
      expect.any(Object),
    )
    expect(actions.save).not.toHaveBeenCalled()
    expect((wrapper.get('input[name="host"]').element as HTMLInputElement).value).toBe('smtp.saved.example.test')

    await wrapper.findAll('button').find(button => button.text() === t('common.help'))!.trigger('click')
    expect(actions.help).toHaveBeenCalledOnce()
  })

  it('guards clear before resetting saved values and rejects a locked form submission', async () => {
    const wrapper = renderSettings(Emails)
    await wrapper.findAll('button').find(button => button.text() === t('workspaces.settings.emails.clear'))!.trigger('click')
    await wrapper.get('form').trigger('submit')

    expect(actions.upgrade).toHaveBeenCalledTimes(2)
    expect(actions.save).not.toHaveBeenCalled()
    expect((wrapper.get('input[name="host"]').element as HTMLInputElement).value).toBe('smtp.saved.example.test')
  })

  it('keeps normal Pro edits and clearing available', async () => {
    useTier('pro')
    const wrapper = renderSettings(Emails)
    expect(wrapper.find('[inert]').exists()).toBe(false)
    await wrapper.get('input[name="host"]').setValue('smtp.changed.example.test')
    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(actions.save).toHaveBeenCalledWith('/open/workspaces/1/email-settings', {
      data: expect.objectContaining({ host: 'smtp.changed.example.test' }),
    })
    await wrapper.findAll('button').find(button => button.text() === t('workspaces.settings.emails.clear'))!.trigger('click')
    expect(actions.save).toHaveBeenLastCalledWith('/open/workspaces/1/email-settings', {
      data: expect.objectContaining({ host: '', username: '', password: '' }),
    })
    expect(actions.upgrade).not.toHaveBeenCalled()
  })

  it('does not carry another workspace SMTP draft into a newly selected workspace', async () => {
    useTier('pro')
    const wrapper = renderSettings(Emails)
    await wrapper.get('input[name="host"]').setValue('old-draft.example.test')
    workspace.value = { ...workspace.value, id: 2, settings: {} }
    await flushPromises()

    expect((wrapper.get('input[name="host"]').element as HTMLInputElement).value).toBe('')
    expect(actions.save).not.toHaveBeenCalled()
  })
})

describe('workspace custom-code plan discovery', () => {
  it('keeps both editors readable with independent Pro badges and pricing activators', async () => {
    const wrapper = renderSettings(CustomCode)
    const gates = wrapper.findAllComponents(PlanFeatureGate)
    expect(wrapper.findAllComponents(ProTag)).toHaveLength(2)
    expect(wrapper.get('textarea[name="custom_code"]').attributes('disabled')).toBeUndefined()
    expect(wrapper.get('textarea[name="custom_css"]').attributes('disabled')).toBeUndefined()

    for (const feature of ['custom_code', 'custom_css']) {
      const gate = gates.find(item => item.props('feature') === feature)!
      expect(gate.get('[inert]').find('textarea').exists()).toBe(true)
      await gate.get('button[aria-label]').trigger('click')
      expect(actions.upgrade).toHaveBeenLastCalledWith(
        expect.objectContaining({ feature, target_plan: 'pro' }),
        expect.any(Object),
      )
    }
    await wrapper.get('form').trigger('submit')
    expect(actions.save).not.toHaveBeenCalled()
    expect((wrapper.get('textarea[name="custom_code"]').element as HTMLTextAreaElement).value).toBe('<script>saved()</script>')
    expect((wrapper.get('textarea[name="custom_css"]').element as HTMLTextAreaElement).value).toBe('body { color: navy }')
  })

  it('keeps the custom-domain prerequisite while allowing Pro CSS changes', async () => {
    useTier('pro')
    workspace.value.custom_domains = []
    const wrapper = renderSettings(CustomCode)

    expect(wrapper.find('[inert]').exists()).toBe(false)
    expect(wrapper.get('textarea[name="custom_code"]').attributes('disabled')).toBeDefined()
    expect(wrapper.get('textarea[name="custom_css"]').attributes('disabled')).toBeUndefined()
    await wrapper.get('textarea[name="custom_css"]').setValue('body { color: teal }')
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(actions.save).toHaveBeenCalledWith('/open/workspaces/1/custom-code-settings', {
      data: { custom_code: '<script>saved()</script>', custom_css: 'body { color: teal }' },
    })
    expect(actions.upgrade).not.toHaveBeenCalled()
  })

  it('does not sell deployment-disabled JavaScript as an available paid capability', () => {
    selfHosted.value = true
    workspace.value.custom_domains = []
    const wrapper = renderSettings(CustomCode)
    const codeGate = wrapper.findAllComponents(PlanFeatureGate).find(gate => gate.props('feature') === 'custom_code')!

    expect(codeGate.find('[inert]').exists()).toBe(false)
    expect(codeGate.get('textarea').attributes('disabled')).toBeDefined()
    expect(wrapper.findAllComponents(ProTag).map(tag => tag.props('feature'))).toEqual(['custom_css'])
    expect(wrapper.text()).toContain(t('workspaces.custom_code.code_help_selfhost_disabled'))
  })

  it('does not let a CSS override bypass the custom-code endpoint entitlement', async () => {
    workspace.value.features = { custom_css: true, custom_code: false }
    const wrapper = renderSettings(CustomCode)
    const cssGate = wrapper.findAllComponents(PlanFeatureGate).find(gate => gate.props('feature') === 'custom_css')!
    expect(cssGate.find('[inert]').exists()).toBe(true)
    await wrapper.get('form').trigger('submit')
    expect(actions.save).not.toHaveBeenCalled()
    expect(actions.upgrade).toHaveBeenCalledWith(
      expect.objectContaining({ feature: 'custom_code' }), expect.any(Object),
    )
  })

  it('closes already-open teleported editors when entitlement is revoked', async () => {
    useTier('pro')
    const wrapper = renderSettings(CustomCode)
    await wrapper.get('[data-fullscreen="custom_code"]').trigger('click')
    await wrapper.get('[data-fullscreen="custom_css"]').trigger('click')
    expect(document.querySelectorAll('[data-fullscreen-editor]')).toHaveLength(2)

    useTier('free')
    await flushPromises()
    expect(document.querySelectorAll('[data-fullscreen-editor]')).toHaveLength(0)
    expect(wrapper.findAll('[inert] textarea')).toHaveLength(2)
    expect((wrapper.get('textarea[name="custom_css"]').element as HTMLTextAreaElement).value).toBe('body { color: navy }')
    expect(actions.save).not.toHaveBeenCalled()
  })
})

describe('workspace custom code and protected signing', () => {
  function offeredWithoutCode() {
    useTier('pro')
    workspace.value.protected_signing_offered = true
    workspace.value.settings = { ...(workspace.value.settings as Record<string, unknown>), custom_code: '', custom_css: '' }
  }
  function answerWith(answer: unknown) {
    const open = vi.fn(() => Promise.resolve(answer))
    vi.stubGlobal('useOverlay', () => ({ create: () => ({ open }) }))
    return open
  }
  async function saveCss(value: string) {
    const wrapper = renderSettings(CustomCode)
    await wrapper.get('textarea[name="custom_css"]').setValue(value)
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    return wrapper
  }

  it('asks before the first workspace code runs and saves only after a yes', async () => {
    offeredWithoutCode()
    const declined = answerWith(false)
    ;(await saveCss('body { color: teal }')).unmount()
    expect(declined).toHaveBeenCalledWith(expect.objectContaining({ message: t('evidence.custom_code_notice.confirm_workspace') }))
    expect(actions.save).not.toHaveBeenCalled()

    const accepted = answerWith(true)
    await saveCss('body { color: teal }')
    expect(accepted).toHaveBeenCalledTimes(1)
    expect(actions.save).toHaveBeenCalledWith('/open/workspaces/1/custom-code-settings', {
      data: { custom_code: null, custom_css: 'body { color: teal }' },
    })
  })

  it('saves without asking when code already runs or protected signing is not offered', async () => {
    useTier('pro')
    workspace.value.protected_signing_offered = true
    const alreadyRunning = answerWith(true)
    ;(await saveCss('body { color: teal }')).unmount()
    expect(alreadyRunning).not.toHaveBeenCalled()
    expect(actions.save).toHaveBeenCalledTimes(1)

    offeredWithoutCode()
    workspace.value.protected_signing_offered = false
    const notOffered = answerWith(true)
    await saveCss('body { color: teal }')
    expect(notOffered).not.toHaveBeenCalled()
    expect(actions.save).toHaveBeenCalledTimes(2)
  })
})

describe('workspace invitation plan discovery', () => {
  it('shows the form and Basic badge but blocks edits and invitation submission', async () => {
    const wrapper = renderInvite()
    const gate = wrapper.getComponent(PlanFeatureGate)
    expect(wrapper.get('h2').text()).toContain('Basic')
    expect(gate.get('[inert]').find('input[name="email"]').exists()).toBe(true)
    expect(wrapper.get('input').attributes('disabled')).toBeUndefined()
    expect(wrapper.get('select').attributes('disabled')).toBeUndefined()

    await gate.get('button[aria-label]').trigger('click')
    await wrapper.get('form').trigger('submit')
    expect(actions.upgrade).toHaveBeenCalledTimes(2)
    expect(actions.upgrade).toHaveBeenLastCalledWith(
      expect.objectContaining({ feature: 'team_invites', code: 'team_seats', target_plan: 'basic' }),
      expect.any(Object),
    )
    expect(actions.invite).not.toHaveBeenCalled()
    expect((wrapper.get('input').element as HTMLInputElement).value).toBe('')
  })

  it('preserves an entered invitation when a downgrade locks it', async () => {
    useTier('basic')
    const wrapper = renderInvite()
    await wrapper.get('input[name="email"]').setValue('draft@example.test')
    await wrapper.get('select').setValue('admin')
    useTier('free')
    await flushPromises()

    expect(wrapper.find('[inert]').exists()).toBe(true)
    expect((wrapper.get('input').element as HTMLInputElement).value).toBe('draft@example.test')
    expect((wrapper.get('select').element as HTMLSelectElement).value).toBe('admin')
    await wrapper.get('form').trigger('submit')
    expect(actions.invite).not.toHaveBeenCalled()
    expect(actions.upgrade).toHaveBeenCalledOnce()
  })

  it('does not route a missing admin permission to pricing', async () => {
    workspace.value.is_admin = false
    const wrapper = renderInvite()
    expect(wrapper.get('input').attributes('disabled')).toBeDefined()
    expect(wrapper.find('[inert]').exists()).toBe(false)
    await wrapper.get('form').trigger('submit')
    expect(actions.warning).toHaveBeenCalledWith(t('workspaces.settings.members.permissions_changed'))
    expect(actions.upgrade).not.toHaveBeenCalled()
    expect(actions.invite).not.toHaveBeenCalled()
  })

  it.each(['basic', 'pro', 'enterprise'] as const)('keeps %s invitations working', async (tier) => {
    useTier(tier)
    const wrapper = renderInvite()
    expect(wrapper.find('[inert]').exists()).toBe(false)
    await wrapper.get('input[name="email"]').setValue('member@example.test')
    await wrapper.get('select').setValue('admin')
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(actions.invite).toHaveBeenCalledWith({ workspaceId: 1, email: 'member@example.test', role: 'admin' })
    expect(actions.upgrade).not.toHaveBeenCalled()
  })
})
