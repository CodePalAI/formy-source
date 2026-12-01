import { studioMockEnabled } from '~/lib/studio/mock/switch'

/**
 * Development only: answers the studio's API calls from an in-memory
 * stand-in (`lib/studio/mock`) while the browser's `?studio_mock=1` switch is
 * on, so the studio's screens can be built and demonstrated before its API
 * exists. Everything else goes to the real API untouched.
 *
 * It wraps `$fetch` rather than the studio's API module so that module stays
 * the plain, statically readable list of calls the MCP coverage inventory
 * expects. `import.meta.dev` is false in a production build, which removes
 * the body of this plugin and the stand-in with it.
 */
export default defineNuxtPlugin(() => {
  if (!import.meta.dev || !import.meta.client) return

  const original = globalThis.$fetch
  if (!original || original.__studioMock) return

  const wrapped = (request, options = {}) => {
    if (typeof request === 'string' && request.startsWith('/studio/') && studioMockEnabled()) {
      const answer = import('~/lib/studio/mock/server.js').then(({ handleStudioRequest }) =>
        handleStudioRequest(options.method ?? 'GET', request, {
          body: options.body,
          query: options.query ?? options.params,
        }))
      return abortable(answer, options.signal)
    }
    return original(request, options)
  }

  /** As a real request: a stopped one («ביטול», a timeout) ends at once, whatever the stand-in still waits for. */
  function abortable(answer, signal) {
    if (!signal) return answer
    const stopped = () => new DOMException('The operation was aborted.', 'AbortError')
    if (signal.aborted) return Promise.reject(stopped())
    return new Promise((resolve, reject) => {
      const abort = () => reject(stopped())
      signal.addEventListener('abort', abort, { once: true })
      answer.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort))
    })
  }

  Object.assign(wrapped, original, { __studioMock: true })
  globalThis.$fetch = wrapped
})
