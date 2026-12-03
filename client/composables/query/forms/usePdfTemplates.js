import { useQuery, useQueryClient } from '@tanstack/vue-query'
import { formsApi } from '~/api/forms'
import { computed, toValue } from 'vue'

export function usePdfTemplates() {
  const queryClient = useQueryClient()

  const list = (workspaceId, formId, options = {}) =>
    useQuery({
      queryKey: computed(() => ['forms', toValue(formId), 'pdf-templates', toValue(workspaceId)]),
      queryFn: ({ queryKey: [, requestFormId, , requestWorkspaceId] }) =>
        formsApi.pdfTemplates.list(requestWorkspaceId, requestFormId),
      ...options,
    })

  const create = (workspaceId, formId, data) => formsApi.pdfTemplates.create(workspaceId, formId, data)
  const update = (workspaceId, formId, id, data) => formsApi.pdfTemplates.update(workspaceId, formId, id, data)
  const remove = (workspaceId, formId, id, expectedRevision) => formsApi.pdfTemplates.delete(workspaceId, formId, id, expectedRevision)
  const invalidate = (formId) => queryClient.invalidateQueries({ queryKey: ['forms', formId, 'pdf-templates'] })

  return { list, create, update, remove, invalidate }
}
