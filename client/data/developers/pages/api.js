/**
 * /developers/api: the REST API. Personal access tokens, the exact routes each
 * ability opens (pinned to api/config/sanctum-routes.php and
 * api/routes/api-external.php through data/developers/facts.js), the
 * workspace, form and integration endpoints, revisions, errors and rate limits.
 *
 * Example bodies are the real responses of the code on 2026-10-17, captured
 * by calling each endpoint in-process with a personal access token on a
 * synthetic account (ids, names and timestamps shortened where marked "…").
 * Production checks the same day: unauthenticated requests to
 * https://formy.co.il/api/external/validate and /api/open/workspaces answer
 * 401 with the Hebrew message below.
 * The public OpenAPI spec, client/server/assets/api-reference/openapi.yaml
 * (served by server/routes/api-reference/openapi.yaml.get.js), is built from
 * docs/api-reference/openapi.yaml by scripts/build-public-openapi.mjs, which
 * leaves out what is not public yet (payments in forms, the staff-only test
 * terminal, the Zapier pilot); test/unit/public-openapi.test.ts keeps it
 * current and fails if any of that comes back (Tomer Gal, 2026-10-24).
 * Brief and claims ledger: docs/seo/briefs/developers/_batch-2026-10-17.md.
 */

import { API_BASE_URL, RATE_LIMITS, SITE_ORIGIN, TOKEN_ROUTES, TOKEN_UNREACHABLE } from '../facts.js'

const abilityText = (ability) => {
  if (ability === null) return 'any token'
  if (typeof ability === 'string') return `\`${ability}\``
  if (ability.any) return ability.any.map((a) => `\`${a}\``).join(' or ')
  return ability.all.map((a) => `\`${a}\``).join(' and ')
}

const routeRows = (group) => TOKEN_ROUTES
  .filter((route) => route.group === group)
  .map((route) => [`\`${route.method} ${route.path}\``, abilityText(route.ability), route.does])

export default {
  answer: [
    `Formy's REST API lives at \`${API_BASE_URL}\`. You authenticate with a personal access token from your account settings, and each token carries abilities that decide exactly which routes it can call: forms, workspaces, form integrations such as webhooks, and the automation endpoints. API access is part of every plan, Free included.`,
    'Responses are the exception. No token can read, export or delete submissions: those routes answer 404 to a token whatever its abilities. To get each response into your system, add a [webhook](/developers/webhooks), which Formy calls the moment a response is completed.',
  ],
  facts: [
    { term: 'Base URL', detail: `\`${API_BASE_URL}\`` },
    { term: 'Auth', detail: '`Authorization: Bearer <token>`' },
    { term: 'Format', detail: 'JSON in and out' },
    { term: 'Plans', detail: 'Every plan, Free included' },
    { term: 'Rate limits', detail: `${RATE_LIMITS.openPerEndpointPerMinute} a minute per endpoint on \`/open\`, ${RATE_LIMITS.externalPerMinute} a minute in all on \`/external\`` },
    { term: 'Responses', detail: 'Not readable by token; use a webhook' },
    { term: 'OpenAPI spec', detail: `[openapi.yaml](${SITE_ORIGIN}/api-reference/openapi.yaml)` },
  ],
  sections: [
    {
      id: 'base-url',
      heading: 'Base URL and request format',
      blocks: [
        { p: `Every endpoint on this page is relative to \`${API_BASE_URL}\`. Send and accept JSON: set \`Accept: application/json\` and, on requests with a body, \`Content-Type: application/json\`. There is no version segment in the path.` },
        { p: 'The API has two groups of routes:' },
        { list: [
          '`/open/...`, the product\'s own API: workspaces, forms and form integrations. A token reaches only the routes listed under [abilities](#abilities).',
          '`/external/...`, small, stable endpoints for automation platforms and scripts: validate a token, list workspaces, forms and fields, subscribe a Make webhook, and send a document for signature. They are documented on [Automation endpoints](/developers/automation) and [Signing requests](/developers/signing-requests).',
        ] },
        { p: 'Where a path has `{form}`, you can pass the form\'s numeric ID or its slug (the last part of its public link, `formy.co.il/forms/<slug>`). `{workspace}` is the workspace\'s numeric ID.' },
        { note: 'Error messages are written in Hebrew, whatever `Accept-Language` you send: the product is Hebrew-only and so is its API. The one English message is the 403 for a missing ability. Branch on the HTTP status and on the `code` or `type` fields where a response has them, never on the message text.', tone: 'info' },
      ],
    },
    {
      id: 'tokens',
      heading: 'Personal access tokens',
      blocks: [
        { p: 'A personal access token acts as the person who created it, in every workspace that person belongs to. Abilities narrow what the token may do; the person\'s role in each workspace still applies on top, so a token belonging to a read-only member cannot edit anything in that workspace.' },
        { h3: 'Create a token' },
        { steps: [
          'In Formy, open your account settings and the [[ui:settings_api_tab]] tab.',
          'Click [[ui:new_token_button]].',
          'Give it a name under [[ui:token_name]] that says what will use it, such as `CRM sync`.',
          'Under [[ui:token_abilities]], keep only what that integration needs. All five abilities are ticked when the dialog opens.',
          'Click [[ui:token_create]] and copy the token with [[ui:token_copy]]. It is shown once.',
        ] },
        { p: 'The same tab lists your tokens with their abilities and deletes them. A deleted token stops working at once and answers 401. Tokens do not expire on their own, so delete the ones you no longer use and keep a separate token for each integration.' },
        { h3: 'Send it' },
        { code: `curl ${API_BASE_URL}/external/validate \\\n  -H "Authorization: Bearer $FORMY_TOKEN" \\\n  -H "Accept: application/json"`, lang: 'bash' },
        { code: '{\n  "name": "Dana Cohen",\n  "email": "dana@example.com"\n}', lang: 'json', caption: '200 OK: the token is valid, and this is the account it acts for.' },
        { p: 'A token is its number, a `|`, and 48 letters and digits, such as `123|` followed by the rest. Store it as a secret: anyone who has it can do everything its abilities allow, as you.' },
      ],
    },
    {
      id: 'abilities',
      heading: 'Abilities and the routes each one opens',
      blocks: [
        { p: 'Formy decides access per route. Each route a token can call needs one ability, either of two, or both of two, as listed below. A token without the ability gets `403`. A route that is not on this list answers `404` to every token, so that a token cannot discover what exists.' },
        { table: {
          caption: 'Abilities a token can have, and their name in the token dialog',
          headers: ['Ability', 'Name in the dialog', 'What it opens'],
          rows: [
            ['`forms-read`', '[[ui:ability_forms_read]]', 'Read forms and their definitions, list a workspace\'s forms and fields. Never responses.'],
            ['`forms-write`', '[[ui:ability_forms_write]]', 'Create and update forms, publish or unpublish, rename, restore from the trash, and send documents for signature. Never delete.'],
            ['`manage-integrations`', '[[ui:ability_manage_integrations]]', 'Create, change, pause and delete a form\'s integrations, read their delivery history, subscribe Make hooks. Also reads the form itself.'],
            ['`workspaces-read`', '[[ui:ability_workspaces_read]]', 'List your workspaces and their members.'],
            ['`workspaces-write`', '[[ui:ability_workspaces_write]]', 'Create and rename workspaces, and list pending invitations (workspace admins).'],
          ],
        } },
        { p: 'Older tokens may also carry `workspace-users-read` or `workspace-users-write`. No route checks either one, and the dialog no longer offers them.' },
        { h3: 'Workspaces' },
        { table: { caption: 'Workspace routes a token can call', headers: ['Route', 'Ability', 'What it does'], rows: routeRows('workspaces') } },
        { h3: 'Forms' },
        { table: { caption: 'Form routes a token can call', headers: ['Route', 'Ability', 'What it does'], rows: routeRows('forms') } },
        { h3: 'Form integrations' },
        { table: { caption: 'Integration routes a token can call', headers: ['Route', 'Ability', 'What it does'], rows: routeRows('integrations') } },
        { h3: 'Automation endpoints' },
        { table: { caption: 'Automation routes a token can call', headers: ['Route', 'Ability', 'What it does'], rows: routeRows('automation') } },
      ],
    },
    {
      id: 'not-available',
      heading: 'What a token cannot do',
      blocks: [
        { p: 'These operations exist in the product but only for a person signed in to Formy in a browser. A token gets `404` for each of them, even with every ability. That is deliberate, but it means a 404 here is about permission, not a typo in the path.' },
        { list: TOKEN_UNREACHABLE.map((item) => item.what) },
        { p: 'To get responses into another system, use a [webhook](/developers/webhooks) (every completed response, signed, retried for a day), [Make](/integrations/how-to-connect-your-form-with-make) or [Google Sheets](/features/google-sheets-integration). To download them yourself, export from the responses table: see [responses and exports](/features/responses-and-exports).' },
      ],
    },
    {
      id: 'workspaces',
      heading: 'Workspaces',
      blocks: [
        { p: '`GET /open/workspaces` lists every workspace you belong to, with its members and their roles. `GET /external/workspaces` returns the short form an automation dropdown needs; see [Automation endpoints](/developers/automation#workspaces).' },
        { code: `curl ${API_BASE_URL}/open/workspaces \\\n  -H "Authorization: Bearer $FORMY_TOKEN" -H "Accept: application/json"`, lang: 'bash' },
        { p: 'To create one, `POST /open/workspaces/create` with a `name` (required) and an optional `emoji` for its icon. Your plan sets how many workspaces you can have (one on Free, Lite and Basic, any number on Pro and above); over the limit the call answers with a [plan-limit error](#errors). `PUT /open/workspaces/{workspace}` takes the same two fields and replaces both, so send the `emoji` again if you want to keep it.' },
        { code: `curl -X POST ${API_BASE_URL}/open/workspaces/create \\\n  -H "Authorization: Bearer $FORMY_TOKEN" -H "Accept: application/json" \\\n  -H "Content-Type: application/json" \\\n  -d '{"name": "Clinic intake"}'`, lang: 'bash' },
      ],
    },
    {
      id: 'forms',
      heading: 'Forms',
      blocks: [
        { p: '`GET /open/forms` returns every form in every workspace you belong to, in one unpaginated list. For one workspace, `GET /open/workspaces/{workspace}/forms` is paginated and accepts:' },
        { table: {
          caption: 'Query parameters of GET /open/workspaces/{workspace}/forms',
          headers: ['Parameter', 'Values'],
          rows: [
            ['`page`', 'Page number, from 1.'],
            ['`per_page`', 'Forms per page: 10 by default, 100 at most.'],
            ['`search`', 'Text in the form\'s title, up to 200 characters.'],
            ['`status`', '`all` (default), `public` or `draft`.'],
            ['`sort`', '`recent` (default), `created` or `submissions`.'],
            ['`folder_id`, `tag`, `favorite`', 'Narrow to a folder, a tag, or your favourites.'],
          ],
        } },
        { p: '`GET /open/forms/{form}` returns the whole definition: settings, `properties` (the fields, each with its `id`, `type` and `name`), `definition_revision` and `etag`. A token with only `manage-integrations` can read it too, so an integration can look up the form it serves.' },
        { h3: 'Create and update' },
        { p: '`POST /open/forms` creates a form from a definition. It needs `workspace_id`, `title` and `properties`, plus the presentation settings the editor saves (`visibility`, `language`, `theme`, `presentation_style`, `width`, `size`, `border_radius`, `dark_mode`, `color`, `uppercase_labels`, `no_branding`, `transparent_background`). The definition format is the editor\'s own, so the reliable way to build one is to read a form you made in the editor and change it.' },
        { p: '`PUT /open/forms/{form}` replaces the definition. Send the whole definition back with the `expected_revision` you read, or an `If-Match` header with its ETag; see [revisions](#revisions). Plan limits apply exactly as in the editor: a setting your plan does not include is removed rather than saved, and the response lists what was removed under `plan_strip_warnings`. The response also carries the new `definition_revision` and `etag`.' },
        { p: 'Smaller writes have their own routes: `PATCH /open/dashboard/forms/{form}/visibility` with `visibility` (`public` or `draft`) and `PATCH /open/dashboard/forms/{form}/rename` with `title`, both with `expected_revision`. `POST /open/forms/{slug}/restore` takes a form out of the trash. Deleting a form is not available to tokens.' },
      ],
    },
    {
      id: 'integrations',
      heading: 'Form integrations and webhooks by API',
      blocks: [
        { p: 'Everything on a form\'s [[forms.show.nav.integrations]] tab is an integration: email, Slack (Basic and above), Google Sheets, a webhook and the rest. With `manage-integrations` you can manage them by API. A webhook is the one most often created by code:' },
        { code: `curl -X POST ${API_BASE_URL}/open/forms/service-agreement/integrations \\\n  -H "Authorization: Bearer $FORMY_TOKEN" -H "Accept: application/json" \\\n  -H "Content-Type: application/json" \\\n  -d '{\n    "integration_id": "webhook",\n    "status": "active",\n    "data": {\n      "webhook_url": "https://example.com/hooks/formy",\n      "webhook_secret": "a-long-random-secret-value",\n      "webhook_headers": { "X-Api-Key": "your-own-key" }\n    },\n    "logic": null\n  }'`, lang: 'bash' },
        { p: '`status` is `active` or `inactive`. `logic` holds the conditions under which the integration runs, the same ones as [[integrations.logic.title]] in the product; `null` runs it on every response. The webhook\'s own rules (HTTPS only, a public address, a secret of at least 12 characters, at most 10 custom headers) are on the [webhooks](/developers/webhooks#url-rules) page.' },
        { p: 'The response, and `GET .../integrations`, return each integration with its settings, including the webhook\'s secret and custom headers. Treat a token with `manage-integrations` as able to read them.' },
        { p: '`PUT .../integrations/{integration}` changes the settings with the same body, `PUT .../integrations/{integration}/status` pauses or resumes it, and `DELETE` removes it. `GET .../integrations/{integration}/events` returns its delivery history, the same list the product shows under [[integrations.card.events]].' },
      ],
    },
    {
      id: 'revisions',
      heading: 'Revisions: never overwrite someone else\'s change',
      blocks: [
        { p: 'Every saved form has a `definition_revision`, a number that goes up on each save, and an `etag` built from it. A write that changes a form must say which revision it was based on, as `expected_revision` in the body or as `If-Match: <etag>`. If both are sent, they must agree.' },
        { table: {
          caption: 'Revision outcomes',
          headers: ['Status', 'When'],
          rows: [
            ['`428`', 'No revision was sent. Read the form first.'],
            ['`412`', 'The form changed since you read it. Nothing was saved; the response carries the current `definition_revision` and `etag`. Read it again, re-apply your change, and retry.'],
            ['`422`', 'The revision is malformed, or the body and the header disagree.'],
          ],
        } },
        { p: 'Creating a form needs no revision; the response carries the first one. A signing request also checks the revision, as `expected_form_revision`, so a document is never sent from a form that changed under you.' },
      ],
    },
    {
      id: 'errors',
      heading: 'Errors',
      blocks: [
        { p: 'Errors are JSON with a `message`, in Hebrew except for the missing-ability 403. Validation errors (`422`) add an `errors` object keyed by field, and revision errors add a `code`.' },
        { table: {
          caption: 'Status codes the API returns',
          headers: ['Status', 'Meaning', 'What to do'],
          rows: [
            ['`401`', 'No token, an unknown token, or a deleted one.', 'Send `Authorization: Bearer <token>`, or create a new token.'],
            ['`403`', 'The token lacks the ability the route needs, your role in the workspace does not allow it, or a plan limit was reached (`"type": "plan_limit"`).', 'Check the ability table; for a plan limit, read `code` and `target_plan`.'],
            ['`404`', 'The route is not open to tokens, the form or workspace does not exist, or it is not in your workspaces.', 'Check the route is in the ability table, then the ID or slug.'],
            ['`412`', 'The form changed since the revision you sent.', 'Read it again and retry.'],
            ['`422`', 'The body did not pass validation.', 'Read `errors`.'],
            ['`428`', 'A write needs a revision and none was sent.', 'Send `expected_revision` or `If-Match`.'],
            ['`429`', 'Rate limited.', 'Wait for `Retry-After` seconds.'],
            ['`5xx`', 'A failure on Formy\'s side.', 'Retry later with backoff.'],
          ],
        } },
        { code: '{\n  "message": "נדרשת התחברות."\n}', lang: 'json', caption: '401 for a request with no valid token, as production answered on 17 October 2026. The message means "Login required."' },
        { code: '{\n  "message": "Invalid ability provided."\n}', lang: 'json', caption: '403 for a token without the ability the route needs. This one message is in English.' },
        { code: '{\n  "message": "המשאב המבוקש לא נמצא."\n}', lang: 'json', caption: '404 for a route that is not open to tokens, or a form outside your workspaces ("The requested resource was not found.").' },
        { code: '{\n  "type": "plan_limit",\n  "code": "workspaces",\n  "feature": "workspaces",\n  "limit": 1,\n  "current": 1,\n  "target_plan": "pro",\n  "message": "…",\n  "context": null\n}', lang: 'json', caption: '403 when a plan limit blocks the action: here a second workspace on a plan that includes one. `code` names the limit and `target_plan` the cheapest plan that lifts it.' },
      ],
    },
    {
      id: 'rate-limits',
      heading: 'Rate limits',
      blocks: [
        { p: 'Limits are counted per person (all of a person\'s tokens together) and per minute:' },
        { table: {
          caption: 'Rate limits of the API on formy.co.il',
          headers: ['Routes', 'Limit'],
          rows: [
            ['`/external/...`', `${RATE_LIMITS.externalPerMinute} requests a minute across all of them`],
            ['`/open/...`', `${RATE_LIMITS.openPerEndpointPerMinute} requests a minute for each method and route`],
            ['`POST /open/workspaces/create`', `${RATE_LIMITS.workspaceCreatePerMinute} a minute`],
            ['`PATCH /open/dashboard/forms/{form}/visibility` and `/rename`', `${RATE_LIMITS.dashboardWritePerMinute} a minute`],
          ],
        } },
        { p: 'Responses carry `X-RateLimit-Limit` and `X-RateLimit-Remaining`. Over the limit you get `429` with `Retry-After`, the seconds to wait. The [MCP server](/developers/mcp#limits) has its own limits.' },
      ],
    },
  ],
  faq: [
    {
      question: 'Does the Formy API cost extra, or need a paid plan?',
      answer: 'No. Tokens, the API, webhooks and the automation endpoints are on every plan, Free included. What the API does still counts against your plan: a document sent for signature uses your signed-document quota, and a new workspace counts against your workspace limit: one on Free, Lite and Basic, any number on Pro and above.',
    },
    {
      question: 'How do I read submissions with the API?',
      answer: 'You can\'t with a token: every submission route answers 404 to one. Add a webhook to the form, and Formy posts each completed response to your server as it arrives, signed and retried for up to a day. For a one-off download, export from the responses table in the product.',
    },
    {
      question: 'Why does my token get 404 on a route that exists?',
      answer: 'Because only the routes in the ability table are open to tokens, and every other route answers 404 to a token, so it cannot discover what exists. Check the route is in the table; if it is, check the form or workspace belongs to the token\'s owner.',
    },
    {
      question: 'Is there an OpenAPI specification or an SDK package?',
      answer: 'There is an OpenAPI 3 specification at https://formy.co.il/api-reference/openapi.yaml, kept with the code and checked against its routes and token abilities. There is no SDK package for the API: the routes take plain JSON over HTTPS, so any HTTP client works. For embedding forms there is a JavaScript SDK served from formy.co.il.',
    },
    {
      question: 'Can I use OAuth instead of a personal token?',
      answer: 'Not for the REST API, which takes personal access tokens only. OAuth is how AI assistants connect to the MCP server, which is a separate endpoint and does not accept API tokens.',
    },
  ],
  related: [
    { to: '/developers/webhooks', label: 'Webhooks', text: 'Every completed response, pushed to your server and signed.' },
    { to: '/developers/automation', label: 'Automation endpoints', text: 'Validate, workspaces, forms and fields for Make and scripts.' },
    { to: '/developers/signing-requests', label: 'Signing requests', text: 'Send a filled-in document for signature.' },
    { to: '/developers/embed', label: 'Embed SDK', text: 'Put a form on your site and control it with the JavaScript SDK.' },
    { to: '/developers/prefill', label: 'Prefill and field IDs', text: 'Open a form with answers filled in.' },
  ],
}
