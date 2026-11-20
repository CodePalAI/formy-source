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

let source = null

const statusOf = error => error?.response?.status ?? error?.statusCode ?? error?.status

function fetchApi(path, query) {
  const config = useRuntimeConfig()
  const apiBase = String(config.privateApiBase || config.public?.apiBase || '').trim().replace(/\/+$/, '')
  if (!apiBase) return Promise.reject(new Error('no API base'))
  const headers = { accept: 'application/json' }
  if (config.apiSecret) headers['x-api-secret'] = config.apiSecret
  const endpoint = new URL(`${apiBase}${path}`, config.public?.appUrl || 'http://localhost')
  return $fetch(endpoint.toString(), { headers, query, timeout: 5000, retry: 1 })
}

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
