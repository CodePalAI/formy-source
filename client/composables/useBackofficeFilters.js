import { computed, onMounted, onScopeDispose, reactive, ref, watch } from 'vue'

/**
 * Filter state for the backoffice list pages.
 *
 * Every list tab used to hand-roll this: a `reactive` bag, a `resetPage()`
 * callback wired onto each control, and (in one case) a bespoke debounce that
 * also delayed pagination. Filters lived only in memory, so a refresh or a
 * shared link dropped the operator back on an unfiltered page 1.
 *
 * This centralises the behaviour:
 *  - seeds from `route.query`, so admin views are refreshable and shareable;
 *  - mirrors state back with `router.replace` (never `push`) so filter tweaks
 *    do not pile up history entries the Back button has to chew through;
 *  - debounces free-text keys only, so typing does not fire a request per
 *    keystroke while dropdowns and paging stay instant;
 *  - returns to page 1 whenever a non-paging filter changes.
 *
 * The URL is only written *after* mount. Calling `router.replace()` during
 * setup starts a second navigation while the first one is still suspended,
 * which is a reliable way to wedge a page transition.
 */
export function useBackofficeFilters(defaults, options = {}) {
  const {
    debounceKeys = ['q'],
    debounceMs = 300,
    syncUrl = true,
    // Keys that should not count towards "the operator narrowed this list".
    controlKeys = ['page', 'per_page'],
  } = options

  const route = useRoute()
  const router = useRouter()
  const filterPath = route.path
  const keys = Object.keys(defaults)
  const isMounted = ref(false)
  let debounceTimer = null
  let incomingQuery = null
  const pendingWrites = new Set()
  // Keys the operator changed that are waiting on an internal `page` reset to
  // land, so the re-entrant watcher pass can still see them.
  let carriedKeys = []

  function coerce(key, raw) {
    if (typeof defaults[key] === 'number') {
      const parsed = Number(raw)
      return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : defaults[key]
    }
    return raw === undefined || raw === null ? defaults[key] : String(raw)
  }

  function fromQuery(query) {
    const next = { ...defaults }
    for (const key of keys) {
      const raw = Array.isArray(query[key]) ? query[key][0] : query[key]
      if (raw === undefined) continue
      next[key] = coerce(key, raw)
    }
    return next
  }

  const filters = reactive(fromQuery(route.query))
  const params = ref({ ...filters })

  function apply(next) {
    params.value = { ...next }
  }

  function signature(values) {
    return JSON.stringify(keys.map((key) => values[key]))
  }

  function writeQuery(next) {
    if (!syncUrl || !isMounted.value || route.path !== filterPath) return

    const query = { ...route.query }
    for (const key of keys) {
      const value = next[key]
      if (value === defaults[key] || value === '' || value === null || value === undefined) delete query[key]
      else query[key] = String(value)
    }

    const sameLength = Object.keys(query).length === Object.keys(route.query).length
    if (sameLength && Object.keys(query).every((key) => String(route.query[key]) === String(query[key]))) return

    const written = signature(fromQuery(query))
    pendingWrites.add(written)
    Promise.resolve(router.replace({ query }))
      .catch((error) => console.error('Unable to synchronize backoffice filters with the URL.', error))
      .finally(() => pendingWrites.delete(written))
  }

  watch(() => route.query, (query) => {
    if (!syncUrl || !isMounted.value || route.path !== filterPath) return
    const next = fromQuery(query)
    const nextSignature = signature(next)
    // A delayed echo of our own navigation must not overwrite newer typing.
    if (pendingWrites.has(nextSignature)) return

    clearTimeout(debounceTimer)
    carriedKeys = []
    incomingQuery = nextSignature
    Object.assign(filters, next)
    apply(next)
  }, { flush: 'sync' })

  watch(
    () => ({ ...filters }),
    (next, previous) => {
      if (incomingQuery !== null) {
        const isIncoming = signature(next) === incomingQuery
        incomingQuery = null
        if (isIncoming) return
      }
      const changed = keys.filter((key) => next[key] !== previous?.[key])
      if (!changed.length) return

      // Narrowing the list while on page 7 would show an empty page, so bounce
      // to the first page. The reset re-enters this watcher with `changed` of
      // just ['page'], which would take the immediate path and fire a request
      // carrying a half-typed search term; carry the original keys across so
      // the debounce decision is still made on what the operator actually
      // changed.
      const pending = carriedKeys.length ? [...new Set([...carriedKeys, ...changed])] : changed
      carriedKeys = []

      if ('page' in defaults && next.page !== 1 && pending.some((key) => key !== 'page')) {
        carriedKeys = pending.filter((key) => key !== 'page')
        filters.page = 1
        return
      }

      clearTimeout(debounceTimer)

      if (pending.some((key) => debounceKeys.includes(key) && next[key] !== defaults[key])) {
        debounceTimer = setTimeout(() => {
          const snapshot = { ...filters }
          apply(snapshot)
          writeQuery(snapshot)
        }, debounceMs)
        return
      }

      apply(next)
      writeQuery(next)
    },
  )

  onMounted(() => {
    isMounted.value = true
    // Reflect any URL-seeded state that differs from the defaults.
    writeQuery({ ...filters })
  })

  onScopeDispose(() => clearTimeout(debounceTimer))

  const activeKeys = computed(() => keys.filter((key) => !controlKeys.includes(key) && filters[key] !== defaults[key]))
  const isFiltered = computed(() => activeKeys.value.length > 0)

  function reset() {
    for (const key of keys) filters[key] = defaults[key]
  }

  return { filters, params, isFiltered, activeFilterCount: computed(() => activeKeys.value.length), reset }
}
