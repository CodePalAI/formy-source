import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import {
  buildSheetsRowPreview,
  SHEETS_PREVIEW_COLUMN_LIMIT,
  SHEETS_PREVIEW_RESPONSE_REF,
  SHEETS_PREVIEW_ROWS,
} from '../../lib/integrations/sheetsRowPreview.js'
import he from '../../i18n/lang/he.json'
import en from '../../i18n/lang/en.json'

/**
 * The example sheet an owner sees before fixing a layout they cannot change.
 *
 * Its job is not decoration. One row per item repeats every shared answer on
 * every row, so an owner who sums a shared column gets a total several times
 * larger than the truth — on a screen whose whole purpose is budget reporting.
 * The preview is where that becomes visible while the choice is still open.
 */

const translate = (key: string, params?: Record<string, unknown>) =>
  params ? `${key}:${JSON.stringify(params)}` : key

function form() {
  return [
    { id: 'heading', type: 'nf-text', name: 'כותרת' },
    { id: 'supplier', type: 'text', name: 'ספק' },
    {
      id: 'lines',
      type: 'repeater',
      name: 'סעיפים',
      repeater: {
        fields: [
          { id: 'budget', type: 'text', name: 'סעיף' },
          { id: 'amount', type: 'number', name: 'סכום' },
        ],
      },
    },
    { id: 'note', type: 'text', name: 'הערה' },
  ]
}

describe('the item-row sheet preview', () => {
  it('shows nothing until a group is chosen', () => {
    // A preview of an ordinary one-row sheet would be the form read sideways:
    // it teaches nothing and takes up the space the real explanation needs.
    expect(buildSheetsRowPreview({ properties: form(), groupId: null, translate })).toEqual([])
    expect(buildSheetsRowPreview({ properties: form(), groupId: 'supplier', translate })).toEqual([])
    expect(buildSheetsRowPreview({ properties: undefined, groupId: 'lines', translate })).toEqual([])
  })

  it('lays the columns out the way the sheet will, with the group in place', () => {
    const columns = buildSheetsRowPreview({ properties: form(), groupId: 'lines', translate })

    expect(columns.map(column => column.key)).toEqual([
      'timestamp',
      'ref',
      'item',
      'supplier',
      'child-budget',
      'child-amount',
      'more',
    ])

    // Mirrors `SpreadsheetManager::childColumns()`. An owner comparing the
    // preview against the real sheet must not find two different layouts.
    expect(columns.map(column => column.header)).toEqual([
      'integrations.google_sheets.row_preview_timestamp',
      'integrations.google_sheets.row_preview_response_ref',
      'integrations.google_sheets.row_preview_item_number',
      'ספק',
      'סעיפים: סעיף',
      'סעיפים: סכום',
      'integrations.google_sheets.row_preview_more',
    ])
  })

  it('marks exactly the cells that repeat on every row', () => {
    const columns = buildSheetsRowPreview({ properties: form(), groupId: 'lines', translate })
    const shared = columns.filter(column => column.shared).map(column => column.key)

    // The response reference and the answers outside the group are the ones
    // that repeat; summing any of them is the mistake this marking prevents.
    expect(shared).toEqual(['timestamp', 'ref', 'supplier'])
  })

  it('gives every row of one response the same reference and its own number', () => {
    const columns = buildSheetsRowPreview({ properties: form(), groupId: 'lines', translate })
    const cellsFor = (key: string) =>
      SHEETS_PREVIEW_ROWS.map(row => columns.find(column => column.key === key)!.cell(row))

    expect(cellsFor('ref')).toEqual([SHEETS_PREVIEW_RESPONSE_REF, SHEETS_PREVIEW_RESPONSE_REF])
    expect(cellsFor('item')).toEqual(['1', '2'])

    // A shared answer is identical on both rows and an item answer is not:
    // that contrast is the single thing the example has to communicate.
    expect(new Set(cellsFor('supplier')).size).toBe(1)
    expect(new Set(cellsFor('child-amount')).size).toBe(SHEETS_PREVIEW_ROWS.length)
  })

  it('leaves out blocks that never get a column', () => {
    const columns = buildSheetsRowPreview({ properties: form(), groupId: 'lines', translate })

    // A heading carries no answer, so the real sheet has no column for it.
    expect(columns.some(column => column.key === 'heading')).toBe(false)
  })

  it('keeps long forms compact until the preview is expanded', () => {
    const properties = [
      ...form(),
      ...Array.from({ length: 20 }, (_, index) => ({
        id: `extra-${index}`,
        type: 'text',
        name: `שדה ${index}`,
      })),
    ]

    const columns = buildSheetsRowPreview({ properties, groupId: 'lines', translate })

    expect(columns).toHaveLength(SHEETS_PREVIEW_COLUMN_LIMIT + 1)
    expect(columns.at(-1)!.header).toBe('integrations.google_sheets.row_preview_more')
  })

  it('can expand to reveal hidden calculated columns beyond the compact preview', () => {
    const properties = [
      ...Array.from({ length: 6 }, (_, index) => ({ id: `shared-${index}`, type: 'text', name: `Shared ${index}` })),
      {
        id: 'lines', type: 'repeater', name: 'Allocations',
        repeater: { fields: [{ id: 'report', type: 'computed', name: 'Reporting amount', hidden: true }] },
      },
    ]
    const options = { properties, groupId: 'lines', translate, showTechnicalColumns: false, itemHeaderStyle: 'field' }
    expect(buildSheetsRowPreview(options).some(column => column.key === 'child-report')).toBe(false)
    const expanded = buildSheetsRowPreview({ ...options, columnLimit: Infinity })
    expect(expanded).toHaveLength(8)
    expect(expanded.at(-1)).toMatchObject({ key: 'child-report', header: 'Reporting amount', shared: false })
    expect(expanded.some(column => column.key === 'more')).toBe(false)
  })

  it('falls back to the child name when the group has none', () => {
    const properties = [
      {
        id: 'lines',
        type: 'repeater',
        name: '',
        repeater: { fields: [{ id: 'amount', type: 'number', name: 'סכום' }] },
      },
    ]

    const columns = buildSheetsRowPreview({ properties, groupId: 'lines', translate })

    // Never a bare ": סכום", which reads as a mistake in the owner's own sheet.
    expect(columns.at(-1)!.header).toBe('סכום')
  })

  it('shows field-only labels and omits hidden technical columns from the visible preview', () => {
    const columns = buildSheetsRowPreview({
      properties: form(), groupId: 'lines', translate, itemHeaderStyle: 'field', showTechnicalColumns: false,
    })

    expect(columns.map(column => column.header)).toEqual([
      'integrations.google_sheets.row_preview_timestamp', 'ספק', 'סעיף', 'סכום', 'הערה',
    ])
    expect(columns.map(column => column.key)).not.toContain('ref')
    expect(columns.map(column => column.key)).not.toContain('item')
    expect(columns.filter(column => column.shared).map(column => column.key)).toEqual(['timestamp', 'supplier', 'note'])
  })

  it('never reintroduces removed tracking columns when a legacy visibility preference is true', () => {
    const options = { properties: form(), groupId: 'lines', translate, itemHeaderStyle: 'field', technicalColumnsRemoved: true }
    const shownPreference = buildSheetsRowPreview({ ...options, showTechnicalColumns: true })
    const hiddenPreference = buildSheetsRowPreview({ ...options, showTechnicalColumns: false })
    expect(shownPreference.map(column => column.key)).toEqual(hiddenPreference.map(column => column.key))
    expect(shownPreference.map(column => column.key)).not.toContain('ref')
    expect(shownPreference.map(column => column.key)).not.toContain('item')
    expect(shownPreference.map(column => column.header)).toContain('סכום')
  })

  it('disambiguates equal child and shared names without hiding any answer', () => {
    const properties = form()
    properties[1].name = 'סכום'
    const columns = buildSheetsRowPreview({
      properties, groupId: 'lines', translate, itemHeaderStyle: 'field', showTechnicalColumns: false,
    })

    expect(columns.find(column => column.key === 'supplier')!.header).toBe('סכום')
    expect(columns.find(column => column.key === 'child-amount')!.header).toBe('סכום (2)')
    expect(columns.map(column => column.key)).toEqual(['timestamp', 'supplier', 'child-budget', 'child-amount', 'note'])
  })

  it('also disambiguates a child whose name matches the timestamp column', () => {
    const properties = form()
    properties[2].repeater!.fields[1].name = 'חותמת זמן'
    const columns = buildSheetsRowPreview({
      properties,
      groupId: 'lines',
      translate: (key: string) => key.endsWith('.row_preview_timestamp') ? 'חותמת זמן' : translate(key),
      itemHeaderStyle: 'field',
      showTechnicalColumns: false,
    })

    expect(columns.find(column => column.key === 'timestamp')!.header).toBe('חותמת זמן')
    expect(columns.find(column => column.key === 'child-amount')!.header).toBe('חותמת זמן (2)')
  })
})

describe('the copy behind the row-layout choice', () => {
  const source = readFileSync(
    new URL('../../components/open/integrations/GoogleSheetsIntegration.vue', import.meta.url),
    'utf8',
  )

  const used = [...source.matchAll(/integrations\.google_sheets\.([a-z0-9_]+)/g)].map(match => match[1])

  it('is present in both languages', () => {
    expect(used.length).toBeGreaterThan(0)

    for (const key of new Set(used)) {
      expect((he as never)['integrations']['google_sheets'][key], `he: ${key}`).toBeTruthy()
      expect((en as never)['integrations']['google_sheets'][key], `en: ${key}`).toBeTruthy()
    }
  })

  it('warns about every consequence an owner cannot see in the preview', () => {
    // Each of these is a support ticket on its own: an inflated SUM, a second
    // copy of the invoice, an edit that never reaches the sheet, no idea how
    // to correct one, and a layout they assumed they could change later.
    for (const key of [
      'row_items_notice_repeat',
      'row_items_notice_once',
      'row_items_notice_first',
      'row_items_notice_fix',
      'row_items_notice_locked',
    ]) {
      expect(used).toContain(key)
    }
  })
})
