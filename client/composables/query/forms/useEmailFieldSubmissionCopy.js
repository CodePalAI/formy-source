import { useMutation, useQuery, useQueryClient } from '@tanstack/vue-query'
import { computed, toValue } from 'vue'
import { formsApi } from '~/api/forms'
import { savedFormFromResponse } from '~/lib/forms/definition-revision'

const submissionCopyKey = (formId, fieldId) => [
  'forms',
  formId,
  'email-fields',
  fieldId,
  'submission-copy',
]

export function useEmailFieldSubmissionCopy() {
  const queryClient = useQueryClient()

  const detail = (formId, fieldId, options = {}) => {
    const { enabled = true, ...queryOptions } = options

    return useQuery({
      ...queryOptions,
      queryKey: computed(() => submissionCopyKey(toValue(formId), toValue(fieldId))),
      queryFn: ({ queryKey: [, requestFormId, , requestFieldId] }) => formsApi.integrations.submissionCopy.get(
        requestFormId,
        requestFieldId,
      ),
      enabled: computed(() => (
        !!toValue(formId)
        && !!toValue(fieldId)
        && !!toValue(enabled)
      )),
    })
  }

  const update = (options = {}) => {
    const { onSuccess: userOnSuccess, ...mutationOptions } = options

    return useMutation({
      ...mutationOptions,
      mutationFn: ({ formId, fieldId, data }) => {
        const expectedRevision = data.expected_revision
        return formsApi.integrations.submissionCopy.update(formId, fieldId, data).then(response => {
          savedFormFromResponse(response, formId, expectedRevision)
          return response
        })
      },
      onSuccess: (response, variables, context) => {
        const { formId: currentFormId, fieldId: currentFieldId } = variables
        queryClient.setQueryData(
          submissionCopyKey(currentFormId, currentFieldId),
          { type: 'success', submission_copy: response.submission_copy },
        )
        if (response.form) {
          queryClient.setQueryData(['forms', currentFormId], response.form)
          if (response.form.slug) {
            queryClient.setQueryData(
              ['forms', 'private', 'slug', response.form.slug],
              response.form,
            )
          }
        }
        queryClient.invalidateQueries({
          queryKey: ['forms', currentFormId, 'integrations'],
        })
        // One notification can mention several email fields, so every panel's
        // status may have changed — not just this field's.
        queryClient.invalidateQueries({
          queryKey: ['forms', currentFormId, 'email-fields'],
        })
        if (typeof userOnSuccess === 'function') {
          userOnSuccess(response, variables, context)
        }
      },
    })
  }

  const invalidate = (formId, fieldId) => queryClient.invalidateQueries({
    queryKey: submissionCopyKey(toValue(formId), toValue(fieldId)),
  })

  return {
    detail,
    update,
    invalidate,
  }
}
