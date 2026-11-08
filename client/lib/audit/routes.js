export const AUTHORING_CONTRACT = 'authoring-v1'
export const IGNORED_PREFIXES = ['/forms/', '/admin/audit']

// Mirror AuthoringRoutePolicy; the shared audit-authoring-routes fixture tests
// both runtimes. New children need review, not an automatic prefix exception.
export const AUTHORING_ROUTES = Object.freeze({
  'forms-create': '/forms/create',
  'forms-create-guest': '/forms/create/guest',
  'forms-slug-edit': '/forms/[form]/edit',
  'forms-slug-show': '/forms/[form]/show',
  'forms-slug-show-submissions': '/forms/[form]/show/submissions',
  'forms-slug-show-summary': '/forms/[form]/show/summary',
  'forms-slug-show-stats': '/forms/[form]/show/stats',
  'forms-slug-show-share': '/forms/[form]/show/share',
  'forms-slug-show-integrations': '/forms/[form]/show/integrations',
})

export function isFormAuthoringRoute(routeName) {
  return Object.hasOwn(AUTHORING_ROUTES, String(routeName || ''))
}

export function authoringPath(path, routeName) {
  if (!isFormAuthoringRoute(routeName)) return null
  const template = AUTHORING_ROUTES[routeName]
  const parts = String(path || '').split('/')
  const expected = template.split('/')
  if (parts.length !== expected.length) return null
  const matches = expected.every((part, index) => part === '[form]'
    ? /^[^/?#\\]+$/.test(parts[index]) && !/^(?:\.|\.\.)$|%(?:2f|5c|2e)/i.test(parts[index])
    : part === parts[index])
  return matches ? template : null
}

/** Also used for referrers: a previous excluded page must not leak its URL. */
export function isFormUrl(input) {
  const raw = String(input || '')
  if (!raw) return false
  if (raw.includes('\\')) return true
  try {
    const path = decodeURIComponent(new URL(raw, 'https://audit.invalid').pathname)
    return /^\/+forms(?:\/|$)/i.test(path)
  } catch {
    // An unparseable referrer is not useful enough to risk retaining it.
    return true
  }
}

export function isIgnoredView(path, routeName) {
  if (String(path || '').startsWith('/admin/audit')) return true
  if (authoringPath(path, routeName)) return false
  return isFormUrl(path) || String(routeName || '').startsWith('forms-')
}

// useForms keeps this key helper local. Isolate the coupling here rather than
// adding another useQuery observer/fetch or reading mutable preview content.
export function authoringQueryKey(slug) {
  return ['forms', 'private', 'slug', slug]
}

export function authoringFormId(route, queryState) {
  if (queryState?.status !== 'success' || queryState.fetchStatus !== 'idle' || queryState.isInvalidated) return null
  const form = queryState.data
  if (!form || form.slug !== route.params?.slug) return null
  return Number.isSafeInteger(form.id) && form.id > 0 ? form.id : null
}

export function authoringPayload(path, routeName, targetId, phase = 'enter') {
  const canonical = authoringPath(path, routeName)
  if (!canonical || !['enter', 'exit'].includes(phase)) return null
  if (canonical.includes('[form]') && (!Number.isSafeInteger(targetId) || targetId < 1)) return null
  return {
    url: canonical,
    path: canonical,
    targetId: canonical.includes('[form]') ? targetId : null,
    properties: { route: routeName, phase, audit_contract: AUTHORING_CONTRACT },
  }
}
