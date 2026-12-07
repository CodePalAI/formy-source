/**
 * The Library Map: every form on one screen, as folder blocks of page-shaped
 * cells. This file is the arithmetic behind it (which rows, which folders,
 * how large a cell can be so the whole library fits, and which folder goes
 * in which column), kept free of the DOM so it can be tested and so the
 * component only paints.
 */
export const NO_FOLDER = ''

const GRADES = ['green', 'yellow', 'red']

function toNumber(value, fallback = 0) {
  const number = Number(value)
  return Number.isFinite(number) ? number : fallback
}

/** One cell's facts, from `documents?view=index`. */
export function normalizeIndexRow(row, order = 0) {
  return {
    id: String(row?.id ?? ''),
    title: row?.title ?? row?.original_filename ?? '',
    formCode: row?.form_code ?? null,
    // The version printed on the form ("10.2026"), when the index carries it.
    versionLabel: row?.version_label ? String(row.version_label) : null,
    folder: typeof row?.folder === 'string' ? row.folder : NO_FOLDER,
    format: row?.format ?? 'pdf',
    pageCount: toNumber(row?.page_count, 0) || null,
    status: row?.status ?? 'ready',
    thumbnailUrl: row?.thumbnail_url ?? null,
    checks: toNumber(row?.checks, 0),
    grade: GRADES.includes(row?.grade) ? row.grade : null,
    order,
  }
}

/** The same facts read off a full document, for an API without the index (no saved questions to mark). */
export function rowFromDocument(doc, order = 0) {
  return normalizeIndexRow({ ...doc, checks: 0, grade: null }, order)
}

/**
 * The library index: `{ documents, check_bits }` from the index view, or a
 * page of documents from an API that predates it (`complete` false then).
 */
export function normalizeIndex(response) {
  if (Array.isArray(response?.documents)) {
    const bits = response.check_bits && typeof response.check_bits === 'object' ? response.check_bits : {}
    return {
      rows: response.documents.map((row, index) => normalizeIndexRow(row, index)).filter(row => row.id),
      checkBits: bits,
      complete: true,
    }
  }
  const page = Array.isArray(response?.data) ? response.data : []
  return {
    rows: page.map((doc, index) => rowFromDocument(doc, index)).filter(row => row.id),
    checkBits: {},
    complete: false,
  }
}

/** The ids whose check bit is set: a check lights its cells without a list call. */
export function idsWithCheck(rows, checkId, bits = {}) {
  const bit = bits?.[checkId]
  if (!bit) return null
  return new Set(rows.filter(row => (row.checks & bit) === bit).map(row => row.id))
}

/**
 * Folders, largest first (ties by name), each with its rows in library
 * order. Documents with no folder are gathered under NO_FOLDER.
 */
export function groupByFolder(rows) {
  const byFolder = new Map()
  rows.forEach((row) => {
    const key = row.folder || NO_FOLDER
    if (!byFolder.has(key)) byFolder.set(key, [])
    byFolder.get(key).push(row)
  })
  return [...byFolder.entries()]
    .map(([folder, list]) => ({ folder, rows: list }))
    .sort((a, b) => (b.rows.length - a.rows.length) || a.folder.localeCompare(b.folder, 'he'))
}

export const MAP_METRICS = {
  gap: 2,
  // The air between folders, the same down a column as across columns, so
  // the blocks read as calm plots rather than a packed grid.
  blockGap: 16,
  columnGap: 20,
  /** A folder's name line; `headerFor` may give a long name a second line. */
  header: 17,
  minCell: 10,
  maxCell: 22,
  /** A page's height to its width, before the map has room to spare… */
  ratio: 1.3,
  /** …and as tall as a sheet of A4 when it does. */
  maxRatio: 1.42,
  columnTarget: 160,
  /** The narrowest column that still names its folder and counts. */
  minColumn: 120,
}

/**
 * Blocks into columns: each folder, largest first, to the shortest column,
 * so the map packs like a plot map rather than a list.
 */
export function packColumns(groups, columns, blockHeight) {
  const heights = Array.from({ length: columns }, () => 0)
  const assigned = Array.from({ length: columns }, () => [])
  groups.forEach((group) => {
    let shortest = 0
    heights.forEach((height, index) => {
      if (height < heights[shortest]) shortest = index
    })
    assigned[shortest].push(group)
    heights[shortest] += blockHeight(group)
  })
  return { columns: assigned, height: Math.max(0, ...heights) }
}

/** A folder's header at this column width: one line, or two for a name that needs them (`metrics.headerFor`). */
function headerOf(group, columnWidth, metrics) {
  return typeof metrics.headerFor === 'function' ? metrics.headerFor(group, columnWidth) : metrics.header
}

function layoutAt(groups, columns, columnWidth, cell, cellHeight, metrics) {
  const perRow = Math.max(1, Math.floor((columnWidth + metrics.gap) / (cell + metrics.gap)))
  const blockHeight = group => headerOf(group, columnWidth, metrics) + Math.ceil(group.rows.length / perRow) * (cellHeight + metrics.gap) - metrics.gap + metrics.blockGap
  const packed = packColumns(groups, columns, blockHeight)
  return { cell, cellHeight, perRow, columns, columnWidth, packed }
}

const fitsIn = (layout, height, metrics) => layout.packed.height - metrics.blockGap <= height

/**
 * A layout kept in a room of another height: every folder stays in its
 * column, at the same page width, and the pages are as tall as they were or,
 * when the room is lower, only as much shorter as it requires. Packing afresh
 * could move a folder to another column, which reads as the library
 * reshuffling (an answer a line taller, a run starting). Null when the
 * folders are not the same ones, or even the shortest pages do not fit.
 */
export function keepLayout(groups, { width, height }, metrics, pin) {
  if (!pin?.assignment?.length) return null
  const byFolder = new Map(groups.map(group => [group.folder, group]))
  const assigned = pin.assignment.map(column => column.map(folder => byFolder.get(folder)))
  if (assigned.some(column => column.some(group => !group)) || assigned.flat().length !== groups.length) return null
  const columnWidth = (Math.max(1, width) - (pin.columns - 1) * metrics.columnGap) / pin.columns
  const perRow = Math.max(1, Math.floor((columnWidth + metrics.gap) / (pin.cell + metrics.gap)))
  const shortest = Math.max(1, Math.round(pin.cell * metrics.ratio))
  for (let cellHeight = pin.cellHeight; cellHeight >= shortest; cellHeight -= 1) {
    const blockHeight = group => headerOf(group, columnWidth, metrics) + Math.ceil(group.rows.length / perRow) * (cellHeight + metrics.gap) - metrics.gap + metrics.blockGap
    const packed = { columns: assigned, height: Math.max(0, ...assigned.map(column => column.reduce((sum, group) => sum + blockHeight(group), 0))) }
    const layout = { cell: pin.cell, cellHeight, perRow, columns: pin.columns, columnWidth, packed }
    if (fitsIn(layout, height, metrics)) return { ...layout, fits: true }
  }
  return null
}

/** The tallest page at which every column of `layout` still fits `height`. */
function tallestCell(layout, height, metrics) {
  let limit = Number.POSITIVE_INFINITY
  layout.packed.columns.forEach((blocks) => {
    const rows = blocks.reduce((sum, group) => sum + Math.ceil(group.rows.length / layout.perRow), 0)
    if (!rows) return
    const fixed = blocks.reduce((sum, group) => sum + headerOf(group, layout.columnWidth, metrics) - metrics.gap + metrics.blockGap, 0) - metrics.blockGap
    limit = Math.min(limit, Math.floor((height - fixed) / rows - metrics.gap))
  })
  return limit
}

/**
 * The largest page (MAP_METRICS.minCell to maxCell pixels wide) at which
 * every folder fits `width` × `height`, over every column count that still
 * names its folders; then the pages grow taller, up to A4, into the height
 * that is left, so the library fills its frame. When even the smallest page
 * does not fit, the map takes it in the columns that scroll least; `fits`
 * says which. Without a height the map is as tall as it needs, at `maxCell`.
 */
export function fitMap(groups, { width, height }, metrics = MAP_METRICS) {
  const usable = Math.max(1, width)
  const count = groups.length || 1
  const widthFor = columns => (usable - (columns - 1) * metrics.columnGap) / columns
  const preferred = Math.max(1, Math.min(count, Math.floor((usable + metrics.columnGap) / (metrics.columnTarget + metrics.columnGap))))
  const pageAt = (columns, cell) => layoutAt(groups, columns, widthFor(columns), cell, Math.round(cell * metrics.ratio), metrics)

  if (!Number.isFinite(height)) return { ...pageAt(preferred, metrics.maxCell), fits: true }

  // Every column count and page width that fits, scored by the page each can
  // grow to: bigger pages land harder on a projector, and taller ones read as paper.
  const most = Math.max(1, Math.min(count, Math.floor((usable + metrics.columnGap) / (metrics.minColumn + metrics.columnGap))))
  let best = null
  for (let columns = 1; columns <= most; columns += 1) {
    for (let cell = metrics.maxCell; cell >= metrics.minCell; cell -= 1) {
      const layout = pageAt(columns, cell)
      if (!fitsIn(layout, height, metrics)) continue
      const room = Math.min(Math.round(cell * metrics.maxRatio), tallestCell(layout, height, metrics))
      const area = cell * room
      if (!best || area > best.area || (area === best.area && cell > best.layout.cell)) best = { layout, room, area }
    }
  }
  if (!best) {
    // Nothing fits: the smallest page, in the columns that scroll least.
    let shortest = pageAt(1, metrics.minCell)
    for (let columns = 2; columns <= most; columns += 1) {
      const layout = pageAt(columns, metrics.minCell)
      if (layout.packed.height < shortest.packed.height) shortest = layout
    }
    return { ...shortest, fits: false }
  }

  // Grow the pages into the spare height; packing again may move a folder, so check.
  const { layout } = best
  for (let cellHeight = best.room; cellHeight > layout.cellHeight; cellHeight -= 1) {
    const taller = layoutAt(groups, layout.columns, layout.columnWidth, layout.cell, cellHeight, metrics)
    if (fitsIn(taller, height, metrics)) return { ...taller, fits: true }
  }
  return { ...layout, fits: true }
}
