import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  CHILD_AGE_BANDS,
  CHILD_POINT_ROWS,
  CREDIT_POINTS_SOURCES,
  CREDIT_POINTS_YEAR,
  CREDIT_POINT_ANNUAL_VALUE,
  CREDIT_POINT_MONTHLY_VALUE,
  RESIDENT_POINTS,
  WORKED_CASES,
  clampChildCount,
  creditPoints,
  formatPoints,
  formatShekels,
} from '../../lib/tools/tax-credit-points.js'
import { getYmylPage } from '../../data/seo/ymyl-sources.js'

const component = readFileSync(
  new URL('../../components/tools/TaxCreditPointsCalculator.vue', import.meta.url),
  'utf8',
)
const page = readFileSync(
  new URL('../../pages/tools/tax-credit-points-calculator.vue', import.meta.url),
  'utf8',
)

// The Tax Authority's table "סיכום נקודות זיכוי ילדים לשנים 2026-2024" in the
// guide "מדריך הטבות במס להורים עם ילדים קטנים" (updated 11.05.2026, read
// 2026-11-05), typed here cell by cell. The 18 row 2 cell is "--" in the
// source, which the calculator counts as no points.
const OFFICIAL_TABLE: Array<[string, string, number]> = [
  ['row1', 'born', 2.5],
  ['row1', 'age1to2', 4.5],
  ['row1', 'age3', 3.5],
  ['row1', 'age4to5', 2.5],
  ['row1', 'age6to17', 2],
  ['row1', 'age18', 0.5],
  ['row2', 'born', 2.5],
  ['row2', 'age1to2', 4.5],
  ['row2', 'age3', 3.5],
  ['row2', 'age4to5', 2.5],
  ['row2', 'age6to17', 1],
  ['row2', 'age18', 0],
  ['row3', 'born', 5],
  ['row3', 'age1to2', 9],
  ['row3', 'age3', 7],
  ['row3', 'age4to5', 5],
  ['row3', 'age6to17', 3],
  ['row3', 'age18', 0.5],
]

describe('tax credit points (/tools/tax-credit-points-calculator)', () => {
  it('values a point at 242 a month in 2026, as the Tax Authority booklet does', () => {
    expect(CREDIT_POINTS_YEAR).toBe(2026)
    expect(CREDIT_POINT_MONTHLY_VALUE).toBe(242)
    expect(CREDIT_POINT_ANNUAL_VALUE).toBe(2904)
    expect(CREDIT_POINTS_SOURCES.readOn).toBe('2026-11-05')
    expect(CREDIT_POINTS_SOURCES.childrenTableUpdated).toBe('2026-05-11')
  })

  it('gives a resident 2.25 points and a woman 2.75, with no children', () => {
    expect(RESIDENT_POINTS).toEqual({ man: 2.25, woman: 2.75 })

    const man = creditPoints({ gender: 'man', row: 'row2', children: {} })
    expect(man.total).toBe(2.25)
    expect(man.monthlyValue).toBe(544.5)
    expect(man.annualValue).toBe(6534)
    expect(man.extra).toBeNull()

    const woman = creditPoints({ gender: 'woman', row: 'row1', children: {} })
    expect(woman.total).toBe(2.75)
    expect(woman.monthlyValue).toBe(665.5)
    expect(woman.annualValue).toBe(7986)
  })

  it('has the six age bands of Form 101, in order', () => {
    expect(CHILD_AGE_BANDS.map(band => band.key)).toEqual(['born', 'age1to2', 'age3', 'age4to5', 'age6to17', 'age18'])
  })

  it.each(OFFICIAL_TABLE)('counts %s, %s as %s points a child', (row, band, points) => {
    expect(CHILD_POINT_ROWS[row].points[band]).toBe(points)

    // A man in row 2 starts from 2.25; everyone else here from 2.75. Row 3
    // adds its extra point whenever there is a child.
    const gender = row === 'row2' ? 'man' : 'woman'
    const base = gender === 'man' ? 2.25 : 2.75
    const extra = row === 'row3' ? 1 : 0
    const result = creditPoints({ gender, row, children: { [band]: 1 } })
    expect(result.childPoints).toBe(points)
    expect(result.total).toBe(base + points + extra)
  })

  it('names the Form 101 part ח items of each row', () => {
    expect(CHILD_POINT_ROWS.row1.form101Items).toEqual([7])
    expect(CHILD_POINT_ROWS.row2.form101Items).toEqual([8])
    expect(CHILD_POINT_ROWS.row3.form101Items).toEqual([7, 8])
  })

  it('multiplies by the number of children in a band', () => {
    const result = creditPoints({ gender: 'woman', row: 'row1', children: { age6to17: 3, born: 1 } })
    expect(result.childPoints).toBe(3 * 2 + 2.5)
    expect(result.childCount).toBe(4)
    expect(result.childLines.map(line => [line.key, line.count, line.points])).toEqual([
      ['born', 1, 2.5],
      ['age6to17', 3, 6],
    ])
  })

  it('adds the extra point only where the table allows it, and never more than one', () => {
    const children = { age4to5: 1 }

    const separatedRow1 = creditPoints({ gender: 'woman', row: 'row1', children, separated: true })
    expect(separatedRow1.extra).toMatchObject({ form101Item: 6, points: 1 })
    expect(separatedRow1.total).toBe(2.75 + 2.5 + 1)

    const upkeepRow2 = creditPoints({ gender: 'man', row: 'row2', children, sharesUpkeep: true })
    expect(upkeepRow2.extra).toMatchObject({ form101Item: 10, points: 1 })
    expect(upkeepRow2.total).toBe(2.25 + 2.5 + 1)

    const onlyParent = creditPoints({ gender: 'man', row: 'row3', children, separated: true, sharesUpkeep: true })
    expect(onlyParent.extra).toMatchObject({ form101Item: 9, points: 1 })
    expect(onlyParent.total).toBe(2.25 + 5 + 1)

    // A flag that belongs to another row changes nothing.
    expect(creditPoints({ gender: 'woman', row: 'row1', children, sharesUpkeep: true }).extra).toBeNull()
    expect(creditPoints({ gender: 'man', row: 'row2', children, separated: true }).extra).toBeNull()

    // No children, no extra point.
    expect(creditPoints({ gender: 'woman', row: 'row3', children: {} }).extra).toBeNull()
    expect(creditPoints({ gender: 'woman', row: 'row1', children: {}, separated: true }).total).toBe(2.75)
  })

  it('reads bad input as no children and falls back to row 1', () => {
    expect(clampChildCount(-2)).toBe(0)
    expect(clampChildCount('')).toBe(0)
    expect(clampChildCount('abc')).toBe(0)
    expect(clampChildCount(2.9)).toBe(2)
    expect(clampChildCount(500)).toBe(20)
    expect(creditPoints({ gender: 'woman', row: 'nope', children: { age3: 1 } }).row).toBe('row1')
  })

  it('works out the three examples on the page by hand', () => {
    // Typed here again, not read from WORKED_CASES, so that a change to the
    // module's examples fails until someone works them out again.
    const byHand: Record<string, [number, number, number]> = {
      'married-mother': [9.25, 2238.5, 26862],
      'married-father': [7.75, 1875.5, 22506],
      'only-parent-mother': [12.75, 3085.5, 37026],
    }
    expect(WORKED_CASES.map(example => example.id)).toEqual(Object.keys(byHand))
    for (const example of WORKED_CASES) {
      const result = creditPoints(example.input)
      const [total, monthlyValue, annualValue] = byHand[example.id]
      expect(result.total).toBe(total)
      expect(result.monthlyValue).toBe(monthlyValue)
      expect(result.annualValue).toBe(annualValue)
      expect(example.expected).toEqual({ total, monthlyValue, annualValue })
      // The sum the page prints adds up to the total.
      expect(example.sum.split('+').reduce((sum, part) => sum + Number(part.trim()), 0)).toBe(total)
    }
  })

  it('prints shekels and points the same way on the server and in the browser', () => {
    expect(formatShekels(2238.5)).toBe('2,238.50')
    expect(formatShekels(26862)).toBe('26,862')
    expect(formatShekels(242)).toBe('242')
    expect(formatShekels(0)).toBe('0')
    expect(formatPoints(7.25)).toBe('7.25')
    expect(formatPoints(9)).toBe('9')
  })

  it('keeps the widget on the shared module and free of rounded figures', () => {
    expect(component).toContain("from '~/lib/tools/tax-credit-points.js'")
    expect(component).toContain('id="tax-credit-points-calculator"')
    expect(component).not.toMatch(/כ-\s*\d|כ-₪/)
    expect(component).not.toContain('Intl.')
    expect(component).not.toContain('new Date')
  })

  it('links every source of its registry entry, and only official ones', () => {
    const keys = ['childrenTable', 'booklet', 'form101', 'ordinance', 'rightsBooklet'] as const
    for (const key of keys) expect(page, key).toContain(`CREDIT_POINTS_SOURCES.${key}`)

    const entry = getYmylPage('/tools/tax-credit-points-calculator')
    expect(entry?.status).toBe('checked')
    expect(entry?.checkedOn).toBe(CREDIT_POINTS_SOURCES.readOn)
    expect(entry?.sources.map((source: { url: string }) => source.url).sort())
      .toEqual(keys.map(key => CREDIT_POINTS_SOURCES[key]).sort())
    for (const source of entry?.sources ?? []) expect(source.readOn).toBe(CREDIT_POINTS_SOURCES.readOn)

    expect(page).not.toMatch(/כ-\s*\d|כ-₪/)
    expect(page).not.toContain('המדריך המלא')
  })
})
