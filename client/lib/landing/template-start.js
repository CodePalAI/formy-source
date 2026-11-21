import { homeTemplateRef, normalizeTemplateSlug } from '../auth/template-intent.js'

const HOME_TEMPLATE_SURFACES = ['start', 'templates']

/**
 * Where a homepage template CTA sends someone, with the per-template ref that
 * tells signups from the starter grid and the shelf apart.
 *
 * Guests go through sign-up (or login, where a self-hosted instance has no
 * public registration) carrying `ref` and `template`; the existing template
 * intent survives auth and `/welcome` and opens that template in the editor.
 * A signed-in visitor goes straight to the editor with the same query.
 *
 * @param {string} slug a public template slug
 * @param {{ surface: 'start'|'templates', signedIn?: boolean, selfHosted?: boolean }} options
 * @returns {{ name: string, query: { ref: string, template: string } } | null}
 */
export function templateStartTarget(slug, { surface, signedIn = false, selfHosted = false } = {}) {
  const template = normalizeTemplateSlug(slug)
  if (!template || !HOME_TEMPLATE_SURFACES.includes(surface)) return null
  // A slug too long for a 96-character ref still opens its template; it is
  // attributed to the surface as a whole instead of being cut mid-name.
  const ref = homeTemplateRef(surface, template) ?? `home_${surface}_other`
  if (signedIn) return { name: 'forms-create', query: { template, ref } }
  return { name: selfHosted ? 'login' : 'register', query: { ref, template } }
}
