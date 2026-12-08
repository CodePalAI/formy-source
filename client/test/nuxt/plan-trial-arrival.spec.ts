// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, mount } from '@vue/test-utils'
import { defineComponent, h } from 'vue'
import { QueryClient, VueQueryPlugin, useQueryClient } from '@tanstack/vue-query'
import { createPinia, setActivePinia } from 'pinia'
import { collectsSignatures, usePlanTrialArrival } from '../../composables/usePlanTrialArrival'
import { useAuthStore } from '../../stores/auth'
import { translateWith } from '../support/i18n'

enableAutoUnmount(afterEach)

const mocks = vi.hoisted(() => ({
  getUser: vi.fn(),
  success: vi.fn(),
}))

vi.mock('~/api/auth', () => ({
  authApi: { user: { get: (...args: unknown[]) => mocks.getUser(...args) } },
}))
vi.mock('~/composables/useAlert', () => ({
  useAlert: () => ({ success: mocks.success, error: vi.fn(), warning: vi.fn() }),
}))

const signatureForm = {
  id: 3,
  visibility: 'public',
  properties: [{ id: 's', type: 'signature', name: 'חתימה' }],
}
const freeUser = { id: 11, plan_tier: 'free', is_subscribed: false, active_plan_grant: null }
const trialUser = {
  ...freeUser,
  plan_tier: 'basic',
  is_subscribed: true,
  active_plan_grant: { source: 'trial', tier: 'basic', days_left: 14, ends_at: '2026-10-13T10:00:00Z' },
}

function mountArrival(user: Record<string, unknown> = freeUser) {
  let api: ReturnType<typeof usePlanTrialArrival> | undefined
  let queryClient: ReturnType<typeof useQueryClient> | undefined
  let store: ReturnType<typeof useAuthStore> | undefined
  mount(defineComponent({
    setup() {
      // The same store instance the composable reads.
      store = useAuthStore()
      store.$patch({ token: 'session-jwt' })
      store.setUser({ ...user })
      api = usePlanTrialArrival()
      queryClient = useQueryClient()
      return () => h('div')
    },
  }), { global: { plugins: [[VueQueryPlugin, { queryClient: new QueryClient() }]] } })
  return { expectTrial: api!.expectTrial, queryClient: queryClient!, store: store! }
}

beforeEach(() => {
  // The app's i18n instance is not installed in this environment.
  const nuxtApp = useNuxtApp() as unknown as { $i18n?: unknown, provide: (name: string, value: unknown) => void }
  if (!nuxtApp.$i18n) {
    nuxtApp.provide('i18n', {
      t: (key: string, params?: Record<string, unknown>, count?: number) =>
        translateWith('he', key, count === undefined ? params : { ...params, count }),
    })
  }
  setActivePinia(createPinia())
  vi.useFakeTimers()
  mocks.getUser.mockReset()
  mocks.success.mockReset()
})
afterEach(() => {
  vi.useRealTimers()
})

/**
 * The trial starts off the request that published the form, so the page the
 * author lands on still said "Free" and nothing in the app mentioned the trial.
 */
describe('announcing the signature-form trial when it arrives', () => {
  it('knows which forms collect signatures', () => {
    expect(collectsSignatures(signatureForm)).toBe(true)
    expect(collectsSignatures({ properties: [], signing_flow_enabled: true })).toBe(true)
    expect(collectsSignatures({ properties: [{ type: 'text' }] })).toBe(false)
    expect(collectsSignatures(null)).toBe(false)
  })

  it('looks again after a signature form is published, and announces the trial once', async () => {
    mocks.getUser.mockResolvedValueOnce({ ...freeUser }).mockResolvedValue({ ...trialUser })
    const { expectTrial, queryClient, store } = mountArrival()
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries')

    expectTrial(signatureForm)
    await vi.advanceTimersByTimeAsync(2500)
    expect(mocks.success).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(3500)
    expect(mocks.success).toHaveBeenCalledTimes(1)
    const [description, , options] = mocks.success.mock.calls[0]
    expect(options.title).toBe('קיבלתם 14 ימי בייסיק בחינם')
    expect(description).toContain('בייסיק')
    expect(description).not.toMatch(/\{\w+\}/)
    expect(store.user.active_plan_grant.source).toBe('trial')
    expect(queryClient.getQueryData(['user'])).toMatchObject({ plan_tier: 'basic' })
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['workspaces'] })

    // The remaining checks were cancelled.
    await vi.advanceTimersByTimeAsync(30000)
    expect(mocks.getUser).toHaveBeenCalledTimes(2)
    expect(mocks.success).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['a draft', { ...signatureForm, visibility: 'draft' }, freeUser],
    ['a form without signatures', { ...signatureForm, properties: [{ type: 'text' }] }, freeUser],
    ['an account that already has a grant', signatureForm, { ...freeUser, active_plan_grant: { source: 'admin' } }],
    ['an account that pays', signatureForm, { ...freeUser, plan_tier: 'lite', is_subscribed: true }],
  ])('does not look for a trial after publishing %s', async (_label, form, user) => {
    const { expectTrial } = mountArrival(user)

    expectTrial(form)
    await vi.advanceTimersByTimeAsync(30000)

    expect(mocks.getUser).not.toHaveBeenCalled()
  })

  it('stops without asking the server once the author signs out', async () => {
    mocks.getUser.mockResolvedValue({ ...trialUser })
    const { expectTrial, store } = mountArrival()

    expectTrial(signatureForm)
    // Logging out clears both; a /user request without a session would open
    // the "session expired" prompt over the login page.
    store.$patch({ token: null })
    store.setUser(null)
    await vi.advanceTimersByTimeAsync(30000)

    expect(mocks.getUser).not.toHaveBeenCalled()
    expect(mocks.success).not.toHaveBeenCalled()
  })

  it('does not announce a trial to someone else who signs in meanwhile', async () => {
    mocks.getUser.mockResolvedValue({ ...trialUser, id: 99 })
    const { expectTrial, store } = mountArrival()

    expectTrial(signatureForm)
    store.setUser({ ...trialUser, id: 99 })
    await vi.advanceTimersByTimeAsync(30000)

    expect(mocks.getUser).not.toHaveBeenCalled()
    expect(mocks.success).not.toHaveBeenCalled()
  })

  it('stops quietly when no trial arrives', async () => {
    mocks.getUser.mockResolvedValue({ ...freeUser })
    const { expectTrial } = mountArrival()

    expectTrial(signatureForm)
    await vi.advanceTimersByTimeAsync(30000)

    expect(mocks.getUser).toHaveBeenCalledTimes(4)
    expect(mocks.success).not.toHaveBeenCalled()
  })
})

/**
 * In `offer` mode the trial is offered, not started on publish: the share page
 * asks. Nothing is announced; one refetch tells the sidebar and the quota
 * banner that the account now has a signature form to offer it for.
 */
describe('when the trial is offered rather than started', () => {
  const offer = { eligible: true, tier: 'basic', days: 14, reasons: [], withheld: [], dismissed_at: null }

  it('refetches the account once and announces nothing', async () => {
    const offeredUser = { ...freeUser, plan_trial_offer: { ...offer, has_signature_form: false } }
    const refreshed = { ...offeredUser, plan_trial_offer: { ...offer, has_signature_form: true } }
    mocks.getUser.mockResolvedValue(refreshed)
    const { expectTrial, queryClient, store } = mountArrival(offeredUser)

    expectTrial(signatureForm)
    await vi.advanceTimersByTimeAsync(30000)

    expect(mocks.getUser).toHaveBeenCalledTimes(1)
    expect(mocks.success).not.toHaveBeenCalled()
    expect(store.user.plan_trial_offer.has_signature_form).toBe(true)
    expect(queryClient.getQueryData(['user'])).toMatchObject({ plan_trial_offer: { has_signature_form: true } })
  })

  it('does not ask again when the account already knows of a signature form', async () => {
    const { expectTrial } = mountArrival({ ...freeUser, plan_trial_offer: { ...offer, has_signature_form: true } })

    expectTrial(signatureForm)
    await vi.advanceTimersByTimeAsync(30000)

    expect(mocks.getUser).not.toHaveBeenCalled()
    expect(mocks.success).not.toHaveBeenCalled()
  })
})

/**
 * The default (`hybrid`): an eligible account is still offered the trial at
 * the plan walls, but publishing a signature form starts it. The share page
 * of that form follows the start through the arrival state.
 */
describe('when publishing starts the trial and the walls still offer it', () => {
  const offer = { eligible: true, tier: 'basic', days: 14, reasons: [], withheld: [], dismissed_at: null, has_signature_form: false, starts_on_publish: true }
  const offeredUser = { ...freeUser, plan_trial_offer: offer }

  it('watches for the trial and lets a share page that shows it keep the toast quiet', async () => {
    const { usePlanTrialArrivalState } = await import('../../composables/usePlanTrialArrival')
    // A user the module has not announced a trial to yet.
    mocks.getUser.mockResolvedValue({ ...trialUser, id: 13 })
    const { expectTrial, store } = mountArrival({ ...offeredUser, id: 13 })
    const arrival = usePlanTrialArrivalState()

    expectTrial(signatureForm)
    expect(arrival.value).toMatchObject({ formId: 3, status: 'pending', offer: { tier: 'basic' } })
    arrival.value!.claimed = true

    await vi.advanceTimersByTimeAsync(2500)
    expect(arrival.value).toMatchObject({ formId: 3, status: 'started' })
    expect(store.user.active_plan_grant.source).toBe('trial')
    expect(mocks.success).not.toHaveBeenCalled()
    arrival.value = null
  })

  it('announces the trial with a toast when no share page shows it', async () => {
    const { usePlanTrialArrivalState } = await import('../../composables/usePlanTrialArrival')
    mocks.getUser.mockResolvedValue({ ...trialUser, id: 12 })
    const { expectTrial } = mountArrival({ ...offeredUser, id: 12 })

    expectTrial(signatureForm, 77)
    expect(usePlanTrialArrivalState().value).toMatchObject({ formId: 77, status: 'pending' })
    await vi.advanceTimersByTimeAsync(2500)

    expect(mocks.success).toHaveBeenCalledTimes(1)
    usePlanTrialArrivalState().value = null
  })

  it('gives up after the last check and hands the share page back to the offer', async () => {
    const { usePlanTrialArrivalState } = await import('../../composables/usePlanTrialArrival')
    const refreshed = { ...offeredUser, plan_trial_offer: { ...offer, has_signature_form: true } }
    mocks.getUser.mockResolvedValue(refreshed)
    const { expectTrial, store } = mountArrival(offeredUser)

    expectTrial(signatureForm)
    await vi.advanceTimersByTimeAsync(30000)

    expect(mocks.getUser).toHaveBeenCalledTimes(4)
    expect(usePlanTrialArrivalState().value).toMatchObject({ status: 'missed' })
    expect(store.user.plan_trial_offer.has_signature_form).toBe(true)
    expect(mocks.success).not.toHaveBeenCalled()
    usePlanTrialArrivalState().value = null
  })
})
