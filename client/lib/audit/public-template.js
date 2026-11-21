import { normalizeTemplateRef, normalizeTemplateSlug } from '../auth/template-intent.js'

export const TEMPLATE_SELECTION_CONTRACT = 'public-template-selection-v1'

const COMPARISONS = new Set([
  'google-forms', 'jotform', 'typeform', 'microsoft-forms', 'surveymonkey', 'wix', 'tally',
  'gravity-forms', 'powerdoc', 'adobe-sign', 'comsign', 'tofsy', 'easy2sign', '2sign',
  'iforms', 'isign', 'signflow', 'docusign', 'docusign-alternatives-israel',
])

function sourceSurface(path) {
  if (typeof path !== 'string') return null
  if (path === '/templates') return { path, family: 'template_library' }
  if (path === '/welcome') return { path, family: 'welcome' }
  if (path === '/compare') return { path, family: 'comparison' }
  if (path.startsWith('/compare/') && COMPARISONS.has(path.slice('/compare/'.length))) {
    return { path: '/compare/[comparison]', family: 'comparison' }
  }
  if (path.startsWith('/templates/') && normalizeTemplateSlug(path.slice('/templates/'.length))) {
    return { path: '/templates/[template]', family: 'template_detail_visibility_unknown' }
  }
  return null
}

function payloadFor(source, slug, ref) {
  return {
    url: source.path, path: source.path,
    properties: {
      template_contract: TEMPLATE_SELECTION_CONTRACT,
      source_family: source.family,
      template_slug: slug,
      ...(ref ? { ref } : {}),
    },
  }
}

export function templateSelectionPayload(path, href, baseUrl) {
  const source = sourceSurface(path)
  if (!source) return null
  let destination
  let origin
  try {
    destination = new URL(href, baseUrl)
    origin = new URL(baseUrl).origin
  } catch (error) {
    if (error instanceof TypeError) return null
    throw error
  }
  if (destination.origin !== origin || destination.username || destination.password
    || !['/register', '/login', '/forms/create'].includes(destination.pathname)) return null
  const single = key => destination.searchParams.getAll(key).length === 1 ? destination.searchParams.get(key) : null
  const slug = normalizeTemplateSlug(single('template'))
  return slug ? payloadFor(source, slug, normalizeTemplateRef(single('ref'))) : null
}

export function normalizeTemplateSelection(payload, currentPath) {
  const source = sourceSurface(currentPath)
  const properties = payload?.properties
  const slug = normalizeTemplateSlug(properties?.template_slug)
  if (!source || !slug || properties.template_contract !== TEMPLATE_SELECTION_CONTRACT
    || properties.source_family !== source.family || payload.url !== source.path || payload.path !== source.path) return null
  return payloadFor(source, slug, normalizeTemplateRef(properties.ref))
}

export function isTemplateSelectionActorAllowed({ user = null, token = null, impersonating = false } = {}) {
  return !impersonating && !(user?.admin || user?.moderator || user?.template_editor || user?.is_blocked)
    && (!token || Boolean(user?.id))
}

export function listenForTemplateSelections({ document, location, allowed, emit }) {
  const selected = (event) => {
    if (event.defaultPrevented || !allowed()
      || (event.type === 'click' ? event.button !== 0 : event.button !== 1)) return
    const anchor = event.target?.closest?.('a[href]')
    if (!anchor || anchor.hasAttribute('download') || anchor.hasAttribute('disabled')
      || anchor.getAttribute('aria-disabled') === 'true' || anchor.closest('[inert]')) return
    const current = location()
    const payload = templateSelectionPayload(current.pathname, anchor.getAttribute('href'), current.href)
    if (payload) emit('template.selected', payload)
  }
  // Capture before NuxtLink prevents the default browser navigation.
  const options = { capture: true }
  document.addEventListener('click', selected, options)
  document.addEventListener('auxclick', selected, options)
  return () => {
    document.removeEventListener('click', selected, options)
    document.removeEventListener('auxclick', selected, options)
  }
}
