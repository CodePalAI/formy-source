/**
 * Third-party-only error detection for Sentry event filtering.
 *
 * Anything that runs JavaScript inside our document reports its uncaught
 * errors through *our* Sentry: browser extensions, the native bridges in-app
 * browsers inject, and scripts the host app of a WebView evaluates into every
 * page it shows. Sentry files each one against whatever Formy route was open.
 *
 * FORMY-PHP-2J is the worked example: WPS Office's Android WebView (`WpsMoffice`
 * in the user agent) evaluates a one-line script of over 200 KB into the page,
 * which walks the document's iframes and logs to the console as it goes. Its
 * `Object.privateUserId` reads `userId` off a null object and throws
 * `Cannot read properties of null (reading 'userId')` from a timer. Every frame
 * of the throw is `<anonymous>`, which Sentry marks in-app because it has no
 * URL to say otherwise. The form kept working: the same WebView loaded it again
 * and submitted it 95 seconds later.
 *
 * ## The rule
 *
 * An error is dropped only when its stack shows third-party code and none of
 * ours. A frame is ours when it was served from one of Formy's own origins (the
 * page itself, which also covers Nuxt's inline scripts, the asset CDN, the app
 * and API URLs) or from a `/_nuxt/` build chunk. It is third-party when it ran
 * from:
 *
 *   - `<anonymous>` *with* a line and column. That is a script evaluated with
 *     no URL, which is how a WebView host injects code. Formy never evaluates
 *     code from strings (test/unit/sentry-third-party-code.test.ts pins that),
 *     and code that `eval`/`new Function` creates in our bundle is attributed
 *     to the calling chunk by Sentry's stack parser anyway. Without a line and
 *     column `<anonymous>` is V8's name for a built-in (`Array.forEach`,
 *     `new Promise`, `JSON.parse`), which says nothing either way.
 *   - another web origin;
 *   - a scheme only an extension or a host app can serve code from.
 *
 * Frames with no location (built-ins, `[native code]`) are neutral. An event
 * whose frames are all neutral, or that has no stack at all, is kept: without
 * evidence it came from someone else, reporting is strictly better than
 * silently dropping one of ours.
 *
 * ## The SDK's own wrapper frame
 *
 * The browser SDK wraps every `setTimeout`, `setInterval`,
 * `requestAnimationFrame` and event-listener callback in its own try/catch
 * (`sentryWrapped`) and reports what escapes with an `instrument` mechanism
 * (`auto.browser.browserapierrors.*` from SDK 10). That wrapper is bundled into
 * one of our chunks, so an injected script's timer leaves exactly one "Formy"
 * frame in its stack: the oldest one, minified to `r` in FORMY-PHP-2J. Counting
 * it would keep every injected error that ever touches a timer, which is most
 * of them.
 *
 * So that one frame is set aside, and only when all of these hold:
 *
 *   - the event is a single, unchained exception;
 *   - its mechanism is the SDK's own wrapper;
 *   - the stack is complete. V8 keeps only the newest
 *     `Error.stackTraceLimit` frames (10 by default), and a truncated stack has
 *     already lost the wrapper, so its oldest frame could be ours;
 *   - the oldest frame has the wrapper's shape: a closure-local function a
 *     minifier names with at most two characters. (Unminified, the SDK strips
 *     a frame called `sentryWrapped` itself, so it never gets here.)
 *
 * Setting aside the oldest frame can never hide a Formy frame that called into
 * the wrapper (a synchronous `dispatchEvent`, say): the wrapper's own frame is
 * then still in the stack, counts as ours, and keeps the event. Later SDKs give
 * upstream's `thirdPartyErrorFilterIntegration` the same exemption
 * (`ignoreSentryInternalFrames`), but that integration only works with the
 * bundler plugin's `applicationKey`, which this build does not run (see
 * `sentry` in nuxt.config.ts), and 9.x would keep this event anyway.
 */

/** Where Nuxt serves our compiled JavaScript from, on any origin. */
const OWN_ASSET_PATH = '/_nuxt/'

/** How V8 reports a script that was evaluated without a URL. */
const ANONYMOUS_SCRIPT = '<anonymous>'

/**
 * Schemes the page itself can never load a script from: only a browser
 * extension or the app hosting a WebView can put code there. Matched as a
 * prefix, so a URL that merely contains one of these words is not caught.
 */
const INJECTED_SCRIPT_SCHEMES = [
  'chrome-extension://',
  'moz-extension://',
  'safari-extension://',
  'safari-web-extension://',
  'ms-browser-extension://',
  'webkit-masked-url://',
  'iabjs://',
]

/** V8's default `Error.stackTraceLimit`; other engines keep more. */
const V8_DEFAULT_STACK_TRACE_LIMIT = 10

/** The longest name a minifier gives the wrapper, a closure-local function. */
const MINIFIED_WRAPPER_NAME_LENGTH = 2

/** The SDK's placeholder for a frame whose function has no name. */
const UNKNOWN_FUNCTION = '?'

function originOf(url) {
  if (typeof url !== 'string' || url === '') return null

  try {
    const origin = new URL(url).origin

    return origin && origin !== 'null' ? origin : null
  } catch {
    return null
  }
}

function hasLocation(frame) {
  return frame?.lineno != null || frame?.colno != null
}

/**
 * `'own'`, `'foreign'` or `'neutral'` for one path a frame carries.
 * Relative and unparseable paths are neutral: they prove nothing.
 */
function classifyPath(path, ownOrigins) {
  if (typeof path !== 'string' || path === '') return 'neutral'
  if (path.includes(OWN_ASSET_PATH)) return 'own'
  if (INJECTED_SCRIPT_SCHEMES.some((scheme) => path.startsWith(scheme))) return 'foreign'

  if (/^(?:https?|blob):/i.test(path)) {
    const origin = originOf(path)
    if (!origin) return 'neutral'

    return ownOrigins.has(origin) ? 'own' : 'foreign'
  }

  return 'neutral'
}

/**
 * Every path-ish field a frame can carry: the browser SDK fills `filename`,
 * and Sentry's server-side normalisation moves the URL to `abs_path`.
 */
function classifyFrame(frame, ownOrigins) {
  const paths = [frame?.filename, frame?.abs_path, frame?.absPath]
  const kinds = paths.map((path) => classifyPath(path, ownOrigins))

  if (kinds.includes('own')) return 'own'
  if (paths.includes(ANONYMOUS_SCRIPT) && hasLocation(frame)) return 'foreign'
  if (kinds.includes('foreign')) return 'foreign'

  return 'neutral'
}

function isSdkWrapperMechanism(mechanism) {
  const type = mechanism?.type

  return type === 'instrument'
    || (typeof type === 'string' && type.startsWith('auto.browser.browserapierrors'))
}

function hasWrapperShape(frame) {
  const name = frame?.function

  return typeof name === 'string'
    && name !== ''
    && name !== UNKNOWN_FUNCTION
    && name.length <= MINIFIED_WRAPPER_NAME_LENGTH
}

/**
 * The frame the SDK's timer and listener wrapper left at the bottom of the
 * stack, or null when the event cannot be shown to carry one. See the module
 * comment for why each condition is needed.
 */
function sdkWrapperFrame(values, stackTraceLimit) {
  if (values.length !== 1) return null

  const value = values[0]
  if (!isSdkWrapperMechanism(value?.mechanism)) return null

  const frames = value?.stacktrace?.frames
  if (!Array.isArray(frames) || frames.length === 0) return null

  const limit = Math.min(
    V8_DEFAULT_STACK_TRACE_LIMIT,
    typeof stackTraceLimit === 'number' ? stackTraceLimit : Infinity,
  )
  if (frames.length >= limit) return null

  // Sentry orders frames oldest-first: the wrapper is the outermost call.
  return hasWrapperShape(frames[0]) ? frames[0] : null
}

/**
 * The origins Formy serves its own code from, normalised. Accepts full URLs
 * (the page, `app.cdnURL`, `appUrl`, `apiBase`); empty and relative values
 * are ignored.
 */
export function formyCodeOrigins(urls) {
  return new Set((urls || []).map(originOf).filter(Boolean))
}

/**
 * True when every located frame of a Sentry event belongs to code that is not
 * Formy's, and at least one demonstrably does.
 *
 * @param {object} event Sentry event, as `beforeSend` receives it.
 * @param {object} [options]
 * @param {string[]} [options.ownOrigins] URLs whose origins serve Formy code.
 * @param {number} [options.stackTraceLimit] Defaults to the live
 *   `Error.stackTraceLimit`, since a script on the page can lower it.
 */
export function isExclusivelyThirdPartyEvent(event, options = {}) {
  const values = event?.exception?.values

  if (!Array.isArray(values) || values.length === 0) return false

  const ownOrigins = formyCodeOrigins(options.ownOrigins)
  const stackTraceLimit = 'stackTraceLimit' in options
    ? options.stackTraceLimit
    : Error.stackTraceLimit
  const wrapper = sdkWrapperFrame(values, stackTraceLimit)
  let foreign = false

  for (const value of values) {
    const frames = value?.stacktrace?.frames
    if (!Array.isArray(frames)) continue

    for (const frame of frames) {
      if (frame === wrapper) continue

      const kind = classifyFrame(frame, ownOrigins)
      if (kind === 'own') return false
      if (kind === 'foreign') foreign = true
    }
  }

  return foreign
}
