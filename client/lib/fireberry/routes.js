/*
 * The pages Formy for Fireberry adds to formy.co.il:
 *
 *  - `/fireberry/connect`: the first-party popup where a signed-in Formy user
 *    approves linking a Fireberry organization. An approval screen carrying a
 *    link state in its fragment: never framed, never shared with trackers.
 *  - `/r/<token>`: a personal fill link. The customer's own answers load
 *    here, so the page shares nothing with analytics, chat or pixels either,
 *    and is never framed.
 *
 * Both opt out of the app shell's third-party behaviour, as the CashCow pages
 * do (lib/cashcow/routes.js).
 */
export const FIREBERRY_CONNECT_ROUTE_RE = /^\/fireberry\/connect\/?(?:[?#]|$)/i
export const FILL_LINK_ROUTE_RE = /^\/r\/[A-Za-z0-9]{32}\/?(?:[?#]|$)/i

export function isFireberryPage(path) {
  return /^\/fireberry(?:\/|$)/i.test(String(path || ''))
}

export function isFillLinkPage(path) {
  return /^\/r\/[^/?#]+/i.test(String(path || ''))
}

/** A page that must not share its document with third parties. */
export function isPartnerPrivatePage(path) {
  return isFireberryPage(path) || isFillLinkPage(path)
}
