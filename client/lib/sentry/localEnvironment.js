/**
 * Local-machine detection for Sentry event filtering.
 *
 * `runtimeConfig.js` already gates the baked-in production DSN behind
 * `NUXT_PUBLIC_ENV === 'production'`, but that gate is bypassed in two real
 * situations that both polluted the production project:
 *
 *   1. A developer sets `SENTRY_DSN_PUBLIC` in a local `.env` (the gate
 *      deliberately honours an explicit DSN off-production).
 *   2. A developer runs a production-mode build locally
 *      (`NUXT_PUBLIC_ENV=production node .output/server/index.mjs`), which
 *      makes the gate resolve the real production DSN.
 *
 * Both produced issues in the production Sentry project from `localhost:3421`
 * and `Tomer-Personal-Mac.local`. Host-based filtering is the layer that
 * survives either bypass, because a real end user is never on a loopback host.
 */

const LOOPBACK_HOSTNAMES = new Set([
  'localhost',
  '127.0.0.1',
  '0.0.0.0',
  '::1',
  '[::1]',
])

/**
 * True for hostnames that can only belong to a developer machine:
 * loopback addresses, mDNS `.local` names (macOS/Linux dev hosts, e.g.
 * `Tomer-Personal-Mac.local`) and the `.localhost` TLD reserved by RFC 6761.
 */
export function isLocalHostname(hostname) {
  if (!hostname) return false

  const normalized = String(hostname).trim().toLowerCase().replace(/\.$/, '')
  if (!normalized) return false

  if (LOOPBACK_HOSTNAMES.has(normalized)) return true
  if (normalized.endsWith('.local') || normalized.endsWith('.localhost')) return true

  // `127.0.0.0/8` is entirely loopback, so cover 127.0.0.2 and friends too.
  return /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(normalized)
}

/** Extracts the hostname from a URL string, tolerating relative/garbage input. */
export function hostnameFromUrl(url) {
  if (!url) return null

  try {
    return new URL(String(url)).hostname
  } catch {
    return null
  }
}

/**
 * True when a Sentry event demonstrably originates from a developer machine.
 * Checks the request URL (browser + Nitro) and `server_name` (Node/Nitro,
 * populated from `os.hostname()`), so a crash with no request context —
 * such as a Nitro module-resolution failure at boot — is still recognised.
 */
export function isLocalSentryEvent(event) {
  if (!event) return false

  if (isLocalHostname(hostnameFromUrl(event.request?.url))) return true

  return isLocalHostname(event.server_name)
}
