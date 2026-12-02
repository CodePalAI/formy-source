import { describe, expect, it } from 'vitest'
import {
  CALCULATION_AVERAGE,
  CALCULATION_DIFFERENCE,
  CALCULATION_PRODUCT,
  CALCULATION_SUM,
  buildFormula,
  isBuildableFormula,
  maxOperands,
  parseFormulaPlan,
} from '../../lib/forms/computed/formulaBuilder.js'

const id = (n: number) => `f${n}0000000-0000-4000-8000-00000000000${n}`

describe('parseFormulaPlan', () => {
  it('reads a lone reference as a one-operand sum', () => {
    expect(parseFormulaPlan(`{${id(1)}}`)).toEqual({
      kind: CALCULATION_SUM,
      operands: [id(1)],
    })
  })

  it('reads an addition chain as a sum', () => {
    expect(parseFormulaPlan(`{${id(1)}} + {${id(2)}} + {${id(3)}}`)).toEqual({
      kind: CALCULATION_SUM,
      operands: [id(1), id(2), id(3)],
    })
  })

  it('reads a two-term subtraction as a difference', () => {
    expect(parseFormulaPlan(`{${id(1)}} - {${id(2)}}`)).toEqual({
      kind: CALCULATION_DIFFERENCE,
      operands: [id(1), id(2)],
    })
  })

  it('reads a multiplication chain as a product', () => {
    expect(parseFormulaPlan(`{${id(1)}} * {${id(2)}}`)).toEqual({
      kind: CALCULATION_PRODUCT,
      operands: [id(1), id(2)],
    })
  })

  it('reads a parenthesised sum over its own term count as an average', () => {
    expect(parseFormulaPlan(`({${id(1)}} + {${id(2)}}) / 2`)).toEqual({
      kind: CALCULATION_AVERAGE,
      operands: [id(1), id(2)],
    })
  })

  it('tolerates the whitespace an author is likely to type', () => {
    expect(parseFormulaPlan(`  {${id(1)}}+{${id(2)}}\n `)).toEqual({
      kind: CALCULATION_SUM,
      operands: [id(1), id(2)],
    })
  })

  it('reads the twelve-question score total a quiz produces', () => {
    const operands = Array.from({ length: 12 }, (_, index) => `q${index}`)
    const formula = operands.map((operand) => `{${operand}}`).join(' + ')

    expect(parseFormulaPlan(formula)).toEqual({ kind: CALCULATION_SUM, operands })
  })
})

describe('parseFormulaPlan, on formulas the builder must not claim to understand', () => {
  const unbuildable: Array<[string, string]> = [
    ['mixed operators, where writing order is not evaluation order', `{${id(1)}} + {${id(2)}} * 2`],
    ['a literal operand', `{${id(1)}} + 5`],
    ['a divisor that does not match the term count', `({${id(1)}} + {${id(2)}}) / 3`],
    ['a division that is not an average', `{${id(1)}} / {${id(2)}}`],
    ['a subtraction chain longer than two terms', `{${id(1)}} - {${id(2)}} - {${id(3)}}`],
    ['grouping the builder did not create', `({${id(1)}} + {${id(2)}}) * {${id(3)}}`],
    ['an empty formula', '   '],
    ['a non-string formula', null as unknown as string],
  ]

  for (const [name, formula] of unbuildable) {
    it(`falls through to custom for ${name}`, () => {
      expect(parseFormulaPlan(formula)).toBeNull()
      expect(isBuildableFormula(formula)).toBe(false)
    })
  }
})

describe('buildFormula', () => {
  it('renders each kind the way the parser reads it back', () => {
    const cases: Array<[string, string[], string]> = [
      [CALCULATION_SUM, [id(1), id(2)], `{${id(1)}} + {${id(2)}}`],
      [CALCULATION_DIFFERENCE, [id(1), id(2)], `{${id(1)}} - {${id(2)}}`],
      [CALCULATION_PRODUCT, [id(1), id(2)], `{${id(1)}} * {${id(2)}}`],
      [CALCULATION_AVERAGE, [id(1), id(2), id(3)], `({${id(1)}} + {${id(2)}} + {${id(3)}}) / 3`],
    ]

    for (const [kind, operands, expected] of cases) {
      expect(buildFormula(kind, operands)).toBe(expected)
      expect(parseFormulaPlan(expected)).toEqual({ kind, operands })
    }
  })

  it('keeps a difference to the two operands it can express', () => {
    expect(buildFormula(CALCULATION_DIFFERENCE, [id(1), id(2), id(3)])).toBe(
      `{${id(1)}} - {${id(2)}}`,
    )
  })

  it('collapses every kind to the bare value on a single operand', () => {
    for (const kind of [CALCULATION_SUM, CALCULATION_DIFFERENCE, CALCULATION_AVERAGE, CALCULATION_PRODUCT]) {
      expect(buildFormula(kind, [id(1)])).toBe(`{${id(1)}}`)
    }
  })

  it('produces an empty formula rather than a broken one when there is nothing to build from', () => {
    expect(buildFormula(CALCULATION_SUM, [])).toBe('')
    expect(buildFormula(CALCULATION_SUM, undefined as unknown as string[])).toBe('')
    expect(buildFormula(CALCULATION_SUM, ['', null as unknown as string])).toBe('')
  })

  it('round-trips a plan through the formula and back for any operand count', () => {
    for (let count = 2; count <= 30; count += 1) {
      const operands = Array.from({ length: count }, (_, index) => `q${index}`)
      for (const kind of [CALCULATION_SUM, CALCULATION_AVERAGE, CALCULATION_PRODUCT]) {
        expect(parseFormulaPlan(buildFormula(kind, operands))).toEqual({ kind, operands })
      }
    }
  })
})

describe('maxOperands', () => {
  it('caps a difference at the two terms it renders', () => {
    expect(maxOperands(CALCULATION_DIFFERENCE)).toBe(2)
  })

  it('leaves the chainable kinds uncapped', () => {
    for (const kind of [CALCULATION_SUM, CALCULATION_AVERAGE, CALCULATION_PRODUCT]) {
      expect(maxOperands(kind)).toBe(Infinity)
    }
  })
})
