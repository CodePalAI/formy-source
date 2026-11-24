/**
 * /developers/webhooks: what Formy sends to a webhook for each response.
 *
 * Sources (checked 2026-10-17): api/app/Integrations/Handlers/WebhookIntegration.php
 * (headers, signature, validation, blocked headers, 10-second timeout),
 * AbstractIntegrationHandler::formatWebhookData (the payload, `attribution`,
 * `edit_link`), Services/Pdf/WebhookPdfPayloadDecorator.php (`pdf_url`,
 * `pdf_base64`), Jobs/Integrations/DeliverWebhookJob.php (retries),
 * Listeners/Forms/NotifyFormSubmission.php (a webhook gets its own job; the
 * other automation cards one attempt), Listeners/Forms/FormIntegrationsEventListener.php
 * (one failure email a day per webhook and cause),
 * Jobs/Form/StoreFormSubmissionJob.php (events fire for completed responses
 * only; attribution is first-touch and dropped under the protected preset),
 * Service/Forms/SubmissionAttribution.php, Service/Forms/ExternalSubmissionFileLinkPolicy.php,
 * Service/Security/PublicWebhookUrl.php (HTTPS, public IPs, no redirects).
 * The `payment` key is not described until payments in forms launch (Tomer
 * Gal, 2026-10-24), as in the public OpenAPI spec; test/unit/developer-docs.test.ts
 * keeps it off these pages.
 * The example delivery is the one the code sent on 2026-10-17 for a synthetic
 * response (Http::fake), with its delivery id and signatures replaced by the
 * test vector below. The test vector is recomputed by
 * test/unit/developer-docs.test.ts.
 * Brief and claims ledger: docs/seo/briefs/developers/_batch-2026-10-17.md.
 */

import { API_BASE_URL, ATTRIBUTION, WEBHOOK } from '../facts.js'
import { DEVELOPER_FIGURES } from '../figures.js'

const minutes = (seconds) => seconds / 60
const schedule = WEBHOOK.attemptScheduleSeconds

/** A signature anyone can reproduce: the published test vector. */
export const SIGNATURE_TEST_VECTOR = Object.freeze({
  secret: 'formy-docs-test-secret',
  timestamp: 1760000000,
  body: '{"form_id":1,"form_slug":"service-agreement","submission_id":42}',
  v1: 'a19954cefa0c3d8905f15db9c8ad77e85b8a338fad114a86761f8ce802c3ef68',
  legacy: '12ccf2f4ef7f8d199692cd842bac9c42d1300d33135e0d08cbb314e35cde7e56',
})

const examplePayload = `{
  "form_id": 1,
  "form_title": "Service agreement",
  "form_slug": "service-agreement",
  "submission": {
    "Full name": "Dana Cohen",
    "Email": "dana@example.com",
    "Package": "Package 2",
    "Monthly fee": 13000,
    "Client ID": "C-1042"
  },
  "data": {
    "3f6c2a1e-8b4d-4c2f-9a71-1d2e3f4a5b6c": { "value": "Dana Cohen", "name": "Full name", "type": "text" },
    "7b1e9c40-2d3a-4f5b-8c6d-0e1f2a3b4c5d": { "value": "dana@example.com", "name": "Email", "type": "email" },
    "8a1d4e2b-5c3f-4a6e-b7d8-9e0f1a2b3c4d": { "value": "Package 2", "name": "Package", "type": "select" },
    "c4b3a2d1-6e5f-4d7c-8b9a-0f1e2d3c4b5a": { "value": 13000, "name": "Monthly fee", "type": "number" },
    "5e6f7a8b-9c0d-4e1f-a2b3-c4d5e6f7a8b9": { "value": "C-1042", "name": "Client ID", "type": "text" }
  },
  "message": "השדה \`submission\` מיושן ויוסר בעתיד. אין להשתמש בו יותר.",
  "submission_id": 1,
  "attribution": {
    "utm_source": "newsletter",
    "utm_campaign": "autumn",
    "gclid": "abc123"
  }
}`

const nodeVerify = `const express = require('express')
const crypto = require('crypto')

const app = express()
const SECRET = process.env.FORMY_WEBHOOK_SECRET
const TOLERANCE_SECONDS = 300

// express.raw keeps the exact bytes Formy signed.
app.post('/hooks/formy', express.raw({ type: 'application/json' }), (req, res) => {
  const header = req.get('X-Formy-Signature') || ''
  const parts = Object.fromEntries(header.split(',').map((part) => part.split('=', 2)))
  const timestamp = Number(parts.t)
  if (!SECRET || !parts.v1 || !Number.isInteger(timestamp)) return res.status(401).send('Missing signature')
  if (Math.abs(Date.now() / 1000 - timestamp) > TOLERANCE_SECONDS) return res.status(401).send('Stale signature')

  const expected = crypto.createHmac('sha256', SECRET).update(\`\${timestamp}.\`).update(req.body).digest('hex')
  const received = Buffer.from(parts.v1)
  const wanted = Buffer.from(expected)
  if (received.length !== wanted.length || !crypto.timingSafeEqual(received, wanted)) {
    return res.status(401).send('Invalid signature')
  }

  const delivery = req.get('X-Formy-Delivery') // skip it if you have processed it before
  const event = req.get('X-Formy-Event')
  const payload = JSON.parse(req.body.toString('utf8'))
  console.log(event, delivery, payload.submission_id)
  res.sendStatus(200)
})

app.listen(3000)`

const pythonVerify = `import hashlib, hmac, os, time
from flask import Flask, abort, request

app = Flask(__name__)
SECRET = os.environ['FORMY_WEBHOOK_SECRET'].encode()

@app.post('/hooks/formy')
def formy_webhook():
    parts = dict(p.split('=', 1) for p in request.headers.get('X-Formy-Signature', '').split(',') if '=' in p)
    try:
        timestamp, received = int(parts['t']), parts['v1']
    except (KeyError, ValueError):
        abort(401)
    if abs(time.time() - timestamp) > 300:
        abort(401)
    raw = request.get_data()  # the exact bytes Formy signed
    expected = hmac.new(SECRET, f'{timestamp}.'.encode() + raw, hashlib.sha256).hexdigest()
    if not hmac.compare_digest(received, expected):
        abort(401)
    payload = request.get_json()
    # skip request.headers['X-Formy-Delivery'] if you have processed it before
    return '', 200`

const phpVerify = `<?php
// Laravel route; any PHP framework works the same way.
Route::post('/hooks/formy', function (Illuminate\\Http\\Request $request) {
    $secret = env('FORMY_WEBHOOK_SECRET');
    parse_str(str_replace(',', '&', (string) $request->header('X-Formy-Signature')), $parts);
    $timestamp = (int) ($parts['t'] ?? 0);
    $received = (string) ($parts['v1'] ?? '');
    if (! $secret || $received === '' || abs(time() - $timestamp) > 300) {
        abort(401);
    }
    // getContent() is the raw body, exactly as Formy signed it.
    $expected = hash_hmac('sha256', $timestamp.'.'.$request->getContent(), $secret);
    if (! hash_equals($expected, $received)) {
        abort(401);
    }
    $payload = $request->json()->all();
    // skip $request->header('X-Formy-Delivery') if you have processed it before
    return response()->noContent();
});`

export default {
  answer: [
    `A Formy webhook sends an HTTPS \`POST\` with a JSON body to your URL each time a response is completed, and again each time a completed response is edited. Each request names the event, carries a delivery ID that stays the same on every retry, and, when you set a secret, an \`X-Formy-Signature\` you can verify. When your server is down, Formy tries again: ${schedule.length} attempts in all over about 24 hours, counting the first.`,
    'Webhooks are on every plan, Free included. Set one up on a form\'s [[forms.show.nav.integrations]] tab, or [by API](/developers/api#integrations). If you are choosing between a webhook and a no-code tool, [webhooks for forms](/features/webhooks) compares the options, and the [step-by-step guide](/integrations/how-to-trigger-a-webhook-on-a-new-form-submission) sets one up without code.',
  ],
  facts: [
    { term: 'Events', detail: `\`${WEBHOOK.eventCreated}\`, \`${WEBHOOK.eventUpdated}\`` },
    { term: 'Signature', detail: '`X-Formy-Signature: t=<unix>,v1=<HMAC-SHA256>`' },
    { term: 'Timeout', detail: `${WEBHOOK.timeoutSeconds} seconds per attempt` },
    { term: 'Retries', detail: `${schedule.length} attempts over 24 hours` },
    { term: 'Address', detail: 'HTTPS, public IP addresses only, no redirects' },
    { term: 'Plans', detail: 'Every plan, Free included' },
  ],
  sections: [
    {
      id: 'setup',
      heading: 'Set up a webhook',
      blocks: [
        { steps: [
          'Open the form and its [[forms.show.nav.integrations]] tab, and click [[forms.integrations.add_button]].',
          'Choose [[ui:webhook_card]].',
          'Paste your endpoint into [[ui:webhook_url]]. It must be an `https://` address.',
          'Open [[ui:webhook_advanced]] to set a [[ui:webhook_secret]] (at least 12 characters) and up to 10 [[ui:webhook_headers]].',
          'Save, and submit a test response. Each delivery gets one row under [[integrations.card.events]] on the webhook\'s card, with its outcome, and with the number of attempts when it took more than one.',
        ] },
        { p: 'To send only some responses, add a condition under [[integrations.logic.title]]. A response that does not meet it is not sent, and the history records it as skipped.' },
      ],
    },
    {
      id: 'events',
      heading: 'Events',
      blocks: [
        { table: {
          caption: 'Webhook events',
          headers: ['X-Formy-Event', 'Sent when'],
          rows: [
            [`\`${WEBHOOK.eventCreated}\``, 'A respondent completes the form.'],
            [`\`${WEBHOOK.eventUpdated}\``, 'A completed response changes: the respondent edits it through its edit link (on Basic and above), a resubmission updates it (on Lite and above), or the form owner edits it in Formy.'],
          ],
        } },
        { p: 'A partial save (the respondent has not finished) sends nothing. Neither does a deletion: Formy has no delete event.' },
      ],
    },
    {
      id: 'headers',
      heading: 'Request headers',
      blocks: [
        { table: {
          caption: 'Headers on every webhook request',
          headers: ['Header', 'Sent', 'Value'],
          rows: [
            ['`X-Formy-Event`', 'Always', `\`${WEBHOOK.eventCreated}\` or \`${WEBHOOK.eventUpdated}\``],
            ['`X-Formy-Delivery`', 'Always', 'A UUID for this delivery. The same on every retry of it.'],
            ['`X-Formy-Signature`', 'With a secret', '`t=<unix seconds>,v1=<hex HMAC-SHA256 of "t.body">`'],
            ['`X-Webhook-Signature`', 'With a secret', '`sha256=<hex HMAC-SHA256 of the body>`, the original scheme'],
            ['`User-Agent`', 'Always', `\`${WEBHOOK.userAgent}\``],
            ['`Content-Type`', 'Always', '`application/json`'],
            ['Your custom headers', 'If set', 'Up to 10, sent with every request'],
          ],
        } },
      ],
    },
    {
      id: 'payload',
      heading: 'The payload',
      blocks: [
        { p: 'This is a real delivery for a synthetic response, as the code sent it: a form with a text field, an email, a select, a number and a hidden field, opened from a link carrying `utm_source`, `utm_campaign` and `gclid`.' },
        { code: examplePayload, lang: 'json' },
        { table: {
          caption: 'Payload keys',
          headers: ['Key', 'Always?', 'What it holds'],
          rows: [
            ['`form_id`, `form_title`, `form_slug`', 'Yes', 'Which form the response belongs to.'],
            ['`submission_id`', 'Yes', 'The response\'s number. Use it to create or update your own record.'],
            ['`data`', 'Yes', 'The answers, keyed by field ID. Each entry has `value`, the field\'s `name` and its `type`. The value of a repeating group, available on Basic and above, is a list of items, and the entry adds `fields` with the names and types of its child fields.'],
            ['`submission`', 'Yes', 'The same answers keyed by field name. Deprecated: names change and can repeat. Read `data`.'],
            ['`message`', 'Yes', 'A notice, in Hebrew, that `submission` is deprecated.'],
            ['`attribution`', 'When present', 'The campaign parameters of the link the respondent arrived from. See below.'],
            ['`edit_link`', 'When enabled', 'The respondent\'s link for editing this response, on forms that allow editing responses.'],
            ['`pdf_url`, `pdf_base64`', 'When enabled', 'The response\'s PDF. See below.'],
          ],
        } },
        { p: 'Hidden fields are included. Layout blocks (headings, text, images, page breaks) are not, because they hold no answer. A field the respondent left empty is left out of `data`.' },
      ],
    },
    {
      id: 'attribution',
      heading: 'Campaign attribution: the attribution field',
      blocks: [
        { p: 'When the respondent arrived from a link with campaign parameters, `attribution` carries them, separate from the answers, so you can route a lead by campaign without adding a field for it. Formy records these 16 parameters and no others:' },
        { code: ATTRIBUTION.parameters.join('\n'), lang: 'text' },
        { list: [
          'It is first-touch: the parameters from the visit that started the response. Later visits do not overwrite them.',
          `A value longer than ${ATTRIBUTION.maxValueLength.toLocaleString('en-US')} characters, or an empty one, is dropped. An unknown parameter is ignored.`,
          'In an embedded form, the parameters are read from the page that hosts the form, through the [embed SDK](/developers/embed#attribution).',
          'Attribution is recorded whether or not the respondent agreed to analytics, because it is part of the link they clicked, not something measured about them. It is not recorded on a form using the "שאלון מוגן" privacy preset.',
          'The key is absent when there is nothing to report.',
        ] },
        { p: 'Formy also shows these values as columns in the responses table and its exports. Measuring the visit itself, with your own GA4 or Meta Pixel, is a separate setting, on Basic and above; GTM loads only on a form shown on your own domain, and connecting a domain is currently off. See [conversion tracking](/features/conversion-tracking).' },
      ],
    },
    {
      id: 'files',
      heading: 'Files and PDFs in the payload',
      blocks: [
        { p: `The value of an upload field, available on Lite and above, is a list of signed links to the files. A link stops working after ${WEBHOOK.fileLinkHoursDefault} hours by default; a workspace admin can choose 3, 7, 14 or 30 days under [[workspaces.settings.external_file_links.title]] in the workspace's [[workspaces.settings.external_file_links.tab_label]] settings. Each retry signs its links afresh. Download the files when the delivery arrives rather than storing the links.` },
        { p: `To include the response's PDF, set the form's PDF setting [[editor.form_settings.pdf.webhooks]] to [[editor.form_settings.pdf.webhooks_url]], which adds \`pdf_url\` (a signed link valid for ${WEBHOOK.pdfLinkDays} days), or [[editor.form_settings.pdf.webhooks_url_base64]], which also adds the file itself as \`pdf_base64\`. Formy waits up to about 30 seconds for the PDF to be ready; if it is not, the delivery goes out without it.` },
      ],
    },
    {
      id: 'verify',
      heading: 'Verify the signature',
      blocks: [
        { p: 'With a secret set, every request is signed. Verify `X-Formy-Signature`: it proves the request came from Formy, that the body was not changed, and when it was sent, so a captured request cannot be replayed later.' },
        { steps: [
          'Split the header on `,` into `t` (a Unix timestamp in seconds) and `v1` (the signature).',
          'Reject the request if `t` is more than 5 minutes away from your clock.',
          'Compute HMAC-SHA256 with your secret over `t`, a period (`.`) and the raw request body, and hex-encode it.',
          'Compare the result with `v1` in constant time. Reject the request if they differ.',
        ] },
        { note: 'Use the raw request body, exactly as received, before any JSON parsing. Parsing and re-serialising the JSON changes the bytes and breaks the signature.', tone: 'warning' },
        { code: nodeVerify, lang: 'javascript', title: 'Node.js (Express)' },
        { code: pythonVerify, lang: 'python', title: 'Python (Flask)' },
        { code: phpVerify, lang: 'php', title: 'PHP (Laravel)' },
        { h3: 'Test vector' },
        { p: 'Check your code against these values before you deploy it. With the secret below, this timestamp and this exact body, your code must produce this `v1`:' },
        { code: `secret:    ${SIGNATURE_TEST_VECTOR.secret}\nt:         ${SIGNATURE_TEST_VECTOR.timestamp}\nbody:      ${SIGNATURE_TEST_VECTOR.body}\nv1:        ${SIGNATURE_TEST_VECTOR.v1}\nlegacy:    sha256=${SIGNATURE_TEST_VECTOR.legacy}`, lang: 'text' },
        { code: `printf '%s' '${SIGNATURE_TEST_VECTOR.timestamp}.${SIGNATURE_TEST_VECTOR.body}' \\\n  | openssl dgst -sha256 -hmac '${SIGNATURE_TEST_VECTOR.secret}' -hex`, lang: 'bash', caption: 'The same check from a terminal.' },
        { p: '`X-Webhook-Signature` is the original scheme, kept for receivers built on it: an HMAC-SHA256 of the body alone, prefixed with `sha256=`. It has no timestamp, so it cannot stop a replay. Use `X-Formy-Signature` in new code.' },
      ],
    },
    {
      id: 'retries',
      heading: 'Retries, failures and timeouts',
      blocks: [
        { p: `Answer with a \`2xx\` within ${WEBHOOK.timeoutSeconds} seconds. Formy does not follow redirects and counts a \`3xx\` as delivered.` },
        { table: {
          caption: 'What Formy does with each answer',
          headers: ['Your server', 'What Formy does'],
          rows: [
            ['Answers `2xx` or `3xx`', 'Records the delivery as successful.'],
            [`Cannot be reached, its name does not resolve, or takes longer than ${WEBHOOK.timeoutSeconds} seconds`, 'Tries again later.'],
            [`Answers ${WEBHOOK.retryableStatuses.map((s) => `\`${s}\``).join(', ')} or any \`5xx\``, 'Tries again later.'],
            ['Answers any other `4xx`', 'Stops at once, records the failure and emails the form\'s owner.'],
          ],
        } },
        { p: `Attempts are made at the first try and then ${schedule.slice(1).map((s) => (s < 3600 ? `${minutes(s) < 1 ? `${s} seconds` : `${minutes(s)} minutes`}` : `${s / 3600} ${s === 3600 ? 'hour' : 'hours'}`)).join(', ')} after it, ${schedule.length} in all. Each wait can run up to a tenth longer, so the retries piled up during an outage do not all arrive in the same second.` },
        { list: [
          'Every attempt is built when it is sent: a change to the URL, secret or headers applies to the retries still waiting, and a response deleted in the meantime is not sent.',
          'Pausing or deleting the webhook cancels the retries still waiting.',
          'When the last attempt fails, the form\'s owner gets one email. To keep a broken endpoint from flooding the inbox, Formy sends at most one such email per webhook a day for each cause, such as a `404` or an unreachable host.',
          'The response itself is always saved in Formy. Each delivery\'s final outcome is one row under [[integrations.card.events]], with the number of attempts when it took more than one, and `GET /open/forms/{form}/integrations/{integration}/events` returns the same history.',
        ] },
        { figure: DEVELOPER_FIGURES.integrationEvents },
        { code: '[\n  {\n    "id": 1,\n    "date": "2026-10-17 05:37",\n    "created_at": "2026-10-17T05:37:41.000000Z",\n    "status": "success",\n    "data": { "delivery_id": "4fe482e4-56d7-4ef8-ab59-898acb70a211", "attempts": 1 }\n  }\n]', lang: 'json', caption: `The delivery history from GET ${API_BASE_URL}/open/forms/{form}/integrations/{integration}/events.` },
      ],
    },
    {
      id: 'duplicates',
      heading: 'Duplicates and order',
      blocks: [
        { p: `A delivery can reach you more than once, for example when your server processes it but answers after the ${WEBHOOK.timeoutSeconds}-second limit and Formy retries. Store each \`X-Formy-Delivery\` you have processed and skip one you have seen.` },
        { p: 'Retries also mean deliveries can arrive out of order: an edit can arrive before a retried creation of the same response. Key your own record on `submission_id`, and create or update it, rather than always adding a new one.' },
        { note: 'A receiver that cannot read request headers can deduplicate by `submission_id`.', tone: 'info' },
      ],
    },
    {
      id: 'url-rules',
      heading: 'URL rules and custom headers',
      blocks: [
        { list: [
          'The URL must start with `https://`. A plain `http://` address is refused when you save.',
          'It must resolve only to public IP addresses. An address on a private network, or on your own machine, is refused. To test locally, expose your server through a tunnel that gives you a public HTTPS address.',
          `The secret is optional and at least ${WEBHOOK.secretMinLength} characters long. Use a long random one.`,
          `You can add up to ${WEBHOOK.maxCustomHeaders} custom headers, each name and value up to ${WEBHOOK.maxHeaderLength} characters. To pass a token to your server, use a header of your own, such as \`X-Api-Key\`.`,
        ] },
        { p: 'Formy refuses custom headers it sets itself or that could mislead your server:' },
        { code: WEBHOOK.blockedHeaders.join('\n'), lang: 'text' },
      ],
    },
    {
      id: 'other-cards',
      heading: 'Make, n8n and the other automation cards',
      blocks: [
        { p: 'The Make card, and the cards for n8n, Activepieces, Pabbly and Albato, post the same payload without `submission` and `message`, but they are not webhooks in the sense of this page: they carry no signature headers, make one attempt with the same 10-second timeout, and do not retry. If you need signing and retries, point a [[ui:webhook_card]] at the platform\'s incoming-webhook URL instead. See [Automation endpoints](/developers/automation).' },
      ],
    },
  ],
  faq: [
    {
      question: 'Is a Formy webhook sent for partial responses?',
      answer: 'No. A webhook is sent when a response is completed, and again when a completed response is edited. Partial saves of an unfinished response, available on Basic and above, send nothing.',
    },
    {
      question: 'Does Formy send a webhook when a response is deleted?',
      answer: 'No. There is no delete event. A response deleted while a retry was waiting is simply not sent.',
    },
    {
      question: 'Can I resend a failed delivery?',
      answer: 'Not by hand. Formy retries on its own for about 24 hours. After that the response is still in Formy, so you can export it from the responses table, or edit and save it again, which sends the updated event.',
    },
    {
      question: 'Which IP addresses do webhooks come from?',
      answer: 'Formy does not publish a fixed list of sending addresses. Authenticate requests by their signature, or by a custom header with a value only you and Formy know, rather than by IP address.',
    },
    {
      question: 'Where do I find the field IDs used as keys in data?',
      answer: 'On the form\'s integrations tab, under "אוטומציה ו-API", or by API from GET /external/forms/{form}/fields. Each entry in the payload also carries the field\'s name and type.',
    },
  ],
  related: [
    { to: '/developers/automation', label: 'Automation endpoints', text: 'Field lists and Make subscriptions for mapping a payload.' },
    { to: '/developers/prefill', label: 'Prefill and field IDs', text: 'Where the field IDs in data come from.' },
    { to: '/developers/api', label: 'REST API', text: 'Create and manage webhooks by code.' },
  ],
}
