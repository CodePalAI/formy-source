import { apiService } from './base'
import { pathSegment, rejectingThrows } from '~/lib/api/path-segment.js'
import { linkTokenSegment } from '~/lib/links/link-token.js'

/**
 * The hire's portal (`/k/{token}`): a personal link that opens one employee
 * file. Public — the token is the credential — so every call is
 * unauthenticated and scoped by the token alone. Contract:
 * docs/features/employee-onboarding.mdx.
 */
export const employeePortalApi = rejectingThrows({
  show: (token, options = {}) => apiService.get(`/employee-portal/${linkTokenSegment(token)}`, options),
  contract: (token, options = {}) => apiService.get(`/employee-portal/${linkTokenSegment(token)}/contract`, options),
  draft: (token, itemId, body) => apiService.post(`/employee-portal/${linkTokenSegment(token)}/items/${pathSegment(itemId)}/draft`, body),
  submit: (token, itemId, body = {}) => apiService.post(`/employee-portal/${linkTokenSegment(token)}/items/${pathSegment(itemId)}/submit`, body),
  /** `body` is a FormData built by `~/lib/employees/file-prep`. */
  upload: (token, itemId, body) => apiService.post(`/employee-portal/${linkTokenSegment(token)}/items/${pathSegment(itemId)}/files`, body),
  bundle: (token, body) => apiService.post(`/employee-portal/${linkTokenSegment(token)}/bundle`, body),
  file: (token, fileId, options = {}) => apiService.get(`/employee-portal/${linkTokenSegment(token)}/files/${pathSegment(fileId)}`, options),
  removeFile: (token, fileId) => apiService.delete(`/employee-portal/${linkTokenSegment(token)}/files/${pathSegment(fileId)}`),
  confirmBundle: (token, fileId, body = {}) => apiService.post(`/employee-portal/${linkTokenSegment(token)}/bundle/${pathSegment(fileId)}/confirm`, body),
})
