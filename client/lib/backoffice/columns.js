import { h } from 'vue'
import BackofficeColumnHeader from '~/components/backoffice/BackofficeColumnHeader.vue'

/**
 * Turns plain `UTable` column definitions into sortable ones.
 *
 * The backoffice API does not take `column` + `direction`; each endpoint
 * publishes a whitelist of named orderings (`newest`, `last_seen`, `responses`).
 * That is a better contract — it keeps arbitrary column names out of the query
 * builder — but it means the UI has to map a header click onto a key rather
 * than flipping a direction.
 *
 * A column opts in with `sort: { asc, desc }`, either of which may be omitted
 * when the API only offers that column in one direction. Clicking cycles
 * through the directions it does offer and then back to the table's default,
 * so there is always a way to undo a sort without reloading.
 */

export function resolveSortState(spec, current) {
  if (!spec) return { direction: null, next: null, nextKey: null }

  const { asc = null, desc = null } = spec
  const direction = current && current === asc ? 'asc' : (current && current === desc ? 'desc' : null)

  // Cycle order: unsorted → asc → desc → unsorted, skipping any direction the
  // endpoint does not expose for this column.
  const cycle = [
    { direction: 'asc', key: asc },
    { direction: 'desc', key: desc },
    { direction: null, key: null },
  ].filter((step) => step.key !== null || step.direction === null)

  const currentIndex = cycle.findIndex((step) => step.direction === direction)
  const next = cycle[(currentIndex + 1) % cycle.length]

  return { direction, next: next.direction, nextKey: next.key }
}

/**
 * @param {Array} columns  UTable column defs, optionally carrying `sort`.
 * @param {object} options
 * @param {string|null|(() => string|null)} options.current  The active sort key,
 *   or a getter for it. Prefer the getter: see the note on the header below.
 * @param {(key: string|null) => void} options.onSort  Applies a new sort key.
 */
export function withSortableHeaders(columns, { current, onSort }) {
  const readCurrent = typeof current === 'function' ? current : () => current

  return columns.map((column) => {
    if (!column.sort) return column

    const label = column.header

    return {
      ...column,
      // Resolved on every render rather than once, up front. `UTable` reads its
      // `columns` prop a single time when it builds the TanStack instance, so a
      // pre-computed direction would freeze the indicator at whatever the sort
      // was on first paint — and, worse, pin `onSort` to that first step, making
      // the cycle a dead end. Reading through the getter here keeps the header
      // honest and registers the dependency on the table's own render effect.
      header: () => {
        const { direction, next, nextKey } = resolveSortState(column.sort, readCurrent())

        return h(BackofficeColumnHeader, {
          label,
          direction,
          nextDirection: next,
          onSort: () => onSort(nextKey),
        })
      },
    }
  })
}
