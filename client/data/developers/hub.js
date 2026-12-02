/**
 * @fileoverview The /developers hub's own text: a short Hebrew introduction,
 * then the English overview. The list of docs comes from the catalog.
 *
 * Sources (checked 2026-10-17): the pages' own sources (data/developers/pages/*.js);
 * production's switches from https://formy.co.il/api/content/feature-flags
 * (version 9db1b6fae: upstream_v2.sdk_bridge true, integrations.zapier false),
 * the live MCP discovery documents, infra/terraform/service_common.tf, and the
 * repository variables deploy-prod.yml reads (GOOGLE_DRIVE_DELIVERY_RECEIPTS_ENABLED
 * and SHEETS_DRIVE_LINKS_ENABLED both true); code defaults from api/config/formy.php
 * (sdk_bridge), mcp.php (enabled, registration_enabled), pdf.php (enabled),
 * google_drive.php (delivery_receipts_enabled), sheets.php (drive_links_enabled)
 * and opnform.php (webhooks.allow_private_urls). The API, webhooks, the SDK,
 * prefill and MCP have no plan gate (api/config/plans.php has none for them;
 * TokenController checks none).
 * The MCP lines describe native entitlement authority generation 1, which
 * production runs since the activation (data/developers/pages/mcp.js lists the
 * sources, checked 2026-11-12).
 * Brief and claims ledger: docs/seo/briefs/developers/_batch-2026-10-17.md.
 */

import { API_BASE_URL } from './facts.js'

/** The Hebrew introduction, rendered right to left with lang="he". */
export const HUB_INTRO_HE = Object.freeze({
  heading: 'תיעוד למפתחים של Formy',
  paragraphs: Object.freeze([
    'כאן נמצא התיעוד הטכני של Formy: ה-API, ה-Webhooks, ה-SDK להטמעת טפסים באתר, קישורים עם מילוי מראש, שליחת מסמך לחתימה ב-API ושרת ה-MCP לעוזרי AI. התיעוד כתוב באנגלית, ואת הדוגמאות בו בדקנו מול הקוד של המוצר.',
    'בקצרה: טוקן API יוצרים בהגדרות החשבון, בלשונית "גישה ל-API", בכל המסלולים, כולל החינמי. בעזרתו קוראים ומעדכנים טפסים וסביבות עבודה, מנהלים Webhooks ושולחים מסמך ממולא לחתימה. את התגובות עצמן מקבלים ב-Webhook, ולא בקריאה ל-API. שרת ה-MCP מחבר עוזרי AI בהתחברות OAuth: הם קוראים טפסים ותגובות, ועם ההרשאות לכך גם יוצרים טיוטות ועורכים אותן. פרסום מחכה לאישור ב-Formy.',
  ]),
  noCodeLead: 'מחפשים חיבור בלי קוד?',
  noCodeLinks: Object.freeze([
    { to: '/integrations/how-to-connect-your-form-with-make', label: 'חיבור טופס ל-Make' },
    { to: '/features/webhooks', label: 'Webhooks לטפסים' },
    { to: '/features/ai-assistants', label: 'חיבור ChatGPT ו-Claude' },
  ]),
})

export const HUB = Object.freeze({
  title: 'Formy developer docs: API, webhooks, embed SDK and MCP',
  answer: [
    `Formy has a REST API for forms, workspaces and integrations, signed webhooks for every response, a JavaScript SDK for embedded forms, prefill links, an endpoint that sends a filled-in document for signature, and an MCP server where AI assistants read forms and responses and, with permission, create and edit drafts. All of it is on every plan, Free included. The API lives at \`${API_BASE_URL}\`, and you authenticate with a personal access token from your account settings.`,
    'One thing shapes most integrations: a token cannot read responses. Responses reach your system as they arrive, through a [webhook](/developers/webhooks) or [Make](/developers/automation), rather than by polling the API.',
  ],
  entity: 'Formy is an Israeli, Hebrew-first online form builder for businesses and organizations, with electronic signatures inside the form and documents sent out for signature.',
  surfaces: {
    caption: 'Which part of Formy to use for each job',
    headers: ['You want to', 'Use', 'Auth', 'Docs'],
    rows: [
      ['Get every new or edited response into your system', 'A webhook', 'A signature secret', '[Webhooks](/developers/webhooks)'],
      ['Build a Make or n8n scenario that lists forms and fields', 'The automation endpoints', 'Token', '[Automation endpoints](/developers/automation)'],
      ['Create, update or publish forms, or manage webhooks by code', 'The REST API', 'Token', '[REST API](/developers/api)'],
      ['Send a document, filled in from your CRM, for signature', 'A signing request', 'Token with `forms-write`', '[Signing requests](/developers/signing-requests)'],
      ['Put a form on your site and react to its events', 'The embed SDK', 'None', '[Embed SDK](/developers/embed)'],
      ['Open a form with answers already filled in', 'A prefill link', 'None', '[Prefill and field IDs](/developers/prefill)'],
      ['Let ChatGPT, Claude, Cursor or VS Code read forms and responses, or create and edit drafts', 'The MCP server', 'OAuth', '[MCP server](/developers/mcp)'],
    ],
  },
  quickstart: [
    'In Formy, open your account settings, then [[ui:settings_api_tab]], and click [[ui:new_token_button]]. Name the token, keep only the [[ui:token_abilities]] it needs, and copy it: it is shown once.',
    'Check it with `GET /external/validate`, which answers with the name and email of the account the token acts for.',
    'List your workspaces with `GET /external/workspaces`, a workspace\'s forms with `GET /external/forms?workspace_id=`, and a form\'s field IDs with `GET /external/forms/{form}/fields`.',
    'Add a [webhook](/developers/webhooks) to the form, pointed at your server, and verify `X-Formy-Signature` on each delivery.',
  ],
  quickstartCode: `export FORMY_TOKEN='paste-your-token-here'

curl ${API_BASE_URL}/external/validate \\
  -H "Authorization: Bearer $FORMY_TOKEN" -H "Accept: application/json"
# {"name":"Dana Cohen","email":"dana@example.com"}

curl ${API_BASE_URL}/external/workspaces \\
  -H "Authorization: Bearer $FORMY_TOKEN" -H "Accept: application/json"
# [{"id":1,"name":"Acme Ltd","label":"Acme Ltd","value":1}]`,
  conventions: [
    `One base URL, \`${API_BASE_URL}\`, with no version in the path. Requests and responses are JSON.`,
    'A form is addressed by its numeric ID or by its slug, the last part of its public link.',
    'Timestamps are UTC, in ISO 8601.',
    'Error messages are in Hebrew, as the product is; branch on the status code and the `code` or `type` fields.',
    'A route a token may not use answers 404, not 403, so a token cannot map what exists.',
  ],
  notAvailable: [
    'Reading, exporting or deleting responses with a token. Use a webhook, Make, Google Sheets or an export from the product.',
    'Deleting forms or workspaces, or changing workspace members, with a token.',
    'OAuth apps for the REST API, or an SDK package for it. The API takes personal access tokens and plain JSON, and is described by an OpenAPI file.',
    'Connecting an MCP client Formy has not reviewed, or editing a published form through MCP: assistants edit drafts only, and publishing waits for approval in Formy.',
    'A Formy app in Zapier, or in Make\'s public app directory. Connect through a webhook or Make\'s Custom webhook module.',
  ],
  selfHosted: {
    intro: 'Formy\'s source is offered under the GNU AGPL, and a self-hosted install starts from the code\'s defaults. Several switches that formy.co.il turns on are off in a fresh install, so a self-hosted server can behave differently from these pages:',
    caption: 'Code defaults that formy.co.il changes (checked 2026-10-17; MCP draft authoring 2026-11-12)',
    headers: ['Behaviour', 'Self-hosted default', 'formy.co.il'],
    rows: [
      ['The share tab hands out the embed SDK', 'Off: the older iframe script', 'On'],
      ['MCP server', 'Off', 'On'],
      ['MCP draft authoring and publishing', 'Off: assistants only read', 'On; publishing waits for approval'],
      ['MCP client registration', 'Off', 'On, for reviewed clients'],
      ['Response PDFs, and `pdf_url` in webhooks', 'Off', 'On'],
      ['Google Drive checks each upload landed before reporting it saved', 'Off', 'On'],
      ['Google Sheets links to the file\'s Drive copy', 'Off', 'On'],
      ['Webhooks to private or local addresses', 'Refused, unless the operator allows them', 'Refused'],
    ],
    outro: 'The switch for each is in the configuration files of the source code, which [the source code page](/open-source) offers.',
  },
})
