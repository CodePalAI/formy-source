export const IDLE_MS = 60_000
export const SESSION_IDLE_MS = 30 * 60_000
export const HEARTBEAT_MS = 15_000

/** A monotonic clock; timer throttling never turns time asleep into engagement. */
export function createActiveClock(now, foreground = true) {
  let previous = now()
  let interaction = previous
  let active = 0

  function account() {
    const current = now()
    if (foreground && current >= previous) {
      active += Math.max(0, Math.min(current, interaction + IDLE_MS) - previous)
    }
    previous = current
    return Math.round(active)
  }

  return {
    read: account,
    interact() {
      account()
      interaction = previous
    },
    foreground(value) {
      account()
      foreground = value
      if (value) interaction = previous
    },
    isActive: () => foreground && now() - interaction < IDLE_MS,
  }
}
