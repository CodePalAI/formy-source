import { apiService } from './base'

/**
 * The hire's portal (`/k/{token}`): a personal link that opens one employee
 * file. Public — the token is the credential — so every call is
 * unauthenticated and scoped by the token alone. Contract:
 * docs/features/employee-onboarding.mdx.
 */
export const employeePortalApi = {
  show: (token, options = {}) => apiService.get(`/employee-portal/${token}`, options),
  contract: (token, options = {}) => apiService.get(`/employee-portal/${token}/contract`, options),
  draft: (token, itemId, body) => apiService.post(`/employee-portal/${token}/items/${itemId}/draft`, body),
  submit: (token, itemId, body = {}) => apiService.post(`/employee-portal/${token}/items/${itemId}/submit`, body),
  /** `body` is a FormData built by `~/lib/employees/file-prep`. */
  upload: (token, itemId, body) => apiService.post(`/employee-portal/${token}/items/${itemId}/files`, body),
  bundle: (token, body) => apiService.post(`/employee-portal/${token}/bundle`, body),
  file: (token, fileId, options = {}) => apiService.get(`/employee-portal/${token}/files/${fileId}`, options),
  removeFile: (token, fileId) => apiService.delete(`/employee-portal/${token}/files/${fileId}`),
  confirmBundle: (token, fileId, body = {}) => apiService.post(`/employee-portal/${token}/bundle/${fileId}/confirm`, body),
}
