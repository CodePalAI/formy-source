import { describe, expect, it } from 'vitest'
import {
  isStandaloneDisplay,
  shouldStartFreshOnReturn,
  STANDALONE_FRESH_START_AFTER_MS,
} from '../../lib/forms/standalone-display.js'
import { detectPhonePlatform } from '../../lib/forms/home-screen-shortcut.js'

const fakeWindow = ({ standalone = undefined, displayMode = false } = {}) => ({
  navigator: { standalone },
  matchMedia: (query: string) => ({ matches: query === '(display-mode: standalone)' && displayMode }),
})

describe('isStandaloneDisplay', () => {
  it('recognises an icon launched on Android or desktop', () => {
    expect(isStandaloneDisplay(fakeWindow({ displayMode: true }))).toBe(true)
  })

  it('recognises an iPhone home-screen web app', () => {
    expect(isStandaloneDisplay(fakeWindow({ standalone: true }))).toBe(true)
  })

  it('is false in a browser tab, on the server, and when matchMedia is missing or throws', () => {
    expect(isStandaloneDisplay(fakeWindow())).toBe(false)
    expect(isStandaloneDisplay(null)).toBe(false)
    expect(isStandaloneDisplay({ navigator: {} })).toBe(false)
    expect(isStandaloneDisplay({ navigator: {}, matchMedia: () => { throw new Error('no') } })).toBe(false)
  })
})

describe('shouldStartFreshOnReturn', () => {
  const away = STANDALONE_FRESH_START_AFTER_MS

  it('opens a fresh form when the app comes back to a sent response after a while', () => {
    expect(shouldStartFreshOnReturn({ standalone: true, submitted: true, awayForMs: away })).toBe(true)
    expect(shouldStartFreshOnReturn({ standalone: true, submitted: true, awayForMs: 24 * 60 * 60 * 1000 })).toBe(true)
  })

  it('keeps the confirmation after a quick look at another app', () => {
    expect(shouldStartFreshOnReturn({ standalone: true, submitted: true, awayForMs: away - 1 })).toBe(false)
  })

  it('never touches a response still being filled in', () => {
    expect(shouldStartFreshOnReturn({ standalone: true, submitted: false, awayForMs: away * 10 })).toBe(false)
  })

  it('leaves a browser tab alone', () => {
    expect(shouldStartFreshOnReturn({ standalone: false, submitted: true, awayForMs: away * 10 })).toBe(false)
  })

  it('ignores an unknown time away', () => {
    expect(shouldStartFreshOnReturn({ standalone: true, submitted: true, awayForMs: Number.NaN })).toBe(false)
  })
})

describe('detectPhonePlatform', () => {
  it.each([
    ['an iPhone', 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1', 5, 'ios'],
    ['an iPad that reports a Mac', 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Safari/605.1.15', 5, 'ios'],
    ['an Android phone', 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0.0.0 Mobile Safari/537.36', 5, 'android'],
    ['a Mac', 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Safari/605.1.15', 0, null],
    ['Windows', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0.0.0 Safari/537.36', 0, null],
    ['an empty user agent', '', 0, null],
  ])('reads %s', (_label, userAgent, maxTouchPoints, expected) => {
    expect(detectPhonePlatform({ userAgent, maxTouchPoints })).toBe(expected)
  })
})
