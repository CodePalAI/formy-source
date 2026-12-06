import { getCurrentScope, onScopeDispose, ref } from 'vue'

/**
 * A single ticking clock shared by every relative timestamp on the page.
 *
 * A 100-row users table carries several hundred `<BackofficeTimeAgo>`
 * instances. One `setInterval` each would be several hundred timers all waking
 * the tab to recompute the same `Date.now()`, so the interval lives here,
 * reference-counted: it starts with the first subscriber and is cleared when
 * the last one goes away, which matters because a modal full of timestamps
 * must not leave a timer running after it closes.
 *
 * 30s is comfortably finer than the smallest unit the formatter ever prints
 * once a value is more than a minute old, and inside that first minute the
 * callers render "עכשיו" anyway.
 */
export const BACKOFFICE_CLOCK_TICK_MS = 30000

const now = ref(Date.now())
let subscribers = 0
let timer = null

export function useBackofficeClock() {
  // On the server there is nothing to tick towards: the value is rendered once
  // and an interval would never be cleared.
  if (!import.meta.client) return now

  // A caller outside a component or effect scope can never release its slot, so
  // it must not take one: counting it would pin the reference count above zero
  // and leak the interval for the life of the tab. Such a caller still reads a
  // live clock, it just does not keep it alive.
  const scoped = Boolean(getCurrentScope())

  if (scoped) subscribers += 1

  // Refreshed on every subscribe, not only when the interval starts: a
  // component mounting 29 seconds into a tick would otherwise render against a
  // clock that is half a minute stale.
  now.value = Date.now()

  if (scoped && !timer) {
    timer = setInterval(() => {
      now.value = Date.now()
    }, BACKOFFICE_CLOCK_TICK_MS)
  }

  if (scoped) {
    onScopeDispose(() => {
      subscribers = Math.max(0, subscribers - 1)
      if (subscribers === 0 && timer) {
        clearInterval(timer)
        timer = null
      }
    })
  }

  return now
}
