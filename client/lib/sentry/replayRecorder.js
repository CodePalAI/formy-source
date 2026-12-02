/**
 * Session Replay recorder-error detection for Sentry event filtering.
 *
 * Replay instruments the DOM by observing it. When it meets something it is not
 * allowed to read — most often a cross-origin iframe injected at runtime by a
 * third-party widget (support chat, analytics) — the recorder itself throws.
 * The browser reports that through the same handler as an application error, so
 * Sentry attributes it to whichever Formy route the visitor was on.
 *
 * None of it is our code and none of it is actionable: the user sees nothing and
 * Replay carries on recording other sessions.
 *
 * ## Why match the package path rather than the message
 *
 * `SecurityError` is *not* a safe thing to match by message. Pass 7 fixed a real
 * crash class — `SecurityError: The operation is insecure.` — raised by the
 * `localStorage` property getter on iOS Safari with cookies blocked. That was
 * genuinely our bug. Filtering on the error name or message would have hidden
 * it. So detection is purely structural: it asks where the throw happened.
 *
 * ## Why the *innermost* frame, not any frame
 *
 * Sentry orders `frames` oldest-first, so the last entry is where the error was
 * actually raised. Requiring that frame to belong to the recorder means an
 * application error that merely passes *through* replay-adjacent code is still
 * reported. This matters: issue FORMY-PHP-K is a real Vue unmount bug whose
 * stack is composed entirely of `node_modules` frames, so "every frame is
 * third-party" would have been a badly wrong test.
 *
 * ## Why the package list has two entries
 *
 * The original filter keyed on `rrweb`, the upstream recorder. Sentry *bundles*
 * rrweb into `@sentry-internal/replay`, and the shipped build reports that
 * package name instead — the string `rrweb` appears nowhere in the frames. So
 * the filter silently matched nothing, which is how FORMY-PHP-1Q
 * (`Failed to read a named property 'Element' from 'Window'`, Chrome on
 * Windows, /blog/rental-agreement-guide) reached the issue stream on release
 * `733101ff`. Both names are kept: `rrweb` still appears when the recorder is
 * loaded unbundled.
 */

/** Packages that make up the Replay recorder. */
const RECORDER_PACKAGES = ['@sentry-internal/replay', 'rrweb']

/**
 * Every path-ish field a frame can carry. Sentry's normalisation moves the URL
 * between `abs_path` and `absPath` depending on the SDK version, and `module`
 * survives when `filename` has been rewritten, so all four are checked.
 */
function framePaths(frame) {
  return [frame?.filename, frame?.module, frame?.abs_path, frame?.absPath]
}

function isRecorderFrame(frame) {
  return framePaths(frame).some(
    (path) =>
      typeof path === 'string'
      && RECORDER_PACKAGES.some((pkg) => path.includes(pkg)),
  )
}

/**
 * True when an exception was raised *inside* the Session Replay recorder.
 */
export function isReplayRecorderEvent(event) {
  const values = event?.exception?.values

  if (!Array.isArray(values) || values.length === 0) return false

  return values.some((value) => {
    const frames = value?.stacktrace?.frames

    if (!Array.isArray(frames) || frames.length === 0) return false

    // Oldest-first ordering: the last frame is where the throw originated.
    return isRecorderFrame(frames[frames.length - 1])
  })
}
