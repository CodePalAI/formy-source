import { getCurrentInstance, onBeforeUnmount, ref } from 'vue'
import { formsApi } from '~/api/forms'
import { isTransientPollError } from '~/lib/forms/ai-poll.js'
import { httpStatusOf } from '~/lib/sentry/httpStatus.js'
import {
  forgetGuestCapability,
  guestDeviceId,
  rememberGuestCapability,
} from '~/lib/forms/guest-ai-capability.js'

/**
 * The no-signup converter, from the visitor's side: check it is open, upload
 * one file, wait for the form, show it read-only.
 *
 * The page around it is cached for an hour, so whether the converter is open
 * is asked live, here, rather than trusted from the server render.
 */
export const GUEST_AI_STATES = Object.freeze({
  CHECKING: 'checking',
  CLOSED: 'closed',
  PAUSED: 'paused',
  IDLE: 'idle',
  UPLOADING: 'uploading',
  WORKING: 'working',
  READY: 'ready',
  FAILED: 'failed',
  EXPIRED: 'expired',
  REFUSED: 'refused',
})

// A guest's job waits behind every author's, and at most three pages take
// about a minute once it runs: poll for a little longer than the preview
// window the server keeps the result readable for (30 minutes).
export const GUEST_AI_POLL_INTERVAL_MS = 4000
export const GUEST_AI_MAX_POLLS = 450
const MAX_CONSECUTIVE_POLL_ERRORS = 3

const STOPPED_REASONS = new Set(['paused', 'budget_exhausted'])

function errorBody(error) {
  return error?.data ?? error?.response?._data ?? null
}

export function useGuestAiConverter({
  api = formsApi.aiGuest,
  pollIntervalMs = GUEST_AI_POLL_INTERVAL_MS,
  maxPolls = GUEST_AI_MAX_POLLS,
  fallbackMessage = 'לא הצלחנו להמיר את הקובץ. נסו שוב בעוד רגע.',
} = {}) {
  const state = ref(GUEST_AI_STATES.CHECKING)
  const status = ref(null)
  const reason = ref(null)
  const message = ref('')
  const structure = ref(null)
  const capability = ref(null)
  const claimableUntil = ref(null)

  let timer = null
  let polls = 0
  let pollErrors = 0
  let run = 0

  function stop() {
    if (timer !== null) clearTimeout(timer)
    timer = null
    run++
  }

  function fail(nextState, nextReason, nextMessage) {
    stop()
    state.value = nextState
    reason.value = nextReason
    message.value = nextMessage || fallbackMessage
  }

  function check() {
    state.value = GUEST_AI_STATES.CHECKING

    return Promise.resolve()
      .then(() => api.status())
      .then((payload) => {
        status.value = payload
        reason.value = payload?.reason ?? null
        if (payload?.enabled) {
          state.value = GUEST_AI_STATES.IDLE
        } else {
          state.value = STOPPED_REASONS.has(payload?.reason) ? GUEST_AI_STATES.PAUSED : GUEST_AI_STATES.CLOSED
        }
      })
      .catch(() => {
        // Not knowing is closed: the page's own copy still says how to convert.
        state.value = GUEST_AI_STATES.CLOSED
      })
  }

  function convert(file, captchaToken) {
    stop()
    const current = run
    state.value = GUEST_AI_STATES.UPLOADING
    reason.value = null
    message.value = ''
    structure.value = null

    return Promise.resolve()
      .then(() => api.generate(file, {
        captchaToken,
        consentVersion: status.value?.consent_version,
        deviceId: guestDeviceId(),
      }))
      .then((accepted) => {
        if (current !== run) return
        capability.value = accepted?.capability ?? null
        claimableUntil.value = accepted?.claimable_until ?? null
        rememberGuestCapability({ token: capability.value, claimableUntil: claimableUntil.value })
        state.value = GUEST_AI_STATES.WORKING
        polls = 0
        pollErrors = 0
        schedule(current)
      })
      .catch((error) => {
        if (current !== run) return
        const body = errorBody(error)
        const code = body?.reason ?? null
        if (STOPPED_REASONS.has(code)) {
          fail(GUEST_AI_STATES.PAUSED, code, body?.message)
          return
        }
        fail(GUEST_AI_STATES.REFUSED, code, body?.message)
      })
  }

  function schedule(current) {
    timer = setTimeout(() => poll(current), pollIntervalMs)
  }

  function poll(current) {
    if (current !== run || !capability.value) return

    Promise.resolve()
      .then(() => api.get(capability.value))
      .then((payload) => {
        if (current !== run) return
        pollErrors = 0

        if (payload?.status === 'completed' && payload?.result) {
          structure.value = payload.result
          state.value = GUEST_AI_STATES.READY
          return
        }

        if (payload?.status === 'failed') {
          forgetGuestCapability()
          fail(GUEST_AI_STATES.FAILED, payload?.error_code ?? null, payload?.message)
          return
        }

        polls++
        if (polls >= maxPolls) {
          fail(GUEST_AI_STATES.FAILED, 'timeout', null)
          return
        }

        schedule(current)
      })
      .catch((error) => {
        if (current !== run) return

        const code = httpStatusOf(error)
        if (code === 410 || code === 404) {
          forgetGuestCapability()
          fail(GUEST_AI_STATES.EXPIRED, errorBody(error)?.reason ?? 'expired', errorBody(error)?.message)
          return
        }

        if (!isTransientPollError(error)) pollErrors++
        if (pollErrors >= MAX_CONSECUTIVE_POLL_ERRORS) {
          fail(GUEST_AI_STATES.FAILED, null, null)
          return
        }

        schedule(current)
      })
  }

  /** Start over with another file. The last capability is dropped with it. */
  function reset() {
    stop()
    forgetGuestCapability()
    capability.value = null
    claimableUntil.value = null
    structure.value = null
    reason.value = null
    message.value = ''
    state.value = status.value?.enabled ? GUEST_AI_STATES.IDLE : GUEST_AI_STATES.CLOSED
  }

  if (getCurrentInstance()) onBeforeUnmount(stop)

  return { state, status, reason, message, structure, capability, claimableUntil, check, convert, reset, stop }
}
