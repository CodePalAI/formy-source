import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { effectScope, nextTick, ref } from 'vue'

const { wake } = vi.hoisted(() => ({ wake: vi.fn() }))

vi.mock('~/api/studio', () => ({ studioApi: { wake } }))

const { useStudioWake, WAKE_GIVE_UP_MS, WAKE_POLL_MS, WOKE_NOTE_MS } = await import('~/composables/studio/useStudioWake.js')
const { noteStudioResponse } = await import('~/lib/studio/power.js')

/**
 * Opening the studio wakes its engine. While it starts, the shell shows a
 * quiet banner and asks again every ten seconds; it stops once the engine is
 * ready, after five minutes, or when the page goes away, and a failed ask
 * never puts anything on screen.
 */

function power(managed: boolean, state: string) {
  return Promise.resolve({ power: { managed, state } })
}

const cleanups: (() => void)[] = []

function mountWake(id: number | null = 12, open = true) {
  const workspaceId = ref(id)
  const active = ref(open)
  const scope = effectScope()
  const wakeState = scope.run(() => useStudioWake(workspaceId, active))!
  cleanups.push(() => scope.stop())
  return { ...wakeState, workspaceId, active, scope }
}

async function settle(ms = 0) {
  await nextTick()
  await vi.advanceTimersByTimeAsync(ms)
}

beforeEach(() => {
  vi.useFakeTimers()
  wake.mockReset()
})

afterEach(() => {
  cleanups.splice(0).forEach(cleanup => cleanup())
  vi.useRealTimers()
})

describe('useStudioWake', () => {
  it('asks once and says nothing when the switch does not manage the engine', async () => {
    wake.mockImplementation(() => power(false, 'ready'))
    const { state, waking } = mountWake()
    await settle()

    expect(wake).toHaveBeenCalledTimes(1)
    expect(wake).toHaveBeenCalledWith(12, expect.objectContaining({ signal: expect.any(AbortSignal) }))
    expect(state.value).toBe('idle')
    expect(waking.value).toBe(false)

    await settle(WAKE_POLL_MS * 3)
    expect(wake).toHaveBeenCalledTimes(1)
  })

  it('says nothing for a managed engine that is already ready', async () => {
    wake.mockImplementation(() => power(true, 'ready'))
    const { state } = mountWake()
    await settle(WAKE_POLL_MS * 2)

    expect(state.value).toBe('idle')
    expect(wake).toHaveBeenCalledTimes(1)
  })

  it('shows the banner while the engine starts, asks every ten seconds, and stops once it is ready', async () => {
    wake
      .mockImplementationOnce(() => power(true, 'asleep'))
      .mockImplementationOnce(() => power(true, 'starting'))
      .mockImplementation(() => power(true, 'ready'))
    const { state, waking } = mountWake()
    await settle()
    expect(state.value).toBe('waking')
    expect(waking.value).toBe(true)

    await settle(WAKE_POLL_MS - 1)
    expect(wake).toHaveBeenCalledTimes(1)
    await settle(1)
    expect(wake).toHaveBeenCalledTimes(2)
    expect(state.value).toBe('waking')

    await settle(WAKE_POLL_MS)
    expect(wake).toHaveBeenCalledTimes(3)
    expect(state.value).toBe('woke')

    await settle(WOKE_NOTE_MS)
    expect(state.value).toBe('idle')
    await settle(WAKE_POLL_MS * 5)
    expect(wake).toHaveBeenCalledTimes(3)
  })

  it('gives up after five minutes rather than promise a start that is not coming', async () => {
    wake.mockImplementation(() => power(true, 'starting'))
    const { state } = mountWake()
    await settle()
    expect(state.value).toBe('waking')

    await settle(WAKE_GIVE_UP_MS)
    expect(state.value).toBe('idle')
    const asked = wake.mock.calls.length
    expect(asked).toBeLessThanOrEqual(WAKE_GIVE_UP_MS / WAKE_POLL_MS + 1)

    await settle(WAKE_POLL_MS * 3)
    expect(wake).toHaveBeenCalledTimes(asked)
  })

  it('stays quiet when the wake call fails', async () => {
    wake.mockImplementation(() => Promise.reject(new Error('offline')))
    const { state } = mountWake()
    await settle(WAKE_POLL_MS * 2)

    expect(state.value).toBe('idle')
    expect(wake).toHaveBeenCalledTimes(1)
  })

  it('keeps waiting through a failed ask once the banner is up', async () => {
    wake
      .mockImplementationOnce(() => power(true, 'starting'))
      .mockImplementationOnce(() => Promise.reject(new Error('blip')))
      .mockImplementation(() => power(true, 'ready'))
    const { state } = mountWake()
    await settle()
    expect(state.value).toBe('waking')

    await settle(WAKE_POLL_MS)
    expect(wake).toHaveBeenCalledTimes(2)
    expect(state.value).toBe('waking')

    await settle(WAKE_POLL_MS)
    expect(wake).toHaveBeenCalledTimes(3)
    expect(state.value).toBe('woke')
  })

  it('does not ask while the studio is closed here, and stops when it closes', async () => {
    wake.mockImplementation(() => power(true, 'starting'))
    const { state, active } = mountWake(12, false)
    await settle()
    expect(wake).not.toHaveBeenCalled()

    active.value = true
    await settle()
    expect(wake).toHaveBeenCalledTimes(1)
    expect(state.value).toBe('waking')

    active.value = false
    await settle(WAKE_POLL_MS * 3)
    expect(state.value).toBe('idle')
    expect(wake).toHaveBeenCalledTimes(1)
  })

  it('does not ask without a workspace', async () => {
    wake.mockImplementation(() => power(true, 'starting'))
    mountWake(null)
    await settle(WAKE_POLL_MS)
    expect(wake).not.toHaveBeenCalled()
  })

  it('stops asking when the page goes away, and drops the call in flight', async () => {
    let signal: AbortSignal | undefined
    wake.mockImplementationOnce(() => power(true, 'starting')).mockImplementation((_id, options) => {
      signal = options.signal
      return new Promise(() => {})
    })
    const { scope } = mountWake()
    await settle(WAKE_POLL_MS)
    expect(wake).toHaveBeenCalledTimes(2)

    scope.stop()
    expect(signal?.aborted).toBe(true)
    await settle(WAKE_POLL_MS * 3)
    expect(wake).toHaveBeenCalledTimes(2)
  })

  it('puts the banner up at once when another call meets the engine asleep', async () => {
    wake
      .mockImplementationOnce(() => power(true, 'ready'))
      .mockImplementationOnce(() => power(true, 'starting'))
      .mockImplementation(() => power(true, 'ready'))
    const { state } = mountWake()
    await settle()
    expect(state.value).toBe('idle')

    noteStudioResponse(503, { code: 'studio_starting', retry_after: 15 })
    await settle()
    expect(state.value).toBe('waking')
    expect(wake).toHaveBeenCalledTimes(2)

    await settle(WAKE_POLL_MS)
    expect(state.value).toBe('woke')
  })
})
