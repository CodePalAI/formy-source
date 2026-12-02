import { describe, expect, it } from 'vitest'
import {
  fitMap,
  groupByFolder,
  idsWithCheck,
  keepLayout,
  MAP_METRICS,
  NO_FOLDER,
  normalizeIndex,
  packColumns,
} from '~/lib/studio/map'

/**
 * The Library Map shows the whole library on one screen. These pin the
 * arithmetic that makes that true: folders largest first, the largest page
 * that still fits over every column count, grown toward A4 into the height
 * left, columns packed to the shortest, and check bits that let a check
 * light its forms without asking the API for a list.
 */
function rows(spec: Record<string, number>) {
  let order = 0
  return Object.entries(spec).flatMap(([folder, count]) => Array.from({ length: count }, (_, index) => ({
    id: `${folder}-${index}`, title: 't', formCode: null, folder, format: 'pdf', pageCount: 1, status: 'ready', thumbnailUrl: null, checks: 0, grade: null, order: order++,
  })))
}

describe('studio library map arithmetic', () => {
  it('keeps every folder in its column when only the room height changes', () => {
    const sizes = [100, 62, 44, 35, 29, 24, 21, 19, 17, 15, 14, 13, 12, 11, 10, 10, 9, 9, 8, 8, 7, 7, 7, 7, 6, 6, 6, 6, 5, 5, 5, 5, 40]
    const groups = groupByFolder(rows(Object.fromEntries(sizes.map((count, index) => [`folder-${index}`, count]))))
    const fresh = fitMap(groups, { width: 900, height: 520 })
    const pin = { columns: fresh.columns, cell: fresh.cell, cellHeight: fresh.cellHeight, assignment: fresh.packed.columns.map(column => column.map(group => group.folder)) }

    // An answer a line taller: the same columns, the pages only a little shorter.
    const room = fresh.packed.height - MAP_METRICS.blockGap - 24
    const lower = keepLayout(groups, { width: 900, height: room }, MAP_METRICS, pin)
    expect(lower).not.toBeNull()
    expect(lower!.packed.columns.map(column => column.map(group => group.folder))).toEqual(pin.assignment)
    expect(lower!.cellHeight).toBeLessThan(fresh.cellHeight)
    expect(lower!.packed.height - MAP_METRICS.blockGap).toBeLessThanOrEqual(room)

    // A room taller again: the very same layout, pages not grown.
    const taller = keepLayout(groups, { width: 900, height: 540 }, MAP_METRICS, pin)
    expect(taller!.cellHeight).toBe(fresh.cellHeight)

    // Too low for even the shortest pages, or other folders: fit afresh.
    expect(keepLayout(groups, { width: 900, height: 160 }, MAP_METRICS, pin)).toBeNull()
    expect(keepLayout(groups.slice(1), { width: 900, height: 520 }, MAP_METRICS, pin)).toBeNull()
  })

  it('orders folders largest first, ties by name, with unfiled forms gathered', () => {
    const groups = groupByFolder(rows({ אבטלה: 5, אמהות: 9, [NO_FOLDER]: 2, דמי_לידה: 5 }))
    expect(groups.map(group => [group.folder, group.rows.length])).toEqual([['אמהות', 9], ['אבטלה', 5], ['דמי_לידה', 5], [NO_FOLDER, 2]])
  })

  it('fits a 564-form library in a laptop viewport, at the largest cell that still fits', () => {
    // 33 folders of 6–40 forms, like BTL's archive.
    const spec: Record<string, number> = {}
    let total = 0
    for (let index = 0; index < 33; index += 1) {
      const count = index === 32 ? 564 - total : 6 + ((index * 7) % 30)
      spec[`folder-${index}`] = count
      total += count
    }
    const groups = groupByFolder(rows(spec))
    const layout = fitMap(groups, { width: 860, height: 560 })
    expect(layout.fits).toBe(true)
    expect(layout.cell).toBeGreaterThanOrEqual(MAP_METRICS.minCell)
    expect(layout.packed.height - MAP_METRICS.blockGap).toBeLessThanOrEqual(560)

    const roomier = fitMap(groups, { width: 860, height: 2000 })
    expect(roomier.cell).toBeGreaterThanOrEqual(layout.cell)
  })

  it('takes more columns when they buy a bigger page, and fills the height with taller pages', () => {
    // BTL's shape: a few large folders and a long tail, 33 in all.
    const sizes = [100, 62, 44, 35, 29, 24, 21, 19, 17, 15, 14, 13, 12, 11, 10, 10, 9, 9, 8, 8, 7, 7, 7, 7, 6, 6, 6, 6, 5, 5, 5, 5, 40]
    const groups = groupByFolder(rows(Object.fromEntries(sizes.map((count, index) => [`folder-${index}`, count]))))
    const layout = fitMap(groups, { width: 798, height: 433 })
    const unbounded = fitMap(groups, { width: 798, height: Number.POSITIVE_INFINITY })

    expect(layout.fits).toBe(true)
    expect(layout.columns).toBeGreaterThan(unbounded.columns)
    expect(layout.cell).toBeGreaterThan(MAP_METRICS.minCell)
    expect(layout.cellHeight).toBeGreaterThanOrEqual(Math.round(layout.cell * MAP_METRICS.ratio))
    expect(layout.cellHeight).toBeLessThanOrEqual(Math.round(layout.cell * MAP_METRICS.maxRatio))
    expect(layout.columnWidth).toBeGreaterThanOrEqual(MAP_METRICS.minColumn)
    expect(layout.packed.height - MAP_METRICS.blockGap).toBeLessThanOrEqual(433)
  })

  it('grows pages to the height of a sheet of A4 and no further', () => {
    const layout = fitMap(groupByFolder(rows({ a: 40, b: 30 })), { width: 860, height: 2000 })
    expect(layout.cell).toBe(MAP_METRICS.maxCell)
    expect(layout.cellHeight).toBe(Math.round(MAP_METRICS.maxCell * MAP_METRICS.maxRatio))
  })

  it('sizes a map with no height to fit at the largest page, in columns of the target width', () => {
    const layout = fitMap(groupByFolder(rows({ a: 40, b: 30, c: 20 })), { width: 358, height: Number.POSITIVE_INFINITY })
    expect(layout.cell).toBe(MAP_METRICS.maxCell)
    expect(layout.cellHeight).toBe(Math.round(MAP_METRICS.maxCell * MAP_METRICS.ratio))
    expect(layout.columns).toBe(2)
  })

  it('falls back to the smallest cell and lets the page scroll when nothing fits', () => {
    const layout = fitMap(groupByFolder(rows({ a: 2000 })), { width: 300, height: 200 })
    expect(layout.fits).toBe(false)
    expect(layout.cell).toBe(MAP_METRICS.minCell)
    expect(layout.columns).toBe(1)
  })

  it('when nothing fits, takes the columns that scroll least', () => {
    // Two columns stack the large folder alone into a tall, narrow block; one
    // wide column holds it in half the height.
    const groups = groupByFolder(rows({ a: 2000, b: 5 }))
    const layout = fitMap(groups, { width: 900, height: 120 })
    expect(layout.fits).toBe(false)
    expect(layout.cell).toBe(MAP_METRICS.minCell)
    expect(layout.columns).toBe(1)
    expect(layout.packed.height).toBeLessThan(fitMap(groups, { width: 900, height: Number.POSITIVE_INFINITY }, { ...MAP_METRICS, maxCell: MAP_METRICS.minCell }).packed.height)
  })

  it('packs each folder into the shortest column', () => {
    const groups = groupByFolder(rows({ a: 10, b: 6, c: 5, d: 1 }))
    const { columns, height } = packColumns(groups, 2, group => group.rows.length)
    expect(columns.map(column => column.map(group => group.folder))).toEqual([['a', 'd'], ['b', 'c']])
    expect(height).toBe(11)
  })

  it('gives a folder whose name wraps the height of its lines, and still fits with them', () => {
    const groups = groupByFolder(rows({ 'משאבי אנוש (טפסים שבשימוש פנימי)': 40 }))
    const threeLines = 3 * 15 + 2
    const headerFor = () => threeLines
    const room = { width: 200, height: Number.POSITIVE_INFINITY }
    const oneLine = fitMap(groups, room)
    const wrapped = fitMap(groups, room, { ...MAP_METRICS, headerFor })
    expect(wrapped.cell).toBe(oneLine.cell)
    expect(wrapped.packed.height - oneLine.packed.height).toBe(threeLines - MAP_METRICS.header)

    // In a fitted height, the taller name costs page size, never the fit.
    const tight = { width: 200, height: oneLine.packed.height - MAP_METRICS.blockGap }
    const fitted = fitMap(groups, tight, { ...MAP_METRICS, headerFor })
    expect(fitted.fits).toBe(true)
    expect(fitted.packed.height - MAP_METRICS.blockGap).toBeLessThanOrEqual(tight.height)
    expect(fitted.cellHeight).toBeLessThan(oneLine.cellHeight)
  })

  it('reads the index, or a page of documents from an API without it', () => {
    const index = normalizeIndex({ documents: [{ id: 7, title: 'א', folder: 'כללי', checks: 5, grade: 'yellow' }], check_bits: { 'q-1': 1, 'q-2': 4 } })
    expect(index.complete).toBe(true)
    expect(index.rows[0]).toMatchObject({ id: '7', folder: 'כללי', checks: 5, grade: 'yellow' })
    expect([...idsWithCheck(index.rows, 'q-2', index.checkBits)!]).toEqual(['7'])
    expect(idsWithCheck(index.rows, 'unknown', index.checkBits)).toBeNull()

    // An API without the index marks no saved questions: there are no fixed checks to fall back on.
    const page = normalizeIndex({ data: [{ id: 'd1', title: 'ב', health: { untagged: true } }], meta: { last_page: 3 } })
    expect(page.complete).toBe(false)
    expect(page.rows[0].checks).toBe(0)
    expect(page.checkBits).toEqual({})
  })
})
