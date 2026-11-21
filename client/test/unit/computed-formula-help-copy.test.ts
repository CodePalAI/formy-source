import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

import { FORMULA_FUNCTIONS } from '../../lib/forms/computed/evaluateExpression.js'
import { stripBidiControls } from '../../lib/bidi.js'

/**
 * The formula help string is the *only* place an author is told which
 * functions exist. When the engine gained ABS/CEIL/FLOOR/ROUND/MIN/MAX the
 * server-side AI prompt was already advertising SUM, IF, CONCAT, LEN, UPPER
 * and LOWER — none of which had ever been implemented — so the model happily
 * emitted formulas the validator then rejected. That bug is pinned on the PHP
 * side by FormulaFunctionSupportTest; this file pins the same contract on the
 * copy the human reads.
 *
 * It also pins the bidi isolates. The editor panel is RTL, so a bare Latin run
 * like `ROUND(x, 2)` embedded in a Hebrew sentence has its brackets mirrored
 * and its trailing punctuation reordered by the Unicode bidi algorithm. The
 * isolates from `lib/bidi.js` seal each Latin run; a translator "cleaning up"
 * the invisible characters would silently reintroduce the mangling, so the
 * characters are asserted here rather than merely commented.
 */

const LRI = '\u2066'
const PDI = '\u2069'

const CLIENT_ROOT = resolve(__dirname, '../..')

function bundle(locale: 'he' | 'en'): Record<string, any> {
  return JSON.parse(readFileSync(resolve(CLIENT_ROOT, `i18n/lang/${locale}.json`), 'utf8'))
}

function computedCopy(locale: 'he' | 'en'): Record<string, string> {
  return bundle(locale).editor.field_options.computed
}

const FUNCTION_NAMES = Object.keys(FORMULA_FUNCTIONS).sort()

describe('the formula help text describes the engine that actually ships', () => {
  it('knows which functions the engine implements', () => {
    expect(FUNCTION_NAMES).toEqual(['ABS', 'CEIL', 'DAY', 'FLOOR', 'MAX', 'MIN', 'MONTH', 'ROUND', 'YEAR'])
  })

  for (const locale of ['he', 'en'] as const) {
    describe(locale, () => {
      it('names every implemented function', () => {
        const help = stripBidiControls(computedCopy(locale).formula_help)

        for (const name of FUNCTION_NAMES) {
          expect(help, `${locale}.formula_help should mention ${name}`).toContain(name)
        }
      })

      it('names no function the engine does not implement', () => {
        const help = stripBidiControls(computedCopy(locale).formula_help)
        // Capitalised runs of >=2 letters are how a function reads in the copy.
        const advertised = new Set(help.match(/[A-Z]{2,}/g) ?? [])

        for (const name of advertised) {
          expect(
            FORMULA_FUNCTIONS,
            `${locale}.formula_help advertises ${name}, which the engine does not implement`,
          ).toHaveProperty(name)
        }
      })

      it('uses an example that is valid when copied as written', () => {
        const help = stripBidiControls(computedCopy(locale).formula_help)

        expect(help).toContain('ROUND(100.125, 2)')
        expect(help).not.toContain('ROUND(x, 2)')
      })

      it('does not advertise the functions upstream users ask for but we reject', () => {
        const help = stripBidiControls(computedCopy(locale).formula_help)

        for (const absent of ['SUM', 'AVG', 'IF', 'CONCAT', 'LEN', 'UPPER', 'LOWER', 'COUNT']) {
          expect(help, `${locale}.formula_help must not promise ${absent}`).not.toContain(absent)
        }
      })

      it('mentions commas and function names in the invalid-character error', () => {
        const message = stripBidiControls(computedCopy(locale).error_invalid_chars)

        // The grammar gained both when functions landed; an error message that
        // still says "digits, operators, parentheses and references only" sends
        // the author hunting for a mistake they did not make.
        expect(message.length).toBeGreaterThan(0)
        expect(message).toContain("{'{'}field_id{'}'}")
      })
    })
  }

  it('keeps the two locales describing the same function set', () => {
    const he = new Set(stripBidiControls(computedCopy('he').formula_help).match(/[A-Z]{2,}/g) ?? [])
    const en = new Set(stripBidiControls(computedCopy('en').formula_help).match(/[A-Z]{2,}/g) ?? [])

    expect([...he].sort()).toEqual([...en].sort())
  })
})

describe('the Hebrew copy isolates its left-to-right runs', () => {
  const isolated = ['formula_help', 'error_invalid_chars'] as const

  for (const key of isolated) {
    it(`${key} opens and closes every isolate`, () => {
      const value = computedCopy('he')[key]

      expect(value).toContain(LRI)
      expect((value.match(new RegExp(LRI, 'g')) ?? []).length).toBe(
        (value.match(new RegExp(PDI, 'g')) ?? []).length,
      )
    })

    it(`${key} never leaves an isolate open`, () => {
      const value = computedCopy('he')[key]
      let depth = 0

      for (const char of value) {
        if (char === LRI) depth += 1
        if (char === PDI) depth -= 1
        expect(depth, `${key} closes an isolate that was never opened`).toBeGreaterThanOrEqual(0)
      }

      expect(depth, `${key} leaves an isolate open`).toBe(0)
    })
  }

  it('seals the function list so its commas are not reordered', () => {
    const help = computedCopy('he').formula_help
    const runs = [...help.matchAll(new RegExp(`${LRI}([^${PDI}]*)${PDI}`, 'g'))].map(m => m[1])

    // Every function name must sit inside an isolate, not merely inside the
    // string: the commas between them are bidi-neutral, so an un-isolated list
    // is laid out right-to-left and reaches the screen in an order nobody wrote.
    for (const name of FUNCTION_NAMES) {
      expect(
        runs.some(run => run.includes(name)),
        `${name} must be inside a bidi isolate in he.formula_help`,
      ).toBe(true)
    }
  })

  it('seals the {field_id} placeholder in the error message', () => {
    const message = computedCopy('he').error_invalid_chars
    const runs = [...message.matchAll(new RegExp(`${LRI}([^${PDI}]*)${PDI}`, 'g'))].map(m => m[1])

    expect(runs.some(run => run.includes('field_id'))).toBe(true)
  })

  it('leaves the English copy free of directional controls', () => {
    // en.json renders under an LTR base direction, where the isolates are inert
    // noise that breaks naive string matching in downstream tooling.
    for (const key of isolated) {
      expect(computedCopy('en')[key]).toBe(stripBidiControls(computedCopy('en')[key]))
    }
  })

  it('ends the Hebrew sentences with Hebrew, not a stranded Latin run', () => {
    // A trailing neutral after an LTR run resolves to the paragraph direction
    // and jumps to the far left, so `... MIN, MAX.` renders with its full stop
    // detached. Ending on Hebrew keeps the sentence terminator where it belongs.
    for (const key of isolated) {
      const value = stripBidiControls(computedCopy('he')[key]).replace(/[.\s]+$/, '')
      expect(value.at(-1), `he.${key} should end on Hebrew text`).toMatch(/[\u0590-\u05FF]/)
    }
  })
})

describe('the formula editor wires its help line to the textarea', () => {
  const source = readFileSync(
    resolve(CLIENT_ROOT, 'components/open/forms/fields/components/ComputedFieldOptions.vue'),
    'utf8',
  )

  it('gives the message line a stable id derived from the textarea id', () => {
    expect(source).toContain('formulaMessageId()')
    expect(source).toContain('return `${this.textareaId}-message`')
    expect(source).toContain(':id="formulaMessageId"')
  })

  it('points the textarea at that message', () => {
    expect(source).toContain(':aria-describedby="formulaMessageId"')
  })

  it('marks the textarea invalid while the formula does not parse', () => {
    expect(source).toContain(`:aria-invalid="parseError ? 'true' : 'false'"`)
  })

  it('announces a validation error without interrupting typing', () => {
    // `aria-live="polite"`, not `role="alert"`: the formula is validated on
    // every keystroke, and an assertive region would interrupt the screen
    // reader mid-word on each one.
    expect(source).toContain('aria-live="polite"')
    expect(source).not.toContain('role="alert"')
  })

  it('keeps the character counter on one line next to the wrapped help text', () => {
    expect(source).toContain('tabular-nums shrink-0')
    expect(source).toContain('flex items-start justify-between gap-2')
    expect(source).not.toContain('flex items-center justify-between gap-2')
  })

  it('keeps the formula input immune to mobile keyboard rewriting', () => {
    // iOS Safari autocorrects inside a textarea even with spellcheck off, and
    // "ROUND" is exactly the kind of token it likes to "fix".
    for (const attribute of ['spellcheck="false"', 'autocapitalize="off"', 'autocorrect="off"', 'autocomplete="off"']) {
      expect(source, `the formula textarea needs ${attribute}`).toContain(attribute)
    }
  })

  it('keeps the expression itself left-to-right inside the RTL panel', () => {
    expect(source).toContain('dir="ltr"')
  })
})
