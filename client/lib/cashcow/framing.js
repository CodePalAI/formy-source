/*
 * Who may frame the CashCow pages. CashCow's store admin frames the settings
 * page (/cashcow/app) and nothing else; the popup that approves a store link
 * (/cashcow/connect) is an approval screen and must never be framed.
 */
export const CASHCOW_APP_ROUTE_RE = /^\/cashcow\/app\/?(?:[?#]|$)/i
export const CASHCOW_CONNECT_ROUTE_RE = /^\/cashcow\/connect\/?(?:[?#]|$)/i

export function cashcowFrameAncestors(configured, env) {
  const sources = String(configured || '')
    .split(/[\s,]+/)
    .map((source) => source.trim())
    .filter((source) => /^https:\/\/(\*\.)?[a-z0-9.-]+(:\d+)?$/i.test(source))
  const ancestors = ["'self'", ...sources]
  if ((env || 'local') !== 'production') {
    // The dev harness frames the page from a local host page.
    for (const port of ['', ':3000', ':3001', ':3300', ':4173', ':5173', ':8080']) {
      ancestors.push(`http://localhost${port}`, `http://127.0.0.1${port}`)
    }
  }
  return ancestors.join(' ')
}
