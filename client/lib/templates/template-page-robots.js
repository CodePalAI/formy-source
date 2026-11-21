import { isNoindexedTemplateSlug } from '../seo/indexability-contract.js'

/**
 * The robots directive of a template page. A page with nothing to index asks
 * to be left out, links and all: a template that does not exist (the page
 * answers 404) or one that is not publicly listed. A template the audit took
 * out of the index (NOINDEXED_TEMPLATES in lib/seo/indexability-contract.js)
 * stays live for its readers, and its links stay followed. A template that
 * could not be loaded is not missing: the page answers 503 with Retry-After,
 * and a noindex there would tell a crawler that came during an API outage to
 * drop a live page.
 *
 * `slug` is the slug of the page's URL; it defaults to the template's own.
 */
export function templatePageRobots({ template, unavailable, slug = template?.slug }) {
  if (unavailable) {
    return null
  }
  if (!template || template.publicly_listed === false) {
    return 'noindex, nofollow'
  }
  return isNoindexedTemplateSlug(slug) ? 'noindex, follow' : null
}

/**
 * The robots directive the browser keeps for a template page while its own
 * copy of the template may still be loading.
 *
 * The server decided the directive from the API's answer, and the page was
 * served with it. The browser revisits that only once the template has
 * settled. While it is still loading the server's answer stands, so a crawler
 * whose renderer fetched the template slowly, or not at all, cannot turn a
 * live template into a noindex page: Google indexes the head its renderer
 * ends up with. A page reached by a client-side navigation has no server
 * answer and waits with none.
 */
export function settledTemplatePageRobots({ pending, serverRobots = null, template, unavailable, slug = template?.slug }) {
  return pending ? serverRobots : templatePageRobots({ template, unavailable, slug })
}
