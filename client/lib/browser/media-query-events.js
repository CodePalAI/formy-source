// VueUse's `useMediaQuery` (and `useBreakpoints`, built on it) listens with
// `matchMedia(query).addEventListener('change', …)`. Every browser Formy
// supports hands back a MediaQueryList that is an EventTarget, but headless
// crawlers that replace `matchMedia` with a stub hand back an object with only
// the legacy `addListener`/`removeListener` pair, or nothing usable at all.
// There the registration throws `a.addEventListener is not a function` inside a
// watcher, which Vue reports as an app error (Sentry FORMY-PHP-4H).
//
// `installMediaQueryListEvents` probes once. A real MediaQueryList means the
// browser is left exactly as it was; only a deficient `matchMedia` is wrapped.

const noop = () => {}

const isEventTarget = (list) =>
  typeof list?.addEventListener === 'function' && typeof list?.removeEventListener === 'function'

/**
 * A MediaQueryList that can be listened to the modern way, built over whatever
 * a stubbed `matchMedia` returned. Listeners are routed to the legacy pair when
 * the stub has one, and dropped when it does not - a stub that cannot report a
 * change has nothing to deliver to them.
 *
 * @param {unknown} list
 * @param {string} query
 */
export function withMediaQueryListEvents(list, query) {
  if (isEventTarget(list)) return list

  const source = list && typeof list === 'object' ? list : null
  const add = typeof source?.addListener === 'function' ? source.addListener.bind(source) : noop
  const remove = typeof source?.removeListener === 'function' ? source.removeListener.bind(source) : noop

  return {
    get matches() {
      return Boolean(source?.matches)
    },
    get media() {
      return typeof source?.media === 'string' ? source.media : String(query)
    },
    onchange: null,
    addListener: add,
    removeListener: remove,
    addEventListener(type, listener) {
      if (type === 'change' && typeof listener === 'function') add(listener)
    },
    removeEventListener(type, listener) {
      if (type === 'change' && typeof listener === 'function') remove(listener)
    },
    dispatchEvent: () => false,
  }
}

/**
 * @param {Window | undefined} browser
 * @returns {boolean} whether `matchMedia` had to be wrapped
 */
export function installMediaQueryListEvents(browser = globalThis.window) {
  const original = browser?.matchMedia
  if (typeof original !== 'function') return false

  let probe = null
  try {
    probe = original.call(browser, 'all')
  } catch {
    // A stub that throws is as deficient as one that returns nothing.
  }
  if (isEventTarget(probe)) return false

  browser.matchMedia = function matchMedia(query) {
    let list = null
    try {
      list = original.call(browser, query)
    } catch {
      // Reported as "does not match" rather than thrown into a component.
    }
    return withMediaQueryListEvents(list, query)
  }

  return true
}
