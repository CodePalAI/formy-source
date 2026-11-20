/**
 * @fileoverview The facts the developer docs at /developers state, each pinned
 * to the code that enforces it (SEO + GEO plan item #32). Every number,
 * ability, header, event and limit the pages print is read from here, and
 * test/unit/developer-docs.test.ts compares each one with its source:
 *
 *   - token abilities per route: api/config/sanctum-routes.php (the /open/*
 *     routes, fail-closed: a route it does not name answers 404 to a token),
 *     api/routes/api-external.php (the /external/* routes and their
 *     `ability:` middleware) and api/app/Enums/AccessTokenAbility.php;
 *   - rate limits: api/app/Providers/RouteServiceProvider.php and
 *     api/config/formy.php; MCP limits from api/config/mcp.php;
 *   - webhooks: api/app/Integrations/Handlers/WebhookIntegration.php,
 *     api/app/Jobs/Integrations/DeliverWebhookJob.php,
 *     api/app/Listeners/Forms/FormIntegrationsEventListener.php,
 *     api/app/Service/Forms/SubmissionAttribution.php,
 *     api/app/Service/Forms/ExternalSubmissionFileLinkPolicy.php and
 *     api/config/pdf.php;
 *   - the embed SDK: client/public/widgets/formy-sdk.js and the iframe side,
 *     client/lib/sdk/useSdkBridge.js;
 *   - signing requests: api/app/Http/Requests/External/CreateSigningRequestRequest.php
 *     and api/config/signing.php.
 *
 * Production state (what formy.co.il runs, as opposed to a code default) was
 * read on DEVELOPER_DOCS_VERIFIED_AT from https://formy.co.il/api/content/feature-flags
 * (version PRODUCTION_VERSION_CHECKED), the live OAuth discovery documents and
 * unauthenticated requests to the API and the MCP endpoint, and from
 * infra/terraform for the switches the endpoint does not expose.
 */

export const DEVELOPER_DOCS_VERIFIED_AT = '2026-10-17'

/** `version` of https://formy.co.il/api/content/feature-flags on the check date. */
export const PRODUCTION_VERSION_CHECKED = '9db1b6fae'

export const SITE_ORIGIN = 'https://formy.co.il'

/** The API is served under /api on the app's own domain (infra/terraform/service_client.tf NUXT_PUBLIC_API_BASE). */
export const API_BASE_URL = 'https://formy.co.il/api'

export const SDK_URL = 'https://formy.co.il/widgets/formy-sdk.min.js'
export const LEGACY_EMBED_URL = 'https://formy.co.il/widgets/iframe.min.js'

/** Where a person creates a token: the account settings modal, tab `access-tokens`. */
export const TOKEN_SETTINGS_PATH = '/home?user-settings=access-tokens'

/** The abilities a token can be given (AccessTokenAbility, the five the settings screen offers). */
export const TOKEN_ABILITIES = Object.freeze([
  'forms-read',
  'forms-write',
  'manage-integrations',
  'workspaces-read',
  'workspaces-write',
])

/**
 * Accepted by the API but consumed by no route or policy, so the settings
 * screen no longer offers them (client/composables/query/useTokens.js,
 * `assignable: false`).
 */
export const UNUSED_TOKEN_ABILITIES = Object.freeze(['workspace-users-read', 'workspace-users-write'])

/**
 * Every route a personal access token can reach. `name` is the route name in
 * api/config/sanctum-routes.php for the /open/* routes; `ability` is what the
 * token needs: one ability, `{ any: [...] }` (one of them is enough) or
 * `{ all: [...] }` (every one is needed). `null` means any valid token.
 */
export const TOKEN_ROUTES = Object.freeze([
  // Workspaces
  { group: 'workspaces', method: 'GET', path: '/open/workspaces', name: 'open.workspaces.index', ability: 'workspaces-read', does: 'List the workspaces you belong to, with their members and roles.' },
  { group: 'workspaces', method: 'POST', path: '/open/workspaces/create', name: 'open.workspaces.create', ability: 'workspaces-write', does: 'Create a workspace, within your plan\'s workspace limit: one on Free, Lite and Basic, any number on Pro and above.' },
  { group: 'workspaces', method: 'PUT', path: '/open/workspaces/{workspace}', name: 'open.workspaces.update', ability: 'workspaces-write', does: 'Rename a workspace and set its icon. Not open to read-only members.' },
  { group: 'workspaces', method: 'GET', path: '/open/workspaces/{workspace}/users', name: 'open.workspaces.users.index', ability: 'workspaces-read', does: 'List a workspace\'s members.' },
  { group: 'workspaces', method: 'GET', path: '/open/workspaces/{workspace}/invites', name: 'open.workspaces.invites.index', ability: 'workspaces-write', does: 'List pending invitations. Workspace admins only.' },
  // Forms
  { group: 'forms', method: 'GET', path: '/open/forms', name: 'open.forms.index-all', ability: 'forms-read', does: 'Every form in every workspace you belong to, in one list.' },
  { group: 'forms', method: 'GET', path: '/open/workspaces/{workspace}/forms', name: 'open.workspaces.forms.index', ability: 'forms-read', does: 'One workspace\'s forms, paginated, with search and filters.' },
  { group: 'forms', method: 'GET', path: '/open/workspaces/{workspace}/forms/trashed', name: 'open.workspaces.forms.trashed', ability: { all: ['workspaces-read', 'forms-read'] }, does: 'Forms in the workspace\'s trash.' },
  { group: 'forms', method: 'GET', path: '/open/forms/{form}', name: 'open.forms.show', ability: { any: ['forms-read', 'manage-integrations'] }, does: 'One form\'s full definition, with its revision and ETag.' },
  { group: 'forms', method: 'POST', path: '/open/forms', name: 'open.forms.store', ability: 'forms-write', does: 'Create a form from a definition.' },
  { group: 'forms', method: 'PUT', path: '/open/forms/{form}', name: 'open.forms.update', ability: 'forms-write', does: 'Replace a form\'s definition. Needs the revision you read.' },
  { group: 'forms', method: 'POST', path: '/open/forms/{slug}/restore', name: 'open.forms.restore', ability: 'forms-write', does: 'Take a form out of the trash.' },
  { group: 'forms', method: 'GET', path: '/open/dashboard/forms', name: 'open.dashboard.forms.index', ability: 'forms-read', does: 'The dashboard\'s form list for one workspace, 10 a page.' },
  { group: 'forms', method: 'PATCH', path: '/open/dashboard/forms/{form}/visibility', name: 'open.dashboard.forms.visibility', ability: 'forms-write', does: 'Publish a form or turn it back into a draft.' },
  { group: 'forms', method: 'PATCH', path: '/open/dashboard/forms/{form}/rename', name: 'open.dashboard.forms.rename', ability: 'forms-write', does: 'Rename a form.' },
  // Form integrations (webhooks and the other integration cards)
  { group: 'integrations', method: 'GET', path: '/open/forms/{form}/integrations', name: 'open.forms.integrations.index', ability: 'manage-integrations', does: 'A form\'s integrations, each with its last delivery.' },
  { group: 'integrations', method: 'POST', path: '/open/forms/{form}/integrations', name: 'open.forms.integrations.create', ability: 'manage-integrations', does: 'Add an integration, such as a webhook.' },
  { group: 'integrations', method: 'PUT', path: '/open/forms/{form}/integrations/{integration}', name: 'open.forms.integrations.update', ability: 'manage-integrations', does: 'Change an integration\'s settings.' },
  { group: 'integrations', method: 'PUT', path: '/open/forms/{form}/integrations/{integration}/status', name: 'open.forms.integrations.status', ability: 'manage-integrations', does: 'Pause or resume an integration.' },
  { group: 'integrations', method: 'DELETE', path: '/open/forms/{form}/integrations/{integration}', name: 'open.forms.integrations.destroy', ability: 'manage-integrations', does: 'Delete an integration.' },
  { group: 'integrations', method: 'GET', path: '/open/forms/{form}/integrations/{integration}/events', name: 'open.forms.integrations.events', ability: 'manage-integrations', does: 'An integration\'s delivery history.' },
  // Automation endpoints (api/routes/api-external.php)
  { group: 'automation', method: 'GET', path: '/external/validate', ability: null, does: 'Check that a token is valid; answers with its owner\'s name and email.' },
  { group: 'automation', method: 'GET', path: '/external/workspaces', ability: 'workspaces-read', does: 'Your workspaces, as `{id, name, label, value}`.' },
  { group: 'automation', method: 'GET', path: '/external/forms', ability: 'forms-read', does: 'The forms of one workspace (`workspace_id`), as `{id, name, label, value, slug, visibility}`.' },
  { group: 'automation', method: 'GET', path: '/external/forms/{form}/fields', ability: 'forms-read', does: 'A form\'s answerable fields: id, name, type, required, hidden.' },
  { group: 'automation', method: 'POST', path: '/external/forms/{form}/signing-requests', ability: 'forms-write', does: 'Send one filled-in document to one person for signature.' },
  { group: 'automation', method: 'POST', path: '/external/make/webhook', ability: 'manage-integrations', does: 'Subscribe a Make webhook URL to a form.' },
  { group: 'automation', method: 'DELETE', path: '/external/make/webhook', ability: 'manage-integrations', does: 'Unsubscribe it.' },
  { group: 'automation', method: 'GET', path: '/external/make/submissions/recent', ability: 'manage-integrations', does: 'One sample delivery for field mapping.' },
  { group: 'automation', method: 'POST', path: '/external/n8n/webhook', ability: 'manage-integrations', does: 'Subscribe the n8n node\'s trigger to a form.' },
  { group: 'automation', method: 'DELETE', path: '/external/n8n/webhook', ability: 'manage-integrations', does: 'Unsubscribe it.' },
  { group: 'automation', method: 'GET', path: '/external/n8n/submissions/recent', ability: 'manage-integrations', does: 'One sample delivery for field mapping.' },
  { group: 'automation', method: 'POST', path: '/external/activepieces/webhook', ability: 'manage-integrations', does: 'Subscribe the Activepieces piece\'s trigger to a form.' },
  { group: 'automation', method: 'DELETE', path: '/external/activepieces/webhook', ability: 'manage-integrations', does: 'Unsubscribe it.' },
  { group: 'automation', method: 'GET', path: '/external/activepieces/submissions/recent', ability: 'manage-integrations', does: 'One sample delivery for field mapping.' },
  { group: 'automation', method: 'GET', path: '/external/zapier/validate', ability: null, does: 'Legacy copy of `/external/validate`.' },
  { group: 'automation', method: 'GET', path: '/external/zapier/workspaces', ability: 'workspaces-read', does: 'Legacy copy of `/external/workspaces`.' },
  { group: 'automation', method: 'GET', path: '/external/zapier/forms', ability: 'forms-read', does: 'Legacy copy of `/external/forms`.' },
  { group: 'automation', method: 'POST', path: '/external/zapier/webhook', ability: 'manage-integrations', does: 'Legacy: subscribe a Zapier hook.' },
  { group: 'automation', method: 'DELETE', path: '/external/zapier/webhook', ability: 'manage-integrations', does: 'Legacy: unsubscribe it.' },
  { group: 'automation', method: 'GET', path: '/external/zapier/submissions/recent', ability: 'manage-integrations', does: 'Legacy: recent submissions for Zapier\'s polling test.' },
])

/**
 * Operations the product offers in the browser that a token cannot reach.
 * Absent from api/config/sanctum-routes.php, so each answers 404 to a token,
 * whatever its abilities.
 */
export const TOKEN_UNREACHABLE = Object.freeze([
  { what: 'Read, list, update or delete responses (submissions)', routes: ['open.forms.submissions.index', 'open.forms.submissions.show', 'open.forms.submissions.update', 'open.forms.submissions.destroy', 'open.forms.submissions.destroy-multi'] },
  { what: 'Export responses, and poll an export\'s status', routes: ['open.forms.submissions.export', 'open.forms.submissions.export.status'] },
  { what: 'A response\'s PDF or file links', routes: ['open.forms.submissions.pdf-link', 'open.forms.submissions.file-link'] },
  { what: 'Delete a form, empty the trash, duplicate a form or move it to another workspace', routes: ['open.forms.destroy', 'open.forms.force-delete', 'open.forms.duplicate', 'open.forms.workspace.update'] },
  { what: 'Delete or leave a workspace', routes: ['open.workspaces.delete', 'open.workspaces.leave'] },
  { what: 'Add or remove members, change a role, resend or cancel an invitation', routes: ['open.workspaces.users.add', 'open.workspaces.users.remove', 'open.workspaces.users.update-role', 'open.workspaces.invites.resend', 'open.workspaces.invites.cancel'] },
  { what: 'Contacts, bulk send, signing-round controls, folders, statistics and the response summary', routes: ['open.workspaces.contacts.index', 'open.workspaces.bulk-sends.store', 'open.forms.signing-flow.remind', 'open.workspaces.folders.index', 'open.workspaces.form.stats', 'open.workspaces.form.summary'] },
])

export const RATE_LIMITS = Object.freeze({
  // RouteServiceProvider: RateLimiter::for('api') — the `api-external` middleware group.
  externalPerMinute: 60,
  // config/formy.php throttle.api_authenticated_per_minute — RateLimiter::for('formy.api'), per method and route template.
  openPerEndpointPerMinute: 600,
  // config/formy.php mvp_throttle.workspaces.create_per_minute
  workspaceCreatePerMinute: 10,
  // config/formy.php mvp_throttle.dashboard.write_per_minute (visibility and rename)
  dashboardWritePerMinute: 60,
})

export const WEBHOOK = Object.freeze({
  eventCreated: 'form.submission.created',
  eventUpdated: 'form.submission.updated',
  userAgent: 'Formy-Webhooks/1.0',
  timeoutSeconds: 10,
  // DeliverWebhookJob::ATTEMPT_SCHEDULE, seconds after the first attempt.
  attemptScheduleSeconds: Object.freeze([0, 30, 120, 600, 3600, 14400, 43200, 86400]),
  retryableStatuses: Object.freeze([408, 425, 429]),
  secretMinLength: 12,
  maxCustomHeaders: 10,
  maxHeaderLength: 255,
  // WebhookIntegration::BLOCKED_HEADERS (compared case-insensitively).
  blockedHeaders: Object.freeze([
    'Authorization', 'X-Webhook-Signature', 'X-Formy-Signature', 'X-Formy-Event', 'X-Formy-Delivery',
    'Content-Type', 'Content-Length', 'Host', 'Cookie', 'X-CSRF-Token', 'X-Forwarded-For',
    'X-Forwarded-Proto', 'X-Real-IP', 'X-Requested-With', 'Accept-Encoding', 'Transfer-Encoding',
  ]),
  signatureToleranceSecondsSuggested: 300,
  // ExternalSubmissionFileLinkPolicy
  fileLinkHoursDefault: 24,
  fileLinkHoursOptions: Object.freeze([24, 72, 168, 336, 720]),
  // config/pdf.php download_url_ttl_seconds (7 days), not overridden in production
  pdfLinkDays: 7,
})

/** What a delivery to a Make integration leaves out (MakeIntegration::shapeWebhookData). */
export const MAKE_DELIVERY = Object.freeze({
  // MakeIntegration::MAX_INLINE_PDF_BYTES, in MB of base64: Make refuses a webhook request over 5 MB.
  inlinePdfMaxMb: 4,
})

/** SubmissionAttribution::PARAMETERS, in order, and its value cap. */
export const ATTRIBUTION = Object.freeze({
  parameters: Object.freeze([
    'utm_source', 'utm_medium', 'utm_campaign', 'utm_id', 'utm_term', 'utm_content',
    'utm_source_platform', 'utm_creative_format', 'utm_marketing_tactic',
    'gclid', 'gbraid', 'wbraid', 'dclid', 'fbclid', 'ttclid', 'msclkid',
  ]),
  maxValueLength: 2048,
})

/** PaymentFacts::payload, in order: the `payment` object of a delivery, and FormPayment::STATUSES. */
export const PAYMENT = Object.freeze({
  keys: Object.freeze([
    'provider', 'status', 'test_mode', 'amount', 'currency', 'product_name', 'installments',
    'transaction_id', 'approval_number', 'card_last4', 'card_brand', 'paid_at', 'document',
  ]),
  documentKeys: Object.freeze(['type', 'number', 'url']),
  statuses: Object.freeze(['awaiting_payment', 'paid', 'expired', 'cancelled', 'needs_review']),
})

/** The embed SDK (client/public/widgets/formy-sdk.js). */
export const SDK = Object.freeze({
  globalName: 'formy',
  legacyGlobalName: 'opnform',
  // The events an embedded form emits (client/lib/sdk/useSdkBridge.js EVENTS).
  events: Object.freeze(['ready', 'submitStart', 'submit', 'submitError', 'dataChange', 'error', 'pageChange', 'nextPage', 'previousPage', 'reset']),
  handshakeTimeoutMs: 3000,
  commandTimeoutMs: 5000,
})

/** CreateSigningRequestRequest rules and config/signing.php. */
export const SIGNING_REQUEST = Object.freeze({
  dataMaxKeys: 200,
  emailMaxLength: 255,
  invitationsPerWorkspacePerHour: 200,
})

/** api/config/mcp.php, beyond the limits /features/ai-assistants already states (data/seo/ai-assistants.js MCP_LIMITS). */
export const MCP_PROTOCOL = Object.freeze({
  // mcp.formy.protocol: initialize_versions (legacy, initialize first) and request_versions (stateless).
  initializeVersions: Object.freeze(['2025-11-25', '2025-06-18']),
  requestVersions: Object.freeze(['2026-07-28']),
  accessTokenSeconds: 300,
  authorizationCodeSeconds: 60,
  maxBodyBytes: 262144,
  requestsPerIpPerMinute: 1000,
  // mcp.formy.oauth.throttle, per IP per minute.
  oauthThrottle: Object.freeze({ authorize: 20, token: 120, register: 5, revoke: 30 }),
})

/**
 * The scopes the authorization server advertises (`scopes_supported` in
 * https://formy.co.il/.well-known/oauth-authorization-server on the check date),
 * with what each lets an assistant do at native entitlement authority
 * generation 1, which production runs since the activation (checked against the
 * code on 2026-11-12; data/developers/pages/mcp.js lists the sources), and the
 * label the consent screen shows (client/i18n/lang/he.json `mcp.grants.*`).
 */
export const MCP_SCOPES = Object.freeze([
  { scope: 'mcp:use', grants: 'Required on every token: use the MCP endpoint at all.', label: null },
  { scope: 'context.read', grants: 'Read the connection\'s own context: who it acts for, what it was granted.', label: 'mcp.grants.context_read' },
  { scope: 'workspaces.read', grants: 'List the workspaces you selected and your role in each.', label: 'mcp.grants.workspaces_read' },
  { scope: 'forms.metadata.read', grants: 'Read forms and their fields, without any responses.', label: 'mcp.grants.forms_metadata_read' },
  { scope: 'submissions.read', grants: 'Read responses. Answer values also need data.sensitive.read.', label: 'mcp.grants.submissions_read' },
  { scope: 'data.sensitive.read', grants: 'Read answer values, only in the forms and fields you selected.', label: 'mcp.grants.data_sensitive_read' },
  { scope: 'submissions.aggregate', grants: 'Read aggregate counts and summaries of responses.', label: 'mcp.grants.submissions_aggregate' },
  { scope: 'integrations.read', grants: 'See which integrations a form has and whether each is active, without their settings.', label: 'mcp.grants.integrations_read' },
  { scope: 'data.export', grants: 'Ask to prepare an export of responses, which you approve in Formy.', label: 'mcp.grants.data_export' },
  { scope: 'artifacts.read', grants: 'Retrieve an export the connection prepared and you approved.', label: 'mcp.grants.artifacts_read' },
  { scope: 'account.read', grants: 'Read basic account details.', label: 'mcp.grants.account_read' },
  { scope: 'operations.read', grants: 'Check the status of an operation the connection started.', label: 'mcp.grants.operations_read' },
  { scope: 'operations.cancel', grants: 'Cancel an operation the connection started.', label: 'mcp.grants.operations_cancel' },
  { scope: 'forms.drafts.write', grants: 'Create blank draft forms and edit drafts, never a published form. Also needs forms.metadata.read and operations.read.', label: 'mcp.grants.forms_drafts_write' },
  { scope: 'forms.publish', grants: 'Ask to publish a form or turn it back into a draft, which you approve in Formy.', label: 'mcp.grants.forms_publish' },
  { scope: 'forms.history.read', grants: 'Read a form\'s version history, on Basic and above.', label: 'mcp.grants.forms_history_read' },
  { scope: 'forms.delete', grants: 'Ask to move forms to the trash, which you approve in Formy.', label: 'mcp.grants.forms_delete' },
])
