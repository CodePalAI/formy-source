import { computed, toValue } from 'vue'
import { useQuery, useQueryClient } from '@tanstack/vue-query'
import { studioApi } from '~/api/studio'
import { normalizeTemplate, normalizeTemplates } from '~/lib/studio/templates'

const ANALYSING_POLL_MS = 1500
// A new template's picture is drawn in the background, a few seconds after it is saved.
const THUMBNAIL_POLL_MS = 3000
const THUMBNAIL_WAIT_MS = 2 * 60 * 1000

/** Whether the list is worth asking again soon: a file being read, or a new picture on its way. */
export function templatesPollInterval(templates, now = Date.now()) {
  if (templates.some(template => template.status === 'analyzing')) return ANALYSING_POLL_MS
  const drawing = templates.some(template => template.status === 'ready' && !template.thumbnailUrl
    && template.updatedAt && now - Date.parse(template.updatedAt) < THUMBNAIL_WAIT_MS)
  return drawing ? THUMBNAIL_POLL_MS : false
}

/** The workspace's templates, kept fresh while any of them is still being analysed. */
export function useStudioTemplates(workspaceId) {
  const queryClient = useQueryClient()
  const wsId = computed(() => toValue(workspaceId) ?? null)
  const key = computed(() => ['studio', wsId.value, 'templates'])
  const query = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => studioApi.templates.list(wsId.value, { signal }),
    enabled: computed(() => Boolean(wsId.value)),
    retry: (count, cause) => count < 2 && Number(cause?.status ?? cause?.statusCode ?? 0) !== 403,
    refetchInterval: current => templatesPollInterval(normalizeTemplates(current?.state?.data)),
  })
  const templates = computed(() => normalizeTemplates(query.data.value))

  function refresh() {
    return queryClient.invalidateQueries({ queryKey: key.value })
  }

  const run = call => call.then((response) => {
    refresh()
    return response
  })

  return {
    query,
    templates,
    refresh,
    rename: (id, name) => run(studioApi.templates.update(wsId.value, id, { name_he: name })),
    setDefault: id => run(studioApi.templates.update(wsId.value, id, { is_default: true })),
    duplicate: id => run(studioApi.templates.duplicate(wsId.value, id)),
    replaceFile: (id, file) => run(studioApi.templates.replaceFile(wsId.value, id, file)),
    remove: id => run(studioApi.templates.remove(wsId.value, id)),
  }
}

/** One template with its pages and parts, polled while it is being analysed. */
export function useStudioTemplate(workspaceId, templateId) {
  const wsId = computed(() => toValue(workspaceId) ?? null)
  const id = computed(() => toValue(templateId) ?? null)
  const query = useQuery({
    queryKey: computed(() => ['studio', wsId.value, 'templates', id.value]),
    queryFn: ({ signal }) => studioApi.templates.get(wsId.value, id.value, { signal }),
    enabled: computed(() => Boolean(wsId.value && id.value)),
    retry: (count, cause) => count < 2 && ![403, 404].includes(Number(cause?.status ?? cause?.statusCode ?? 0)),
    refetchInterval: current => (current?.state?.data?.template?.status === 'analyzing' ? ANALYSING_POLL_MS : false),
  })
  const template = computed(() => normalizeTemplate(query.data.value?.template))
  return { query, template }
}
