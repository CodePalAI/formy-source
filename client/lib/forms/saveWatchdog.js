/**
 * Verdict for the editor's save-stuck watchdog when its timer fires.
 *
 * Only a save that stalled for the whole window, with the editor on screen and
 * the page running, says our code is at fault. Two other things look the same
 * from inside the timer callback:
 *
 *  - The tab was hidden for part of the window. Mobile browsers suspend timers
 *    and tear down in-flight fetches, so a healthy save comes back with a
 *    promise that never settles. `visibilitychange` catches this.
 *  - The page was frozen without being hidden. Android Chrome freezes a page
 *    (screen lock, Doze, battery saver) and on resume drains everything at
 *    once: the network errors for the requests it killed and the expired
 *    timer, within milliseconds of each other. FORMY-PHP-2T: three fetches
 *    failed and the watchdog fired 22ms apart, 2.5 minutes after the last
 *    breadcrumb. `freeze` is not fired everywhere, so the timer's own lateness
 *    is the reliable signal: a timer that fires far past its delay was not
 *    running.
 *
 * Both restart the window; the save in flight still gets its full timeout,
 * and the self-heal still runs if it does not settle.
 */
export const SAVE_WATCHDOG_MAX_LAG_MS = 5000

export function saveWatchdogVerdict({
  timeoutMs,
  elapsedMs,
  interrupted = false,
  hidden = false,
  maxLagMs = SAVE_WATCHDOG_MAX_LAG_MS,
}) {
  if (interrupted || hidden) return 'rearm'
  if (Number.isFinite(elapsedMs) && elapsedMs - timeoutMs > maxLagMs) return 'rearm'
  return 'report'
}
