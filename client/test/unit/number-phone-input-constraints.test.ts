import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

/**
 * The `pattern` a number or phone field puts on its input.
 *
 * The renderer used to emit `pattern="/d*"` for numbers, computed read-outs and
 * plain-text phone fields alike. The browser anchors `pattern`, so that regex
 * means "a slash followed by any number of the letter d" — it matched none of
 * the answers those fields exist to collect, and marked every one of them
 * `:invalid`. It was almost certainly meant to be `\d*`.
 *
 * These assertions run the emitted pattern against real answers rather than
 * only pinning its text, because the bug was that the text looked plausible.
 */

const rendererSource = readFileSync(
  resolve(__dirname, '../../components/open/forms/BlockRenderer.vue'),
  'utf8'
)

/** The browser anchors `pattern` at both ends. */
const anchored = (pattern: string) => new RegExp(`^(?:${pattern})$`, 'u')

const numberPattern = rendererSource.match(/inputProperties\.pattern = '([^']+)'/)?.[1]

describe('number field input constraints', () => {
  it('still declares a pattern', () => {
    expect(numberPattern).toBeDefined()
  })

  it('no longer ships the slash-d typo', () => {
    expect(numberPattern).not.toBe('/d*')
    expect(rendererSource).not.toContain("pattern = '/d*'")
  })

  it.each(['12', '0', '3.5', '-7', '-12.25', '1,5', ''])('accepts %s', (answer) => {
    expect(anchored(numberPattern!).test(answer)).toBe(true)
  })

  it.each(['abc', '12abc', '/d'])('rejects %s', (answer) => {
    expect(anchored(numberPattern!).test(answer)).toBe(false)
  })

  it('hints a numeric keypad on mobile', () => {
    expect(rendererSource).toMatch(/inputmode = 'decimal'/)
  })

  it('passes the authored bounds through to the request', () => {
    // The bounds are enforced server-side; these are what the editor stores.
    expect(rendererSource).toMatch(/parseFloat\(field\.min_value\)/)
    expect(rendererSource).toMatch(/parseFloat\(field\.max_value\)/)
  })
})

describe('plain-text phone field', () => {
  it('constrains nothing, because a phone number is not a bare numeral', () => {
    // `050-123 4567` and `+972 50 1234567` are both answers this field exists
    // to accept, and a digits-only pattern rejected each of them.
    const branch = rendererSource.match(
      /field\.type === 'phone_number' && field\.use_simple_text_input\) \{[\s\S]*?\n {2}\} else if/
    )

    expect(branch).not.toBeNull()
    expect(branch![0]).not.toMatch(/inputProperties\.pattern/)
    expect(branch![0]).toMatch(/inputmode = 'tel'/)
  })
})

describe('computed read-out', () => {
  it('validates nothing, because it may render authored prose around the number', () => {
    const branch = rendererSource.match(
      /field\.type === 'computed' && !isTimeDifferenceField\(field\)\) \{[\s\S]*?\n {2}\} else if/
    )

    expect(branch).not.toBeNull()
    expect(branch![0]).not.toMatch(/inputProperties\.pattern/)
  })
})

describe('payment amount parsing', () => {
  it('survives a field whose amount was never set', () => {
    // `useParseMention` answers `undefined` there, and the chain that follows is
    // all string methods.
    expect(rendererSource).toMatch(/String\(parsedAmount \?\? ''\)/)
  })
})
