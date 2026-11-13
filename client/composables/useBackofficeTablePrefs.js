import { computed, ref, unref, watch } from 'vue'

/**
 * Per-table display preferences (visible columns + row density), persisted per
 * browser.
 *
 * The users tab ships fourteen columns. That is the right default for the
 * person auditing acquisition data and completely wrong for the person doing
 * support triage, who wants four columns and no horizontal scrolling. Rather
 * than pick a winner, let each operator carve the table down and keep that
 * choice across sessions.
 *
 * Preferences are stored as the set of *hidden* keys, not visible ones. Storing
 * visible keys would silently hide any column added in a later release from
 * everyone who had ever touched the control.
 */

const STORAGE_PREFIX = 'formy:backoffice:table:'

/**
 * Bumped whenever a table changes which columns it ships hidden.
 *
 * Stored preferences are keyed by table and win over the shipped default, which
 * is right until the default itself changes: an operator who once hid a single
 * column would keep the *old* wide layout forever, and the release that made
 * the table readable would be invisible to exactly the people who had used it
 * most. On a version bump the new defaults are merged into (never over) what
 * they chose, so their own hides survive and the new ones apply once.
 */
export const PREFS_VERSION = 2

export const DENSITIES = ['comfortable', 'compact']

export function useBackofficeTablePrefs(tableId, columns, options = {}) {
  const { defaultDensity = 'comfortable', version = PREFS_VERSION, viewportWidth = Infinity } = options

  /**
   * Columns a table ships hidden. The users tab has more columns than any one
   * operator wants at once, and the ones an acquisition audit needs are noise
   * during support triage — so the low-signal ones start folded away and the
   * column control advertises them. Seeded synchronously (not in `load`) so
   * the first paint is already the lean table rather than the wide one
   * collapsing a tick later.
   */
  const seededHidden = (unref(columns) || [])
    .filter((column) => column.defaultHidden && !column.alwaysVisible)
    .map((column) => column.id || column.accessorKey)
    .filter(Boolean)

  const hidden = ref(seededHidden)
  const shown = ref([])
  const density = ref(defaultDensity)
  const hydrated = ref(false)

  const storageKey = `${STORAGE_PREFIX}${tableId}`

  function load() {
    if (!import.meta.client) return
    try {
      const raw = window.localStorage.getItem(storageKey)
      if (raw) {
        const parsed = JSON.parse(raw)
        // A stored choice always wins over the shipped default, including the
        // empty array an operator produces with "show all columns" — except on
        // a version bump, where this release's newly-folded columns are added
        // to whatever they had already chosen to hide.
        if (Array.isArray(parsed?.hidden)) {
          const stored = parsed.hidden.filter((key) => typeof key === 'string')
          hidden.value = parsed?.version === version
            ? stored
            : [...new Set([...stored, ...seededHidden])]
        }
        if (Array.isArray(parsed?.shown)) {
          shown.value = parsed.shown.filter((key) => typeof key === 'string')
        }
        if (DENSITIES.includes(parsed?.density)) {
          density.value = parsed.density
        }
      }
    } catch {
      // A corrupt entry falls back to defaults rather than breaking the table.
    } finally {
      // Set last: the persist watcher is gated on this, so flipping it before
      // reading would write the defaults straight back over stored prefs.
      hydrated.value = true
      // The version has to be written even when nothing else changed, or every
      // reload re-applies the migration over an operator's later "show all".
      persist()
    }
  }

  function persist() {
    if (!import.meta.client || !hydrated.value) return
    try {
      window.localStorage.setItem(storageKey, JSON.stringify({
        version,
        hidden: hidden.value,
        shown: shown.value,
        density: density.value,
      }))
    } catch {
      // Quota/private-mode: keep the in-memory preference for this session.
    }
  }

  watch([hidden, shown, density], persist, { deep: true })

  const allColumns = computed(() => unref(columns) || [])

  /**
   * Columns an operator is allowed to hide. Anything marked `alwaysVisible`
   * (the identity column, the row actions) stays put — a table with no way to
   * tell rows apart or act on them is not a state worth being able to reach.
   */
  const toggleableColumns = computed(() => allColumns.value.filter((column) => !column.alwaysVisible))

  const visibleColumns = computed(() => allColumns.value.filter(isVisible))

  const hiddenCount = computed(() => allColumns.value.length - visibleColumns.value.length)

  /**
   * Visibility as TanStack's `{ [columnId]: boolean }` map.
   *
   * `UTable` reads its `columns` prop exactly once when it builds the table, so
   * filtering the array we hand it does nothing after first paint. Column
   * visibility has to go through the table's own reactive state instead — hence
   * this projection, which stays derived from `hidden` so there is still only
   * one source of truth.
   */
  const columnVisibility = computed({
    get() {
      const map = {}
      for (const column of allColumns.value) {
        const key = columnKey(column)
        if (key) map[key] = isVisible(column)
      }
      return map
    },
    set(next) {
      hidden.value = Object.entries(next || {})
        .filter(([, visible]) => visible === false)
        .map(([key]) => key)
      shown.value = Object.entries(next || {})
        .filter(([, visible]) => visible === true)
        .map(([key]) => key)
    },
  })

  function columnKey(column) {
    return column.id || column.accessorKey
  }

  function isVisible(column) {
    if (column.alwaysVisible) return true
    const key = columnKey(column)
    if (hidden.value.includes(key)) return false
    // Breakpoints are defaults, not a second visibility system behind the
    // column menu. Explicit shows and presets win, including after reload.
    return shown.value.includes(key) || !(unref(viewportWidth) < column.defaultHiddenBelow)
  }

  function toggle(column) {
    if (column.alwaysVisible) return
    const key = columnKey(column)
    if (isVisible(column)) {
      hidden.value = [...hidden.value, key]
      shown.value = shown.value.filter((entry) => entry !== key)
    } else {
      hidden.value = hidden.value.filter((entry) => entry !== key)
      shown.value = [...shown.value, key]
    }
  }

  function showAll() {
    hidden.value = []
    shown.value = allColumns.value.map(columnKey)
  }

  function setDensity(next) {
    if (DENSITIES.includes(next)) density.value = next
  }

  return {
    hidden,
    density,
    hydrated,
    load,
    visibleColumns,
    columnVisibility,
    toggleableColumns,
    hiddenCount,
    isVisible,
    toggle,
    showAll,
    setDensity,
    columnKey,
  }
}
