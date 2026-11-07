import { afterEach, describe, expect, it, vi } from 'vitest'

class FakeAudioContext {
  state = 'suspended'
  currentTime = 0
  destination = {}
  // A plain method, not vi.fn(): a spy subscribes to the promises it returns,
  // which would mark this rejection handled and hide the bug.
  resume() {
    return Promise.reject(new DOMException('Failed to start the audio device', 'InvalidStateError'))
  }

  createOscillator() {
    return { type: '', frequency: { value: 0 }, connect: vi.fn(), start: vi.fn(), stop: vi.fn() }
  }

  createGain() {
    return { gain: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() }, connect: vi.fn() }
  }
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.resetModules()
})

describe('activity alert sounds', () => {
  it('does not leave a rejected resume unhandled when the browser will not start the audio device', async () => {
    // iOS Chrome refused the audio session on /admin/users (FORMY-PHP-3X).
    vi.stubGlobal('AudioContext', FakeAudioContext)
    const unhandled = vi.fn()
    process.on('unhandledRejection', unhandled)
    try {
      const { playActivityCue } = await import('../../lib/backoffice/activity-sounds.js')
      expect(playActivityCue('user_registered')).toBe(true)
      await new Promise(resolve => setTimeout(resolve, 0))
      expect(unhandled).not.toHaveBeenCalled()
    } finally {
      process.off('unhandledRejection', unhandled)
    }
  })
})
