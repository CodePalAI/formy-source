import { describe, expect, it } from 'vitest'
import {
  COMPUTED_MODE_NUMBER,
  COMPUTED_MODE_TIME_DIFFERENCE,
  DEFAULT_COMPUTED_MODE,
  NEGATIVE_BEHAVIOR_OVERNIGHT,
  REFERENCE_SCALE_CLOCK,
  REFERENCE_SCALE_INSTANT,
  buildTimeDifferenceFormula,
  computeTimeDifferenceSeconds,
  dateAnswerToEpochSeconds,
  dateFieldScale,
  defaultTimeDifferenceConfig,
  firstPairableDateFields,
  isClockOnlyPair,
  isTimeDifferenceField,
  parseTimeDifferenceFormula,
  MAX_COMPUTED_FIELDS,
  MAX_FORMULA_LENGTH,
  resolveComputedDisplay,
  resolveComputedDisplayStyle,
  resolveLiveComputedValues,
  resolveTimeDifferenceEndpoints,
  selectableDateFields,
  timeOnlyAnswerToSeconds,
} from '../../lib/forms/computed/timeDifference.js'

const ENTRANCE = 'entrance-id'
const LEAVING = 'leaving-id'

const timeField = (overrides: Record<string, unknown> = {}) => ({
  id: 'computed-id',
  type: 'computed',
  mode: COMPUTED_MODE_TIME_DIFFERENCE,
  from_field: ENTRANCE,
  to_field: LEAVING,
  ...overrides,
})

describe('isTimeDifferenceField', () => {
  it('requires both the computed type and the explicit mode', () => {
    expect(isTimeDifferenceField(timeField())).toBe(true)
    expect(isTimeDifferenceField({ type: 'computed', mode: COMPUTED_MODE_NUMBER })).toBe(false)
    // A pre-existing computed field carries no `mode`; it must keep its
    // number-mode behaviour rather than silently becoming a duration.
    expect(isTimeDifferenceField({ type: 'computed', formula: '{a} - {b}' })).toBe(false)
    expect(isTimeDifferenceField(null)).toBe(false)
  })
})

describe('buildTimeDifferenceFormula', () => {
  it('reads "how long between from and to", so the arithmetic is to minus from', () => {
    expect(buildTimeDifferenceFormula(ENTRANCE, LEAVING)).toBe(`{${LEAVING}} - {${ENTRANCE}}`)
  })

  it('produces nothing until both endpoints are chosen', () => {
    expect(buildTimeDifferenceFormula(ENTRANCE, null)).toBe('')
    expect(buildTimeDifferenceFormula(null, LEAVING)).toBe('')
  })

  it('round-trips through the parser', () => {
    const formula = buildTimeDifferenceFormula(ENTRANCE, LEAVING)
    expect(parseTimeDifferenceFormula(formula)).toEqual({ fromField: ENTRANCE, toField: LEAVING })
  })

  it('refuses to parse a formula that is not a plain two-field subtraction', () => {
    expect(parseTimeDifferenceFormula('{a} + {b}')).toBeNull()
    expect(parseTimeDifferenceFormula('{a} - {b} - {c}')).toBeNull()
    expect(parseTimeDifferenceFormula('')).toBeNull()
  })
})

describe('resolveTimeDifferenceEndpoints', () => {
  it('prefers the explicit keys', () => {
    expect(resolveTimeDifferenceEndpoints(timeField({ formula: '{x} - {y}' })))
      .toEqual({ fromField: ENTRANCE, toField: LEAVING })
  })

  it('recovers endpoints from the formula when the explicit keys are missing', () => {
    const recovered = resolveTimeDifferenceEndpoints({
      type: 'computed',
      mode: COMPUTED_MODE_TIME_DIFFERENCE,
      formula: `{${LEAVING}} - {${ENTRANCE}}`,
    })

    expect(recovered).toEqual({ fromField: ENTRANCE, toField: LEAVING })
  })
})

describe('selectableDateFields', () => {
  it('offers only date fields that carry an id', () => {
    const properties = [
      { id: ENTRANCE, type: 'date' },
      { id: LEAVING, type: 'date' },
      { id: 'text-id', type: 'text' },
      { type: 'date' },
    ]

    expect(selectableDateFields(properties).map((property) => property.id))
      .toEqual([ENTRANCE, LEAVING])
    expect(selectableDateFields(undefined)).toEqual([])
  })

  // The entrance/exit pair a duration is built for is naturally authored as
  // two "hours only" fields — the date is the same day and never asked for.
  it('offers hours-only date fields, which pair with each other', () => {
    const properties = [
      { id: ENTRANCE, type: 'date', time_only: true },
      { id: LEAVING, type: 'date', time_only: true },
    ]

    expect(selectableDateFields(properties).map((property) => property.id))
      .toEqual([ENTRANCE, LEAVING])
  })
})

describe('dateFieldScale', () => {
  it('separates an hours-only field from a dated one, and ignores non-dates', () => {
    expect(dateFieldScale({ type: 'date' })).toBe(REFERENCE_SCALE_INSTANT)
    expect(dateFieldScale({ type: 'date', time_only: false })).toBe(REFERENCE_SCALE_INSTANT)
    expect(dateFieldScale({ type: 'date', time_only: true })).toBe(REFERENCE_SCALE_CLOCK)
    expect(dateFieldScale({ type: 'number' })).toBeNull()
    expect(dateFieldScale(null)).toBeNull()
  })
})

describe('timeOnlyAnswerToSeconds', () => {
  it('reads the bare 24h clock an hours-only field stores as seconds since midnight', () => {
    expect(timeOnlyAnswerToSeconds('00:00')).toBe(0)
    expect(timeOnlyAnswerToSeconds('09:00')).toBe(32400)
    expect(timeOnlyAnswerToSeconds('9:05')).toBe(32700)
    expect(timeOnlyAnswerToSeconds('23:59')).toBe(86340)
    expect(timeOnlyAnswerToSeconds('09:00:30')).toBe(32430)
  })

  // A time_only field on a form that already had dated answers reads as empty
  // everywhere else; the duration must agree rather than invent a value.
  it('refuses anything that is not a bare clock time', () => {
    expect(timeOnlyAnswerToSeconds('2026-07-30T09:00:00+03:00')).toBeNull()
    expect(timeOnlyAnswerToSeconds('2026-07-30 09:00')).toBeNull()
    expect(timeOnlyAnswerToSeconds('24:00')).toBeNull()
    expect(timeOnlyAnswerToSeconds('09:60')).toBeNull()
    expect(timeOnlyAnswerToSeconds('')).toBeNull()
    expect(timeOnlyAnswerToSeconds(null)).toBeNull()
  })
})

describe('dateAnswerToEpochSeconds', () => {
  it('parses the offset-qualified instant the date picker emits', () => {
    expect(dateAnswerToEpochSeconds('1970-01-01T02:00:00+02:00')).toBe(0)
  })

  it('resolves two endpoints across a DST-style offset change to real elapsed time', () => {
    // Same wall clock, different offsets: one real hour apart, not two.
    const from = dateAnswerToEpochSeconds('2026-03-27T02:30:00+02:00')
    const to = dateAnswerToEpochSeconds('2026-03-27T04:30:00+03:00')
    expect((to as number) - (from as number)) .toBe(3600)
  })

  it('uses the start of a date-range answer', () => {
    expect(dateAnswerToEpochSeconds(['1970-01-01T00:01:00+00:00', '1980-01-01T00:00:00+00:00'])).toBe(60)
  })

  it('returns null rather than NaN for anything unparseable', () => {
    expect(dateAnswerToEpochSeconds(null)).toBeNull()
    expect(dateAnswerToEpochSeconds('')).toBeNull()
    expect(dateAnswerToEpochSeconds('not a date')).toBeNull()
  })

  // The server's `strtotime` reads an offset-less value in config('app.timezone'),
  // which is UTC. V8 agrees for a bare date but reads a space-separated
  // datetime as *local* time, so the two silently disagree by the machine's
  // offset unless it is pinned.
  it('reads an offset-less value as UTC, matching the server', () => {
    expect(dateAnswerToEpochSeconds('1970-01-01')).toBe(0)
    expect(dateAnswerToEpochSeconds('1970-01-01 00:01')).toBe(60)
    expect(dateAnswerToEpochSeconds('1970-01-01 00:01:30')).toBe(90)
    expect(dateAnswerToEpochSeconds('1970-01-01T00:01:30')).toBe(90)
  })

  // The server reads a numeric answer as epoch seconds; treating it as
  // milliseconds put the live read-out five decades off.
  it('reads a numeric answer as epoch seconds, matching the server', () => {
    expect(dateAnswerToEpochSeconds(1_700_000_000)).toBe(1_700_000_000)
  })
})

describe('computeTimeDifferenceSeconds', () => {
  const formData = {
    [ENTRANCE]: '2026-07-30T09:00:00+03:00',
    [LEAVING]: '2026-07-30T12:30:00+03:00',
  }

  it('computes the customer scenario', () => {
    expect(computeTimeDifferenceSeconds(timeField(), formData)).toBe(12600)
  })

  it('is negative when the endpoints are filled in reverse', () => {
    const reversed = timeField({ from_field: LEAVING, to_field: ENTRANCE })
    expect(computeTimeDifferenceSeconds(reversed, formData)).toBe(-12600)
  })

  it('yields null — not 0 — while either endpoint is unanswered', () => {
    expect(computeTimeDifferenceSeconds(timeField(), { [ENTRANCE]: formData[ENTRANCE] })).toBeNull()
    expect(computeTimeDifferenceSeconds(timeField(), {})).toBeNull()
  })

  it('ignores fields that are not in time-difference mode', () => {
    const numberField = timeField({ mode: COMPUTED_MODE_NUMBER })
    expect(computeTimeDifferenceSeconds(numberField, formData)).toBeNull()
  })

  describe('hours-only endpoints', () => {
    const clockScales = { [ENTRANCE]: REFERENCE_SCALE_CLOCK, [LEAVING]: REFERENCE_SCALE_CLOCK }

    it('subtracts two clock times', () => {
      const answers = { [ENTRANCE]: '09:00', [LEAVING]: '17:30' }
      expect(computeTimeDifferenceSeconds(timeField(), answers, clockScales)).toBe(30600)
    })

    // Without a date there is nothing to carry the crossing, so the raw value
    // is negative; `overnight` is what reads it back as eight hours.
    it('is negative for a shift that runs past midnight', () => {
      const answers = { [ENTRANCE]: '22:00', [LEAVING]: '06:00' }
      expect(computeTimeDifferenceSeconds(timeField(), answers, clockScales)).toBe(-57600)
    })

    it('refuses to subtract a clock time from a dated one', () => {
      const mixed = {
        [ENTRANCE]: REFERENCE_SCALE_CLOCK,
        [LEAVING]: REFERENCE_SCALE_INSTANT,
      }
      const answers = { [ENTRANCE]: '09:00', [LEAVING]: '2026-07-30T12:30:00+03:00' }

      expect(computeTimeDifferenceSeconds(timeField(), answers, mixed)).toBeNull()
    })
  })
})

describe('isClockOnlyPair', () => {
  const properties = [
    { id: ENTRANCE, type: 'date', time_only: true },
    { id: LEAVING, type: 'date', time_only: true },
    { id: 'dated-id', type: 'date' },
  ]

  it('is true only when both endpoints are hours-only', () => {
    expect(isClockOnlyPair(timeField(), properties)).toBe(true)
    expect(isClockOnlyPair(timeField({ to_field: 'dated-id' }), properties)).toBe(false)
    expect(isClockOnlyPair(timeField({ to_field: 'deleted-id' }), properties)).toBe(false)
    expect(isClockOnlyPair(timeField(), [])).toBe(false)
  })
})

/**
 * Seeds the endpoints when an author first switches a field into
 * time-difference mode. Taking the first two date fields on the form would
 * pre-select an hours-only field against a dated one, which can never compute.
 */
describe('firstPairableDateFields', () => {
  const ids = (pair) => pair?.map((property) => property.id) ?? null

  it('takes the first two date fields when they share a scale', () => {
    expect(ids(firstPairableDateFields([
      { id: 'a', type: 'date' },
      { id: 'b', type: 'date' },
      { id: 'c', type: 'date' },
    ]))).toEqual(['a', 'b'])
  })

  it('skips past a field that has no partner on its scale', () => {
    expect(ids(firstPairableDateFields([
      { id: 'clock', type: 'date', time_only: true },
      { id: 'dated-one', type: 'date' },
      { id: 'dated-two', type: 'date' },
    ]))).toEqual(['dated-one', 'dated-two'])
  })

  // Whichever pair comes first on the form wins, rather than one scale always
  // outranking the other — the author's ordering is the only signal available.
  it('follows form order rather than preferring a scale', () => {
    expect(ids(firstPairableDateFields([
      { id: 'clock-one', type: 'date', time_only: true },
      { id: 'dated-one', type: 'date' },
      { id: 'clock-two', type: 'date', time_only: true },
      { id: 'dated-two', type: 'date' },
    ]))).toEqual(['clock-one', 'clock-two'])
  })

  it('ignores non-date fields between the pair', () => {
    expect(ids(firstPairableDateFields([
      { id: 'clock-one', type: 'date', time_only: true },
      { id: 'note', type: 'text' },
      { id: 'clock-two', type: 'date', time_only: true },
    ]))).toEqual(['clock-one', 'clock-two'])
  })

  it('returns null when no two date fields can be subtracted', () => {
    expect(firstPairableDateFields([
      { id: 'clock', type: 'date', time_only: true },
      { id: 'dated', type: 'date' },
    ])).toBeNull()
    expect(firstPairableDateFields([{ id: 'only', type: 'date' }])).toBeNull()
    expect(firstPairableDateFields([])).toBeNull()
  })
})

describe('resolveLiveComputedValues', () => {
  it('returns a value per resolvable field, keyed by field id', () => {
    const form = {
      properties: [
        { id: ENTRANCE, type: 'date' },
        { id: LEAVING, type: 'date' },
        timeField(),
        timeField({ id: 'unresolvable', to_field: 'missing-id' }),
        { id: 'plain', type: 'computed', mode: COMPUTED_MODE_NUMBER, formula: '1 + 1' },
      ],
    }

    const values = resolveLiveComputedValues(form, {
      [ENTRANCE]: '2026-07-30T09:00:00+03:00',
      [LEAVING]: '2026-07-30T12:30:00+03:00',
    })

    // An unresolvable field is absent rather than present-and-zero, so it can
    // never mask a value the server already wrote.
    expect(values).toEqual({ 'computed-id': 12600, plain: 2 })
  })

  it('tolerates a form with no properties', () => {
    expect(resolveLiveComputedValues(null, {})).toEqual({})
    expect(resolveLiveComputedValues({}, {})).toEqual({})
  })

  // The server has no time-difference special case: it evaluates the generated
  // `{to} - {from}` like any other formula. Both paths must agree, or the live
  // read-out and the stored value diverge for the same answers.
  it('resolves a time-difference field identically through its formula and its endpoints', () => {
    const answers = {
      [ENTRANCE]: '2026-07-30T09:00:00+03:00',
      [LEAVING]: '2026-07-30T12:30:00+03:00',
    }
    const dateProperties = [
      { id: ENTRANCE, type: 'date' },
      { id: LEAVING, type: 'date' },
    ]

    const viaFormula = resolveLiveComputedValues({
      properties: [...dateProperties, timeField({ formula: `{${LEAVING}} - {${ENTRANCE}}` })],
    }, answers)

    const viaEndpoints = resolveLiveComputedValues({
      properties: [...dateProperties, timeField()],
    }, answers)

    expect(viaFormula).toEqual({ 'computed-id': 12600 })
    expect(viaEndpoints).toEqual(viaFormula)
  })

  // The wrap belongs where the value is stored, not only where it is rendered:
  // logic conditions, payment amounts and dependent formulas read the number,
  // never the sentence. Leaving it at −16h would silently break "show the
  // overtime question when the stay exceeds 6h" for exactly these shifts.
  describe('overnight wrapping', () => {
    const clockProperties = [
      { id: ENTRANCE, type: 'date', time_only: true },
      { id: LEAVING, type: 'date', time_only: true },
    ]
    const pastMidnight = { [ENTRANCE]: '22:00', [LEAVING]: '06:00' }

    const overnight = (extra: Record<string, unknown>[] = []) => ({
      properties: [
        ...clockProperties,
        timeField({
          formula: `{${LEAVING}} - {${ENTRANCE}}`,
          negative_behavior: NEGATIVE_BEHAVIOR_OVERNIGHT,
        }),
        ...extra,
      ],
    })

    it('stores the wrapped duration rather than the raw reversal', () => {
      expect(resolveLiveComputedValues(overnight(), pastMidnight)).toEqual({ 'computed-id': 28800 })
    })

    it('wraps the endpoint fallback the same way as the formula path', () => {
      const viaEndpoints = resolveLiveComputedValues({
        properties: [
          ...clockProperties,
          timeField({ negative_behavior: NEGATIVE_BEHAVIOR_OVERNIGHT }),
        ],
      }, pastMidnight)

      expect(viaEndpoints).toEqual({ 'computed-id': 28800 })
    })

    it('hands the wrapped duration to a formula that references it', () => {
      const form = overnight([
        { id: 'price', type: 'computed', mode: COMPUTED_MODE_NUMBER, formula: '{computed-id} / 3600 * 50' },
      ])

      expect(resolveLiveComputedValues(form, pastMidnight)).toEqual({
        'computed-id': 28800,
        price: 400,
      })
    })

    it('leaves a reversal alone when the author did not opt in', () => {
      const form = {
        properties: [...clockProperties, timeField({ formula: `{${LEAVING}} - {${ENTRANCE}}` })],
      }

      expect(resolveLiveComputedValues(form, pastMidnight)).toEqual({ 'computed-id': -57600 })
    })

    it('leaves a positive duration untouched, so the wrap cannot compound', () => {
      expect(resolveLiveComputedValues(overnight(), { [ENTRANCE]: '09:00', [LEAVING]: '17:30' }))
        .toEqual({ 'computed-id': 30600 })
    })

    // Switching a field back to "Number" hides the negative-behavior select
    // without clearing it, and the endpoint keys survive too. A numeric
    // formula must not quietly gain a day because of an option the author can
    // no longer see.
    it('ignores a leftover overnight behavior on a number-mode field', () => {
      const form = {
        properties: [
          ...clockProperties,
          { id: 'price', type: 'number' },
          { id: 'discount', type: 'number' },
          {
            id: 'total',
            type: 'computed',
            mode: COMPUTED_MODE_NUMBER,
            formula: '{price} - {discount}',
            from_field: ENTRANCE,
            to_field: LEAVING,
            negative_behavior: NEGATIVE_BEHAVIOR_OVERNIGHT,
          },
        ],
      }

      expect(resolveLiveComputedValues(form, { price: 100, discount: 3700 }))
        .toEqual({ total: -3600 })
    })

    // A computed field carrying no `mode` at all is a pre-existing number one.
    it('ignores a leftover overnight behavior on a field with no mode', () => {
      const form = {
        properties: [
          { id: 'price', type: 'number' },
          { id: 'discount', type: 'number' },
          {
            id: 'total',
            type: 'computed',
            formula: '{price} - {discount}',
            negative_behavior: NEGATIVE_BEHAVIOR_OVERNIGHT,
          },
        ],
      }

      expect(resolveLiveComputedValues(form, { price: 100, discount: 3700 }))
        .toEqual({ total: -3600 })
    })
  })

  describe('number mode', () => {
    const numberForm = (formula: string, extra: Record<string, unknown>[] = []) => ({
      properties: [
        { id: 'qty', type: 'number' },
        { id: 'price', type: 'number' },
        { id: 'total', type: 'computed', mode: COMPUTED_MODE_NUMBER, formula },
        ...extra,
      ],
    })

    it('resolves a formula from the answers given so far', () => {
      expect(resolveLiveComputedValues(numberForm('{qty} * {price}'), { qty: 3, price: 12.5 }))
        .toEqual({ total: 37.5 })
    })

    it('coerces string answers, because a text input yields strings', () => {
      expect(resolveLiveComputedValues(numberForm('{qty} + {price}'), { qty: '3', price: '4' }))
        .toEqual({ total: 7 })
    })

    // The whole formula blanks rather than reading the blank as zero: showing
    // "12" for `{qty} * {price}` before a price is entered presents a wrong
    // total as a correct one.
    it('omits the field entirely while any reference is unanswered', () => {
      expect(resolveLiveComputedValues(numberForm('{qty} * {price}'), { qty: 3 })).toEqual({})
      expect(resolveLiveComputedValues(numberForm('{qty} * {price}'), {})).toEqual({})
    })

    it('omits a field whose reference matches no property', () => {
      expect(resolveLiveComputedValues(numberForm('{qty} + {typo}'), { qty: 3 })).toEqual({})
    })

    it('omits a field with no formula yet', () => {
      expect(resolveLiveComputedValues(numberForm(''), { qty: 3 })).toEqual({})
      expect(resolveLiveComputedValues(numberForm('   '), { qty: 3 })).toEqual({})
    })

    it('omits a formula that cannot evaluate rather than guessing', () => {
      expect(resolveLiveComputedValues(numberForm('{qty} +'), { qty: 3 })).toEqual({})
      expect(resolveLiveComputedValues(numberForm('{qty} / 0'), { qty: 3 })).toEqual({})
    })

    it('chains one computed field into another', () => {
      const form = {
        properties: [
          { id: 'qty', type: 'number' },
          { id: 'subtotal', type: 'computed', mode: COMPUTED_MODE_NUMBER, formula: '{qty} * 100' },
          { id: 'total', type: 'computed', mode: COMPUTED_MODE_NUMBER, formula: '{subtotal} * 1.17' },
        ],
      }

      expect(resolveLiveComputedValues(form, { qty: 2 })).toEqual({ subtotal: 200, total: 234 })
    })

    it('refuses a self reference', () => {
      expect(resolveLiveComputedValues(numberForm('{total} + 1'), {})).toEqual({})
    })

    it('refuses a cycle instead of recursing forever', () => {
      const form = {
        properties: [
          { id: 'a', type: 'computed', mode: COMPUTED_MODE_NUMBER, formula: '{b} + 1' },
          { id: 'b', type: 'computed', mode: COMPUTED_MODE_NUMBER, formula: '{a} + 1' },
        ],
      }

      expect(resolveLiveComputedValues(form, {})).toEqual({})
    })

    it('refuses a formula longer than the server accepts', () => {
      const longFormula = `{qty} + ${'1 + '.repeat(300)}1`
      expect(longFormula.length).toBeGreaterThan(MAX_FORMULA_LENGTH)
      expect(resolveLiveComputedValues(numberForm(longFormula), { qty: 1 })).toEqual({})
    })

    it('refuses a form with more computed fields than the server evaluates', () => {
      const properties = Array.from({ length: MAX_COMPUTED_FIELDS + 1 }, (_, index) => ({
        id: `computed-${index}`,
        type: 'computed',
        mode: COMPUTED_MODE_NUMBER,
        formula: '1 + 1',
      }))

      expect(resolveLiveComputedValues({ properties }, {})).toEqual({})
    })

    it('reads a date reference as epoch seconds, like the server', () => {
      const form = {
        properties: [
          { id: 'start', type: 'date' },
          { id: 'shift', type: 'computed', mode: COMPUTED_MODE_NUMBER, formula: '{start} / 3600' },
        ],
      }

      const values = resolveLiveComputedValues(form, { start: '2026-07-30T09:00:00+03:00' })
      expect(values.shift).toBeCloseTo(Date.parse('2026-07-30T09:00:00+03:00') / 1000 / 3600, 6)
    })

    it('reads an hours-only reference as seconds since midnight, like the server', () => {
      const form = {
        properties: [
          { id: 'start', type: 'date', time_only: true },
          { id: 'shift', type: 'computed', mode: COMPUTED_MODE_NUMBER, formula: '{start} / 3600' },
        ],
      }

      expect(resolveLiveComputedValues(form, { start: '09:00' })).toEqual({ shift: 9 })
    })
  })

  describe('hours-only fields', () => {
    const clockForm = (extra: Record<string, unknown> = {}) => ({
      properties: [
        { id: ENTRANCE, type: 'date', time_only: true },
        { id: LEAVING, type: 'date', time_only: true },
        timeField({ formula: `{${LEAVING}} - {${ENTRANCE}}`, ...extra }),
      ],
    })

    it('computes a duration between two hours-only fields', () => {
      expect(resolveLiveComputedValues(clockForm(), { [ENTRANCE]: '09:00', [LEAVING]: '17:30' }))
        .toEqual({ 'computed-id': 30600 })
    })

    it('resolves identically through the formula and through the endpoints', () => {
      const answers = { [ENTRANCE]: '09:00', [LEAVING]: '17:30' }
      const viaEndpoints = resolveLiveComputedValues({
        properties: [
          { id: ENTRANCE, type: 'date', time_only: true },
          { id: LEAVING, type: 'date', time_only: true },
          timeField(),
        ],
      }, answers)

      expect(viaEndpoints).toEqual(resolveLiveComputedValues(clockForm(), answers))
    })

    // Flipping "hours only" on a field that is already an endpoint is a single
    // click, and epoch seconds minus seconds-since-midnight reads as roughly
    // fifty years. It has to fail closed rather than store that.
    it('blanks a formula that mixes an hours-only field with a dated one', () => {
      const form = {
        properties: [
          { id: ENTRANCE, type: 'date', time_only: true },
          { id: LEAVING, type: 'date' },
          timeField({ formula: `{${LEAVING}} - {${ENTRANCE}}` }),
        ],
      }

      expect(resolveLiveComputedValues(form, {
        [ENTRANCE]: '09:00',
        [LEAVING]: '2026-07-30T17:30:00+03:00',
      })).toEqual({})
    })

    it('blanks the field while an hours-only answer is still a legacy dated one', () => {
      expect(resolveLiveComputedValues(clockForm(), {
        [ENTRANCE]: '2026-07-30T09:00:00+03:00',
        [LEAVING]: '17:30',
      })).toEqual({})
    })
  })
})

/**
 * `overnight` exists because two hours-only endpoints carry no date: a 22:00 →
 * 06:00 shift stores −16h, and only the author knows whether that is a
 * midnight crossing or a typo.
 *
 * The rendered strings are pinned in `test/fixtures/computed-parity.json` so
 * the server renders them identically; what is asserted here is the flag every
 * caller reads to decide whether the value is an error state.
 */
describe('resolveComputedDisplay overnight behavior', () => {
  const overnightField = (overrides: Record<string, unknown> = {}) => timeField({
    negative_behavior: NEGATIVE_BEHAVIOR_OVERNIGHT,
    negative_text: 'שעת היציאה מוקדמת משעת הכניסה',
    output_format: 'hours_minutes',
    duration_style: 'long',
    ...overrides,
  })

  it('stops reporting a wrapped duration as negative, because it no longer is one', () => {
    const display = resolveComputedDisplay(overnightField(), -57600, { locale: 'en' })
    expect(display.text).toBe('8 hours')
    expect(display.isNegative).toBe(false)
  })

  // Two clock times are always less than a day apart, so a bigger shortfall
  // came from dated endpoints the option was never offered for.
  it('falls back to the explanation rather than wrapping a multi-day shortfall', () => {
    const display = resolveComputedDisplay(overnightField(), -90000, { locale: 'en' })
    expect(display.text).toBe('שעת היציאה מוקדמת משעת הכניסה')
    expect(display.isNegative).toBe(true)
  })
})

describe('defaultTimeDifferenceConfig', () => {
  it('defaults the negative case to an explanation, not a negative number', () => {
    const config = defaultTimeDifferenceConfig('he')
    expect(config.negative_behavior).toBe('text')
    expect(config.negative_text).toMatch(/[\u0590-\u05ff]/)
  })

  it('authors the negative copy in the form language', () => {
    expect(defaultTimeDifferenceConfig('en').negative_text).not.toMatch(/[\u0590-\u05ff]/)
  })

  it('seeds the mode so the field is recognised as a duration', () => {
    expect(defaultTimeDifferenceConfig('he').mode).toBe(COMPUTED_MODE_TIME_DIFFERENCE)
  })
})

/**
 * The renderer and the authoring panel must agree on what an unset
 * `display_style` means, or the selector shows one thing and the form renders
 * another. Both read this single resolver.
 */
describe('resolveComputedDisplayStyle', () => {
  it('reads a legacy computed field as the locked input it has always rendered as', () => {
    expect(resolveComputedDisplayStyle({ type: 'computed' })).toBe('input')
    expect(resolveComputedDisplayStyle({ type: 'computed', mode: COMPUTED_MODE_NUMBER })).toBe('input')
  })

  it('defaults a duration to the borderless read-out', () => {
    expect(resolveComputedDisplayStyle({
      type: 'computed',
      mode: COMPUTED_MODE_TIME_DIFFERENCE,
    })).toBe('text')
  })

  it('honours an explicit choice and ignores an unknown one', () => {
    expect(resolveComputedDisplayStyle({ type: 'computed', display_style: 'text' })).toBe('text')
    expect(resolveComputedDisplayStyle({
      type: 'computed',
      mode: COMPUTED_MODE_TIME_DIFFERENCE,
      display_style: 'input',
    })).toBe('input')
    expect(resolveComputedDisplayStyle({ type: 'computed', display_style: 'banner' })).toBe('input')
  })

  // A computed field authored before the guided builder carries no `mode`, and
  // every surface already treats it as a raw formula.
  it('reads a missing mode as the numeric formula the engine already ran', () => {
    expect(DEFAULT_COMPUTED_MODE).toBe(COMPUTED_MODE_NUMBER)
    expect(isTimeDifferenceField({ type: 'computed', formula: '{a} - {b}' })).toBe(false)
  })
})
