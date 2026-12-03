import { computed, onScopeDispose, ref, toValue, watch } from 'vue'
import { studioApi } from '~/api/studio'
import { readWakeAnswer, studioPowerSignals } from '~/lib/studio/power'

/** Asked again every ten seconds while the engine starts. */
export const WAKE_POLL_MS = 10_000

/** And no longer after five minutes: a start takes one to two, so past that the banner would only mislead. */
export const WAKE_GIVE_UP_MS = 5 * 60_000

/** How long "ready" stays on screen after a wait. */
export const WOKE_NOTE_MS = 6_000

/**
 * Opening the studio wakes its engine when the power switch let it sleep
 * (`POST /studio/{workspace}/wake`). While it starts, the shell says so in a
 * quiet banner and asks again every ten seconds until it is ready; nothing
 * waits for it, since the library, the runs and the templates are read
 * without the engine. A call that meets the engine asleep later on (a 503
 * `studio_starting`, from any page) starts the same wait again.
 *
 * `state` is `idle` (nothing to say), `waking` (starting or asleep) or `woke`
 * (ready after a wait, for a few seconds). Failures stay quiet: a wake that
 * could not be asked changes nothing on screen.
 *
 * @param {import('vue').MaybeRefOrGetter<number|null>} workspaceId
 * @param {import('vue').MaybeRefOrGetter<boolean>} active whether the studio is open here at all
 */
export function useStudioWake(workspaceId, active) {
  const state = ref('idle')
  let run = 0
  let timer = null
  let controller = null
  let startedAt = 0

  function clear() {
    clearTimeout(timer)
    timer = null
    controller?.abort()
    controller = null
  }

  /** Stops asking; an answer still on its way is ignored. */
  function stop() {
    run += 1
    clear()
  }

  function finish(next) {
    clear()
    state.value = next
    if (next === 'woke') {
      timer = setTimeout(() => {
        timer = null
        state.value = 'idle'
      }, WOKE_NOTE_MS)
    }
  }

  function later(id, own) {
    if (Date.now() - startedAt + WAKE_POLL_MS > WAKE_GIVE_UP_MS) {
      finish('idle')
      return
    }
    timer = setTimeout(() => ask(id, own), WAKE_POLL_MS)
  }

  function ask(id, own) {
    const mine = new AbortController()
    controller = mine
    studioApi.wake(id, { signal: mine.signal })
      .then((response) => {
        if (own !== run) return
        const answer = readWakeAnswer(response)
        if (answer.waking) {
          state.value = 'waking'
          later(id, own)
          return
        }
        finish(state.value === 'waking' ? 'woke' : 'idle')
      })
      .catch(() => {
        // Quiet: while a wait is on screen it is asked again, otherwise nothing is said.
        if (own !== run || mine.signal.aborted) return
        if (state.value === 'waking') later(id, own)
      })
      .finally(() => {
        if (controller === mine) controller = null
      })
  }

  /** Asks now; `starting` when a call already met the engine asleep, so the banner shows at once. */
  function start({ starting = false } = {}) {
    stop()
    const id = toValue(workspaceId)
    if (import.meta.server || !id || !toValue(active)) {
      state.value = 'idle'
      return
    }
    startedAt = Date.now()
    if (starting) state.value = 'waking'
    ask(id, run)
  }

  watch([() => toValue(workspaceId), () => Boolean(toValue(active))], () => start(), { immediate: true })

  watch(() => studioPowerSignals.value.starting, () => {
    if (state.value !== 'waking') start({ starting: true })
  })

  onScopeDispose(stop)

  return {
    state,
    waking: computed(() => state.value === 'waking'),
  }
}
