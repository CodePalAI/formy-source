import { ref } from 'vue'
import { useQueryClient } from '@tanstack/vue-query'
import { authApi } from '~/api/auth'
import { useAuthStore } from '~/stores/auth'
import { useAlert } from '~/composables/useAlert'
import { trialPlanLabel, trialDateLabel, freeSignedAllowance } from '~/composables/usePlanTrial'

// Long enough for the queued StartPlanTrial job on a busy queue; each check is
// one small request, and the first to see the trial ends the rest.
const CHECK_DELAYS_MS = [2500, 6000, 12000, 25000]

let timers = []
// Two checks can be in flight at once on a slow network; announce once.
let announcedUserId = null

/**
 * The trial that publishing a signature form is starting, for the share page
 * of that form: `{ formId, status, offer, claimed }`. `status` is `pending`
 * until the account comes back on the trial (`started`) or the checks run
 * out (`missed`, where the share page offers the trial as before). `offer` is
 * the offer as it stood at publish, kept because the account loses it the
 * moment the trial starts and the share page still names what the trial
 * opened. `claimed` is set while a share page shows it, so the toast does not
 * say the same thing over it. Client-only: nothing sets it on the server.
 */
const arrival = ref(null)

export function usePlanTrialArrivalState() {
  return arrival
}

const clearChecks = () => {
  timers.forEach(clearTimeout)
  timers = []
}

export function collectsSignatures(form) {
  if (form?.signing_flow_enabled) return true
  return Array.isArray(form?.properties) && form.properties.some(property => property?.type === 'signature')
}

/**
 * Tell the author the moment their first signature form earns them the trial,
 * where trials start on publish (`FORMY_PLAN_TRIAL_START=hybrid`, the
 * default, or `auto`). The offer says which (`plan_trial_offer.starts_on_publish`);
 * in `auto` there is no offer at all. Where the trial is only offered
 * (`offer`), nothing here announces anything: the share page asks.
 *
 * The trial starts off the request that published the form (a queued job
 * that waits for the save to commit), so the publish response cannot carry
 * it. Until something refetched the account, the header kept saying "Free"
 * on the page the author landed on, and nothing in the app mentioned the
 * trial the welcome email was announcing at the same moment.
 *
 * Call in setup; `expectTrial()` may then run from any handler. The checks
 * outlive the component, because publishing from the editor navigates away
 * before the trial exists. Only the query client is taken in setup: the
 * store and the app are read when a signature form actually went public,
 * so the many callers of `useForms()` pay nothing for this.
 */
export function usePlanTrialArrival() {
  const queryClient = useQueryClient()

  const announce = (nuxtApp, user) => {
    const t = nuxtApp.$i18n.t
    const grant = user.active_plan_grant
    const plan = trialPlanLabel(t, grant.tier)
    const days = Number(grant.days_left ?? 0)
    const date = trialDateLabel(grant.ends_at)
    const free = freeSignedAllowance(grant.free_signed)

    nuxtApp.runWithContext(() => useAlert().success(
      t('dashboard.plan_trial.description', { plan, date, free }),
      12000,
      { title: t('dashboard.plan_trial.started_title', { plan, count: days }, days), icon: 'i-heroicons-gift' },
    ))
  }

  // A failed request is simply another miss; a failure after the trial is
  // found is a bug, and surfaces as one.
  const settle = (status) => {
    if (arrival.value?.status === 'pending') arrival.value = { ...arrival.value, status }
  }

  const check = (authStore, nuxtApp, userId, last = false) => {
    // Signed out, or someone else signed in, since the form was published.
    // Asking for /user without a session would raise the "session expired"
    // prompt over the login page.
    if (!authStore.token || authStore.user?.id !== userId) {
      clearChecks()
      arrival.value = null
      return Promise.resolve(false)
    }

    return authApi.user.get()
      .catch(() => null)
      .then((user) => {
        if (user?.active_plan_grant?.source !== 'trial' || authStore.user?.id !== user.id) {
          // The last check came back without the trial: the share page goes
          // back to offering it, with the account as it is now.
          if (last) {
            settle('missed')
            if (user && authStore.user?.id === user.id) {
              queryClient.setQueryData(['user'], user)
              authStore.updateUser(user)
            }
          }
          return false
        }
        settle('started')
        if (announcedUserId === user.id) return true
        announcedUserId = user.id
        clearChecks()
        queryClient.setQueryData(['user'], user)
        authStore.updateUser(user)
        // The workspace badge and every plan gate read the workspace.
        queryClient.invalidateQueries({ queryKey: ['workspaces'] })
        // The share page of the form says it in full; elsewhere, a toast.
        if (!arrival.value?.claimed) announce(nuxtApp, user)
        return true
      })
  }

  // Where the trial is offered rather than started, publishing starts
  // nothing. The share page offers it for the form on screen; one refetch lets
  // the sidebar and the quota banner know the account now has a signature
  // form to offer it for.
  const refreshOffer = (authStore, userId) => {
    if (!authStore.token || authStore.user?.id !== userId) return Promise.resolve(false)

    return authApi.user.get()
      .catch(() => null)
      .then((user) => {
        if (!user || authStore.user?.id !== user.id) return false
        queryClient.setQueryData(['user'], user)
        authStore.updateUser(user)
        return true
      })
  }

  /**
   * After a form went public: if it collects signatures and the account is on
   * Free with no grant yet, watch for the trial it may just have started.
   * `formId` names the form when the object passed is a draft of it.
   */
  const expectTrial = (form, formId = form?.id ?? null) => {
    if (import.meta.server || form?.visibility !== 'public' || !collectsSignatures(form)) return
    const authStore = useAuthStore()
    const user = authStore.user
    if (!user || user.active_plan_grant || user.is_subscribed || (user.plan_tier && user.plan_tier !== 'free')) return

    clearChecks()
    const offer = user.plan_trial_offer
    if (offer && !offer.starts_on_publish) {
      if (!offer.has_signature_form) {
        timers = [setTimeout(() => refreshOffer(authStore, user.id), CHECK_DELAYS_MS[0])]
      }
      return
    }

    // An eligible account where publishing starts the trial: its share page
    // waits for it rather than offering it.
    arrival.value = offer?.eligible && formId
      ? { formId, status: 'pending', offer, claimed: false }
      : null

    const nuxtApp = useNuxtApp()
    const lastIndex = CHECK_DELAYS_MS.length - 1
    timers = CHECK_DELAYS_MS.map((delay, index) => setTimeout(() => check(authStore, nuxtApp, user.id, index === lastIndex), delay))
  }

  return { expectTrial }
}
