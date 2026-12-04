import { sanitizeReplayEvent } from './replay-sanitize.js'

const SEGMENT_BYTES = 240 * 1024
export function createJourneyRecorder({ visit, upload, status, document, window, now = () => performance.now() }) {
  let disposed = false
  let closing = false
  let stop = null
  let idle = null
  let timer = null
  let observer = null
  let events = []
  let bytes = 0
  let sequence = 0
  let inFlight = false
  let uploaded = false
  let hasSnapshot = false

  function stopRecorder() {
    const previous = stop
    stop = null
    try {
      previous?.()
    } catch {
      status('incomplete')
    }
  }

  function halt(reason) {
    if (disposed) return
    disposed = true
    stopRecorder()
    observer?.disconnect()
    if (idle !== null) window.cancelIdleCallback(idle)
    window.clearInterval(timer)
    events = []
    bytes = 0
    status(reason)
  }

  function flush() {
    if (disposed || inFlight || !hasSnapshot || !events.length) return Promise.resolve()
    const pending = events
    events = []
    bytes = 0
    hasSnapshot = false
    inFlight = true
    return upload({ visit_id: visit.id, sequence: sequence++, events: pending })
      .then(() => { uploaded = true })
      .catch(() => halt('incomplete'))
      .finally(() => { inFlight = false })
  }

  function emit(raw) {
    if (disposed || closing) return
    try {
      const event = sanitizeReplayEvent(raw, visit.path)
      if (!event) return
      if (!hasSnapshot && event.type === 3) return
      const length = new TextEncoder().encode(JSON.stringify(event)).length
      if (bytes + length > SEGMENT_BYTES) {
        halt('performance')
        return
      }
      events.push(event)
      bytes += length
      if (event.type === 2) hasSnapshot = true
    } catch {
      // No raw recorder exception (which could contain private DOM) is logged.
      halt('privacy')
    }
  }

  function snapshotAllowed() {
    if (document.visibilityState !== 'visible' || !document.hasFocus()) return false
    const start = now()
    const walker = document.createTreeWalker(document.documentElement, 1)
    let count = 0
    while (walker.nextNode()) {
      if (++count > 1500 || now() - start > 3) return false
    }
    return true
  }

  function begin() {
    if (disposed || closing || !snapshotAllowed()) return halt('performance')
    import('@rrweb/record').then(({ record }) => {
      if (disposed || closing) return
      // Download/parse completion is not permission to initialize on a busy frame.
      idle = window.requestIdleCallback((deadline) => {
        if (disposed || closing || !snapshotAllowed()) return halt('performance')
        const budget = Math.min(12, deadline.timeRemaining() - 2)
        if (budget < 4) return halt('performance')
        const before = now()
        try {
          stop = record({
            emit, maskAllInputs: true, maskTextSelector: '*',
            blockSelector: '[data-journey-private], input, textarea, select, [contenteditable], iframe, canvas, img, video, audio, svg',
            inlineStylesheet: false, inlineImages: false, collectFonts: false,
            recordCanvas: false, recordCrossOriginIframes: false,
            sampling: { mousemove: false, mouseInteraction: { MouseUp: false, MouseDown: false, Click: true }, scroll: 500, input: 'last' },
            slimDOMOptions: 'all',
            errorHandler: () => { halt('incomplete'); return true },
          })
        } catch {
          halt('incomplete')
          return
        }
        if (typeof stop !== 'function') {
          halt('incomplete')
          return
        }
        if (disposed || now() - before > budget) {
          stopRecorder()
          halt('performance')
          return
        }
        status('recording')
        timer = window.setInterval(() => {
          if (disposed || closing || inFlight) return
          idle = window.requestIdleCallback((deadline) => {
            if (disposed || closing || inFlight) return
            if (!snapshotAllowed()) return halt('performance')
            const budget = Math.min(12, deadline.timeRemaining() - 2)
            if (budget < 4) return halt('performance')
            void flush()
            const before = now()
            try {
              record.takeFullSnapshot(true)
            } catch {
              halt('incomplete')
              return
            }
            if (!hasSnapshot || now() - before > budget) halt('performance')
          })
        }, 10000)
        if (window.PerformanceObserver?.supportedEntryTypes?.includes('longtask')) {
          observer = new window.PerformanceObserver(() => halt('performance'))
          observer.observe({ type: 'longtask', buffered: false })
        }
      })
    }).catch(() => halt('incomplete'))
  }

  if (typeof window.requestIdleCallback !== 'function'
    || window.navigator.connection?.saveData
    || (window.navigator.hardwareConcurrency && window.navigator.hardwareConcurrency <= 2)) {
    halt('performance')
  } else {
    idle = window.requestIdleCallback(begin)
  }

  return {
    stop(reason = null) {
      if (disposed) return
      closing = true
      stopRecorder()
      observer?.disconnect()
      if (idle !== null) window.cancelIdleCallback(idle)
      window.clearInterval(timer)
      // Page teardown never waits for a full replay upload.
      if (reason || inFlight) halt(reason || 'incomplete')
      else void flush().finally(() => halt(uploaded ? 'ready' : 'not_recorded'))
    },
  }
}
