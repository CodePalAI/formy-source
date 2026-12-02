import { describe, expect, it } from 'vitest'
import {
  editableClauseValue,
  editableClausesToFilter,
  emailAudienceBooleanValue,
  emailFilterLabel,
  toEditableClause,
} from '../../lib/backoffice/emails.js'

/**
 * The clause editor behind both the campaign composer and the saved-audience
 * screen edits a different shape than it sends. These are the conversions.
 *
 * The catalogue that names each key's type is fetched, so it is routinely
 * absent at the moment a saved filter is first hydrated. That is the case
 * worth guarding: a row built without types has to survive being re-derived
 * once they arrive, or a campaign silently loses the audience it was aimed at.
 */

const FILTERS = [
  { key: 'workspace_ids', type: 'ids' },
  { key: 'submissions', type: 'range', unit: 'submissions' },
  { key: 'email_verified', type: 'boolean' },
  { key: 'plan', type: 'select_multiple', options: ['free', 'pro'] },
]

describe('audience clause conversion', () => {
  it('edits an id list as text so a half-typed number survives', () => {
    const row = toEditableClause({ key: 'workspace_ids', value: [4, 9] }, FILTERS, 1)

    expect(row.raw).toBe('4, 9')
    expect(editableClauseValue({ ...row, raw: '4, 9, 1' }, FILTERS)).toEqual([4, 9, 1])
    // Mid-typing: a trailing comma is not yet a number and must not be sent.
    expect(editableClauseValue({ ...row, raw: '4, 9, ' }, FILTERS)).toEqual([4, 9])
    // Nor is a negative or a zero a workspace.
    expect(editableClauseValue({ ...row, raw: '4, -2, 0, x' }, FILTERS)).toEqual([4])
  })

  it('gives a range both bounds so each input has something to bind to', () => {
    const row = toEditableClause({ key: 'submissions', value: { min: 5 } }, FILTERS, 1)

    expect(row.value).toEqual({ min: 5, max: null })
    // ...but only sends the bound that was actually set.
    expect(editableClauseValue(row, FILTERS)).toEqual({ min: 5 })
  })

  it('preserves saved boolean representations without inventing a value for invalid data', () => {
    for (const value of [null, true, false, 0, 1, 'false', 'TRUE', 'off', '1']) {
      const row = toEditableClause({ key: 'email_verified', value }, FILTERS, 1)
      expect(row.value).toBe(value)
      expect(editableClauseValue(row, FILTERS)).toBe(value)
    }
  })

  it.each([
    [true, true], [1, true], ['1', true], [' TRUE ', true], ['yes', true], ['ON', true],
    [false, false], [0, false], ['0', false], [' FALSE ', false], ['no', false], ['OFF', false],
    [null, undefined], ['', undefined], [' ', undefined], [2, undefined], ['invalid', undefined],
  ])('presents API boolean %s without reversing its meaning', (value, expected) => {
    expect(emailAudienceBooleanValue(value)).toBe(expected)
  })

  it('labels a supported false representation as a negation', () => {
    expect(emailFilterLabel(
      { key: 'email_verified', value: 'false' },
      { email_verified: { type: 'boolean', label: 'Verified' } },
      (key: string, args: { filter: string }) => `${key}:${args.filter}`,
    )).toBe('admin.backoffice.email_broadcasts.filter_not:Verified')
  })

  it('copies a multi-select rather than aliasing the prop', () => {
    const source = ['pro']
    const row = toEditableClause({ key: 'plan', value: source }, FILTERS, 1)

    row.value.push('free')
    expect(source).toEqual(['pro'])
  })

  it('drops a clause with no field chosen', () => {
    const rows = [
      toEditableClause({ key: '', value: null }, FILTERS, 1),
      toEditableClause({ key: 'email_verified', value: true }, FILTERS, 2),
    ]

    expect(editableClausesToFilter(rows, FILTERS).all).toEqual([
      { key: 'email_verified', value: true },
    ])
  })

  it('round-trips every type unchanged when the catalogue is already loaded', () => {
    const wire = [
      { key: 'workspace_ids', value: [4, 9] },
      { key: 'submissions', value: { min: 5, max: 20 } },
      { key: 'email_verified', value: false },
      { key: 'plan', value: ['pro'] },
    ]

    const rows = wire.map((clause, i) => toEditableClause(clause, FILTERS, i))
    expect(editableClausesToFilter(rows, FILTERS).all).toEqual(wire)
  })

  it('survives being hydrated before the filter catalogue arrives', () => {
    // The regression: a row built with no catalogue holds the wire value
    // verbatim. Re-deriving it once the types are known must reproduce it
    // exactly, or the id list shows an empty field and the next keystroke
    // sends an empty audience — a campaign to everybody, or to nobody.
    const wire = [
      { key: 'workspace_ids', value: [4, 9] },
      { key: 'submissions', value: { min: 5 } },
      { key: 'email_verified', value: false },
      { key: 'plan', value: ['pro'] },
    ]

    const early = wire.map((clause, i) => toEditableClause(clause, [], i))
    expect(editableClausesToFilter(early, []).all).toEqual(wire)

    const late = early.map((row, i) =>
      toEditableClause({ key: row.key, value: editableClauseValue(row, []) }, FILTERS, i),
    )

    expect(late[0].raw).toBe('4, 9')
    expect(late[1].value).toEqual({ min: 5, max: null })
    expect(editableClausesToFilter(late, FILTERS).all).toEqual(wire)
  })

  it('is idempotent once re-derived, so a later catalogue refetch is a no-op', () => {
    const wire = [{ key: 'workspace_ids', value: [4, 9] }]
    let rows = wire.map((clause, i) => toEditableClause(clause, FILTERS, i))

    for (let pass = 0; pass < 3; pass++) {
      rows = rows.map((row, i) =>
        toEditableClause({ key: row.key, value: editableClauseValue(row, FILTERS) }, FILTERS, i),
      )
    }

    expect(editableClausesToFilter(rows, FILTERS).all).toEqual(wire)
  })
})
