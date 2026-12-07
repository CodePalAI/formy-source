import { apiService } from './base'
import { formPathSegment, rejectingThrows } from '~/lib/forms/form-path-segment.js'
import { signupRefFunnelParams } from '~/lib/backoffice/signup-ref-funnel.js'
import { pathSegment } from '~/lib/api/path-segment.js'

const BASE_PATH = '/admin'
const ENTERPRISE_PATH = '/admin/enterprise'

/**
 * Formy backoffice API surface — admin-only global lists, audit log,
 * and overview. Per-user support actions remain in `adminApi` (which
 * targets the `/moderator/*` endpoints used by the in-context user
 * detail page).
 *
 * `params` accepts plain query objects (q, status, plan, page,
 * per_page, sort, etc.) and is forwarded as-is to the apiService.
 */
export const backofficeApi = rejectingThrows({
  overview: (params, options) => apiService.get(`${BASE_PATH}/overview`, { params, ...(options || {}) }),
  analytics: (params, options) => apiService.get(`${BASE_PATH}/analytics/summary`, { params, ...(options || {}) }),
  creatorActivation: (params, options) => apiService.get(`${BASE_PATH}/analytics/creator-activation`, {
    ...(options || {}),
    params: { from: params.from, to: params.to, as_of: params.as_of },
    cache: 'no-store',
    retry: 0,
  }),
  creatorReturn: (params, options) => apiService.get(`${BASE_PATH}/analytics/creator-return`, {
    ...(options || {}),
    params: { from: params.from, to: params.to, as_of: params.as_of, history_from: params.history_from },
    cache: 'no-store',
    retry: 0,
  }),
  signupRefFunnel: (params, options) => apiService.get(`${BASE_PATH}/analytics/signup-refs`, {
    ...(options || {}),
    params: signupRefFunnelParams(params),
    cache: 'no-store',
    retry: 0,
  }),
  partnerFunnel: (params, options) => apiService.get(`${BASE_PATH}/analytics/partner-funnel`, {
    ...(options || {}),
    params,
    cache: 'no-store',
    retry: 0,
  }),
  // Admin → שותפים: one month's partner commission statement, as JSON or as
  // the CSV `formy:partner-statement --csv` prints.
  partnerStatement: (month, options) => apiService.get(`${BASE_PATH}/partners/statement`, {
    ...(options || {}),
    params: { month },
    cache: 'no-store',
    retry: 0,
  }),
  partnerStatementCsv: (month, options) => apiService.get(`${BASE_PATH}/partners/statement`, {
    ...(options || {}),
    params: { month, format: 'csv' },
    responseType: 'text',
    cache: 'no-store',
    retry: 0,
  }),
  // Events since a cursor, for the live alerts on the users console. `since`
  // is the `generated_at` from the previous call; omitting it establishes the
  // baseline without replaying history.
  activityPulse: (params, options) => apiService.get(`${BASE_PATH}/activity-pulse`, { params, ...(options || {}) }),
  users: (params, options) => apiService.get(`${BASE_PATH}/users`, { params, ...(options || {}) }),
  usersSummary: (options) => apiService.get(`${BASE_PATH}/users/summary`, options || {}),
  user: (userId, options) => apiService.get(`${BASE_PATH}/users/${pathSegment(userId)}`, options || {}),
  userWebsiteJourney: (userId, params, options) => apiService.get(`${BASE_PATH}/users/${pathSegment(userId)}/journey`, {
    ...(options || {}), params, cache: 'no-store', retry: 0,
  }),
  userWebsiteReplay: (userId, segmentId, options) => apiService.get(`${BASE_PATH}/users/${pathSegment(userId)}/journey/replay/${pathSegment(segmentId)}`, {
    ...(options || {}), cache: 'no-store', retry: 0,
  }),
  // Current page and recent pages, from the signed-in page heartbeat.
  userPages: (userId, options) => apiService.get(`${BASE_PATH}/users/${pathSegment(userId)}/pages`, options || {}),
  // `expectedEmail` is the address the console showed; the server refuses
  // (409, with the refreshed row) if the account has moved to another since.
  verifyUserEmail: (userId, expectedEmail, options) => apiService.patch(
    `${BASE_PATH}/users/${pathSegment(userId)}/email-verification`,
    expectedEmail ? { expected_email: expectedEmail } : null,
    options,
  ),
  // Lifts the new-account email limit early for a reviewed account, or takes
  // it back. Audited server-side; never replayed.
  setUserEmailRiskExemption: (userId, data, options) =>
    apiService.put(`${BASE_PATH}/users/${pathSegment(userId)}/email-risk-exemption`, data, { ...(options || {}), retry: 0 }),
  // Per-user email actions, driven from the users table's row menu. Every one
  // of them is about a single named recipient; there is no bulk variant on
  // purpose.
  userEmailOptions: (userId, options) => apiService.get(`${BASE_PATH}/users/${pathSegment(userId)}/email-options`, options || {}),
  userEmailJourney: (userId, options) => apiService.get(`${BASE_PATH}/users/${pathSegment(userId)}/email-journey`, options || {}),
  previewUserEmail: (userId, payload, options) => apiService.post(`${BASE_PATH}/users/${pathSegment(userId)}/email-preview`, payload, options),
  sendUserEmail: (userId, payload, options) => apiService.post(`${BASE_PATH}/users/${pathSegment(userId)}/send-email`, payload, { ...(options || {}), retry: 0 }),
  updateUserEmailRecovery: (userId, payload, options) => apiService.patch(`${BASE_PATH}/users/${pathSegment(userId)}/email-recovery`, payload, options),
  subscriptions: (params, options) => apiService.get(`${BASE_PATH}/subscriptions`, { params, ...(options || {}) }),
  partnerConnections: (params, options) => apiService.get(`${BASE_PATH}/partner-connections`, { params, ...(options || {}) }),
  partnerConnection: (id, options) => apiService.get(`${BASE_PATH}/partner-connections/${pathSegment(id)}`, options || {}),
  workspaces: (params, options) => apiService.get(`${BASE_PATH}/workspaces`, { params, ...(options || {}) }),
  workspace: (id, options) => apiService.get(`${BASE_PATH}/workspaces/${pathSegment(id)}`, options || {}),
  forms: (params, options) => apiService.get(`${BASE_PATH}/forms`, { params, ...(options || {}) }),
  form: (slug, options) => apiService.get(`${BASE_PATH}/forms/${formPathSegment(slug)}`, options),
  cloneForm: (slug, data, options) => apiService.post(`${BASE_PATH}/forms/${formPathSegment(slug)}/clone`, data || {}, options),
  aiAttachmentLink: (completionId, attachmentId, options) =>
    apiService.post(`${BASE_PATH}/ai-completions/${pathSegment(completionId)}/attachments/${pathSegment(attachmentId)}/link`, {}, { ...(options || {}), retry: 0 }),
  auditLogs: (params, options) => apiService.get(`${BASE_PATH}/audit-logs`, { params, ...(options || {}) }),
  // Email console. `emailsSummary` is the delivery-health panel above the log;
  // `email` is one message with its full provider timeline, which the list
  // deliberately omits.
  emails: (params, options) => apiService.get(`${BASE_PATH}/emails`, { params, ...(options || {}) }),
  emailsSummary: (params, options) => apiService.get(`${BASE_PATH}/emails/summary`, { params, ...(options || {}) }),
  email: (uuid, options) => apiService.get(`${BASE_PATH}/emails/${pathSegment(uuid)}`, options || {}),
  // Sends a logged message again. A POST on the record rather than a new
  // top-level resource, because the thing being acted on is that message.
  resendEmail: (uuid, options) => apiService.post(`${BASE_PATH}/emails/${pathSegment(uuid)}/resend`, {}, { ...(options || {}), retry: 0 }),
  // Reputation breaker. `emailDeliverability` is the standalone read for the
  // dedicated panel; the same payload rides along on `emailsSummary` so the
  // dashboard does not need a second request to know it is paused.
  emailDeliverability: (options) => apiService.get(`${BASE_PATH}/emails/deliverability`, options || {}),
  pauseEmailDeliverability: (data, options) =>
    apiService.post(`${BASE_PATH}/emails/deliverability/pause`, data || {}, options),
  resumeEmailDeliverability: (options) =>
    apiService.post(`${BASE_PATH}/emails/deliverability/resume`, {}, options),
  // Email templates. `emailTemplateOptions` is the trigger/variable catalogue
  // the editor needs to offer choices; it is static per deploy, so the query
  // layer caches it far longer than the lists.
  emailTemplates: (params, options) => apiService.get(`${BASE_PATH}/email-templates`, { params, ...(options || {}) }),
  emailTemplate: (uuid, options) => apiService.get(`${BASE_PATH}/email-templates/${pathSegment(uuid)}`, options || {}),
  emailTemplateOptions: (options) => apiService.get(`${BASE_PATH}/email-templates/options`, options || {}),
  createEmailTemplate: (data, options) => apiService.post(`${BASE_PATH}/email-templates`, data, options),
  updateEmailTemplate: (uuid, data, options) => apiService.put(`${BASE_PATH}/email-templates/${pathSegment(uuid)}`, data, options),
  updateEmailTemplateStatus: (uuid, data, options) =>
    apiService.patch(`${BASE_PATH}/email-templates/${pathSegment(uuid)}/status`, data, options),
  deleteEmailTemplate: (uuid, options) => apiService.delete(`${BASE_PATH}/email-templates/${pathSegment(uuid)}`, options || {}),
  // Renders unsaved content, so it is a POST against a collection-level route
  // rather than a GET on the record.
  previewEmailTemplate: (data, options) => apiService.post(`${BASE_PATH}/email-templates/preview`, data, options),
  testEmailTemplate: (uuid, data, options) =>
    apiService.post(`${BASE_PATH}/email-templates/${pathSegment(uuid)}/test`, data, { ...(options || {}), retry: 0 }),
  emailTemplateVersions: (uuid, options) =>
    apiService.get(`${BASE_PATH}/email-templates/${pathSegment(uuid)}/versions`, options || {}),
  rollbackEmailTemplate: (uuid, data, options) =>
    apiService.post(`${BASE_PATH}/email-templates/${pathSegment(uuid)}/rollback`, data, options),
  // Suppression list. `resubscribe` is a collection-level POST rather than a
  // delete on one row because lifting consent has to clear the unsubscribe and
  // the complaint together — either one left behind keeps the person blocked.
  emailSuppressions: (params, options) =>
    apiService.get(`${BASE_PATH}/email-suppressions`, { params, ...(options || {}) }),
  emailSuppressionsSummary: (options) =>
    apiService.get(`${BASE_PATH}/email-suppressions/summary`, options || {}),
  createEmailSuppression: (data, options) =>
    apiService.post(`${BASE_PATH}/email-suppressions`, data, options),
  deleteEmailSuppression: (id, options) =>
    apiService.delete(`${BASE_PATH}/email-suppressions/${pathSegment(id)}`, options || {}),
  resubscribeEmail: (data, options) =>
    apiService.post(`${BASE_PATH}/email-suppressions/resubscribe`, data, options),
  // Automations. `emailAutomation` carries the per-step funnel in `meta`, so
  // opening a journey and asking "where is everyone dropping out" is one
  // request rather than a screen that has to assemble it.
  emailAutomations: (params, options) =>
    apiService.get(`${BASE_PATH}/email-automations`, { params, ...(options || {}) }),
  emailAutomationsSummary: (options) =>
    apiService.get(`${BASE_PATH}/email-automations/summary`, options || {}),
  emailAutomationOptions: (options) =>
    apiService.get(`${BASE_PATH}/email-automations/options`, options || {}),
  emailAutomation: (uuid, options) =>
    apiService.get(`${BASE_PATH}/email-automations/${pathSegment(uuid)}`, options || {}),
  createEmailAutomation: (data, options) =>
    apiService.post(`${BASE_PATH}/email-automations`, data, options),
  updateEmailAutomation: (uuid, data, options) =>
    apiService.put(`${BASE_PATH}/email-automations/${pathSegment(uuid)}`, data, options),
  updateEmailAutomationStatus: (uuid, data, options) =>
    apiService.patch(`${BASE_PATH}/email-automations/${pathSegment(uuid)}/status`, data, options),
  deleteEmailAutomation: (uuid, options) =>
    apiService.delete(`${BASE_PATH}/email-automations/${pathSegment(uuid)}`, options || {}),
  emailAutomationRuns: (uuid, params, options) =>
    apiService.get(`${BASE_PATH}/email-automations/${pathSegment(uuid)}/runs`, { params, ...(options || {}) }),
  retryEmailAutomationRun: (uuid, runId, options) =>
    apiService.post(`${BASE_PATH}/email-automations/${pathSegment(uuid)}/runs/${pathSegment(runId)}/retry`, {}, options),
  // Puts a shipped journey back to the JSON file it was imported from, undoing
  // admin edits that would otherwise make it diverge from every deploy.
  restoreShippedEmailAutomation: (uuid, options) =>
    apiService.post(`${BASE_PATH}/email-automations/${pathSegment(uuid)}/restore-shipped`, {}, options),
  // Broadcasts. `previewEmailAudience` is a POST despite being a read: an
  // audience filter is a nested structure that does not survive a query
  // string intact.
  emailBroadcasts: (params, options) =>
    apiService.get(`${BASE_PATH}/email-broadcasts`, { params, ...(options || {}) }),
  emailBroadcastsSummary: (options) =>
    apiService.get(`${BASE_PATH}/email-broadcasts/summary`, options || {}),
  emailBroadcastOptions: (options) =>
    apiService.get(`${BASE_PATH}/email-broadcasts/options`, options || {}),
  emailBroadcast: (uuid, options) =>
    apiService.get(`${BASE_PATH}/email-broadcasts/${pathSegment(uuid)}`, options || {}),
  createEmailBroadcast: (data, options) =>
    apiService.post(`${BASE_PATH}/email-broadcasts`, data, options),
  updateEmailBroadcast: (uuid, data, options) =>
    apiService.put(`${BASE_PATH}/email-broadcasts/${pathSegment(uuid)}`, data, options),
  deleteEmailBroadcast: (uuid, options) =>
    apiService.delete(`${BASE_PATH}/email-broadcasts/${pathSegment(uuid)}`, options || {}),
  transitionEmailBroadcast: (uuid, data, options) =>
    apiService.post(`${BASE_PATH}/email-broadcasts/${pathSegment(uuid)}/transition`, data, { ...(options || {}), retry: 0 }),
  reviewEmailBroadcast: (uuid, data, options) =>
    apiService.post(`${BASE_PATH}/email-broadcasts/${pathSegment(uuid)}/review`, data, options),
  testEmailBroadcast: (uuid, data, options) =>
    apiService.post(`${BASE_PATH}/email-broadcasts/${pathSegment(uuid)}/test`, data, { ...(options || {}), retry: 0 }),
  emailBroadcastRecipients: (uuid, params, options) =>
    apiService.get(`${BASE_PATH}/email-broadcasts/${pathSegment(uuid)}/recipients`, { params, ...(options || {}) }),
  previewEmailAudience: (data, options) =>
    apiService.post(`${BASE_PATH}/email-broadcasts/preview`, data, options),
  // Saved audiences, shared by the campaigns above.
  emailSegments: (params, options) =>
    apiService.get(`${BASE_PATH}/email-segments`, { params, ...(options || {}) }),
  emailSegment: (uuid, options) =>
    apiService.get(`${BASE_PATH}/email-segments/${pathSegment(uuid)}`, options || {}),
  createEmailSegment: (data, options) =>
    apiService.post(`${BASE_PATH}/email-segments`, data, options),
  updateEmailSegment: (uuid, data, options) =>
    apiService.put(`${BASE_PATH}/email-segments/${pathSegment(uuid)}`, data, options),
  deleteEmailSegment: (uuid, options) =>
    apiService.delete(`${BASE_PATH}/email-segments/${pathSegment(uuid)}`, options || {}),
  // Moderation queue. Automated abuse detection files alerts here instead of
  // blocking accounts; `alertsSummary` is the cheap poll behind the tab badge.
  alerts: (params, options) => apiService.get(`${BASE_PATH}/alerts`, { params, ...(options || {}) }),
  alertsSummary: (options) => apiService.get(`${BASE_PATH}/alerts/summary`, options || {}),
  acknowledgeAlert: (id, data, options) =>
    apiService.post(`${BASE_PATH}/alerts/${pathSegment(id)}/acknowledge`, data || {}, options),
  acknowledgeAllAlerts: (data, options) =>
    apiService.post(`${BASE_PATH}/alerts/acknowledge-all`, data || {}, options),
  // Whether "needs review" spam verdicts raise an alert and email the operators.
  alertReviewSettings: (options) =>
    apiService.get(`${BASE_PATH}/alerts/review-settings`, options || {}),
  updateAlertReviewSettings: (data, options) =>
    apiService.put(`${BASE_PATH}/alerts/review-settings`, data, { ...(options || {}), retry: 0 }),
  // The WhatsApp welcome: the mode and health strip, the rules that pick each
  // account's tutorial, test sends and the delivery log. A test send is never
  // retried automatically: it messages a real phone.
  whatsappWelcomeSettings: (options) =>
    apiService.get(`${BASE_PATH}/whatsapp-welcome/settings`, options || {}),
  updateWhatsappWelcomeSettings: (data, options) =>
    apiService.put(`${BASE_PATH}/whatsapp-welcome/settings`, data, options),
  whatsappWelcomeRules: (options) =>
    apiService.get(`${BASE_PATH}/whatsapp-welcome/rules`, options || {}),
  createWhatsappWelcomeRule: (data, options) =>
    apiService.post(`${BASE_PATH}/whatsapp-welcome/rules`, data, options),
  updateWhatsappWelcomeRule: (id, data, options) =>
    apiService.put(`${BASE_PATH}/whatsapp-welcome/rules/${pathSegment(id)}`, data, options),
  deleteWhatsappWelcomeRule: (id, options) =>
    apiService.delete(`${BASE_PATH}/whatsapp-welcome/rules/${pathSegment(id)}`, options || {}),
  testWhatsappWelcomeRule: (id, data, options) =>
    apiService.post(`${BASE_PATH}/whatsapp-welcome/rules/${pathSegment(id)}/test`, data, { ...(options || {}), retry: 0 }),
  checkWhatsappWelcomeVideo: (data, options) =>
    apiService.post(`${BASE_PATH}/whatsapp-welcome/video-check`, data, options),
  whatsappWelcomeSends: (params, options) =>
    apiService.get(`${BASE_PATH}/whatsapp-welcome/sends`, { params, ...(options || {}) }),
  retryWhatsappWelcomeSend: (id, options) =>
    apiService.post(`${BASE_PATH}/whatsapp-welcome/sends/${pathSegment(id)}/retry`, {}, options),
  // What Formy spends with its vendors and when to top up (/admin/costs).
  // `costsSummary` is the cheap poll behind the tab badge and the overview
  // banner. Refreshing asks every vendor at once and is never replayed.
  costs: (options) => apiService.get(`${BASE_PATH}/costs`, options || {}),
  costsSummary: (options) => apiService.get(`${BASE_PATH}/costs/summary`, options || {}),
  refreshCosts: (options) =>
    apiService.post(`${BASE_PATH}/costs/refresh`, {}, { ...(options || {}), retry: 0 }),
  updateCostThresholds: (provider, data, options) =>
    apiService.put(`${BASE_PATH}/costs/providers/${pathSegment(provider)}/settings`, data, { ...(options || {}), retry: 0 }),
  recordCostBalance: (provider, data, options) =>
    apiService.post(`${BASE_PATH}/costs/providers/${pathSegment(provider)}/balance`, data, { ...(options || {}), retry: 0 }),
  // Document Studio's power switch: its mode, what runs now and why. A switch
  // changes production capacity, so it is never replayed automatically.
  studioPower: (options) =>
    apiService.get(`${BASE_PATH}/studio-power`, options || {}),
  updateStudioPower: (data, options) =>
    apiService.put(`${BASE_PATH}/studio-power`, data, { ...(options || {}), retry: 0 }),
  // One visitor's whole journey, oldest first. Its own endpoint because the
  // order and the cap differ from the list — a session is a bounded story, not
  // a page of results.
  auditSession: (sessionId, params, options) =>
    apiService.get(`${BASE_PATH}/audit-logs/sessions/${pathSegment(sessionId)}`, { params, ...(options || {}) }),
  search: (params, options) => apiService.get(`${BASE_PATH}/search`, { params, ...(options || {}) }),
  enterprise: enterpriseApi(),
})

/**
 * Enterprise customers and their contracts (/admin/enterprise).
 *
 * No write here is replayed after a 5xx or a dropped connection: the first
 * attempt may have landed, and a replayed pack sale, unlink or hours entry is
 * a second one. Guarded writes carry `target` and, when the server asks for
 * it, a `step_up_id` from a security-key ceremony over the same body.
 */
function enterpriseApi() {
  const once = { retry: 0 }
  const text = (options) => ({ ...(options || {}), responseType: 'text', cache: 'no-store', retry: 0 })

  return {
    customers: (options) => apiService.get(`${ENTERPRISE_PATH}/customers`, options || {}),
    customer: (customer, options) => apiService.get(`${ENTERPRISE_PATH}/customers/${pathSegment(customer)}`, options || {}),
    createCustomer: (data) => apiService.post(`${ENTERPRISE_PATH}/customers`, data, once),
    updateCustomer: (customer, data) => apiService.patch(`${ENTERPRISE_PATH}/customers/${pathSegment(customer)}`, data, once),
    activity: (customer, options) => apiService.get(`${ENTERPRISE_PATH}/customers/${pathSegment(customer)}/activity`, options || {}),

    createContract: (customer, data) => apiService.post(`${ENTERPRISE_PATH}/customers/${pathSegment(customer)}/contracts`, data, once),
    contract: (contract, options) => apiService.get(`${ENTERPRISE_PATH}/contracts/${pathSegment(contract)}`, options || {}),
    updateContract: (contract, data) => apiService.patch(`${ENTERPRISE_PATH}/contracts/${pathSegment(contract)}`, data, once),
    activateContract: (contract, data) => apiService.post(`${ENTERPRISE_PATH}/contracts/${pathSegment(contract)}/activate`, data || {}, once),
    cancelContract: (contract, data) => apiService.post(`${ENTERPRISE_PATH}/contracts/${pathSegment(contract)}/cancel`, data || {}, once),
    renewContract: (contract, data) => apiService.post(`${ENTERPRISE_PATH}/contracts/${pathSegment(contract)}/renew`, data || {}, once),
    uploadDocument: (contract, formData) => apiService.post(`${ENTERPRISE_PATH}/contracts/${pathSegment(contract)}/documents`, formData, once),
    downloadDocument: (document) => apiService.get(`${ENTERPRISE_PATH}/documents/${pathSegment(document)}/download`, {
      responseType: 'blob', cache: 'no-store', retry: 0,
    }),

    workspaces: (customer, options) => apiService.get(`${ENTERPRISE_PATH}/customers/${pathSegment(customer)}/workspaces`, options || {}),
    linkWorkspace: (customer, data) => apiService.post(`${ENTERPRISE_PATH}/customers/${pathSegment(customer)}/workspaces`, data, once),
    unlinkWorkspace: (customer, link, data) =>
      apiService.delete(`${ENTERPRISE_PATH}/customers/${pathSegment(customer)}/workspaces/${pathSegment(link)}`, { body: data || {}, ...once }),

    addPerson: (customer, data) => apiService.post(`${ENTERPRISE_PATH}/customers/${pathSegment(customer)}/users`, data, once),
    updatePerson: (customer, person, data) => apiService.patch(`${ENTERPRISE_PATH}/customers/${pathSegment(customer)}/users/${pathSegment(person)}`, data, once),
    removePerson: (customer, person, data) =>
      apiService.delete(`${ENTERPRISE_PATH}/customers/${pathSegment(customer)}/users/${pathSegment(person)}`, { body: data || {}, ...once }),
    addContact: (customer, data) => apiService.post(`${ENTERPRISE_PATH}/customers/${pathSegment(customer)}/contacts`, data, once),
    updateContact: (customer, contact, data) =>
      apiService.patch(`${ENTERPRISE_PATH}/customers/${pathSegment(customer)}/contacts/${pathSegment(contact)}`, data, once),
    removeContact: (customer, contact) =>
      apiService.delete(`${ENTERPRISE_PATH}/customers/${pathSegment(customer)}/contacts/${pathSegment(contact)}`, once),
    responses: (customer, options) => apiService.get(`${ENTERPRISE_PATH}/customers/${pathSegment(customer)}/responses`, options || {}),
    notes: (customer, options) => apiService.get(`${ENTERPRISE_PATH}/customers/${pathSegment(customer)}/notes`, options || {}),
    addNote: (customer, data) => apiService.post(`${ENTERPRISE_PATH}/customers/${pathSegment(customer)}/notes`, data, once),
    updateNote: (customer, note, data) => apiService.patch(`${ENTERPRISE_PATH}/customers/${pathSegment(customer)}/notes/${pathSegment(note)}`, data, once),
    removeNote: (customer, note) => apiService.delete(`${ENTERPRISE_PATH}/customers/${pathSegment(customer)}/notes/${pathSegment(note)}`, once),

    usage: (contract, options) => apiService.get(`${ENTERPRISE_PATH}/contracts/${pathSegment(contract)}/usage`, options || {}),
    breakdown: (contract, params, options) =>
      apiService.get(`${ENTERPRISE_PATH}/contracts/${pathSegment(contract)}/usage/breakdown`, { params, ...(options || {}) }),
    ledger: (contract, params, options) =>
      apiService.get(`${ENTERPRISE_PATH}/contracts/${pathSegment(contract)}/ledger`, { params, ...(options || {}) }),
    ledgerCsv: (contract, params) =>
      apiService.get(`${ENTERPRISE_PATH}/contracts/${pathSegment(contract)}/ledger/export`, { ...text(), params }),
    grants: (contract, options) => apiService.get(`${ENTERPRISE_PATH}/contracts/${pathSegment(contract)}/grants`, options || {}),
    addGrant: (contract, data) => apiService.post(`${ENTERPRISE_PATH}/contracts/${pathSegment(contract)}/grants`, data, once),
    pauseAi: (contract, data) => apiService.post(`${ENTERPRISE_PATH}/contracts/${pathSegment(contract)}/ai/pause`, data || {}, once),
    resumeAi: (contract) => apiService.post(`${ENTERPRISE_PATH}/contracts/${pathSegment(contract)}/ai/resume`, {}, once),

    hours: (contract, options) => apiService.get(`${ENTERPRISE_PATH}/contracts/${pathSegment(contract)}/hours`, options || {}),
    addHours: (contract, data) => apiService.post(`${ENTERPRISE_PATH}/contracts/${pathSegment(contract)}/hours`, data, once),
    updateHours: (entry, data) => apiService.patch(`${ENTERPRISE_PATH}/hours/${pathSegment(entry)}`, data, once),
    transitionHours: (entry, data) => apiService.post(`${ENTERPRISE_PATH}/hours/${pathSegment(entry)}/transition`, data, once),
    removeHours: (entry, data) => apiService.delete(`${ENTERPRISE_PATH}/hours/${pathSegment(entry)}`, { body: data || {}, ...once }),
    hoursCsv: (contract) => apiService.get(`${ENTERPRISE_PATH}/contracts/${pathSegment(contract)}/hours/export`, text()),

    alerts: (contract, options) => apiService.get(`${ENTERPRISE_PATH}/contracts/${pathSegment(contract)}/alerts`, options || {}),
    resendAlert: (alert) => apiService.post(`${ENTERPRISE_PATH}/alerts/${pathSegment(alert)}/resend`, {}, once),
    testAlert: (contract, data) => apiService.post(`${ENTERPRISE_PATH}/contracts/${pathSegment(contract)}/alerts/test`, data || {}, once),
    evaluateAlerts: (contract) => apiService.post(`${ENTERPRISE_PATH}/contracts/${pathSegment(contract)}/alerts/evaluate`, {}, once),

    profitability: (contract, options) =>
      apiService.get(`${ENTERPRISE_PATH}/contracts/${pathSegment(contract)}/profitability`, options || {}),

    studioProfile: (customer, workspace, options) =>
      apiService.get(`${ENTERPRISE_PATH}/customers/${pathSegment(customer)}/studio/workspaces/${pathSegment(workspace)}/profile`, options || {}),
    updateStudioProfile: (customer, workspace, data) =>
      apiService.put(`${ENTERPRISE_PATH}/customers/${pathSegment(customer)}/studio/workspaces/${pathSegment(workspace)}/profile`, data, once),
    applyStudioProfile: (customer, data) => apiService.post(`${ENTERPRISE_PATH}/customers/${pathSegment(customer)}/studio/profile/apply`, data, once),
    studioTemplates: (customer, workspace, options) =>
      apiService.get(`${ENTERPRISE_PATH}/customers/${pathSegment(customer)}/studio/workspaces/${pathSegment(workspace)}/templates`, options || {}),
    copyStudioTemplate: (customer, data) => apiService.post(`${ENTERPRISE_PATH}/customers/${pathSegment(customer)}/studio/templates/copy`, data, once),

    reports: (contract, options) => apiService.get(`${ENTERPRISE_PATH}/contracts/${pathSegment(contract)}/reports`, options || {}),
    generateReport: (contract, data) => apiService.post(`${ENTERPRISE_PATH}/contracts/${pathSegment(contract)}/reports`, data, once),
    sendReport: (report, data) => apiService.post(`${ENTERPRISE_PATH}/reports/${pathSegment(report)}/send`, data || {}, once),
    downloadReport: (report, format) => apiService.get(`${ENTERPRISE_PATH}/reports/${pathSegment(report)}/download`, {
      params: { format }, responseType: 'blob', cache: 'no-store', retry: 0,
    }),
  }
}
