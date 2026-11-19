import { describe, expect, it } from 'vitest'
import {
  bandBoundsOf,
  bandConditions,
  hasUnreachableBand,
  initialBandBounds,
  isBandBlock,
  readScoreBands,
  splitTarget,
  withBandTop,
  withoutBand,
} from '../../lib/forms/computed/scoreBands.js'

const FIELD = 'computed-uuid'

type Bound = { operator: string, value: number }

const block = (id: string, bounds: Bound[], overrides: Record<string, unknown> = {}) => ({
  id,
  type: 'nf-text',
  logic: {
    operatorIdentifier: 'and',
    conditions: {
      operatorIdentifier: 'and',
      children: bounds.map(({ operator, value }) => ({
        identifier: FIELD,
        value: { operator, property_meta: { id: FIELD, type: 'computed' }, value },
      })),
    },
    actions: ['show-block'],
  },
  ...overrides,
})

const ladder = (...spans: Array<[string, number, number]>) => spans.map(([id, from, to]) => ({ id, from, to }))

const spans = (bands: Array<{ id: string, from: number, to: number }>) => (
  bands.map((band) => [band.id, band.from, band.to])
)

describe('isBandBlock', () => {
  it('recognises a text block gated on a range of the computed total', () => {
    expect(isBandBlock(block('b1', [{ operator: 'less_than_or_equal_to', value: 24 }]), FIELD)).toBe(true)
  })

  it('accepts a ladder written by hand with the inclusive comparators', () => {
    expect(isBandBlock(block('b1', [
      { operator: 'greater_than_or_equal_to', value: 25 },
      { operator: 'less_than', value: 37 },
    ]), FIELD)).toBe(true)
  })

  it('ignores a block gated on a different field', () => {
    const foreign = block('b1', [{ operator: 'less_than_or_equal_to', value: 24 }])
    foreign.logic.conditions.children[0].identifier = 'someone-else'

    expect(isBandBlock(foreign, FIELD)).toBe(false)
  })

  it('ignores a block whose visibility also turns on something other than a range', () => {
    const mixed = block('b1', [{ operator: 'less_than_or_equal_to', value: 24 }])
    mixed.logic.conditions.children.push({
      identifier: FIELD,
      value: { operator: 'is_not_empty', property_meta: { id: FIELD, type: 'computed' }, value: null },
    } as never)

    expect(isBandBlock(mixed, FIELD)).toBe(false)
  })

  it('ignores blocks that are not text, are unconditional, or do not show anything', () => {
    expect(isBandBlock(block('b1', [{ operator: 'less_than_or_equal_to', value: 24 }], { type: 'text' }), FIELD)).toBe(false)
    expect(isBandBlock(block('b1', []), FIELD)).toBe(false)
    expect(isBandBlock({ ...block('b1', [{ operator: 'less_than', value: 4 }]), logic: { actions: [] } }, FIELD)).toBe(false)
    expect(isBandBlock(null, FIELD)).toBe(false)
  })
})

describe('bandBoundsOf', () => {
  it('reads each comparator as the bound it expresses', () => {
    expect(bandBoundsOf(block('b', [
      { operator: 'greater_than', value: 24 },
      { operator: 'less_than_or_equal_to', value: 36 },
    ]))).toEqual({ from: 25, to: 36 })

    expect(bandBoundsOf(block('b', [
      { operator: 'greater_than_or_equal_to', value: 25 },
      { operator: 'less_than', value: 37 },
    ]))).toEqual({ from: 25, to: 36 })
  })

  it('leaves an unstated bound open', () => {
    expect(bandBoundsOf(block('b', [{ operator: 'less_than_or_equal_to', value: 24 }]))).toEqual({ from: null, to: 24 })
    expect(bandBoundsOf(block('b', [{ operator: 'greater_than', value: 36 }]))).toEqual({ from: 37, to: null })
  })
})

describe('readScoreBands', () => {
  const properties = [
    { id: 'q1', type: 'select' },
    block('band-c', [{ operator: 'greater_than', value: 36 }]),
    { id: 'unrelated', type: 'nf-text' },
    block('band-a', [{ operator: 'less_than_or_equal_to', value: 24 }]),
    block('band-b', [
      { operator: 'greater_than', value: 24 },
      { operator: 'less_than_or_equal_to', value: 36 },
    ]),
  ]

  it('returns the ladder bottom band first, whatever order the blocks sit in', () => {
    expect(spans(readScoreBands(properties, FIELD, { min: 12, max: 48 }))).toEqual([
      ['band-a', 12, 24],
      ['band-b', 25, 36],
      ['band-c', 37, 48],
    ])
  })

  it('fills the open ends from the reachable range, so both bounds can be shown', () => {
    const bands = readScoreBands(properties, FIELD, { min: 0, max: 100 })
    expect(bands[0].from).toBe(0)
    expect(bands[2].to).toBe(100)
  })

  it('finds nothing on a form with no ladder', () => {
    expect(readScoreBands([{ id: 'q1', type: 'select' }], FIELD, { min: 0, max: 4 })).toEqual([])
    expect(readScoreBands(undefined, FIELD, { min: 0, max: 4 })).toEqual([])
  })
})

describe('bandConditions', () => {
  it('leaves the ends of the ladder open, so no total falls past it', () => {
    const first = bandConditions(FIELD, { from: 12, to: 24, isFirst: true, isLast: false })
    const middle = bandConditions(FIELD, { from: 25, to: 36, isFirst: false, isLast: false })
    const last = bandConditions(FIELD, { from: 37, to: 48, isFirst: false, isLast: true })

    expect(first.map((c) => [c.value.operator, c.value.value])).toEqual([['less_than_or_equal_to', 24]])
    expect(middle.map((c) => [c.value.operator, c.value.value])).toEqual([
      ['greater_than', 24], ['less_than_or_equal_to', 36],
    ])
    expect(last.map((c) => [c.value.operator, c.value.value])).toEqual([['greater_than', 36]])
  })

  it('points every condition at the computed field, so the logic editor resolves it', () => {
    const conditions = bandConditions(FIELD, { from: 25, to: 36, isFirst: false, isLast: false })

    expect(conditions.every((condition) => condition.identifier === FIELD
      && condition.value.property_meta.id === FIELD
      && condition.value.property_meta.type === 'computed')).toBe(true)
  })
})

describe('initialBandBounds', () => {
  it('splits the reachable range into three whole-point bands', () => {
    expect(initialBandBounds({ min: 12, max: 48 })).toEqual([
      { from: 12, to: 24 },
      { from: 25, to: 36 },
      { from: 37, to: 48 },
    ])
  })

  it('gives a narrow range fewer bands rather than one no total can reach', () => {
    expect(initialBandBounds({ min: 1, max: 2 })).toEqual([
      { from: 1, to: 1 },
      { from: 2, to: 2 },
    ])
  })

  it('offers nothing when the range is narrower than a point', () => {
    expect(initialBandBounds({ min: 0, max: 0.5 })).toEqual([])
    expect(initialBandBounds({ min: 3, max: 3 })).toEqual([])
  })

  it('leaves no gap and no overlap between the bands it produces', () => {
    for (let max = 2; max <= 60; max += 1) {
      const bounds = initialBandBounds({ min: 1, max })
      expect(bounds[0].from).toBe(1)
      expect(bounds[bounds.length - 1].to).toBe(max)
      bounds.slice(1).forEach((band, index) => {
        expect(band.from).toBe(bounds[index].to + 1)
      })
    }
  })
})

describe('splitTarget', () => {
  it('carves a new band out of the widest one', () => {
    expect(splitTarget(ladder(['a', 1, 4], ['b', 5, 20], ['c', 21, 24]))).toEqual({ index: 1, cut: 12 })
  })

  it('has nothing to split once every point has its own band', () => {
    expect(splitTarget(ladder(['a', 1, 1], ['b', 2, 2], ['c', 3, 3]))).toBeNull()
    expect(splitTarget([])).toBeNull()
  })
})

describe('withBandTop', () => {
  const bands = ladder(['a', 12, 24], ['b', 25, 36], ['c', 37, 48])

  it('moves the band above along with the bound, leaving no gap', () => {
    expect(spans(withBandTop(bands, 0, 20, { min: 12, max: 48 }))).toEqual([
      ['a', 12, 20], ['b', 21, 36], ['c', 37, 48],
    ])
  })

  it('clamps a bound typed past the band above rather than swallowing it', () => {
    expect(spans(withBandTop(bands, 0, 999, { min: 12, max: 48 }))).toEqual([
      ['a', 12, 35], ['b', 36, 36], ['c', 37, 48],
    ])
  })

  it('clamps a bound typed below the band itself', () => {
    expect(spans(withBandTop(bands, 1, 0, { min: 12, max: 48 }))).toEqual([
      ['a', 12, 24], ['b', 25, 25], ['c', 26, 48],
    ])
  })

  it('refuses to move the top of the last band, which the range decides', () => {
    expect(withBandTop(bands, 2, 40, { min: 12, max: 48 })).toBe(bands)
  })
})

describe('withoutBand', () => {
  const bands = ladder(['a', 12, 24], ['b', 25, 36], ['c', 37, 48])

  it('hands a removed band down to the one below it', () => {
    expect(spans(withoutBand(bands, 1))).toEqual([['a', 12, 36], ['c', 37, 48]])
  })

  it('hands the bottom band up, since there is nothing below it', () => {
    expect(spans(withoutBand(bands, 0))).toEqual([['b', 12, 36], ['c', 37, 48]])
  })

  it('extends the new top band to the ceiling', () => {
    expect(spans(withoutBand(bands, 2))).toEqual([['a', 12, 24], ['b', 25, 48]])
  })

  it('keeps the last band standing, since a ladder of none is a deleted feature', () => {
    const single = ladder(['a', 12, 48])
    expect(withoutBand(single, 0)).toBe(single)
  })
})

describe('the ladder invariant', () => {
  const covers = (bands: Array<{ from: number, to: number }>, min: number, max: number) => {
    expect(bands[0].from).toBe(min)
    expect(bands[bands.length - 1].to).toBe(max)
    bands.slice(1).forEach((band, index) => {
      expect(band.from).toBe(bands[index].to + 1)
      expect(band.from).toBeLessThanOrEqual(band.to)
    })
  }

  it('survives any sequence of splits, moves and removals without a gap or an overlap', () => {
    const range = { min: 12, max: 48 }
    let bands = initialBandBounds(range).map((band, index) => ({ id: `b${index}`, ...band }))

    for (let step = 0; step < 40; step += 1) {
      const target = splitTarget(bands)
      if (target) {
        const { index, cut } = target
        bands = [
          ...bands.slice(0, index + 1),
          { id: `s${step}`, from: cut + 1, to: bands[index].to },
          ...bands.slice(index + 1),
        ]
        bands = withBandTop(bands, index, cut, range)
        covers(bands, range.min, range.max)
      }

      bands = withBandTop(bands, step % Math.max(1, bands.length - 1), 12 + (step * 3) % 36, range)
      covers(bands, range.min, range.max)

      if (bands.length > 2 && step % 3 === 0) {
        bands = withoutBand(bands, step % bands.length)
        covers(bands, range.min, range.max)
      }
    }

    expect(hasUnreachableBand(bands, range)).toBe(false)
  })
})

describe('hasUnreachableBand', () => {
  it('stays quiet on a ladder that matches the range', () => {
    expect(hasUnreachableBand(ladder(['a', 12, 24], ['b', 25, 48]), { min: 12, max: 48 })).toBe(false)
  })

  it('flags a band left stranded after the questions were re-scored', () => {
    expect(hasUnreachableBand(ladder(['a', 12, 24], ['b', 25, 48]), { min: 0, max: 20 })).toBe(true)
  })
})
