// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { nextTick, ref } from 'vue'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import SigningFlowBuilder from '../../components/signing/SigningFlowBuilder.vue'
import hebrew from '../../i18n/lang/he.json'
import english from '../../i18n/lang/en.json'

const api = vi.hoisted(() => ({ get: vi.fn(), update: vi.fn() }))
const alerts = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }))
const openUpgrade = vi.hoisted(() => vi.fn())
const billingEnabled = ref(false)
const workspace = ref<Record<string, unknown>>({ id: 1, plan_tier: 'free' })

vi.mock('~/api/signing', () => ({ signingApi: { steps: api } }))
vi.mock('~/composables/useAlert', () => ({ useAlert: () => alerts }))
vi.mock('~/composables/query/useCurrentWorkspace', () => ({
  useCurrentWorkspace: () => ({ current: workspace }),
}))
vi.mock('~/composables/useFeatureFlag', () => ({
  useFeatureFlag: (key: string) => key === 'billing.enabled' && billingEnabled.value,
  useFeatureFlagRef: (key: string, fallback: unknown) => key === 'billing.enabled' ? billingEnabled : ref(fallback),
}))
vi.mock('~/composables/usePlanLimitUpgrade', () => ({
  openPlanLimitUpgrade: (...args: unknown[]) => openUpgrade(...args),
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

type Action = 'sign' | 'approve' | 'acknowledge' | 'cc'
const roles: Action[] = ['sign', 'approve', 'acknowledge', 'cc']
const step = (index: number, action: Action = 'approve') => ({
  routing_order: index + 1,
  action,
  assignment_mode: 'fixed',
  delivery_channel: 'email',
  assigned_email: `participant-${index}@example.test`,
  assigned_phone: null,
  assigned_phone_field_id: null,
  assigned_name: `Participant ${index}`,
  assigned_field_id: null,
  assigned_locale: 'he',
  label: `Role ${index}`,
  can_request_changes: true,
  require_identity_verification: false,
  reminder_after_hours: 72,
  expires_after_hours: 336,
})

const config = (maxSteps: number | null, count: number, formId = 43) => ({
  definition_revision: 1,
  etag: `"form-${formId}-v1"`,
  signing_flow_enabled: true,
  notify_respondent: true,
  max_steps: maxSteps,
  start_conditions: null,
  steps: Array.from({ length: count }, (_, index) => step(index)),
})

const stubs = {
  UButton: {
    props: ['disabled', 'loading'],
    template: '<button type="button" :disabled="disabled || loading"><slot /></button>',
  },
  ToggleSwitchInput: {
    props: ['modelValue', 'name', 'label'],
    emits: ['update:modelValue'],
    template: '<label><input type="checkbox" :name="name" :checked="modelValue" @change="$emit(\'update:modelValue\', $event.target.checked)" />{{ label }}</label>',
  },
  ConditionEditor: { props: ['modelValue'], template: '<div data-condition-editor />' },
  SigningFlowStepRow: {
    props: ['step', 'index', 'errors', 'canMoveUp', 'canMoveDown'],
    emits: ['remove', 'update', 'move-up', 'move-down'],
    template: `<div data-step-row>
      <button type="button" data-sign @click="$emit('update', { action: 'sign' })">Sign</button>
      <input aria-label="Participant label" :value="step.label" @input="$emit('update', { label: $event.target.value })" />
      <input type="checkbox" data-otp :checked="step.require_identity_verification" @change="$emit('update', { require_identity_verification: $event.target.checked })" />
      <span>{{ step.assigned_email }}</span><span>{{ errors.assigned_email }}</span>
      <button type="button" data-remove @click="$emit('remove')">Remove</button>
      <button type="button" data-move-up :disabled="!canMoveUp" @click="$emit('move-up')">Up</button>
      <button type="button" data-move-down :disabled="!canMoveDown" @click="$emit('move-down')">Down</button>
    </div>`,
  },
  Icon: { template: '<i />' },
  UIcon: { template: '<i />' },
  UTooltip: { template: '<span><slot /></span>' },
}

type Configuration = {
  definition_revision: number
  etag: string
  signing_flow_enabled: boolean
  notify_respondent: boolean
  send_signed_copy?: boolean
  respondent_outcome_email?: boolean
  respondent_email_field_id?: string | null
  max_steps: number | null
  start_conditions: object | null
  steps: Record<string, unknown>[]
}

const mounted: ReturnType<typeof mount>[] = []
async function mountBuilder(
  response: Configuration = config(null, 0),
  properties: { id: string; type: string; name?: string }[] = [],
) {
  api.get.mockResolvedValue(response)
  api.update.mockImplementation((id, payload) =>
    Promise.resolve({
      ...payload, max_steps: response.max_steps, definition_revision: payload.expected_revision + 1,
      etag: `"form-${id}-v${payload.expected_revision + 1}"`,
    }))
  const wrapper = mount(SigningFlowBuilder, {
    props: { form: { id: 43, properties, definition_revision: 1, etag: '"form-43-v1"' } },
    global: { stubs, mocks: { $t: translate } },
  })
  mounted.push(wrapper)
  await flushPromises()
  return wrapper
}

type Builder = Awaited<ReturnType<typeof mountBuilder>>
const button = (wrapper: Builder, key: string) => {
  const found = wrapper.findAll('button').find(item => item.text() === translate(key))
  if (!found) throw new Error(`Button not rendered: ${key}`)
  return found
}
const addButton = (wrapper: Builder) => button(wrapper, 'editor.signing.add_step')
const saveButton = (wrapper: Builder) => button(wrapper, 'editor.signing.save')
const rows = (wrapper: Builder) => wrapper.findAll('[data-step-row]')
const visibleErrors = (wrapper: Builder) => wrapper.findAll('[role="alert"]').map(item => item.text())
const withoutKeys = (wrapper: Builder) => wrapper.vm.steps.map(({ _key, ...value }: Record<string, unknown>) => value)

beforeEach(() => {
  vi.clearAllMocks()
  api.get.mockReset()
  api.update.mockReset()
  locale.value = 'he'
  billingEnabled.value = false
  workspace.value = { id: 1, plan_tier: 'free' }
})

afterEach(() => {
  mounted.splice(0).forEach(wrapper => wrapper.unmount())
})

describe('optional signing OTP configuration', () => {
  it('adds a signature step without OTP and saves an explicitly enabled choice', async () => {
    const wrapper = await mountBuilder()
    await addButton(wrapper).trigger('click')
    await wrapper.get('[data-sign]').trigger('click')
    expect(wrapper.vm.steps[0].action).toBe('sign')
    expect(wrapper.vm.steps[0].require_identity_verification).toBe(false)
    await wrapper.get('[data-otp]').setValue(true)
    await saveButton(wrapper).trigger('click')
    await flushPromises()
    expect(api.update).toHaveBeenCalledWith(43, expect.objectContaining({
      steps: [expect.objectContaining({ action: 'sign', require_identity_verification: true })],
    }))
  })

  it.each([true, false])('preserves saved verification=%s through an unrelated edit and allows toggling', async (value) => {
    const response = config(null, 1)
    response.steps[0].require_identity_verification = value
    const wrapper = await mountBuilder(response)
    await wrapper.get('[aria-label="Participant label"]').setValue('Changed role')
    expect(wrapper.vm.steps[0].require_identity_verification).toBe(value)
    await wrapper.get('[data-otp]').setValue(!value)
    await saveButton(wrapper).trigger('click')
    await flushPromises()
    expect(api.update).toHaveBeenCalledWith(43, expect.objectContaining({
      steps: [expect.objectContaining({ require_identity_verification: !value })],
    }))
  })
})

describe('discoverable signing participant upgrades', () => {
  it.each([
    { tier: 'free', limit: 3, next: 'lite' },
    { tier: 'lite', limit: 5, next: 'basic' },
    { tier: 'basic', limit: 10, next: 'pro' },
  ])('offers $next at the $tier cap without adding or losing participants', async ({ tier, limit, next }) => {
    billingEnabled.value = true
    workspace.value = { id: 1, plan_tier: tier }
    const wrapper = await mountBuilder(config(limit, limit))
    const add = wrapper.findAll('button').find(item => item.text().includes(translate('editor.signing.add_step')))!
    expect(add.attributes('disabled')).toBeUndefined()
    expect(add.text()).toContain(translate(`plan_limits.plan_labels.${next}`))
    await add.trigger('click')
    expect(openUpgrade).toHaveBeenCalledWith(expect.objectContaining({ code: 'signing_steps', target_plan: next }))
    expect(rows(wrapper)).toHaveLength(limit)
    expect(api.update).not.toHaveBeenCalled()
  })

  it('does not sell an upgrade beyond the platform configuration ceiling', async () => {
    billingEnabled.value = true
    workspace.value = { id: 1, plan_tier: 'pro' }
    const wrapper = await mountBuilder(config(null, 20))
    expect(addButton(wrapper).attributes('disabled')).toBeDefined()
    wrapper.vm.addStep()
    expect(rows(wrapper)).toHaveLength(20)
    expect(openUpgrade).not.toHaveBeenCalled()
  })
})

describe('configured participant ceiling in the signing-flow builder', () => {
  const limits = [
    { name: 'Free', nominal: 3, effective: 3 },
    { name: 'Lite', nominal: 5, effective: 5 },
    { name: 'Basic', nominal: 10, effective: 10 },
    { name: 'Pro', nominal: null, effective: 20 },
    { name: 'Unlimited', nominal: null, effective: 20 },
    { name: 'finite twenty', nominal: 20, effective: 20 },
    { name: 'finite above the operational ceiling', nominal: 25, effective: 20 },
  ]

  it.each(limits)('$name allows the final row but not an extra click or handler invocation', async ({ nominal, effective }) => {
    const wrapper = await mountBuilder(config(nominal, effective - 1))
    expect(wrapper.vm.maxSteps).toBe(nominal)
    expect(addButton(wrapper).attributes('disabled')).toBeUndefined()

    await addButton(wrapper).trigger('click')
    expect(rows(wrapper)).toHaveLength(effective)
    expect(addButton(wrapper).attributes('disabled')).toBeDefined()
    expect(saveButton(wrapper).attributes('disabled')).toBeUndefined()

    await addButton(wrapper).trigger('click')
    wrapper.vm.addStep()
    wrapper.vm.addStep()
    await nextTick()
    expect(rows(wrapper)).toHaveLength(effective)
    expect(alerts.error).toHaveBeenCalledTimes(2)
    expect(api.update).not.toHaveBeenCalled()

    await rows(wrapper)[effective - 1].get('[data-remove]').trigger('click')
    expect(rows(wrapper)).toHaveLength(effective - 1)
    expect(addButton(wrapper).attributes('disabled')).toBeUndefined()
    expect(visibleErrors(wrapper)).toEqual([])
    await addButton(wrapper).trigger('click')
    expect(rows(wrapper)).toHaveLength(effective)
    expect(wrapper.vm.maxSteps).toBe(nominal)
  })

  it('preserves a finite zero rather than treating it as unlimited', async () => {
    const wrapper = await mountBuilder(config(0, 0))
    expect(wrapper.vm.maxSteps).toBe(0)
    expect(addButton(wrapper).attributes('disabled')).toBeDefined()
    wrapper.vm.addStep()
    expect(wrapper.vm.steps).toEqual([])
    expect(alerts.error).toHaveBeenCalledWith(translate('editor.signing.step_limit', { max: 0 }))

    await saveButton(wrapper).trigger('click')
    await flushPromises()
    expect(api.update).toHaveBeenCalledWith(43, expect.objectContaining({ steps: [] }))
    expect(wrapper.vm.maxSteps).toBe(0)
  })

  it('binds the rendered null-plan boundary to the actual server validator maximum', async () => {
    const source = readFileSync(resolve(
      dirname(fileURLToPath(import.meta.url)),
      '../../../api/app/Http/Requests/Forms/UpdateSigningStepsRequest.php',
    ), 'utf8')
    const rule = source.match(/'steps'\s*=>\s*\[[^\]]*'max:(\d+)'/)
    expect(rule, 'server must retain an explicit maximum for the complete steps array').not.toBeNull()
    const serverLimit = Number(rule![1])
    const wrapper = await mountBuilder(config(null, serverLimit - 1))
    expect(addButton(wrapper).attributes('disabled')).toBeUndefined()
    await addButton(wrapper).trigger('click')
    expect(rows(wrapper)).toHaveLength(serverLimit)
    expect(addButton(wrapper).attributes('disabled')).toBeDefined()
    expect(wrapper.text()).toContain(translate('editor.signing.configuration_limit', { max: serverLimit }))
  })

  it.each(limits)('$name permits exact-cap edits, movement and saving all rows without altering the nominal limit', async ({ nominal, effective }) => {
    const response = config(nominal, effective)
    const wrapper = await mountBuilder(response)
    await rows(wrapper)[0].get('input').setValue('Edited participant')
    await rows(wrapper)[0].get('[data-move-down]').trigger('click')
    const expected = response.steps.map(value => ({ ...value }))
    expected[0].label = 'Edited participant'
    const [moved] = expected.splice(0, 1)
    expected.splice(1, 0, moved)
    expected.forEach((value, index) => { value.routing_order = index + 1 })

    await saveButton(wrapper).trigger('click')
    await flushPromises()
    expect(api.update).toHaveBeenCalledWith(43, {
      expected_revision: 1,
      signing_flow_enabled: true,
      notify_respondent: true,
      send_signed_copy: true,
      respondent_outcome_email: true,
      respondent_email_field_id: null,
      start_conditions: null,
      steps: expected,
    })
    expect(wrapper.vm.maxSteps).toBe(nominal)
    expect(rows(wrapper)).toHaveLength(effective)
    expect(wrapper.vm.saving).toBe(false)
    expect(wrapper.vm.savedAt).not.toBeNull()
    expect(alerts.success).toHaveBeenCalledWith(translate('editor.signing.saved'))
  })

  it.each([
    { nominal: null, count: 21, effective: 20, enabled: true },
    { nominal: null, count: 21, effective: 20, enabled: false },
    { nominal: 3, count: 5, effective: 3, enabled: true },
    { nominal: 3, count: 5, effective: 3, enabled: false },
    { nominal: 0, count: 1, effective: 0, enabled: true },
  ])('retains loaded $count rows under limit $nominal, including enabled=$enabled, until the owner removes them', async ({ nominal, count, effective, enabled }) => {
    const response = { ...config(nominal, count), signing_flow_enabled: enabled }
    const wrapper = await mountBuilder(response)
    const message = translate(
      effective < 20 ? 'editor.signing.step_limit' : 'editor.signing.configuration_limit',
      { max: effective },
    )
    expect(withoutKeys(wrapper)).toEqual(response.steps)
    expect(visibleErrors(wrapper)).toContain(message)
    wrapper.vm.addStep()
    expect(wrapper.vm.steps).toHaveLength(count)
    await saveButton(wrapper).trigger('click')
    await flushPromises()
    expect(api.update).not.toHaveBeenCalled()
    expect(wrapper.vm.saving).toBe(false)
    expect(wrapper.vm.savedAt).toBeNull()
    expect(alerts.success).not.toHaveBeenCalled()
    expect(alerts.error).toHaveBeenCalledWith(message)
    expect(withoutKeys(wrapper)).toEqual(response.steps)

    if (!enabled) {
      await wrapper.get('input[name="signing_flow_enabled"]').setValue(true)
    }
    expect(rows(wrapper)).toHaveLength(count)
    expect(addButton(wrapper).attributes('disabled')).toBeDefined()
    for (let index = count - 1; index >= effective; index--) {
      await rows(wrapper)[index].get('[data-remove]').trigger('click')
    }
    expect(withoutKeys(wrapper)).toEqual(response.steps.slice(0, effective))
    expect(visibleErrors(wrapper)).toEqual([])
    await saveButton(wrapper).trigger('click')
    await flushPromises()
    expect(api.update).toHaveBeenCalledWith(43, expect.objectContaining({
      steps: response.steps.slice(0, effective),
    }))
    expect(alerts.success).toHaveBeenCalledTimes(1)
  })

  it('reacts to a plan downgrade without discarding the existing configuration', async () => {
    const wrapper = await mountBuilder(config(null, 10))
    const original = withoutKeys(wrapper)
    api.get.mockResolvedValue(config(3, 10, 44))
    await wrapper.setProps({ form: { id: 44, properties: [] } })
    await flushPromises()
    expect(wrapper.vm.maxSteps).toBe(3)
    expect(withoutKeys(wrapper)).toEqual(original)
    expect(rows(wrapper)).toHaveLength(10)
    expect(visibleErrors(wrapper)).toContain(translate('editor.signing.step_limit', { max: 3 }))
    await saveButton(wrapper).trigger('click')
    expect(api.update).not.toHaveBeenCalled()
  })

  it('permits saving a disabled flow at the exact cap without deleting its participants', async () => {
    const response = { ...config(null, 20), signing_flow_enabled: false }
    const wrapper = await mountBuilder(response)
    expect(visibleErrors(wrapper)).toEqual([])
    await saveButton(wrapper).trigger('click')
    await flushPromises()
    expect(api.update).toHaveBeenCalledWith(43, {
      expected_revision: 1,
      signing_flow_enabled: false,
      notify_respondent: true,
      send_signed_copy: true,
      respondent_outcome_email: true,
      respondent_email_field_id: null,
      start_conditions: null,
      steps: response.steps,
    })
    expect(withoutKeys(wrapper)).toEqual(response.steps)
    expect(alerts.success).toHaveBeenCalledTimes(1)
  })

  it.each([
    { nominal: 3, actions: ['approve', 'acknowledge', 'cc'] as Action[] },
    { nominal: null, actions: Array.from({ length: 20 }, (_, index) => roles[index % roles.length]) },
  ])('counts all roles sharing one routing order under nominal $nominal, without adding the respondent', async ({ nominal, actions }) => {
    const response = {
      ...config(nominal, actions.length),
      steps: actions.map((action, index) => ({ ...step(index, action), routing_order: 1 })),
    }
    const wrapper = await mountBuilder(response, [{ id: 'respondent-signature', type: 'signature' }])
    expect(rows(wrapper)).toHaveLength(actions.length)
    expect(addButton(wrapper).attributes('disabled')).toBeDefined()
    expect(wrapper.vm.meteredCost).toBe(1)
    await saveButton(wrapper).trigger('click')
    await flushPromises()
    expect(api.update).toHaveBeenCalledWith(43, expect.objectContaining({ steps: response.steps }))
    expect(withoutKeys(wrapper)).toEqual(response.steps)
  })

  it.each(['he', 'en'] as const)('uses the %s operational disclosure only when the operational cap binds', async (language) => {
    locale.value = language
    const operational = await mountBuilder(config(null, 20))
    const operationalMessage = translate('editor.signing.configuration_limit', { max: 20 })
    expect(operational.text()).toContain(operationalMessage)
    expect(operationalMessage).toMatch(/תקרת השמירה הנוכחית|Current save limit/)
    expect(operationalMessage).toMatch(/מאשר קבלה|acknowledgement recipient/)
    expect(operationalMessage).toMatch(/נמען עותק|CC recipient/)
    expect(operationalMessage).toMatch(/נספר בנפרד|counts separately/)
    // Rounds run one step after another; the disclosure must not imply a parallel option.
    expect(operationalMessage).not.toMatch(/במקביל|parallel/)
    expect(operationalMessage).toMatch(/משיב הטופס המקורי אינו נספר|original respondent is excluded/)
    expect(operationalMessage).not.toMatch(/\{max\}|upgrade|שדרוג|unlimited/i)

    const lowerPlan = await mountBuilder(config(3, 3))
    expect(lowerPlan.text()).toContain(translate('editor.signing.step_limit', { max: 3 }))
    expect(lowerPlan.text()).not.toContain(operationalMessage)
  })
})

describe('participant-cap feedback does not change non-limit behavior', () => {
  it.each([
    { actions: ['approve', 'acknowledge', 'cc'] as Action[], respondentSigns: false, cost: 0 },
    { actions: ['sign', 'sign', 'approve'] as Action[], respondentSigns: false, cost: 1 },
    { actions: ['approve', 'acknowledge', 'cc'] as Action[], respondentSigns: true, cost: 1 },
  ])('keeps one-document accounting at $cost with respondent signing=$respondentSigns', async ({ actions, respondentSigns, cost }) => {
    const response = { ...config(3, 3), steps: actions.map((action, index) => step(index, action)) }
    const wrapper = await mountBuilder(response, respondentSigns ? [{ id: 'signature', type: 'signature' }] : [])
    expect(wrapper.vm.meteredCost).toBe(cost)
    expect(wrapper.text()).toContain(translate(cost ? 'editor.signing.cost_per_submission' : 'editor.signing.cost_none'))
  })

  it('preserves unfinished conditions, notification choice and all configured delivery/identity options', async () => {
    const conditions = { operatorIdentifier: 'and', children: [{ value: { property_meta: { id: 'budget', type: 'number' } } }] }
    const response = {
      ...config(3, 3),
      notify_respondent: false,
      start_conditions: conditions,
      steps: [
        { ...step(0, 'sign'), delivery_channel: 'sms', assigned_phone: '+972522345678', require_identity_verification: true },
        { ...step(1), assignment_mode: 'from_field', assigned_email: null, assigned_field_id: 'manager-email' },
        { ...step(2, 'cc'), can_request_changes: false },
      ],
    }
    const wrapper = await mountBuilder(response)
    expect(wrapper.vm.conditionsIncomplete).toBe(true)
    expect(wrapper.text()).toContain(translate('editor.signing.start_conditions_incomplete'))
    await saveButton(wrapper).trigger('click')
    await flushPromises()
    expect(api.update).toHaveBeenLastCalledWith(43, {
      expected_revision: 1,
      signing_flow_enabled: true,
      notify_respondent: false,
      send_signed_copy: true,
      respondent_outcome_email: true,
      respondent_email_field_id: null,
      start_conditions: conditions,
      steps: response.steps,
    })
    expect(wrapper.vm.conditional).toBe(true)
    expect(wrapper.vm.conditionsIncomplete).toBe(true)

    await wrapper.get('input[name="signing_flow_conditional"]').setValue(false)
    await saveButton(wrapper).trigger('click')
    await flushPromises()
    expect(api.update).toHaveBeenLastCalledWith(43, expect.objectContaining({
      expected_revision: 2, start_conditions: null, notify_respondent: false, steps: response.steps,
    }))
  })

  it('keeps approval/email defaults and field-source choices when adding the last available row', async () => {
    const wrapper = await mountBuilder(config(3, 2), [
      { id: 'email', type: 'email', name: 'Email' },
      { id: 'phone', type: 'phone_number', name: 'Phone' },
      { id: 'text', type: 'text', name: 'Text' },
    ])
    await addButton(wrapper).trigger('click')
    expect(wrapper.vm.steps[2]).toMatchObject({
      action: 'approve', routing_order: 3, assignment_mode: 'fixed',
      delivery_channel: 'email', assigned_email: '', can_request_changes: true,
      require_identity_verification: false,
    })
    expect(wrapper.vm.emailFields).toEqual([{ id: 'email', name: 'Email', required: false }])
    expect(wrapper.vm.phoneFields).toEqual([{ id: 'phone', name: 'Phone' }, { id: 'text', name: 'Text' }])
    expect(wrapper.vm.meteredCost).toBe(0)
  })

  it('keeps unrelated server errors while cap feedback appears and clears', async () => {
    const wrapper = await mountBuilder(config(null, 20))
    const serverMessage = 'כתובת הנמען אינה תקינה'
    api.update.mockRejectedValueOnce({
      status: 422,
      data: { errors: { steps: [serverMessage], 'steps.0.assigned_email': ['Email invalid'] } },
    })
    await saveButton(wrapper).trigger('click')
    await flushPromises()
    expect(visibleErrors(wrapper)).toContain(serverMessage)
    expect(rows(wrapper)[0].text()).toContain('Email invalid')
    expect(wrapper.vm.savedAt).toBeNull()
    expect(wrapper.vm.saving).toBe(false)
    expect(alerts.success).not.toHaveBeenCalled()

    wrapper.vm.addStep()
    expect(wrapper.vm.generalError).toBe(serverMessage)
    api.get.mockResolvedValue(config(3, 20, 44))
    await wrapper.setProps({ form: { id: 44, properties: [] } })
    await flushPromises()
    expect(visibleErrors(wrapper)).toEqual([
      translate('editor.signing.step_limit', { max: 3 }), serverMessage,
    ])
    await wrapper.get('input[name="signing_flow_enabled"]').setValue(false)
    await saveButton(wrapper).trigger('click')
    expect(api.update).toHaveBeenCalledTimes(1)
    expect(visibleErrors(wrapper)).toContain(serverMessage)
    await wrapper.get('input[name="signing_flow_enabled"]').setValue(true)
    for (let index = 19; index >= 3; index--) {
      await rows(wrapper)[index].get('[data-remove]').trigger('click')
    }
    expect(visibleErrors(wrapper)).toEqual([serverMessage])
    expect(wrapper.vm.fieldErrors).toEqual({
      steps: [serverMessage], 'steps.0.assigned_email': ['Email invalid'],
    })
  })

  it('preserves the ordinary network-failure path without reporting success', async () => {
    const wrapper = await mountBuilder(config(null, 20))
    api.update.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    await saveButton(wrapper).trigger('click')
    await flushPromises()
    expect(visibleErrors(wrapper)).toContain(translate('editor.signing.save_failed'))
    expect(wrapper.vm.saving).toBe(false)
    expect(wrapper.vm.savedAt).toBeNull()
    expect(alerts.success).not.toHaveBeenCalled()
  })

  it('does not retain a success state when a subsequent over-limit save is blocked', async () => {
    const wrapper = await mountBuilder(config(null, 20))
    await saveButton(wrapper).trigger('click')
    await flushPromises()
    expect(wrapper.vm.savedAt).not.toBeNull()
    api.get.mockResolvedValue(config(3, 20))
    await wrapper.setProps({ form: { id: 44, properties: [] } })
    await flushPromises()
    expect(wrapper.text()).not.toContain(translate('editor.signing.saved'))
    alerts.success.mockClear()
    await saveButton(wrapper).trigger('click')
    expect(api.update).toHaveBeenCalledTimes(1)
    expect(wrapper.vm.savedAt).toBeNull()
    expect(wrapper.vm.saving).toBe(false)
    expect(alerts.success).not.toHaveBeenCalled()
  })
})

describe('round end settings', () => {
  const toggleStub = {
    props: ['modelValue', 'name', 'label', 'help', 'disabled'],
    emits: ['update:modelValue'],
    template: '<label><input type="checkbox" :name="name" :checked="modelValue" :disabled="disabled" @change="$emit(\'update:modelValue\', $event.target.checked)" />{{ label }}<small :data-help-for="name">{{ help }}</small></label>',
  }
  const fieldStub = { props: ['label', 'error'], template: '<div><span>{{ label }}</span><slot /></div>' }
  const selectStub = {
    props: ['modelValue', 'items'],
    emits: ['update:modelValue'],
    template: '<select :value="modelValue ?? \'\'" @change="$emit(\'update:modelValue\', $event.target.value || null)"><option v-for="item in items" :key="item.value ?? \'\'" :value="item.value ?? \'\'">{{ item.label }}</option></select>',
  }
  const emailQuestions = [
    { id: 'name', type: 'text', name: 'Name' },
    { id: 'work_email', type: 'email', name: 'Work email' },
    { id: 'home_email', type: 'email', name: 'Home email' },
  ]

  const mountRoundEnd = async (
    response: Configuration,
    properties: { id: string; type: string; name?: string }[] = emailQuestions,
    form: Record<string, unknown> = {},
  ) => {
    api.get.mockResolvedValue(response)
    api.update.mockImplementation((id, payload) =>
      Promise.resolve({
        ...payload, max_steps: response.max_steps, definition_revision: payload.expected_revision + 1,
        etag: `"form-${id}-v${payload.expected_revision + 1}"`,
      }))
    const wrapper = mount(SigningFlowBuilder, {
      props: { form: { id: 43, properties, definition_revision: 1, etag: '"form-43-v1"', ...form } },
      global: {
        stubs: { ...stubs, ToggleSwitchInput: toggleStub, UFormField: fieldStub, USelect: selectStub },
        mocks: { $t: translate },
      },
    })
    mounted.push(wrapper)
    await flushPromises()
    return wrapper
  }
  const toggle = (wrapper: Builder, name: string) => wrapper.get(`input[name="${name}"]`).element as HTMLInputElement
  const help = (wrapper: Builder, name: string) => wrapper.get(`[data-help-for="${name}"]`).text()
  const addressSelect = '[data-testid="signing-respondent-email-field"] select'
  const missingHint = '[data-testid="signing-respondent-email-missing"]'
  const saveAndRead = async (wrapper: Builder) => {
    await saveButton(wrapper).trigger('click')
    await flushPromises()
    return api.update.mock.lastCall?.[1]
  }

  it('is a labelled group that sends the signed copy and tells the respondent by default', async () => {
    const wrapper = await mountRoundEnd(config(null, 1))
    const group = wrapper.get('[data-testid="signing-round-end"]')
    expect(group.attributes('role')).toBe('group')
    expect(wrapper.get(`[id="${group.attributes('aria-labelledby')}"]`).text()).toBe(translate('editor.signing.round_end_title'))
    expect(toggle(wrapper, 'signing_flow_send_signed_copy').checked).toBe(true)
    expect(toggle(wrapper, 'signing_flow_send_signed_copy').disabled).toBe(false)
    expect(help(wrapper, 'signing_flow_send_signed_copy')).toBe(translate('editor.signing.send_signed_copy_help'))
    expect(toggle(wrapper, 'signing_flow_respondent_outcome_email').checked).toBe(true)
    expect(help(wrapper, 'signing_flow_respondent_outcome_email')).toBe(translate('editor.signing.respondent_outcome_email_help'))
    expect(wrapper.findAll(`${addressSelect} option`).map(option => option.text())).toEqual([
      translate('editor.signing.respondent_email_field_auto'), 'Work email', 'Home email',
    ])
    expect(wrapper.find(missingHint).exists()).toBe(false)

    expect(await saveAndRead(wrapper)).toMatchObject({
      send_signed_copy: true, respondent_outcome_email: true, respondent_email_field_id: null,
    })
  })

  it('loads the saved choices and saves the owner\'s changes', async () => {
    const wrapper = await mountRoundEnd({
      ...config(null, 1), send_signed_copy: false, respondent_outcome_email: true, respondent_email_field_id: 'home_email',
    })
    expect(toggle(wrapper, 'signing_flow_send_signed_copy').checked).toBe(false)
    expect(wrapper.vm.respondentEmailFieldValue).toBe('home_email')

    await wrapper.get(addressSelect).setValue('work_email')
    expect(await saveAndRead(wrapper)).toMatchObject({
      send_signed_copy: false, respondent_outcome_email: true, respondent_email_field_id: 'work_email',
    })

    await wrapper.get('input[name="signing_flow_respondent_outcome_email"]').setValue(false)
    expect(wrapper.find(addressSelect).exists()).toBe(false)
    expect(await saveAndRead(wrapper)).toMatchObject({
      respondent_outcome_email: false, respondent_email_field_id: 'work_email',
    })
  })

  it('saves a deleted or retyped address question as automatic', async () => {
    const wrapper = await mountRoundEnd({ ...config(null, 1), respondent_email_field_id: 'name' })
    expect(wrapper.vm.respondentEmailFieldValue).toBeNull()
    expect(await saveAndRead(wrapper)).toMatchObject({ respondent_email_field_id: null })
  })

  it('shows a quiet hint instead of a dead control when the form has no email question', async () => {
    const wrapper = await mountRoundEnd(config(null, 1), [{ id: 'name', type: 'text', name: 'Name' }])
    expect(wrapper.find(addressSelect).exists()).toBe(false)
    expect(wrapper.get(missingHint).text()).toBe(translate('editor.signing.respondent_email_field_missing'))
    expect(wrapper.get(missingHint).attributes('role')).toBeUndefined()
    expect(visibleErrors(wrapper)).toEqual([])
  })

  it('disables the respondent email while the respondent is not told about the round', async () => {
    const wrapper = await mountRoundEnd({ ...config(null, 1), notify_respondent: false })
    expect(toggle(wrapper, 'signing_flow_respondent_outcome_email').disabled).toBe(true)
    expect(help(wrapper, 'signing_flow_respondent_outcome_email')).toBe(translate('editor.signing.respondent_outcome_email_off_help'))
    expect(wrapper.find(addressSelect).exists()).toBe(false)
    expect(wrapper.find(missingHint).exists()).toBe(false)

    await wrapper.get('input[name="signing_flow_notify_respondent"]').setValue(true)
    expect(toggle(wrapper, 'signing_flow_respondent_outcome_email').disabled).toBe(false)
    expect(wrapper.find(addressSelect).exists()).toBe(true)
  })

  it('explains that a protected questionnaire never mails the PDF, keeping the stored choice', async () => {
    const wrapper = await mountRoundEnd(config(null, 1), emailQuestions, { privacy_preset: 'protected' })
    expect(toggle(wrapper, 'signing_flow_send_signed_copy').disabled).toBe(true)
    expect(help(wrapper, 'signing_flow_send_signed_copy')).toBe(translate('editor.signing.send_signed_copy_protected_help'))
    expect(await saveAndRead(wrapper)).toMatchObject({ send_signed_copy: true })
  })

  it('speaks English in the English editor', async () => {
    locale.value = 'en'
    const wrapper = await mountRoundEnd(config(null, 1), [])
    expect(wrapper.get('[data-testid="signing-round-end"]').text()).toContain('When the round ends')
    expect(wrapper.get(missingHint).text()).toBe(english.editor.signing.respondent_email_field_missing)
  })
})
