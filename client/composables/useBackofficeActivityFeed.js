import { onScopeDispose, ref, unref, watch } from 'vue'
import { backofficeApi } from '~/api/backoffice'

/**
 * Polls `/admin/activity-pulse` on the same cadence as the users table's auto
 * refresh and hands the caller the events that happened since the last poll.
 *
 * Why a cursor on the server rather than a diff of the table rows: the table is
 * filtered, sorted and paginated, so "someone registered" is only visible if
 * that someone happens to land on the page being shown. The pulse answers the
 * question globally, and echoing its `generated_at` back as the next `since`
 * keeps the window continuous and gap-free even if a poll is slow.
 *
 * The first poll after mount is a baseline: it establishes the cursor and
 * reports nothing, so opening the console does not fire a burst of alerts for
 * things that happened while it was closed.
 */

export const PULSE_INTERVAL_MS = 30000

export function useBackofficeActivityFeed(enabled, options = {}) {
  const { intervalMs = PULSE_INTERVAL_MS, onEvents, initialSince = null } = options

  // Seeding the cursor turns the first poll from a baseline into a backfill.
  // The users console wants the baseline — opening it must not fire a burst of
  // toasts for things that happened while it was closed — but a *feed* that
  // starts empty and stays empty until something happens looks broken, so the
  // caller chooses. The server clamps how far back this may reach either way.
  const cursor = ref(initialSince)
  const isPolling = ref(false)
  const lastPolledAt = ref(null)
  const seen = new Set()

  let timer = null
  let inFlight = false

  function poll() {
    if (!import.meta.client || inFlight) return Promise.resolve([])
    // Matches the table's `refetchIntervalInBackground: false`: a console left
    // open on a background tab should not keep hitting the API, and alerts for
    // a tab nobody is looking at are noise queued up for later.
    if (typeof document !== 'undefined' && document.hidden) return Promise.resolve([])

    inFlight = true
    isPolling.value = true

    const params = cursor.value ? { since: cursor.value } : {}

    return Promise.resolve()
      .then(() => backofficeApi.activityPulse(params))
      .then((response) => {
        if (response?.generated_at) cursor.value = response.generated_at
        lastPolledAt.value = new Date().toISOString()

        const events = Array.isArray(response?.events) ? response.events : []
        // A row created within a second of the cursor can legitimately come
        // back twice (the window is inclusive on both ends); keys make that
        // harmless without narrowing the window and risking a missed event.
        const fresh = events.filter((event) => {
          const key = event?.key || `${event?.type}:${event?.at}`
          if (seen.has(key)) return false
          seen.add(key)
          return true
        })

        // The set is only a de-dup guard across adjacent polls, so it must not
        // grow without bound on a console left open for a day.
        if (seen.size > 500) {
          const keys = [...seen]
          seen.clear()
          for (const key of keys.slice(-200)) seen.add(key)
        }

        if (fresh.length && typeof onEvents === 'function') onEvents(fresh, response)

        return fresh
      })
      .catch(() => {
        // A failed poll is not worth an error toast: the next one is 30s away
        // and the table shows its own error state for real outages.
        return []
      })
      .finally(() => {
        inFlight = false
        isPolling.value = false
      })
  }

  function stop() {
    if (timer) {
      clearInterval(timer)
      timer = null
    }
  }

  function start() {
    if (!import.meta.client || timer) return
    // Baseline first, so the interval polls against a cursor from the moment
    // the operator switched alerts on rather than replaying earlier activity.
    poll()
    timer = setInterval(poll, intervalMs)
  }

  watch(
    () => Boolean(unref(enabled)),
    (isEnabled) => {
      if (isEnabled) start()
      else stop()
    },
    { immediate: true },
  )

  onScopeDispose(stop)

  return { cursor, isPolling, lastPolledAt, poll, start, stop }
}
