import { useQuery, useQueryClient, useMutation } from '@tanstack/vue-query'
import { workspaceApi } from '~/api/workspace'
import { handlePlanLimitError, handlePlanLimitWarning } from '~/composables/usePlanLimitUpgrade'
import { withCapturedMutationVariables, withOriginalVariables } from '~/lib/query/captured-mutation'

/**
 * Same pattern as forms/useForms.js: route every workspace mutation through
 * the shared plan-limit interceptor so a 403 PlanLimitException opens the
 * upgrade modal instead of bubbling as a raw network error toast.
 */
function composeMutationOptions(internal, options) {
  const { onError: userOnError, onSuccess: userOnSuccess, ...rest } = options || {}
  return {
    ...rest,
    onError: (err, vars, context) => {
      try { internal.onError && internal.onError(err, vars, context) } catch { /* ignore */ }
      const handled = handlePlanLimitError(err)
      if (!handled && typeof userOnError === 'function') {
        userOnError(err, vars, context)
      }
    },
    onSuccess: (...args) => Promise.resolve(internal.onSuccess?.(...args)).then(() => {
      handlePlanLimitWarning(args[0])
      if (typeof userOnSuccess === 'function') return userOnSuccess(...args)
    })
  }
}

export function useWorkspaces() {
  const queryClient = useQueryClient()
  const { isAuthenticated } = useIsAuthenticated()

  const commitWorkspaceChange = (workspaceId, commit) => {
    const listFilter = { queryKey: ['workspaces', 'list'], exact: true }
    const resumeRefresh = queryClient.getQueryState(listFilter.queryKey)?.fetchStatus === 'fetching'
    // Prevent stale rollbacks without discarding an interrupted refresh's intent.
    return Promise.all([
      queryClient.cancelQueries(listFilter),
      queryClient.cancelQueries({ queryKey: ['workspaces', workspaceId], exact: true }),
    ]).then(commit).finally(() => {
      if (resumeRefresh) return queryClient.invalidateQueries(listFilter)
    })
  }

  // Queries
  const list = (options = {}) => {
    return useQuery({
      queryKey: ['workspaces', 'list'],
      queryFn: () => { 
        return workspaceApi.list()
      },
      enabled: () => isAuthenticated.value,
      ...options
    })
  }

  const listWithSuspense = (options = {}) => {
    return useQuery({
      queryKey: ['workspaces', 'list'],
      queryFn: () => workspaceApi.list(),
      staleTime: 5 * 60 * 1000, // 5 minutes
      suspense: true,
      onSuccess: (data) => {
        data?.forEach((workspace) => {
          queryClient.setQueryData(['workspaces', workspace.id], workspace)
        })
      },
      ...options
    })
  }

  const detail = (workspaceId, options = {}) => {
    return useQuery({
      queryKey: ['workspaces', workspaceId],
      queryFn: () => workspaceApi.get(toValue(workspaceId)),
      enabled: computed(() => !!toValue(workspaceId)),
      ...options
    })
  }

  // Mutations with manual cache updates
  const create = (options = {}) => {
    const internal = {
      onSuccess: (response) => {
        const newWorkspace = response.workspace
        return commitWorkspaceChange(newWorkspace.id, () => {
          // Cache the new item individually
          queryClient.setQueryData(['workspaces', newWorkspace.id], newWorkspace)

          // Add to list cache
          queryClient.setQueryData(['workspaces', 'list'], (old) => {
            if (!old) return [newWorkspace]
            if (!Array.isArray(old)) return old
            return [...old, newWorkspace]
          })
        })
      }
    }
    return useMutation({
      mutationFn: (data) => workspaceApi.create(data),
      ...composeMutationOptions(internal, options)
    })
  }

  const update = (workspaceId, options = {}) => {
    const internal = {
      onSuccess: (response, { workspaceId: id }) => commitWorkspaceChange(id, () => {
        const updatedWorkspace = response.workspace
        // Update individual item cache
        queryClient.setQueryData(['workspaces', id], updatedWorkspace)
        
        // Update in list cache
        queryClient.setQueryData(['workspaces', 'list'], (old) => {
          if (!Array.isArray(old)) return old
          return old.map(workspace => 
            workspace.id === id ? { ...workspace, ...updatedWorkspace } : workspace
          )
        })
      })
    }
    const mutation = useMutation({
      mutationFn: request => workspaceApi.update(request.workspaceId, request.variables),
      ...composeMutationOptions(internal, withOriginalVariables(options))
    })
    return withCapturedMutationVariables(mutation, variables => ({
      workspaceId: toValue(workspaceId),
      variables,
    }))
  }

  const removeCachedWorkspace = (workspaceId) => {
    queryClient.removeQueries({ queryKey: ['workspaces', workspaceId] })
    queryClient.setQueryData(['workspaces', 'list'], (old) => {
      if (!Array.isArray(old)) return old
      return old.filter(workspace => workspace.id !== workspaceId)
    })
  }

  const createDepartureMutation = (mutationFn, options = {}) => {
    const { onSuccess, ...rest } = options
    return useMutation({
      mutationFn,
      ...rest,
      onSuccess: (response, workspaceId, ...args) => commitWorkspaceChange(workspaceId, () => {
        // Resolve view ownership before eviction selects a fallback workspace.
        try {
          return onSuccess?.(response, workspaceId, ...args)
        } finally {
          removeCachedWorkspace(workspaceId)
        }
      })
    })
  }

  const remove = (options = {}) => createDepartureMutation(workspaceApi.delete, options)
  const leave = (options = {}) => createDepartureMutation(workspaceApi.leave, options)

  // Custom domains mutation
  const updateCustomDomains = (workspaceId, options = {}) => {
    const internal = {
      onSuccess: (updatedWorkspace) => {
        // Update individual workspace cache with custom domain info
        queryClient.setQueryData(['workspaces', workspaceId], (old) => {
          if (!old) return updatedWorkspace
          return { ...old, ...updatedWorkspace }
        })
      }
    }
    return useMutation({
      mutationFn: (data) => workspaceApi.customDomains.update(workspaceId, data),
      ...composeMutationOptions(internal, options)
    })
  }

  // The workspace brand. The response is the whole workspace, so both caches
  // take it at once: every open editor re-wears the brand without waiting
  // for a refetch.
  const saveBrand = (workspaceId, brand) => workspaceApi.brand.update(workspaceId, brand)
    .then((updatedWorkspace) => {
      if (updatedWorkspace && typeof updatedWorkspace === 'object') {
        queryClient.setQueryData(['workspaces', workspaceId], old => (old ? { ...old, ...updatedWorkspace } : updatedWorkspace))
        queryClient.setQueryData(['workspaces', 'list'], (old) => {
          if (!Array.isArray(old)) return old
          return old.map(workspace => (
            String(workspace.id) === String(workspaceId) ? { ...workspace, ...updatedWorkspace } : workspace
          ))
        })
      }
      return updatedWorkspace
    })

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['workspaces'] })
  }

  const invalidateAll = () => {
    queryClient.invalidateQueries({ queryKey: ['workspaces'] })
  }

  // Helper to get workspace from cache by ID
  const getWorkspaceById = (id) => {
    // Note: this is a non-reactive lookup
    return queryClient.getQueryData(['workspaces', id])
  }

  return {
    // Queries
    list,
    listWithSuspense,
    detail,
    
    // Mutations
    create,
    update, 
    remove,
    leave,
    updateCustomDomains,
    saveBrand,
    
    // Utilities
    invalidate,
    invalidateAll,
    getWorkspaceById,
  }
} 