import { apiService } from './base'
import { pathSegment, rejectingThrows } from '~/lib/api/path-segment.js'

/**
 * Workspace address book and bulk send.
 *
 * Both live under the workspace rather than the user: a contact belongs to the
 * team, not to whoever happened to type it in, and a batch sent by one admin
 * has to be visible to the next.
 */
export const contactsApi = rejectingThrows({
  list: (workspaceId, options) =>
    apiService.get(`/open/workspaces/${pathSegment(workspaceId)}/contacts`, options),
  get: (workspaceId, contactId, options) =>
    apiService.get(`/open/workspaces/${pathSegment(workspaceId)}/contacts/${pathSegment(contactId)}`, options),
  create: (workspaceId, data) =>
    apiService.post(`/open/workspaces/${pathSegment(workspaceId)}/contacts`, data),
  update: (workspaceId, contactId, data) =>
    apiService.put(`/open/workspaces/${pathSegment(workspaceId)}/contacts/${pathSegment(contactId)}`, data),
  delete: (workspaceId, contactId) =>
    apiService.delete(`/open/workspaces/${pathSegment(workspaceId)}/contacts/${pathSegment(contactId)}`),

  // One action over many rows. The server decides which rows those are — the
  // caller sends either ids or the filters, never a list it scraped off the
  // page, so "delete all 900 search results" cannot silently delete the 25
  // that happened to be visible.
  bulk: (workspaceId, data) =>
    apiService.post(`/open/workspaces/${pathSegment(workspaceId)}/contacts/bulk`, data),

  import: (workspaceId, data) =>
    apiService.post(`/open/workspaces/${pathSegment(workspaceId)}/contacts/import`, data),

  // Asked for as text rather than JSON: the response is a CSV body, and the
  // default parse would either mangle it or throw on the leading BOM.
  export: (workspaceId, query) =>
    apiService.get(`/open/workspaces/${pathSegment(workspaceId)}/contacts/export`, {
      query,
      responseType: 'text',
    }),

  groups: {
    list: (workspaceId, options) =>
      apiService.get(`/open/workspaces/${pathSegment(workspaceId)}/contact-groups`, options),
    create: (workspaceId, data) =>
      apiService.post(`/open/workspaces/${pathSegment(workspaceId)}/contact-groups`, data),
    update: (workspaceId, groupId, data) =>
      apiService.put(`/open/workspaces/${pathSegment(workspaceId)}/contact-groups/${pathSegment(groupId)}`, data),
    delete: (workspaceId, groupId) =>
      apiService.delete(`/open/workspaces/${pathSegment(workspaceId)}/contact-groups/${pathSegment(groupId)}`),
  },
})

export const bulkSendApi = rejectingThrows({
  list: (workspaceId, options) =>
    apiService.get(`/open/workspaces/${pathSegment(workspaceId)}/bulk-sends`, options),
  get: (workspaceId, bulkSendId, options) =>
    apiService.get(`/open/workspaces/${pathSegment(workspaceId)}/bulk-sends/${pathSegment(bulkSendId)}`, options),

  // Which forms can be sent at all, and what each costs per recipient. The
  // forms *list* payload is trimmed to id/title, so a picker built on it
  // cannot tell a form that routes somewhere from one that does not — and the
  // difference is only discovered after choosing.
  forms: (workspaceId, options) =>
    apiService.get(`/open/workspaces/${pathSegment(workspaceId)}/bulk-sends/forms`, options),

  // Read-only and deliberately separate from create: the cost has to be
  // visible before anything is committed to, because a batch that runs out of
  // quota part-way cannot be unwound.
  estimate: (workspaceId, data) =>
    apiService.post(`/open/workspaces/${pathSegment(workspaceId)}/bulk-sends/estimate`, data),

  create: (workspaceId, data) =>
    apiService.post(`/open/workspaces/${pathSegment(workspaceId)}/bulk-sends`, data, { retry: 0 }),
  send: (workspaceId, bulkSendId) =>
    apiService.post(`/open/workspaces/${pathSegment(workspaceId)}/bulk-sends/${pathSegment(bulkSendId)}/send`, {}, { retry: 0 }),

  // Give a sign-mode form the one signing step a bulk send needs, so the owner
  // is not sent to the form builder to hand-build an approval chain purely to
  // satisfy an internal requirement. Additive on the server: a form that
  // already has steps keeps them untouched.
  ensureRecipientStep: (workspaceId, data) =>
    apiService.post(`/open/workspaces/${pathSegment(workspaceId)}/bulk-sends/recipient-step`, data),

  // Chase the people who have not answered. Fill batches only — a sign batch
  // is already chased by the signing round's own cadence.
  remind: (workspaceId, bulkSendId) =>
    apiService.post(`/open/workspaces/${pathSegment(workspaceId)}/bulk-sends/${pathSegment(bulkSendId)}/remind`),
})

// The recipient's end of a fill batch. Public: the token from the email is the
// only credential, so this call carries no workspace and no session.
export const bulkInviteApi = rejectingThrows({
  resolve: (token, options) => apiService.get(`/bulk-invites/${pathSegment(token)}`, options),
})
