import { onBeforeUnmount, onMounted, onRenderTracked, onRenderTriggered, onUpdated } from 'vue'

function formatHookEvent(event) {
  return {
    key: typeof event.key === 'symbol' ? event.key.toString() : String(event.key),
    type: event.type,
    target: event.target?.constructor?.name || 'UnknownTarget',
  }
}

/**
 * Vue render diagnostics for noisy components.
 * Dev/debug only, rate-limited to avoid console spam.
 */
export function useRenderDiagnostics(name, options = {}) {
  const {
    enabled = false,
    maxLogs = 80,
  } = options

  const isEnabled = () => (typeof enabled === 'function' ? !!enabled() : !!enabled)
  const prefix = `[home:render:${name}]`

  let updatedCount = 0
  let trackedLogs = 0
  let triggerLogs = 0

  const print = (level, message, payload) => {
    if (!isEnabled()) return
    if (payload !== undefined) {
      console[level](`${prefix} ${message}`, payload)
    } else {
      console[level](`${prefix} ${message}`)
    }
  }

  onMounted(() => {
    print('info', 'mounted')
  })

  onUpdated(() => {
    if (!isEnabled()) return
    updatedCount += 1
    if (updatedCount <= maxLogs) {
      print('debug', `updated#${updatedCount}`)
    }
  })

  onRenderTracked((event) => {
    if (!isEnabled() || trackedLogs >= maxLogs) return
    trackedLogs += 1
    print('debug', `tracked#${trackedLogs}`, formatHookEvent(event))
  })

  onRenderTriggered((event) => {
    if (!isEnabled() || triggerLogs >= maxLogs) return
    triggerLogs += 1
    print('warn', `triggered#${triggerLogs}`, {
      ...formatHookEvent(event),
      oldValueType: typeof event.oldValue,
      newValueType: typeof event.newValue,
    })
  })

  onBeforeUnmount(() => {
    print('info', 'unmounted', {
      updates: updatedCount,
      trackedLogs,
      triggerLogs,
    })
  })
}
