import { apiService } from './base'
import { pathSegment, rejectingThrows } from '~/lib/api/path-segment.js'

const BASE_PATH = '/open/workspaces'

export const oidcApi = rejectingThrows({
  // Workspace-scoped OIDC connections
  list: (workspaceId, options) => apiService.get(`${BASE_PATH}/${pathSegment(workspaceId)}/oidc-connections`, options),
  get: (workspaceId, connectionId) => apiService.get(`${BASE_PATH}/${pathSegment(workspaceId)}/oidc-connections/${pathSegment(connectionId)}`),
  create: (workspaceId, data) => apiService.post(`${BASE_PATH}/${pathSegment(workspaceId)}/oidc-connections`, data),
  update: (workspaceId, connectionId, data) => apiService.patch(`${BASE_PATH}/${pathSegment(workspaceId)}/oidc-connections/${pathSegment(connectionId)}`, data),
  delete: (workspaceId, connectionId) => apiService.delete(`${BASE_PATH}/${pathSegment(workspaceId)}/oidc-connections/${pathSegment(connectionId)}`),

  // Global OIDC connections
  listGlobal: (options) => apiService.get('/oidc-connections', options),
  getGlobal: (connectionId) => apiService.get(`/oidc-connections/${pathSegment(connectionId)}`),
  createGlobal: (data) => apiService.post('/oidc-connections', data),
  updateGlobal: (connectionId, data) => apiService.patch(`/oidc-connections/${pathSegment(connectionId)}`, data),
  deleteGlobal: (connectionId) => apiService.delete(`/oidc-connections/${pathSegment(connectionId)}`),

  // Email-based OIDC lookup (for login flow)
  getOptionsForEmail: (email) => apiService.post('/auth/oidc/options', { email }),
  
  // OIDC callback - processes authorization code and returns token/user
  callback: (slug, queryParams) => apiService.get(`/auth/${pathSegment(slug)}/callback`, {
    query: queryParams,
    // Ask for the JSON answer, not the redirect.
    headers: {
      'Accept': 'application/json'
    }
  }),

  link: (linkToken) => apiService.post('/auth/oidc/link', { link_token: linkToken }),
})

