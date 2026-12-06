// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest'
import {
  DEFAULT_PRESENTATION_STYLE,
  LEGACY_STYLE_PREFERENCE_KEYS,
  PRESENTATION_STYLES,
  forgetLegacyStylePreference,
  isPresentationStyle,
} from '~/lib/forms/create-style'

/**
 * Every new form starts as רציף. The sticky preference that used to choose for
 * the author is gone, and what it left in the browser is cleared, never read.
 */
describe('create-style', () => {
  afterEach(() => {
    window.localStorage.clear()
  })

  it('defaults to classic', () => {
    expect(DEFAULT_PRESENTATION_STYLE).toBe('classic')
    expect(PRESENTATION_STYLES).toEqual(['classic', 'focused'])
  })

  it('knows the two styles and nothing else', () => {
    expect(isPresentationStyle('classic')).toBe(true)
    expect(isPresentationStyle('focused')).toBe(true)
    expect(isPresentationStyle('typeform')).toBe(false)
    expect(isPresentationStyle(null)).toBe(false)
  })

  it('clears every key the old preference used', () => {
    for (const key of LEGACY_STYLE_PREFERENCE_KEYS) window.localStorage.setItem(key, 'focused')
    window.localStorage.setItem('formy:ai-mode', 'automatic')

    forgetLegacyStylePreference()

    for (const key of LEGACY_STYLE_PREFERENCE_KEYS) expect(window.localStorage.getItem(key)).toBeNull()
    expect(window.localStorage.getItem('formy:ai-mode')).toBe('automatic')
  })

  it('survives storage that refuses to be touched', () => {
    const original = Object.getOwnPropertyDescriptor(window, 'localStorage')
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      get() { throw new DOMException('blocked', 'SecurityError') },
    })
    try {
      expect(() => forgetLegacyStylePreference()).not.toThrow()
    } finally {
      if (original) Object.defineProperty(window, 'localStorage', original)
    }
  })
})
