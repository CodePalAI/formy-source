import { apiService } from './base'
import { pathSegment, rejectingThrows } from '~/lib/api/path-segment.js'

/**
 * "עין שנייה" — the insurance-proposal checker. Every call the screens make.
 *
 * A drop of PDFs becomes queued checks; each check is polled until it is done
 * (about a minute) and then read whole: verdict, findings pinned to pages,
 * checklist, summary and the message for the agent. Contract:
 * docs/features/proposal-review.mdx.
 *
 * Each call is written out in full so the MCP coverage inventory can read it.
 */

/** Drops empty filter values so the query string only says what was chosen. */
export function reviewQuery(query = {}) {
  return Object.fromEntries(
    Object.entries(query).filter(([, value]) => value !== undefined && value !== null && value !== ''),
  )
}

function filesBody(files) {
  const body = new FormData()
  files.forEach((file) => body.append('files[]', file))
  return body
}

export const reviewApi = rejectingThrows({
  /** `{ enabled, can_write, paused, retention_days, max_pages, max_files, max_file_mb }` — the gate for the menu entry and the pages. */
  access: (workspaceId, options = {}) => apiService.get(`/review/${pathSegment(workspaceId)}/access`, options),

  documents: {
    /** `{ data, meta, counts }`; filters `status` (processing|done|failed), `verdict`, `q`. */
    list: (workspaceId, query = {}, options = {}) =>
      apiService.get(`/review/${pathSegment(workspaceId)}/documents`, { query: reviewQuery(query), ...options }),

    /** One drop (up to 40 files): `{ accepted: [{ document, duplicate }], rejected: [{ filename, message }] }`. */
    upload: (workspaceId, files) =>
      apiService.post(`/review/${pathSegment(workspaceId)}/documents`, filesBody(files), { retry: 0 }),

    get: (workspaceId, documentId, options = {}) =>
      apiService.get(`/review/${pathSegment(workspaceId)}/documents/${pathSegment(documentId)}`, options),

    /** The agent message as staff edited it. */
    saveMessage: (workspaceId, documentId, message) =>
      apiService.patch(`/review/${pathSegment(workspaceId)}/documents/${pathSegment(documentId)}`, { agent_message_he: message }, { retry: 0 }),

    /** "מחיקה עכשיו": the PDF, thumbnails and findings are erased at once. */
    remove: (workspaceId, documentId) =>
      apiService.delete(`/review/${pathSegment(workspaceId)}/documents/${pathSegment(documentId)}`, { retry: 0 }),

    /** A corrected version of the proposal, checked and compared with this one. */
    recheck: (workspaceId, documentId, file) =>
      apiService.post(`/review/${pathSegment(workspaceId)}/documents/${pathSegment(documentId)}/recheck`, filesBody([file]), { retry: 0 }),

    retry: (workspaceId, documentId) =>
      apiService.post(`/review/${pathSegment(workspaceId)}/documents/${pathSegment(documentId)}/retry`, null, { retry: 0 }),
  },

  findings: {
    /** `{ status: 'dismissed', reason }`, `{ status: 'open' }` or `{ seen: true|false }`. */
    update: (workspaceId, findingId, body) =>
      apiService.patch(`/review/${pathSegment(workspaceId)}/findings/${pathSegment(findingId)}`, body, { retry: 0 }),
  },
})
