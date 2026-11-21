import { createCashCowStoreApi } from '~/lib/cashcow/store-api'

/*
 * The CashCow settings page's state: which store this is, whether it is
 * linked, and the store session that proves both.
 *
 * The session lives in memory and in sessionStorage, never in a cookie. CashCow
 * frames this page from its own site, where Formy's cookies are blocked, and
 * sessionStorage is partitioned to that frame — exactly the scope the session
 * is good for. A reload of the frame keeps working; a new tab does not, and
 * should not.
 */

const SESSION_STORAGE_KEY = 'formy:cashcow:session'

function readStoredSession() {
  try {
    const parsed = JSON.parse(window.sessionStorage.getItem(SESSION_STORAGE_KEY) || 'null')
    if (parsed?.token && Number(parsed.expires_at) * 1000 > Date.now() + 30_000) return parsed
  } catch {
    // Storage blocked or garbled: start from CashCow again.
  }
  return null
}

function writeStoredSession(session) {
  try {
    if (session) window.sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(session))
    else window.sessionStorage.removeItem(SESSION_STORAGE_KEY)
  } catch {
    // Storage blocked: the in-memory session still works for this visit.
  }
}

/** The signed_request CashCow appended, removed from the address bar on the way out. */
export function takeSignedRequest(win = window) {
  const url = new URL(win.location.href)
  const signed = url.searchParams.get('signed_request')
  if (!signed) return null

  url.searchParams.delete('signed_request')
  try {
    win.history.replaceState(win.history.state, '', `${url.pathname}${url.search}${url.hash}`)
  } catch {
    // A sandbox may refuse history writes; the request is still read once.
  }
  return signed
}

/** The short code an API refusal carries, without its `cashcow.` prefix. */
export function cashcowErrorCode(error) {
  const code = error?.data?.code
  if (typeof code === 'string' && code.startsWith('cashcow.')) return code.slice('cashcow.'.length)
  const status = error?.status ?? error?.statusCode
  if (status === 401) return 'session_expired'
  if (status === 429) return 'busy'
  return 'network'
}

export function useCashCowApp() {
  const config = useRuntimeConfig()
  const session = useState('cashcow:session', () => null)
  const appState = useState('cashcow:state', () => null)
  const phase = useState('cashcow:phase', () => 'booting')
  const errorCode = useState('cashcow:error', () => null)

  const api = createCashCowStoreApi({
    baseURL: config.public.apiBase,
    getSession: () => session.value?.token || null,
  })

  const store = computed(() => appState.value?.store || null)
  const connection = computed(() => appState.value?.connection || null)
  const isLinked = computed(() => Boolean(connection.value))

  function adopt(payload) {
    if (payload?.session?.token) {
      session.value = payload.session
      writeStoredSession(payload.session)
    }
    if (payload?.state) appState.value = payload.state
    errorCode.value = null
    phase.value = 'ready'
  }

  function fail(code) {
    if (['session_expired', 'launch_invalid', 'access_refused'].includes(code)) {
      session.value = null
      writeStoredSession(null)
    }
    errorCode.value = code
    phase.value = 'error'
  }

  async function boot() {
    phase.value = 'booting'
    const signed = takeSignedRequest()

    if (signed) {
      try {
        adopt(await api.launch(signed))
      } catch (error) {
        fail(cashcowErrorCode(error))
      }
      return
    }

    const stored = readStoredSession()
    if (!stored) {
      fail('launch_missing')
      return
    }

    session.value = stored
    await refresh()
  }

  async function refresh() {
    try {
      adopt(await api.state())
    } catch (error) {
      fail(cashcowErrorCode(error))
    }
  }

  return {
    api,
    session,
    appState,
    phase,
    errorCode,
    store,
    connection,
    isLinked,
    adopt,
    fail,
    boot,
    refresh,
  }
}
