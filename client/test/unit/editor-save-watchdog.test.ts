import { describe, expect, it } from 'vitest'
import { SAVE_WATCHDOG_MAX_LAG_MS, saveWatchdogVerdict } from '~/lib/forms/saveWatchdog.js'

const timeoutMs = 20000

describe('saveWatchdogVerdict', () => {
  it('reports a save that stalled for the full window with the page running', () => {
    expect(saveWatchdogVerdict({ timeoutMs, elapsedMs: timeoutMs + 40 })).toBe('report')
  })

  it('restarts the window when the tab was hidden at any point', () => {
    expect(saveWatchdogVerdict({ timeoutMs, elapsedMs: timeoutMs, interrupted: true })).toBe('rearm')
    expect(saveWatchdogVerdict({ timeoutMs, elapsedMs: timeoutMs, hidden: true })).toBe('rearm')
  })

  // FORMY-PHP-2T: Android froze the page without hiding it; on resume the
  // killed requests failed and the expired timer fired in the same burst.
  it('restarts the window when the timer fired long after its delay', () => {
    expect(saveWatchdogVerdict({ timeoutMs, elapsedMs: 154000 })).toBe('rearm')
    expect(saveWatchdogVerdict({ timeoutMs, elapsedMs: timeoutMs + SAVE_WATCHDOG_MAX_LAG_MS + 1 })).toBe('rearm')
  })

  it('tolerates ordinary timer jitter', () => {
    expect(saveWatchdogVerdict({ timeoutMs, elapsedMs: timeoutMs + SAVE_WATCHDOG_MAX_LAG_MS })).toBe('report')
  })
})
