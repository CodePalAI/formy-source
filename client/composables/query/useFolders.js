import { computed, toValue } from 'vue'
import { useQuery, useMutation, useQueryClient } from '@tanstack/vue-query'
import { formsApi } from '~/api/forms'
import { withCapturedMutationVariables, withOriginalVariables } from '~/lib/query/captured-mutation'

/**
 * Dashboard redesign — workspace form folders.
 *
 * The dashboard list endpoint already returns folders (with live counts) on its
 * payload, so the organiser rail can render without this query. This composable
 * owns the standalone folders cache + the create / update / delete mutations.
 * Every mutation invalidates both the folders cache and the forms list so the
 * rail's counts stay correct.
 *
 * @param {import('vue').Ref<number|string|null>|number|string|null} workspaceId
 */
export function useFolders(workspaceId, options = {}) {
  const queryClient = useQueryClient()

  const wsId = computed(() => toValue(workspaceId) ?? null)
  const queryKey = computed(() => ['folders', wsId.value])

  const query = useQuery({
    queryKey,
    queryFn: () => formsApi.folders.list(wsId.value),
    enabled: computed(() => !!wsId.value),
    staleTime: 30_000,
    ...options,
  })

  const folders = computed(() => (Array.isArray(query.data.value) ? query.data.value : []))

  const invalidateWorkspace = id => Promise.all([
    queryClient.invalidateQueries({ queryKey: ['folders', id] }),
    queryClient.invalidateQueries({ queryKey: ['forms', 'list', id] }),
  ])
  const invalidate = () => invalidateWorkspace(wsId.value)

  const createMutation = (execute, mutationOptions) => {
    const callbacks = withOriginalVariables(mutationOptions)
    const mutation = useMutation({
      ...callbacks,
      mutationFn: request => execute(request.workspaceId, request.variables),
      onSuccess: (response, request, ...args) => invalidateWorkspace(request.workspaceId)
        .then(() => callbacks.onSuccess?.(response, request, ...args)),
    })

    return withCapturedMutationVariables(mutation, variables => ({
      workspaceId: wsId.value,
      variables,
    }))
  }

  const create = (mutationOptions = {}) => createMutation(
    (id, data) => formsApi.folders.create(id, data),
    mutationOptions,
  )
  const update = (mutationOptions = {}) => createMutation(
    (workspaceId, { id, data }) => formsApi.folders.update(workspaceId, id, data),
    mutationOptions,
  )
  const remove = (mutationOptions = {}) => createMutation(
    (workspaceId, { id }) => formsApi.folders.delete(workspaceId, id),
    mutationOptions,
  )

  return { ...query, folders, invalidate, create, update, remove }
}
