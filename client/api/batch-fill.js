import { apiService } from './base'

/**
 * Batch fill (מילוי מרוכז): a form's saved list, the dry run that judges every
 * ticked row by the form's own rules, and the runs that turn rows into
 * ordinary responses.
 *
 * Paths are written out in full so the MCP operation inventory
 * (api/resources/mcp/operations/data.php) can read every call.
 */
export const batchFillApi = {
  state: (formId, options) => apiService.get(`/open/forms/${formId}/batch-fill`, options),

  saveList: (formId, data) => apiService.put(`/open/forms/${formId}/batch-fill/list`, data),
  deleteList: (formId, data) => apiService.delete(`/open/forms/${formId}/batch-fill/list`, { body: data }),

  // Pasted or imported cells, read the way the list will store them. Saves
  // nothing; the import preview shows the result before anything is added.
  normalize: (formId, data) => apiService.post(`/open/forms/${formId}/batch-fill/normalize`, data),

  check: (formId, data) => apiService.post(`/open/forms/${formId}/batch-fill/check`, data),

  runs: {
    list: (formId, options) => apiService.get(`/open/forms/${formId}/batch-fill/runs`, options),
    get: (formId, uuid, options) => apiService.get(`/open/forms/${formId}/batch-fill/runs/${uuid}`, options),
    create: (formId, data) => apiService.post(`/open/forms/${formId}/batch-fill/runs`, data),
    retry: (formId, uuid, data) => apiService.post(`/open/forms/${formId}/batch-fill/runs/${uuid}/retry`, data),
    resume: (formId, uuid, data) => apiService.post(`/open/forms/${formId}/batch-fill/runs/${uuid}/resume`, data),
    cancel: (formId, uuid) => apiService.post(`/open/forms/${formId}/batch-fill/runs/${uuid}/cancel`),
  },
}
