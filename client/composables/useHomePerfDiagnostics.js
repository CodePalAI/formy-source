import { onBeforeUnmount, onMounted } from 'vue'

function compactValue(value) {
  if (value == null) return value
  if (typeof value === 'string') return value.length > 64 ? `${value.slice(0, 61)}...` : value
  if (typeof value === 'number' || typeof value === 'boolean') return value
  if (Array.isArray(value)) return `[Array(${value.length})]`
  if (value && typeof value === 'object') return `[${value.constructor?.name || 'Object'}]`
  return String(value)
}

function nodeSelector(node) {
  if (!node || !node.nodeType || node.nodeType !== 1) return null
  const el = node
  const tag = (el.tagName || '').toLowerCase()
  if (!tag) return null
  const id = el.id ? `#${el.id}` : ''
  const classes = typeof el.className === 'string'
    ? el.className.trim().split(/\s+/).filter(Boolean).slice(0, 2).map((c) => `.${c}`).join('')
    : ''
  return `${tag}${id}${classes}`
}

function supportsEntryType(entryType) {
  if (!import.meta.client || typeof PerformanceObserver === 'undefined') return false
  if (!Array.isArray(PerformanceObserver.supportedEntryTypes)) return false
  return PerformanceObserver.supportedEntryTypes.includes(entryType)
}

/**
 * Homepage diagnostics for layout shifts and jank.
 * Logs are intentionally verbose and debug-gated.
 */
export function useHomePerfDiagnostics(options = {}) {
  const {
    enabled = false,
    scope = 'home',
    maxShiftLogs = 50,
    maxFrameLogs = 60,
  } = options

  const isEnabled = () => (typeof enabled === 'function' ? !!enabled() : !!enabled)
  const prefix = `[${scope}:perf]`
  const cleanups = []

  const state = {
    cls: 0,
    shifts: 0,
    shiftLogs: 0,
    longTasks: 0,
    longTaskTime: 0,
    lcp: 0,
    frameLogs: 0,
  }

  const log = (level, message, payload) => {
    if (!isEnabled()) return
    if (payload !== undefined) {
      console[level](`${prefix} ${message}`, payload)
    } else {
      console[level](`${prefix} ${message}`)
    }
  }

  const observe = (entryType, handler) => {
    if (!supportsEntryType(entryType)) return
    try {
      const observer = new PerformanceObserver((list) => {
        handler(list.getEntries())
      })
      observer.observe({ type: entryType, buffered: true })
      cleanups.push(() => observer.disconnect())
    } catch {
      // Ignore unsupported observers on older browsers.
    }
  }

  onMounted(() => {
    if (!import.meta.client || !isEnabled()) return

    log('info', 'diagnostics enabled')

    observe('layout-shift', (entries) => {
      entries.forEach((entry) => {
        if (entry.hadRecentInput) return
        state.cls += entry.value || 0
        state.shifts += 1
        if (state.shiftLogs >= maxShiftLogs) return

        state.shiftLogs += 1
        const sources = (entry.sources || []).map((source) => ({
          node: nodeSelector(source.node),
          previous: source.previousRect
            ? {
                x: compactValue(source.previousRect.x),
                y: compactValue(source.previousRect.y),
                w: compactValue(source.previousRect.width),
                h: compactValue(source.previousRect.height),
              }
            : null,
          current: source.currentRect
            ? {
                x: compactValue(source.currentRect.x),
                y: compactValue(source.currentRect.y),
                w: compactValue(source.currentRect.width),
                h: compactValue(source.currentRect.height),
              }
            : null,
        }))

        log('warn', `layout shift #${state.shifts} (value=${(entry.value || 0).toFixed(4)}, cls=${state.cls.toFixed(4)})`, {
          time: Math.round(entry.startTime || 0),
          sources,
        })
      })
    })

    observe('largest-contentful-paint', (entries) => {
      const last = entries[entries.length - 1]
      if (!last) return
      state.lcp = last.startTime || 0
      log('info', `LCP candidate ${(state.lcp / 1000).toFixed(2)}s`, {
        element: nodeSelector(last.element),
      })
    })

    observe('longtask', (entries) => {
      entries.forEach((entry) => {
        state.longTasks += 1
        state.longTaskTime += entry.duration || 0
        log('warn', `long task ${(entry.duration || 0).toFixed(1)}ms`, {
          at: Math.round(entry.startTime || 0),
        })
      })
    })

    let rafId = 0
    let lastTs = 0
    const tick = (ts) => {
      if (lastTs > 0) {
        const delta = ts - lastTs
        if (delta > 34 && state.frameLogs < maxFrameLogs) {
          state.frameLogs += 1
          log('warn', `slow frame ${delta.toFixed(1)}ms`, {
            scrollY: Math.round(window.scrollY || 0),
          })
        }
      }
      lastTs = ts
      rafId = window.requestAnimationFrame(tick)
    }

    rafId = window.requestAnimationFrame(tick)
    cleanups.push(() => {
      if (rafId) window.cancelAnimationFrame(rafId)
    })

    const onPageHide = () => {
      log('info', 'summary', {
        cls: Number(state.cls.toFixed(4)),
        shifts: state.shifts,
        lcpMs: Math.round(state.lcp || 0),
        longTasks: state.longTasks,
        longTaskTimeMs: Math.round(state.longTaskTime),
      })
    }

    window.addEventListener('pagehide', onPageHide, { passive: true })
    cleanups.push(() => window.removeEventListener('pagehide', onPageHide))
  })

  onBeforeUnmount(() => {
    while (cleanups.length) {
      const cleanup = cleanups.pop()
      try {
        cleanup()
      } catch {
        // noop
      }
    }
  })

  return {
    logMark(label, payload) {
      log('info', `mark:${label}`, payload)
    },
  }
}
