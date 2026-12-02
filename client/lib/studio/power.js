import { shallowRef } from 'vue'
import { httpStatusOf } from '~/lib/sentry/httpStatus.js'

/**
 * Document Studio's power switch, as the browser meets it.
 *
 * Out of hours the switch may let the studio's engine sleep, and staff may
 * close the studio altogether. The API says so in three ways:
 *
 *   POST /studio/{workspace}/wake  `{ power: { managed, state } }`, state ready|starting|asleep
 *   503 `{ code: 'studio_starting', retry_after: 15 }`  a call that needed the sleeping engine
 *   403 `{ code: 'studio_paused' }`                     any call while the switch is off
 *
 * Waking takes a minute or two. A read is asked again after `retry_after`, a
 * bounded number of times, and so is a sample drawn by POST (a read in effect);
 * a write never is: the person sees the server's words and the waking banner,
 * and tries again when it is gone.
 */

export const STUDIO_STARTING = 'studio_starting'
export const STUDIO_PAUSED = 'studio_paused'

/** The wait between two tries when the server names none. */
export const STARTING_RETRY_AFTER_MS = 15_000

/** Twelve tries, 15 s apart: three minutes, past the engine's start of one to two. */
export const STARTING_RETRY_LIMIT = 12

function bodyOf(error) {
  const body = error?.data ?? error?.response?._data
  return body && typeof body === 'object' ? body : null
}

/** The `code` an error's JSON body carries, if any. */
export function studioErrorCode(error) {
  const code = bodyOf(error)?.code
  return typeof code === 'string' ? code : null
}

/** A 503 `studio_starting`: the engine is waking, the same call will work in a moment. */
export function isStudioStarting(error) {
  return httpStatusOf(error) === 503 && studioErrorCode(error) === STUDIO_STARTING
}

/** A 403 `studio_paused`: the power switch is off, the studio closed for now. */
export function isStudioPaused(error) {
  return httpStatusOf(error) === 403 && studioErrorCode(error) === STUDIO_PAUSED
}

/**
 * How long to wait before asking again: the body's `retry_after`, else the
 * `Retry-After` header (seconds), else 15 s, and never under 1 s or over a minute.
 */
export function startingRetryAfterMs(error) {
  const header = error?.response?.headers?.get?.('retry-after')
  const seconds = [bodyOf(error)?.retry_after, header]
    .map(value => (value === null || value === undefined || value === '' ? Number.NaN : Number(value)))
    .find(value => Number.isFinite(value) && value > 0)
  return seconds ? Math.min(Math.max(seconds * 1000, 1000), 60_000) : STARTING_RETRY_AFTER_MS
}

/**
 * A query's `retry`, extended for a waking engine: a 503 `studio_starting` is
 * asked again up to STARTING_RETRY_LIMIT times; anything else keeps the
 * query's own rule (`retry` as TanStack Query takes it).
 */
export function retryWhileStarting(retry = false) {
  return (count, error) => {
    if (isStudioStarting(error)) return count < STARTING_RETRY_LIMIT
    if (typeof retry === 'function') return retry(count, error)
    if (typeof retry === 'number') return count < retry
    return Boolean(retry)
  }
}

/** A query's `retryDelay`: the server's own wait for a waking engine, TanStack Query's back-off otherwise. */
export function startingRetryDelay(count, error) {
  return isStudioStarting(error) ? startingRetryAfterMs(error) : Math.min(1000 * 2 ** count, 30_000)
}

/**
 * `request()` asked again while it answers 503 `studio_starting`, after the
 * server's own wait and at most `limit` more times: `retryWhileStarting` for a
 * call made outside a query. Only for a call that is a read in effect (a
 * sample drawn, nothing kept that the next try would not keep the same way).
 * Any other answer settles it at once, and so does `signal` aborting during a
 * wait, with the starting answer it had.
 */
export function whileStarting(request, { signal, limit = STARTING_RETRY_LIMIT } = {}) {
  const attempt = count => request().catch((error) => {
    if (!isStudioStarting(error) || count >= limit || signal?.aborted) throw error
    return new Promise((resolve, reject) => {
      const onAbort = () => {
        clearTimeout(timer)
        reject(error)
      }
      const timer = setTimeout(() => {
        signal?.removeEventListener('abort', onAbort)
        resolve(attempt(count + 1))
      }, startingRetryAfterMs(error))
      signal?.addEventListener('abort', onAbort, { once: true })
    })
  })
  return attempt(0)
}

const WAKE_STATES = new Set(['ready', 'starting', 'asleep'])

/**
 * The wake call's answer, read defensively. Only a managed engine that is
 * starting or asleep is worth a word on screen; an unmanaged one (the deploy's
 * own capacity, a local or CI set-up) is always ready.
 */
export function readWakeAnswer(response) {
  const power = response?.power
  const managed = power?.managed === true
  const state = managed && WAKE_STATES.has(power?.state) ? power.state : 'ready'
  return { managed, state, waking: state !== 'ready' }
}

/**
 * What the studio's responses said lately, for its shell: `starting` counts
 * the 503 `studio_starting` answers and `paused` the 403 `studio_paused` ones,
 * whichever page's call met them. Bumped only in the browser (from the fetch
 * layer's error hook), so a server render never shares it between visitors.
 */
export const studioPowerSignals = shallowRef({ starting: 0, paused: 0 })

/** Records a failed studio response's power code, if it carries one. */
export function noteStudioResponse(status, body) {
  if (import.meta.server) return
  const code = body && typeof body === 'object' ? body.code : null
  const signals = studioPowerSignals.value
  if (Number(status) === 503 && code === STUDIO_STARTING) {
    studioPowerSignals.value = { ...signals, starting: signals.starting + 1 }
  } else if (Number(status) === 403 && code === STUDIO_PAUSED) {
    studioPowerSignals.value = { ...signals, paused: signals.paused + 1 }
  }
}

/** Whether a request (the path handed to `$fetch`) is one of the studio's. */
export function isStudioRequest(request) {
  return typeof request === 'string' && request.startsWith('/studio/')
}
