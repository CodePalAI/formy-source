// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { ref } from 'vue'
import SigningFlowStepRow from '../../components/signing/SigningFlowStepRow.vue'
import SigningFlowBuilder from '../../components/signing/SigningFlowBuilder.vue'
import AiChatSigningRoundCard from '../../components/open/forms/components/form-components/AiChatSigningRoundCard.vue'
import hebrew from '../../i18n/lang/he.json'
import english from '../../i18n/lang/en.json'

/**
 * Optional signing steps and signers who share an address, as an owner sets
 * them up.
 *
 * The labels here are quoted by support copy, so the Hebrew is asserted as
 * written rather than through its key: a reworded switch would leave the help
 * centre describing a control that no longer exists.
 */
const api = vi.hoisted(() => ({ get: vi.fn(), update: vi.fn() }))
vi.mock('~/api/signing', () => ({ signingApi: { steps: api } }))
vi.mock('~/composables/useAlert', () => ({ useAlert: () => ({ error: vi.fn(), success: vi.fn() }) }))

const workspace = ref<Record<string, unknown>>({ id: 1, plan_tier: 'lite' })
vi.mock('~/composables/query/useCurrentWorkspace', () => ({
  useCurrentWorkspace: () => ({ current: workspace }),
}))
vi.mock('~/composables/usePlanLimitUpgrade', () => ({
  openPlanLimitUpgrade: vi.fn(),
  handlePlanLimitError: () => false,
}))
vi.mock('~/composables/useAppModals', () => ({
  useAppModals: () => ({ openSubscriptionModal: vi.fn() }),
}))

const locale = ref<'he' | 'en'>('he')
const translate = (key: string, params: Record<string, unknown> = {}) => {
  const bundle = locale.value === 'he' ? hebrew : english
  const value = key.split('.').reduce<unknown>((node, part) =>
    node && typeof node === 'object' ? Reflect.get(node, part) : undefined, bundle)
  if (typeof value !== 'string') throw new Error(`Missing ${locale.value} translation: ${key}`)
  return value.replace(/\{(\w+)\}/g, (_, name) => String(params[name] ?? `{${name}}`))
}

vi.stubGlobal('useI18n', () => ({ t: translate, locale }))
vi.mock('vue-i18n', async (importOriginal) => ({
  ...await importOriginal<typeof import('vue-i18n')>(),
  useI18n: () => ({ t: translate, locale }),
}))

const toggleStub = {
  props: ['modelValue', 'name', 'label', 'help'],
  emits: ['update:modelValue'],
  template: `<label data-toggle>
    <input type="checkbox" role="switch" :name="name" :checked="modelValue" @change="$emit('update:modelValue', $event.target.checked)" />
    <span data-toggle-label>{{ label }}</span><span data-toggle-help>{{ help }}</span>
  </label>`,
}

const rowStubs = {
  UFormField: { template: '<div><slot /><slot name="help" /></div>' },
  UInput: { props: ['modelValue'], template: '<input :value="modelValue" />' },
  USelect: { props: ['modelValue', 'items'], template: '<select />' },
  URadioGroup: { template: '<div />' },
  UCollapsible: { template: '<div><slot /><slot name="content" /></div>' },
  UButton: { template: '<button type="button"><slot /></button>' },
  UAlert: { props: ['title'], template: '<div class="alert">{{ title }}</div>' },
  UIcon: { template: '<i />' },
  UCheckbox: {
    props: ['modelValue', 'label'],
    emits: ['update:modelValue'],
    template: '<label><input type="checkbox" data-otp :checked="modelValue" @change="$emit(\'update:modelValue\', $event.target.checked)" />{{ label }}</label>',
  },
  UTooltip: { template: '<span><slot /></span>' },
  PlanFeatureGate: { template: '<div><slot /></div>' },
  ToggleSwitchInput: toggleStub,
}

const fieldStep = {
  routing_order: 2,
  action: 'sign',
  assignment_mode: 'from_field',
  assigned_field_id: 'owner_two_email',
  assigned_email: '',
  delivery_channel: 'email',
  assigned_phone: null,
  assigned_phone_field_id: null,
  require_identity_verification: false,
}

const emailFields = [
  { id: 'owner_one_email', name: 'Owner email', required: true },
  { id: 'owner_two_email', name: 'Second owner email', required: false },
]

const mounted: ReturnType<typeof mount>[] = []
const mountRow = (step: Record<string, unknown> = {}) => {
  const wrapper = mount(SigningFlowStepRow, {
    props: { step: { ...fieldStep, ...step }, index: 1, emailFields, phoneFields: [] },
    global: { stubs: rowStubs, mocks: { $t: translate } },
  })
  mounted.push(wrapper)
  return wrapper
}

beforeEach(() => {
  locale.value = 'he'
  workspace.value = { id: 1, plan_tier: 'lite' }
  useState('featureFlags', () => ({})).value = {}
  api.get.mockReset()
  api.update.mockReset()
})
afterEach(() => mounted.splice(0).forEach(wrapper => wrapper.unmount()))

describe('the optional-step switch on a step row', () => {
  it('is offered, with its help, on a step whose address comes from an answer', () => {
    const wrapper = mountRow()
    const block = wrapper.get('[data-testid="signing-step-optional"]')
    expect(block.get('[data-toggle-label]').text()).toBe('שלב רשות')
    expect(block.get('[data-toggle-help]').text())
      .toBe('אם שדה המייל של החותם ריק, מדלגים עליו וממשיכים לשלב הבא')
  })

  it('uses the agreed English wording', () => {
    locale.value = 'en'
    const block = mountRow().get('[data-testid="signing-step-optional"]')
    expect(block.get('[data-toggle-label]').text()).toBe('Optional step')
    expect(block.get('[data-toggle-help]').text())
      .toBe('If the signer\'s email field is empty, the step is skipped and the round moves on')
  })

  // A fixed address and the respondent's own address are always there, so
  // the switch would describe a skip that can never happen.
  it.each(['fixed', 'recipient'])('is not offered on a %s step', (mode) => {
    const wrapper = mountRow({ assignment_mode: mode, assigned_field_id: null, assigned_email: 'a@example.test' })
    expect(wrapper.find('[data-testid="signing-step-optional"]').exists()).toBe(false)
  })

  it('is offered for every action, a copy included', () => {
    for (const action of ['sign', 'approve', 'acknowledge', 'cc']) {
      expect(mountRow({ action }).find('[data-testid="signing-step-optional"]').exists()).toBe(true)
    }
  })

  it('reports the switch as a boolean patch', async () => {
    const wrapper = mountRow()
    await wrapper.get('[data-testid="signing-step-optional"] input').setValue(true)
    expect(wrapper.emitted('update')?.at(-1)).toEqual([{ is_optional: true }])

    const optional = mountRow({ is_optional: true })
    expect((optional.get('[data-testid="signing-step-optional"] input').element as HTMLInputElement).checked).toBe(true)
    await optional.get('[data-testid="signing-step-optional"] input').setValue(false)
    expect(optional.emitted('update')?.at(-1)).toEqual([{ is_optional: false }])
  })

  it('warns that an optional step on a required field will never be skipped', () => {
    const warning = '[data-testid="signing-step-optional-required-field"]'
    const required = mountRow({ is_optional: true, assigned_field_id: 'owner_one_email' })
    expect(required.get(warning).text()).toBe('השדה מוגדר כחובה, ולכן השלב לעולם לא ידולג')

    expect(mountRow({ is_optional: false, assigned_field_id: 'owner_one_email' }).find(warning).exists()).toBe(false)
    expect(mountRow({ is_optional: true }).find(warning).exists()).toBe(false)
  })

  it('shows a validation error from the server next to the switch', () => {
    const wrapper = mount(SigningFlowStepRow, {
      props: {
        step: { ...fieldStep, is_optional: true },
        index: 1,
        emailFields,
        errors: { is_optional: 'Only a step whose address comes from a form field can be optional.' },
      },
      global: { stubs: rowStubs, mocks: { $t: translate } },
    })
    mounted.push(wrapper)
    expect(wrapper.get('[data-testid="signing-step-optional"] [role="alert"]').text())
      .toBe('Only a step whose address comes from a form field can be optional.')
  })

  it('discloses that a shared mailbox gets its code by text message once a code is required', () => {
    const note = '[data-testid="signing-step-otp-shared-note"]'
    expect(mountRow({ require_identity_verification: false }).find(note).exists()).toBe(false)
    expect(mountRow({ require_identity_verification: true }).get(note).text())
      .toBe('חותמים שמשתמשים באותו מייל ויש להם טלפון יקבלו את הקוד ב-SMS (צורך קרדיט הודעות)')
    expect(mountRow({ require_identity_verification: true, action: 'cc' }).find(note).exists()).toBe(false)
  })
})

const builderStep = (overrides: Record<string, unknown>) => ({
  routing_order: 1,
  action: 'sign',
  assignment_mode: 'fixed',
  delivery_channel: 'email',
  assigned_email: null,
  assigned_phone: null,
  assigned_phone_field_id: null,
  assigned_name: null,
  assigned_field_id: null,
  assigned_locale: 'he',
  label: null,
  can_request_changes: true,
  require_identity_verification: false,
  reminder_after_hours: 72,
  expires_after_hours: 336,
  is_optional: false,
  ...overrides,
})

const mountBuilder = async (steps: Record<string, unknown>[]) => {
  api.get.mockResolvedValue({
    definition_revision: 1,
    etag: '"form-43-v1"',
    signing_flow_enabled: true,
    notify_respondent: true,
    max_steps: 5,
    start_conditions: null,
    steps,
  })
  const wrapper = mount(SigningFlowBuilder, {
    props: {
      form: {
        id: 43,
        definition_revision: 1,
        etag: '"form-43-v1"',
        properties: [
          { id: 'owner_one_email', type: 'email', name: 'Owner email', required: true },
          { id: 'owner_two_email', type: 'email', name: 'Second owner email' },
        ],
      },
    },
    global: {
      stubs: {
        UButton: { props: ['disabled', 'loading'], template: '<button type="button" :disabled="disabled || loading"><slot /></button>' },
        ToggleSwitchInput: toggleStub,
        ConditionEditor: { template: '<div />' },
        UAlert: { props: ['title', 'description'], template: '<div>{{ title }}</div>' },
        SigningFlowStepRow: { props: ['step', 'index', 'errors', 'emailFields'], template: '<div data-step-row />' },
        Icon: { template: '<i />' },
        UIcon: { template: '<i />' },
        UTooltip: { template: '<span><slot /></span>' },
      },
      mocks: { $t: translate },
    },
  })
  mounted.push(wrapper)
  await flushPromises()
  return wrapper
}

describe('the signing chain preview', () => {
  it('marks an optional step and leaves a required one as it was', async () => {
    const wrapper = await mountBuilder([
      builderStep({ routing_order: 1, assignment_mode: 'from_field', assigned_field_id: 'owner_one_email', label: 'First owner' }),
      builderStep({ routing_order: 2, assignment_mode: 'from_field', assigned_field_id: 'owner_two_email', label: 'Second owner', is_optional: true }),
    ])
    const preview = wrapper.findAll('[data-testid="signing-chain-preview-step"]').map(node => node.text())
    expect(preview).toHaveLength(2)
    expect(preview[0]).toContain('First owner')
    expect(preview[0]).not.toContain('(רשות)')
    expect(preview[1]).toContain('Second owner')
    expect(preview[1]).toContain('(רשות)')
  })

  it('ignores a stale flag left on a step that no longer takes its address from an answer', async () => {
    const wrapper = await mountBuilder([
      builderStep({ assigned_email: 'manager@example.test', label: 'Manager', is_optional: true }),
    ])
    expect(wrapper.get('[data-testid="signing-chain-preview-step"]').text()).not.toContain('(רשות)')
  })

  it('explains, without blocking, several steps that go to one address', async () => {
    const note = '[data-testid="signing-shared-fixed-email-note"]'
    const shared = await mountBuilder([
      builderStep({ routing_order: 1, assigned_email: 'Family@Example.test', label: 'First owner' }),
      builderStep({ routing_order: 2, assigned_email: ' family@example.test ', label: 'Second owner' }),
    ])
    expect(shared.get(note).text())
      .toBe('כמה שלבים נשלחים לאותה כתובת. כל חותם יקבל קישור משלו ויאשר את שמו לפני החתימה.')
    expect(shared.get(note).attributes('role')).toBe('note')

    const copyOnly = await mountBuilder([
      builderStep({ routing_order: 1, assigned_email: 'family@example.test' }),
      builderStep({ routing_order: 2, assigned_email: 'family@example.test', action: 'cc' }),
    ])
    expect(copyOnly.find(note).exists()).toBe(false)

    const distinct = await mountBuilder([
      builderStep({ routing_order: 1, assigned_email: 'one@example.test' }),
      builderStep({ routing_order: 2, assigned_email: 'two@example.test' }),
    ])
    expect(distinct.find(note).exists()).toBe(false)
  })
})

describe('a signing round the assistant prepared', () => {
  it('keeps the optional mark apart from who the step goes to', () => {
    const wrapper = mount(AiChatSigningRoundCard, {
      props: {
        round: {
          status: 'pending',
          enabled: true,
          metered: true,
          removed: [],
          steps: [
            { display: { action: 'sign', label: null, name: null, email: null, field: 'Second owner email', me: false, respondent: false, optional: true } },
          ],
        },
      },
      global: { stubs: rowStubs, mocks: { $t: translate } },
    })
    mounted.push(wrapper)

    // Vue drops a leading space inside an element, so the suffix carries a
    // non-breaking one rather than running into the address it follows.
    expect(wrapper.get('[data-testid="ai-chat-signing-round-step"]').text()).toMatch(/Second owner email[^\u00a0]*\u00a0\(רשות\)$/)
  })
})
