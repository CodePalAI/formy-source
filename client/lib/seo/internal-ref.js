import { creditedSignupRef } from '../auth/signup-ref.js'
import {
  LEGACY_MARKETING_REDIRECTS,
  NOINDEXED_MARKETING_PATHS,
  NOINDEXED_TEMPLATE_PATHS,
  PRUNED_TEMPLATE_INDUSTRY_PATHS,
  PRUNED_TEMPLATE_TYPE_PATHS,
  RETIRED_MARKETING_PATHS,
  normalizePath,
  pathIsIndexableMarketingRoute,
} from './indexability-contract.js'

// The redirect table lives in indexability-contract.js so the sitemap/noindex
// contract can derive from it without a circular import. Re-exported here
// because this module is the established import site for it.
export { LEGACY_MARKETING_REDIRECTS }

const INTERNAL_REF_PATTERN = /^[a-z0-9_-]{1,120}$/i

const TEMPLATE_PATH_PREFIX = '/templates/'

const CONSOLIDATED_TEMPLATE_SLUG_MAP = Object.freeze(Object.fromEntries(
  Object.entries(LEGACY_MARKETING_REDIRECTS)
    .filter(([source, destination]) => source.startsWith(TEMPLATE_PATH_PREFIX)
      && destination.startsWith(TEMPLATE_PATH_PREFIX))
    .map(([source, destination]) => [
      source.slice(TEMPLATE_PATH_PREFIX.length),
      destination.slice(TEMPLATE_PATH_PREFIX.length),
    ]),
))

export const CONSOLIDATED_TEMPLATE_SLUGS = Object.freeze(Object.keys(CONSOLIDATED_TEMPLATE_SLUG_MAP))

export const isConsolidatedTemplateSlug = (slug) => {
  return typeof slug === 'string' && Object.hasOwn(CONSOLIDATED_TEMPLATE_SLUG_MAP, slug)
}

// The slug `/templates/<slug>` actually serves. Every consolidated slug is a
// permanent redirect source, so linking one costs a 301 hop and lands Google
// on "Page with redirect" instead of the page we want crawled. Resolving is
// iterative only to stay correct if a future entry ever points at another
// consolidated slug; the contract is otherwise single-hop.
export const canonicalTemplateSlug = (slug) => {
  let resolved = slug
  for (let hop = 0; hop < CONSOLIDATED_TEMPLATE_SLUGS.length && isConsolidatedTemplateSlug(resolved); hop += 1) {
    resolved = CONSOLIDATED_TEMPLATE_SLUG_MAP[resolved]
  }

  return resolved
}

// A retired template's page answers 410 (RETIRED_MARKETING_PAGES), even while
// the API still serves its record.
const RETIRED_TEMPLATE_SLUGS = Object.freeze(RETIRED_MARKETING_PATHS
  .filter((path) => path.startsWith(TEMPLATE_PATH_PREFIX))
  .map((path) => path.slice(TEMPLATE_PATH_PREFIX.length)))

export const isRetiredTemplateSlug = (slug) => {
  return typeof slug === 'string' && RETIRED_TEMPLATE_SLUGS.includes(slug)
}

// Catalog listings (gallery, industry hubs, type hubs, related cards) must not
// surface a consolidated template: its destination is already in the same list,
// so the extra card is a duplicate that only spends crawl budget on a redirect.
// Nor a retired one, whose card would lead to a page that is gone.
export const withoutConsolidatedTemplates = (templates) => {
  return Array.isArray(templates)
    ? templates.filter((template) => !isConsolidatedTemplateSlug(template?.slug)
      && !isRetiredTemplateSlug(template?.slug))
    : templates
}

export const normalizeInternalNavigationRef = (value) => {
  const candidate = Array.isArray(value) ? value[0] : value
  if (typeof candidate !== 'string') return null

  const normalized = candidate.trim()
  return INTERNAL_REF_PATTERN.test(normalized) ? normalized : null
}

export const resolveInternalNavigationRef = ({ queryRef, historyState } = {}) => {
  return normalizeInternalNavigationRef(queryRef)
    || normalizeInternalNavigationRef(historyState?.ref)
}

// A noindexed template or marketing page keeps the 301 that strips a ref or a
// trailing slash from its URL, as it had while indexable.
const pathIsMarketingContentRoute = (path) => {
  return pathIsIndexableMarketingRoute(path)
    || PRUNED_TEMPLATE_TYPE_PATHS.includes(path)
    || PRUNED_TEMPLATE_INDUSTRY_PATHS.includes(path)
    || NOINDEXED_TEMPLATE_PATHS.includes(path)
    || NOINDEXED_MARKETING_PATHS.includes(path)
    || Object.hasOwn(LEGACY_MARKETING_REDIRECTS, path)
}

export const canonicalMarketingLocation = (requestUrl) => {
  const url = requestUrl instanceof URL
    ? new URL(requestUrl.toString())
    : new URL(String(requestUrl || ''), 'https://formy.invalid')

  if (url.pathname.startsWith('//')) return null
  const normalizedPath = normalizePath(url.pathname)
  if (!pathIsMarketingContentRoute(normalizedPath)) return null

  const destinationPath = LEGACY_MARKETING_REDIRECTS[normalizedPath] || normalizedPath
  const redirectsLegacyPath = destinationPath !== url.pathname
  const removesRef = url.searchParams.has('ref')
  if (!redirectsLegacyPath && !removesRef) return null

  // A partner or referral link's credit survives the redirect in the fragment,
  // which search engines ignore and the server never sees; the client moves it
  // into tab storage and clears it (lib/auth/credited-ref.js).
  const refs = removesRef ? url.searchParams.getAll('ref') : []
  const credited = refs.length === 1 ? creditedSignupRef(refs[0]) : null
  if (removesRef) url.searchParams.delete('ref')
  const hash = url.hash || (credited ? `#ref=${credited}` : '')
  return `${destinationPath}${url.search}${hash}`
}
