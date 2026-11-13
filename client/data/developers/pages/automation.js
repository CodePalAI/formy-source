/**
 * /developers/automation: the /external endpoints automation platforms use.
 *
 * Sources (checked 2026-10-17): api/routes/api-external.php and the
 * controllers it names (Integrations/External/*, Integrations/Make/WebhookController,
 * Integrations/Zapier/IntegrationController), Requests/External/ListFormsRequest.php,
 * Requests/Make/AttachWebhookRequest.php, Resources/External/*,
 * Integrations/External/AutomationWebhookSubscription.php (attach reuses a
 * row, detach is scoped by type and URL, the sample is cached five minutes),
 * Integrations/Handlers/ExternalAutomationIntegration.php (one attempt, 10
 * seconds, no `submission` or `message`), integrations/make/README.md (the
 * app is not in Make's public directory), and the live feature flags (integrations.zapier
 * false, version 9db1b6fae). Example bodies are the code's real responses for
 * a synthetic account on 2026-10-17.
 * The Make section was checked again on 2026-10-23 against
 * Integrations/Handlers/MakeIntegration.php (`pdf_base64` left out past 4 MB),
 * integrations/make (the trigger's answers come from the form's fields; the
 * webhook turns `pdf_base64` into a file) and a test scenario in Make (attach
 * when the hook is created, detach only when it is deleted; switching a
 * scenario off calls neither, and deleting the hook removed the integration).
 * n8n and Activepieces (checked 2026-10-18, and again on 2026-10-23): the
 * `n8n` and `activepieces` groups in api-external.php,
 * Integrations/External/AutomationWebhookController,
 * Requests/External/AttachAutomationWebhookRequest.php, and
 * Handlers/NewSubmissionAutomationIntegration.php (corrections are not sent).
 * The connectors in integrations/n8n and integrations/activepieces were
 * published on npm on 2026-10-24 (n8n-nodes-formy 0.1.0 with npm provenance
 * from CodePalAI/n8n-nodes-formy, @formy-il/piece-formy 0.1.0), checked with
 * `npm view` and the provenance attestation. n8n has not verified the node and
 * Activepieces' directory does not list the piece, so nothing here may say
 * either is listed. Installing: docs.n8n.io (GUI installation: self-hosted
 * only, owner or admin; n8n Cloud takes verified community nodes only) and
 * Activepieces' source (packages/web install-piece-dialog.tsx: the NPM
 * Registry option is open on every edition), read 2026-10-24.
 * Brief and claims ledger: docs/seo/briefs/developers/_batch-2026-10-17.md.
 */

import { API_BASE_URL, MAKE_DELIVERY, RATE_LIMITS, WEBHOOK } from '../facts.js'
import { DEVELOPER_FIGURES } from '../figures.js'

export default {
  answer: [
    `The automation endpoints under \`${API_BASE_URL}/external\` are what a Make scenario, an n8n workflow or your own script needs to connect to Formy: check a token, list workspaces, list a workspace's forms and a form's fields, and subscribe a webhook to a form with a sample delivery for mapping. They use the same personal access tokens as the [REST API](/developers/api), on every plan.`,
    'Most people connecting Make never call them: Make\'s built-in Custom webhook module is enough, as the [Make guide](/integrations/how-to-connect-your-form-with-make) shows. These endpoints are for scenarios that list forms and fields, register their own webhook, or send documents for signature.',
  ],
  facts: [
    { term: 'Base', detail: `\`${API_BASE_URL}/external\`` },
    { term: 'Auth', detail: '`Authorization: Bearer <token>`' },
    { term: 'Rate limit', detail: `${RATE_LIMITS.externalPerMinute} requests a minute, across all \`/external\` routes` },
    { term: 'Formy app in Make', detail: 'Not in Make\'s public app directory' },
    { term: 'Formy app in Zapier', detail: 'None. Use a webhook and Catch Hook' },
    { term: 'Formy node for n8n', detail: 'On npm as `n8n-nodes-formy`. Self-hosted n8n can install it; n8n Cloud waits for n8n\'s verification' },
    { term: 'Formy piece for Activepieces', detail: 'On npm as `@formy-il/piece-formy`. Self-hosted Activepieces can install it; not in Activepieces\' directory yet' },
  ],
  sections: [
    {
      id: 'endpoints',
      heading: 'The endpoints',
      blocks: [
        { table: {
          caption: 'Automation endpoints',
          headers: ['Route', 'Ability', 'Returns'],
          rows: [
            ['`GET /external/validate`', 'any token', '`{name, email}` of the token\'s owner'],
            ['`GET /external/workspaces`', '`workspaces-read`', 'Your workspaces'],
            ['`GET /external/forms?workspace_id=`', '`forms-read`', 'One workspace\'s forms'],
            ['`GET /external/forms/{form}/fields`', '`forms-read`', 'A form\'s answerable fields'],
            ['`POST /external/make/webhook`', '`manage-integrations`', 'Subscribes a hook URL to a form'],
            ['`DELETE /external/make/webhook`', '`manage-integrations`', 'Unsubscribes it'],
            ['`GET /external/make/submissions/recent?form_id=`', '`manage-integrations`', 'One sample delivery'],
            ['`POST /external/n8n/webhook`', '`manage-integrations`', 'Subscribes the n8n node\'s trigger to a form'],
            ['`DELETE /external/n8n/webhook`', '`manage-integrations`', 'Unsubscribes it'],
            ['`GET /external/n8n/submissions/recent?form_id=`', '`manage-integrations`', 'One sample delivery'],
            ['`POST /external/activepieces/webhook`', '`manage-integrations`', 'Subscribes the Activepieces piece\'s trigger to a form'],
            ['`DELETE /external/activepieces/webhook`', '`manage-integrations`', 'Unsubscribes it'],
            ['`GET /external/activepieces/submissions/recent?form_id=`', '`manage-integrations`', 'One sample delivery'],
            ['`POST /external/forms/{form}/signing-requests`', '`forms-write`', 'See [Signing requests](/developers/signing-requests)'],
          ],
        } },
        { p: 'Every list returns plain JSON arrays, not paginated: each list holds a whole workspace. Items carry both `{id, name}` and `{value, label}`, so a platform\'s dropdown can read them without remapping.' },
      ],
    },
    {
      id: 'validate',
      heading: 'Validate a token',
      blocks: [
        { p: '`GET /external/validate` needs no ability: it answers whether the token is real, which is what a connection test asks. A token that connects but lacks an ability fails later, on the route that needs it, with `403`.' },
        { code: `curl ${API_BASE_URL}/external/validate \\\n  -H "Authorization: Bearer $FORMY_TOKEN" -H "Accept: application/json"`, lang: 'bash' },
        { code: '{ "name": "Dana Cohen", "email": "dana@example.com" }', lang: 'json' },
      ],
    },
    {
      id: 'workspaces',
      heading: 'Workspaces, forms and fields',
      blocks: [
        { code: `curl ${API_BASE_URL}/external/workspaces -H "Authorization: Bearer $FORMY_TOKEN" -H "Accept: application/json"\n\ncurl "${API_BASE_URL}/external/forms?workspace_id=1" -H "Authorization: Bearer $FORMY_TOKEN" -H "Accept: application/json"`, lang: 'bash' },
        { code: '[\n  { "id": 1, "name": "Acme Ltd", "label": "Acme Ltd", "value": 1 }\n]', lang: 'json', caption: 'GET /external/workspaces' },
        { code: '[\n  {\n    "id": 1,\n    "name": "Service agreement",\n    "label": "Service agreement (service-agreement)",\n    "value": 1,\n    "slug": "service-agreement",\n    "visibility": "public"\n  }\n]', lang: 'json', caption: 'GET /external/forms?workspace_id=1. Without workspace_id the call answers 422.' },
        { p: '`GET /external/forms/{form}/fields` lists the fields a response can hold, so a mapping screen can show "Full name" instead of a field ID before the form was ever filled in. Layout blocks, such as headings, text and page breaks, are left out because they never hold an answer. `{form}` is the form\'s ID or slug.' },
        { code: '[\n  {\n    "value": "3f6c2a1e-8b4d-4c2f-9a71-1d2e3f4a5b6c",\n    "label": "Full name",\n    "id": "3f6c2a1e-8b4d-4c2f-9a71-1d2e3f4a5b6c",\n    "name": "Full name",\n    "type": "text",\n    "required": true,\n    "hidden": false\n  },\n  {\n    "value": "8a1d4e2b-5c3f-4a6e-b7d8-9e0f1a2b3c4d",\n    "label": "Package",\n    "id": "8a1d4e2b-5c3f-4a6e-b7d8-9e0f1a2b3c4d",\n    "name": "Package",\n    "type": "select",\n    "required": false,\n    "hidden": false\n  }\n]', lang: 'json', caption: 'GET /external/forms/service-agreement/fields (two of the fields).' },
        { p: '`required` and `hidden` matter for mapping: an optional or hidden field is often absent from a delivery, so a scenario that depends on it needs a fallback.' },
      ],
    },
    {
      id: 'make',
      heading: 'Subscribe a Make webhook',
      blocks: [
        { p: 'A Make instant trigger registers its webhook with Formy when the webhook is created in Make, and removes it only when that webhook is deleted, with its scenario or from the trigger\'s webhook field. Switching a scenario off does neither: the integration stays, and Make queues the deliveries until the scenario is switched back on. These routes do that:' },
        { code: `curl -X POST ${API_BASE_URL}/external/make/webhook \\\n  -H "Authorization: Bearer $FORMY_TOKEN" -H "Accept: application/json" \\\n  -H "Content-Type: application/json" \\\n  -d '{"form_id": 1, "hookUrl": "https://hook.eu1.make.com/abc123"}'`, lang: 'bash' },
        { code: '{ "id": 2, "form_id": 1, "form_title": "Service agreement", "hook_url": "https://hook.eu1.make.com/abc123" }', lang: 'json', caption: '200 OK. `id` is the integration Formy created on the form.' },
        { list: [
          '`form_id` is the form\'s numeric ID, and `hookUrl` must be a public `https://` URL. An optional `scenario_url` is stored so that the integration card in Formy can link to the scenario.',
          'The subscription is an ordinary Make integration on the form: it appears on the form\'s [[forms.show.nav.integrations]] tab, can be paused there, and records its history under [[integrations.card.events]].',
          'Attaching the same `hookUrl` again updates the existing integration, and switches it back on if it was paused, instead of adding a second one, so a retried attach never doubles deliveries.',
          '`DELETE /external/make/webhook` with the same body removes only Make integrations with that URL, never a webhook someone added by hand to the same address. It answers `{"removed": 1}` with the number removed; removing something already gone is not an error.',
        ] },
        { figure: DEVELOPER_FIGURES.integrationsTab },
        { p: '`GET /external/make/submissions/recent?form_id=1` returns a list with one delivery in exactly the shape the trigger sends: built from the form\'s latest response, or from generated placeholder answers if it has none. It is cached for five minutes. Note that it shows a real respondent\'s latest answers to whoever holds the token. The trigger in Formy\'s Make app now builds its mapping panel from the form\'s fields, `GET /external/forms/{form}/fields`, instead; this route stays for the app\'s deprecated "Get a submission sample" module and for scenarios that already use it.' },
        { h3: 'What Make deliveries contain' },
        { p: 'A Make delivery is the [webhook payload](/developers/webhooks#payload) without the deprecated `submission` and `message` keys: `form_id`, `form_title`, `form_slug`, `submission_id`, `data` keyed by field ID, and `attribution`, `edit_link`, `pdf_url` or `pdf_base64` when they apply. Unlike a webhook, it is not signed and is attempted once, with a 10-second timeout. The same is true of n8n, Activepieces, Pabbly and Albato integrations.' },
        { p: `\`pdf_base64\` is the response's PDF itself, sent when the form is set to include the file ([files and PDFs](/developers/webhooks#files)); the trigger in Formy's Make app turns it into a file, \`pdf_file\` with \`pdf_file_name\`. Make refuses a webhook request over 5 MB, so a Make delivery leaves \`pdf_base64\` out when the encoded file is above ${MAKE_DELIVERY.inlinePdfMaxMb} MB, and keeps \`pdf_url\`, the signed link valid for ${WEBHOOK.pdfLinkDays} days.` },
      ],
    },
    {
      id: 'make-app',
      heading: 'The Formy app for Make',
      blocks: [
        { p: 'Formy\'s own Make app, with a trigger, a field picker and a signing-request action, is not in Make\'s public app directory. Nothing on this page depends on it: Make\'s built-in Custom webhook module receives Formy deliveries, and Make\'s HTTP module can call every endpoint here with a token in the `Authorization` header.' },
      ],
    },
    {
      id: 'n8n-activepieces',
      heading: 'Formy\'s n8n node and Activepieces piece',
      blocks: [
        { p: 'Formy has its own connectors for n8n and Activepieces, published on npm. A self-hosted n8n or Activepieces can install them today, as below. Neither platform lists them yet: n8n Cloud offers a community node only after n8n has verified it, which it has not done for this one, and Activepieces\' own directory does not include the piece. Without them, a [webhook](/developers/webhooks) with the platform\'s own Webhook trigger works too, and the platform\'s HTTP node can call every endpoint on this page.' },
        { table: {
          caption: 'The connectors',
          headers: ['Platform', 'Package', 'Trigger', 'Actions'],
          rows: [
            ['n8n', '`n8n-nodes-formy`', 'Formy Trigger: a new submission', 'Workspace: Get Many. Form: Get Many, Get Fields. Signing Request: Create'],
            ['Activepieces', '`@formy-il/piece-formy`', 'New Submission', 'List Workspaces, List Forms, Get Form Fields, Create Signing Request, Custom API Call'],
          ],
        } },
        { h3: 'Installing them' },
        { list: [
          'n8n, self-hosted: an owner or admin opens Settings › Community Nodes › Install and enters `n8n-nodes-formy`. n8n Cloud offers community nodes in its nodes panel only once n8n has verified them.',
          'Activepieces, self-hosted: a platform admin opens Platform Admin › Catalogue › Pieces › Install Piece, chooses npm and enters `@formy-il/piece-formy` and its version.',
          'Both connect with a token holding [[ui:ability_workspaces_read]], [[ui:ability_forms_read]], [[ui:ability_forms_write]] and [[ui:ability_manage_integrations]].',
        ] },
        { p: 'Their trigger subscribes through `POST /external/n8n/webhook` or `POST /external/activepieces/webhook` when a workflow is switched on, and unsubscribes when it is switched off. The subscription shows on the form\'s [[forms.show.nav.integrations]] tab as an n8n or Activepieces integration, where it can be paused. Each new response is sent once, and a correction to a response that already exists is not sent. The platform\'s webhook address must be public HTTPS.' },
      ],
    },
    {
      id: 'zapier',
      heading: 'Zapier',
      blocks: [
        { p: 'There is no Formy app in Zapier, and the Zapier card in the product is switched off on formy.co.il. To use Zapier, start a Zap with Webhooks by Zapier\'s Catch Hook and paste its URL into a [[ui:webhook_card]]; the [Zapier guide](/integrations/how-to-connect-your-form-with-zapier) walks through it.' },
        { p: 'The routes under `/external/zapier/...` are older copies of the endpoints above, kept so that existing connections keep working. Use the provider-neutral routes in new work.' },
      ],
    },
    {
      id: 'errors',
      heading: 'Errors',
      blocks: [
        { table: {
          caption: 'Errors from the automation endpoints',
          headers: ['Status', 'Meaning'],
          rows: [
            ['`401`', 'The token is missing, wrong or deleted.'],
            ['`403`', 'The token lacks the ability the route needs. The message is `Invalid ability provided.`'],
            ['`404`', 'The form does not exist, or it is in a workspace the token\'s owner is not in. Formy answers 404 rather than 403 so that a token cannot probe other workspaces\' form IDs.'],
            ['`422`', 'A required parameter is missing, such as `workspace_id`, or `hookUrl` is not a public HTTPS URL. The message is in Hebrew.'],
            ['`429`', `More than ${RATE_LIMITS.externalPerMinute} requests in a minute. Wait for \`Retry-After\`.`],
          ],
        } },
      ],
    },
  ],
  faq: [
    {
      question: 'Do I need a Formy app in Make to connect a form?',
      answer: 'No. Use Make\'s Custom webhook module: copy its URL into the Make card on the form\'s integrations tab and submit a test response. The automation endpoints are only needed when a scenario should list forms and fields or register its own webhook.',
    },
    {
      question: 'Which token abilities does a Make scenario need?',
      answer: 'workspaces-read for the workspace list, forms-read for forms and fields, manage-integrations to subscribe a webhook or read a sample, and forms-write only if it sends documents for signature. Give it a token of its own.',
    },
    {
      question: 'Can n8n or Activepieces use these endpoints?',
      answer: 'Yes. They are plain HTTPS and JSON, so any HTTP node can call them with a token. To receive responses, give the platform\'s webhook trigger URL to a Formy webhook, which adds signing and retries. Formy\'s own n8n node and Activepieces piece, published on npm, use the same endpoints.',
    },
    {
      question: 'Why does the form list return 404 for a form I can see in Formy?',
      answer: 'The token belongs to someone else, or to a person who is not a member of that form\'s workspace. A token acts as the person who created it, in that person\'s workspaces only.',
    },
  ],
  related: [
    { to: '/developers/webhooks', label: 'Webhooks', text: 'Signed deliveries with retries, for any platform.' },
    { to: '/developers/signing-requests', label: 'Signing requests', text: 'Send a filled-in document for signature from a scenario.' },
    { to: '/features/zapier-make-integration', label: 'Zapier, Make and n8n', text: 'Which automation tool fits, without code.' },
  ],
}
