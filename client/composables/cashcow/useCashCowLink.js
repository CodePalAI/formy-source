import { cashcowErrorCode } from './useCashCowApp'

/*
 * Linking the store from inside CashCow's frame.
 *
 * Signing in cannot happen in the frame — Formy's cookies are blocked there —
 * so the page opens /cashcow/connect in a first-party popup and waits. Two
 * signals bring the answer back, because either can fail on its own:
 *
 *  - the popup posts `formy:cashcow:linked` to its opener (same origin as this
 *    frame), which is instant but lost if a browser severs the opener;
 *  - this page polls the link request, which always works.
 *
 * BroadcastChannel and localStorage are partitioned between the frame and the
 * popup, so neither is used.
 */

export const LINKED_MESSAGE = 'formy:cashcow:linked'

const POLL_MS = 2500
const POPUP_NAME = 'formy-cashcow-connect'

function popupFeatures(win) {
  const width = 520
  const height = 720
  const left = Math.max(0, Math.round((win.screen?.width || width) / 2 - width / 2))
  const top = Math.max(0, Math.round((win.screen?.height || height) / 2 - height / 2))
  return `popup=yes,width=${width},height=${height},left=${left},top=${top}`
}

export function useCashCowLink(app, { win = typeof window !== 'undefined' ? window : null } = {}) {
  const status = ref('idle') // idle | opening | waiting | blocked | closed | expired | failed
  const errorCode = ref(null)
  const connectUrl = ref(null)
  const requestId = ref(null)

  let popup = null
  let pollTimer = null
  let listening = false

  function stopPolling() {
    if (pollTimer) win.clearTimeout(pollTimer)
    pollTimer = null
  }

  function onMessage(event) {
    if (event.origin !== win.location.origin || event.data?.type !== LINKED_MESSAGE) return
    poll()
  }

  function listen() {
    if (listening) return
    win.addEventListener('message', onMessage)
    win.addEventListener('focus', poll)
    listening = true
  }

  function unlisten() {
    if (!listening) return
    win.removeEventListener('message', onMessage)
    win.removeEventListener('focus', poll)
    listening = false
  }

  function schedule() {
    stopPolling()
    pollTimer = win.setTimeout(poll, POLL_MS)
  }

  async function poll() {
    if (!requestId.value || !['waiting', 'blocked', 'closed'].includes(status.value)) return

    try {
      const response = await app.api.linkRequest(requestId.value)
      const linkStatus = response?.link_request?.status

      if (linkStatus === 'approved') {
        finish()
        app.adopt({ state: response.state })
        return
      }

      if (linkStatus === 'expired' || linkStatus === 'cancelled') {
        finish()
        status.value = 'expired'
        return
      }
    } catch (error) {
      const code = cashcowErrorCode(error)
      if (code === 'session_expired') {
        finish()
        app.fail(code)
        return
      }
      // A failed poll is not an answer; try again on the next tick.
    }

    if (status.value === 'waiting' && popup && popup.closed) status.value = 'closed'
    schedule()
  }

  function finish() {
    stopPolling()
    unlisten()
    status.value = 'idle'
  }

  /** Must run inside the click handler: the window opens before anything awaits. */
  async function start() {
    if (status.value === 'opening' || status.value === 'waiting') return

    errorCode.value = null
    status.value = 'opening'
    popup = win.open('about:blank', POPUP_NAME, popupFeatures(win))

    try {
      const response = await app.api.createLinkRequest()
      requestId.value = response.link_request.id
      connectUrl.value = new URL(response.link_request.connect_path, win.location.origin).href
    } catch (error) {
      try { popup?.close() } catch { /* already gone */ }
      popup = null
      errorCode.value = cashcowErrorCode(error)
      status.value = 'failed'
      return
    }

    if (popup && !popup.closed) {
      try {
        popup.location.replace(connectUrl.value)
        popup.focus?.()
        status.value = 'waiting'
      } catch {
        status.value = 'blocked'
      }
    } else {
      status.value = 'blocked'
    }

    listen()
    schedule()
  }

  /** A second chance when the first window was blocked or closed: a plain link the browser trusts. */
  function reopen() {
    if (!connectUrl.value) return
    popup = win.open(connectUrl.value, POPUP_NAME, popupFeatures(win))
    if (popup) status.value = 'waiting'
    schedule()
  }

  async function cancel() {
    const id = requestId.value
    finish()
    try { popup?.close() } catch { /* already gone */ }
    popup = null
    if (!id) return
    try {
      const response = await app.api.cancelLinkRequest(id)
      if (response?.state) app.adopt({ state: response.state })
    } catch {
      // The request expires by itself; nothing to tell the merchant.
    }
  }

  onBeforeUnmount(() => {
    stopPolling()
    unlisten()
  })

  return { status, errorCode, connectUrl, start, reopen, cancel, poll }
}
