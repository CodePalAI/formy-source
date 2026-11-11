/**
 * The example sheet shown before an owner commits to a row layout.
 *
 * Choosing one row per item is permanent — rows already written under one
 * layout cannot be rewritten into the other — so the preview exists to make the
 * consequence visible while the choice is still open. The consequence that
 * matters is repetition: the answers shared by the whole response appear on
 * every row, and an owner who sums one of those columns gets a total several
 * times larger than the truth. Marking those cells is the point of this module;
 * the rest is just their own field names arranged the way Google will hold them.
 *
 * Values are deliberately obvious placeholders. A preview that looked like real
 * data would be read as real data.
 */

import { isRepeater, repeaterChildFields } from '~/lib/forms/repeater.js'

/** Columns shown in the compact preview before the owner expands it. */
export const SHEETS_PREVIEW_COLUMN_LIMIT = 6

/** Rows in the preview. Two is the smallest number that shows a split. */
export const SHEETS_PREVIEW_ROWS = [1, 2]

/**
 * A synthetic response reference, shared by every row of one response.
 *
 * Shaped like the real thing so the column reads as an identifier rather than
 * as an answer, but short enough not to widen the example.
 */
export const SHEETS_PREVIEW_RESPONSE_REF = 'A-1042'

/**
 * @param {object} options
 * @param {Array} options.properties  the form's fields, in author order
 * @param {string|null} options.groupId  the group the rows are split by
 * @param {(key: string, params?: object) => string} options.translate
 * @returns {Array<{key: string, header: string, shared: boolean, cell: (rowNumber: number) => string}>}
 */
export function buildSheetsRowPreview({ properties, groupId, translate, itemHeaderStyle = 'qualified', showTechnicalColumns = true, technicalColumnsRemoved = false, columnLimit = SHEETS_PREVIEW_COLUMN_LIMIT }) {
  const fields = Array.isArray(properties) ? properties : []
  const group = fields.find(property => isRepeater(property) && property?.id && property.id === groupId)

  // Without a group there is no split to show, and a preview of an ordinary
  // one-row sheet would only be the form read sideways.
  if (!group) return []

  const t = (key, params) => translate(`integrations.google_sheets.${key}`, params)

  const columns = [
    {
      key: 'timestamp',
      header: t('row_preview_timestamp'),
      shared: true,
      cell: () => t('row_preview_shared_value'),
    },
    {
      key: 'ref',
      header: t('row_preview_response_ref'),
      shared: true,
      cell: () => SHEETS_PREVIEW_RESPONSE_REF,
    },
    {
      key: 'item',
      header: t('row_preview_item_number'),
      shared: false,
      cell: rowNumber => String(rowNumber),
    },
  ]

  for (const property of fields) {
    // Layout blocks carry no answer, so they get no column in the real sheet
    // either. Mirrors `SpreadsheetManager::answerFields()`.
    if (!property?.id || String(property.type || '').startsWith('nf-')) continue

    if (property.id === group.id) {
      // The group expands where the author put it, which is what the real
      // column layout does — an owner should recognise their own form here.
      for (const child of repeaterChildFields(property)) {
        if (!child?.id) continue

        columns.push({
          key: `child-${child.id}`,
          header: itemHeaderStyle === 'field'
            ? String(child.name || '').trim() || child.id
            : childHeader(group, child),
          shared: false,
          cell: rowNumber => t('row_preview_item_value', { number: rowNumber }),
        })
      }

      continue
    }

    columns.push({
      key: property.id,
      header: property.name || '',
      shared: true,
      cell: () => t('row_preview_shared_value'),
    })
  }

  const projectedColumns = technicalColumnsRemoved
    ? columns.filter(column => column.key !== 'ref' && column.key !== 'item')
    : columns

  if (itemHeaderStyle === 'field') {
    const reserved = projectedColumns.map(column => column.header.trim().toLowerCase())
    const used = new Set()
    for (const column of projectedColumns) {
      const base = column.header.trim() || column.key
      let name = base
      let suffix = 2
      while (used.has(name.toLowerCase())) {
        do {
          name = `${base} (${suffix++})`
        } while (reserved.includes(name.toLowerCase()))
      }
      column.header = name
      used.add(name.toLowerCase())
    }
  }

  const visibleColumns = showTechnicalColumns
    ? projectedColumns
    : projectedColumns.filter(column => column.key !== 'ref' && column.key !== 'item')

  if (visibleColumns.length <= columnLimit) return visibleColumns

  // Keep the initial preview compact; the expanded view names every column.
  return [
    ...visibleColumns.slice(0, columnLimit),
    {
      key: 'more',
      header: t('row_preview_more'),
      shared: false,
      cell: () => t('row_preview_more'),
    },
  ]
}

/**
 * Mirrors the header the server writes: `"<group>: <child>"`.
 *
 * This is the legacy default; the opt-in short style disambiguates duplicates.
 */
function childHeader(group, child) {
  const groupName = String(group?.name || '').trim()
  const childName = String(child?.name || '').trim()

  if (groupName === '' || childName === '') return childName || groupName

  return `${groupName}: ${childName}`
}
