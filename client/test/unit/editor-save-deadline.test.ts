import { afterEach, describe, expect, it, vi } from 'vitest'
import { createServer, type Server, type Socket } from 'node:net'
import { $fetch } from 'ofetch'
import { MutationObserver, QueryClient, onlineManager } from '@tanstack/vue-query'
import {
  EDITOR_SAVE_MUTATION_OPTIONS,
  SAVE_REQUEST_DEADLINE_MS,
  createSaveDeadline,
  isAbortedRequest,
} from '~/lib/forms/saveDeadline.js'

/**
 * FORMY-PHP-2T: an owner's iPhone lost its connection while editing. The
 * autosave after the next edit sent nothing at all: TanStack held the mutation
 * because its online manager had heard the browser's `offline` event, so the
 * save pill said "saving" until the 20 s watchdog fired, and the form stayed
 * `busy` (every later autosave skipped) until the `online` event two minutes
 * later released the held request. A connection that drops without an event
 * leaves a request that never answers, with the same result.
 */

const cleanups: (() => void)[] = []

afterEach(() => {
  cleanups.splice(0).forEach(cleanup => cleanup())
  onlineManager.setOnline(true)
  vi.useRealTimers()
})

function mountedClient() {
  const client = new QueryClient()
  client.mount()
  cleanups.push(() => {
    client.unmount()
    client.clear()
  })
  return client
}

/** A save that, like fetch, ends only when its signal aborts. */
function saveThatNeverAnswers() {
  return vi.fn(({ signal }: { signal: AbortSignal }) => new Promise((_resolve, reject) => {
    signal.addEventListener('abort', () => reject(Object.assign(new Error('<no response>'), {
      name: 'FetchError',
      cause: signal.reason,
    })))
  }))
}

const tick = (ms = 10) => new Promise(resolve => setTimeout(resolve, ms))

describe('editor saves while the browser says it is offline', () => {
  it('reproduces the stuck save: the default network mode holds it, unsent, until an online event', async () => {
    const client = mountedClient()
    const mutationFn = vi.fn(() => Promise.resolve({ form: { id: 682 } }))
    const observer = new MutationObserver(client, { mutationFn })
    onlineManager.setOnline(false)

    const saving = observer.mutate({ data: {} })
    await tick()

    expect(mutationFn).not.toHaveBeenCalled()
    expect(observer.getCurrentResult().isPaused).toBe(true)

    onlineManager.setOnline(true)
    await saving

    expect(mutationFn).toHaveBeenCalledOnce()
  })

  it('sends the editor save at once and ends it at its deadline', async () => {
    const client = mountedClient()
    const mutationFn = saveThatNeverAnswers()
    const observer = new MutationObserver(client, { ...EDITOR_SAVE_MUTATION_OPTIONS, mutationFn })
    const deadline = createSaveDeadline(50)
    onlineManager.setOnline(false)

    const saving = observer.mutate({ signal: deadline.signal })
    await tick(0)

    expect(mutationFn).toHaveBeenCalledOnce()
    await expect(saving).rejects.toMatchObject({ name: 'FetchError' })
    expect(deadline.expired).toBe(true)
    // An aborted save is not sent again over the same dead connection.
    expect(mutationFn).toHaveBeenCalledOnce()
  })
})

describe('a request on a connection that never answers', () => {
  async function silentServer() {
    const sockets: Socket[] = []
    const server: Server = createServer(socket => { sockets.push(socket) })
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
    cleanups.push(() => {
      sockets.forEach(socket => socket.destroy())
      server.close()
    })
    const address = server.address()
    if (!address || typeof address === 'string') throw new Error('no port')
    return `http://127.0.0.1:${address.port}`
  }

  it('is ended by the deadline, and the editor does not retry it', async () => {
    const url = await silentServer()
    const deadline = createSaveDeadline(100)

    const error = await $fetch(`${url}/open/forms/682`, {
      method: 'PUT',
      body: { title: 'Contact' },
      retry: 0,
      signal: deadline.signal,
    }).catch(failure => failure)

    expect(deadline.expired).toBe(true)
    expect(error).toBeInstanceOf(Error)
    expect(isAbortedRequest(error)).toBe(true)
    expect(EDITOR_SAVE_MUTATION_OPTIONS.retry(0, error)).toBe(false)
  })
})

describe('createSaveDeadline', () => {
  it('aborts its signal once the time runs out, well before the save watchdog', () => {
    vi.useFakeTimers()
    const deadline = createSaveDeadline()

    vi.advanceTimersByTime(SAVE_REQUEST_DEADLINE_MS - 1)
    expect(deadline.signal?.aborted).toBe(false)
    expect(deadline.expired).toBe(false)

    vi.advanceTimersByTime(1)
    expect(deadline.signal?.aborted).toBe(true)
    expect(deadline.expired).toBe(true)
    expect(isAbortedRequest(deadline.signal?.reason)).toBe(true)
    expect(SAVE_REQUEST_DEADLINE_MS).toBeLessThan(20_000)
  })

  it('leaves a save that settled in time alone', () => {
    vi.useFakeTimers()
    const deadline = createSaveDeadline()

    deadline.clear()
    vi.advanceTimersByTime(SAVE_REQUEST_DEADLINE_MS * 2)

    expect(deadline.signal?.aborted).toBe(false)
    expect(deadline.expired).toBe(false)
  })

  it('can be ended early, once', () => {
    vi.useFakeTimers()
    const deadline = createSaveDeadline()
    const onAbort = vi.fn()
    deadline.signal?.addEventListener('abort', onAbort)

    deadline.expire()
    deadline.expire()
    vi.advanceTimersByTime(SAVE_REQUEST_DEADLINE_MS)

    expect(deadline.expired).toBe(true)
    expect(onAbort).toHaveBeenCalledOnce()
  })
})

describe('isAbortedRequest', () => {
  it('recognises an abort however the fetch layer wrapped it', () => {
    const reason = createSaveDeadline(0)
    reason.expire()

    expect(isAbortedRequest(reason.signal?.reason)).toBe(true)
    expect(isAbortedRequest(Object.assign(new Error('fetch failed'), { cause: reason.signal?.reason }))).toBe(true)
    expect(isAbortedRequest(new DOMException('aborted', 'AbortError'))).toBe(true)
    expect(isAbortedRequest(new DOMException('timed out', 'TimeoutError'))).toBe(true)
  })

  it('does not mistake other failures for an abort', () => {
    expect(isAbortedRequest(new TypeError('Load failed'))).toBe(false)
    expect(isAbortedRequest(Object.assign(new Error('Server Error'), { statusCode: 500 }))).toBe(false)
    expect(isAbortedRequest(null)).toBe(false)
  })
})

describe('the editor save retry policy', () => {
  const { retry } = EDITOR_SAVE_MUTATION_OPTIONS

  it('still retries a dropped request once, as other saves do', () => {
    expect(retry(0, new TypeError('Load failed'))).toBe(true)
    expect(retry(1, new TypeError('Load failed'))).toBe(false)
  })

  it('does not retry a refusal', () => {
    expect(retry(0, Object.assign(new Error('Unprocessable'), { statusCode: 422 }))).toBe(false)
    expect(retry(0, Object.assign(new Error('Precondition Failed'), { statusCode: 412 }))).toBe(false)
  })
})
