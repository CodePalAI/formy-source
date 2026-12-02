import { describe, expect, it } from 'vitest'
import { watchShown } from '../../src/surfaces/side/visibility'

type Listener = () => void

function fakeWindow(options: { width: number; height: number; observer?: boolean }) {
  const listeners = new Set<Listener>()
  let callback: ((entries: { isIntersecting: boolean }[]) => void) | null = null
  const win = {
    innerWidth: options.width,
    innerHeight: options.height,
    document: { documentElement: {} },
    addEventListener: (_: string, fn: Listener) => listeners.add(fn),
    removeEventListener: (_: string, fn: Listener) => listeners.delete(fn),
    IntersectionObserver: options.observer === false ? undefined : class {
      constructor(fn: (entries: { isIntersecting: boolean }[]) => void) { callback = fn }
      observe() {}
      disconnect() { callback = null }
    },
  }
  return {
    win: win as unknown as Parameters<typeof watchShown>[1],
    resize(width: number, height: number) {
      win.innerWidth = width
      win.innerHeight = height
      for (const fn of listeners) fn()
    },
    intersect(isIntersecting: boolean) { callback?.([{ isIntersecting }]) },
  }
}

describe('whether the side panel is on screen', () => {
  it('waits for the frame to be seen: a sized frame that never intersects stays closed', () => {
    const seen: boolean[] = []
    const frame = fakeWindow({ width: 450, height: 844 })
    watchShown((shown) => seen.push(shown), frame.win)
    expect(seen).toEqual([])
    frame.intersect(false)
    expect(seen).toEqual([false])
    frame.intersect(true)
    expect(seen).toEqual([false, true])
  })

  it('needs a size as well as an intersection', () => {
    const seen: boolean[] = []
    const frame = fakeWindow({ width: 0, height: 0 })
    watchShown((shown) => seen.push(shown), frame.win)
    frame.intersect(true)
    frame.resize(450, 844)
    expect(seen).toEqual([false, true])
  })

  it('falls back to the size alone where IntersectionObserver is missing', () => {
    const seen: boolean[] = []
    const frame = fakeWindow({ width: 0, height: 0, observer: false })
    const stop = watchShown((shown) => seen.push(shown), frame.win)
    frame.resize(450, 844)
    stop()
    frame.resize(0, 0)
    expect(seen).toEqual([false, true])
  })
})
