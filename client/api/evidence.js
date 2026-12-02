import { apiService } from './base'
import { formPathSegment, rejectingThrows } from '~/lib/forms/form-path-segment.js'
import { pathSegment } from '~/lib/api/path-segment.js'

const ADMIN_PATH = '/admin/signing-service'

export const evidenceApi = rejectingThrows({
  serviceStatus: (options) => apiService.get('/evidence/service-status', options),
  copies: {
    get: (token, options) => apiService.get(`/evidence/copies/${pathSegment(token)}`, options),
    package: (token) => apiService.get(`/evidence/copies/${pathSegment(token)}/package`, { responseType: 'blob' }),
    certificate: (token) => apiService.get(`/evidence/copies/${pathSegment(token)}/certificate`, { responseType: 'blob' }),
    email: (token) => apiService.post(`/evidence/copies/${pathSegment(token)}/email`),
  },
  admission: (formId, options) => apiService.get(`/open/forms/${formPathSegment(formId)}/evidence-admission`, options),
  submission: {
    get: (formId, submissionId, options) => apiService.get(`/open/forms/${formPathSegment(formId)}/submissions/${formPathSegment(submissionId)}/evidence`, options),
    package: (formId, submissionId) => apiService.get(`/open/forms/${formPathSegment(formId)}/submissions/${formPathSegment(submissionId)}/evidence/package`, { responseType: 'blob' }),
    certificate: (formId, submissionId) => apiService.get(`/open/forms/${formPathSegment(formId)}/submissions/${formPathSegment(submissionId)}/evidence/certificate`, { responseType: 'blob' }),
    copyLinks: (formId, submissionId) => apiService.post(`/open/forms/${formPathSegment(formId)}/submissions/${formPathSegment(submissionId)}/evidence/copy-links`),
    cancel: (formId, submissionId) => apiService.post(`/open/forms/${formPathSegment(formId)}/submissions/${formPathSegment(submissionId)}/evidence/cancel`),
  },
  admin: {
    status: (options) => apiService.get(`${ADMIN_PATH}/status`, options),
    requests: (params = {}, options = {}) => apiService.get(`${ADMIN_PATH}/requests`, { params, ...options }),
    request: (id, options) => apiService.get(`${ADMIN_PATH}/requests/${pathSegment(id)}`, options),
    changes: (options) => apiService.get(`${ADMIN_PATH}/changes`, options),
    holds: (options) => apiService.get(`${ADMIN_PATH}/holds`, options),
    notices: (options) => apiService.get(`${ADMIN_PATH}/notices`, options),
    incidentNotice: (options) => apiService.get(`${ADMIN_PATH}/incident-notice`, options),
    audit: (params = {}, options = {}) => apiService.get(`${ADMIN_PATH}/audit`, { params, ...options }),
    securityKeys: (options) => apiService.get(`${ADMIN_PATH}/security-keys`, options),
    stepUpOptions: (data) => apiService.post(`${ADMIN_PATH}/step-up/options`, data),
    stepUpVerify: (data) => apiService.post(`${ADMIN_PATH}/step-up/verify`, data),
    pause: (data) => apiService.post(`${ADMIN_PATH}/pause`, data),
    retryRequest: (id, data) => apiService.post(`${ADMIN_PATH}/requests/${pathSegment(id)}/retry`, data),
    createChange: (data) => apiService.post(`${ADMIN_PATH}/changes`, data),
    approveChange: (id, data) => apiService.post(`${ADMIN_PATH}/changes/${pathSegment(id)}/approve`, data),
    executeChange: (id, data) => apiService.post(`${ADMIN_PATH}/changes/${pathSegment(id)}/execute`, data),
    cancelChange: (id) => apiService.post(`${ADMIN_PATH}/changes/${pathSegment(id)}/cancel`),
    placeHold: (data) => apiService.post(`${ADMIN_PATH}/holds`, data),
    postNotice: (data) => apiService.post(`${ADMIN_PATH}/notices`, data),
    clearNotice: (id, data) => apiService.post(`${ADMIN_PATH}/notices/${pathSegment(id)}/clear`, data),
    markIncidentSent: (data) => apiService.post(`${ADMIN_PATH}/incident-notice/mark-sent`, data),
    securityKeyOptions: (data) => apiService.post(`${ADMIN_PATH}/security-keys/options`, data),
    registerSecurityKey: (data) => apiService.post(`${ADMIN_PATH}/security-keys`, data),
    deleteSecurityKey: (id, data) => apiService.delete(`${ADMIN_PATH}/security-keys/${pathSegment(id)}`, { body: data }),
  },
})
