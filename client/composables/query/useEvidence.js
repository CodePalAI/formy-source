import { useMutation, useQuery, useQueryClient } from '@tanstack/vue-query'
import { computed, toValue } from 'vue'
import { evidenceApi } from '~/api/evidence'

export function useEvidence() {
  const queryClient = useQueryClient()
  const key = ['evidence']
  const enabledFor = (value, enabled = true) => computed(() => Boolean(toValue(value)) && Boolean(toValue(enabled)))

  const serviceStatus = (options = {}) => useQuery({
    queryKey: [...key, 'service-status'],
    queryFn: () => evidenceApi.serviceStatus(),
    ...options,
  })

  const copy = (token, options = {}) => useQuery({
    queryKey: computed(() => [...key, 'copies', toValue(token)]),
    queryFn: () => evidenceApi.copies.get(toValue(token)),
    enabled: enabledFor(token, options.enabled ?? true),
    retry: false,
    ...options,
  })

  const admission = (formId, options = {}) => useQuery({
    queryKey: computed(() => [...key, 'admission', toValue(formId)]),
    queryFn: () => evidenceApi.admission(toValue(formId)),
    enabled: enabledFor(formId, options.enabled ?? true),
    ...options,
  })

  const submission = (formId, submissionId, options = {}) => useQuery({
    queryKey: computed(() => [...key, 'submission', toValue(formId), toValue(submissionId)]),
    queryFn: () => evidenceApi.submission.get(toValue(formId), toValue(submissionId)),
    enabled: computed(() => Boolean(toValue(formId)) && Boolean(toValue(submissionId)) && Boolean(toValue(options.enabled ?? true))),
    ...options,
  })

  const emailCopy = (token, options = {}) => useMutation({ mutationFn: () => evidenceApi.copies.email(toValue(token)), ...options })
  const issueCopyLinks = (formId, submissionId, options = {}) => useMutation({ mutationFn: () => evidenceApi.submission.copyLinks(toValue(formId), toValue(submissionId)), ...options })
  const cancelSubmissionEvidence = (formId, submissionId, options = {}) => useMutation({ mutationFn: () => evidenceApi.submission.cancel(toValue(formId), toValue(submissionId)), ...options })
  const invalidate = () => queryClient.invalidateQueries({ queryKey: key })

  return { serviceStatus, copy, admission, submission, emailCopy, issueCopyLinks, cancelSubmissionEvidence, invalidate }
}
