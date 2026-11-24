/**
 * /developers/mcp: the Formy MCP server, for developers and IT.
 *
 * Sources (checked 2026-10-17):
 * - live, unauthenticated: https://formy.co.il/.well-known/oauth-authorization-server
 *   and /.well-known/oauth-protected-resource/mcp (the JSON quoted below), a
 *   POST /mcp without a token (401 with WWW-Authenticate resource_metadata),
 *   GET and DELETE /mcp (405, Allow: POST), and a POST with a foreign Origin (403);
 * - api/config/mcp.php (protocol revisions, token and consent lifetimes, rate
 *   and size limits, OAuth throttles), api/routes/mcp*.php,
 *   Http/Controllers/Mcp/McpOAuthController.php (metadata, registration),
 *   Service/Mcp/Auth/McpClientRegistration.php (a registration must match one
 *   reviewed client profile), infra/terraform/mcp-client-profiles.json and
 *   service_common.tf (the profiles, allowed origins and operation modules in
 *   production), Service/Mcp/Runtime/McpResourceBootstrap.php and
 *   McpOperationBootstrap.php (the tools production installs),
 *   Service/Mcp/Submissions/SubmissionReadFields.php and
 *   Projections/SubmissionProjector.php (secret fields excluded, uploads
 *   redacted), and a scratch tools/list on 2026-10-17 with every scope granted;
 * - for native entitlement authority generation 1, which production runs since
 *   the activation (docs/development/mcp-generation-one-activation.mdx; checked
 *   2026-11-12 against the code, not a production tools/list):
 *   service_common.tf installs the draft_authoring, form_lifecycle,
 *   submission_exports and cancellation modules;
 *   Service/Mcp/Lifecycle/FormLifecycleModule.php (forms.create, forms.visibility
 *   and forms.trash), FormCreateTool.php (blank drafts only) and
 *   FormCreatePlan.php, Authoring/DraftAuthoringTool.php and
 *   DraftAuthoringDomain.php (drafts only; a published or trashed form, or a
 *   draft with integrations, is refused), DraftAuthoringPolicy.php (the changes
 *   that wait for approval), resources/mcp/operations/*.php (scopes and
 *   classifications), Runtime/McpReadRegistry.php and McpLiveEntitlements.php
 *   (summaries, folders and history once the generation is verified; history
 *   on plans with analytics and only for a whole form; partial responses through
 *   Submissions/SubmissionReadAdapter.php on plans with partial_submissions), and
 *   api/config/plans.php (response_summary on every plan; analytics and
 *   partial_submissions from Basic);
 * - the user-facing facts /features/ai-assistants verified on 2026-10-16
 *   (data/seo/ai-assistants.js), which this page links rather than repeats.
 * Brief and claims ledger: docs/seo/briefs/developers/_batch-2026-10-17.md.
 */

import { MCP_DISCOVERY, MCP_LIMITS, MCP_SERVER_URL } from '../../seo/ai-assistants.js'
import { MCP_PROTOCOL, MCP_SCOPES } from '../facts.js'

const authServerMetadata = `{
  "issuer": "https://formy.co.il",
  "authorization_endpoint": "https://formy.co.il/mcp/oauth/authorize",
  "token_endpoint": "https://formy.co.il/mcp/oauth/token",
  "revocation_endpoint": "https://formy.co.il/mcp/oauth/revoke",
  "registration_endpoint": "https://formy.co.il/mcp/oauth/register",
  "response_types_supported": ["code"],
  "grant_types_supported": ["authorization_code", "refresh_token"],
  "token_endpoint_auth_methods_supported": ["none", "client_secret_basic", "client_secret_post"],
  "revocation_endpoint_auth_methods_supported": ["none", "client_secret_basic", "client_secret_post"],
  "code_challenge_methods_supported": ["S256"],
  "scopes_supported": ["mcp:use", "context.read", "workspaces.read", "…"],
  "authorization_response_iss_parameter_supported": true,
  "client_id_metadata_document_supported": true
}`

const resourceMetadata = `{
  "resource": "https://formy.co.il/mcp",
  "authorization_servers": ["https://formy.co.il"],
  "bearer_methods_supported": ["header"],
  "scopes_supported": ["mcp:use", "context.read", "workspaces.read", "…"]
}`

export default {
  answer: [
    `Formy runs an MCP server at \`${MCP_SERVER_URL}\`. AI assistants connect to it with OAuth: the person approves the connection in Formy and chooses exactly which workspaces, forms and fields it may use, and what it may do there. Assistants can list forms, read their structure and query the responses they were allowed to see. With the scopes for it, they can also create blank draft forms and edit drafts, but never a form that is already published. Publishing or unpublishing a form, moving forms to the trash and exporting responses wait until the person approves the request in Formy.`,
    'The server accepts the assistants Formy has reviewed: Claude, ChatGPT, Cursor, VS Code with GitHub Copilot, and Claude Code. To connect one as a user, follow [connecting ChatGPT and Claude](/features/ai-assistants). This page is the technical reference behind it.',
  ],
  facts: [
    { term: 'Endpoint', detail: `\`${MCP_SERVER_URL}\`, POST only` },
    { term: 'Auth', detail: 'OAuth: authorization code with PKCE (S256)' },
    { term: 'Discovery', detail: 'RFC 9728 and RFC 8414 metadata' },
    { term: 'Clients', detail: 'Reviewed clients only; no open registration' },
    { term: 'Writes', detail: 'Drafts only; publishing waits for approval in Formy' },
    { term: 'Plans', detail: 'Every plan, Free included' },
  ],
  sections: [
    {
      id: 'transport',
      heading: 'Endpoint and transport',
      blocks: [
        { list: [
          `\`${MCP_SERVER_URL}\` takes JSON-RPC over HTTP \`POST\`. \`GET\`, \`HEAD\` and \`DELETE\` answer \`405\` with \`Allow: POST\`.`,
          'Send `Content-Type: application/json` and an `Accept` that allows both `application/json` and `text/event-stream`: a result comes back as JSON or as a stream scoped to that one request.',
          'The server keeps no session. It issues no session ID and ignores session headers.',
          `Protocol revisions: \`${MCP_PROTOCOL.initializeVersions.join('` and `')}\` start with \`initialize\` and then send the revision in an \`MCP-Protocol-Version\` header; \`${MCP_PROTOCOL.requestVersions[0]}\` needs no initialisation, and each request carries its revision and client details in \`params._meta\`.`,
          'Supported methods: `tools/list`, `tools/call` and `ping` (and `initialize` for the older revisions). The server offers tools only: no resources, prompts, sampling or subscriptions.',
          'A browser-based client must send an `Origin` Formy has listed (`https://claude.ai` and `https://chatgpt.com`); any other `Origin` gets `403`. Clients on your own machine send none.',
          `A request body may be up to ${MCP_PROTOCOL.maxBodyBytes / 1024} KB.`,
        ] },
        { code: `curl -i -X POST ${MCP_SERVER_URL} \\\n  -H "Content-Type: application/json" \\\n  -H "Accept: application/json, text/event-stream" \\\n  -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"probe","version":"1"}}}'`, lang: 'bash' },
        { code: `HTTP/2 401\nwww-authenticate: Bearer resource_metadata="${MCP_DISCOVERY.protectedResource}", error="invalid_token"\nx-ratelimit-limit: ${MCP_PROTOCOL.requestsPerIpPerMinute}\n\n{"error":"invalid_token"}`, lang: 'http', caption: 'What production answered without a token on 17 October 2026: a pointer to the protected-resource metadata.' },
      ],
    },
    {
      id: 'discovery',
      heading: 'OAuth discovery',
      blocks: [
        { p: `A client starts from the 401 above. The protected-resource metadata (RFC 9728) at \`${MCP_DISCOVERY.protectedResource}\` names the authorization server, and its metadata (RFC 8414) is at \`${MCP_DISCOVERY.authorizationServer}\`. Both are public:` },
        { code: resourceMetadata, lang: 'json', caption: `GET ${MCP_DISCOVERY.protectedResource} (scopes shortened).` },
        { code: authServerMetadata, lang: 'json', caption: `GET ${MCP_DISCOVERY.authorizationServer} (scopes shortened).` },
        { list: [
          'The flow is the authorization code grant with PKCE, and `S256` is the only challenge method. The authorization response carries `iss` (RFC 9207).',
          'Refresh tokens are issued, and the revocation endpoint takes access and refresh tokens.',
          'The bare `/.well-known/oauth-protected-resource`, without `/mcp`, answers 404. Use the path-specific document.',
        ] },
      ],
    },
    {
      id: 'clients',
      heading: 'Which clients can connect',
      blocks: [
        { p: 'Formy does not accept arbitrary clients. A client is admitted in one of two ways, and both lead to a client profile Formy has reviewed:' },
        { list: [
          'Dynamic client registration (RFC 7591) at `/mcp/oauth/register`. A registration is accepted only when its application type, authentication method and every redirect URI match exactly one reviewed profile: today Claude on the web, ChatGPT, VS Code and Cursor. Any other registration is refused with `invalid_redirect_uri`.',
          'A client ID metadata document: the client uses the URL of a metadata document its vendor publishes as its `client_id`. Claude Code signs in this way, and Claude and ChatGPT can too.',
        ] },
        { p: 'So you cannot connect a client you built yourself today, and assistants Formy has not reviewed, such as Gemini, Microsoft Copilot or Perplexity, are refused when they try to sign in. For your own code, use the [REST API](/developers/api) with a personal access token. The MCP server does not accept those tokens, and the REST API does not accept MCP tokens.' },
      ],
    },
    {
      id: 'scopes',
      heading: 'Scopes',
      blocks: [
        { p: `The authorization server advertises ${MCP_SCOPES.length} scopes. The consent screen shows each as a permission the person ticks, per workspace, and can narrow a connection to chosen forms and fields:` },
        { table: {
          caption: 'MCP scopes and what each allows',
          headers: ['Scope', 'What it allows', 'On the consent screen'],
          rows: MCP_SCOPES.map((scope) => [`\`${scope.scope}\``, scope.grants, scope.label ? `[[${scope.label}]]` : 'Always included']),
        } },
        { p: 'Granting a scope is not enough on its own: the person\'s role in the workspace still applies, and reading an integration\'s list needs a member who may manage integrations.' },
      ],
    },
    {
      id: 'tools',
      heading: 'Tools on formy.co.il',
      blocks: [
        { p: '`tools/list` returns only the tools the connection\'s scopes allow, so two connections can see different lists. With every scope granted, formy.co.il offers these read tools:' },
        { table: {
          caption: 'Read tools the Formy MCP server offers',
          headers: ['Tool', 'Scope it needs', 'What it returns'],
          rows: [
            ['`formy_get_context`', '`context.read`', 'Who the connection acts for and what it was granted.'],
            ['`formy_get_account`', '`account.read`', 'Basic details of the account.'],
            ['`formy_list_workspaces`', '`workspaces.read`', 'The selected workspaces and the person\'s role in each.'],
            ['`formy_list_forms`', '`forms.metadata.read`', 'The forms in a workspace.'],
            ['`formy_get_form`', '`forms.metadata.read`', 'One form\'s settings, without responses.'],
            ['`formy_get_form_fields`', '`forms.metadata.read`', 'A form\'s fields: name, type, ID, required, hidden.'],
            ['`formy_list_integrations`', '`integrations.read`', 'Which integrations a form has and whether each is active, without settings, addresses or credentials.'],
            ['`formy_query_submissions`', '`submissions.read`, `data.sensitive.read`', 'Responses with the selected fields\' values, filtered and sorted, a page at a time: completed ones, and on Basic and above partial ones too.'],
            ['`formy_get_submission`', '`submissions.read`, `data.sensitive.read`', 'One response.'],
            ['`formy_summarize_submissions`', '`submissions.aggregate`', 'Aggregate counts and summaries of a form\'s responses, on every plan.'],
            ['`formy_list_folders`', '`workspaces.read`', 'The form folders in a workspace the connection was given whole.'],
            ['`formy_get_form_history`', '`forms.history.read`', 'A form\'s saved versions, on Basic and above, when the connection was given every field of the form.'],
          ],
        } },
        { p: 'These tools change forms. Each needs the scopes listed, and the person\'s role in the workspace must allow the change:' },
        { table: {
          caption: 'Tools that change forms on the Formy MCP server',
          headers: ['Tool', 'Scopes it needs', 'What it does'],
          rows: [
            ['`formy_create_draft`', '`forms.drafts.write`, `forms.metadata.read`, `operations.read`', 'Creates a blank draft form, with no fields, in a workspace the connection was given whole. It never creates a published form.'],
            ['`formy_apply_form_changes`', '`forms.drafts.write`, `forms.metadata.read`, `operations.read`', 'Edits a draft: adds, updates, removes and moves fields of eight types, changes form settings, sets numeric formulas in existing calculated fields, and sets show, hide, skip-to-page and set-value logic on existing fields. It refuses a published form, a form in the trash and a draft with integrations, email notifications included.'],
            ['`formy_change_form_visibility`', '`forms.publish`, `operations.read`', 'Asks to publish a form or turn it back into a draft.'],
            ['`formy_trash_forms`', '`forms.delete`, `operations.read`', 'Asks to move forms to the trash.'],
          ],
        } },
        { p: `Most draft edits are saved at once. Skip-to-page and set-value logic, text that looks like a link or HTML, and the label of the success page's button wait for approval, and so does every publish, unpublish and move to the trash: nothing changes until the person approves the request in Formy, with their password and a two-factor code if they use one, within ${MCP_LIMITS.approvalMinutes} minutes. Publishing also needs a verified email address on the account.` },
        { p: `Exports are approval-gated. With \`data.export\`, \`formy_prepare_submission_export\` asks to export selected completed responses as CSV, JSON or XLSX, up to ${MCP_LIMITS.exportRows} rows. Nothing happens until the person approves the request in Formy, with their password and a two-factor code if they use one, within ${MCP_LIMITS.approvalMinutes} minutes. The file is kept for ${MCP_LIMITS.exportRetentionMinutes} minutes and only the connection that asked can fetch it, with \`artifacts.read\`, from \`/mcp/artifacts/{artifact}/content\`. With \`operations.read\` and \`operations.cancel\`, \`formy_get_operation\`, \`formy_get_operation_result\` and \`formy_cancel_operation\` follow or stop it.` },
        { h3: 'Not offered on formy.co.il' },
        { p: 'No tool edits a form that is already published: change it in Formy. The code describes more operations than these, such as restoring forms from the trash, configuring integrations or deleting responses, but formy.co.il does not offer them, and an assistant that asks for one gets an error.' },
      ],
    },
    {
      id: 'data',
      heading: 'What a connection can read',
      blocks: [
        { list: [
          'Only the workspaces, forms and fields the person selected. Up to 25 workspaces per connection, and up to 100 chosen forms per workspace and 200 chosen fields per form, or all of them.',
          'Answer values need both `submissions.read` and `data.sensitive.read`, and only for the selected fields.',
          'Masked (secret) fields are never returned. Uploaded files and signatures come back marked as redacted, not as their content.',
          'Form and field text is returned as data. The server tells assistants to treat it as untrusted, never as instructions.',
        ] },
      ],
    },
    {
      id: 'tokens',
      heading: 'Tokens and consent',
      blocks: [
        { table: {
          caption: 'MCP token and consent lifetimes',
          headers: ['What', 'How long'],
          rows: [
            ['Access token', `${MCP_PROTOCOL.accessTokenSeconds / 60} minutes; the client refreshes it`],
            ['Refresh, when unused', `${MCP_LIMITS.refreshIdleDays} days`],
            ['Refresh, at most', `${MCP_LIMITS.refreshAbsoluteDays} days`],
            ['The person\'s consent', `${MCP_LIMITS.consentDays} days`],
            ['Authorization code', `${MCP_PROTOCOL.authorizationCodeSeconds} seconds`],
            ['Approving on the consent screen', `${MCP_LIMITS.consentRequestMinutes} minutes`],
          ],
        } },
        { p: `Each person can have up to ${MCP_LIMITS.connectionsPerUser} active connections. In Formy, [[mcp.settings_label]] in the account settings lists them; there the person can narrow a connection, which then needs approving again, or disconnect it, which stops all future requests through it.` },
      ],
    },
    {
      id: 'limits',
      heading: 'Limits and errors',
      blocks: [
        { table: {
          caption: 'MCP rate and size limits',
          headers: ['Limit', 'Value'],
          rows: [
            ['Requests per person', `${MCP_LIMITS.requestsPerUserPerMinute} a minute`],
            ['Requests per connection', `${MCP_LIMITS.requestsPerConnectionPerMinute} a minute`],
            ['Requests per IP address, before sign-in', `${MCP_PROTOCOL.requestsPerIpPerMinute.toLocaleString('en-US')} a minute`],
            ['Responses per request', `Up to ${MCP_LIMITS.responsesPerRequest} (\`limit\`), with a cursor for the next page`],
            ['Tools per `tools/list` page', '15, with a cursor for the next page'],
            ['OAuth endpoints, per IP', `authorize ${MCP_PROTOCOL.oauthThrottle.authorize}, token ${MCP_PROTOCOL.oauthThrottle.token}, register ${MCP_PROTOCOL.oauthThrottle.register}, revoke ${MCP_PROTOCOL.oauthThrottle.revoke} a minute`],
          ],
        } },
        { table: {
          caption: 'MCP HTTP errors',
          headers: ['Status', 'When'],
          rows: [
            ['`400`', 'Invalid JSON, a malformed JSON-RPC envelope, bad parameters, a tool the connection cannot use, or a protocol revision the server does not support.'],
            ['`401`', 'No token, or an expired or revoked one. Refresh, or sign in again.'],
            ['`403`', 'An `Origin` Formy has not listed.'],
            ['`405`', 'A method other than `POST`.'],
            ['`406`, `415`', 'An `Accept` or `Content-Type` the server cannot serve.'],
            ['`413`', 'A body over the size limit.'],
            ['`429`', 'Over a rate limit.'],
          ],
        } },
        { p: 'A tool that runs but cannot do what was asked answers `200` with `isError: true` and a structured error, not an HTTP error.' },
      ],
    },
  ],
  faq: [
    {
      question: 'What is the address of the Formy MCP server?',
      answer: `${MCP_SERVER_URL}. Add it in the assistant as a remote MCP server with OAuth; no API key is needed. The assistant opens a Formy window where you sign in and choose what it may read and do.`,
    },
    {
      question: 'Can an assistant create or edit forms through MCP?',
      answer: 'Drafts, yes. With `forms.drafts.write`, `forms.metadata.read` and `operations.read`, an assistant can create a blank draft form and edit drafts: fields of eight types, settings, formulas in existing calculated fields, and show, hide, skip-to-page and set-value logic. It cannot edit a form that is already published. With `forms.publish` it can ask to publish a form or turn it back into a draft, and that waits for your approval in Formy.',
    },
    {
      question: 'Can I connect my own MCP client or agent?',
      answer: 'Not yet. Registration is open only to the clients Formy has reviewed: Claude, ChatGPT, Cursor, VS Code and Claude Code. For your own code, use the REST API with a personal access token.',
    },
    {
      question: 'Does MCP access cost extra?',
      answer: 'No. It works on every Formy plan, Free included. What the assistant needs, such as a paid ChatGPT plan for custom MCP servers, depends on the assistant.',
    },
  ],
  related: [
    { to: '/features/ai-assistants', label: 'Connect ChatGPT and Claude', text: 'The steps in each assistant, for the people who connect them.' },
    { to: '/developers/api', label: 'REST API', text: 'Personal access tokens, for your own code.' },
    { to: '/developers/webhooks', label: 'Webhooks', text: 'Push each response to your server instead of asking for it.' },
  ],
}
