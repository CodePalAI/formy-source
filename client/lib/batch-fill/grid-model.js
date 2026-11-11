/**
 * The batch fill grid's editing model, kept free of Vue so it can be tested on
 * its own: where the active cell goes for a key, what a paste writes, and the
 * undo history of the list being edited.
 *
 * Cells are addressed as { row, col } in the grid's own reading order. Column
 * 0 is the first column a reader meets, which in RTL is the rightmost on
 * screen, so "the next column" is ArrowLeft in Hebrew and ArrowRight in
 * English.
 */

/**
 * @param {{ row: number, col: number }} cursor
 * @param {KeyboardEvent|{ key: string, ctrlKey?: boolean, metaKey?: boolean }} event
 * @param {{ rows: number, cols: number, rtl: boolean, pageSize?: number }} size
 * @returns {{ row: number, col: number }|null} the new cursor, or null when the key is not a move
 */
export function moveCursor(cursor, event, { rows, cols, rtl, pageSize = 10 }) {
  if (rows < 1 || cols < 1) return null
  const jump = event.ctrlKey || event.metaKey
  const next = { row: cursor.row, col: cursor.col }
  const forward = rtl ? 'ArrowLeft' : 'ArrowRight'
  const back = rtl ? 'ArrowRight' : 'ArrowLeft'

  switch (event.key) {
    case 'ArrowDown': next.row = jump ? rows - 1 : cursor.row + 1; break
    case 'ArrowUp': next.row = jump ? 0 : cursor.row - 1; break
    case forward: next.col = jump ? cols - 1 : cursor.col + 1; break
    case back: next.col = jump ? 0 : cursor.col - 1; break
    case 'Home':
      next.col = 0
      if (jump) next.row = 0
      break
    case 'End':
      next.col = cols - 1
      if (jump) next.row = rows - 1
      break
    case 'PageDown': next.row = cursor.row + pageSize; break
    case 'PageUp': next.row = cursor.row - pageSize; break
    default: return null
  }

  return {
    row: Math.min(rows - 1, Math.max(0, next.row)),
    col: Math.min(cols - 1, Math.max(0, next.col)),
  }
}

/**
 * Whether a key press starts typing into the active cell: one printable
 * character, without a modifier that makes it a shortcut.
 */
export function startsTyping(event) {
  return typeof event.key === 'string'
    && event.key.length === 1
    && !event.ctrlKey && !event.metaKey && !event.altKey
}

/**
 * Write a pasted block of cells into the rows, starting at a cell, over the
 * editable columns. Rows past the end are left out (`overflow` says how many)
 * rather than invented: adding rows is a decision, not a side effect of a
 * paste that was one line too long.
 *
 * @param {Array<{ key: string, values: Record<string, any> }>} rows
 * @param {{ row: number, col: number }} start
 * @param {string[][]} block
 * @param {Array<string|null>} columnIds field id per grid column, null where not editable
 * @returns {{ rows: Array<object>, changed: Array<{ key: string, field: string, before: any, after: any }>, overflow: number }}
 */
export function applyBlock(rows, start, block, columnIds) {
  const next = rows.map(row => ({ ...row, values: { ...row.values } }))
  const changed = []
  let overflow = 0

  block.forEach((cells, r) => {
    const target = next[start.row + r]
    if (!target) {
      overflow += 1
      return
    }
    cells.forEach((cell, c) => {
      const field = columnIds[start.col + c]
      if (!field) return
      const before = target.values[field]
      const after = cell === '' ? undefined : cell
      if (String(before ?? '') === String(after ?? '')) return
      if (after === undefined) delete target.values[field]
      else target.values[field] = after
      changed.push({ key: target.key, field, before, after })
    })
  })

  return { rows: next, changed, overflow }
}

/**
 * A paste into the grid as it is shown. The grid's row index counts the rows
 * it shows, which a search narrows, so the block is laid over those rows, by
 * key, and never over rows the search hides.
 *
 * @param {Array<{ key: string, values: Record<string, any> }>} shown the rows on screen, in order
 * @param {{ row: number, col: number }} start
 * @param {string[][]} block
 * @param {Array<string|null>} columnIds
 */
export function applyBlockToShown(shown, start, block, columnIds) {
  return applyBlock(shown.slice(start.row, start.row + block.length), { row: 0, col: start.col }, block, columnIds)
}

/**
 * Undo and redo over whole states of the list being edited. A snapshot is
 * small (a 1,000-row list is a few hundred kilobytes), and whole states make
 * every destructive edit undoable the same way: a deleted row, a cleared
 * column, a paste that overwrote twenty cells.
 */
export function createHistory(limit = 50) {
  const past = []
  const future = []

  return {
    push(snapshot) {
      past.push(cloneState(snapshot))
      if (past.length > limit) past.shift()
      future.length = 0
    },
    undo(current) {
      if (past.length === 0) return null
      future.push(cloneState(current))
      return past.pop()
    },
    redo(current) {
      if (future.length === 0) return null
      past.push(cloneState(current))
      return future.pop()
    },
    clear() {
      past.length = 0
      future.length = 0
    },
    get canUndo() { return past.length > 0 },
    get canRedo() { return future.length > 0 },
  }
}

/**
 * A copy of a list state. The state is plain JSON (text, numbers, booleans and
 * the arrays a multi-select holds), but it is read out of a reactive draft, so
 * a value can arrive as a Vue proxy, which `structuredClone` refuses.
 */
function cloneState(value) {
  return JSON.parse(JSON.stringify(value))
}

/** A fresh client-side row key, the identity the server keeps across saves. */
export function newRowKey() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID()
  // Not reached in any supported browser; keeps the function total in tests.
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = Math.random() * 16 | 0
    return (c === 'x' ? r : (r & 0x3 | 0x8)).toString(16)
  })
}
