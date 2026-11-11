import { OG_CARD_DIR, OG_CARD_IDS } from './og-card-definitions.js'
import { OG_CARD_ASSET_HASHES } from './og-card-assets.generated.js'

export { OG_CARDS, OG_CARD_DIR, OG_CARD_IDS, OG_CARD_WIDTH, OG_CARD_HEIGHT } from './og-card-definitions.js'

const knownCardIds = new Set(OG_CARD_IDS)

/**
 * Origin-relative, byte-addressed JPG path; unknown ids still return null.
 * Legacy JPGs remain available, but new metadata must not reuse their immutable
 * cache entries. Regenerate the committed hashes with npm run seo:og:fingerprint.
 */
export function ogCardPath(id) {
  if (!knownCardIds.has(id)) return null
  const hash = OG_CARD_ASSET_HASHES[id]
  if (typeof hash !== 'string' || !/^[a-f0-9]{64}$/.test(hash)) {
    throw new Error(`Missing or invalid OG asset hash for ${id}; run npm run seo:og:fingerprint`)
  }
  return `${OG_CARD_DIR}/${id}.${hash}.jpg`
}

// Map a /templates/<slug> government-form page to its branded card id. Only the
// gov-form templates that have a dedicated card are listed; any other template
// keeps its own preview image as the share image.
export const GOV_FORM_OG_CARD_BY_SLUG = {
  'form-101': 'form-101',
  'form-116': 'form-116',
  'form-119': 'form-119',
  'form-1345': 'form-1345',
  'form-1346': 'form-1346',
  'form-250': 'form-250',
  'form-5329': 'form-5329',
}

/** Resolve the branded card path for a template slug, or null when none. */
export const ogCardForTemplateSlug = (slug) => {
  const id = GOV_FORM_OG_CARD_BY_SLUG[slug]
  return id ? ogCardPath(id) : null
}
