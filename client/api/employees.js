import { apiService } from './base'
import { pathSegment, rejectingThrows } from '~/lib/api/path-segment.js'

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

export const employeesApi = rejectingThrows({
  /** `{ enabled, role, abilities: { view, files, create, send, review, settings, roles, delete } }`. */
  access: (ws, options = {}) => apiService.get(`/employees/${pathSegment(ws)}/access`, options),
  overview: (ws, options = {}) => apiService.get(`/employees/${pathSegment(ws)}/overview`, options),

  cases: {
    list: (ws, query = {}, options = {}) => apiService.get(`/employees/${pathSegment(ws)}/cases`, { ...options, query: compactQuery(query) }),
    get: (ws, id, options = {}) => apiService.get(`/employees/${pathSegment(ws)}/cases/${pathSegment(id)}`, options),
    create: (ws, body) => apiService.post(`/employees/${pathSegment(ws)}/cases`, body),
    update: (ws, id, body) => apiService.patch(`/employees/${pathSegment(ws)}/cases/${pathSegment(id)}`, body),
    archive: (ws, id) => apiService.delete(`/employees/${pathSegment(ws)}/cases/${pathSegment(id)}`),
    summary: (ws, id, options = {}) => apiService.get(`/employees/${pathSegment(ws)}/cases/${pathSegment(id)}/summary`, options),
    summaryPdf: (ws, id) => apiService.get(`/employees/${pathSegment(ws)}/cases/${pathSegment(id)}/summary.pdf`),
    download: (ws, id) => apiService.get(`/employees/${pathSegment(ws)}/cases/${pathSegment(id)}/download`),
    bulkParse: (ws, file) => {
      const body = new FormData()
      body.append('file', file)
      return apiService.post(`/employees/${pathSegment(ws)}/cases/bulk/parse`, body)
    },
    bulkCreate: (ws, body) => apiService.post(`/employees/${pathSegment(ws)}/cases/bulk`, body),
    send: (ws, id, body) => apiService.post(`/employees/${pathSegment(ws)}/cases/${pathSegment(id)}/send`, body),
    remind: (ws, id, body = {}) => apiService.post(`/employees/${pathSegment(ws)}/cases/${pathSegment(id)}/remind`, body),
    remindMany: (ws, body) => apiService.post(`/employees/${pathSegment(ws)}/cases/remind`, body),
    revokeLinks: (ws, id) => apiService.post(`/employees/${pathSegment(ws)}/cases/${pathSegment(id)}/links/revoke`),
  },

  items: {
    view: (ws, caseId, itemId) => apiService.get(`/employees/${pathSegment(ws)}/cases/${pathSegment(caseId)}/items/${pathSegment(itemId)}/view`),
    download: (ws, caseId, itemId) => apiService.get(`/employees/${pathSegment(ws)}/cases/${pathSegment(caseId)}/items/${pathSegment(itemId)}/download`),
    approve: (ws, caseId, itemId) => apiService.post(`/employees/${pathSegment(ws)}/cases/${pathSegment(caseId)}/items/${pathSegment(itemId)}/approve`),
    reject: (ws, caseId, itemId, body) => apiService.post(`/employees/${pathSegment(ws)}/cases/${pathSegment(caseId)}/items/${pathSegment(itemId)}/reject`, body),
    reopen: (ws, caseId, itemId) => apiService.post(`/employees/${pathSegment(ws)}/cases/${pathSegment(caseId)}/items/${pathSegment(itemId)}/reopen`),
  },

  files: {
    /** `body` is a FormData built by `~/lib/employees/file-prep` (file, page images, page texts, item_id, part_key, intent). */
    upload: (ws, caseId, body) => apiService.post(`/employees/${pathSegment(ws)}/cases/${pathSegment(caseId)}/files`, body),
    get: (ws, caseId, fileId, options = {}) => apiService.get(`/employees/${pathSegment(ws)}/cases/${pathSegment(caseId)}/files/${pathSegment(fileId)}`, options),
    remove: (ws, caseId, fileId) => apiService.delete(`/employees/${pathSegment(ws)}/cases/${pathSegment(caseId)}/files/${pathSegment(fileId)}`),
    confirm: (ws, caseId, fileId, body = {}) => apiService.post(`/employees/${pathSegment(ws)}/cases/${pathSegment(caseId)}/files/${pathSegment(fileId)}/confirm`, body),
    movePage: (ws, caseId, pageId, body) => apiService.patch(`/employees/${pathSegment(ws)}/cases/${pathSegment(caseId)}/pages/${pathSegment(pageId)}`, body),
    downloadPage: (ws, caseId, pageId) => apiService.get(`/employees/${pathSegment(ws)}/cases/${pathSegment(caseId)}/pages/${pathSegment(pageId)}/download`),
  },

  reviewQueue: (ws, query = {}, options = {}) => apiService.get(`/employees/${pathSegment(ws)}/review-queue`, { ...options, query: compactQuery(query) }),
  events: (ws, query = {}, options = {}) => apiService.get(`/employees/${pathSegment(ws)}/events`, { ...options, query: compactQuery(query) }),

  settings: {
    get: (ws, options = {}) => apiService.get(`/employees/${pathSegment(ws)}/settings`, options),
    update: (ws, body) => apiService.put(`/employees/${pathSegment(ws)}/settings`, body),
    logo: (ws, file) => {
      const body = new FormData()
      body.append('logo', file)
      return apiService.post(`/employees/${pathSegment(ws)}/settings/logo`, body)
    },
  },

  documentTypes: {
    list: (ws, options = {}) => apiService.get(`/employees/${pathSegment(ws)}/document-types`, options),
    create: (ws, body) => apiService.post(`/employees/${pathSegment(ws)}/document-types`, body),
    update: (ws, id, body) => apiService.patch(`/employees/${pathSegment(ws)}/document-types/${pathSegment(id)}`, body),
    archive: (ws, id) => apiService.delete(`/employees/${pathSegment(ws)}/document-types/${pathSegment(id)}`),
    importFile: (ws, id, file) => {
      const body = new FormData()
      body.append('file', file)
      return apiService.post(`/employees/${pathSegment(ws)}/document-types/${pathSegment(id)}/import`, body)
    },
    importStatus: (ws, id, options = {}) => apiService.get(`/employees/${pathSegment(ws)}/document-types/${pathSegment(id)}/import`, options),
  },

  contractTypes: {
    list: (ws, options = {}) => apiService.get(`/employees/${pathSegment(ws)}/contract-types`, options),
    create: (ws, body) => apiService.post(`/employees/${pathSegment(ws)}/contract-types`, body),
    update: (ws, id, body) => apiService.patch(`/employees/${pathSegment(ws)}/contract-types/${pathSegment(id)}`, body),
    archive: (ws, id) => apiService.delete(`/employees/${pathSegment(ws)}/contract-types/${pathSegment(id)}`),
    /** `files` are File objects; `texts` an optional per-file text extracted in the browser. */
    bulk: (ws, body) => apiService.post(`/employees/${pathSegment(ws)}/contract-types/bulk`, body),
    file: (ws, id, options = {}) => apiService.get(`/employees/${pathSegment(ws)}/contract-types/${pathSegment(id)}/file`, options),
    replaceFile: (ws, id, body) => apiService.post(`/employees/${pathSegment(ws)}/contract-types/${pathSegment(id)}/file`, body),
  },

  members: {
    list: (ws, options = {}) => apiService.get(`/employees/${pathSegment(ws)}/members`, options),
    setRole: (ws, userId, body) => apiService.put(`/employees/${pathSegment(ws)}/members/${pathSegment(userId)}`, body),
  },

  sample: {
    load: (ws) => apiService.post(`/employees/${pathSegment(ws)}/sample`),
    remove: (ws) => apiService.delete(`/employees/${pathSegment(ws)}/sample`),
  },
})
