// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, mount } from '@vue/test-utils'
import { nextTick, ref } from 'vue'
import { FALLBACK_PLAN_MATRIX } from '../../lib/billing/plan-matrix'
import { translateWith } from '../support/i18n'

enableAutoUnmount(afterEach)

type Workspace = Record<string, unknown>

const workspace = ref<Workspace | null>(null)
const matrix = ref(structuredClone(FALLBACK_PLAN_MATRIX))
const billingEnabled = ref(true)
const openUpgrade = vi.fn()
const logEvent = vi.fn()

vi.mock('~/composables/query/useCurrentWorkspace', () => ({
  useCurrentWorkspace: () => ({ current: workspace, workspaces: ref([]) }),
}))
vi.mock('~/composables/useFeatureFlag', () => ({
  useFeatureFlagRef: (key: string, fallback: unknown) => {
    if (key === 'billing.enabled') return billingEnabled
    return key === 'plans' ? matrix : ref(fallback)
  },
}))
vi.mock('~/composables/usePlanLimitUpgrade', () => ({
  openPlanLimitUpgrade: (payload: unknown, options: unknown) => openUpgrade(payload, options),
}))
vi.mock('~/composables/useAmplitude', () => ({
  useAmplitude: () => ({ logEvent }),
}))
vi.mock('~/composables/query/useAuth', () => ({
  useAuth: () => ({ user: () => ({ data: ref({ id: 7 }) }) }),
}))

const trialOffer = vi.hoisted(() => ({
  available: false,
  start: vi.fn(),
  markShown: vi.fn(),
  trackInline: vi.fn(),
}))
vi.mock('~/composables/usePlanTrialOffer', async () => {
  const { computed, ref } = await import('vue')
  return {
    trialCoversWall: () => true,
    usePlanTrialOffer: () => ({
      available: computed(() => trialOffer.available),
      tier: computed(() => 'basic'),
      planName: computed(() => 'Basic'),
      days: computed(() => 14),
      starting: ref(false),
      error: ref(''),
      markShown: trialOffer.markShown,
      start: trialOffer.start,
      trackInline: trialOffer.trackInline,
    }),
  }
})

const SignedAllowanceNotice = (await import('~/components/dashboard/SignedAllowanceNotice.vue')).default
const SignedAllowancePublishDialog = (await import('~/components/dashboard/SignedAllowancePublishDialog.vue')).default
const { useSignedAllowanceConsequence } = await import('~/composables/useSignedAllowance')

const stubs = {
  UIcon: true,
  UButton: { props: ['label', 'loading', 'disabled'], emits: ['click'], template: '<button :data-label="label" @click="$emit(\'click\')">{{ label }}</button>' },
  ULink: { template: '<a><slot /></a>' },
  UModal: {
    props: ['title', 'description'],
    template: '<section><h2>{{ title }}</h2><p data-testid="description">{{ description }}</p><slot name="body" /><slot name="footer" /></section>',
  },
}

const stripIsolates = (value: string) => value.replace(/[\u2066-\u2069]/g, '')

function workspaceOn(tier: string, used: number, extra: Workspace = {}): Workspace {
  const limit = FALLBACK_PLAN_MATRIX.tiers[tier as keyof typeof FALLBACK_PLAN_MATRIX.tiers].limits.signed_submissions_limit
  return {
    id: 3,
    plan_tier: tier,
    plan_billing_interval: 'monthly',
    is_admin: true,
    is_quota_owner: true,
    signed_submissions_used: used,
    signed_submissions_limit: limit,
    signed_submissions_window: tier === 'free' ? 'month' : 'period',
    signed_submissions_resets_at: '2026-11-01T00:00:00+02:00',
    ...extra,
  }
}

const signatureForm = { id: 41, workspace_id: 3, visibility: 'public', properties: [{ id: 'sig', type: 'signature' }] }

beforeEach(() => {
  workspace.value = workspaceOn('free', 1)
  matrix.value = structuredClone(FALLBACK_PLAN_MATRIX)
  billingEnabled.value = true
  openUpgrade.mockReset()
  logEvent.mockReset()
  trialOffer.available = false
  trialOffer.start.mockReset().mockResolvedValue(null)
  trialOffer.markShown.mockReset()
  // vue-i18n picks the plural form from the third argument; the counts the
  // components pass by name are isolated for display and are not numbers.
  const t = (key: string, params: Record<string, unknown> = {}, plural?: number) => translateWith(
    'en', key, typeof plural === 'number' ? { ...params, n: plural } : params,
  )
  vi.stubGlobal('useI18n', () => ({ t, locale: ref('en') }))
})

afterEach(() => {
  vi.unstubAllGlobals()
  window.localStorage.clear()
})

describe('SignedAllowanceNotice', () => {
  it('states the balance quietly, and on Free what happens once it runs out', () => {
    const wrapper = mount(SignedAllowanceNotice, { props: { form: signatureForm }, global: { stubs } })
    const line = stripIsolates(wrapper.get('[data-testid="signed-allowance-line"]').text())

    expect(line).toContain('This form collects signatures. 4 of 5 signed documents left this month.')
    expect(line).toContain("Once they're used, people can't sign this form until")
    expect(wrapper.find('button').exists()).toBe(false)
    expect(logEvent).toHaveBeenCalledWith('signed_allowance_notice_shown', {
      surface: 'share_page', state: 'ok', tier: 'free', is_quota_owner: true,
    })
  })

  it('explains the consequence on a paid plan the first time a signature form is published, once', async () => {
    workspace.value = workspaceOn('lite', 2)
    let wrapper = mount(SignedAllowanceNotice, { props: { form: signatureForm }, global: { stubs } })
    expect(wrapper.text()).not.toContain("Once they're used")
    wrapper.unmount()

    const { notePublished } = useSignedAllowanceConsequence()
    notePublished(signatureForm.id)
    await nextTick()
    wrapper = mount(SignedAllowanceNotice, { props: { form: signatureForm }, global: { stubs } })
    expect(wrapper.text()).toContain("Once they're used")
    wrapper.unmount()

    wrapper = mount(SignedAllowanceNotice, { props: { form: signatureForm }, global: { stubs } })
    expect(wrapper.text()).not.toContain("Once they're used")
  })

  it('offers the next plan once the balance runs low', async () => {
    workspace.value = workspaceOn('free', 4)
    const wrapper = mount(SignedAllowanceNotice, { props: { form: signatureForm }, global: { stubs } })

    expect(stripIsolates(wrapper.get('[data-testid="signed-allowance-notice"]').text())).toContain('1 signed document left this month')
    await wrapper.get('[data-testid="signed-allowance-upgrade"]').trigger('click')

    expect(openUpgrade).toHaveBeenCalledWith(
      expect.objectContaining({ code: 'signed_submissions', current: 4, limit: 5, target_plan: 'lite' }),
      { workspaceId: 3 },
    )
  })

  it('replaces "published and active" with when signing resumes, and offers Unlimited from Pro', async () => {
    workspace.value = workspaceOn('pro', 500)
    const wrapper = mount(SignedAllowanceNotice, { props: { form: signatureForm, variant: 'hero' }, global: { stubs } })
    const hero = wrapper.get('[data-testid="signed-allowance-hero"]')

    expect(hero.text()).toContain("Your form is live, but it can't be signed until")
    expect(stripIsolates(hero.text())).toContain('All 500 signed documents this billing period are used.')
    expect(wrapper.get('[data-testid="signed-allowance-upgrade"]').text()).toBe('Talk to us about Unlimited')
    await wrapper.get('[data-testid="signed-allowance-upgrade"]').trigger('click')
    expect(openUpgrade).toHaveBeenCalledWith(expect.objectContaining({ target_plan: 'enterprise' }), { workspaceId: 3 })
  })

  it('shows the hero only once nothing is left', () => {
    workspace.value = workspaceOn('free', 4)
    const wrapper = mount(SignedAllowanceNotice, { props: { form: signatureForm, variant: 'hero' }, global: { stubs } })
    expect(wrapper.find('[data-testid="signed-allowance-hero"]').exists()).toBe(false)
  })

  it('asks everyone but the quota owner to tell the account owner, with no purchase', () => {
    workspace.value = workspaceOn('free', 5, { is_quota_owner: false, is_admin: true })
    const wrapper = mount(SignedAllowanceNotice, { props: { form: signatureForm }, global: { stubs } })

    expect(wrapper.get('[data-testid="signed-allowance-ask-owner"]').text()).toContain('Only the account owner can upgrade the plan.')
    expect(wrapper.find('[data-testid="signed-allowance-upgrade"]').exists()).toBe(false)
    expect(logEvent).toHaveBeenCalledWith('signed_allowance_notice_shown', expect.objectContaining({ is_quota_owner: false, state: 'exhausted' }))
  })

  it('offers an eligible Free owner the no-card trial first', async () => {
    trialOffer.available = true
    workspace.value = workspaceOn('free', 5)
    const wrapper = mount(SignedAllowanceNotice, { props: { form: signatureForm }, global: { stubs } })

    await wrapper.get('[data-testid="signed-allowance-trial"]').trigger('click')
    expect(trialOffer.start).toHaveBeenCalledWith(expect.objectContaining({ surface: 'share_page', formId: 41 }))
  })

  it('stays out of the way where nothing is metered or nobody signs', () => {
    for (const [form, record] of [
      [{ ...signatureForm, properties: [{ type: 'text' }] }, workspaceOn('free', 5)],
      [signatureForm, { ...workspaceOn('free', 5), signed_submissions_limit: null }],
      [{ ...signatureForm, visibility: 'draft' }, workspaceOn('free', 5)],
    ] as const) {
      workspace.value = record as Workspace
      const wrapper = mount(SignedAllowanceNotice, { props: { form }, global: { stubs } })
      expect(wrapper.html()).not.toContain('signed-allowance')
      wrapper.unmount()
    }
  })
})

describe('SignedAllowancePublishDialog', () => {
  it('says what a low balance means and publishes anyway when asked', async () => {
    const record = workspaceOn('free', 4)
    const wrapper = mount(SignedAllowancePublishDialog, {
      props: { form: { ...signatureForm, visibility: 'draft' }, workspace: record, surface: 'editor' },
      global: { stubs },
    })

    expect(stripIsolates(wrapper.get('h2').text())).toBe('Only 1 signed document left this month')
    expect(wrapper.get('[data-testid="description"]').text()).toContain("When they run out, people can't sign it until")
    expect(logEvent).toHaveBeenCalledWith('signed_allowance_publish_dialog_shown', {
      surface: 'editor', state: 'low', tier: 'free', is_quota_owner: true, target_plan: 'lite',
    })

    await wrapper.get('[data-testid="signed-allowance-publish-anyway"]').trigger('click')

    expect(wrapper.emitted('close')?.[0]).toEqual(['publish'])
    expect(logEvent).toHaveBeenCalledWith('signed_allowance_publish_choice', {
      choice: 'publish_anyway', surface: 'editor', state: 'low', target_plan: 'lite',
    })
  })

  it('hands the quota owner to the next plan', async () => {
    const wrapper = mount(SignedAllowancePublishDialog, {
      props: { form: signatureForm, workspace: workspaceOn('lite', 25), surface: 'share_page' },
      global: { stubs },
    })

    expect(wrapper.get('h2').text()).toBe('No signed documents left this billing period')
    expect(wrapper.get('[data-testid="signed-allowance-dialog-offer"]').text()).toContain('Basic includes up to 150 signed documents a month.')
    await wrapper.get('[data-testid="signed-allowance-upgrade"]').trigger('click')

    expect(wrapper.emitted('close')?.[0]).toEqual(['upgrade'])
    expect(logEvent).toHaveBeenCalledWith('signed_allowance_publish_choice', expect.objectContaining({ choice: 'upgrade', target_plan: 'basic' }))
  })

  it('offers a conversation about Unlimited from Pro', async () => {
    const wrapper = mount(SignedAllowancePublishDialog, {
      props: { form: signatureForm, workspace: workspaceOn('pro', 480), surface: 'editor' },
      global: { stubs },
    })

    expect(wrapper.get('[data-testid="signed-allowance-upgrade"]').text()).toBe('Talk to us about Unlimited')
    await wrapper.get('[data-testid="signed-allowance-upgrade"]').trigger('click')
    expect(wrapper.emitted('close')?.[0]).toEqual(['contact'])
  })

  it('gives everyone else no purchase, only the ask and publishing anyway', () => {
    const wrapper = mount(SignedAllowancePublishDialog, {
      props: { form: signatureForm, workspace: workspaceOn('basic', 150, { is_quota_owner: false }), surface: 'editor' },
      global: { stubs },
    })

    expect(wrapper.get('[data-testid="signed-allowance-dialog-ask-owner"]').text()).toContain('Only the account owner can upgrade the plan.')
    expect(wrapper.find('[data-testid="signed-allowance-upgrade"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="signed-allowance-publish-anyway"]').exists()).toBe(true)
  })

  it('starts the trial for an eligible Free owner and then publishes', async () => {
    trialOffer.available = true
    trialOffer.start.mockResolvedValue({ started: true })
    const wrapper = mount(SignedAllowancePublishDialog, {
      props: { form: signatureForm, workspace: workspaceOn('free', 5), surface: 'editor' },
      global: { stubs },
    })

    await wrapper.get('[data-testid="signed-allowance-trial"]').trigger('click')
    await Promise.resolve()
    await nextTick()

    expect(trialOffer.start).toHaveBeenCalledWith(expect.objectContaining({ surface: 'plan_gate', formId: 41 }))
    expect(wrapper.emitted('close')?.[0]).toEqual(['trial'])
  })
})

describe('during the signature-form trial', () => {
  const trialEnd = '2026-12-17T10:00:00+02:00'
  const onTrial = (used: number, extra: Workspace = {}) => workspaceOn('basic', used, {
    signed_submissions_resets_at: trialEnd,
    signed_submissions_trial: { ends_at: trialEnd, free_limit: 5 },
    ...extra,
  })
  const inHebrew = () => {
    const t = (key: string, params: Record<string, unknown> = {}, plural?: number) => translateWith(
      'he', key, typeof plural === 'number' ? { ...params, n: plural } : params,
    )
    vi.stubGlobal('useI18n', () => ({ t, locale: ref('he') }))
  }
  const noBillingPeriod = (text: string) => {
    expect(text).not.toMatch(/billing period|resets|renews|תקופת החיוב|מתחדש|[\u00AB\u00BB]/)
  }

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-03T12:00:00Z'))
  })
  afterEach(() => { vi.useRealTimers() })

  it('says the balance is the trial\'s, when the trial ends and what Free allows after, with no billing period or reset', async () => {
    const { notePublished } = useSignedAllowanceConsequence()
    notePublished(signatureForm.id)
    await nextTick()
    workspace.value = onTrial(0)
    const wrapper = mount(SignedAllowanceNotice, { props: { form: signatureForm }, global: { stubs } })
    const line = stripIsolates(wrapper.get('[data-testid="signed-allowance-line"]').text())

    expect(line).toBe('This form collects signatures. 150 of 150 signed documents left during the trial.'
      + " Once they're used, people can't sign this form until the trial ends, and what they fill in isn't saved."
      + ' The trial ends on December 17. From then on, the free plan includes 5 signed documents a month.')
    noBillingPeriod(line)
  })

  it('says it in Hebrew too', async () => {
    useSignedAllowanceConsequence().notePublished(null)
    await nextTick()
    inHebrew()
    workspace.value = onTrial(0)
    const wrapper = mount(SignedAllowanceNotice, { props: { form: signatureForm }, global: { stubs } })
    const line = stripIsolates(wrapper.get('[data-testid="signed-allowance-line"]').text())

    expect(line).toBe('בטופס הזה חותמים. נותרו 150 מתוך 150 מסמכים חתומים בתקופת הניסיון.'
      + ' תקופת הניסיון מסתיימת ב-17 בדצמבר, ומאותו יום המסלול החינמי כולל 5 מסמכים חתומים בחודש.')
    noBillingPeriod(line)
  })

  it('words a low balance and a spent one as the trial\'s, and says when signing resumes on Free', () => {
    workspace.value = onTrial(140)
    let wrapper = mount(SignedAllowanceNotice, { props: { form: signatureForm }, global: { stubs } })
    const notice = stripIsolates(wrapper.get('[data-testid="signed-allowance-notice"]').text())
    expect(notice).toContain('10 signed documents left during the trial')
    expect(notice).toContain('The trial ends on December 17. From then on, the free plan includes 5 signed documents a month.')
    noBillingPeriod(notice)
    wrapper.unmount()

    workspace.value = onTrial(150)
    wrapper = mount(SignedAllowanceNotice, { props: { form: signatureForm, variant: 'hero' }, global: { stubs } })
    const hero = stripIsolates(wrapper.get('[data-testid="signed-allowance-hero"]').text())
    expect(hero).toContain("Your form is live, but it can't be signed until December 17")
    expect(hero).toContain('All 150 signed documents during the trial are used.')
    expect(hero).toContain('Signing resumes on December 17, on the free plan (5 a month), or right away with a paid plan.')
    noBillingPeriod(hero)
  })

  it('says the same before publishing, in the dialog', () => {
    for (const [used, title, tail] of [
      [145, 'Only 5 signed documents left during the trial', 'The trial ends on December 17.'],
      [150, 'No signed documents left during the trial', 'Signing resumes on December 17, on the free plan (5 a month)'],
    ] as const) {
      const wrapper = mount(SignedAllowancePublishDialog, {
        props: { form: signatureForm, workspace: onTrial(used), surface: 'editor' },
        global: { stubs },
      })
      expect(stripIsolates(wrapper.get('h2').text())).toBe(title)
      const description = stripIsolates(wrapper.get('[data-testid="description"]').text())
      expect(description).toContain(tail)
      noBillingPeriod(description)
      wrapper.unmount()
    }
  })
})
