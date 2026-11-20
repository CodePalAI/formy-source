import { useQuery, useQueryClient } from '@tanstack/vue-query'
import { computed, toValue } from 'vue'
import { formsApi } from '~/api/forms'

export function useFormVersions() {
  const queryClient = useQueryClient()

  const list = (workspaceId, formId, options = {}) =>
    useQuery({
      queryKey: computed(() => ['forms', toValue(formId), 'versions', toValue(workspaceId)]),
      queryFn: ({ queryKey: [, requestFormId, , requestWorkspaceId] }) =>
        formsApi.versions(requestWorkspaceId, requestFormId),
      ...options,
    })

  const restore = (workspaceId, formId, versionId, expectedRevision) =>
    formsApi.restoreVersion(workspaceId, formId, versionId, expectedRevision)

  const invalidate = (formId) =>
    queryClient.invalidateQueries({ queryKey: ['forms', formId, 'versions'] })

  return { list, restore, invalidate }
}
