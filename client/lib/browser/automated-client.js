import { isDeclaredCrawler } from '~/lib/sentry/declaredCrawler.js'

/**
 * Whether this page is being rendered by a crawler or an automated browser
 * rather than by a person.
 *
 * Search engines index what their renderer ends up with, not the HTML the
 * server sent. A renderer fetches subresources on its own schedule, from a
 * cache that can be older than the page, and skips some outright, so a chunk
 * it does not get is routine there. When the app answered that the way it
 * answers a person (reload, or show the error page) Google recorded a redirect
 * to the home page or a noindex error page for URLs whose server HTML was
 * fine. Callers use this to keep the server-rendered page instead.
 *
 * Generic tokens catch crawlers the declared list does not name. Bare `bot` is
 * deliberately not one of them: the Cubot phone brand puts `CUBOT` in ordinary
 * Android user agents. `navigator.webdriver` covers headless automation that
 * keeps a normal user agent.
 */
const GENERIC_AUTOMATION =
  /bot\/\d|crawler|spider|\+https?:\/\/|headlesschrome|chrome-lighthouse|google-inspectiontool|googleother|bingpreview/i

export function isAutomatedClient(nav = globalThis.navigator) {
  if (!nav) return false
  if (nav.webdriver === true) return true
  const userAgent = typeof nav.userAgent === 'string' ? nav.userAgent : ''
  return isDeclaredCrawler(userAgent) || GENERIC_AUTOMATION.test(userAgent)
}
