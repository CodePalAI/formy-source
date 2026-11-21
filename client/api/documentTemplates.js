import { apiService } from './base'

export const documentTemplatesApi = {
  upload: (formId, { file, revision_hash: revisionHash }) => {
    const body = new FormData()
    body.append('source_pdf', file)
    if (revisionHash) body.append('revision_hash', revisionHash)
    return apiService.post(`/open/forms/${formId}/document-template`, body)
  },
  update: (formId, data) => apiService.put(`/open/forms/${formId}/document-template`, data),
  remove: (formId, data) => apiService.delete(`/open/forms/${formId}/document-template`, { body: data }),
  refresh: formId => apiService.get(`/open/forms/${formId}`),
}
