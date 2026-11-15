// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { computed, ref } from 'vue'
import { FALLBACK_PLAN_MATRIX } from '~/lib/billing/plan-matrix'
import { translateWith } from '../support/i18n'
import PlanFeatureGate from '~/components/app/PlanFeatureGate.vue'
import ProTag from '~/components/app/ProTag.vue'
import Morning from '~/components/workspaces/settings/Morning.vue'
import MorningConnectFlow from '~/components/morning/MorningConnectFlow.vue'
import MorningConnectionCard from '~/components/morning/MorningConnectionCard.vue'
import Sso from '~/components/workspaces/settings/sso/index.vue'

enableAutoUnmount(afterEach)

const actions = vi.hoisted(() => ({
  upgrade: vi.fn(), warning: vi.fn(), success: vi.fn(), error: vi.fn(), confirm: vi.fn(), contact: vi.fn(),
}))
const connectionsApi = vi.hoisted(() => ({
  list: vi.fn(), test: vi.fn(), update: vi.fn(), delete: vi.fn(), disconnectImpact: vi.fn(),
  moveForms: vi.fn(), samplePreview: vi.fn(), requestSetup: vi.fn(),
}))
const connectApi = vi.hoisted(() => ({
  options: vi.fn(), request: vi.fn(), status: vi.fn(), cancel: vi.fn(), resend: vi.fn(),
}))
const workspace = ref<Record<string, unknown>>({})
const morningEnabled = ref(true)
const t = (key: string, params?: Record<string, unknown>) => translateWith('en', key, params)
const savedConnection = {
  id: 11, name: 'Saved accounting connection', environment: 'production', auth_mode: 'partner',
  morning_email: 'books@example.com', credential_fingerprint: 'abcd', status: 'plan_paused', is_usable: false,
  is_additional_key: false, forms_count: 2, last_verified_at: '2026-08-01T12:00:00Z',
}
const planDenied = {
  statusCode: 403,
  data: { type: 'plan_limit', code: 'morning_integration', feature: 'morning_integration', target_plan: 'basic' },
}
const deploymentDenied = { statusCode: 404, data: { type: 'integration_unavailable' } }
let visibility: DocumentVisibilityState = 'visible'

vi.mock('~/api/morning', () => ({ morningApi: { connections: connectionsApi, connect: connectApi } }))
vi.mock('~/composables/query/useCurrentWorkspace', () => ({
  useCurrentWorkspace: () => ({ current: workspace, currentId: computed(() => workspace.value.id) }),
}))
vi.mock('~/composables/useFeatureFlag', () => ({
  useFeatureFlag: () => true,
  useFeatureFlagRef: () => morningEnabled,
}))
vi.mock('~/composables/usePlanLimitUpgrade', async (importOriginal) => {
  const original = await importOriginal<typeof import('~/composables/usePlanLimitUpgrade')>()
  return { ...original, openPlanLimitUpgrade: actions.upgrade, handlePlanLimitError: () => false }
})
vi.mock('~/composables/useAlert', () => ({ useAlert: () => actions }))
vi.mock('~/composables/useCrisp', () => ({ useCrisp: () => ({ openAndShowChat: actions.contact }) }))
vi.mock('~/composables/useAppModals', () => ({
  useAppModals: () => ({ openSubscriptionModal: vi.fn() }),
}))

const stubs = {
  UButton: {
    props: ['label', 'disabled', 'loading', 'to'],
    template: '<a v-if="to" :href="to"><slot /></a><button v-else :disabled="disabled || loading"><slot />{{ label }}</button>',
  },
  UAlert: {
    props: ['title', 'description', 'actions'],
    template: '<aside><h4>{{ title }}</h4><p>{{ description }}</p><button v-for="action in actions" :key="action.label" @click="action.onClick">{{ action.label }}</button></aside>',
  },
  UModal: {
    props: ['open', 'title'],
    emits: ['update:open'],
    template: '<div v-if="open" role="dialog" :aria-label="title"><h2>{{ title }}</h2><slot name="body" /><footer><slot name="footer" /></footer></div>',
  },
  TextInput: {
    props: ['modelValue', 'name', 'label', 'disabled', 'nativeType'],
    emits: ['update:modelValue', 'input-filled'],
    template: '<label>{{ label }}<input :name="name" :type="nativeType" :value="modelValue" :disabled="disabled" @input="$emit(\'update:modelValue\', $event.target.value)" /></label>',
  },
  UBadge: { template: '<span><slot /></span>' },
  UIcon: true,
  USkeleton: true,
  UTooltip: { template: '<span><slot /></span>' },
  TrackClick: { template: '<span><slot /></span>' },
}

function useTier(tier: keyof typeof FALLBACK_PLAN_MATRIX.tiers, available = false) {
  workspace.value = {
    id: 1, is_admin: true, plan_tier: tier,
    features: { ...FALLBACK_PLAN_MATRIX.tiers[tier].features },
    morning_available: available,
  }
}

function renderMorning() {
  return mount(Morning, { global: { stubs } })
}

function button(wrapper: ReturnType<typeof renderMorning>, text: string) {
  return wrapper.findAll('button').find(candidate => candidate.text() === text)
}

async function disconnectThroughDialog(wrapper: ReturnType<typeof renderMorning>) {
  await button(wrapper, 'ניתוק')!.trigger('click')
  await flushPromises()
  const dialog = wrapper.get('[role="dialog"]')
  await dialog.findAll('button').find(candidate => candidate.text() === 'ניתוק')!.trigger('click')
  await flushPromises()
}

beforeEach(() => {
  useTier('free')
  visibility = 'visible'
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => visibility })
  morningEnabled.value = true
  Object.values(actions).forEach(action => action.mockReset())
  Object.values(connectionsApi).forEach(action => action.mockReset())
  Object.values(connectApi).forEach(action => action.mockReset())
  connectionsApi.list.mockResolvedValue({ data: [savedConnection] })
  connectionsApi.test.mockResolvedValue({})
  connectionsApi.update.mockResolvedValue({})
  connectionsApi.delete.mockResolvedValue({ message: 'החיבור הוסר מסביבת העבודה הזו.' })
  connectionsApi.disconnectImpact.mockResolvedValue({ data: { forms: [], forms_count: 0, active_forms_count: 0, uncertain_count: 0 } })
  connectApi.options.mockResolvedValue({ data: { mode: 'approval', environments: ['production'], staff: false, default_email: 'owner@example.com', attempt: null } })
  actions.confirm.mockImplementation((_message, callback) => callback())
  vi.stubGlobal('useI18n', () => ({ t, locale: ref('en') }))
})
afterEach(() => vi.unstubAllGlobals())

describe('workspace Morning plan and availability gates', () => {
  it('does not treat a false plan-required bit as an availability grant on a partial resource', async () => {
    useTier('basic')
    workspace.value.morning_plan_required = false
    delete workspace.value.morning_available
    const wrapper = renderMorning()
    await flushPromises()
    expect(button(wrapper, 'חיבור חשבון מורנינג נוסף')!.attributes('disabled')).toBeDefined()
    expect(wrapper.findComponent(ProTag).exists()).toBe(false)
    expect(actions.upgrade).not.toHaveBeenCalled()
    expect(connectApi.request).not.toHaveBeenCalled()

    workspace.value.morning_available = true
    await flushPromises()
    expect(button(wrapper, 'חיבור חשבון מורנינג נוסף')!.attributes('disabled')).toBeUndefined()
  })

  it.each([true, false])('offers Basic for stored connections when plan is required and the global flag is %s', async (enabled) => {
    workspace.value.morning_plan_required = true
    morningEnabled.value = enabled
    const wrapper = renderMorning()
    await flushPromises()

    expect(wrapper.get('h3').text()).toContain('Basic')
    expect(wrapper.text()).toContain(savedConnection.name)
    expect(wrapper.text()).toContain(savedConnection.morning_email)
    expect(wrapper.text()).toContain('המסלול הנוכחי לא כולל')
    expect(wrapper.text()).not.toContain('האינטגרציה מושבתת כרגע בשרת')

    const gate = wrapper.getComponent(PlanFeatureGate)
    expect(gate.get('[inert] button').attributes('disabled')).toBeUndefined()
    expect(gate.get('button[aria-label]').attributes('aria-label')).toContain('Basic')
    await gate.get('button[aria-label]').trigger('click')
    expect(actions.upgrade).toHaveBeenCalledWith(
      expect.objectContaining({ feature: 'morning_integration', target_plan: 'basic' }), expect.any(Object),
    )
    expect(connectApi.request).not.toHaveBeenCalled()
    expect(connectionsApi.test).not.toHaveBeenCalled()
    expect(wrapper.find('input').exists()).toBe(false)

    // Retreat always works: disconnect is outside every gate.
    const disconnect = button(wrapper, 'ניתוק')!
    expect(disconnect.element.closest('[inert]')).toBeNull()
    expect(disconnect.attributes('disabled')).toBeUndefined()
    await disconnectThroughDialog(wrapper)
    expect(connectionsApi.delete).toHaveBeenCalledWith(1, savedConnection.id)
    expect(actions.upgrade).toHaveBeenCalledTimes(1)
  })

  it('sells the upgrade to Basic for Morning now that a Morning account can be connected', async () => {
    // docs/morning-integration-runbook.md, "Switch-on checklist", item 5: with
    // connecting open, the prompt behind this action says Morning connects
    // from Basic by an approval email, and the action says so.
    workspace.value.morning_plan_required = true
    const wrapper = renderMorning()
    await flushPromises()

    const cta = t('plan_limits.scenarios.morning_integration.cta')
    expect(cta).toBe('Upgrade and connect Morning')
    expect(button(wrapper, cta)).toBeDefined()
    expect(wrapper.text()).not.toContain('Upgrade and request setup')
    await button(wrapper, cta)!.trigger('click')
    expect(actions.upgrade).toHaveBeenCalledWith(
      expect.objectContaining({ feature: 'morning_integration', target_plan: 'basic' }), expect.any(Object),
    )
  })

  it('keeps first-time setup discoverable when a plan-only denial overrides a stale global flag', async () => {
    workspace.value.morning_plan_required = true
    morningEnabled.value = false
    connectionsApi.list.mockResolvedValue({ data: [] })
    const wrapper = renderMorning()
    await flushPromises()

    const gate = wrapper.getComponent(PlanFeatureGate)
    expect(gate.get('[inert]').text()).toContain('חיבור חשבון מורנינג')
    expect(wrapper.get('h3').text()).toContain('Basic')
    await gate.get('button[aria-label]').trigger('click')
    expect(actions.upgrade).toHaveBeenCalledOnce()
    expect(connectApi.options).not.toHaveBeenCalled()
  })

  it.each([
    { reason: 'pilot exclusion', enabled: true },
    { reason: 'disabled deployment', enabled: false },
  ])('does not sell a plan for an authoritative $reason and preserves disconnect', async ({ enabled }) => {
    workspace.value.morning_plan_required = false
    morningEnabled.value = enabled
    const wrapper = renderMorning()
    await flushPromises()

    expect(wrapper.text()).toContain(savedConnection.name)
    expect(wrapper.findComponent(ProTag).exists()).toBe(false)
    expect(wrapper.find('[inert]').exists()).toBe(false)
    expect(wrapper.findAll('aside button')).toHaveLength(0)
    const gates = wrapper.findAllComponents(PlanFeatureGate)
    expect(gates).toHaveLength(enabled ? 1 : 0)
    for (const gate of gates) {
      expect(gate.get('button').attributes('disabled')).toBeDefined()
    }
    await disconnectThroughDialog(wrapper)
    expect(connectionsApi.delete).toHaveBeenCalledWith(1, savedConnection.id)
    expect(connectApi.request).not.toHaveBeenCalled()
    expect(connectionsApi.test).not.toHaveBeenCalled()
    expect(actions.upgrade).not.toHaveBeenCalled()
  })

  it('reacts to the plan-required bit and ignores stale plan denials unless the bit is absent', async () => {
    workspace.value.morning_plan_required = true
    const wrapper = renderMorning()
    await flushPromises()
    expect(wrapper.get('h3').text()).toContain('Basic')
    expect(connectionsApi.list).toHaveBeenCalledOnce()

    connectionsApi.list.mockRejectedValue(planDenied)
    workspace.value.morning_plan_required = false
    await flushPromises()
    expect(connectionsApi.list).toHaveBeenCalledTimes(2)
    expect(wrapper.findComponent(ProTag).exists()).toBe(false)
    expect(wrapper.find('[inert]').exists()).toBe(false)
    expect(wrapper.findAll('aside button')).toHaveLength(0)
    expect(button(wrapper, 'חיבור חשבון מורנינג')!.attributes('disabled')).toBeDefined()
    expect(actions.upgrade).not.toHaveBeenCalled()

    delete workspace.value.morning_plan_required
    await flushPromises()
    expect(connectionsApi.list).toHaveBeenCalledTimes(3)
    expect(wrapper.get('h3').text()).toContain('Basic')
    expect(wrapper.getComponent(PlanFeatureGate).find('[inert]').exists()).toBe(true)
  })

  it('shows Basic and a visible connect action when the server confirms a plan-only denial', async () => {
    connectionsApi.list.mockRejectedValue(planDenied)
    const wrapper = renderMorning()
    await flushPromises()
    const gate = wrapper.getComponent(PlanFeatureGate)

    expect(wrapper.get('h3').text()).toContain('Basic')
    expect(gate.get('[inert]').text()).toContain('חיבור חשבון מורנינג')
    expect(gate.get('[inert] button').attributes('disabled')).toBeUndefined()
    await gate.get('button[aria-label]').trigger('click')
    expect(actions.upgrade).toHaveBeenCalledWith(
      expect.objectContaining({ feature: 'morning_integration', target_plan: 'basic' }), expect.any(Object),
    )
    expect(connectApi.options).not.toHaveBeenCalled()
    expect(wrapper.find('input').exists()).toBe(false)
  })

  it('reloads connections when a pending connect flow settles quietly or the tab returns', async () => {
    useTier('pro', true)
    connectionsApi.list
      .mockResolvedValueOnce({ data: [] })
      .mockResolvedValueOnce({ data: [] })
      .mockResolvedValue({ data: [{ ...savedConnection, status: 'verified', is_usable: true }] })
    connectApi.options.mockResolvedValue({
      data: {
        mode: 'approval',
        environments: ['production'],
        staff: false,
        default_email: 'owner@example.com',
        attempt: {
          id: 7,
          status: 'pending',
          email: 'owner@example.com',
          environment: 'production',
          requested_at: '2026-10-12T15:00:00Z',
          expires_at: '2026-10-15T15:00:00Z',
          reconnect_connection_id: null,
          connection: null,
        },
      },
    })

    const wrapper = renderMorning()
    await flushPromises()
    expect(connectionsApi.list).toHaveBeenCalledTimes(1)

    visibility = 'hidden'
    document.dispatchEvent(new Event('visibilitychange'))
    visibility = 'visible'
    document.dispatchEvent(new Event('visibilitychange'))
    await flushPromises()
    expect(connectionsApi.list).toHaveBeenCalledTimes(2)

    wrapper.getComponent(MorningConnectFlow).vm.$emit('settled')
    await flushPromises()
    expect(connectionsApi.list).toHaveBeenCalledTimes(3)
    expect(wrapper.text()).toContain('Saved accounting connection')
  })

  it.each(['basic', 'free'] as const)('never sells a known pilot denial to a %s workspace', async (tier) => {
    useTier(tier)
    connectionsApi.list.mockRejectedValue(deploymentDenied)
    const wrapper = renderMorning()
    await flushPromises()

    expect(wrapper.findComponent(ProTag).exists()).toBe(false)
    expect(wrapper.find('[inert]').exists()).toBe(false)
    expect(wrapper.text()).toContain('שדרוג מסלול לא ישנה את זה')
    expect(button(wrapper, 'חיבור חשבון מורנינג')!.attributes('disabled')).toBeDefined()
    expect(actions.upgrade).not.toHaveBeenCalled()
  })

  it('keeps legacy stored-connection responses conservative when the plan-required bit is absent', async () => {
    const wrapper = renderMorning()
    await flushPromises()

    expect(wrapper.text()).toContain(savedConnection.name)
    expect(wrapper.findComponent(ProTag).exists()).toBe(false)
    expect(wrapper.find('[inert]').exists()).toBe(false)
    // Nothing that exercises the connection is offered while it is unavailable.
    expect(button(wrapper, 'בדיקה מחדש')).toBeUndefined()
    expect(button(wrapper, 'מסמך לדוגמה')).toBeUndefined()

    connectionsApi.list.mockRejectedValue(planDenied)
    await disconnectThroughDialog(wrapper)
    expect(connectionsApi.delete).toHaveBeenCalledWith(1, savedConnection.id)
    expect(wrapper.text()).not.toContain(savedConnection.name)
    expect(actions.upgrade).not.toHaveBeenCalled()
    expect(wrapper.get('h3').text()).toContain('Basic')
  })

  it('preserves read-only connections and revocation while the deployment is disabled', async () => {
    morningEnabled.value = false
    useTier('basic')
    const wrapper = renderMorning()
    await flushPromises()

    expect(wrapper.text()).toContain(savedConnection.name)
    expect(wrapper.text()).not.toContain('חיבור חשבון מורנינג')
    expect(wrapper.find('[inert]').exists()).toBe(false)
    await disconnectThroughDialog(wrapper)
    expect(connectionsApi.delete).toHaveBeenCalledWith(1, savedConnection.id)
    expect(actions.upgrade).not.toHaveBeenCalled()
  })

  it('opens the connect card for a confirmed account override with the deployment flag off', async () => {
    morningEnabled.value = false
    useTier('free', true)
    workspace.value.morning_plan_required = false
    connectionsApi.list.mockResolvedValue({ data: [] })
    const wrapper = renderMorning()
    await flushPromises()

    expect(connectApi.options).toHaveBeenCalledWith(1)
    expect(wrapper.find('input[name="morning_connect_email"]').exists()).toBe(true)
    expect(wrapper.find('[inert]').exists()).toBe(false)
    expect(actions.upgrade).not.toHaveBeenCalled()
  })

  it('closes an open connect card after a downgrade and never sends the request', async () => {
    useTier('basic', true)
    const wrapper = renderMorning()
    await flushPromises()
    await button(wrapper, 'חיבור חשבון מורנינג נוסף')!.trigger('click')
    await flushPromises()
    expect(wrapper.find('input[name="morning_connect_email"]').exists()).toBe(true)

    connectionsApi.list.mockRejectedValue(planDenied)
    useTier('free')
    workspace.value.morning_plan_required = true
    await flushPromises()

    expect(wrapper.find('input[name="morning_connect_email"]').exists()).toBe(false)
    expect(connectApi.request).not.toHaveBeenCalled()
    await wrapper.getComponent(PlanFeatureGate).get('button[aria-label]').trigger('click')
    expect(actions.upgrade).toHaveBeenCalledOnce()
  })

  it('checks a broken connection again and renames one, on an entitled workspace', async () => {
    useTier('basic', true)
    workspace.value.morning_plan_required = false
    connectionsApi.list.mockResolvedValue({ data: [{
      ...savedConnection, status: 'invalid', last_error_code: 'subscription_inactive',
    }] })
    const wrapper = renderMorning()
    await flushPromises()

    expect(wrapper.text()).toContain('אין מנוי פעיל במורנינג')
    await button(wrapper, 'בדיקה מחדש')!.trigger('click')
    await flushPromises()
    expect(connectionsApi.test).toHaveBeenCalledWith(1, savedConnection.id)

    await button(wrapper, 'שינוי שם')!.trigger('click')
    await wrapper.get(`input[name="morning_connection_name_${savedConnection.id}"]`).setValue('העסק הראשי')
    await button(wrapper, 'שמירה')!.trigger('click')
    await flushPromises()
    expect(connectionsApi.update).toHaveBeenCalledWith(1, savedConnection.id, { name: 'העסק הראשי' })
    expect(actions.upgrade).not.toHaveBeenCalled()
  })

  it('offers to reconnect a connection cancelled inside Morning, prefilled with its email', async () => {
    useTier('basic', true)
    workspace.value.morning_plan_required = false
    connectionsApi.list.mockResolvedValue({ data: [{
      ...savedConnection, status: 'invalid', last_error_code: 'partner_cancelled',
    }] })
    const wrapper = renderMorning()
    await flushPromises()

    expect(wrapper.text()).toContain('החיבור בוטל במורנינג')
    await button(wrapper, 'חיבור מחדש')!.trigger('click')
    await flushPromises()

    const input = wrapper.get('input[name="morning_connect_email"]').element as HTMLInputElement
    expect(input.value).toBe(savedConnection.morning_email)
    expect(wrapper.text()).toContain(`מחברים מחדש את "${savedConnection.name}"`)
  })

  it('states what disconnecting stops before it happens, without hinting at other workspaces', async () => {
    useTier('basic', true)
    connectionsApi.disconnectImpact.mockResolvedValue({ data: {
      forms: [{ id: 5, title: 'הזמנת עבודה', active: true }], forms_count: 1, active_forms_count: 1, uncertain_count: 2,
      provider_disconnect_scope: 'morning',
    } })
    const wrapper = renderMorning()
    await flushPromises()

    await button(wrapper, 'ניתוק')!.trigger('click')
    await flushPromises()
    const dialog = wrapper.get('[role="dialog"]')
    expect(dialog.text()).toContain('טופס אחד יפסיק להפיק מסמכים במורנינג')
    expect(dialog.text()).toContain('הזמנת עבודה')
    expect(dialog.text()).toContain('יש 2 רשומות')
    expect(dialog.text()).toContain('מורנינג תשלח לכם מייל שהחיבור נותק')
    expect(dialog.text()).toContain('אפשר לעשות זאת גם מתוך מורנינג')
    expect(dialog.text()).not.toMatch(/מקום אחר|סביבת עבודה אחרת|חיבור אחר/)
    expect(connectionsApi.delete).not.toHaveBeenCalled()
  })

  it('removes an extra key from the same approval in one tap when no form uses it', async () => {
    useTier('basic', true)
    connectionsApi.list.mockResolvedValue({ data: [
      { ...savedConnection, status: 'verified', is_usable: true },
      { ...savedConnection, id: 12, name: 'books@example.com', status: 'verified', is_usable: true, is_additional_key: true, forms_count: 0 },
    ] })
    const wrapper = renderMorning()
    await flushPromises()

    expect(wrapper.text()).toContain('עוד חיבורים מאותו אישור של')
    expect(wrapper.text()).toContain('באותו אישור התקבל חיבור נוסף')
    await button(wrapper, 'הסרה')!.trigger('click')
    await flushPromises()
    expect(connectionsApi.delete).toHaveBeenCalledWith(1, 12)
    expect(wrapper.find('[role="dialog"]').exists()).toBe(false)
  })

  it('offers to move the forms after a reconnect, from what the request itself says', async () => {
    useTier('basic', true)
    const broken = { ...savedConnection, id: 11, status: 'invalid', last_error_code: 'partner_cancelled', forms_count: 2 }
    const fresh = { ...savedConnection, id: 12, status: 'verified', is_usable: true, forms_count: 0, business: { vat_rate: 0.18 } }
    connectionsApi.list.mockResolvedValue({ data: [broken] })
    connectApi.options.mockResolvedValue({
      data: {
        mode: 'approval', environments: ['production'], staff: false, default_email: 'owner@example.com',
        // The tab was closed while waiting; the approval landed meanwhile.
        attempt: { id: 5, status: 'consumed', email: 'books@example.com', reconnect_connection_id: 11, connection: fresh },
      },
    })
    const wrapper = renderMorning()
    await flushPromises()
    connectionsApi.list.mockResolvedValue({ data: [fresh, broken] })
    await flushPromises()

    const dialog = wrapper.get('[role="dialog"]')
    expect(dialog.text()).toContain('להעביר את הטפסים לחיבור החדש?')
    expect(dialog.text()).toContain('2 טפסים משתמשים')
  })

  it('reopens the connect card for a request still waiting when the tab comes back', async () => {
    useTier('basic', true)
    connectionsApi.list.mockResolvedValue({ data: [{ ...savedConnection, status: 'verified', is_usable: true }] })
    connectApi.options.mockResolvedValue({
      data: {
        mode: 'approval', environments: ['production'], staff: false, default_email: 'owner@example.com',
        attempt: { id: 6, status: 'pending', email: 'second@example.com', expires_at: '2026-10-15T15:00:00Z', connection: null },
      },
    })
    const wrapper = renderMorning()
    await flushPromises()

    expect(wrapper.text()).toContain('שלחנו בקשת אישור אל')
    expect(wrapper.text()).toContain('second@example.com')
  })

  it('keeps the connect card, and its "connected" step, on screen while the list refreshes', async () => {
    useTier('basic', true)
    connectionsApi.list.mockResolvedValue({ data: [] })
    const verified = { ...savedConnection, id: 21, status: 'verified', is_usable: true, forms_count: 0 }
    connectApi.options.mockResolvedValue({
      data: { mode: 'approval', environments: ['production'], staff: false, default_email: 'owner@example.com', attempt: { id: 9, status: 'pending', email: 'books@example.com', connection: null } },
    })
    connectApi.status.mockResolvedValue({ data: { id: 9, status: 'consumed', email: 'books@example.com', connection: verified } })
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      const wrapper = renderMorning()
      await flushPromises()
      connectionsApi.list.mockResolvedValue({ data: [verified] })
      await vi.advanceTimersByTimeAsync(5000)
      await flushPromises()

      expect(wrapper.text()).toContain('מחוברים למורנינג')
      // The first connection is not "another one", and the card can be closed.
      expect(wrapper.text()).not.toContain('חיבור חשבון מורנינג נוסף')
      expect(button(wrapper, 'סגירה')).toBeDefined()
      expect(button(wrapper, 'חיבור חשבון נוסף')).toBeDefined()
    } finally {
      vi.useRealTimers()
    }
  })

  it('opens the sample document through a plain link, since a blob: address cannot be routed', async () => {
    useTier('basic', true)
    connectionsApi.list.mockResolvedValue({ data: [{ ...savedConnection, status: 'verified', is_usable: true }] })
    connectionsApi.samplePreview.mockResolvedValue({ data: { available: true, file: btoa('%PDF-1.4'), mime: 'application/pdf' } })
    vi.stubGlobal('URL', { ...URL, createObjectURL: () => 'blob:sample-1', revokeObjectURL: () => {} })
    const wrapper = renderMorning()
    await flushPromises()

    await button(wrapper, 'מסמך לדוגמה')!.trigger('click')
    await flushPromises()

    const link = wrapper.findAll('a').find(candidate => candidate.text().includes('פתיחת המסמך לדוגמה'))
    expect(link?.attributes('href')).toBe('blob:sample-1')
    expect(link?.attributes('target')).toBe('_blank')
  })

  it('turns a sample Morning refused into the card\u2019s fix, with focus on it, not a "try again"', async () => {
    useTier('basic', true)
    const working = { ...savedConnection, status: 'verified', is_usable: true }
    const cancelled = { ...working, status: 'invalid', is_usable: false, last_error_code: 'partner_cancelled' }
    connectionsApi.list.mockResolvedValueOnce({ data: [working] }).mockResolvedValue({ data: [cancelled] })
    connectionsApi.samplePreview.mockRejectedValue({
      statusCode: 422,
      data: {
        message: 'החיבור הזה הפסיק לעבוד במורנינג, ולכן אי אפשר להציג מסמך לדוגמה.',
        error_code: 'partner_cancelled',
        connection: cancelled,
      },
    })
    const wrapper = mount(Morning, { global: { stubs }, attachTo: document.body })
    await flushPromises()

    await button(wrapper, 'מסמך לדוגמה')!.trigger('click')
    await flushPromises()

    expect(connectionsApi.list).toHaveBeenCalledTimes(2)
    expect(wrapper.text()).toContain('החיבור בוטל במורנינג')
    expect(wrapper.text()).not.toContain('נסו שוב')
    expect(button(wrapper, 'חיבור מחדש')).toBeTruthy()
    expect(button(wrapper, 'מסמך לדוגמה')).toBeUndefined()
    const focused = document.activeElement as HTMLElement
    expect(focused).not.toBe(document.body)
    expect(focused.tagName).toBe('DIV')
    expect(focused.textContent).toContain('החיבור בוטל במורנינג')
  })

  it('keeps "try again" when Morning could not render a sample for a connection that still works', async () => {
    useTier('basic', true)
    connectionsApi.list.mockResolvedValue({ data: [{ ...savedConnection, status: 'verified', is_usable: true }] })
    connectionsApi.samplePreview.mockRejectedValue({
      statusCode: 422,
      data: { message: 'מורנינג לא הציגה מסמך לדוגמה כרגע. נסו שוב בעוד רגע.', error_code: 'temporary_failure' },
    })
    const wrapper = renderMorning()
    await flushPromises()

    await button(wrapper, 'מסמך לדוגמה')!.trigger('click')
    await flushPromises()

    expect(connectionsApi.list).toHaveBeenCalledTimes(1)
    expect(wrapper.get('[role="alert"]').text()).toContain('נסו שוב בעוד רגע')
  })

  it('checks a working connection again on request, one check at a time, then shows the fresh facts', async () => {
    useTier('basic', true)
    const working = {
      ...savedConnection, status: 'verified', is_usable: true,
      business: { document_type: 305, vat_rate: 0.17, next_document_number: 50001 },
    }
    const checked = { ...working, business: { document_type: 305, vat_rate: 0.18, next_document_number: 50002 } }
    connectionsApi.list.mockResolvedValueOnce({ data: [working] }).mockResolvedValue({ data: [checked] })
    let answer: (value: unknown) => void = () => {}
    connectionsApi.test.mockReturnValue(new Promise((resolve) => { answer = resolve }))
    const wrapper = renderMorning()
    await flushPromises()
    expect(wrapper.text()).toContain('50001')

    await button(wrapper, 'בדיקה מחדש')!.trigger('click')
    await flushPromises()

    // Busy: the button cannot fire again, and a second request never leaves.
    expect(button(wrapper, 'בדיקה מחדש')!.attributes('disabled')).toBeDefined()
    wrapper.getComponent(MorningConnectionCard).vm.$emit('recheck', working)
    await flushPromises()
    expect(connectionsApi.test).toHaveBeenCalledTimes(1)

    answer({ message: 'ok', data: checked })
    await flushPromises()

    expect(actions.success).toHaveBeenCalledWith('החיבור תקין.')
    expect(wrapper.text()).toContain('50002')
    expect(wrapper.text()).toContain('18%')
    expect(button(wrapper, 'בדיקה מחדש')!.attributes('disabled')).toBeUndefined()
  })

  it('turns a check Morning refuses into the card\u2019s fix, with focus on it and no toast', async () => {
    useTier('basic', true)
    const working = { ...savedConnection, status: 'verified', is_usable: true }
    const cancelled = { ...working, status: 'invalid', is_usable: false, last_error_code: 'partner_cancelled' }
    connectionsApi.list.mockResolvedValueOnce({ data: [working] }).mockResolvedValue({ data: [cancelled] })
    connectionsApi.test.mockRejectedValue({
      statusCode: 422,
      data: {
        message: 'החיבור למורנינג בוטל — כנראה הוסר מתוך מורנינג.',
        error_code: 'partner_cancelled',
        data: cancelled,
      },
    })
    const wrapper = mount(Morning, { global: { stubs }, attachTo: document.body })
    await flushPromises()

    await button(wrapper, 'בדיקה מחדש')!.trigger('click')
    await flushPromises()

    expect(wrapper.text()).toContain('החיבור בוטל במורנינג')
    expect(button(wrapper, 'חיבור מחדש')).toBeTruthy()
    expect(button(wrapper, 'בדיקה מחדש')).toBeUndefined()
    expect(actions.success).not.toHaveBeenCalled()
    expect(actions.error).not.toHaveBeenCalled()
    const focused = document.activeElement as HTMLElement
    expect(focused).not.toBe(document.body)
    expect(focused.tagName).toBe('DIV')
    expect(focused.textContent).toContain('החיבור בוטל במורנינג')
  })

  it('says so when Morning could not be asked, and leaves a working card as it was', async () => {
    useTier('basic', true)
    const working = { ...savedConnection, status: 'verified', is_usable: true }
    connectionsApi.list.mockResolvedValue({ data: [working] })
    connectionsApi.test.mockRejectedValue({
      statusCode: 422,
      data: { message: 'לא הצלחנו להגיע למורנינג כרגע. נסו שוב בעוד כמה דקות.', error_code: 'token_transport_failure', data: working },
    })
    const wrapper = renderMorning()
    await flushPromises()

    await button(wrapper, 'בדיקה מחדש')!.trigger('click')
    await flushPromises()

    expect(actions.error).toHaveBeenCalledWith('לא הצלחנו להגיע למורנינג כרגע. נסו שוב בעוד כמה דקות.')
    expect(wrapper.text()).not.toContain('החיבור בוטל במורנינג')
    expect(button(wrapper, 'בדיקה מחדש')!.attributes('disabled')).toBeUndefined()
  })

  it('does not expose cached connection data after admin access is revoked', async () => {
    useTier('basic', true)
    const wrapper = renderMorning()
    await flushPromises()
    workspace.value.morning_plan_required = true
    workspace.value.is_admin = false
    await flushPromises()

    expect(wrapper.text()).not.toContain(savedConnection.name)
    expect(wrapper.findComponent(ProTag).exists()).toBe(false)
    expect(wrapper.find('[inert]').exists()).toBe(false)
    expect(connectionsApi.delete).not.toHaveBeenCalled()
    expect(actions.upgrade).not.toHaveBeenCalled()
  })
})

describe('deployment-disabled workspace SSO', () => {
  it('remains contact-only even on Unlimited and does not imply a plan can enable it', async () => {
    useTier('enterprise')
    const wrapper = mount(Sso, { global: { stubs } })
    expect(wrapper.findComponent(ProTag).exists()).toBe(false)
    expect(wrapper.findComponent(PlanFeatureGate).exists()).toBe(false)
    await wrapper.get('button').trigger('click')
    expect(actions.contact).toHaveBeenCalledOnce()
    expect(actions.upgrade).not.toHaveBeenCalled()
  })
})
