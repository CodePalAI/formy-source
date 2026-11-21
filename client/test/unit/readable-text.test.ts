import { describe, expect, it } from 'vitest'
import { accentSurface, contrastRatio, filledControlTheme, readableTextOn, relativeLuminance } from '../../lib/forms/readable-text.js'

/**
 * A Formy owner picks one brand colour and it lands under text on the submit
 * button and the success page. Which text colour is readable on it is settled
 * by WCAG 1.4.3, not by taste — and it is not answered by "is this colour light
 * or dark", which is what three separate copies of this calculation used to ask
 * with three different thresholds (0.45, 0.45, 0.55).
 */
const ratioFor = (bg: string, fg: string) =>
  contrastRatio(relativeLuminance(bg) as number, relativeLuminance(fg) as number)

const pick = (bg: string) => readableTextOn(bg, { light: 'text-white', dark: 'text-neutral-900' })

describe('readableTextOn', () => {
  /**
   * The colour that produced the production violation. Luminance 0.415, which
   * every previous threshold called "dark enough for white text".
   */
  it('picks dark text on the green that failed on a live form', () => {
    expect(pick('#22c55e')).toBe('text-neutral-900')
    expect(ratioFor('#22c55e', '#ffffff')).toBeLessThan(3)
    expect(ratioFor('#22c55e', '#171717')).toBeGreaterThan(4.5)
  })

  it.each([
    ['#ffffff', 'text-neutral-900'],
    ['#f5f5f5', 'text-neutral-900'],
    ['#facc15', 'text-neutral-900'],
    ['#22d3ee', 'text-neutral-900'],
    ['#000000', 'text-white'],
    ['#1e1b4b', 'text-white'],
    ['#2563eb', 'text-white'],
    ['#7c3aed', 'text-white'],
  ])('picks the higher-contrast option on %s', (background, expected) => {
    expect(pick(background)).toBe(expected)
  })

  /**
   * The property that matters, stated directly: whichever colour it returns
   * must be the one with more contrast. Swept across the whole hue circle at
   * several lightnesses, which is the space brand colours actually occupy.
   */
  it('never returns the lower-contrast option', () => {
    const toHex = (n: number) => n.toString(16).padStart(2, '0')
    for (let r = 0; r <= 255; r += 17) {
      for (let g = 0; g <= 255; g += 17) {
        for (let b = 0; b <= 255; b += 17) {
          const bg = `#${toHex(r)}${toHex(g)}${toHex(b)}`
          const chosen = pick(bg) === 'text-white' ? '#ffffff' : '#171717'
          const other = chosen === '#ffffff' ? '#171717' : '#ffffff'
          expect(ratioFor(bg, chosen)).toBeGreaterThanOrEqual(ratioFor(bg, other))
        }
      }
    }
  })

  /**
   * White-on-colour is only ever readable on genuinely dark backgrounds, and
   * the old thresholds let it through far above that line. This pins the
   * consequence rather than the number.
   */
  it('reaches AA on every colour where one of the two can', () => {
    const toHex = (n: number) => n.toString(16).padStart(2, '0')
    let unreachable = 0
    for (let r = 0; r <= 255; r += 17) {
      for (let g = 0; g <= 255; g += 17) {
        for (let b = 0; b <= 255; b += 17) {
          const bg = `#${toHex(r)}${toHex(g)}${toHex(b)}`
          const best = Math.max(ratioFor(bg, '#ffffff'), ratioFor(bg, '#171717'))
          if (best < 4.5) { unreachable++; continue }
          const chosen = pick(bg) === 'text-white' ? '#ffffff' : '#171717'
          expect(ratioFor(bg, chosen)).toBeGreaterThanOrEqual(4.5)
        }
      }
    }
    // A thin band of mid-tones cannot reach 4.5:1 against either extreme; that
    // is a property of the colour, not of this function.
    expect(unreachable).toBeLessThan(300)
  })

  it('accepts short hex and a missing hash', () => {
    expect(pick('#fff')).toBe('text-neutral-900')
    expect(pick('22c55e')).toBe('text-neutral-900')
  })

  it('falls back when the colour is unusable', () => {
    for (const value of [null, undefined, '', 'rebeccapurple', 'rgb(1,2,3)', 42]) {
      expect(readableTextOn(value as never, { light: 'L', dark: 'D', fallback: 'F' })).toBe('F')
    }
  })
})

describe('relativeLuminance', () => {
  it('anchors at the ends of the range', () => {
    expect(relativeLuminance('#000000')).toBe(0)
    expect(relativeLuminance('#ffffff')).toBe(1)
  })

  it('returns null for anything that is not a hex colour', () => {
    expect(relativeLuminance('nope')).toBeNull()
    expect(relativeLuminance(undefined as never)).toBeNull()
  })
})

/**
 * `readableTextOn` answers "what reads on this background". For a *filled
 * button* that is the wrong question: the background is ours to move. On the
 * default brand blue `#3B82F6` the honest answer is near-black (4.97:1 versus
 * 3.67:1 for white) and the result looks broken — a bright blue pill with
 * charcoal text. `accentSurface` deepens the fill instead, so the classic
 * white-on-brand button is both readable and recognisably the owner's colour.
 */
describe('accentSurface', () => {
  const ratio = (bg: string) =>
    contrastRatio(relativeLuminance(bg) as number, relativeLuminance('#ffffff') as number)

  it.each([
    ['#3B82F6'], // default brand blue — the colour that started this
    ['#22c55e'], // green: the colour readableTextOn correctly sends to dark text
    ['#14b8a6'], // teal
    ['#06b6d4'], // cyan-600
    ['#ec4899'], // pink
    ['#ef4444'], // red
    ['#f97316'], // orange
    ['#8b5cf6'], // violet
  ])('deepens %s until white clears AA', (color) => {
    const { background, prefersLightLabel } = accentSurface(color)
    expect(prefersLightLabel).toBe(true)
    expect(ratio(background)).toBeGreaterThanOrEqual(4.5)
  })

  /**
   * Near-neon colours would have to stop being themselves to carry white text.
   * The lightness budget refuses, and the caller falls back to dark text —
   * which on these reads at 9:1 or better, so nothing is lost by giving up.
   */
  it.each([
    ['#22d3ee'], // cyan-400
    ['#facc15'], // yellow
    ['#a3e635'], // lime
  ])('leaves %s alone rather than darken it past recognition', (color) => {
    const { background, prefersLightLabel } = accentSurface(color)
    expect(prefersLightLabel).toBe(false)
    expect(background.toLowerCase()).toBe(color.toLowerCase())
    expect(readableTextOn(color, { light: 'text-white', dark: 'text-neutral-900' }))
      .toBe('text-neutral-900')
  })

  /**
   * The contract that actually matters, across the whole cube: whichever label
   * the helper ends up asking for is readable on the surface it hands back.
   */
  it('never returns a surface its own label cannot read', () => {
    const hex = (n: number) => n.toString(16).padStart(2, '0')
    for (let r = 0; r <= 255; r += 17) {
      for (let g = 0; g <= 255; g += 17) {
        for (let b = 0; b <= 255; b += 17) {
          const color = `#${hex(r)}${hex(g)}${hex(b)}`
          const { background, prefersLightLabel } = accentSurface(color)
          if (prefersLightLabel) {
            expect(ratio(background)).toBeGreaterThanOrEqual(4.5)
          } else {
            // Gave up: the fill is untouched and the caller uses readableTextOn.
            expect(background.toLowerCase()).toBe(color.toLowerCase())
          }
        }
      }
    }
  })

  it('keeps the hue — the button is still the owner\'s colour', () => {
    // Blue stays blue: the blue channel stays dominant and red stays lowest.
    const { background } = accentSurface('#3B82F6')
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(background.slice(i, i + 2), 16))
    expect(b).toBeGreaterThan(g)
    expect(g).toBeGreaterThan(r)
  })

  it('returns the lightest colour that works, not the darkest', () => {
    // One step lighter must fail, or we darkened further than we needed to.
    const { background } = accentSurface('#3B82F6')
    expect(ratio(background)).toBeLessThan(5.6)
  })

  it('leaves a colour alone when white already reads on it', () => {
    expect(accentSurface('#1e1b4b').background.toLowerCase()).toBe('#1e1b4b')
  })

  /**
   * White cannot be deepened into a white-text surface without ceasing to be
   * white, so it gives up and lets the caller fall back to dark text.
   */
  it('gives up rather than repaint a colour beyond recognition', () => {
    const { background, prefersLightLabel } = accentSurface('#ffffff')
    expect(prefersLightLabel).toBe(false)
    expect(background.toLowerCase()).toBe('#ffffff')
  })
})

describe('filledControlTheme', () => {
  it('overrides --color-form so hover and focus follow the deepened fill', () => {
    const { style, textClass, background } = filledControlTheme('#3B82F6')
    expect(textClass).toBe('text-white')
    expect(style).toEqual({ '--color-form': background })
    expect(background.toLowerCase()).not.toBe('#3b82f6')
  })

  it('leaves the fill untouched when it falls back to dark text', () => {
    const { style, textClass } = filledControlTheme('#ffffff')
    expect(textClass).toBe('text-neutral-900')
    expect(style).toBeUndefined()
  })

  it('never strands a button without a label colour', () => {
    for (const value of [null, undefined, '', 'rebeccapurple', 42]) {
      const { style, textClass } = filledControlTheme(value as never)
      expect(textClass).toBe('text-white')
      expect(style).toBeUndefined()
    }
  })
})
