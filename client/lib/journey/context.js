const COOKIE = 'formy_journey'
const MAX_COOKIE_LENGTH = 3800

export function readJourneyContext() {
  const raw = document.cookie.split(';').map(value => value.trim())
    .find(value => value.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1)
  if (!raw) return null
  try {
    const value = JSON.parse(decodeURIComponent(raw))
    return typeof value.token === 'string' && value.token.length <= 2048
      && Number.isFinite(value.expires) && value.expires > Date.now()
      && typeof value.actor === 'string' ? value : null
  } catch (error) {
    if (!(error instanceof SyntaxError) && !(error instanceof URIError)) throw error
    console.warn('[journey] Ignored invalid browser context')
    return null
  }
}

export function writeJourneyContext(value) {
  const encoded = value ? encodeURIComponent(JSON.stringify(value)) : ''
  if (encoded.length > MAX_COOKIE_LENGTH) throw new Error('Journey context exceeds cookie limit')
  const age = value ? Math.max(0, Math.floor((value.expires - Date.now()) / 1000)) : 0
  document.cookie = `${COOKIE}=${encoded}; Max-Age=${age}; Path=/; SameSite=Lax${location.protocol === 'https:' ? '; Secure' : ''}`
}

export function newJourneyId() {
  return crypto.randomUUID()
}

/**
 * `AbortSignal.timeout` arrived in Safari 16 and Chrome 103, after
 * `crypto.randomUUID`, so the plugin's own feature gate lets iOS 15 through.
 */
export function timeoutSignal(ms) {
  if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
    return AbortSignal.timeout(ms)
  }
  if (typeof AbortController !== 'function') return undefined
  const controller = new AbortController()
  setTimeout(() => controller.abort(), ms)
  return controller.signal
}

/** Dedicated transport deliberately bypasses product auth/error interceptors. */
export function createJourneyTransport(baseUrl, fetcher = fetch) {
  const base = String(baseUrl || '').replace(/\/$/, '')
  let warned = false

  function report() {
    if (warned) return
    warned = true
    console.warn('[journey] Collection unavailable; product requests are unaffected')
  }

  // Always settles as a promise. The plugin calls this from `app:mounted`, and
  // a synchronous throw there becomes Nuxt's full-page error screen.
  function post(path, body, token = null, keepalive = false) {
    return Promise.resolve().then(() => {
      const headers = { 'Content-Type': 'application/json', Accept: 'application/json' }
      if (token) headers.Authorization = `Bearer ${token}`
      const encoded = JSON.stringify(body)
      return fetcher(`${base}/journey/${path}`, {
        method: 'POST', headers, body: encoded, credentials: 'omit',
        referrerPolicy: 'no-referrer',
        // The browser keepalive budget is shared and smaller than a replay chunk.
        keepalive: keepalive && encoded.length < 48 * 1024,
        signal: keepalive ? undefined : timeoutSignal(8000),
      })
    }).then((response) => {
      if (!response.ok) throw new Error(`Journey request rejected (${response.status})`)
      return response.status === 204 ? null : response.json()
    })
  }

  return { post, report }
}
