// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import he from '../../i18n/lang/he.json'

const mocks = vi.hoisted(() => ({
  openPlanLimitUpgrade: vi.fn(),
  logEvent: vi.fn(),
  matrix: { value: {} as Record<string, unknown> },
  user: { value: { checkout_trial_eligible: false } as Record<string, unknown> },
  workspace: { value: { id: 1, is_admin: true, plan_tier: 'free' } as Record<string, unknown> },
  trial: {
    available: false,
    start: vi.fn(),
    markShown: vi.fn(),
  },
}))

const { alertSuccess } = vi.hoisted(() => ({ alertSuccess: vi.fn() }))
mockNuxtImport('useAlert', () => () => ({ success: alertSuccess, error: vi.fn() }))

vi.mock('~/composables/query/useCurrentWorkspace', () => ({
  useCurrentWorkspace: () => ({ current: mocks.workspace }),
}))

// The no-card trial on offer. Its request and wording are covered by
// plan-trial-offer.spec.ts; here, only when the dialog offers it and what
// happens once it is on. The wall check is the real one.
vi.mock('~/composables/usePlanTrialOffer', async (importOriginal) => {
  const original = await importOriginal<typeof import('~/composables/usePlanTrialOffer')>()
  const { computed, ref } = await import('vue')
  return {
    ...original,
    usePlanTrialOffer: () => ({
      available: computed(() => mocks.trial.available),
      tier: computed(() => (mocks.trial.available ? 'basic' : null)),
      planName: computed(() => 'בייסיק'),
      days: computed(() => 14),
      starting: ref(false),
      error: ref(''),
      markShown: mocks.trial.markShown,
      start: mocks.trial.start,
    }),
  }
})

vi.mock('~/composables/usePlanTrial', () => ({
  usePlanTrial: () => ({
    planName: { value: 'בייסיק' },
    endsAtLabel: { value: '30 ביוני' },
  }),
}))

vi.mock('~/composables/query/useAuth', () => ({
  useAuth: () => ({ user: () => ({ data: mocks.user }) }),
}))

vi.mock('~/composables/usePlanLimitUpgrade', () => ({
  openPlanLimitUpgrade: mocks.openPlanLimitUpgrade,
}))

vi.mock('~/composables/useAmplitude', () => ({
  useAmplitude: () => ({ logEvent: mocks.logEvent }),
}))

vi.mock('~/composables/usePlanMatrix', () => ({
  usePlanMatrix: () => ({
    matrix: mocks.matrix,
    tiersByKey: { value: { lite: { key: 'lite', monthly: 35, yearly: 29 } } },
    formatPlanPrice: (value: number) => `₪${value}`,
  }),
}))

// Resolves a key the way vue-i18n does for what these components use: named
// placeholders, and "one | many" plurals picked by the third argument.
const translate = (key: string, named: Record<string, unknown> = {}, plural?: number) => {
  const value = key.split('.').reduce<unknown>((current, part) => (
    current && typeof current === 'object' ? (current as Record<string, unknown>)[part] : undefined
  ), he)
  if (typeof value !== 'string') throw new Error(`Missing translation: ${key}`)
  const choices = value.split(' | ')
  const chosen = choices.length === 2 && typeof plural === 'number' ? choices[plural === 1 ? 0 : 1] : value
  return chosen.replace(/\{(\w+)\}/g, (_, name) => String(named[name] ?? `{${name}}`))
}

vi.stubGlobal('useI18n', () => ({ t: translate }))

// @ts-expect-error Vue SFC imports are transformed by the Nuxt Vitest project.
import FieldCapPublishDialog from '../../components/open/forms/components/FieldCapPublishDialog.vue'
// @ts-expect-error Vue SFC imports are transformed by the Nuxt Vitest project.
import FieldCapStatus from '../../components/open/forms/components/FieldCapStatus.vue'

const overage = { type: 'plan_limit', code: 'fields_per_form', current: 34, limit: 30, target_plan: 'lite' }
const stubs = {
  UModal: {
    props: ['open', 'title', 'description'],
    emits: ['update:open'],
    template: '<section v-if="open"><h2>{{ title }}</h2><p class="description">{{ description }}</p><slot name="body" /></section>',
  },
  UButton: {
    props: ['label'],
    emits: ['click'],
    template: '<button @click="$emit(\'click\')">{{ label }}</button>',
  },
  UIcon: { template: '<i />' },
  Transition: { template: '<div><slot /></div>' },
}
const mounted: ReturnType<typeof mount>[] = []

beforeEach(() => {
  vi.clearAllMocks()
  mocks.matrix.value = {}
  mocks.user.value = { checkout_trial_eligible: false }
  mocks.workspace.value = { id: 1, is_admin: true, plan_tier: 'free' }
  mocks.trial.available = false
  mocks.trial.start.mockReset().mockResolvedValue(null)
})

afterEach(() => {
  mounted.splice(0).forEach(wrapper => wrapper.unmount())
})

describe('publishing a draft over the question cap', () => {
  function mountDialog() {
    const wrapper = mount(FieldCapPublishDialog, {
      props: { overage, open: true, 'onUpdate:open': (open: boolean) => wrapper.setProps({ open }) },
      global: { stubs },
    })
    mounted.push(wrapper)
    return wrapper
  }

  it('says the draft is safe before it offers anything', () => {
    const text = mountDialog().text()

    expect(text).toContain('כדי לפרסם, הטופס צריך עד 30 שאלות')
    expect(text).toContain('הטיוטה שמורה עם כל 34 השאלות')
  })

  it('prices the paid way and counts the free way', () => {
    const wrapper = mountDialog()

    expect(wrapper.get('[data-testid="field-cap-upgrade"]').text()).toContain('במסלול לייט אין הגבלה על מספר השאלות. החל מ-₪29 לחודש.')
    expect(wrapper.get('[data-testid="field-cap-trim"]').text()).toContain('הסירו 4 שאלות, והטופס יתפרסם במסלול החינמי.')
    expect(wrapper.get('[role="img"]').attributes('aria-label')).toBe('בטופס 34 שאלות, ובמסלול החינמי מתפרסמות עד 30')
  })

  it('hands the upgrade to the plan modal with the form\'s own count', async () => {
    const wrapper = mountDialog()

    await wrapper.get('[data-testid="field-cap-upgrade-cta"]').trigger('click')

    expect(mocks.openPlanLimitUpgrade).toHaveBeenCalledWith(overage, {
      modal_title: 'בטופס 34 שאלות, ובמסלול בתשלום כולן מתפרסמות',
      modal_description: expect.stringContaining('עד 30 שאלות'),
    })
    expect(mocks.logEvent).toHaveBeenCalledWith('field_cap_publish_upgrade', { current: 34, limit: 30 })
    // The editor keeps the form for the way back from checkout.
    expect(wrapper.emitted('upgrade')).toHaveLength(1)
  })

  it('goes back to editing without a checkout', async () => {
    const wrapper = mountDialog()

    await wrapper.get('[data-testid="field-cap-trim-cta"]').trigger('click')
    await flushPromises()

    expect(mocks.openPlanLimitUpgrade).not.toHaveBeenCalled()
    expect(wrapper.find('[data-testid="field-cap-dialog"]').exists()).toBe(false)
  })

  it('says the paid way starts free for an account the trial is open to', () => {
    mocks.matrix.value = { trial: { days: 14, plans: { lite: { monthly: true, yearly: true } } } }
    mocks.user.value = { checkout_trial_eligible: true }

    expect(mountDialog().get('[data-testid="field-cap-upgrade"]').text())
      .toContain('במסלול לייט אין הגבלה על מספר השאלות, ו-14 הימים הראשונים חינם.')
  })

  it('uses the singular for a form one question over', () => {
    const wrapper = mount(FieldCapPublishDialog, {
      props: { overage: { ...overage, current: 31 }, open: true },
      global: { stubs },
    })
    mounted.push(wrapper)

    expect(wrapper.get('[data-testid="field-cap-trim"]').text()).toContain('הסירו שאלה אחת')
  })
})

describe('the no-card trial at the question cap', () => {
  function mountForForm(formId: number | null = 12) {
    const wrapper = mount(FieldCapPublishDialog, {
      props: { overage, formId, open: true, 'onUpdate:open': (open: boolean) => wrapper.setProps({ open }) },
      global: { stubs },
    })
    mounted.push(wrapper)
    return wrapper
  }

  beforeEach(() => {
    mocks.trial.available = true
  })

  it('offers to publish every question on the trial, with paying still one tap away', () => {
    const wrapper = mountForForm()
    const card = wrapper.get('[data-testid="field-cap-upgrade"]')

    expect(card.text()).toContain('עם ניסיון בייסיק בחינם ל-14 ימים, כל 34 השאלות מתפרסמות כבר עכשיו. בלי כרטיס אשראי')
    expect(wrapper.get('[data-testid="field-cap-trial-cta"]').text()).toBe('פרסום עם ניסיון חינם')
    expect(wrapper.get('[data-testid="field-cap-upgrade-cta"]').text()).toBe('מעדיפים מנוי? מעבר למסלול לייט')
    expect(mocks.trial.markShown).toHaveBeenCalledWith('field_cap', { scenario: 'fields_per_form' })
  })

  it('starts the trial for this draft and hands the publish back to the editor', async () => {
    mocks.trial.start.mockResolvedValue({ started: true, user: {} })
    const wrapper = mountForForm()

    await wrapper.get('[data-testid="field-cap-trial-cta"]').trigger('click')
    await flushPromises()

    expect(mocks.trial.start).toHaveBeenCalledWith({
      surface: 'field_cap',
      formId: 12,
      properties: { scenario: 'fields_per_form' },
    })
    expect(alertSuccess).toHaveBeenCalledWith('ניסיון בייסיק פעיל עד 30 ביוני. הטופס מתפרסם עכשיו עם כל השאלות.')
    expect(wrapper.emitted('trial-started')).toHaveLength(1)
    expect(wrapper.find('[data-testid="field-cap-dialog"]').exists()).toBe(false)
    expect(mocks.openPlanLimitUpgrade).not.toHaveBeenCalled()
  })

  it('stays open, and publishes nothing, when the trial does not start', async () => {
    const wrapper = mountForForm()

    await wrapper.get('[data-testid="field-cap-trial-cta"]').trigger('click')
    await flushPromises()

    expect(wrapper.emitted('trial-started')).toBeUndefined()
    expect(wrapper.find('[data-testid="field-cap-dialog"]').exists()).toBe(true)
  })

  it.each([
    ['the draft is not saved yet', { formId: null }],
    ['the workspace is someone else\'s', { workspace: { id: 1, is_admin: false, plan_tier: 'free' } }],
    ['the workspace already pays', { workspace: { id: 1, is_admin: true, plan_tier: 'lite' } }],
    ['the trial is not on offer', { available: false }],
  ])('keeps to the paid way when %s', (_, setup: { formId?: null, workspace?: Record<string, unknown>, available?: boolean }) => {
    if (setup.workspace) mocks.workspace.value = setup.workspace
    if (setup.available === false) mocks.trial.available = false
    const wrapper = mountForForm(setup.formId === null ? null : 12)

    expect(wrapper.find('[data-testid="field-cap-trial-cta"]').exists()).toBe(false)
    expect(wrapper.get('[data-testid="field-cap-upgrade-cta"]').text()).toBe('מעבר למסלול לייט')
    expect(mocks.trial.markShown).not.toHaveBeenCalled()
  })
})

describe('the count while a long draft is trimmed', () => {
  function mountStatus(props: Record<string, unknown>) {
    const wrapper = mount(FieldCapStatus, { props, global: { stubs } })
    mounted.push(wrapper)
    return wrapper
  }

  it('shows how many questions stand between the draft and a free publish', () => {
    const wrapper = mountStatus({ overage })

    expect(wrapper.get('[data-testid="field-cap-status"]').text()).toContain('עוד 4 שאלות להסרה')
    expect(wrapper.text()).toContain('ואז אפשר לפרסם בחינם')
  })

  it('leaves the moment the form fits', async () => {
    const wrapper = mountStatus({ overage })
    await wrapper.setProps({ overage: null })

    expect(wrapper.find('[data-testid="field-cap-status"]').exists()).toBe(false)
  })

  it('asks the editor to explain, and can be closed', async () => {
    const wrapper = mountStatus({ overage })

    await wrapper.get('[data-testid="field-cap-status-action"]').trigger('click')
    expect(wrapper.emitted('explain')).toHaveLength(1)

    await wrapper.get('[data-testid="field-cap-status-dismiss"]').trigger('click')
    expect(wrapper.find('[data-testid="field-cap-status"]').exists()).toBe(false)
  })
})
