/**
 * Where a mail client's one-click unsubscribe (RFC 8058) belongs when it
 * POSTs the page's address instead of the API's.
 *
 * Mail sent before 2026-09-29 carries `List-Unsubscribe: <…/email/unsubscribe?…>`,
 * the address of the landing page. Gmail and Yahoo POST that address when the
 * reader presses their own "Unsubscribe", and the edge sends the path to Nuxt,
 * whose page renderer answered with the page and a 200: the mail client
 * reported success and nothing changed. The signed query is forwarded to the
 * API byte for byte, because the signature covers it.
 *
 * @param {string} requestUrl the request's path and raw query
 * @param {string} apiBase the API's public base URL
 * @returns {string|null} the API address to POST, or null without a signed query
 */
export function oneClickForwardUrl(requestUrl, apiBase) {
  const raw = String(requestUrl || '')
  const start = raw.indexOf('?')
  const query = start < 0 ? '' : raw.slice(start + 1).split('#')[0]
  const base = String(apiBase || '').replace(/\/+$/, '')

  if (!/^https?:\/\//i.test(base) || !/(?:^|&)email=[^&]/.test(query) || !/(?:^|&)signature=[^&]/.test(query)) {
    return null
  }

  return `${base}/email/unsubscribe?${query}`
}
