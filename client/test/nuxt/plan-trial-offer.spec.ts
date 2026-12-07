// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { reactive, ref } from 'vue'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { useState } from '#app'
import { translateWith } from '../support/i18n'

/**
 * The signature-form trial is offered, never started on its own.
 *
 * The share page is where the author lands after publishing, so the offer
 * lives there: what the trial lifts (from the plan catalogue, not written
 * out), that no card is needed, when it ends and what stays out of it. One
 * click starts it; "not now" puts it aside.
 */
enableAutoUnmount(afterEach)

const state = vi.hoisted(() => ({
  start: vi.fn(),
  dismissOffer: vi.fn(),
  logEvent: vi.fn(),
  setQueryData: vi.fn(),
  invalidateQueries: vi.fn(),
}))

vi.mock('~/api/auth', () => ({
  authApi: {
    user: { get: vi.fn() },
    planTrial: { start: state.start, dismissOffer: state.dismissOffer, dismissEnded: vi.fn() },
  },
}))
vi.mock('@tanstack/vue-query', async original => ({
  ...await original<typeof import('@tanstack/vue-query')>(),
  useQueryClient: () => ({ setQueryData: state.setQueryData, invalidateQueries: state.invalidateQueries }),
}))

const workspace = ref<Record<string, unknown> | null>(null)
vi.mock('~/composables/query/useCurrentWorkspace', () => ({
  useCurrentWorkspace: () => ({ current: workspace }),
}))
mockNuxtImport('useAmplitude', () => () => ({ logEvent: state.logEvent }))

const store = reactive({
  user: null as Record<string, unknown> | null,
  updateUser(user: Record<string, unknown>) {
    store.user = user
  },
})

const he = (key: string, params?: Record<string, unknown> | number, plural?: number) => translateWith(
  'he',
  key,
  plural !== undefined && typeof params === 'object' ? { count: plural, ...params } : params,
)

vi.mock('vue-i18n', async original => ({
  ...await original<typeof import('vue-i18n')>(),
  useI18n: () => ({ t: he, locale: ref('he') }),
}))
vi.stubGlobal('useI18n', () => ({ t: he, locale: ref('he') }))
vi.stubGlobal('useAuthStore', () => store)

// @ts-expect-error Vue SFC imports are transformed by the Nuxt Vitest project.
import PlanTrialOfferCard from '../../components/dashboard/PlanTrialOfferCard.vue'
import { joinTrialList } from '../../composables/usePlanTrialOffer'

const stubs = {
  UIcon: true,
  UButton: {
    props: ['label', 'loading', 'disabled'],
    emits: ['click'],
    template: '<button :data-testid="$attrs[\'data-testid\']" :disabled="disabled || loading" @click="$emit(\'click\')">{{ label }}</button>',
  },
}

const ENDS_AT = '2026-10-17T09:00:00+00:00'

function offer(overrides = {}) {
  return {
    eligible: true,
    tier: 'basic',
    days: 14,
    reasons: [
      { key: 'signed_submissions_limit', free: 5, trial: 150 },
      { key: 'file_upload', free: false, trial: true },
      { key: 'remove_branding', free: false, trial: true },
    ],
    withheld: ['bulk_send', 'phone_delivery', 'team_invites'],
    has_signature_form: false,
    dismissed_at: null,
    ends_at_if_started: ENDS_AT,
    ...overrides,
  }
}

const signatureForm = {
  id: 123,
  visibility: 'public',
  properties: [{ type: 'text' }, { type: 'signature' }],
}

function mountCard(props: Record<string, unknown> = { form: signatureForm }) {
  return mount(PlanTrialOfferCard, { props, global: { stubs } })
}

const trialUser = {
  id: 1,
  plan_tier: 'basic',
  plan_trial_offer: null,
  active_plan_grant: { source: 'trial', tier: 'basic', days_left: 14, ends_at: ENDS_AT, free_signed: 5 },
}

beforeEach(() => {
  vi.clearAllMocks()
  store.user = { id: 1, plan_tier: 'free', plan_trial_offer: offer(), active_plan_grant: null }
  workspace.value = { id: 7, is_admin: true, plan_tier: 'free' }
})

describe('joinTrialList', () => {
  it('joins Hebrew with "ו", hyphenated before a Latin word', () => {
    expect(joinTrialList(['שליחה מרוכזת', 'SMS', 'חברי צוות'], 'he')).toBe('שליחה מרוכזת, SMS וחברי צוות')
    expect(joinTrialList(['שליחה מרוכזת', 'SMS'], 'he')).toBe('שליחה מרוכזת ו-SMS')
  })

  it('opens an English sentence with a capital', () => {
    expect(joinTrialList(['bulk send', 'SMS', 'teammates'], 'en')).toBe('Bulk send, SMS and teammates')
  })
})

describe('the trial offer on the share page', () => {
  it('says what the trial lifts for this form, from the plan catalogue', () => {
    const wrapper = mountCard()
    const card = wrapper.get('[data-testid="plan-trial-offer"]')

    expect(card.find('h2').text()).toBe('נסו את בייסיק בחינם ל-14 ימים')
    expect(card.text()).toContain('הטופס הזה אוסף חתימות. בתקופת הניסיון:')
    expect(wrapper.findAll('[data-testid="plan-trial-offer-reasons"] li').map(li => li.text())).toEqual([
      '150 מסמכים חתומים בחודש, במקום 5',
      'המשיבים יכולים לצרף קבצים',
      'טפסים בלי המיתוג של Formy',
    ])
    const terms = wrapper.get('[data-testid="plan-trial-offer-terms"]').text()
    expect(terms).toContain('בלי כרטיס אשראי')
    expect(terms).toMatch(/ב-\d+ באוקטובר 2026 החשבון חוזר לחינמי מעצמו/)
    expect(card.text()).toContain('שליחה מרוכזת ומילוי מרוכז, הודעות SMS וחברי צוות לא כלולים בניסיון ונפתחים עם מנוי.')
    expect(state.logEvent).toHaveBeenCalledWith('plan_trial_offer_shown', { tier: 'basic', surface: 'share_page' })
  })

  it('names an unlimited allowance as unlimited rather than as a number', () => {
    store.user!.plan_trial_offer = offer({ reasons: [{ key: 'signed_submissions_limit', free: 5, trial: null }] })
    expect(mountCard().get('[data-testid="plan-trial-offer-reasons"]').text())
      .toBe('מסמכים חתומים בלי הגבלה, במקום 5 בחודש')
  })

  it.each([
    ['a form without signatures', { form: { ...signatureForm, properties: [{ type: 'text' }] } }, () => {}],
    ['a draft', { form: { ...signatureForm, visibility: 'draft' } }, () => {}],
    ['an account the trial is not offered to', { form: signatureForm }, () => { store.user!.plan_trial_offer = null }],
    ['an offer set aside', { form: signatureForm }, () => { store.user!.plan_trial_offer = offer({ dismissed_at: '2026-10-03' }) }],
    ['a teammate\'s workspace', { form: signatureForm }, () => { workspace.value = { id: 8, is_admin: false, plan_tier: 'free' } }],
    ['a workspace another admin owns the account of', { form: signatureForm }, () => { workspace.value = { id: 8, is_admin: true, is_quota_owner: false, plan_tier: 'free' } }],
    ['a paid workspace', { form: signatureForm }, () => { workspace.value = { id: 9, is_admin: true, plan_tier: 'pro' } }],
  ])('stays out of %s', (_label, props, arrange) => {
    arrange()
    expect(mountCard(props).find('[data-testid="plan-trial-offer"]').exists()).toBe(false)
  })

  it('starts the trial on a yes, and confirms it in place', async () => {
    state.start.mockResolvedValue({ started: true, message: 'ok', user: trialUser })
    const wrapper = mountCard()

    await wrapper.get('[data-testid="plan-trial-offer-start"]').trigger('click')
    await flushPromises()

    expect(state.start).toHaveBeenCalledWith({ surface: 'share_page', form_id: 123 })
    expect(state.setQueryData).toHaveBeenCalledWith(['user'], trialUser)
    expect(state.invalidateQueries).toHaveBeenCalledWith({ queryKey: ['workspaces'] })
    expect(state.logEvent).toHaveBeenCalledWith('plan_trial_offer_accepted', expect.objectContaining({ surface: 'share_page' }))

    const accepted = wrapper.get('[data-testid="plan-trial-offer-accepted"]')
    expect(accepted.find('h2').text()).toMatch(/^מסלול בייסיק פעיל עד \d+ באוקטובר 2026$/)
    // What happens at the end is said at the moment it starts.
    expect(accepted.text()).toContain('בסוף הניסיון החשבון חוזר לחינמי, עם 5 מסמכים חתומים בחודש.')
    expect(wrapper.emitted('accepted')).toHaveLength(1)
  })

  it('says why it could not start, and drops a stale offer', async () => {
    const refreshed = { ...store.user, plan_trial_offer: null }
    state.start.mockRejectedValue({ data: { message: 'הניסיון כבר לא זמין לחשבון הזה.', user: refreshed } })
    const wrapper = mountCard()

    await wrapper.get('[data-testid="plan-trial-offer-start"]').trigger('click')
    await flushPromises()

    expect(state.setQueryData).toHaveBeenCalledWith(['user'], refreshed)
    expect(wrapper.find('[data-testid="plan-trial-offer"]').exists()).toBe(false)
  })

  it('shows a readable error and keeps the offer when the request fails', async () => {
    state.start.mockRejectedValue({ data: { message: 'Server Error' } })
    const wrapper = mountCard()

    await wrapper.get('[data-testid="plan-trial-offer-start"]').trigger('click')
    await flushPromises()

    expect(wrapper.get('[data-testid="plan-trial-offer-error"]').text()).toBe('לא הצלחנו להפעיל את הניסיון. נסו שוב בעוד רגע.')
    expect(wrapper.find('[data-testid="plan-trial-offer-start"]').exists()).toBe(true)
  })

  it('puts the offer aside on "not now"', async () => {
    state.dismissOffer.mockResolvedValue({ user: { ...store.user, plan_trial_offer: offer({ dismissed_at: '2026-10-03' }) } })
    const wrapper = mountCard()

    await wrapper.get('[data-testid="plan-trial-offer-dismiss"]').trigger('click')
    await flushPromises()

    expect(wrapper.find('[data-testid="plan-trial-offer"]').exists()).toBe(false)
    expect(state.dismissOffer).toHaveBeenCalledWith('share_page')
    expect(state.logEvent).toHaveBeenCalledWith('plan_trial_offer_dismissed', { tier: 'basic', surface: 'share_page' })
    expect(wrapper.emitted('dismissed')).toHaveLength(1)
  })

  it('tells the sidebar it is on screen, so the offer is not made twice', async () => {
    const inline = useState('plan_trial_inline', () => 0)
    state.dismissOffer.mockResolvedValue(null)
    const wrapper = mountCard()
    expect(inline.value).toBe(1)

    await wrapper.get('[data-testid="plan-trial-offer-dismiss"]').trigger('click')
    expect(inline.value).toBe(0)

    const again = mountCard()
    expect(inline.value).toBe(1)
    again.unmount()
    expect(inline.value).toBe(0)
  })
})

describe('the trial offer on its own page', () => {
  it('speaks about the account\'s signature form, and still shows after "not now"', () => {
    store.user!.plan_trial_offer = offer({ has_signature_form: true, dismissed_at: '2026-10-03' })
    const wrapper = mountCard({ surface: 'signer_blocked_email', ignoreDismissal: true })

    expect(wrapper.get('[data-testid="plan-trial-offer"]').text()).toContain('יש לכם טופס שאוסף חתימות.')
    expect(wrapper.find('[data-testid="plan-trial-offer-dismiss"]').exists()).toBe(false)
  })

  it('speaks about the account plainly when none of its forms collects signatures', () => {
    store.user!.plan_trial_offer = offer({ has_signature_form: false, has_form: true })
    const text = mountCard({ surface: 'landing', ignoreDismissal: true }).get('[data-testid="plan-trial-offer"]').text()

    expect(text).toContain('בתקופת הניסיון:')
    expect(text).not.toContain('אוסף חתימות')
  })

  it('waits for a first form', () => {
    expect(mountCard({ surface: 'sidebar', ignoreDismissal: true }).find('[data-testid="plan-trial-offer"]').exists()).toBe(false)
  })

  it('starts the trial for the account with the surface it came from', async () => {
    store.user!.plan_trial_offer = offer({ has_signature_form: true })
    state.start.mockResolvedValue({ started: true, user: trialUser })
    const wrapper = mountCard({ surface: 'quota_warning_email', ignoreDismissal: true })

    await wrapper.get('[data-testid="plan-trial-offer-start"]').trigger('click')
    await flushPromises()

    expect(state.start).toHaveBeenCalledWith({ surface: 'quota_warning_email', form_id: null })
    expect(wrapper.find('[data-testid="plan-trial-offer-accepted"]').exists()).toBe(true)
  })
})

/**
 * Where publishing a signature form starts the trial by itself (the API's
 * `hybrid` mode), the share page of that form offers nothing: it says the
 * trial is starting, then what just happened, and falls back to the offer if
 * the trial never came.
 */
describe('the share page after publishing starts the trial', () => {
  async function withArrival(status: string, user: Record<string, unknown> | null = null) {
    const { usePlanTrialArrivalState } = await import('../../composables/usePlanTrialArrival')
    const arrival = usePlanTrialArrivalState()
    arrival.value = { formId: signatureForm.id, status, offer: offer({ starts_on_publish: true }), claimed: false }
    if (user) store.user = user
    return arrival
  }

  afterEach(async () => {
    const { usePlanTrialArrivalState } = await import('../../composables/usePlanTrialArrival')
    usePlanTrialArrivalState().value = null
  })

  it('says the trial is starting, with no button to start it', async () => {
    store.user = { id: 1, plan_tier: 'free', plan_trial_offer: offer({ starts_on_publish: true }), active_plan_grant: null }
    const arrival = await withArrival('pending')
    const wrapper = mountCard()

    const pending = wrapper.get('[data-testid="plan-trial-auto-pending"]')
    expect(pending.find('h2').text()).toBe('מפעילים את תקופת הניסיון')
    expect(pending.text()).toContain('14 ימי בייסיק בחינם, בלי כרטיס אשראי')
    expect(wrapper.find('[data-testid="plan-trial-offer-start"]').exists()).toBe(false)
    expect(arrival.value?.claimed).toBe(true)
    expect(state.logEvent).not.toHaveBeenCalledWith('plan_trial_offer_shown', expect.anything())
  })

  it('says what just happened once the trial is on: plan, days, no card, what it opened and the end date', async () => {
    await withArrival('started', { ...trialUser })
    const wrapper = mountCard()

    const started = wrapper.get('[data-testid="plan-trial-auto-started"]')
    expect(started.find('h2').text()).toBe('קיבלתם 14 ימי בייסיק בחינם')
    expect(started.text()).toContain('הטופס הזה אוסף חתימות, אז הפעלנו לחשבון שלכם את בייסיק בחינם, בלי כרטיס אשראי.')
    expect(wrapper.findAll('[data-testid="plan-trial-auto-reasons"] li').map(li => li.text())).toEqual([
      '150 מסמכים חתומים בחודש, במקום 5',
      'המשיבים יכולים לצרף קבצים',
      'טפסים בלי המיתוג של Formy',
    ])
    expect(wrapper.get('[data-testid="plan-trial-auto-terms"]').text()).toContain('17 באוקטובר 2026')
    expect(started.text()).toContain('לא כלולים בניסיון')
    expect(started.text()).not.toMatch(/[«»]|\{\w+\}/)
    expect(state.logEvent).toHaveBeenCalledWith('plan_trial_auto_started_shown', { surface: 'share_page', tier: 'basic' })
  })

  it('keeps saying the trial is starting when the workspace already reads the trial\'s plan before /user does', async () => {
    store.user = { id: 1, plan_tier: 'free', plan_trial_offer: offer({ starts_on_publish: true }), active_plan_grant: null }
    workspace.value = { id: 7, is_admin: true, plan_tier: 'basic' }
    await withArrival('pending')
    const wrapper = mountCard()

    expect(wrapper.find('[data-testid="plan-trial-offer"]').exists()).toBe(true)
    expect(wrapper.get('[data-testid="plan-trial-auto-pending"]').find('h2').text()).toBe('מפעילים את תקופת הניסיון')
    expect(wrapper.find('[data-testid="plan-trial-offer-start"]').exists()).toBe(false)
  })

  it.each([
    ['a teammate', { id: 8, is_admin: false, plan_tier: 'free' }],
    ['a co-admin who is not the account owner', { id: 8, is_admin: true, is_quota_owner: false, plan_tier: 'free' }],
  ])('says nothing is starting to %s', async (_label, current) => {
    store.user = { id: 1, plan_tier: 'free', plan_trial_offer: offer({ starts_on_publish: true }), active_plan_grant: null }
    workspace.value = current
    await withArrival('pending')
    const wrapper = mountCard()

    expect(wrapper.find('[data-testid="plan-trial-auto-pending"]').exists()).toBe(false)
  })

  it('offers the trial as before when it did not come', async () => {
    store.user = { id: 1, plan_tier: 'free', plan_trial_offer: offer({ starts_on_publish: true }), active_plan_grant: null }
    await withArrival('missed')
    const wrapper = mountCard()

    expect(wrapper.find('[data-testid="plan-trial-auto-pending"]').exists()).toBe(false)
    expect(wrapper.get('[data-testid="plan-trial-offer-start"]').text()).toBe('הפעלת הניסיון בחינם')
  })

  it('leaves the share page of another form to the offer', async () => {
    store.user = { id: 1, plan_tier: 'free', plan_trial_offer: offer({ starts_on_publish: true }), active_plan_grant: null }
    await withArrival('pending')
    const wrapper = mountCard({ form: { ...signatureForm, id: 456 } })

    expect(wrapper.find('[data-testid="plan-trial-auto-pending"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="plan-trial-offer-start"]').exists()).toBe(true)
  })
})
