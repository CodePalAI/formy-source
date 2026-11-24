/**
 * A public form opened from a home-screen icon.
 *
 * The icon launches the form in `display: standalone` (see
 * lib/forms/form-manifest.js): no address bar, no reload, no back button. A
 * field technician sends a report, puts the phone away, and the next tap on
 * the icon often *resumes* that same page instead of reloading it. Left as it
 * was, that is yesterday's thank-you screen with no way to start today's
 * report on a form whose owner did not turn on "fill again".
 *
 * Two rules, both for the installed app only — a browser tab already has a
 * reload button and keeps its exact behavior:
 *   - the thank-you screen always offers a new response;
 *   - coming back to a submitted form after a while opens a fresh one.
 */

// Long enough to glance at another app and come back to the confirmation (or
// its PDF); short enough that the next site visit starts on a blank report.
export const STANDALONE_FRESH_START_AFTER_MS = 10 * 60 * 1000

/**
 * Whether this page is running as an installed app: Chrome/Android and
 * desktop report the manifest's display mode, and iOS Safari reports
 * `navigator.standalone` for a home-screen web app.
 */
export function isStandaloneDisplay(win = typeof window === 'undefined' ? null : window) {
  if (!win) return false
  if (win.navigator?.standalone === true) return true
  try {
    return Boolean(win.matchMedia?.('(display-mode: standalone)')?.matches)
  } catch {
    return false
  }
}

/**
 * Whether returning to the app should replace the thank-you screen with a
 * fresh form. Never while a response is still being filled in: that is work
 * in progress, and the existing draft handling owns it.
 */
export function shouldStartFreshOnReturn({ standalone, submitted, awayForMs, thresholdMs = STANDALONE_FRESH_START_AFTER_MS }) {
  if (!standalone || !submitted) return false
  return Number.isFinite(awayForMs) && awayForMs >= thresholdMs
}
