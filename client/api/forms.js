import { apiService } from './base'
import { formPathSegment, rejectingThrows } from '~/lib/forms/form-path-segment.js'
import { pathSegment } from '~/lib/api/path-segment.js'

function editableFormData(data) {
  if (!['document_template', 'document_templates_available'].some(key => Object.hasOwn(data || {}, key))) return data
  const payload = { ...(typeof data.data === 'function' ? data.data() : data) }
  delete payload.document_template
  delete payload.document_templates_available
  return payload
}

// A slug or id that cannot stand as one path segment is refused before any
// request is made (lib/forms/form-path-segment.js), as a rejected promise.
export const formsApi = rejectingThrows({
  // Form views
  view: (slug, options) => apiService.get(`/forms/${formPathSegment(slug)}/view`, options),

  // Form operations
  list: (workspaceId, options) => apiService.get(`/open/workspaces/${pathSegment(workspaceId)}/forms`, options),
  get: (slug, options) => apiService.get(`/open/forms/${formPathSegment(slug)}`, options),
  getById: (id, options) => apiService.get(`/open/forms/${formPathSegment(id)}`, options),
  publicGet: (slug, options) => apiService.get(`/forms/${formPathSegment(slug)}`, options),
  publicGetById: (id, options) => apiService.get(`/forms/${formPathSegment(id)}`, options),
  // A personal fill link: the token in the path of a POST, so its answers
  // never sit in a query string or a GET log line (pages/r/[token].vue).
  openFillLink: (token) => apiService.post(`/fill/${pathSegment(token)}/open`, {}, { retry: 0 }),
  
  create: (data) => apiService.post('/open/forms', editableFormData(data), { retry: 0 }),
  import: (data) => apiService.post('/open/forms/import', data, { retry: 0 }),
  update: (id, data, { signal } = {}) => apiService.put(`/open/forms/${formPathSegment(id)}`, editableFormData(data), {
    retry: 0,
    headers: Number.isSafeInteger(data.definition_revision)
      ? { 'If-Match': `"form-${id}-v${data.definition_revision}"` }
      : {},
    ...(signal ? { signal } : {}),
  }),
  delete: (id, expectedRevision) => apiService.delete(`/open/forms/${formPathSegment(id)}`, { body: { expected_revision: expectedRevision }, retry: 0 }),
  duplicate: (id, expectedRevision) => apiService.post(`/open/forms/${formPathSegment(id)}/duplicate`, { expected_revision: expectedRevision }, { retry: 0 }),
  dismissStrippedFeatures: (id) => apiService.delete(`/open/forms/${formPathSegment(id)}/plan-stripped-features`),

  // Running numbers: what the next response receives, a dry run of a change,
  // and applying the prefix, padding and next number together.
  autoNumber: {
    get: (id) => apiService.get(`/open/forms/${formPathSegment(id)}/auto-number`),
    preview: (id, data) => apiService.post(`/open/forms/${formPathSegment(id)}/auto-number/preview`, data, { retry: 0 }),
    update: (id, data) => apiService.put(`/open/forms/${formPathSegment(id)}/auto-number`, data, { retry: 0 }),
  },

  // Mint a short-lived signed URL for a server-rendered PDF of the blank form.
  // Returns 404 when the server-side PDF pipeline is disabled
  // (`FORMY_PDF_ENABLED`) and 502 when the renderer itself fails, in which
  // case callers fall back to the browser print pipeline.
  pdfLink: (id) => apiService.get(`/open/forms/${formPathSegment(id)}/pdf-link`),

  // Dashboard redesign — favourites, bulk actions, folders, activity feed.
  togglePin: (id) => apiService.patch(`/open/forms/${formPathSegment(id)}/pin`),
  bulk: (workspaceId, payload) => apiService.post(`/open/forms/bulk/${pathSegment(workspaceId)}`, payload, { retry: 0 }),

  // Formy — workspace-wide bulk edits, and bulk print-ready PDF export.
  // Each starts a queued job and is then polled for progress; the export
  // finishes with a short-lived signed `file_url`.
  bulkReplace: {
    preview: (workspaceId, payload) => apiService.post(`/open/forms/bulk-replace/${pathSegment(workspaceId)}/preview`, payload),
    start: (workspaceId, payload) => apiService.post(`/open/forms/bulk-replace/${pathSegment(workspaceId)}`, payload, { retry: 0 }),
    status: (workspaceId, jobId, options) => apiService.get(`/open/forms/bulk-replace/${pathSegment(workspaceId)}/status/${pathSegment(jobId)}`, options),
  },
  bulkNotice: {
    preview: (workspaceId, payload) => apiService.post(`/open/forms/bulk-notice/${pathSegment(workspaceId)}/preview`, payload),
    start: (workspaceId, payload) => apiService.post(`/open/forms/bulk-notice/${pathSegment(workspaceId)}`, payload, { retry: 0 }),
    status: (workspaceId, jobId, options) => apiService.get(`/open/forms/bulk-notice/${pathSegment(workspaceId)}/status/${pathSegment(jobId)}`, options),
  },
  // Putting a bulk run back. Driven by the run's id, which is also the marker
  // written onto every version it created, so a change stays reversible after
  // the job record that reported it has expired.
  bulkUndo: {
    preview: (workspaceId, payload) => apiService.post(`/open/forms/bulk-undo/${pathSegment(workspaceId)}/preview`, payload),
    start: (workspaceId, payload) => apiService.post(`/open/forms/bulk-undo/${pathSegment(workspaceId)}`, payload, { retry: 0 }),
    status: (workspaceId, jobId, options) => apiService.get(`/open/forms/bulk-undo/${pathSegment(workspaceId)}/status/${pathSegment(jobId)}`, options),
  },
  // Turning an archive of printable documents into forms. Sent in batches as
  // multipart, then polled as a set — one status request per batch rather than
  // one per document, which at a few hundred files is the difference between
  // polling and a self-inflicted rate limit.
  bulkImport: {
    start: (workspaceId, files) => {
      const body = new FormData()
      files.forEach(file => body.append('files[]', file))
      return apiService.post(`/open/forms/bulk-import/${pathSegment(workspaceId)}`, body)
    },
    status: (workspaceId, ids, options) => apiService.post(`/open/forms/bulk-import/${pathSegment(workspaceId)}/status`, { ids }, options),
  },
  bulkPdf: {
    start: (workspaceId, payload) => apiService.post(`/open/forms/bulk-pdf/${pathSegment(workspaceId)}`, payload),
    status: (workspaceId, jobId, options) => apiService.get(`/open/forms/bulk-pdf/${pathSegment(workspaceId)}/status/${pathSegment(jobId)}`, options),
  },
  folders: {
    list: (workspaceId, options) => apiService.get(`/open/workspaces/${pathSegment(workspaceId)}/folders`, options),
    create: (workspaceId, data) => apiService.post(`/open/workspaces/${pathSegment(workspaceId)}/folders`, data),
    update: (workspaceId, folderId, data) => apiService.put(`/open/workspaces/${pathSegment(workspaceId)}/folders/${pathSegment(folderId)}`, data),
    delete: (workspaceId, folderId) => apiService.delete(`/open/workspaces/${pathSegment(workspaceId)}/folders/${pathSegment(folderId)}`),
  },
  activity: (workspaceId, options) => apiService.get(`/open/workspaces/${pathSegment(workspaceId)}/activity`, options),

  // Phase 5d — trash lifecycle.
  trashed: (workspaceId, options) => apiService.get(`/open/workspaces/${pathSegment(workspaceId)}/forms/trashed`, options),
  restore: (slug, expectedRevision) => apiService.post(`/open/forms/${formPathSegment(slug)}/restore`, { expected_revision: expectedRevision }, { retry: 0 }),
  forceDelete: (slug, expectedRevision) => apiService.delete(`/open/forms/${formPathSegment(slug)}/force`, { body: { expected_revision: expectedRevision }, retry: 0 }),
  // Bulk trash lifecycle. `slugs` is an array of slugs, or the string 'all'
  // to act on the entire trash (restore-all / empty-trash).
  bulkRestore: (workspaceId, slugs, expectedRevisions) =>
    apiService.post(`/open/workspaces/${pathSegment(workspaceId)}/forms/trashed/restore`, { slugs, expected_revisions: expectedRevisions }, { retry: 0 }),
  bulkForceDelete: (workspaceId, slugs, expectedRevisions) =>
    apiService.post(`/open/workspaces/${pathSegment(workspaceId)}/forms/trashed/force-delete`, { slugs, expected_revisions: expectedRevisions }, { retry: 0 }),

  // Formy MVP dashboard endpoints (workspace resolved from CurrentActor).
  dashboard: {
    list: (options) => apiService.get('/open/dashboard/forms', options),
    rename: (id, title, expectedRevision) => apiService.patch(`/open/dashboard/forms/${formPathSegment(id)}/rename`, { title, expected_revision: expectedRevision }, { retry: 0 }),
    setVisibility: (id, visibility, expectedRevision) => apiService.patch(`/open/dashboard/forms/${formPathSegment(id)}/visibility`, { visibility, expected_revision: expectedRevision }, { retry: 0 }),
  },

  // Form utilities
  regenerateLink: (id, option, expectedRevision) => apiService.put(`/open/forms/${formPathSegment(id)}/regenerate-link/${pathSegment(option)}`, { expected_revision: expectedRevision }, { retry: 0 }),
  mobileEditorEmail: (id) => apiService.get(`/open/forms/${formPathSegment(id)}/mobile-editor-email`),
  updateWorkspace: (id, workspaceId, data) => apiService.post(`/open/forms/${formPathSegment(id)}/workspace/${pathSegment(workspaceId)}`, data, { retry: 0 }),

  // Form submissions
  submissions: {
    list: (formId, options) => apiService.get(`/open/forms/${formPathSegment(formId)}/submissions`, options),
    fetch: (formId, submissionId, options) => apiService.get(`/open/forms/${formPathSegment(formId)}/submissions/${formPathSegment(submissionId)}`, options),
    get: (slug, submissionId, options) => apiService.get(`/forms/${formPathSegment(slug)}/submissions/${formPathSegment(submissionId)}`, options),
    update: (formId, submissionId, data, options = {}) =>
      apiService.put(`/open/forms/${formPathSegment(formId)}/submissions/${formPathSegment(submissionId)}`, data, { ...options, retry: 0 }),
    delete: (formId, submissionId, data, options = {}) =>
      apiService.delete(`/open/forms/${formPathSegment(formId)}/submissions/${formPathSegment(submissionId)}`, { ...options, body: data, retry: 0 }),
    deleteMulti: (formId, data) =>
      apiService.post(`/open/forms/${formPathSegment(formId)}/submissions/multi`, data, { retry: 0 }),
    export: (formId, data) => apiService.post(`/open/forms/${formPathSegment(formId)}/submissions/export`, data),
    // Preserve response headers and bytes without changing legacy CSV callers.
    exportDownload: (formId, data, options = {}) => {
      let response
      return apiService.post(`/open/forms/${formPathSegment(formId)}/submissions/export`, data, {
        ...options,
        responseType: 'stream',
        onResponse: (context) => { response = context.response },
      }).then(body => ({ body, headers: response.headers, ok: response.ok, status: response.status }))
    },
    exportStatus: (formId, jobId, options) => apiService.get(`/open/forms/${formPathSegment(formId)}/submissions/export/status/${pathSegment(jobId)}`, options),
    // Mint a fresh signed URL for a submission file. The URLs embedded in the
    // listing response expire after a few minutes, so previews and downloads
    // ask for a new one instead of following a dead link.
    fileLink: (formId, fileName) =>
      apiService.get(`/open/forms/${formPathSegment(formId)}/submissions/file-link`, { query: { name: fileName } }),
    // Mint a short-lived signed URL for the rendered submission PDF. Returns
    // 404 when the server-side PDF pipeline is disabled (`FORMY_PDF_ENABLED`),
    // in which case callers fall back to the browser print pipeline.
    pdfLink: (formId, submissionId) =>
      apiService.get(`/open/forms/${formPathSegment(formId)}/submissions/${formPathSegment(submissionId)}/pdf-link`),
    answer: (slug, data, options = {}) => apiService.post(`/forms/${formPathSegment(slug)}/answer`, data, { ...options, retry: 0 })
  },

  // "שמירה והמשך אחר כך": what an emailed resume link opens, and the
  // respondent's way to cancel it. POSTs, so the token never sits in a URL.
  resume: {
    open: (slug, token) => apiService.post(`/forms/${formPathSegment(slug)}/resume`, { token }, { retry: 0 }),
    revoke: (slug, data) => apiService.post(`/forms/${formPathSegment(slug)}/resume/revoke`, data, { retry: 0 }),
  },

  // Signed-submission evidence (public, throttled). Used by the submissions
  // table to show the audit trail behind a signature.
  signature: {
    verify: (reference) => apiService.post('/signature/verify', { reference }),
  },

  // Form stats
  stats: (workspaceId, formId, options) => apiService.get(`/open/workspaces/${pathSegment(workspaceId)}/form-stats/${formPathSegment(formId)}`, options),
  statsDetails: (workspaceId, formId, options) => apiService.get(`/open/workspaces/${pathSegment(workspaceId)}/form-stats-details/${formPathSegment(formId)}`, options),
  summary: (workspaceId, formId, options) => apiService.get(`/open/workspaces/${pathSegment(workspaceId)}/form-summary/${formPathSegment(formId)}`, options),
  summaryFieldValues: (workspaceId, formId, fieldId, options) => apiService.get(`/open/workspaces/${pathSegment(workspaceId)}/form-summary/${formPathSegment(formId)}/fields/${formPathSegment(fieldId)}/values`, options),
  summaryFieldBreakdown: (workspaceId, formId, fieldId, options) => apiService.get(`/open/workspaces/${pathSegment(workspaceId)}/form-summary/${formPathSegment(formId)}/fields/${formPathSegment(fieldId)}/breakdown`, options),
  versions: (workspaceId, formId, options) => apiService.get(`/open/workspaces/${pathSegment(workspaceId)}/form-versions/${formPathSegment(formId)}`, options),
  restoreVersion: (workspaceId, formId, versionId, expectedRevision) => apiService.post(`/open/workspaces/${pathSegment(workspaceId)}/form-versions/${formPathSegment(formId)}/${formPathSegment(versionId)}/restore`, { expected_revision: expectedRevision }, { retry: 0 }),
  pdfTemplates: {
    list: (workspaceId, formId) => apiService.get(`/open/workspaces/${pathSegment(workspaceId)}/pdf-templates/${formPathSegment(formId)}`, { query: { with_revision: true } }),
    create: (workspaceId, formId, data) => apiService.post(`/open/workspaces/${pathSegment(workspaceId)}/pdf-templates/${formPathSegment(formId)}`, data, { retry: 0 }),
    update: (workspaceId, formId, id, data) => apiService.put(`/open/workspaces/${pathSegment(workspaceId)}/pdf-templates/${formPathSegment(formId)}/${formPathSegment(id)}`, data, { retry: 0 }),
    delete: (workspaceId, formId, id, expectedRevision) => apiService.delete(`/open/workspaces/${pathSegment(workspaceId)}/pdf-templates/${formPathSegment(formId)}/${formPathSegment(id)}`, { body: { expected_revision: expectedRevision }, retry: 0 }),
  },

  // File operations
  assets: {
    upload: (data, options) => apiService.post('/open/forms/assets/upload', data, options),
    view: (formId, filename, options) => apiService.get(`/open/forms/${formPathSegment(formId)}/uploaded-file/${pathSegment(filename)}`, options)
  },

  // AI form generation
  ai: {
    generate: (data) => apiService.post('/forms/ai/generate', data),
    generateFields: (data) => apiService.post('/forms/ai/generate-fields', data),
    get: (generationId, options) => apiService.get(`/forms/ai/${pathSegment(generationId)}`, options),
    createNotifications: (formId, data) => apiService.post(`/forms/${formPathSegment(formId)}/ai/notifications`, data),
    generateFormula: (data) => apiService.post('/forms/ai/generate-formula', data),
    // Reads an uploaded paper form - a scan, a phone photo or a PDF - into a
    // field list. Sent as multipart rather than JSON because the document is
    // the payload; base64ing it into a JSON body would inflate it by a third
    // for no gain.
    readDocument: (file, { workspaceId } = {}) => {
      const body = new FormData()
      body.append('file', file)
      if (workspaceId) body.append('workspace_id', String(workspaceId))
      return apiService.post('/forms/ai/read-document', body)
    },
    // Stages one file ahead of the request that will read it. No model is
    // called and nothing is charged - the upload happens while the author is
    // still writing, so pressing generate is instant rather than starting a
    // transfer they believed had already finished.
    //
    // No progress callback: the transport is fetch-based, which cannot report
    // upload progress, and a bar animated on a timer is a lie an author on a
    // slow connection catches. The tray shows an honest indeterminate state
    // instead.
    // The workspace on screen decides the attachment ceilings: inside an
    // organisation's workspace its contract's, not the author's own plan's.
    uploadAttachment: (file, { signal, workspaceId } = {}) => {
      const body = new FormData()
      body.append('file', file)
      if (workspaceId) body.append('workspace_id', String(workspaceId))
      return apiService.post('/forms/ai/attachments', body, { signal })
    },
    // What a form was generated from, so the editor's assistant can open the
    // conversation with the request that built it.
    origin: (formId, options) => apiService.get(`/forms/${formPathSegment(formId)}/ai/origin`, options),
    // One turn of the editor's "chat with your form" conversation. The form
    // travels in the payload because the author is talking about the version on
    // their screen, unsaved edits included.
    chat: (data) => apiService.post('/forms/ai/chat', data),
    // Remaining monthly allowance, so a surface can say what is left before the
    // author spends it rather than only after. Given `workspace_id`, inside an
    // organisation's workspace it is the organisation's pooled yearly quota.
    usage: (options) => apiService.get('/forms/ai/usage', options)
  },

  // The converter that works without an account. The capability the upload
  // returns is the only thing that reads the result back or claims it into an
  // account, and it travels in a header, never in a URL.
  aiGuest: {
    status: (options) => apiService.get('/forms/ai-guest/status', options),
    generate: (file, { captchaToken, consentVersion, deviceId } = {}) => {
      const body = new FormData()
      body.append('file', file)
      body.append('consent', '1')
      body.append('consent_version', consentVersion || '')
      body.append('g-recaptcha-response', captchaToken || '')
      return apiService.post('/forms/ai-guest/generate', body, {
        headers: deviceId ? { 'X-Formy-Guest-Device': deviceId } : {},
        retry: 0,
      })
    },
    get: (capability, options = {}) => apiService.get('/forms/ai-guest/completion', {
      ...options,
      headers: { ...(options.headers || {}), 'X-Formy-Guest-Capability': capability },
    }),
    claim: (capability) => apiService.post('/forms/ai-guest/claim', {}, {
      headers: { 'X-Formy-Guest-Capability': capability },
      retry: 0,
    }),
  },

  // Stripe/Payment
  stripe: {
    getAccount: (slug, options) => apiService.get(`/forms/${formPathSegment(slug)}/stripe-connect/get-account`, options),
    createPaymentIntent: (slug, data) => apiService.post(`/forms/${formPathSegment(slug)}/stripe-connect/payment-intent`, data)
  },

  // Integrations
  integrations: {
    list: (formId, options) => apiService.get(`/open/forms/${formPathSegment(formId)}/integrations`, options),
    create: (formId, data) => apiService.post(`/open/forms/${formPathSegment(formId)}/integrations`, data),
    update: (formId, integrationId, data) => apiService.put(`/open/forms/${formPathSegment(formId)}/integrations/${formPathSegment(integrationId)}`, data),
    setStatus: (formId, integrationId, status) =>
      apiService.put(`/open/forms/${formPathSegment(formId)}/integrations/${formPathSegment(integrationId)}/status`, { status }),
    delete: (formId, integrationId, expectedRevision) => apiService.delete(`/open/forms/${formPathSegment(formId)}/integrations/${formPathSegment(integrationId)}`, { body: { expected_revision: expectedRevision }, retry: 0 }),
    events: (formId, integrationId, options) => apiService.get(`/open/forms/${formPathSegment(formId)}/integrations/${formPathSegment(integrationId)}/events`, options),
    // Not form-scoped: "we need a tool you don't offer yet", sent from the
    // catalogue modal. The requester is read off the session server-side.
    request: (data) => apiService.post('/open/integrations/request', data),
    submissionCopy: {
      get: (formId, fieldId, options) =>
        apiService.get(`/open/forms/${formPathSegment(formId)}/email-fields/${formPathSegment(fieldId)}/submission-copy`, options),
      update: (formId, fieldId, data) =>
        apiService.put(`/open/forms/${formPathSegment(formId)}/email-fields/${formPathSegment(fieldId)}/submission-copy`, data, { retry: 0 }),
    },
    googleSheets: {
      pickerSession: (formId, oauthId, options) =>
        apiService.post(`/open/forms/${formPathSegment(formId)}/integrations/google-sheets/picker-session`, { oauth_id: oauthId }, { ...options, retry: 0 }),
      pickerSelection: (formId, oauthId, spreadsheetId, options) =>
        apiService.post(`/open/forms/${formPathSegment(formId)}/integrations/google-sheets/picker-selection`, { oauth_id: oauthId, spreadsheet_id: spreadsheetId }, { ...options, retry: 0 }),
      linkOptions: (formId) =>
        apiService.get(`/open/forms/${formPathSegment(formId)}/integrations/google-sheets/link-options`, { retry: 0 }),
      columnPreflight: (formId, integrationId) =>
        apiService.get(`/open/forms/${formPathSegment(formId)}/integrations/${formPathSegment(integrationId)}/sheets-columns/preflight`, { retry: 0 }),
      columnAction: (formId, integrationId, action, data) =>
        apiService.post(`/open/forms/${formPathSegment(formId)}/integrations/${formPathSegment(integrationId)}/sheets-columns/${formPathSegment(action)}`, data, { retry: 0 }),
      destinations: (formId, oauthId, options) =>
        apiService.get(`/open/forms/${formPathSegment(formId)}/integrations/google-sheets/destinations`, { ...options, query: { oauth_id: oauthId } }),
      sheets: (formId, spreadsheetId, oauthId, options) =>
        apiService.get(`/open/forms/${formPathSegment(formId)}/integrations/google-sheets/destinations/${formPathSegment(spreadsheetId)}/sheets`, { ...options, query: { oauth_id: oauthId } }),
    },
  },

  // What the form is offering respondents on the author's behalf. The
  // suggestions are derived from submissions, so only the refusals are written.
  pastAnswerSuggestions: {
    list: (formId, options) =>
      apiService.get(`/open/forms/${formPathSegment(formId)}/past-answer-suggestions`, options),
    dismiss: (formId, data) =>
      apiService.post(`/open/forms/${formPathSegment(formId)}/past-answer-suggestions/dismiss`, data),
    restore: (formId, data) =>
      apiService.post(`/open/forms/${formPathSegment(formId)}/past-answer-suggestions/restore`, data),
  },

  // Zapier webhooks
  zapier: {
    store: (data) => apiService.post('/open/forms/webhooks/zapier', data),
    delete: (id) => apiService.delete(`/open/forms/webhooks/zapier/${pathSegment(id)}`)
  },

})
