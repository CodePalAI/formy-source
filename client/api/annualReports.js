import { apiService } from './base'
import { compactQuery } from './studio'

const accessHeader = (accessToken) => ({
  ...(accessToken ? { 'X-Annual-Report-Access': accessToken } : {}),
})

export const annualReportsApi = {
  access: (workspaceId, options = {}) =>
    apiService.get(`/open/workspaces/${workspaceId}/annual-reports/access`, options),

  list: (workspaceId, query = {}, options = {}) =>
    apiService.get(`/open/workspaces/${workspaceId}/annual-reports`, { query: compactQuery(query), ...options }),

  create: (workspaceId, body) =>
    apiService.post(`/open/workspaces/${workspaceId}/annual-reports`, body, { retry: 0 }),

  get: (workspaceId, requestId, options = {}) =>
    apiService.get(`/open/workspaces/${workspaceId}/annual-reports/${requestId}`, options),

  resend: (workspaceId, requestId) =>
    apiService.post(`/open/workspaces/${workspaceId}/annual-reports/${requestId}/resend`, null, { retry: 0 }),

  cancel: (workspaceId, requestId) =>
    apiService.post(`/open/workspaces/${workspaceId}/annual-reports/${requestId}/cancel`, null, { retry: 0 }),

  downloadSigned: (workspaceId, requestId) =>
    apiService.get(`/open/workspaces/${workspaceId}/annual-reports/${requestId}/signed-pdf`, { responseType: 'blob' }),

  signer: {
    state: (token, accessToken = null, options = {}) =>
      apiService.get(`/annual-report-signing/${token}`, { headers: accessHeader(accessToken), ...options }),

    sendCode: (token) =>
      apiService.post(`/annual-report-signing/${token}/code`, null, { retry: 0 }),

    verify: (token, body) =>
      apiService.post(`/annual-report-signing/${token}/verify`, body, { retry: 0 }),

    document: (token, accessToken) =>
      apiService.get(`/annual-report-signing/${token}/document`, { headers: accessHeader(accessToken), retry: 0 }),

    confirmRead: (token, accessToken, body) =>
      apiService.post(`/annual-report-signing/${token}/read-confirmation`, body, {
        headers: accessHeader(accessToken),
        retry: 0,
      }),

    sign: (token, accessToken, body) =>
      apiService.post(`/annual-report-signing/${token}/sign`, body, {
        headers: accessHeader(accessToken),
        retry: 0,
      }),

    signedPdfStatus: (token, accessToken) =>
      apiService.get(`/annual-report-signing/${token}/signed-pdf/status`, {
        headers: accessHeader(accessToken),
        retry: 0,
      }),

    signedPdf: (token, accessToken) =>
      apiService.get(`/annual-report-signing/${token}/signed-pdf`, {
        headers: accessHeader(accessToken),
        responseType: 'blob',
        retry: 0,
      }),
  },
}
