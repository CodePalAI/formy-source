/**
 * Browser-extension error detection for Sentry event filtering.
 *
 * Extensions run their content scripts in the page's own JavaScript context. An
 * error thrown in one of those scripts reaches `window.onerror` inside *our*
 * document, so Sentry attributes it to whichever Formy route the visitor had
 * open — with no Formy frame anywhere in the stack.
 *
 * FORMY-PHP `i: Failed to connect to MetaMask` is the worked example: raised on
 * /blog/digital-stamp-guide by MetaMask's injected `inpage.js`, on a marketing
 * page that has nothing to do with wallets. Every frame of both chained values
 * was `chrome-extension://nkbihfbeogaeaoehlefnkodbefgpgknn/scripts/inpage.js`,
 * and Sentry had still marked them `in_app: true`, which is what pushed the
 * issue into the stream at priority 75. The visitor sees nothing, and there is
 * nothing on our side to fix — the "failure" is that they do not have a wallet.
 *
 * ## Why the *innermost* frame, not any frame
 *
 * Same reasoning as lib/sentry/replayRecorder.js. Sentry orders `frames`
 * oldest-first, so the last entry is where the throw actually happened. An
 * extension that monkey-patches a page API (`fetch`, `history.pushState`,
 * `Element.prototype.attachShadow` — all common) leaves its frames sandwiched
 * in the middle of stacks belonging to genuine Formy errors. Requiring the
 * *origin* of the throw to be extension code keeps those reported, and drops
 * only the errors the extension itself raised.
 *
 * ## Why match the URL scheme, never the message
 *
 * The message is attacker-adjacent input: it is chosen by whichever extension
 * the visitor installed, changes between extension releases, and "Failed to
 * connect to …" is a phrasing our own code could legitimately produce. The
 * scheme is structural — the browser assigns it, and no Formy asset is ever
 * served from one. Formy's own code always loads over http(s) from `/_nuxt/`.
 */

/**
 * Every URL scheme a browser serves extension code from.
 *
 * Chromium covers Chrome, Edge, Brave, Opera and Vivaldi; `safari-extension`
 * is the legacy Safari packaging and `safari-web-extension` the current one;
 * `ms-browser-extension` is legacy (EdgeHTML) Edge. Matched as a prefix, so a
 * URL merely *containing* one of these words cannot trigger a drop.
 */
const EXTENSION_SCHEMES = [
  'chrome-extension://',
  'moz-extension://',
  'safari-extension://',
  'safari-web-extension://',
  'ms-browser-extension://',
]

/**
 * Every path-ish field a frame can carry. Sentry's normalisation moves the URL
 * between `abs_path` and `absPath` depending on SDK version, and `module`
 * survives when `filename` has been rewritten, so all four are checked.
 */
function framePaths(frame) {
  return [frame?.filename, frame?.module, frame?.abs_path, frame?.absPath]
}

function isExtensionFrame(frame) {
  return framePaths(frame).some(
    (path) =>
      typeof path === 'string'
      && EXTENSION_SCHEMES.some((scheme) => path.startsWith(scheme)),
  )
}

/**
 * True when an exception was raised *inside* a browser extension.
 *
 * Events with no stack frames return false: without a stack there is nothing
 * to attribute, and reporting a possible extension error is strictly better
 * than silently dropping a real one.
 */
export function isBrowserExtensionEvent(event) {
  const values = event?.exception?.values

  if (!Array.isArray(values) || values.length === 0) return false

  return values.some((value) => {
    const frames = value?.stacktrace?.frames

    if (!Array.isArray(frames) || frames.length === 0) return false

    // Oldest-first ordering: the last frame is where the throw originated.
    return isExtensionFrame(frames[frames.length - 1])
  })
}
