import { apiService } from './base'

/**
 * Morning (חשבונית ירוקה) accounting integration.
 *
 * Every endpoint here is admin-only and gated server-side by MorningAvailability.
 * The client mirrors those gates for UX only — the server stays authoritative.
 */
export const morningApi = {
  connections: {
    list: (workspaceId, options) =>
      apiService.get(`/open/workspaces/${workspaceId}/morning-connections`, options),
    get: (workspaceId, connectionId, options) =>
      apiService.get(`/open/workspaces/${workspaceId}/morning-connections/${connectionId}`, options),
    // Rename only. Connections are created by approval, never by pasting a key.
    update: (workspaceId, connectionId, data) =>
      apiService.put(`/open/workspaces/${workspaceId}/morning-connections/${connectionId}`, data),
    // "Check again": a fresh token exchange plus the business facts.
    test: (workspaceId, connectionId) =>
      apiService.post(`/open/workspaces/${workspaceId}/morning-connections/${connectionId}/test`),
    // What disconnecting would stop, for the confirmation dialog.
    disconnectImpact: (workspaceId, connectionId, options) =>
      apiService.get(`/open/workspaces/${workspaceId}/morning-connections/${connectionId}/disconnect-impact`, options),
    // Finish a reconnect: every form on `connectionId` moves to `toConnectionId`.
    moveForms: (workspaceId, connectionId, toConnectionId) =>
      apiService.post(`/open/workspaces/${workspaceId}/morning-connections/${connectionId}/move-forms`, {
        to_connection_id: toConnectionId,
        confirm: true,
      }),
    // A made-up quotation rendered by Morning with the business's own header.
    samplePreview: (workspaceId, connectionId) =>
      apiService.post(`/open/workspaces/${workspaceId}/morning-connections/${connectionId}/sample-preview`),
    // Disconnecting blocks future writes and preserves issuance history.
    delete: (workspaceId, connectionId) =>
      apiService.delete(`/open/workspaces/${workspaceId}/morning-connections/${connectionId}`),
    // Asks Formy support to set the connection up. Ungated on purpose: the
    // people who need it are the ones who do not have the integration yet.
    requestSetup: (workspaceId, data) =>
      apiService.post(`/open/workspaces/${workspaceId}/morning-connections/setup-request`, data),
  },

  // Connecting by approval: Morning emails the owner a link, and the
  // connection appears once they approve it.
  connect: {
    options: (workspaceId, options) =>
      apiService.get(`/open/workspaces/${workspaceId}/morning-connections/connect`, options),
    request: (workspaceId, data) =>
      apiService.post(`/open/workspaces/${workspaceId}/morning-connections/approval-requests`, data),
    status: (workspaceId, attemptId, options) =>
      apiService.get(`/open/workspaces/${workspaceId}/morning-connections/approval-requests/${attemptId}`, options),
    cancel: (workspaceId, attemptId) =>
      apiService.post(`/open/workspaces/${workspaceId}/morning-connections/approval-requests/${attemptId}/cancel`),
    resend: (workspaceId, attemptId) =>
      apiService.post(`/open/workspaces/${workspaceId}/morning-connections/approval-requests/${attemptId}/resend`),
  },

  // Previews never create, enrich or email anything in Morning.
  preview: (formId, data) =>
    apiService.post(`/open/forms/${formId}/integrations/morning/preview`, data),

  issuances: {
    list: (formId, options) =>
      apiService.get(`/open/forms/${formId}/integrations/morning/issuances`, options),
    paused: (formId, options) =>
      apiService.get(`/open/forms/${formId}/integrations/morning/issuances/paused`, options),
    // Reconcile searches Morning for the stable reference. It never creates a
    // document — it is the only safe action for an uncertain outcome.
    reconcile: (formId, issuanceId) =>
      apiService.post(`/open/forms/${formId}/integrations/morning/issuances/${issuanceId}/reconcile`),
    link: (formId, issuanceId, data) =>
      apiService.post(`/open/forms/${formId}/integrations/morning/issuances/${issuanceId}/link`, data),
    // Only ever offered for failed_safe rows, where nothing was created.
    retry: (formId, issuanceId) =>
      apiService.post(`/open/forms/${formId}/integrations/morning/issuances/${issuanceId}/retry`),
    reprocess: (formId, data) =>
      apiService.post(`/open/forms/${formId}/integrations/morning/issuances/reprocess`, data),
  },
}
