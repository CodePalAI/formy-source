import { computed, onScopeDispose, toValue, watch } from 'vue'
import { useMutation, useQuery, useQueryClient } from '@tanstack/vue-query'
import { mcpApi } from '~/api/mcp'
import { useMcpSession } from '~/composables/mcp/useMcpSession'
import { isMcpAuthorityReduction } from '~/lib/mcp/authority.js'
import { mcpError } from '~/lib/mcp/errors.js'

export function useMcpConnections(existingSession = null) {
  const session = existingSession || useMcpSession()
  const queryClient = useQueryClient()
  const prefix = session.key.value.slice(0, 2)
  const defaults = { retry: false, gcTime: 0, staleTime: 0, refetchOnWindowFocus: false, refetchOnReconnect: false, meta: { persist: false } }
  const queryKey = (...parts) => computed(() => [...session.key.value, 'connections', ...parts.map(toValue)])

  function list(page, { enabled = true, refetchInterval = false, refetchOnWindowFocus = false } = {}) {
    return useQuery({
      ...defaults,
      refetchInterval,
      refetchOnWindowFocus,
      queryKey: queryKey('list', page),
      queryFn: ({ signal }) => session.execute(options => mcpApi.list(toValue(page), options), signal),
      enabled: computed(() => import.meta.client && session.available.value && !!toValue(enabled)),
    })
  }

  function detail(id, { enabled = true } = {}) {
    return useQuery({
      ...defaults,
      queryKey: queryKey('detail', id),
      queryFn: ({ signal }) => session.execute(options => mcpApi.detail(toValue(id), options), signal),
      enabled: computed(() => import.meta.client && session.available.value && !!toValue(id) && !!toValue(enabled)),
    })
  }

  function invalidate() {
    return queryClient.invalidateQueries({ queryKey: [...session.key.value, 'connections'] })
  }

  function reduce(connection) {
    return useMutation({
      retry: false,
      gcTime: 0,
      mutationFn: authority => {
        const current = toValue(connection)
        if (!current || !isMcpAuthorityReduction(authority, current.authority)) return Promise.reject(mcpError('invalid_authority'))
        return session.execute(options => mcpApi.reduce(current.id, {
          consent_version: current.consent_version, authority,
        }, options))
      },
      onSuccess: (response) => {
        queryClient.setQueryData([...session.key.value, 'connections', 'detail', response.id], response)
        return invalidate()
      },
    })
  }

  function revoke(id) {
    return useMutation({
      retry: false,
      gcTime: 0,
      mutationFn: () => {
        const target = toValue(id)
        return session.execute(options => mcpApi.revoke(target, options))
      },
      onSuccess: () => invalidate(),
    })
  }

  function clear() {
    void queryClient.cancelQueries({ queryKey: prefix })
    queryClient.removeQueries({ queryKey: prefix })
  }
  watch(session.generation, clear, { flush: 'sync' })
  onScopeDispose(clear)

  return { session, list, detail, reduce, revoke, invalidate }
}
