import { getCookie, getRequestURL, sendRedirect, setHeader } from 'h3'

const AUTH_COOKIE_NAMES = [
  'opnform_token',
  'token',
  'opnform_admin_token',
  'admin_token',
]

function isTruthy(value, defaultValue = false) {
  if (typeof value === 'boolean') return value
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase()
    if (normalized === 'true') return true
    if (normalized === 'false') return false
  }

  return defaultValue
}

function hasAuthCookie(event) {
  return AUTH_COOKIE_NAMES.some((name) => !!getCookie(event, name))
}

function isHomeDocumentRequest(event) {
  const method = event.node.req.method || 'GET'
  if (method !== 'GET' && method !== 'HEAD') return false

  return getRequestURL(event).pathname === '/'
}

export default defineEventHandler((event) => {
  if (!isHomeDocumentRequest(event)) return

  const config = useRuntimeConfig(event)
  const localActorMode = isTruthy(config.public?.localActorMode, false)

  if (!localActorMode && !hasAuthCookie(event)) return

  setHeader(event, 'Cache-Control', 'no-store')
  // Not `/home` directly: the dashboard is the right answer for most accounts
  // but not for one that has never made a form, and this handler knows only
  // that a cookie exists. The marker carries the question to
  // `middleware/03.default-entry.global.js`, which runs with the user loaded.
  return sendRedirect(event, '/home?entry=default', 302)
})