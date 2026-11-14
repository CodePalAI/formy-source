/**
 * The integration setup guides published under /integrations.
 *
 * Every guide is a Hebrew article written in this repo: a body component in
 * `components/pages/integrations/` and its heading and SEO copy in
 * `data/integrations/meta.he.js`. Nothing is fetched to render it, so there is
 * no upstream that can take it down or change what it says.
 *
 * The hub itself is not built from this list: /integrations is a directory of
 * every way a form connects (`data/integrations/directory.js`), and each card
 * links the guide that sets it up. `test/unit/integrations-directory.test.ts`
 * fails when a published guide has no card or "not available" entry linking
 * it, so a guide can't drop out of the hub.
 *
 * Adding a guide takes five entries: one here, a body in
 * `pages/integrations/[slug].vue` with its source files in
 * `INTEGRATION_GUIDE_SOURCES` (`lib/seo/indexability-contract.js`, which dates
 * it in the sitemap), metadata in `meta.he.js`, a slug in
 * `PUBLISHED_INTEGRATION_SLUGS`, and the card that links it.
 * `test/unit/integration-catalog.test.ts` fails when they disagree.
 *
 * A guide can ship `unlisted` first (meta.he.js): it has its body and
 * metadata and renders at its URL with `noindex, follow`, but it is not in
 * this list or in `PUBLISHED_INTEGRATION_SLUGS`, so it gets no card link and
 * no sitemap entry. Listing it means dropping `unlisted`, adding its entry
 * here and its slug to `PUBLISHED_INTEGRATION_SLUGS`. The monday.com guide
 * went live that way.
 */
export const INTEGRATION_CATALOG = [
  { slug: 'how-to-send-an-email-submission-confirmation-to-form-respondents' },
  { slug: 'how-to-enable-slack-notifications-on-your-form' },
  { slug: 'how-to-enable-discord-notifications-for-your-form' },
  { slug: 'how-to-trigger-a-webhook-on-a-new-form-submission' },
  { slug: 'how-to-connect-your-form-with-zapier' },
  { slug: 'how-to-integrate-google-sheets-with-your-form' },
  { slug: 'how-to-receive-form-submissions-in-telegram' },
  { slug: 'how-to-add-a-payment-field-and-start-accepting-payments-with-stripe' },
  { slug: 'how-to-connect-your-form-with-make' },
  { slug: 'how-to-connect-your-form-with-monday' },
]

/**
 * Route param → catalogue key. Tolerates the array form a catch-all route
 * hands over, surrounding slashes and letter case, so `/integrations/Foo/`
 * and `/integrations/foo` resolve to the same guide.
 */
export function normalizeIntegrationSlug(value) {
  const raw = Array.isArray(value) ? value[0] : value
  if (raw === null || raw === undefined) return ''

  return String(raw).trim().replace(/^\/+|\/+$/g, '').toLowerCase()
}
