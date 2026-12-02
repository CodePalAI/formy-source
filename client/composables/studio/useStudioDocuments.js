import { computed, onScopeDispose, ref, shallowRef, toValue } from 'vue'
import { useQuery, useQueryClient } from '@tanstack/vue-query'
import { studioApi } from '~/api/studio'
import { normalizeDocument, normalizeExport, normalizeExports, normalizePage, normalizeRun } from '~/lib/studio/normalize'
import { readableServerMessage } from '~/lib/server-message'
import { retryWhileStarting, startingRetryDelay } from '~/lib/studio/power'

/** One document with its whole version history. */
export function useStudioDocument(workspaceId, documentId) {
  const queryClient = useQueryClient()
  const wsId = computed(() => toValue(workspaceId) ?? null)
  const id = computed(() => toValue(documentId) ?? null)
  const key = computed(() => ['studio', wsId.value, 'document', id.value])

  const query = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => studioApi.documents.get(wsId.value, id.value, { signal }),
    enabled: computed(() => Boolean(wsId.value && id.value)),
    // Runs change documents in the background; a page opened again re-reads.
    staleTime: 10_000,
    retry: (count, cause) => count < 2 && ![403, 404].includes(Number(cause?.status ?? cause?.statusCode)),
    refetchInterval: current => (current?.state?.data?.document?.status === 'inspecting' ? 4000 : false),
  })

  const document = computed(() => normalizeDocument(query.data.value))
  const notFound = computed(() => [403, 404].includes(Number(query.error.value?.status ?? query.error.value?.statusCode)))

  function rollback(versionId) {
    return studioApi.documents.rollback(wsId.value, id.value, versionId).then((response) => {
      queryClient.invalidateQueries({ queryKey: key.value })
      queryClient.invalidateQueries({ queryKey: ['studio', wsId.value, 'documents'] })
      return response
    })
  }

  function remove() {
    return studioApi.documents.remove(wsId.value, id.value).then((response) => {
      queryClient.invalidateQueries({ queryKey: ['studio', wsId.value, 'documents'] })
      return response
    })
  }

  return { query, document, notFound, rollback, remove }
}

/**
 * Page images of one version, for the document preview. The engine draws
 * them, so while it wakes (a 503 `studio_starting`) they are asked again when
 * the server says, for a few minutes, under the shell's waking banner.
 */
export function useStudioVersionPages(workspaceId, documentId, versionId) {
  const wsId = computed(() => toValue(workspaceId) ?? null)
  const id = computed(() => toValue(documentId) ?? null)
  const version = computed(() => toValue(versionId) ?? null)

  const query = useQuery({
    queryKey: computed(() => ['studio', wsId.value, 'document', id.value, 'pages', version.value]),
    queryFn: ({ signal }) => studioApi.documents.pages(wsId.value, id.value, version.value, { signal }),
    enabled: computed(() => Boolean(wsId.value && id.value && version.value)),
    staleTime: 5 * 60_000,
    retry: retryWhileStarting((count, cause) => count < 1 && Number(cause?.status ?? cause?.statusCode) !== 404),
    retryDelay: startingRetryDelay,
  })

  const pages = computed(() => (Array.isArray(query.data.value?.pages)
    ? query.data.value.pages
      .map((page, index) => ({
        page: Number(page.page) || index + 1,
        url: page.url ?? (page.b64 ? `data:image/png;base64,${page.b64}` : null),
        width: Number(page.width) || null,
        height: Number(page.height) || null,
      }))
      .filter(page => page.url)
    : []))

  return { query, pages }
}

/** The run history, newest first. */
export function useStudioRuns(workspaceId, page) {
  const wsId = computed(() => toValue(workspaceId) ?? null)
  const params = computed(() => ({ page: toValue(page) || 1 }))

  const query = useQuery({
    queryKey: computed(() => ['studio', wsId.value, 'runs', params.value]),
    queryFn: ({ signal }) => studioApi.runs.list(wsId.value, params.value, { signal }),
    enabled: computed(() => Boolean(wsId.value)),
    placeholderData: previous => previous,
    staleTime: 10_000,
    refetchInterval: (current) => {
      const rows = current?.state?.data?.data
      return Array.isArray(rows) && rows.some(run => ['planning', 'running', 'previewing'].includes(run?.status)) ? 5000 : false
    },
  })

  const pageData = computed(() => normalizePage(query.data.value))

  return {
    query,
    runs: computed(() => pageData.value.items.map(normalizeRun).filter(Boolean)),
    total: computed(() => pageData.value.total),
    lastPage: computed(() => pageData.value.lastPage),
    perPage: computed(() => pageData.value.perPage),
  }
}

const EXPORT_POLL_MS = 2000

const exportDone = record => record?.status === 'ready' || record?.status === 'failed'

/**
 * A ZIP of the library, built in the background: start it, watch it, get a
 * short-lived link. Same shape as the dashboard's bulk PDF export. A library
 * larger than one ZIP holds comes as numbered parts, each watched and
 * downloaded on its own; `job` is the first (or only) one.
 */
export function useStudioExport() {
  const { locale } = useI18n()
  const state = ref('idle')
  const parts = shallowRef([])
  const error = shallowRef(null)

  let generation = 0
  let timer = null

  function stop() {
    generation++
    clearTimeout(timer)
    timer = null
  }

  function reset() {
    stop()
    state.value = 'idle'
    parts.value = []
    error.value = null
  }

  /** Records the parts; true once every one of them is ready or failed. */
  function settle(records) {
    parts.value = records
    if (!records.every(exportDone)) return false
    state.value = records.every(record => record.status === 'ready') ? 'ready' : 'failed'
    error.value = null
    return true
  }

  function fail(cause, token) {
    if (token !== generation) return
    state.value = 'failed'
    error.value = readableServerMessage(cause, { locale: locale.value })
  }

  function poll(workspaceId, token) {
    if (token !== generation) return Promise.resolve()

    return Promise.all(parts.value.map(record => exportDone(record)
      ? record
      : studioApi.exports.get(workspaceId, record.id).then(response => normalizeExport(response) ?? record)))
      .then((records) => {
        if (token !== generation || settle(records)) return
        timer = setTimeout(() => poll(workspaceId, token), EXPORT_POLL_MS)
      })
      .catch(cause => fail(cause, token))
  }

  function run(workspaceId, payload) {
    stop()
    const token = ++generation
    state.value = 'starting'
    error.value = null
    parts.value = []

    // `split`: a library larger than one ZIP comes as parts rather than refused.
    return studioApi.exports.create(workspaceId, { ...payload, split: true })
      .then((response) => {
        if (token !== generation) return
        const records = normalizeExports(response)

        if (!records.length || records.some(record => !record.id)) {
          parts.value = records
          state.value = 'failed'
          return
        }
        if (settle(records)) return
        state.value = 'running'
        return poll(workspaceId, token)
      })
      .catch(cause => fail(cause, token))
  }

  onScopeDispose(stop)

  return {
    state,
    job: computed(() => parts.value[0] ?? null),
    parts,
    error,
    busy: computed(() => ['starting', 'running'].includes(state.value)),
    run,
    reset,
    stop,
  }
}

/**
 * Opens a temporary download link. The API answers with `{ url }` because the
 * app authenticates with a header a plain link cannot carry.
 */
export function openDownload(url, filename) {
  if (!url || !import.meta.client) return
  const link = document.createElement('a')
  link.href = url
  link.rel = 'noopener'
  if (filename) link.download = filename
  if (!url.startsWith('data:') && !url.startsWith('blob:')) link.target = '_blank'
  document.body.appendChild(link)
  link.click()
  link.remove()
}
