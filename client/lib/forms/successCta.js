/**
 * Helpers for the optional call-to-action button on the form success
 * ("thank you") page.
 *
 * The CTA URL is authored by the form creator and rendered as an anchor
 * `href` on the public submission page, so it must be sanitized to avoid
 * script-injection vectors (e.g. `javascript:`/`data:` URLs — OWASP A03).
 */

const ALLOWED_SCHEMES = ['http:', 'https:', 'mailto:', 'tel:']

/**
 * Return a safe CTA URL or `null` when the input is empty or unsafe.
 *
 * Allowed: absolute http(s)/mailto/tel URLs, same-origin relative paths
 * (starting with `/`) and in-page anchors (starting with `#`). A scheme-less
 * host (e.g. `example.com/path`) is treated as `https://`. Everything else —
 * including `javascript:`, `data:`, `vbscript:` and unparseable values —
 * returns `null` so the button is simply not rendered.
 *
 * @param {string|null|undefined} raw
 * @returns {string|null}
 */
export function sanitizeCtaUrl(raw) {
  const value = (raw || '').trim()
  if (!value) return null

  // Relative paths and in-page anchors are safe.
  if (value.startsWith('/') || value.startsWith('#')) return value

  // A scheme-less, domain-looking value (no spaces, contains a dot) is a
  // common shorthand — assume https. Anything with an explicit scheme is
  // validated against the allow-list below, so `javascript:`/`data:` never
  // reach this branch.
  const hasScheme = /^[a-z][a-z0-9+.-]*:/i.test(value)
  let candidate = value
  if (!hasScheme) {
    if (/^[^\s]+\.[^\s]+$/.test(value)) {
      candidate = `https://${value}`
    } else {
      return null
    }
  }

  try {
    const parsed = new URL(candidate)
    return ALLOWED_SCHEMES.includes(parsed.protocol.toLowerCase()) ? candidate : null
  } catch {
    return null
  }
}

/**
 * Whether a (already-sanitized) CTA URL points off the current page and
 * should therefore open in a new tab with `rel="noopener noreferrer"`.
 *
 * @param {string|null} url
 * @returns {boolean}
 */
export function isExternalCtaUrl(url) {
  if (!url) return false
  return /^(https?:|mailto:|tel:)/i.test(url)
}
