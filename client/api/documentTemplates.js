import { apiService } from './base'
import { formPathSegment, rejectingThrows } from '~/lib/forms/form-path-segment.js'

export const documentTemplatesApi = rejectingThrows({
  upload: (formId, { file, revision_hash: revisionHash }) => {
    const body = new FormData()
    body.append('source_pdf', file)
    if (revisionHash) body.append('revision_hash', revisionHash)
    return apiService.post(`/open/forms/${formPathSegment(formId)}/document-template`, body)
  },
  update: (formId, data) => apiService.put(`/open/forms/${formPathSegment(formId)}/document-template`, data),
  remove: (formId, data) => apiService.delete(`/open/forms/${formPathSegment(formId)}/document-template`, { body: data }),
  refresh: formId => apiService.get(`/open/forms/${formPathSegment(formId)}`),
})
