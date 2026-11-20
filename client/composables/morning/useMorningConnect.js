import { computed, nextTick, onBeforeUnmount, ref, unref, watch } from 'vue'
import { useDocumentVisibility, useWindowFocus } from '@vueuse/core'
import { morningApi } from '~/api/morning'
import { isConnectionFailure, readableMessage, readableServerMessage } from '~/lib/server-message.js'
import { outcomeCopy, refusalCopy } from '~/lib/morning/connect-copy.js'
import { extractEmailVerificationPayload, showEmailVerificationNotice } from '~/composables/useEmailVerificationRequired'

/**
 * How often the screen asks whether the approval has landed while it waits.
 * Quick at first — most people approve within a minute of the email arriving —
 * then backing off to once a minute. Only while the page is visible; coming
 * back to the tab checks at once and starts the sequence over.
 */
export const POLL_DELAYS_MS = [4000, 4000, 6000, 10000, 15000, 30000, 60000]

/**
 * The state of connecting one workspace to Morning by approval.
 *
 * `phase` is the one thing the screen renders from:
 *   loading → email → sending → pending → verifying → connected
 * with `expired`, `refused` (an approval arrived but could not be accepted)
 * and `check_failed` as the ways a started connection can stop short, and
 * `failure` carrying Morning's answer when a request is refused.
 *
 * @param {import('vue').Ref<number>|number} workspaceId
 * @param {{ onConnected?: (connection: object) => void, onSettled?: () => void, initialEmail?: import('vue').Ref<string>|string, reconnectConnection?: import('vue').Ref<object|null>|object|null }} [options]
 */
export function useMorningConnect (workspaceId, { onConnected, onSettled, initialEmail = '', reconnectConnection = null } = {}) {
  const loading = ref(true)
  const options = ref(null)
  const attempt = ref(null)
  const email = ref('')
  const environment = ref(null)
  const sending = ref(false)
  const resending = ref(false)
  const rechecking = ref(false)
  const editing = ref(false)
  const failure = ref(null)
  const notice = ref(null)
  const announcement = ref('')
  // The address is not the requester's own verified login, so Formy sent it
  // a code first: { email, expiresIn, resendIn }. Morning hears nothing until
  // the code comes back.
  const codeStep = ref(null)
  const code = ref('')

  const visibility = useDocumentVisibility()
  const focused = useWindowFocus()

  let timer = null
  let pollIndex = 0
  let inFlight = false
  let disposed = false
  // Bumped whenever the owner replaces or abandons the request on screen, so
  // a status answer that was already on its way cannot bring it back.
  let generation = 0
  const announcedConnections = new Set()

  const mode = computed(() => options.value?.mode ?? null)
  const environments = computed(() => options.value?.environments ?? [])
  const isStaff = computed(() => options.value?.staff === true)

  const phase = computed(() => {
    if (loading.value) return 'loading'
    // The code step stays on screen while its code is being checked.
    if (codeStep.value) return 'verify_email'
    if (sending.value) return 'sending'

    const current = attempt.value
    if (!current || editing.value) return 'email'
    if (current.status === 'pending') return 'pending'
    if (current.status === 'expired') return 'expired'
    if (current.status === 'failed') return 'refused'
    if (current.status === 'consumed') {
      const connection = current.connection
      if (!connection) return 'email'
      if (connection.status === 'verified') return 'connected'
      if (connection.status === 'invalid') return 'check_failed'
      return 'verifying'
    }

    return 'email'
  })

  const waiting = computed(() => phase.value === 'pending' || phase.value === 'verifying')

  function id () {
    return unref(workspaceId)
  }

  function clearTimer () {
    if (timer) clearTimeout(timer)
    timer = null
  }

  function schedule () {
    clearTimer()
    if (disposed || !waiting.value || visibility.value === 'hidden') return

    const delay = POLL_DELAYS_MS[Math.min(pollIndex, POLL_DELAYS_MS.length - 1)]
    timer = setTimeout(poll, delay)
  }

  function applyAttempt (next) {
    if (!next) return

    // Another request for the same email was approved first (the owner sent
    // more than one, or approved an older email). This one will never
    // complete; the server's latest request is the one that did.
    if (next.status === 'superseded') {
      load({ quiet: true })

      return
    }

    // Cancelled somewhere else — another tab, or another admin.
    if (next.status === 'cancelled') {
      generation += 1
      clearTimer()
      attempt.value = null
      editing.value = false
      notice.value = 'cancelled_elsewhere'

      return
    }

    attempt.value = next

    const connection = next.connection
    if (connection?.status === 'verified' && !announcedConnections.has(connection.id)) {
      announcedConnections.add(connection.id)
      onConnected?.(connection, next)
    }
  }

  async function poll () {
    if (inFlight || !attempt.value || disposed) return
    inFlight = true
    pollIndex += 1
    const asked = attempt.value.id
    const askedGeneration = generation

    try {
      const response = await morningApi.connect.status(id(), asked)
      if (askedGeneration === generation && attempt.value?.id === asked) applyAttempt(response?.data)
    } catch {
      // A failed check is not news: the request is still waiting either way,
      // and the next scheduled check will try again.
    } finally {
      inFlight = false
      schedule()
    }
  }

  /** "Check now", and what returning to the tab does. */
  function checkNow () {
    pollIndex = 0
    clearTimer()
    return poll()
  }

  watch(visibility, (state) => {
    if (state === 'visible' && waiting.value) checkNow()
    else if (state === 'hidden') clearTimer()
  })

  watch(focused, (isFocused) => {
    if (isFocused && waiting.value) checkNow()
  })

  watch(waiting, (isWaiting) => {
    if (isWaiting) schedule()
    else clearTimer()
  })

  watch(phase, (next, previous) => {
    if (next === previous) return
    const address = attempt.value?.email || email.value
    announcement.value = {
      verify_email: `שלחנו קוד אל ${codeStep.value?.email || address}. הזינו אותו כדי להמשיך.`,
      pending: `שלחנו בקשת אישור אל ${address}. בדקו את תיבת המייל.`,
      verifying: 'האישור התקבל. בודקים את החיבור למורנינג.',
      connected: 'מחוברים למורנינג.',
      expired: 'פג התוקף של הקישור במייל.',
      refused: refusalCopy(attempt.value?.outcome).title,
      check_failed: 'החיבור למורנינג לא עבר את הבדיקה.',
    }[next] ?? announcement.value
  })

  /**
   * What the server offers, and the request it is waiting on if any. `quiet`
   * keeps the current screen up while it reloads (after a superseded poll).
   */
  async function load ({ quiet = false } = {}) {
    const wasWaiting = waiting.value || attempt.value?.status === 'pending'
    if (!quiet) loading.value = true
    failure.value = null
    generation += 1

    try {
      const response = await morningApi.connect.options(id())
      const data = response?.data ?? null
      options.value = data
      attempt.value = null
      if (!quiet || !environment.value) environment.value = data?.environments?.[0] ?? null
      if (data?.attempt) applyAttempt(data.attempt)
      else if (quiet && wasWaiting) onSettled?.()
      // Back on the code step after a reload, with the code already sent.
      if (!quiet && data?.email_code?.email && !codeStep.value) {
        codeStep.value = { email: data.email_code.email, expiresIn: Number(data.email_code.expires_in) || null, resendIn: null, reconnectId: null }
      }
      if (!quiet || !email.value) {
        email.value = attempt.value?.email || unref(initialEmail) || data?.default_email || ''
      }
    } catch {
      if (!quiet) options.value = { mode: 'error' }
    } finally {
      loading.value = false
      schedule()
    }
  }

  function settle (body) {
    const outcome = body?.outcome
    const data = body?.data ?? null

    // A code went to the address; the request waits for it. From "send
    // again" it also carries the request's reconnect, for when the code
    // comes back.
    if (outcome === 'email_code_sent') {
      failure.value = null
      code.value = ''
      codeStep.value = {
        email: body?.email || email.value.trim(),
        expiresIn: Number(body?.expires_in) || null,
        resendIn: Number(body?.resend_in) || null,
        reconnectId: body?.reconnect_connection_id ?? codeStep.value?.reconnectId ?? null,
      }

      return
    }

    // A code went out moments ago (another tab, or before a reload): it is
    // still the one to type, so open its step rather than send another.
    if (outcome === 'email_code_cooldown' && !codeStep.value && body?.email) {
      codeStep.value = { email: body.email, expiresIn: null, resendIn: Number(body?.retry_after) || null, reconnectId: null }
      code.value = ''
    }

    if (outcome === 'sent' && data) {
      codeStep.value = null
      code.value = ''
      notice.value = null
      failure.value = null
      editing.value = false
      pollIndex = 0
      generation += 1
      applyAttempt(data)
      schedule()

      return
    }

    // Morning did not answer. The request is kept waiting in case it went
    // out anyway; the waiting card says it may not have.
    if (outcome === 'morning_unavailable' && data?.status === 'pending') {
      codeStep.value = null
      code.value = ''
      notice.value = 'uncertain'
      failure.value = null
      editing.value = false
      pollIndex = 0
      generation += 1
      applyAttempt(data)
      schedule()

      return
    }

    // Morning would not send another email for this address, and the request
    // whose email is already in the inbox is ours: wait for that one.
    if (outcome === 'already_pending' && data?.status === 'pending') {
      codeStep.value = null
      code.value = ''
      notice.value = 'already_pending'
      failure.value = null
      editing.value = false
      pollIndex = 0
      generation += 1
      applyAttempt(data)
      schedule()

      return
    }

    // A wrong, stale or exhausted code keeps the code step open; any answer
    // from Morning itself ends it.
    if (!String(outcome || '').startsWith('email_code_')) {
      codeStep.value = null
      code.value = ''
    }

    failure.value = {
      outcome: outcome || 'rejected',
      message: readableMessage(body?.message) || null,
      attemptsLeft: typeof body?.attempts_left === 'number' ? body.attempts_left : null,
    }
    announcement.value = outcomeCopy(failure.value.outcome).title
  }

  function failFrom (error) {
    const body = error?.data ?? error?.response?._data ?? null

    if (body?.outcome) {
      settle(body)

      return
    }

    if (isConnectionFailure(error)) {
      failure.value = { outcome: 'network', message: null }
    } else if (body?.errors?.email) {
      failure.value = { outcome: 'invalid_email', message: null }
    } else {
      failure.value = { outcome: 'rejected', message: readableServerMessage(error) }
      // An account that never verified its email cannot attach a Morning
      // account (FORMY-SEC-1c); the notice adds a one-tap resend.
      const verification = extractEmailVerificationPayload(error)
      if (verification) {
        showEmailVerificationNotice(verification, { titleKey: 'account_verification.connect_morning.title' })
      }
    }
    announcement.value = outcomeCopy(failure.value.outcome).title
  }

  async function request () {
    if (sending.value) return
    const address = email.value.trim()
    if (address === '') {
      failure.value = { outcome: 'invalid_email', message: null }

      return
    }

    sending.value = true
    failure.value = null
    notice.value = null
    // "Change email": the request to the old address is withdrawn once the
    // new one is out, so a mistyped address cannot approve it later.
    const replaced = editing.value && attempt.value?.status === 'pending' && attempt.value.email !== address
      ? attempt.value
      : null

    const typedCode = codeStep.value ? code.value.trim() : ''
    if (codeStep.value && typedCode === '') {
      sending.value = false
      failure.value = { outcome: 'email_code_invalid', message: null, attemptsLeft: null }

      return
    }

    try {
      const body = await morningApi.connect.request(id(), {
        email: codeStep.value?.email || address,
        email_code: typedCode || undefined,
        environment: environment.value || undefined,
        reconnect_connection_id: codeStep.value?.reconnectId || unref(reconnectConnection)?.id || undefined,
      })
      settle(body)
      if (replaced && attempt.value && attempt.value.id !== replaced.id) {
        morningApi.connect.cancel(id(), replaced.id).catch(() => {
          // Best effort: an approval of the old request that still lands is
          // dropped server-side, because nothing is waiting for it here.
        })
      }
    } catch (error) {
      failFrom(error)
    } finally {
      sending.value = false
    }
  }

  /**
   * "Send again" while waiting, and "send a new request" once the link
   * expired or the approval was refused. The request on screen stays put
   * while it runs, so the button pressed is still there afterwards.
   */
  async function resend () {
    if (!attempt.value || sending.value || resending.value) return
    resending.value = true
    failure.value = null
    notice.value = null

    const previousId = attempt.value.id

    try {
      const body = await morningApi.connect.resend(id(), previousId)
      settle(body)
      // A new request means a new email. The same one back means Morning was
      // not asked again: the request went out less than ten minutes ago, and
      // every request spends one of the day's partner requests at Morning.
      if (body?.outcome === 'sent') notice.value = body?.data?.id === previousId ? 'not_resent' : 'resent'
    } catch (error) {
      failFrom(error)
    } finally {
      resending.value = false
    }
  }

  /**
   * Withdraw the request (and any re-sends of it). Only what the server
   * confirms is shown: an approval that already landed stays connected, and
   * a cancel that never arrived leaves the request on screen.
   *
   * @returns {Promise<boolean>} whether the request is now cancelled
   */
  async function cancel () {
    if (!attempt.value) return false
    const current = attempt.value
    generation += 1
    clearTimer()

    let state = null
    try {
      const body = await morningApi.connect.cancel(id(), current.id)
      state = body?.data ?? null
    } catch {
      failure.value = { outcome: 'cancel_failed', message: null }
      announcement.value = outcomeCopy('cancel_failed').title
      schedule()

      return false
    }

    if (state && (state.status === 'consumed' || state.status === 'superseded')) {
      failure.value = null
      applyAttempt(state)
      schedule()
      // After the step change has announced itself, so this is what is heard.
      await nextTick()
      announcement.value = 'האישור כבר התקבל, ולכן הבקשה לא בוטלה.'

      return false
    }

    attempt.value = null
    editing.value = false
    notice.value = null
    failure.value = null
    announcement.value = 'בקשת החיבור בוטלה.'

    return true
  }

  function editEmail () {
    generation += 1
    // Start from the address the request went to, whatever the field held
    // before (a browser's autofill can rewrite it while it is hidden).
    if (attempt.value?.email) email.value = attempt.value.email
    editing.value = true
    failure.value = null
    notice.value = null
    codeStep.value = null
    code.value = ''
    clearTimer()
  }

  /** Back from the code step to the address. */
  function leaveCodeStep () {
    codeStep.value = null
    code.value = ''
    failure.value = null
  }

  /** "Send a new code": the same address, without a code. */
  async function resendCode () {
    if (!codeStep.value || sending.value) return
    const address = codeStep.value.email
    sending.value = true
    failure.value = null

    try {
      settle(await morningApi.connect.request(id(), {
        email: address,
        environment: environment.value || undefined,
        reconnect_connection_id: codeStep.value?.reconnectId || unref(reconnectConnection)?.id || undefined,
      }))
      if (codeStep.value && !failure.value) {
        notice.value = 'code_resent'
        // The step did not change, so nothing else would be read out.
        announcement.value = `שלחנו קוד חדש אל ${codeStep.value.email}.`
      }
    } catch (error) {
      failFrom(error)
    } finally {
      sending.value = false
    }
  }

  function stopEditing () {
    editing.value = false
    schedule()
  }

  /** After renewing a Morning subscription: check the connection again. */
  async function recheck () {
    const connection = attempt.value?.connection
    if (!connection || rechecking.value) return
    rechecking.value = true

    try {
      await morningApi.connections.test(id(), connection.id)
    } catch {
      // The connection's own status says what happened; reread it below.
    } finally {
      rechecking.value = false
      await checkNow()
    }
  }

  /** Back to the email step for another account. */
  function startOver () {
    generation += 1
    clearTimer()
    attempt.value = null
    editing.value = false
    failure.value = null
    notice.value = null
    codeStep.value = null
    code.value = ''
    email.value = unref(initialEmail) || options.value?.default_email || ''
  }

  onBeforeUnmount(() => {
    disposed = true
    clearTimer()
  })

  return {
    loading,
    options,
    mode,
    environments,
    isStaff,
    attempt,
    email,
    environment,
    sending,
    resending,
    rechecking,
    editing,
    failure,
    notice,
    announcement,
    codeStep,
    code,
    phase,
    waiting,
    load,
    request,
    resend,
    cancel,
    editEmail,
    leaveCodeStep,
    resendCode,
    stopEditing,
    checkNow,
    recheck,
    startOver,
  }
}
