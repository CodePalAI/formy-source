import { nextCopyPollDelay } from './evidence.js'

export function createEvidenceCopyPoller({ fetchCopy, onUpdate, onError, setTimer = setTimeout, clearTimer = clearTimeout, now = Date.now, maxAgeMs = 10 * 60 * 1000 }) {
  let stopped = false
  let timer = null
  let delay = 0
  const startedAt = now()

  function stop() {
    stopped = true
    if (timer) clearTimer(timer)
    timer = null
  }

  function schedule() {
    if (stopped) return
    if (now() - startedAt >= maxAgeMs) {
      stop()
      return
    }
    delay = nextCopyPollDelay(delay)
    timer = setTimer(tick, delay)
  }

  function tick() {
    if (stopped) return Promise.resolve()
    return fetchCopy()
      .then((copy) => {
        onUpdate?.(copy)
        if (copy?.status === 'completed') {
          stop()
          return
        }
        schedule()
      })
      .catch((error) => {
        const status = error?.response?.status || error?.statusCode || error?.status
        if ([404, 423].includes(status)) {
          stop()
        }
        onError?.(error)
        if (![404, 423].includes(status)) schedule()
      })
  }

  return { start: tick, stop }
}
