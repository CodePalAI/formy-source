/**
 * A public form's own web app manifest, linked from `/forms/<slug>` only.
 *
 * `/_manifest/` sits beside the other first-party Nitro routes (`/_font-proxy`,
 * `/_e`) and outside every path the ingress hands to Laravel (`/api`, `/open`,
 * `/forms/assets`, ...), and it cannot shadow a `/forms/<slug>/...` page. The
 * rest of the site keeps `/site.webmanifest` unchanged.
 *
 * The form comes from the same public endpoint the page renders, without the
 * visitor's cookies or form password (a browser fetches manifests without
 * credentials): a draft or missing form is a 404 here exactly as it is there,
 * and a password-protected form shows only the title its lock screen already
 * shows. Built by `lib/forms/form-manifest.js`, which also validates `start`.
 */
import { getQuery, getRequestHeader, getRouterParam, setResponseHeader, setResponseStatus } from 'h3'
import {
  buildManifestFromSource,
  formManifestSource,
  isValidFormSlug,
  parseManifestIconSize,
} from '~/lib/forms/form-manifest.js'
import { isProductionIndexHost, normalizeIndexHost, NON_PRODUCTION_INDEX_HOSTS } from '~/lib/seo/indexability-contract.js'

// A browser asks for the manifest on page views, not once per install; a
// short-lived copy of the form keeps that off the API for busy forms.
const FOUND_TTL_MS = 60_000
const MISSING_TTL_MS = 30_000
const CACHE_LIMIT = 500
const cache = new Map()

const NOT_FOUND = Symbol('not-found')

function remember(key, value) {
  cache.delete(key)
  cache.set(key, { value, at: Date.now() })
  while (cache.size > CACHE_LIMIT) cache.delete(cache.keys().next().value)
}

function recall(key) {
  const entry = cache.get(key)
  if (!entry) return undefined
  const ttl = entry.value === NOT_FOUND ? MISSING_TTL_MS : FOUND_TTL_MS
  if (Date.now() - entry.at > ttl) {
    cache.delete(key)
    return undefined
  }
  return entry.value
}

/**
 * The custom domain the request came in on, mirroring `customDomainUsed()` in
 * lib/utils.js so the API scopes the lookup to that domain's workspace the way
 * it does for the page. Loopback and Formy's own hosts are not custom domains.
 */
function requestCustomDomain(event, appUrl) {
  const host = normalizeIndexHost(getRequestHeader(event, 'x-forwarded-host') || getRequestHeader(event, 'host'))
  const appHost = normalizeIndexHost(appUrl)
  if (!host || !appHost || host === appHost) return null
  if (NON_PRODUCTION_INDEX_HOSTS.includes(host) || host.includes('localhost')) return null
  if (isProductionIndexHost(host) && isProductionIndexHost(appHost)) return null
  return host
}

function loadPublicForm(event, slug) {
  const config = useRuntimeConfig(event)
  const apiBase = String(config.privateApiBase || config.public?.apiBase || '').trim().replace(/\/+$/, '')
  const appUrl = config.public?.appUrl || ''
  const customDomain = requestCustomDomain(event, appUrl)
  const cacheKey = `${customDomain || ''}|${slug}`

  const cached = recall(cacheKey)
  if (cached !== undefined) return Promise.resolve(cached)

  const headers = { accept: 'application/json' }
  if (config.apiSecret) headers['x-api-secret'] = config.apiSecret
  if (customDomain) headers['x-custom-domain'] = customDomain

  const endpoint = new URL(`${apiBase}/forms/${encodeURIComponent(slug)}`, appUrl || 'http://localhost')

  return $fetch(endpoint.toString(), { headers, timeout: 5000, retry: 1 })
    .then((form) => {
      const value = form && typeof form === 'object' && !Array.isArray(form) && form.title !== undefined
        ? formManifestSource(form)
        : NOT_FOUND
      remember(cacheKey, value)
      return value
    })
    .catch((error) => {
      const status = error?.response?.status ?? error?.statusCode
      // 404 is a missing or draft form; 420 is a form outside this custom
      // domain. Both are "no such form here", not an outage.
      if (status === 404 || status === 420) {
        remember(cacheKey, NOT_FOUND)
        return NOT_FOUND
      }
      throw error
    })
}

function respondNotFound(event) {
  setResponseStatus(event, 404, 'Not Found')
  setResponseHeader(event, 'Cache-Control', 'no-store')
  setResponseHeader(event, 'Content-Type', 'application/json; charset=utf-8')
  return JSON.stringify({ error: 'form_not_found' })
}

export default defineEventHandler((event) => {
  setResponseHeader(event, 'X-Robots-Tag', 'noindex, nofollow')
  const slug = getRouterParam(event, 'slug', { decode: true })
  if (!isValidFormSlug(slug)) return respondNotFound(event)

  return loadPublicForm(event, slug)
    .then((source) => {
      if (source === NOT_FOUND) return respondNotFound(event)

      const query = getQuery(event)
      const manifest = buildManifestFromSource(source, {
        slug,
        start: typeof query.start === 'string' ? query.start : null,
        iconSize: parseManifestIconSize(query.icon),
      })

      setResponseHeader(event, 'Content-Type', 'application/manifest+json; charset=utf-8')
      // Short, so a renamed form reaches installed icons the next time the
      // browser checks; long enough that a page view rarely refetches it.
      setResponseHeader(event, 'Cache-Control', 'public, max-age=300')
      return JSON.stringify(manifest)
    })
    .catch((error) => {
      console.error(`[form-manifest] could not load form [${slug}]`, error?.message || error)
      setResponseStatus(event, 503, 'Service Unavailable')
      setResponseHeader(event, 'Cache-Control', 'no-store')
      setResponseHeader(event, 'Retry-After', '30')
      setResponseHeader(event, 'Content-Type', 'application/json; charset=utf-8')
      return JSON.stringify({ error: 'form_unavailable' })
    })
})
