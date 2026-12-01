import { apiService } from './base'
import { pathSegment, rejectingThrows } from '~/lib/api/path-segment.js'

const OAUTH_BASE_PATH = '/oauth'

// Connect sets a cookie that binds the flow to this browser, and the callback
// has to send it back (api: OAuthBrowserBinding). In production the API shares
// the site's origin and cookies go anyway; in split-origin development they go
// only when asked for.
export const OAUTH_FLOW_REQUEST = { credentials: 'include' }

export const oauthApi = rejectingThrows({
  // Provider operations
  list: (options) => apiService.get('/open/providers', options),
  // `intent` is required by the API. It defaults to `integration` (connecting an
  // account to a workspace) and callers may override it, e.g. `forms_import`.
  connect: (service, data) => apiService.post(`${OAUTH_BASE_PATH}/connect/${pathSegment(service)}`, { intent: 'integration', ...data }, OAUTH_FLOW_REQUEST),
  callback: (service, data) => apiService.post(`${OAUTH_BASE_PATH}/${pathSegment(service)}/callback`, data, OAUTH_FLOW_REQUEST),
  widgetCallback: (service, data) => apiService.post(`${OAUTH_BASE_PATH}/widget-callback/${pathSegment(service)}`, data),
  delete: (providerId) => apiService.delete(`/settings/providers/${pathSegment(providerId)}`),

  // OAuth flow (for authentication)
  redirect: (provider, data) => apiService.post(`${OAUTH_BASE_PATH}/connect/${pathSegment(provider)}`, { ...data, intent: 'auth' }, OAUTH_FLOW_REQUEST)
})