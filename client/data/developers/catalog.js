/**
 * @fileoverview The developer docs at /developers (SEO + GEO plan item #32):
 * one entry per page, in the order the hub lists them.
 *
 * The docs are English (they are reference material for developers, who read
 * technical documentation in English), served with lang="en" dir="ltr"; the
 * hub opens with a short Hebrew introduction. Role split, binding for every
 * page (docs/seo/briefs/developers/_batch-2026-10-17.md):
 *   - /features/* says what a capability does for a business and who it suits
 *     (/features/webhooks for buyers, /features/ai-assistants for connecting
 *     an assistant as a user, /features/prefilled-links for personal links);
 *   - /integrations/* is a no-code setup guide;
 *   - /developers/* is the technical reference: endpoints, payloads, headers,
 *     abilities, limits and errors, each checked against the code.
 *
 * An entry holds what the hub, the sitemap and the head of the page need. The
 * page's body is its own module, data/developers/pages/<slug>.js, loaded only
 * by the page. The XML sitemap dates /developers/<slug> by the newer of this
 * entry's text and that file's history (client/scripts/generate-sitemap-lastmod.mjs).
 *
 * `provenance` (the line after `slug`) is the page-provenance record
 * (docs/seo/page-brief-and-definition-of-done.md, "Page provenance"): the
 * capability ids the page's claims depend on and the day they were checked
 * against production and the code. It is left out of the text the entry is
 * dated by, so re-checking a page never moves its lastmod. `updatedAt` is the
 * visible "Updated" date: change it only when the page's content changes.
 *
 * Content is written with AI assistance and authored and approved for
 * publication by Tomer Gal (CTO) under his standing approval of 2026-10-16
 * (docs/seo/decision-log/2026-10-16-tomer-authorship-standing-approval.md).
 */

import { STANDING_APPROVAL } from '../editorial/standing-approval.js'

export const DEVELOPERS_PATH = '/developers'
export const DEVELOPERS_HUB_NAME = 'Developer docs'
export const DEVELOPERS_HUB_NAME_HE = 'תיעוד למפתחים'

/** First published, and the day the hub's own text was last checked against production. */
export const DEVELOPERS_PUBLISHED_AT = '2026-10-17'
export const DEVELOPERS_VERIFIED_AT = '2026-10-17'

/** The capabilities the hub's own text depends on (its record in data/seo/page-provenance.js adds every page's). */
export const DEVELOPERS_HUB_CAPABILITIES = Object.freeze(['api-tokens', 'webhook', 'embed-form', 'url-prefill', 'signing-request-api', 'connect-ai-assistants'])

/** The entry for a slug, or null. */
export function getDeveloperDoc(slug) {
  return typeof slug === 'string' ? developerDocs.find((doc) => doc.slug === slug) ?? null : null
}

export function developerDocPath(slug) {
  return `${DEVELOPERS_PATH}/${slug}`
}

/** The page's signup ref, `developers_<slug>` with the slug's hyphens as underscores. */
export function developerDocRef(slug) {
  return `developers_${slug.replaceAll('-', '_')}`
}

/** Every capability the docs depend on, for the hub's provenance record. */
export function developerDocsCapabilities() {
  return [...new Set([...DEVELOPERS_HUB_CAPABILITIES, ...developerDocs.flatMap((doc) => doc.provenance.capabilities)])]
}

// The entries come last: the sitemap's lastmod generator dates each page by
// the text from its `slug` to the next one, so nothing may follow them.
export const developerDocs = Object.freeze([
  {
    slug: 'api',
    provenance: { capabilities: ['api-tokens', 'webhook', 'responses-export', 'team-members'], lastVerified: '2026-10-17', author: 'tomer-gal', approvedBy: STANDING_APPROVAL.approval },
    breadcrumb: 'REST API',
    sitemapLabel: 'REST API: טוקנים, הרשאות, נקודות קצה ושגיאות',
    eyebrow: 'Reference',
    title: 'Formy REST API: tokens, abilities, endpoints and errors',
    metaTitle: 'REST API reference: tokens, abilities and errors | Formy',
    metaDescription: 'The Formy REST API: personal access tokens, the exact routes each ability opens, workspaces, forms and webhooks by code, errors and rate limits. On every plan.',
    summary: 'Authenticate with a personal access token, see exactly which routes each ability opens, and manage workspaces, forms and webhooks by code.',
    publishedAt: '2026-10-17',
    updatedAt: '2026-11-20',
  },
  {
    slug: 'webhooks',
    provenance: { capabilities: ['webhook', 'submission-attribution', 'response-pdf', 'file-upload', 'editable-submissions', 'tracking-consent', 'custom-domain'], lastVerified: '2026-10-17', author: 'tomer-gal', approvedBy: STANDING_APPROVAL.approval },
    breadcrumb: 'Webhooks',
    sitemapLabel: 'Webhooks: התוכן שנשלח, החתימה והניסיונות החוזרים',
    eyebrow: 'Reference',
    title: 'Formy webhooks: payload, X-Formy-Signature and retries',
    metaTitle: 'Webhooks: payload, X-Formy-Signature and retries | Formy',
    metaDescription: 'What a Formy webhook sends: events, headers, the JSON payload with campaign attribution, how to verify X-Formy-Signature, and the 8-attempt retry schedule.',
    summary: 'The events, headers and JSON payload of each delivery, how to verify X-Formy-Signature, and what Formy does when your server is down.',
    publishedAt: '2026-10-17',
    updatedAt: '2026-11-21',
  },
  {
    slug: 'automation',
    provenance: { capabilities: ['make', 'automation-platforms', 'webhook', 'field-id'], lastVerified: '2026-10-17', author: 'tomer-gal', approvedBy: STANDING_APPROVAL.approval },
    breadcrumb: 'Automation endpoints',
    sitemapLabel: 'נקודות קצה לאוטומציה: Make, n8n וסקריפטים',
    eyebrow: 'Reference',
    title: 'Automation endpoints for Make, n8n and HTTP clients',
    metaTitle: 'Automation endpoints for Make, n8n and scripts | Formy',
    metaDescription: 'The /external endpoints for Make, n8n and scripts: validate a token, list workspaces, forms and field IDs, and subscribe a Make webhook with a mapping sample.',
    summary: 'Validate a token, list workspaces, forms and field IDs, and subscribe a Make webhook with a sample delivery for field mapping.',
    publishedAt: '2026-10-17',
    updatedAt: '2026-11-20',
  },
  {
    slug: 'signing-requests',
    provenance: { capabilities: ['signing-request-api', 'signing-flow', 'signed-documents-meter', 'signing-reminders-and-returns', 'url-prefill'], lastVerified: '2026-10-17', author: 'tomer-gal', approvedBy: STANDING_APPROVAL.approval },
    breadcrumb: 'Signing requests',
    sitemapLabel: 'שליחת מסמך ממולא לחתימה דרך ה-API',
    eyebrow: 'Reference',
    title: 'Send a filled-in document for signature by API',
    metaTitle: 'Signing request API: send a filled-in document | Formy',
    metaDescription: 'One POST and Formy sends a document, already filled in with your values, to one person for signature. Request, response, routing rules, quotas and errors.',
    summary: 'One POST sends a document that already carries your values to one person for signature, metered like a document sent from the product.',
    publishedAt: '2026-10-17',
    updatedAt: '2026-11-15',
  },
  {
    slug: 'embed',
    provenance: { capabilities: ['embed-form', 'submission-attribution', 'tracking-consent', 'barcode-scanner'], lastVerified: '2026-10-17', author: 'tomer-gal', approvedBy: STANDING_APPROVAL.approval },
    breadcrumb: 'Embed SDK',
    sitemapLabel: 'הטמעת טופס עם ה-SDK: אירועים ופקודות',
    eyebrow: 'Reference',
    title: 'Embed a Formy form with the JavaScript SDK',
    metaTitle: 'Embed SDK: events, setField and the handshake | Formy',
    metaDescription: 'Embed a Formy form and control it from your page: the ready, submit and submitError events, setField and other methods, and what an embed cannot do.',
    summary: 'The embed snippet, the SDK\'s events and methods, how the handshake locks messages to your origin, and what an embedded form cannot do.',
    publishedAt: '2026-10-17',
    updatedAt: '2026-10-17',
  },
  {
    slug: 'prefill',
    provenance: { capabilities: ['url-prefill', 'field-id', 'read-only-prefill', 'hidden-fields-and-ids', 'submission-attribution', 'respondent-autosave'], lastVerified: '2026-10-17', author: 'tomer-gal', approvedBy: STANDING_APPROVAL.approval },
    breadcrumb: 'Prefill and field IDs',
    sitemapLabel: 'פרמטרים למילוי מראש ומזהי שדות',
    eyebrow: 'Reference',
    title: 'Prefill parameters and field IDs',
    metaTitle: 'Prefill URL parameters and field IDs | Formy',
    metaDescription: 'Open a Formy form with answers filled in: where to find field IDs, the URL value format for each field type, locked and hidden fields, and which value wins.',
    summary: 'Where to find a field\'s ID, the URL value format for each field type, locked and hidden fields, and which values win when several sources disagree.',
    publishedAt: '2026-10-17',
    updatedAt: '2026-10-17',
  },
  {
    slug: 'mcp',
    provenance: { capabilities: ['connect-ai-assistants'], lastVerified: '2026-10-17', author: 'tomer-gal', approvedBy: STANDING_APPROVAL.approval },
    breadcrumb: 'MCP server',
    sitemapLabel: 'שרת ה-MCP: התחברות OAuth, הרשאות וכלים',
    eyebrow: 'Reference',
    title: 'Formy MCP server: endpoint, OAuth, scopes and tools',
    metaTitle: 'MCP server reference: OAuth, scopes and tools | Formy',
    metaDescription: 'The Formy MCP server at formy.co.il/mcp: transport, OAuth discovery, client registration and CIMD, the 17 scopes, the read and draft tools, and the limits.',
    summary: 'The endpoint and its transport, OAuth discovery, which clients can register, the scopes, the read and draft tools, what waits for approval, and the limits.',
    publishedAt: '2026-10-17',
    updatedAt: '2026-11-12',
  },
])
