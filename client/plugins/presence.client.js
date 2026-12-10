/**
 * Tells the server somebody is actually at the keyboard.
 *
 * The onboarding reminder emails need one fact the API cannot work out for
 * itself. A request proves a browser is open; it does not distinguish a person
 * mid-sentence in the form editor from a tab left running overnight next to a
 * background poll. Getting that wrong means "need a hand getting started?"
 * arrives while they are getting started, which is the single most avoidable
 * way for this product to look stupid.
 *
 * So the signal is narrow on purpose:
 *
 *  - Only real human input counts — pointer, key, scroll, touch. Never a timer,
 *    never a route change, never a fetch.
 *  - Only while the tab is visible and the window focused.
 *  - At most one call a minute, per tab, and only when something happened since
 *    the last one. An idle tab goes quiet within a minute and stays quiet.
 *  - Never while impersonating: an operator reading an account must not make
 *    that person look busy and silence their own reminders.
 *
 * Everything is best-effort and silent. Presence is a nicety; a failed ping
 * must never surface to a user or break a page.
 */

import { authApi } from '~/api/auth'

/** How often, at most, we tell the server. The server enforces this too. */
const PING_INTERVAL_MS = 60_000

/**
 * How long a single interaction counts for.
 *
 * Slightly longer than the interval so continuous work produces an unbroken
 * chain of pings, while a single stray mouse move on an abandoned tab produces
 * exactly one and then silence.
 */
const ACTIVITY_TTL_MS = 90_000

const INTERACTION_EVENTS = ['pointerdown', 'keydown', 'wheel', 'touchstart', 'scroll']

export default defineNuxtPlugin(() => {
  const isIframe = useIsIframe()

  // Embedded forms are somebody else's visitor filling in a form, not our user
  // working on one.
  if (isIframe) return

  // Automation is not presence. Without this an E2E run would look like a
  // person and silence the very emails the tests exist to check.
  if (navigator?.webdriver) return

  const actor = useCurrentActor()
  const authStore = useAuthStore()

  let lastInteractionAt = 0
  let lastPingAt = 0
  let timer = null
  let stopped = false

  const noteInteraction = () => {
    lastInteractionAt = Date.now()
  }

  const isEligible = () => {
    if (stopped) return false
    if (document.visibilityState !== 'visible') return false
    if (!document.hasFocus()) return false
    if (!actor.isAuthenticated?.value) return false
    if (authStore.isImpersonating) return false
    return Date.now() - lastInteractionAt < ACTIVITY_TTL_MS
  }

  const ping = () => {
    if (!isEligible()) return
    if (Date.now() - lastPingAt < PING_INTERVAL_MS) return

    lastPingAt = Date.now()

    authApi.user.ping().catch(() => {
      // Silent by design. A missed ping costs at most one delayed reminder;
      // a visible error costs the user's trust in the page.
    })
  }

  INTERACTION_EVENTS.forEach((event) => {
    window.addEventListener(event, noteInteraction, { passive: true, capture: true })
  })

  // Coming back to the tab is itself a sign of life, and the moment we most
  // want the server to know — it is when somebody resumes the work a reminder
  // would have interrupted.
  const onVisibility = () => {
    if (document.visibilityState !== 'visible') return
    noteInteraction()
    ping()
  }

  document.addEventListener('visibilitychange', onVisibility)
  window.addEventListener('focus', onVisibility)

  timer = window.setInterval(ping, PING_INTERVAL_MS)

  const teardown = () => {
    stopped = true
    if (timer !== null) {
      window.clearInterval(timer)
      timer = null
    }
    INTERACTION_EVENTS.forEach((event) => {
      window.removeEventListener(event, noteInteraction, { capture: true })
    })
    document.removeEventListener('visibilitychange', onVisibility)
    window.removeEventListener('focus', onVisibility)
  }

  window.addEventListener('beforeunload', teardown)

  // Signing out stops the pings immediately rather than at the next interval,
  // so the last thing a departing user does is not reported as presence.
  watch(
    () => actor.isAuthenticated?.value,
    (authenticated) => {
      if (!authenticated) {
        stopped = true
        return
      }
      stopped = false
      lastInteractionAt = Date.now()
    },
  )
})
