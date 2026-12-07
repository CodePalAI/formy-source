/**
 * The printed accent is opt-in, and the opt-out path is the one that matters
 * most: every form that already exists is missing the key, and must keep
 * printing exactly what it printed before this feature landed.
 */

import { describe, expect, it } from 'vitest'
import {
  PDF_DEFAULT_ACCENT,
  PDF_DEFAULT_ACCENT_INK,
  darkenToContrast,
  normalizeHex,
  resolvePdfAccent,
  usesBrandAccent,
} from '~/lib/forms/pdf/pdfAccent.js'
import { contrastRatio, relativeLuminance } from '~/lib/forms/readable-text.js'

const branded = (color) => ({ color, pdf_settings: { accent_from_brand: true } })
const paperContrast = (hex) => contrastRatio(relativeLuminance(hex), 1)

describe('normalizeHex', () => {
  it('canonicalises a six-digit hex', () => {
    expect(normalizeHex('#3B82F6')).toBe('#3b82f6')
    expect(normalizeHex('3B82F6')).toBe('#3b82f6')
    expect(normalizeHex('  #3b82f6  ')).toBe('#3b82f6')
  })

  it('expands shorthand', () => {
    expect(normalizeHex('#f00')).toBe('#ff0000')
  })

  it('rejects anything that is not a hex colour', () => {
    for (const value of ['rebeccapurple', 'rgb(1,2,3)', '#12345', '#1234567', '', null, undefined, 42, {}]) {
      expect(normalizeHex(value)).toBeNull()
    }
  })

  it('rejects a value that would break out of a style attribute', () => {
    expect(normalizeHex('red;} body{display:none}')).toBeNull()
    expect(normalizeHex('#fff;--pdf-ink:red')).toBeNull()
  })
})

describe('darkenToContrast', () => {
  it('leaves a colour that already reads on white paper alone', () => {
    // #3b82f6 is ~3.68:1 on white, comfortably over the 3:1 floor.
    expect(darkenToContrast('#3B82F6')).toBe('#3b82f6')
  })

  it('darkens a pale colour until it clears 3:1 on white paper', () => {
    const result = darkenToContrast('#FDE047')
    expect(result).not.toBe('#fde047')
    expect(paperContrast(result)).toBeGreaterThanOrEqual(3)
  })

  it('keeps the hue while dropping lightness', () => {
    // A yellow stays a yellow: red and green stay far ahead of blue.
    const [r, g, b] = [1, 3, 5].map(i => parseInt(darkenToContrast('#FDE047').substring(i, i + 2), 16))
    expect(r).toBeGreaterThan(b)
    expect(g).toBeGreaterThan(b)
  })

  it('handles the extreme of pure white', () => {
    const result = darkenToContrast('#ffffff')
    expect(paperContrast(result)).toBeGreaterThanOrEqual(3)
  })

  it('is deterministic', () => {
    expect(darkenToContrast('#FDE047')).toBe(darkenToContrast('#FDE047'))
  })

  it('returns null for a non-colour', () => {
    expect(darkenToContrast('rebeccapurple')).toBeNull()
  })
})

describe('usesBrandAccent', () => {
  it('is false when the key is absent, which is every pre-existing form', () => {
    expect(usesBrandAccent({ color: '#3B82F6' })).toBe(false)
    expect(usesBrandAccent({ color: '#3B82F6', pdf_settings: {} })).toBe(false)
    expect(usesBrandAccent({ color: '#3B82F6', pdf_settings: null })).toBe(false)
  })

  it('tolerates a PHP empty array round-tripping as a JSON array', () => {
    expect(usesBrandAccent({ color: '#3B82F6', pdf_settings: [] })).toBe(false)
  })

  it('is true only for an explicit boolean opt-in', () => {
    expect(usesBrandAccent({ pdf_settings: { accent_from_brand: true } })).toBe(true)
    expect(usesBrandAccent({ pdf_settings: { accent_from_brand: false } })).toBe(false)
    expect(usesBrandAccent({ pdf_settings: { accent_from_brand: 'true' } })).toBe(false)
  })
})

describe('resolvePdfAccent leaves existing forms untouched', () => {
  const unchanged = { accent: PDF_DEFAULT_ACCENT, accentInk: PDF_DEFAULT_ACCENT_INK, branded: false }

  it('returns the historical constants when the key is absent', () => {
    expect(resolvePdfAccent({ color: '#3B82F6' })).toEqual(unchanged)
  })

  it('returns the historical constants when the key is explicitly false', () => {
    expect(resolvePdfAccent({ color: '#ff0000', pdf_settings: { accent_from_brand: false } })).toEqual(unchanged)
  })

  it('returns the historical constants for a form with no colour at all', () => {
    expect(resolvePdfAccent({})).toEqual(unchanged)
    expect(resolvePdfAccent(null)).toEqual(unchanged)
  })

  it('falls back rather than trusting an unparseable colour', () => {
    expect(resolvePdfAccent(branded('rebeccapurple'))).toEqual(unchanged)
    expect(resolvePdfAccent(branded('red;} body{display:none}'))).toEqual(unchanged)
  })
})

describe('resolvePdfAccent when a form opts in', () => {
  it('uses the brand colour directly when it already reads on paper', () => {
    expect(resolvePdfAccent(branded('#3B82F6'))).toMatchObject({ accent: '#3b82f6', branded: true })
  })

  it('darkens a pale brand colour', () => {
    const { accent, branded: isBranded } = resolvePdfAccent(branded('#FDE047'))
    expect(isBranded).toBe(true)
    expect(paperContrast(accent)).toBeGreaterThanOrEqual(3)
  })

  it('picks dark ink for a mid-tone accent that white would sit badly on', () => {
    // The green measured in readable-text.js: white on it is 2.3:1.
    expect(resolvePdfAccent(branded('#22c55e')).accentInk).toBe('#171717')
  })

  it('picks white ink for a genuinely dark accent', () => {
    expect(resolvePdfAccent(branded('#1e1b4b')).accentInk).toBe(PDF_DEFAULT_ACCENT_INK)
  })

  it('always yields ink that out-contrasts the alternative on its own accent', () => {
    for (const color of ['#3B82F6', '#FDE047', '#22c55e', '#ff0000', '#1e1b4b', '#ffffff']) {
      const { accent, accentInk } = resolvePdfAccent(branded(color))
      const other = accentInk === PDF_DEFAULT_ACCENT_INK ? '#171717' : PDF_DEFAULT_ACCENT_INK
      const chosen = contrastRatio(relativeLuminance(accent), relativeLuminance(accentInk))
      expect(chosen).toBeGreaterThanOrEqual(contrastRatio(relativeLuminance(accent), relativeLuminance(other)))
    }
  })

  it('only ever emits canonical hex, whatever the column holds', () => {
    for (const color of ['#3B82F6', '#f00', 'nonsense', 'red;}x{', '#FDE047']) {
      const { accent, accentInk } = resolvePdfAccent(branded(color))
      expect(accent).toMatch(/^#[0-9a-f]{6}$/)
      expect(accentInk).toMatch(/^#[0-9a-f]{6}$/)
    }
  })
})
