import { apiService } from './base'

const BASE_PATH = '/open/workspaces'

export const workspaceApi = {
  // Workspace operations
  list: (options) => apiService.get(BASE_PATH, options),
  get: (workspaceId) => apiService.get(`${BASE_PATH}/${workspaceId}`),
  create: (data) => apiService.post(`${BASE_PATH}/create`, data),
  update: (workspaceId, data) => apiService.put(`${BASE_PATH}/${workspaceId}`, data),
  delete: (workspaceId) => apiService.delete(`${BASE_PATH}/${workspaceId}`),
  leave: (workspaceId) => apiService.post(`${BASE_PATH}/${workspaceId}/leave`),

  // User management
  users: {
    list: (workspaceId, options) => apiService.get(`${BASE_PATH}/${workspaceId}/users`, options),
    add: (workspaceId, data) => apiService.post(`${BASE_PATH}/${workspaceId}/users/add`, data),
    remove: (workspaceId, userId) => apiService.delete(`${BASE_PATH}/${workspaceId}/users/${userId}/remove`),
    updateRole: (workspaceId, userId, data) => apiService.put(`${BASE_PATH}/${workspaceId}/users/${userId}/update-role`, data)
  },

  // Invite management
  invites: {
    list: (workspaceId, options) => apiService.get(`${BASE_PATH}/${workspaceId}/invites`, options),
    resend: (workspaceId, inviteId) => apiService.post(`${BASE_PATH}/${workspaceId}/invites/${inviteId}/resend`),
    cancel: (workspaceId, inviteId) => apiService.delete(`${BASE_PATH}/${workspaceId}/invites/${inviteId}/cancel`)
  },

  // Custom domains
  customDomains: {
    update: (workspaceId, data) => apiService.put(`${BASE_PATH}/${workspaceId}/custom-domains`, data)
  },

  // The brand every form in the workspace wears unless it chose its own:
  // logo, accent colour, font, page background and PDF letterhead. Admins
  // only; setting one needs `remove_branding`, clearing it never does.
  brand: {
    update: (workspaceId, brand) => apiService.put(`${BASE_PATH}/${workspaceId}/brand`, brand)
  },

  // The enterprise contract that covers this workspace: its meters for every
  // member, and the breakdown and ledger CSV for its admins.
  enterprise: {
    usage: (workspaceId, options) => apiService.get(`${BASE_PATH}/${workspaceId}/enterprise/usage`, options),
    breakdown: (workspaceId, params, options) =>
      apiService.get(`${BASE_PATH}/${workspaceId}/enterprise/usage/breakdown`, { params, ...(options || {}) }),
    exportCsv: (workspaceId, params) =>
      apiService.get(`${BASE_PATH}/${workspaceId}/enterprise/usage/export`, {
        params, responseType: 'text', cache: 'no-store', retry: 0
      }),
    // The organisation's quarterly usage reports, for its admins only.
    reports: (workspaceId, options) => apiService.get(`${BASE_PATH}/${workspaceId}/enterprise/reports`, options),
    downloadReport: (workspaceId, reportId, format) =>
      apiService.get(`${BASE_PATH}/${workspaceId}/enterprise/reports/${reportId}/download`, {
        params: { format }, responseType: 'blob', cache: 'no-store', retry: 0
      })
  }
}
