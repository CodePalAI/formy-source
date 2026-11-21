/**
 * In-app-browser bridge detection for Sentry event filtering.
 *
 * Meta's in-app browsers (Instagram and Facebook on iOS/Android, and the
 * WebViews that share their code) inject a one-line native-bridge script into
 * whatever document they are displaying. When that bridge calls into a native
 * handler that is not present — `window.webkit.messageHandlers` on iOS, a
 * freed Java receiver on Android — the resulting error is raised by
 * `window.onerror` inside *our* document, so Sentry attributes it to whichever
 * Formy route the user happened to open from a social post.
 *
 * None of it is our code and none of it is actionable: no Formy source frame
 * is involved, and the user sees nothing.
 *
 * iOS browsers built on Firefox for iOS (Firefox itself and Brave) do the same
 * thing with their own user scripts: they live under a `__firefox__` namespace,
 * and Brave's wallet adds a `window.ethereum` provider shim. A script that runs
 * before its namespace exists throws from "global code" at line 1 of the HTML
 * document, the same shape the Meta bridge leaves. FORMY-PHP-4E and 4F are the
 * worked example: Brave on iOS 18.7, on a public form whose API calls all
 * succeeded.
 *
 * Detection has three layers, because the injected script is minified and its
 * function names change between app releases:
 *
 *   0. Provenance — any frame served from the host app's own `iabjs://` script
 *      scheme. This is checked first and needs no knowledge of the failure, so
 *      a new bridge error in a future app release is still recognised.
 *   1. Named bridge frames (`sendDataToNative`, `sendPageHideMessage`,
 *      `sendJsBlockingTimeMessage`) — the shape Instagram shipped.
 *   2. An *ownership* test — Facebook 540 mangles those names to single
 *      letters (`T`, `x`), so instead we require that no frame belongs to one
 *      of our own hashed build assets. The injected script always reports as
 *      line 1 of the HTML document itself; genuine Formy code always lives in
 *      a `/_nuxt/` chunk.
 *
 * The ownership test is only ever reached for errors whose message contains
 * one of the injected-script strings below, and no Formy source references
 * `window.webkit`, `__firefox__` or `window.ethereum` at all, so this cannot
 * mask an application error.
 *
 * ## Why this is worth filtering rather than tolerating
 *
 * The Android bridge raises from `sendBeforeUnloadMessage` /
 * `_handleBrowserPreparingToClose` — that is, while the in-app browser is
 * tearing the page down. Capturing there is doubly pointless: the event is not
 * ours to fix, *and* the envelope cannot be delivered, because the document is
 * being destroyed as the request is issued. Each one is recorded as a
 * `network_error` client-outcome instead, which is why that bucket dwarfed
 * `accepted` in the outcome report even though the transport delivers
 * mid-page traffic at essentially 100%. Forms opened from social ads are a
 * large share of traffic, so this is a steady, traffic-proportional drip that
 * buries real errors in the same report.
 */

/** Where our own compiled JavaScript lives (Nuxt's default `buildAssetsDir`). */
const OWN_ASSET_PATH = '/_nuxt/'

/**
 * The URL scheme Meta's in-app browsers use for the JavaScript they inject.
 *
 * This is the load-bearing signal. Matching the bridge by its *message* text
 * was always fragile — the wording is produced by the Android WebView and
 * changes between app releases, which is exactly how
 * `"Java exception was raised during method invocation"` reached production
 * while the filter only knew `"Java object is gone"`. A frame served from
 * `iabjs://` is definitionally not ours: it is a scheme the page cannot
 * request, only the host app can inject, and no Formy asset is ever served
 * from it.
 */
const INJECTED_SCRIPT_SCHEME = 'iabjs://'

/** iOS: the injected bridge dereferences the WebKit message handlers. */
const WEBKIT_BRIDGE_MESSAGE = 'window.webkit.messageHandlers'

/**
 * Android: the injected bridge fails to reach its native receiver.
 *
 * Matched as a prefix, because the WebView appends a reason that varies by app
 * version (`Java object is gone`, `Java exception was raised during method
 * invocation`, ...). Only the prefix is stable, and it is specific enough:
 * `postMessage` failures raised by our own code do not carry this wording.
 */
const ANDROID_BRIDGE_MESSAGE = 'Error invoking postMessage:'

/**
 * iOS browser shells: the Firefox-for-iOS user-script namespace (Firefox and
 * Brave) and the wallet provider global Brave injects beside it.
 */
const IOS_SHELL_SCRIPT_MESSAGES = ['__firefox__', 'window.ethereum']

const WEBKIT_BRIDGE_FUNCTIONS = ['sendDataToNative', 'sendPageHideMessage']
const ANDROID_BRIDGE_FUNCTIONS = ['sendDataToNative', 'sendJsBlockingTimeMessage']
const ANDROID_BRIDGE_FILENAME = 'iabjs://navigation_performance_logger_android'

/** Every stack frame across every (possibly chained) exception value. */
function allFrames(event) {
  return (event?.exception?.values || []).flatMap(
    (value) => value?.stacktrace?.frames || [],
  )
}

/** The joined messages of all chained exception values. */
function allValues(event) {
  return (event?.exception?.values || [])
    .map((value) => value?.value || '')
    .join(' | ')
}

/**
 * True when any frame points at one of our own build assets. The browser SDK
 * reports a full URL in `filename`; `abs_path` is checked too because Sentry's
 * own normalisation moves the URL there and leaves a bare path behind.
 */
function hasOwnAssetFrame(event) {
  return allFrames(event).some((frame) => {
    const paths = [frame?.filename, frame?.abs_path, frame?.absPath]

    return paths.some((path) => typeof path === 'string' && path.includes(OWN_ASSET_PATH))
  })
}

function hasFrameFunction(event, names) {
  return allFrames(event).some((frame) => names.includes(frame?.function || ''))
}

/**
 * True when any frame was served from the host app's injected-script scheme.
 *
 * Checked on its own, ahead of any message matching: it identifies the bridge
 * by where the code came from rather than by what the failure happened to be
 * called, so a new failure mode in a future app release is still recognised.
 */
function hasInjectedScriptFrame(event) {
  return allFrames(event).some((frame) => {
    const paths = [frame?.filename, frame?.abs_path, frame?.absPath]

    return paths.some(
      (path) => typeof path === 'string' && path.startsWith(INJECTED_SCRIPT_SCHEME),
    )
  })
}

/**
 * True when a Sentry event demonstrably comes from an in-app browser's
 * injected native bridge rather than from Formy code.
 */
export function isInjectedInAppBrowserEvent(event) {
  if (!event?.exception?.values?.length) return false

  // Provenance first: a frame from the host app's own script scheme settles it
  // without having to recognise the failure.
  if (hasInjectedScriptFrame(event)) return true

  const values = allValues(event)

  if (values.includes(WEBKIT_BRIDGE_MESSAGE)) {
    if (hasFrameFunction(event, WEBKIT_BRIDGE_FUNCTIONS)) return true

    // Obfuscated build (e.g. Facebook 540 on iOS): fall back to ownership.
    if (!hasOwnAssetFrame(event)) return true
  }

  if (values.includes(ANDROID_BRIDGE_MESSAGE)) {
    const fromKnownBridgeFile = allFrames(event).some(
      (frame) =>
        frame?.filename === ANDROID_BRIDGE_FILENAME
        && ANDROID_BRIDGE_FUNCTIONS.includes(frame?.function || ''),
    )

    if (fromKnownBridgeFile) return true

    if (!hasOwnAssetFrame(event)) return true
  }

  // Firefox and Brave on iOS: the user script reports as line 1 of the
  // document, so ownership is the only test, as for the obfuscated bridge.
  if (
    IOS_SHELL_SCRIPT_MESSAGES.some((message) => values.includes(message))
    && !hasOwnAssetFrame(event)
  ) {
    return true
  }

  return false
}
