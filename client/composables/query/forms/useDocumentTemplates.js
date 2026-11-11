import { useMutation, useQueryClient } from '@tanstack/vue-query'
import { toValue } from 'vue'
import { documentTemplatesApi } from '~/api/documentTemplates'
import { isDocumentTemplate } from '~/lib/forms/document-template'

export function useDocumentTemplates() {
  const queryClient = useQueryClient()
  const key = id => ['forms', id, 'document-template']

  function mutation(action, formId) {
    return useMutation({
      onMutate: () => ({ formId: toValue(formId) }),
      mutationFn: data => documentTemplatesApi[action](toValue(formId), data).then(response => {
        if (!Object.hasOwn(response || {}, 'document_template')
          || (action === 'remove' ? response.document_template !== null : !isDocumentTemplate(response.document_template))) {
          throw new Error('Document changes were not confirmed')
        }
        return response
      }),
      onSuccess: (response, _data, context) => {
        const id = context.formId
        const patch = { document_template: response.document_template }
        if (action === 'upload') patch.presentation_style = 'classic'
        queryClient.setQueryData(key(id), response.document_template)
        // Only patch matching detail records, never replace the working form
        // with a server response that would discard unrelated unsaved edits.
        queryClient.setQueriesData({ queryKey: ['forms'] }, cached => {
          if (cached?.id !== id || !Array.isArray(cached.properties)) return cached
          const updated = { ...cached, ...patch }
          if (action === 'upload' && response.pdf_settings?.enabled === true) {
            updated.pdf_settings = { ...cached.pdf_settings, enabled: true }
          }
          return updated
        })
      },
    })
  }

  return {
    upload: formId => mutation('upload', formId),
    update: formId => mutation('update', formId),
    remove: formId => mutation('remove', formId),
    invalidate: formId => queryClient.invalidateQueries({ queryKey: key(toValue(formId)) }),
  }
}
