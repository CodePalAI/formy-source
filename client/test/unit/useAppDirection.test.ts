import { describe, it, expect } from 'vitest'
import { resolveAppLanguage, resolveBackIcon, resolveForwardIcon, resolveIsRtl } from '../../composables/useAppDirection.js'

describe('resolveIsRtl', () => {
  it('returns RTL for RTL locales and regional variants', () => {
    expect(resolveIsRtl('he', 'ltr')).toBe(true)
    expect(resolveIsRtl('he-IL', 'ltr')).toBe(true)
    expect(resolveIsRtl('ar_SA', 'ltr')).toBe(true)
    expect(resolveIsRtl('fa', 'ltr')).toBe(true)
    expect(resolveIsRtl('ur', 'ltr')).toBe(true)
  })

  it('returns LTR for LTR locales', () => {
    for (const locale of ['en', 'fr', 'de', 'es', 'pt-BR', 'ja', 'zh']) {
      expect(resolveIsRtl(locale, 'rtl'), `${locale} should be LTR`).toBe(false)
    }
  })

  it('uses the configured direction only when locale is absent', () => {
    expect(resolveIsRtl('', 'rtl')).toBe(true)
    expect(resolveIsRtl(null, 'ltr')).toBe(false)
    expect(resolveIsRtl(undefined, undefined)).toBe(false)
  })
})

describe('resolveAppLanguage', () => {
  it('expands Hebrew to the Israeli regional tag', () => {
    expect(resolveAppLanguage('he')).toBe('he-IL')
    expect(resolveAppLanguage('HE')).toBe('he-IL')
  })

  it('defaults to Hebrew when no locale is set', () => {
    for (const empty of ['', null, undefined]) {
      expect(resolveAppLanguage(empty)).toBe('he-IL')
    }
  })

  it('passes other locales through, normalising the separator', () => {
    expect(resolveAppLanguage('en')).toBe('en')
    expect(resolveAppLanguage('pt_BR')).toBe('pt-BR')
    expect(resolveAppLanguage('he-IL')).toBe('he-IL')
  })
})

describe('navigation arrows', () => {
  it.each([
    { direction: 'RTL', isRtl: true, back: 'right', forward: 'left' },
    { direction: 'LTR', isRtl: false, back: 'left', forward: 'right' },
  ])('points leading back and trailing forward arrows outward in $direction', ({ isRtl, back, forward }) => {
    expect(resolveBackIcon(isRtl)).toBe(`i-heroicons-arrow-${back}`)
    expect(resolveForwardIcon(isRtl)).toBe(`i-heroicons-arrow-${forward}`)
  })
})
