import { computed, toValue } from 'vue'
import { useMutation, useQuery, useQueryClient } from '@tanstack/vue-query'
import { studioApi } from '~/api/studio'

/**
 * The organisation profile the studio works with: its example questions,
 * the statutory phrases a change of names keeps and the names counted
 * whenever they occur. Saving refreshes the request bar's examples too.
 */
export function useStudioProfile(workspaceId) {
  const wsId = computed(() => toValue(workspaceId) ?? null)
  const queryClient = useQueryClient()
  const key = computed(() => ['studio', wsId.value, 'profile'])

  const query = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => studioApi.profile.get(wsId.value, { signal }),
    enabled: computed(() => Boolean(wsId.value)),
    staleTime: 60_000,
    retry: (count, cause) => count < 2 && ![403, 404].includes(Number(cause?.status ?? cause?.statusCode)),
  })

  const save = useMutation({
    mutationFn: changes => studioApi.profile.update(wsId.value, changes),
    onSuccess: (data) => {
      queryClient.setQueryData(key.value, data)
      queryClient.invalidateQueries({ queryKey: ['studio', wsId.value, 'examples'] })
    },
  })

  return {
    query,
    data: computed(() => query.data.value ?? null),
    canEdit: computed(() => query.data.value?.can_edit === true),
    save,
  }
}
