/**
 * The hash of each template's form as its page builds it from the API, for
 * /_templates/thumbs (lib/templates/template-thumbs.js,
 * createTemplateFormHashes): one source per server, which
 * server/plugins/template-thumbs-warm.js starts reading at boot so the first
 * pages a new server renders already have every thumbnail. Null when the build
 * could not tell the forms.
 */
import forms from '#template-thumb-forms'
import { templateThumbFormHash } from '~/lib/templates/template-thumb-forms.js'
import { createTemplateFormHashes } from '~/lib/templates/template-thumbs.js'

// Each request to the API gives up after API_TIMEOUT_MS and is tried
// API_RETRY more times.
const API_TIMEOUT_MS = 5000
const API_RETRY = 1

let source = null

const statusOf = error => error?.response?.status ?? error?.statusCode ?? error?.status

function fetchApi(path, query) {
  const config = useRuntimeConfig()
  const apiBase = String(config.privateApiBase || config.public?.apiBase || '').trim().replace(/\/+$/, '')
  if (!apiBase) return Promise.reject(new Error('no API base'))
  const headers = { accept: 'application/json' }
  if (config.apiSecret) headers['x-api-secret'] = config.apiSecret
  const endpoint = new URL(`${apiBase}${path}`, config.public?.appUrl || 'http://localhost')
  return $fetch(endpoint.toString(), { headers, query, timeout: API_TIMEOUT_MS, retry: API_RETRY })
}

/**
 * How long the image sitemap waits for a first read of the API, where a page
 * waits 2 s: a fixed cap, just above one read of the catalog with its retry
 * (5 s and 5 s), so 12 s. The whole read, the catalog and then each template
 * it leaves out four at a time, has no fixed bound.
 */
export const SITEMAP_WAIT_MS = API_TIMEOUT_MS * (API_RETRY + 1) + 2_000

export function templateFormHashes() {
  if (forms === null || typeof forms !== 'object') return null
  if (source) return source
  source = createTemplateFormHashes({
    slugs: Object.keys(forms).filter(slug => !Object.hasOwn(forms[slug], 'fixed')),
    hash: (slug, record) => templateThumbFormHash(slug, record, forms[slug]),
    // The whole records, not the summary: the hash needs each structure.
    fetchCatalog: () => fetchApi('/templates', { public_only: true }),
    // As the template's page asks for it: the API has no record of it when
    // it answers 404.
    fetchTemplate: slug => fetchApi(`/templates/${encodeURIComponent(slug)}`)
      .catch(error => (statusOf(error) === 404 ? null : Promise.reject(error))),
    onError: (error) => {
      console.error('[template-thumbs] API unavailable', error?.message || error)
    },
  })
  return source
}

/**
 * The hashes as the image sitemap asks for them (server/plugins/sitemap-images.js),
 * since the sitemap is cached as it is built: a first read of the API is
 * waited for up to SITEMAP_WAIT_MS rather than 2 s. Hashes already read answer
 * at once, as they do for a page. Null when the build could not tell the forms.
 */
export function sitemapTemplateFormHashes() {
  const hashes = templateFormHashes()
  return hashes ? hashes.hashes({ waitMs: SITEMAP_WAIT_MS }) : null
}
