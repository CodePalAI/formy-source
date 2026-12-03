// Share cards of the developer docs pages (scripts/seo/page-images/families/cards.mjs).
// Each entry names the page's real subject; docs/seo/images/README.md,
// "Cards of the other pages", has the rules.
export default {
  '/developers': {
    kicker: 'Developers',
    headline: 'Formy developer docs',
    sub: 'The REST API, signed webhooks, the embed SDK, prefill links and MCP',
    lang: 'en',
  },
  '/developers/api': {
    kicker: 'Developers',
    headline: 'Formy REST API: tokens and endpoints',
    visual: {
      code: '{\n  "name": "Dana Cohen",\n  "email": "dana@example.com"\n}',
      alt: 'the 200 OK answer that names the account a valid token acts for',
    },
    lang: 'en',
  },
  '/developers/automation': {
    kicker: 'Developers',
    headline: 'Automation endpoints for Make and n8n',
    sub: 'Validate a token, list forms and field IDs, and subscribe a Make webhook',
    lang: 'en',
  },
  '/developers/embed': {
    kicker: 'Developers',
    headline: 'Embed a form with the JavaScript SDK',
    visual: {
      code: 'await form.nextPage()\nawait form.submit()',
      alt: 'two SDK calls that move the embedded form to its next page and submit it',
    },
    lang: 'en',
  },
  '/developers/mcp': {
    kicker: 'Developers',
    headline: 'The Formy MCP server',
    sub: 'The endpoint, OAuth discovery, scopes, and the read and draft tools',
    lang: 'en',
  },
  '/developers/prefill': {
    kicker: 'Developers',
    headline: 'Prefill parameters and field IDs',
    sub: 'Open a form with answers filled in, including locked and hidden fields',
    lang: 'en',
  },
  '/developers/signing-requests': {
    kicker: 'Developers',
    headline: 'Send a filled-in document for signature',
    visual: {
      code: '{\n  "id": 2,\n  "status": "in_progress",\n  "form_slug": "service-agreement",\n  "email": "client@example.com",\n  \u2026\n}',
      alt: 'the start of the 201 Created response: its ID, signing status, form slug and email',
    },
    lang: 'en',
  },
  '/developers/webhooks': {
    kicker: 'Developers',
    headline: 'Formy webhooks: payload and signature',
    visual: {
      code: 'X-Formy-Signature: t=<unix>,v1=<hmac>\n\n{\n  "form_id": 1,\n  "form_title": "Service agreement",\n  "form_slug": "service-agreement",\n  \u2026\n}',
      alt: 'the X-Formy-Signature header over the start of a webhook body: the form ID, title and slug',
    },
    lang: 'en',
  },
}
