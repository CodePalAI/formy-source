import { computed } from 'vue'

/**
 * Shared open state and "recently visited" memory for the backoffice command
 * palette.
 *
 * The palette lives once, in `pages/admin.vue`, but anything inside the console
 * needs to be able to open it — the header button, the `Cmd/Ctrl+K` shortcut,
 * and the empty-state hints. Routing that through `useState` keeps a single
 * source of truth without a bus or prop drilling, and avoids the SSR
 * cross-request leak a module-scoped `ref` would introduce.
 */

const RECENTS_KEY = 'formy:backoffice:recents'
const RECENTS_LIMIT = 6

export function useBackofficeCommandPalette() {
  const isOpen = useState('backoffice-command-palette-open', () => false)

  function open() {
    isOpen.value = true
  }

  function close() {
    isOpen.value = false
  }

  function toggle() {
    isOpen.value = !isOpen.value
  }

  return { isOpen, open, close, toggle }
}

/**
 * Recently opened palette destinations, persisted per browser.
 *
 * Kept deliberately small and dumb: an entry is `{ id, label, suffix, icon, to }`
 * — everything the palette needs to re-render the row without another lookup.
 * Storage is best-effort; a disabled/full localStorage degrades to an in-memory
 * list for the session rather than throwing inside a render path.
 */
export function useBackofficeRecents() {
  const entries = useState('backoffice-command-palette-recents', () => [])
  const hydrated = useState('backoffice-command-palette-recents-hydrated', () => false)

  function load() {
    if (hydrated.value || !import.meta.client) return
    hydrated.value = true

    try {
      const raw = window.localStorage.getItem(RECENTS_KEY)
      if (!raw) return
      const parsed = JSON.parse(raw)
      if (Array.isArray(parsed)) {
        entries.value = parsed
          .filter((entry) => entry && typeof entry.id === 'string' && typeof entry.to === 'string')
          .slice(0, RECENTS_LIMIT)
      }
    } catch {
      // Corrupt or unreadable storage is not worth surfacing to an operator.
      entries.value = []
    }
  }

  function persist() {
    if (!import.meta.client) return
    try {
      window.localStorage.setItem(RECENTS_KEY, JSON.stringify(entries.value))
    } catch {
      // Quota or private-mode failures keep the in-memory list only.
    }
  }

  function remember(entry) {
    if (!entry?.id || !entry?.to) return
    const next = [
      { id: entry.id, label: entry.label, suffix: entry.suffix, icon: entry.icon, to: entry.to },
      ...entries.value.filter((existing) => existing.id !== entry.id),
    ].slice(0, RECENTS_LIMIT)

    entries.value = next
    persist()
  }

  function clear() {
    entries.value = []
    persist()
  }

  return {
    recents: computed(() => entries.value),
    load,
    remember,
    clear,
  }
}
