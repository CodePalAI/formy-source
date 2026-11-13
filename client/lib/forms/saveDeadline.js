import { shouldRetryApiMutation } from '~/lib/api-retry.js'

/**
 * How long one editor save may wait on the network before the editor stops
 * waiting and says the save did not go through.
 *
 * A save used to wait without limit. On a phone whose connection dropped (or
 * sat on a socket that would never answer) the request neither arrived nor
 * failed, `isSaving` stayed true until the 20 s watchdog fired, and the form
 * stayed `busy` after that, so every later autosave was skipped until the dead
 * request happened to settle (FORMY-PHP-2T: an owner's iPhone sent nothing for
 * over two minutes). Prod saves take p99 1.7 s and at most about 3 s, so 15 s
 * only ends requests that were not going to come back, and it ends them before
 * the watchdog, which then hears only about saves our own code left hanging.
 */
export const SAVE_REQUEST_DEADLINE_MS = 15_000

const DEADLINE_MARK = Symbol.for('formy.saveDeadline')

function deadlineReason() {
  const error = new Error('The save did not finish before the editor stopped waiting for it')
  error.name = 'AbortError'
  error[DEADLINE_MARK] = true
  return error
}

/**
 * The time limit for one save. `signal` aborts the request once it runs out,
 * or as soon as `expire()` is called; `expired` says which way the request
 * ended, whatever error the browser turned the abort into.
 */
export function createSaveDeadline(ms = SAVE_REQUEST_DEADLINE_MS, timers = globalThis) {
  const controller = typeof AbortController === 'function' ? new AbortController() : null
  let expired = false
  let timer = null

  const clear = () => {
    if (timer !== null) timers.clearTimeout(timer)
    timer = null
  }
  const expire = () => {
    clear()
    if (expired) return
    expired = true
    controller?.abort(deadlineReason())
  }
  if (controller) timer = timers.setTimeout(expire, ms)

  return {
    signal: controller?.signal,
    get expired() { return expired },
    expire,
    clear,
  }
}

/** Whether a request ended because something aborted it, a save deadline included. */
export function isAbortedRequest(error) {
  for (let current = error, depth = 0; current && depth < 3; current = current.cause, depth++) {
    if (current[DEADLINE_MARK] === true) return true
    if (current.name === 'AbortError' || current.name === 'TimeoutError') return true
  }
  return false
}

/**
 * Mutation options for the editor's own form saves.
 *
 * `networkMode: 'always'`: TanStack's default ('online') holds a mutation
 * without sending it while its online manager believes the device is offline,
 * which it learns only from the window's `offline`/`online` events. Mobile
 * Safari fires those unreliably, and a held save is invisible to the editor:
 * no request, no error, a save pill stuck on "saving". The editor already
 * explains an offline save and retries it on reconnect, so the request goes
 * out at once and fails fast instead.
 *
 * Retry: an aborted save is not sent again. Its deadline ran out, so a retry
 * would only wait out the same dead connection.
 */
export const EDITOR_SAVE_MUTATION_OPTIONS = Object.freeze({
  networkMode: 'always',
  retry: (failureCount, error) => !isAbortedRequest(error) && shouldRetryApiMutation(failureCount, error),
})
