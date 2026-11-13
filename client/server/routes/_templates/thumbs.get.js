/**
 * The thumbnails the template cards may show (lib/templates/template-thumbs.js):
 * for each template whose page would show its phone figure, the figure's size
 * and files. The catalog, its hubs and the related templates of every
 * template page ask for them (composables/useTemplateThumbs.js).
 *
 * The figures come from the build (TEMPLATE_THUMBS, generated from
 * data/seo/page-images/), and so does what the build knows of each template's
 * form (#template-thumb-forms, scripts/seo/page-images/stale-module.mjs). The
 * rest of each form is the API's record of the template, as its page gets it:
 * from the public catalog, cached in memory per server and refreshed in the
 * background, as /_templates/cards does, or on its own for a template the
 * catalog leaves out. Only a hash per template is kept. Until the API has
 * been read, only Formy's own templates, whose form the build settles, can
 * show theirs, and the answer is not cached.
 */
import { setResponseHeader } from 'h3'
import forms from '#template-thumb-forms'
import { TEMPLATE_THUMBS } from '~/data/seo/page-images.generated.js'
import { templateThumbFormHash } from '~/lib/templates/template-thumb-forms.js'
import { createTemplateFormHashes, freshTemplateThumbs } from '~/lib/templates/template-thumbs.js'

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

function templateFormHashes() {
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

export default defineEventHandler((event) => {
  setResponseHeader(event, 'X-Robots-Tag', 'noindex, nofollow')
  setResponseHeader(event, 'Cache-Control', 'public, max-age=300')
  // A build that could not tell the forms shows no thumbnails.
  if (forms === null || typeof forms !== 'object') return { thumbs: {}, complete: true }
  return templateFormHashes().hashes().then(({ hashes, complete }) => {
    // An answer from an API that has not been read must not stick.
    if (!complete) setResponseHeader(event, 'Cache-Control', 'no-store')
    return { thumbs: freshTemplateThumbs(TEMPLATE_THUMBS, { forms, hashes }), complete }
  })
})
