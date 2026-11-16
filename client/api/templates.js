import { apiService as api } from './base'

export const templatesApi = {
  // Template operations
  list: (params = {}) => api.get("/templates", { params }),
  get: (slug, options = {}) => api.get(`/templates/${slug}`, options),
  create: (data) => api.post("/templates", data),
  update: (id, data) => api.put(`/templates/${id}`, data),
  delete: (id) => api.delete(`/templates/${id}`)
}