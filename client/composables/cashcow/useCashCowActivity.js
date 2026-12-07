import { cashcowErrorCode } from './useCashCowApp'
import { readableMessage } from '~/lib/server-message'
import { pathSegment } from '~/lib/api/path-segment.js'

/*
 * What happened to each paying customer, newest first, a page at a time.
 */
export function useCashCowActivity(app) {
  const items = ref([])
  const filter = ref('all')
  const page = ref(1)
  const hasMore = ref(false)
  const attention = ref(0)
  const loading = ref(true)
  const loadingMore = ref(false)
  const failed = ref(false)
  let generation = 0

  function fetchPage(pageNumber) {
    return app.api.get('/activity', { query: { filter: filter.value, page: pageNumber } })
  }

  function adopt(payload, append) {
    const incoming = payload?.items || []
    items.value = append ? [...items.value, ...incoming.filter((item) => !items.value.some((known) => known.id === item.id))] : incoming
    hasMore.value = Boolean(payload?.has_more)
    page.value = payload?.page || 1
    attention.value = payload?.counts?.attention ?? attention.value
  }

  function load(nextFilter = filter.value) {
    filter.value = nextFilter
    const mine = ++generation
    loading.value = true
    failed.value = false
    return fetchPage(1)
      .then((payload) => {
        if (mine === generation) adopt(payload, false)
      })
      .catch((error) => {
        if (mine !== generation) return
        if (cashcowErrorCode(error) === 'session_expired') {
          app.fail('session_expired')
          return
        }
        failed.value = true
      })
      .finally(() => {
        if (mine === generation) loading.value = false
      })
  }

  /** Quietly, on coming back to the tab: the first page only, nothing jumps. */
  function refresh() {
    if (loading.value || loadingMore.value) return Promise.resolve()
    const mine = ++generation
    return fetchPage(1)
      .then((payload) => {
        if (mine !== generation) return
        if (page.value > 1) {
          const fresh = payload?.items || []
          items.value = [...fresh, ...items.value.filter((item) => !fresh.some((known) => known.id === item.id))]
          attention.value = payload?.counts?.attention ?? attention.value
        } else {
          adopt(payload, false)
        }
      })
      .catch(() => {})
  }

  function loadMore() {
    if (!hasMore.value || loadingMore.value) return Promise.resolve()
    const mine = generation
    loadingMore.value = true
    return fetchPage(page.value + 1)
      .then((payload) => {
        if (mine === generation) adopt(payload, true)
      })
      .catch(() => {
        // The button stays; another press tries again.
      })
      .finally(() => {
        loadingMore.value = false
      })
  }

  async function retry(item) {
    return app.api.post(`/activity/${pathSegment(item.id)}/retry`, {})
      .then((payload) => {
        const index = items.value.findIndex((known) => known.id === item.id)
        if (index >= 0 && payload?.item) items.value.splice(index, 1, payload.item)
        if (item.status === 'failed') attention.value = Math.max(0, attention.value - 1)
        return payload?.item
      })
      .catch((error) => {
        if (cashcowErrorCode(error) === 'session_expired') app.fail('session_expired')
        throw error
      })
  }

  return { items, filter, page, hasMore, attention, loading, loadingMore, failed, load, refresh, loadMore, retry }
}

export function activityError(error) {
  return readableMessage(error?.data?.message) || 'לא הצלחנו לשלוח שוב. בדקו את החיבור לאינטרנט ונסו שוב.'
}

/** One short word for where an order stands, and the tone to show it in. */
export function activityBadge(item) {
  const steps = item.steps || {}
  if (item.status === 'completed_on_store') return { label: 'מולא בעמוד התודה', tone: 'success' }
  if (item.status === 'failed') return { label: 'דורש טיפול', tone: 'warning' }
  if (item.status === 'skipped') return { label: 'לא נשלח', tone: 'neutral' }
  if (item.status === 'queued' || item.status === 'sending') return { label: 'ממתין לשליחה', tone: 'info' }
  if (steps.completed_at) return { label: item.mode === 'sign' ? 'נחתם' : 'מולא', tone: 'success' }
  if (steps.opened_at) return { label: 'נפתח', tone: 'info' }
  return { label: 'נשלח', tone: 'info' }
}
