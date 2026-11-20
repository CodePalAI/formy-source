import { apiService } from './base'

/**
 * Employee onboarding (קליטת עובדים) — every call the HR console makes.
 *
 * A private pilot behind the `employee_onboarding` account flag; the API
 * answers 404 for a workspace without it. Each call is written out in full so
 * the MCP coverage inventory can read it. Contract:
 * docs/features/employee-onboarding.mdx.
 */

/** Drops empty filter values so the query string only says what was chosen. */
export function compactQuery(query = {}) {
  return Object.fromEntries(
    Object.entries(query).filter(([, value]) => value !== undefined && value !== null && value !== ''),
  )
}

export const employeesApi = {
  /** `{ enabled, role, abilities: { view, files, create, send, review, settings, roles, delete } }`. */
  access: (ws, options = {}) => apiService.get(`/employees/${ws}/access`, options),
  overview: (ws, options = {}) => apiService.get(`/employees/${ws}/overview`, options),

  cases: {
    list: (ws, query = {}, options = {}) => apiService.get(`/employees/${ws}/cases`, { ...options, query: compactQuery(query) }),
    get: (ws, id, options = {}) => apiService.get(`/employees/${ws}/cases/${id}`, options),
    create: (ws, body) => apiService.post(`/employees/${ws}/cases`, body),
    update: (ws, id, body) => apiService.patch(`/employees/${ws}/cases/${id}`, body),
    archive: (ws, id) => apiService.delete(`/employees/${ws}/cases/${id}`),
    summary: (ws, id, options = {}) => apiService.get(`/employees/${ws}/cases/${id}/summary`, options),
    summaryPdf: (ws, id) => apiService.get(`/employees/${ws}/cases/${id}/summary.pdf`),
    download: (ws, id) => apiService.get(`/employees/${ws}/cases/${id}/download`),
    bulkParse: (ws, file) => {
      const body = new FormData()
      body.append('file', file)
      return apiService.post(`/employees/${ws}/cases/bulk/parse`, body)
    },
    bulkCreate: (ws, body) => apiService.post(`/employees/${ws}/cases/bulk`, body),
    send: (ws, id, body) => apiService.post(`/employees/${ws}/cases/${id}/send`, body),
    remind: (ws, id, body = {}) => apiService.post(`/employees/${ws}/cases/${id}/remind`, body),
    remindMany: (ws, body) => apiService.post(`/employees/${ws}/cases/remind`, body),
    revokeLinks: (ws, id) => apiService.post(`/employees/${ws}/cases/${id}/links/revoke`),
  },

  items: {
    view: (ws, caseId, itemId) => apiService.get(`/employees/${ws}/cases/${caseId}/items/${itemId}/view`),
    download: (ws, caseId, itemId) => apiService.get(`/employees/${ws}/cases/${caseId}/items/${itemId}/download`),
    approve: (ws, caseId, itemId) => apiService.post(`/employees/${ws}/cases/${caseId}/items/${itemId}/approve`),
    reject: (ws, caseId, itemId, body) => apiService.post(`/employees/${ws}/cases/${caseId}/items/${itemId}/reject`, body),
    reopen: (ws, caseId, itemId) => apiService.post(`/employees/${ws}/cases/${caseId}/items/${itemId}/reopen`),
  },

  files: {
    /** `body` is a FormData built by `~/lib/employees/file-prep` (file, page images, page texts, item_id, part_key, intent). */
    upload: (ws, caseId, body) => apiService.post(`/employees/${ws}/cases/${caseId}/files`, body),
    get: (ws, caseId, fileId, options = {}) => apiService.get(`/employees/${ws}/cases/${caseId}/files/${fileId}`, options),
    remove: (ws, caseId, fileId) => apiService.delete(`/employees/${ws}/cases/${caseId}/files/${fileId}`),
    confirm: (ws, caseId, fileId, body = {}) => apiService.post(`/employees/${ws}/cases/${caseId}/files/${fileId}/confirm`, body),
    movePage: (ws, caseId, pageId, body) => apiService.patch(`/employees/${ws}/cases/${caseId}/pages/${pageId}`, body),
    downloadPage: (ws, caseId, pageId) => apiService.get(`/employees/${ws}/cases/${caseId}/pages/${pageId}/download`),
  },

  reviewQueue: (ws, query = {}, options = {}) => apiService.get(`/employees/${ws}/review-queue`, { ...options, query: compactQuery(query) }),
  events: (ws, query = {}, options = {}) => apiService.get(`/employees/${ws}/events`, { ...options, query: compactQuery(query) }),

  settings: {
    get: (ws, options = {}) => apiService.get(`/employees/${ws}/settings`, options),
    update: (ws, body) => apiService.put(`/employees/${ws}/settings`, body),
    logo: (ws, file) => {
      const body = new FormData()
      body.append('logo', file)
      return apiService.post(`/employees/${ws}/settings/logo`, body)
    },
  },

  documentTypes: {
    list: (ws, options = {}) => apiService.get(`/employees/${ws}/document-types`, options),
    create: (ws, body) => apiService.post(`/employees/${ws}/document-types`, body),
    update: (ws, id, body) => apiService.patch(`/employees/${ws}/document-types/${id}`, body),
    archive: (ws, id) => apiService.delete(`/employees/${ws}/document-types/${id}`),
    importFile: (ws, id, file) => {
      const body = new FormData()
      body.append('file', file)
      return apiService.post(`/employees/${ws}/document-types/${id}/import`, body)
    },
    importStatus: (ws, id, options = {}) => apiService.get(`/employees/${ws}/document-types/${id}/import`, options),
  },

  contractTypes: {
    list: (ws, options = {}) => apiService.get(`/employees/${ws}/contract-types`, options),
    create: (ws, body) => apiService.post(`/employees/${ws}/contract-types`, body),
    update: (ws, id, body) => apiService.patch(`/employees/${ws}/contract-types/${id}`, body),
    archive: (ws, id) => apiService.delete(`/employees/${ws}/contract-types/${id}`),
    /** `files` are File objects; `texts` an optional per-file text extracted in the browser. */
    bulk: (ws, body) => apiService.post(`/employees/${ws}/contract-types/bulk`, body),
    file: (ws, id, options = {}) => apiService.get(`/employees/${ws}/contract-types/${id}/file`, options),
    replaceFile: (ws, id, body) => apiService.post(`/employees/${ws}/contract-types/${id}/file`, body),
  },

  members: {
    list: (ws, options = {}) => apiService.get(`/employees/${ws}/members`, options),
    setRole: (ws, userId, body) => apiService.put(`/employees/${ws}/members/${userId}`, body),
  },

  sample: {
    load: (ws) => apiService.post(`/employees/${ws}/sample`),
    remove: (ws) => apiService.delete(`/employees/${ws}/sample`),
  },
}
