import { apiService } from './base'

const ADMIN_PATH = '/admin/signing-service'

export const evidenceApi = {
  serviceStatus: (options) => apiService.get('/evidence/service-status', options),
  copies: {
    get: (token, options) => apiService.get(`/evidence/copies/${encodeURIComponent(token)}`, options),
    package: (token) => apiService.get(`/evidence/copies/${encodeURIComponent(token)}/package`, { responseType: 'blob' }),
    certificate: (token) => apiService.get(`/evidence/copies/${encodeURIComponent(token)}/certificate`, { responseType: 'blob' }),
    email: (token) => apiService.post(`/evidence/copies/${encodeURIComponent(token)}/email`),
  },
  admission: (formId, options) => apiService.get(`/open/forms/${formId}/evidence-admission`, options),
  submission: {
    get: (formId, submissionId, options) => apiService.get(`/open/forms/${formId}/submissions/${submissionId}/evidence`, options),
    package: (formId, submissionId) => apiService.get(`/open/forms/${formId}/submissions/${submissionId}/evidence/package`, { responseType: 'blob' }),
    certificate: (formId, submissionId) => apiService.get(`/open/forms/${formId}/submissions/${submissionId}/evidence/certificate`, { responseType: 'blob' }),
    copyLinks: (formId, submissionId) => apiService.post(`/open/forms/${formId}/submissions/${submissionId}/evidence/copy-links`),
    cancel: (formId, submissionId) => apiService.post(`/open/forms/${formId}/submissions/${submissionId}/evidence/cancel`),
  },
  admin: {
    status: (options) => apiService.get(`${ADMIN_PATH}/status`, options),
    requests: (params = {}, options = {}) => apiService.get(`${ADMIN_PATH}/requests`, { params, ...options }),
    request: (id, options) => apiService.get(`${ADMIN_PATH}/requests/${id}`, options),
    changes: (options) => apiService.get(`${ADMIN_PATH}/changes`, options),
    holds: (options) => apiService.get(`${ADMIN_PATH}/holds`, options),
    notices: (options) => apiService.get(`${ADMIN_PATH}/notices`, options),
    incidentNotice: (options) => apiService.get(`${ADMIN_PATH}/incident-notice`, options),
    audit: (params = {}, options = {}) => apiService.get(`${ADMIN_PATH}/audit`, { params, ...options }),
    securityKeys: (options) => apiService.get(`${ADMIN_PATH}/security-keys`, options),
    stepUpOptions: (data) => apiService.post(`${ADMIN_PATH}/step-up/options`, data),
    stepUpVerify: (data) => apiService.post(`${ADMIN_PATH}/step-up/verify`, data),
    pause: (data) => apiService.post(`${ADMIN_PATH}/pause`, data),
    retryRequest: (id, data) => apiService.post(`${ADMIN_PATH}/requests/${id}/retry`, data),
    createChange: (data) => apiService.post(`${ADMIN_PATH}/changes`, data),
    approveChange: (id, data) => apiService.post(`${ADMIN_PATH}/changes/${id}/approve`, data),
    executeChange: (id, data) => apiService.post(`${ADMIN_PATH}/changes/${id}/execute`, data),
    cancelChange: (id) => apiService.post(`${ADMIN_PATH}/changes/${id}/cancel`),
    placeHold: (data) => apiService.post(`${ADMIN_PATH}/holds`, data),
    postNotice: (data) => apiService.post(`${ADMIN_PATH}/notices`, data),
    clearNotice: (id, data) => apiService.post(`${ADMIN_PATH}/notices/${id}/clear`, data),
    markIncidentSent: (data) => apiService.post(`${ADMIN_PATH}/incident-notice/mark-sent`, data),
    securityKeyOptions: (data) => apiService.post(`${ADMIN_PATH}/security-keys/options`, data),
    registerSecurityKey: (data) => apiService.post(`${ADMIN_PATH}/security-keys`, data),
    deleteSecurityKey: (id, data) => apiService.delete(`${ADMIN_PATH}/security-keys/${id}`, { body: data }),
  },
}
