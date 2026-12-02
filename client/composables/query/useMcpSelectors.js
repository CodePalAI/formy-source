import { computed, toValue, watch } from 'vue'
import { useQuery, useQueryClient } from '@tanstack/vue-query'
import { workspaceApi } from '~/api/workspace'
import { formsApi } from '~/api/forms'
import { projectMcpFields, projectMcpForms, projectMcpWorkspaces } from '~/lib/mcp/selectors.js'

export function useMcpSelectors(session) {
  const app = useNuxtApp()
  const queryClient = useQueryClient()
  const prefix = [...session.key.value.slice(0, 2)]

  function query(parts, enabled, fetch, project) {
    return useQuery({
      queryKey: computed(() => [...session.key.value, 'selection', ...parts.map(toValue)]),
      enabled: computed(() => import.meta.client && session.available.value && !!toValue(enabled)),
      queryFn: ({ signal }) => session.execute(({ token }) => app.runWithContext(() => fetch({
        signal, cache: 'no-store', retry: 0, referrerPolicy: 'no-referrer',
        headers: { Authorization: `Bearer ${token}`, 'Cache-Control': 'no-store' },
        // MCP surfaces render bounded errors, never the general logging/refresh path.
        onResponseError: () => {},
      })).then(project), signal),
      gcTime: 0, staleTime: 0, retry: false,
      refetchOnWindowFocus: false, refetchOnReconnect: false,
      meta: { persist: false },
    })
  }

  function workspaces(enabled = true) {
    return query(['workspaces'], enabled, options => workspaceApi.list(options), projectMcpWorkspaces)
  }

  function forms(workspaceId, page, enabled = true) {
    return query(['forms', workspaceId, page], enabled,
      options => formsApi.list(toValue(workspaceId), { ...options, query: { page: toValue(page), per_page: 20 } }),
      response => projectMcpForms(response, toValue(workspaceId)))
  }

  function fields(workspaceId, formId, enabled = true) {
    return query(['fields', workspaceId, formId], enabled,
      options => formsApi.getById(toValue(formId), options),
      response => projectMcpFields(response, toValue(workspaceId), toValue(formId)))
  }

  function clear() {
    const filter = { queryKey: prefix, predicate: query => query.queryKey[3] === 'selection' }
    void queryClient.cancelQueries(filter)
    queryClient.removeQueries(filter)
  }
  watch(session.generation, clear, { flush: 'sync' })
  return { workspaces, forms, fields }
}
