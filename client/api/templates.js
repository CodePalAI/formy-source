import { apiService as api } from './base'
import { pathSegment, rejectingThrows } from '~/lib/api/path-segment.js'

export const templatesApi = rejectingThrows({
  // Template operations
  list: (params = {}) => api.get("/templates", { params }),
  get: (slug, options = {}) => api.get(`/templates/${pathSegment(slug)}`, options),
  create: (data) => api.post("/templates", data),
  update: (id, data) => api.put(`/templates/${pathSegment(id)}`, data),
  delete: (id) => api.delete(`/templates/${pathSegment(id)}`)
})