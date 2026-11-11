import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import {
  createPrefillTracker,
  formPrefillSignature,
  isEmptyPrefillValue,
  isSamePrefillValue,
  prefillSignature,
  resolvePrefillValue,
} from '../../lib/forms/prefill.js'

const makeTracker = (properties, data = {}) => {
  const values = { ...data }
  const tracker = createPrefillTracker({
    getProperties: () => properties,
    getValue: id => values[id],
    setValue: (id, value) => { values[id] = value },
    normalizeValue: (field, value) => {
      if (!['select', 'multi_select'].includes(field.type)) return value
      const options = field[field.type]?.options ?? []
      const toName = optionId => options.find(option => option.id === optionId)?.name ?? optionId
      return Array.isArray(value) ? value.map(toName) : toName(value)
    },
  })
  return { tracker, values }
}

describe('resolvePrefillValue', () => {
  it('returns today for date fields with prefill_today', () => {
    const value = resolvePrefillValue({ id: 'a', type: 'date', prefill_today: true })
    expect(typeof value).toBe('string')
    expect(new Date(value).toDateString()).toBe(new Date().toDateString())
  })

  it('clones matrix prefills so the config is never mutated by the form', () => {
    const prefill = { row: 'col' }
    const value = resolvePrefillValue({ id: 'a', type: 'matrix', prefill })
    expect(value).toEqual(prefill)
    expect(value).not.toBe(prefill)
  })

  it('treats empty prefills as "no prefill"', () => {
    expect(resolvePrefillValue({ id: 'a', type: 'text', prefill: null })).toBeUndefined()
    expect(resolvePrefillValue({ id: 'a', type: 'text', prefill: '' })).toBeUndefined()
    expect(resolvePrefillValue({ id: 'a', type: 'date' })).toBeUndefined()
    expect(resolvePrefillValue(null)).toBeUndefined()
  })

  it('returns the configured prefill for regular fields', () => {
    expect(resolvePrefillValue({ id: 'a', type: 'text', prefill: 'hi' })).toBe('hi')
  })
})

describe('prefillSignature', () => {
  it('changes when the prefill configuration changes', () => {
    const off = prefillSignature({ id: 'a', type: 'date', prefill_today: false })
    const on = prefillSignature({ id: 'a', type: 'date', prefill_today: true })
    expect(off).not.toBe(on)
  })

  it('is stable across unrelated edits', () => {
    const before = prefillSignature({ id: 'a', type: 'date', prefill_today: true, name: 'Date' })
    const after = prefillSignature({ id: 'a', type: 'date', prefill_today: true, name: 'Renamed' })
    expect(before).toBe(after)
  })

  it('summarises a whole form and reacts to any field change', () => {
    const properties = [
      { id: 'a', type: 'date', prefill_today: false },
      { id: 'b', type: 'text', prefill: 'x' },
    ]
    const before = formPrefillSignature({ properties })
    properties[0].prefill_today = true
    expect(formPrefillSignature({ properties })).not.toBe(before)
    expect(formPrefillSignature(null)).toBe('')
  })
})

describe('isSamePrefillValue', () => {
  it('compares primitives and plain structures', () => {
    expect(isSamePrefillValue('a', 'a')).toBe(true)
    expect(isSamePrefillValue({ a: 1 }, { a: 1 })).toBe(true)
    expect(isSamePrefillValue({ a: 1 }, { a: 2 })).toBe(false)
    expect(isSamePrefillValue(null, null)).toBe(true)
    expect(isSamePrefillValue(null, 'a')).toBe(false)
  })
})

describe('isEmptyPrefillValue', () => {
  it('treats blanks and empty containers as empty', () => {
    expect(isEmptyPrefillValue(null)).toBe(true)
    expect(isEmptyPrefillValue(undefined)).toBe(true)
    expect(isEmptyPrefillValue('')).toBe(true)
    expect(isEmptyPrefillValue([])).toBe(true)
    expect(isEmptyPrefillValue({})).toBe(true)
  })

  it('treats real values as filled, including falsy scalars', () => {
    expect(isEmptyPrefillValue(0)).toBe(false)
    expect(isEmptyPrefillValue(false)).toBe(false)
    expect(isEmptyPrefillValue('a')).toBe(false)
    expect(isEmptyPrefillValue(['a'])).toBe(false)
    expect(isEmptyPrefillValue({ a: 1 })).toBe(false)
  })

  it('never counts the keys of a class instance', () => {
    // A Date (or a File) has no enumerable own keys, but it is a value.
    expect(isEmptyPrefillValue(new Date())).toBe(false)
    class Answer { constructor() { Object.defineProperty(this, 'v', { value: 1 }) } }
    expect(isEmptyPrefillValue(new Answer())).toBe(false)
  })
})

describe('createPrefillTracker', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-08-02T09:00:00.000Z'))
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('fills empty fields on capture and leaves filled ones alone', () => {
    const { tracker, values } = makeTracker(
      [
        { id: 'a', type: 'text', prefill: 'hello' },
        { id: 'b', type: 'text', prefill: 'ignored' },
      ],
      { b: 'typed by respondent' },
    )

    tracker.capture()

    expect(values.a).toBe('hello')
    expect(values.b).toBe('typed by respondent')
  })

  it('applies a prefill_today toggled on after initialization', () => {
    const field = { id: 'date', type: 'date', prefill_today: false }
    const { tracker, values } = makeTracker([field])

    tracker.capture()
    expect(values.date).toBeUndefined()

    field.prefill_today = true
    expect(tracker.sync()).toEqual(['date'])
    // Local midnight of the current day, in the picker's own output format.
    // date-fns' `XXX` token (DateInput's `outputDateFormat` default) renders a
    // zero offset as `Z` per ISO 8601 and `±HH:MM` otherwise, so both spellings
    // are the same stamp — accepting only one made this assertion pass in
    // UTC+3 and fail on a UTC CI runner.
    expect(values.date).toMatch(/^\d{4}-\d{2}-\d{2}T00:00:00(Z|[+-]\d{2}:\d{2})$/)
    expect(new Date(values.date).toDateString()).toBe(new Date().toDateString())
  })

  it('clears the value when the prefill is toggled back off', () => {
    const field = { id: 'date', type: 'date', prefill_today: true }
    const { tracker, values } = makeTracker([field])

    tracker.capture()
    expect(values.date).toBeTruthy()

    field.prefill_today = false
    expect(tracker.sync()).toEqual(['date'])
    expect(values.date).toBeNull()
  })

  it('never overwrites a value the respondent edited', () => {
    const field = { id: 'name', type: 'text', prefill: 'Ada' }
    const { tracker, values } = makeTracker([field])

    tracker.capture()
    expect(values.name).toBe('Ada')

    values.name = 'Grace'
    field.prefill = 'Alan'
    expect(tracker.sync()).toEqual([])
    expect(values.name).toBe('Grace')
  })

  it('keeps a prefill_today timestamp stable across unrelated edits', () => {
    const field = { id: 'date', type: 'date', prefill_today: true, name: 'Date' }
    const { tracker, values } = makeTracker([field])

    tracker.capture()
    const applied = values.date

    vi.setSystemTime(new Date('2026-08-02T10:30:00.000Z'))
    field.name = 'Renamed'
    expect(tracker.sync()).toEqual([])
    expect(values.date).toBe(applied)
  })

  it('stores select prefills as option names, matching initialization', () => {
    const field = {
      id: 'sel',
      type: 'select',
      prefill: 'opt-1',
      select: { options: [{ id: 'opt-1', name: 'First' }] },
    }
    const { tracker, values } = makeTracker([field])

    // The pending-submission path has no normalization pass after capture, so
    // capture itself has to write the option *name*.
    tracker.capture()
    expect(values.sel).toBe('First')

    field.prefill = null
    expect(tracker.sync()).toEqual(['sel'])
    expect(values.sel).toBeNull()
  })

  it('keeps re-applying prefills for inputs that refuse to hold null', () => {
    // MatrixInput rewrites null to {} and FileInput writes [] back through its
    // own watcher, so "empty" has to mean more than null.
    const field = { id: 'grid', type: 'matrix', prefill: { row: 'yes' } }
    const { tracker, values } = makeTracker([field])

    tracker.capture()
    expect(values.grid).toEqual({ row: 'yes' })

    field.prefill = null
    expect(tracker.sync()).toEqual(['grid'])
    values.grid = {} // what MatrixInput does the moment we write null

    field.prefill = { row: 'no' }
    expect(tracker.sync()).toEqual(['grid'])
    expect(values.grid).toEqual({ row: 'no' })
  })

  it('treats an emptied file list as untouched', () => {
    const field = { id: 'doc', type: 'files', prefill: 'https://example.test/a.pdf' }
    const { tracker, values } = makeTracker([field], { doc: [] })

    tracker.capture()
    field.prefill = 'https://example.test/b.pdf'
    expect(tracker.sync()).toEqual(['doc'])
    expect(values.doc).toBe('https://example.test/b.pdf')
  })

  it('records without applying when values come from elsewhere', () => {
    const field = { id: 'date', type: 'date', prefill_today: true }
    const { tracker, values } = makeTracker([field])

    tracker.capture({ apply: false })
    expect(values.date).toBeUndefined()

    // Unchanged configuration must stay a no-op.
    expect(tracker.sync()).toEqual([])
    expect(values.date).toBeUndefined()
  })

  it('ignores fields without an id and tolerates a missing properties list', () => {
    const { tracker, values } = makeTracker([null, { type: 'text', prefill: 'x' }])
    tracker.capture()
    expect(values).toEqual({})

    const empty = createPrefillTracker({
      getProperties: () => undefined,
      getValue: () => undefined,
      setValue: () => {},
    })
    expect(() => empty.capture()).not.toThrow()
    expect(empty.sync()).toEqual([])
  })
})

describe('useFormManager wiring', () => {
  it('re-applies prefills whenever the prefill configuration changes', async () => {
    const { readFileSync } = await import('node:fs')
    const { resolve } = await import('node:path')
    const source = readFileSync(
      resolve(__dirname, '../../lib/forms/composables/useFormManager.js'),
      'utf8',
    )

    expect(source).toContain("import { formPrefillSignature } from '~/lib/forms/prefill.js'")
    expect(source).toMatch(
      /watch\(\s*\(\) => formPrefillSignature\(toValue\(config\)\),[\s\S]*initialization\.syncPrefillValues\(\)/,
    )
  })
})

describe('hours-only date fields', () => {
  it('resolves prefill_today to the current wall-clock time', () => {
    // The calendar is gone, so "prefill with today" becomes "prefill with now"
    // and the field stores the same bare `HH:mm` it always does.
    expect(resolvePrefillValue({ id: 'a', type: 'date', prefill_today: true, time_only: true }))
      .toMatch(/^\d{2}:\d{2}$/)
    expect(prefillSignature({ id: 'a', type: 'date', prefill_today: true, time_only: true }))
      .not.toBe(prefillSignature({ id: 'a', type: 'date', prefill_today: false, time_only: true }))
  })

  it('re-applies the prefill when the field is flipped to hours-only', () => {
    expect(prefillSignature({ id: 'a', type: 'date', prefill_today: true, time_only: true }))
      .not.toBe(prefillSignature({ id: 'a', type: 'date', prefill_today: true }))
  })

  it('swaps the stored value between the two shapes as the toggle flips', () => {
    // Not just the signature: the value itself has to change shape, in both
    // directions, or the field renders blank under the mode it lands in.
    const field = { id: 'when', type: 'date', prefill_today: true }
    const { tracker, values } = makeTracker([field])

    tracker.capture()
    expect(values.when).toMatch(/^\d{4}-\d{2}-\d{2}T/)

    field.time_only = true
    tracker.sync()
    expect(values.when).toMatch(/^\d{2}:\d{2}$/)

    field.time_only = false
    tracker.sync()
    expect(values.when).toMatch(/^\d{4}-\d{2}-\d{2}T/)
  })
})

describe('prefill_today is stamped in the respondent\'s timezone', () => {
  const originalTimezone = process.env.TZ

  const withTimezone = (timezone: string, run: () => void) => {
    process.env.TZ = timezone
    try {
      run()
    } finally {
      process.env.TZ = originalTimezone
    }
  }

  beforeEach(() => {
    vi.useFakeTimers()
    // 00:30 on the 3rd in Israel, still the 2nd in UTC — the window where a
    // `…Z` stamp made emails, CSV exports and PDFs report the previous day.
    vi.setSystemTime(new Date('2026-08-02T21:30:00.000Z'))
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('stamps the local day, not the UTC one', () => {
    withTimezone('Asia/Jerusalem', () => {
      const value = resolvePrefillValue({ id: 'a', type: 'date', prefill_today: true })
      expect(value).toBe('2026-08-03T00:00:00+03:00')
    })
  })

  it('keeps the local wall-clock time when the field asks for a time', () => {
    withTimezone('Asia/Jerusalem', () => {
      const value = resolvePrefillValue({
        id: 'a', type: 'date', prefill_today: true, with_time: true,
      })
      expect(value).toBe('2026-08-03T00:30:00+03:00')
    })
  })

  it('still works in UTC', () => {
    withTimezone('UTC', () => {
      expect(resolvePrefillValue({ id: 'a', type: 'date', prefill_today: true }))
        .toBe('2026-08-02T00:00:00Z')
    })
  })
})
