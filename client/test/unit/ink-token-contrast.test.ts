import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { contrastRatio, relativeLuminance } from '../../lib/forms/readable-text.js'

/**
 * `ink-500` is the tone every piece of secondary text in the app is written in
 * — help lines, meta rows, unselected tabs, counters. It was picked to clear
 * WCAG AA against white and against `ink-50`, and it did. Nobody checked it
 * against `ink-100`, which is what the pill and chip backgrounds use, and there
 * it landed at 4.46:1. axe found it on the bulk-send mode switch at serious
 * impact.
 *
 * The failure is invisible to whoever writes the markup: the class name is the
 * same on both surfaces, and 4.46 against 4.50 is not something an eye
 * adjudicates. So the ratios are asserted from the token file itself, against
 * every background the app actually paints text on.
 */
const tokens = readFileSync(fileURLToPath(new URL('../../css/tokens.css', import.meta.url)), 'utf8')

const token = (name: string) => {
  const match = new RegExp(`--color-${name}:\\s*(#[0-9a-fA-F]{3,6})`).exec(tokens)
  if (!match) throw new Error(`token --color-${name} not found`)
  return match[1]
}

const ratio = (fg: string, bg: string) =>
  contrastRatio(relativeLuminance(fg) as number, relativeLuminance(bg) as number)

/** Every surface colour the app puts readable text directly on top of. */
const SURFACES = ['white', 'ink-50', 'ink-100', 'surface-sunken'] as const
const surfaceHex = (name: string) => (name === 'white' ? '#ffffff' : token(name))

describe('ink tokens carry readable text on every surface they land on', () => {
  it.each(SURFACES)('ink-500 clears WCAG AA on %s', (surface) => {
    expect(ratio(token('ink-500'), surfaceHex(surface))).toBeGreaterThanOrEqual(4.5)
  })

  it.each(SURFACES)('ink-600 clears WCAG AA on %s', (surface) => {
    expect(ratio(token('ink-600'), surfaceHex(surface))).toBeGreaterThanOrEqual(4.5)
  })

  /**
   * ink-400 is deliberately below the line. It is a border and ornament tone,
   * and `scripts/check-text-contrast.mjs` is what keeps text out of it — this
   * asserts the premise that guard rests on, so a future lightening of the
   * scale cannot quietly make the guard pointless.
   */
  it('ink-400 stays a non-text tone', () => {
    expect(ratio(token('ink-400'), '#ffffff')).toBeLessThan(4.5)
  })

  it('the scale still darkens monotonically', () => {
    const steps = ['ink-400', 'ink-500', 'ink-600', 'ink-700', 'ink-800', 'ink-900']
    const luminances = steps.map(name => relativeLuminance(token(name)) as number)
    for (let i = 1; i < luminances.length; i++) {
      expect(luminances[i]).toBeLessThan(luminances[i - 1])
    }
  })
})
