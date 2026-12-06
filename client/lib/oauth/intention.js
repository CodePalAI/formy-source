/**
 * Where to send an owner after a redirect-based OAuth connect.
 *
 * Integrations connect by navigating the whole tab to the provider, so the
 * page that started the flow is gone by the time we come back. The API stores
 * the originating path with the OAuth context and returns it on the callback
 * as `intention`; without it the round trip ends on the dashboard root and the
 * owner has to find their way back to the form they were already configuring.
 *
 * The value round-trips through the OAuth provider and is echoed back to us,
 * so it is treated as untrusted input. Only a same-origin absolute path is
 * accepted:
 *
 *   - it must start with "/" — no "https://evil.example" absolute URLs, and
 *     no scheme-relative "javascript:" style values,
 *   - it must not start with "//" — the browser reads "//evil.example" as
 *     protocol-relative and would navigate off-origin.
 *
 * Anything else falls back to the caller's default destination.
 *
 * @param {unknown} value the `intention` returned by the OAuth callback
 * @returns {string|null} a safe internal path, or null to use the default
 */
export function safeIntention(value) {
  if (typeof value !== 'string') return null

  const path = value.trim()

  if (!path.startsWith('/') || path.startsWith('//')) return null

  // A backslash after the leading slash is normalised to "/" by some browsers,
  // which turns "/\evil.example" back into a protocol-relative URL.
  if (path.startsWith('/\\')) return null

  return path
}
