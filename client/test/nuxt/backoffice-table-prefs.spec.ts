import { describe, it, expect, beforeEach } from 'vitest'
import { nextTick, ref } from 'vue'
import { resolveSortState } from '../../lib/backoffice/columns.js'
import { useBackofficeTablePrefs, DENSITIES, PREFS_VERSION } from '../../composables/useBackofficeTablePrefs.js'

/**
 * The backoffice API exposes *named* orderings rather than column+direction, so
 * a header click has to be mapped onto a key. These lock down the cycle so a
 * column can never reach a state the operator cannot click their way out of.
 */
describe('resolveSortState', () => {
  const bothWays = { asc: 'oldest', desc: 'newest' }

  it('returns an inert state for a column with no sort metadata', () => {
    expect(resolveSortState(undefined, 'newest')).toEqual({ direction: null, next: null, nextKey: null })
    expect(resolveSortState(null, 'newest')).toEqual({ direction: null, next: null, nextKey: null })
  })

  it('reports the active direction for the current key', () => {
    expect(resolveSortState(bothWays, 'oldest').direction).toBe('asc')
    expect(resolveSortState(bothWays, 'newest').direction).toBe('desc')
    expect(resolveSortState(bothWays, 'name').direction).toBeNull()
  })

  it('cycles unsorted → asc → desc → unsorted', () => {
    const unsorted = resolveSortState(bothWays, 'name')
    expect(unsorted).toMatchObject({ direction: null, next: 'asc', nextKey: 'oldest' })

    const ascending = resolveSortState(bothWays, unsorted.nextKey)
    expect(ascending).toMatchObject({ direction: 'asc', next: 'desc', nextKey: 'newest' })

    const descending = resolveSortState(bothWays, ascending.nextKey)
    expect(descending).toMatchObject({ direction: 'desc', next: null, nextKey: null })

    // …and back to the table default, so a sort is always reversible.
    expect(resolveSortState(bothWays, descending.nextKey).direction).toBeNull()
  })

  it('skips a direction the endpoint does not expose (descending only)', () => {
    const spec = { desc: 'responses' }

    const unsorted = resolveSortState(spec, 'newest')
    expect(unsorted).toMatchObject({ direction: null, next: 'desc', nextKey: 'responses' })

    const descending = resolveSortState(spec, 'responses')
    expect(descending).toMatchObject({ direction: 'desc', next: null, nextKey: null })
  })

  it('skips a direction the endpoint does not expose (ascending only)', () => {
    const spec = { asc: 'name' }

    expect(resolveSortState(spec, 'newest')).toMatchObject({ direction: null, next: 'asc', nextKey: 'name' })
    expect(resolveSortState(spec, 'name')).toMatchObject({ direction: 'asc', next: null, nextKey: null })
  })

  it('never proposes a next step that leaves the column stuck', () => {
    for (const spec of [{ asc: 'a', desc: 'd' }, { asc: 'a' }, { desc: 'd' }]) {
      const seen = new Set<string | null>()
      let key: string | null = null

      for (let step = 0; step < 5; step += 1) {
        key = resolveSortState(spec, key).nextKey
        seen.add(key)
      }

      // Every cycle must pass back through "no sort applied".
      expect(seen.has(null)).toBe(true)
    }
  })
})

describe('useBackofficeTablePrefs', () => {
  const columns = [
    { accessorKey: 'name', header: 'Name', alwaysVisible: true },
    { accessorKey: 'email', header: 'Email' },
    { accessorKey: 'plan', header: 'Plan' },
    { id: 'actions', header: 'Actions', alwaysVisible: true },
  ]

  beforeEach(() => {
    window.localStorage.clear()
  })

  it('shows every column by default', () => {
    const prefs = useBackofficeTablePrefs('t-default', columns)

    expect(prefs.visibleColumns.value).toHaveLength(4)
    expect(prefs.hiddenCount.value).toBe(0)
    expect(prefs.density.value).toBe('comfortable')
  })

  /**
   * The users tab carries fourteen columns; six of them are acquisition data
   * an operator needs occasionally and scans never. Shipping them folded away
   * is what keeps the default table readable, and it has to be a *default*,
   * not a rule — an operator who unfolds one keeps it unfolded.
   */
  describe('defaultHidden', () => {
    const withDefaults = [
      { accessorKey: 'name', header: 'Name', alwaysVisible: true },
      { accessorKey: 'email', header: 'Email' },
      { accessorKey: 'landing', header: 'Landing', defaultHidden: true },
      { accessorKey: 'source', header: 'Source', defaultHidden: true },
    ]

    it('ships the marked columns hidden on a first visit', () => {
      const prefs = useBackofficeTablePrefs('t-default-hidden', withDefaults)

      expect(prefs.hiddenCount.value).toBe(2)
      expect(prefs.isVisible(withDefaults[1])).toBe(true)
      expect(prefs.isVisible(withDefaults[2])).toBe(false)
    })

    /**
     * Seeded synchronously rather than inside `load`, so the first paint is
     * already the lean table instead of the wide one collapsing a tick later.
     */
    it('applies the default before any storage is read', () => {
      const prefs = useBackofficeTablePrefs('t-default-sync', withDefaults)

      expect(prefs.hidden.value).toEqual(['landing', 'source'])
    })

    it('lets a stored choice override the shipped default in both directions', () => {
      window.localStorage.setItem(
        'formy:backoffice:table:t-default-stored',
        JSON.stringify({ version: PREFS_VERSION, hidden: ['email'], density: 'comfortable' }),
      )

      const prefs = useBackofficeTablePrefs('t-default-stored', withDefaults)
      prefs.load()

      expect(prefs.isVisible(withDefaults[1])).toBe(false)
      expect(prefs.isVisible(withDefaults[2])).toBe(true)
    })

    it('treats a stored empty selection as "show everything", not as "no preference"', () => {
      window.localStorage.setItem(
        'formy:backoffice:table:t-default-empty',
        JSON.stringify({ version: PREFS_VERSION, hidden: [] }),
      )

      const prefs = useBackofficeTablePrefs('t-default-empty', withDefaults)
      prefs.load()

      expect(prefs.hiddenCount.value).toBe(0)
    })

    /**
     * The whole point of shipping new defaults is that the people who already
     * use the table get them. A stored preference from before the release is
     * not a rejection of a default that did not exist yet, so the new hides are
     * merged in — and the operator's own hides are kept, not replaced.
     */
    describe('migration', () => {
      it('can migrate one table without changing the version of other tables', () => {
        window.localStorage.setItem(
          'formy:backoffice:table:users',
          JSON.stringify({ version: PREFS_VERSION, hidden: ['email'], density: 'compact' }),
        )
        const users = useBackofficeTablePrefs('users', withDefaults, { version: 3 })
        users.load()
        expect(users.hidden.value).toEqual(['email', 'landing', 'source'])
        expect(users.density.value).toBe('compact')
        expect(JSON.parse(window.localStorage.getItem('formy:backoffice:table:users') || '{}').version).toBe(3)

        const other = useBackofficeTablePrefs('other', withDefaults)
        other.load()
        expect(JSON.parse(window.localStorage.getItem('formy:backoffice:table:other') || '{}').version).toBe(PREFS_VERSION)
      })

      it('folds newly-default-hidden columns into a pre-version preference', () => {
        window.localStorage.setItem(
          'formy:backoffice:table:t-migrate',
          JSON.stringify({ hidden: ['email'] }),
        )

        const prefs = useBackofficeTablePrefs('t-migrate', withDefaults)
        prefs.load()

        expect([...prefs.hidden.value].sort()).toEqual(['email', 'landing', 'source'])
      })

      it('migrates a pre-version "show all columns" too', () => {
        window.localStorage.setItem(
          'formy:backoffice:table:t-migrate-empty',
          JSON.stringify({ hidden: [] }),
        )

        const prefs = useBackofficeTablePrefs('t-migrate-empty', withDefaults)
        prefs.load()

        expect([...prefs.hidden.value].sort()).toEqual(['landing', 'source'])
      })

      /**
       * The migration has to be recorded even when nothing else changed, or an
       * operator who unfolds a column gets it re-folded on their next visit.
       */
      it('stamps the version on load so it only ever runs once', async () => {
        window.localStorage.setItem(
          'formy:backoffice:table:t-migrate-once',
          JSON.stringify({ hidden: [] }),
        )

        const first = useBackofficeTablePrefs('t-migrate-once', withDefaults)
        first.load()
        first.showAll()
        // The persist watcher is asynchronous, so the write lands on the next
        // tick rather than inside `showAll`.
        await nextTick()

        const second = useBackofficeTablePrefs('t-migrate-once', withDefaults)
        second.load()

        expect(second.hidden.value).toEqual([])
        expect(
          JSON.parse(window.localStorage.getItem('formy:backoffice:table:t-migrate-once') || '{}').version,
        ).toBe(PREFS_VERSION)
      })
    })

    it('never hides an essential column, even when marked', () => {
      const prefs = useBackofficeTablePrefs('t-default-essential', [
        { accessorKey: 'name', header: 'Name', alwaysVisible: true, defaultHidden: true },
        { accessorKey: 'email', header: 'Email' },
      ])

      expect(prefs.hiddenCount.value).toBe(0)
    })
  })

  it('only offers non-essential columns for hiding', () => {
    const prefs = useBackofficeTablePrefs('t-toggleable', columns)

    expect(prefs.toggleableColumns.value.map((c) => c.accessorKey)).toEqual(['email', 'plan'])
  })

  it('refuses to hide an alwaysVisible column', () => {
    const prefs = useBackofficeTablePrefs('t-always', columns)

    prefs.toggle(columns[0])
    prefs.toggle(columns[3])

    expect(prefs.hiddenCount.value).toBe(0)
    expect(prefs.isVisible(columns[0])).toBe(true)
    expect(prefs.isVisible(columns[3])).toBe(true)
  })

  it('toggles a column off and back on', () => {
    const prefs = useBackofficeTablePrefs('t-toggle', columns)

    prefs.toggle(columns[2])
    expect(prefs.isVisible(columns[2])).toBe(false)
    expect(prefs.hiddenCount.value).toBe(1)
    expect(prefs.visibleColumns.value.map((c) => c.accessorKey)).toEqual(['name', 'email', undefined])

    prefs.toggle(columns[2])
    expect(prefs.isVisible(columns[2])).toBe(true)
    expect(prefs.hiddenCount.value).toBe(0)
  })

  it('restores every column with showAll', () => {
    const prefs = useBackofficeTablePrefs('t-showall', columns)

    prefs.toggle(columns[1])
    prefs.toggle(columns[2])
    expect(prefs.hiddenCount.value).toBe(2)

    prefs.showAll()
    expect(prefs.hiddenCount.value).toBe(0)
  })

  it('persists hidden columns and density across instances', async () => {
    const first = useBackofficeTablePrefs('t-persist', columns)
    first.load()
    first.toggle(columns[1])
    first.setDensity('compact')
    await nextTick()

    const second = useBackofficeTablePrefs('t-persist', columns)
    second.load()

    expect(second.isVisible(columns[1])).toBe(false)
    expect(second.density.value).toBe('compact')
  })

  it('stores hidden keys, so a column added later stays visible for existing operators', async () => {
    const first = useBackofficeTablePrefs('t-newcol', columns)
    first.load()
    first.toggle(columns[1])
    await nextTick()

    const laterRelease = [...columns, { accessorKey: 'channel', header: 'Channel' }]
    const second = useBackofficeTablePrefs('t-newcol', laterRelease)
    second.load()

    expect(second.isVisible(laterRelease[4])).toBe(true)
    expect(second.isVisible(columns[1])).toBe(false)
  })

  it('does not overwrite stored prefs before hydration finishes', async () => {
    window.localStorage.setItem(
      'formy:backoffice:table:t-hydrate',
      JSON.stringify({ hidden: ['plan'], density: 'compact' }),
    )

    const prefs = useBackofficeTablePrefs('t-hydrate', columns)
    await nextTick()

    // The persist watcher must not have fired with the pre-load defaults.
    expect(JSON.parse(window.localStorage.getItem('formy:backoffice:table:t-hydrate') as string))
      .toEqual({ hidden: ['plan'], density: 'compact' })

    prefs.load()
    expect(prefs.isVisible(columns[2])).toBe(false)
    expect(prefs.density.value).toBe('compact')
  })

  it('falls back to defaults when the stored entry is corrupt', () => {
    window.localStorage.setItem('formy:backoffice:table:t-corrupt', '{not json')

    const prefs = useBackofficeTablePrefs('t-corrupt', columns)
    prefs.load()

    expect(prefs.hiddenCount.value).toBe(0)
    expect(prefs.density.value).toBe('comfortable')
    expect(prefs.hydrated.value).toBe(true)
  })

  it('ignores an unknown density', () => {
    const prefs = useBackofficeTablePrefs('t-density', columns)

    prefs.setDensity('microscopic')
    expect(prefs.density.value).toBe('comfortable')

    for (const density of DENSITIES) {
      prefs.setDensity(density)
      expect(prefs.density.value).toBe(density)
    }
  })

  /**
   * `UTable` reads its `columns` prop once when it builds the TanStack instance,
   * so filtering that array cannot hide anything after first paint. Hiding has
   * to travel through `v-model:column-visibility`, which the table *does* watch.
   */
  describe('columnVisibility', () => {
    it('projects hidden keys onto the id -> boolean map UTable expects', () => {
      const prefs = useBackofficeTablePrefs('t-vis', columns)

      expect(prefs.columnVisibility.value).toEqual({ name: true, email: true, plan: true, actions: true })

      prefs.toggle({ accessorKey: 'plan' })
      expect(prefs.columnVisibility.value).toEqual({ name: true, email: true, plan: false, actions: true })
    })

    it('accepts a write back from the table and derives hidden from it', () => {
      const prefs = useBackofficeTablePrefs('t-vis-write', columns)

      prefs.columnVisibility.value = { name: true, email: false, plan: false, actions: true }

      expect(prefs.hiddenCount.value).toBe(2)
      expect(prefs.isVisible({ accessorKey: 'email' })).toBe(false)
      expect(prefs.isVisible({ accessorKey: 'plan' })).toBe(false)
      expect(prefs.isVisible({ accessorKey: 'name', alwaysVisible: true })).toBe(true)
    })

    it('stays in step with a reactive column list', () => {
      const reactiveColumns = ref(columns.slice(0, 2))
      const prefs = useBackofficeTablePrefs('t-vis-reactive', reactiveColumns)

      expect(Object.keys(prefs.columnVisibility.value)).toEqual(['name', 'email'])

      reactiveColumns.value = columns
      expect(Object.keys(prefs.columnVisibility.value)).toEqual(['name', 'email', 'plan', 'actions'])
    })
  })

  it('tracks a reactive column list', () => {
    const reactiveColumns = ref(columns.slice(0, 2))
    const prefs = useBackofficeTablePrefs('t-reactive', reactiveColumns)

    expect(prefs.visibleColumns.value).toHaveLength(2)

    reactiveColumns.value = columns
    expect(prefs.visibleColumns.value).toHaveLength(4)
  })

  describe('responsive defaults', () => {
    const responsive = [
      ...columns,
      { accessorKey: 'forms', header: 'Forms', defaultHiddenBelow: 640 },
      { accessorKey: 'last_seen', header: 'Last seen', defaultHiddenBelow: 768 },
    ]

    it('keeps rendered state and menu state in agreement across breakpoints', () => {
      const width = ref(390)
      const prefs = useBackofficeTablePrefs('responsive', responsive, { viewportWidth: width })
      expect(prefs.isVisible(responsive[4])).toBe(false)
      expect(prefs.columnVisibility.value.forms).toBe(false)
      width.value = 700
      expect(prefs.columnVisibility.value.forms).toBe(true)
      expect(prefs.columnVisibility.value.last_seen).toBe(false)
      width.value = 1024
      expect(prefs.columnVisibility.value.last_seen).toBe(true)
    })

    it('honors and persists explicit column opt-ins at narrow widths', async () => {
      const width = ref(390)
      const prefs = useBackofficeTablePrefs('responsive', responsive, { viewportWidth: width })
      prefs.load()
      prefs.toggle(responsive[4])
      expect(prefs.columnVisibility.value.forms).toBe(true)
      expect(prefs.columnVisibility.value.last_seen).toBe(false)
      await nextTick()
      const restored = useBackofficeTablePrefs('responsive', responsive, { viewportWidth: width })
      restored.load()
      expect(restored.columnVisibility.value.forms).toBe(true)
      restored.toggle(responsive[4])
      width.value = 1024
      expect(restored.columnVisibility.value.forms).toBe(false)
    })

    it('honors presets and Show all independently of responsive defaults', () => {
      const prefs = useBackofficeTablePrefs('responsive', responsive, { viewportWidth: ref(390) })
      prefs.columnVisibility.value = { ...prefs.columnVisibility.value, last_seen: true }
      expect(prefs.columnVisibility.value.last_seen).toBe(true)
      prefs.showAll()
      expect(prefs.hiddenCount.value).toBe(0)
    })
  })
})
