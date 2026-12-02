// The form a template card's thumbnail pictures, as the template's page builds
// it (docs/seo/images/README.md, "Template thumbnails").
//
// A template card shows the phone figure of the template's page as its
// thumbnail (lib/templates/template-thumbs.js), and only while the page itself
// would show that figure: while the hash of the first screen of the form the
// page renders (templateRenderHash(), lib/seo/template-page-images.js) still
// equals the hash recorded at capture (the page record's inputs.page). A card
// renders no form, so the server builds the page's form for it, by the page's
// own code (resolveTemplateDetail()), from the API's record of the template
// and what the build keeps of its content file:
//
// - templateThumbForm() keeps what the first screen needs of the content file,
//   at build time (scripts/seo/page-images/stale.mjs). A Formy-owned template
//   is its content file alone, so its form is settled there and then.
// - templateThumbFormHash() builds the first screen from that and the API's
//   record, on the server (server/routes/_templates/thumbs.get.js).
import { TEMPLATE_IMAGE_FIELDS, TEMPLATE_IMAGE_SETTINGS, templateRenderHash } from '../seo/template-page-images.js'
import { isFormyOwned } from './formy-owned.js'
import { resolveTemplateDetail, templatePageTransform } from './template-detail.js'

// What a template's local record says about how its page treats the
// template: whose it is (template-localization.js, isLocallyAuthoredTemplate),
// whether it is Formy's own, and whether it is listed. The API's record says
// it instead wherever it has the key.
const RECORD_FLAGS = Object.freeze(['slug', 'creator_id', 'from_prod', 'origin', 'provenance', 'publicly_listed'])

const isPlainObject = value => value !== null && typeof value === 'object' && !Array.isArray(value)

const pageFormHash = (slug, record, content) => templateRenderHash(
  resolveTemplateDetail(slug, record, content, { transform: templatePageTransform })?.structure,
)

// The Hebrew overlay's structure as far as the first screen goes: the
// settings it gives (a null too, which clears the API's), and its fields up
// to the last that can reach the first screen. Each field it gives makes
// one, and an empty one may take the API's field at its position, so the
// fields keep their positions.
function firstScreenOverlay(structure) {
  const kept = {}
  for (const key of TEMPLATE_IMAGE_SETTINGS) {
    if (Object.hasOwn(structure, key)) kept[key] = structure[key]
  }
  if (Array.isArray(structure.properties)) {
    let given = 0
    const last = structure.properties.findIndex(field => field && ++given === TEMPLATE_IMAGE_FIELDS)
    kept.properties = last === -1 ? structure.properties : structure.properties.slice(0, last + 1)
  }
  return kept
}

function firstScreenHe(he) {
  if (!he) return null
  if (!he.structure) return {}
  return { structure: isPlainObject(he.structure) ? firstScreenOverlay(he.structure) : he.structure }
}

function recordFlags(fallback) {
  const flags = {}
  for (const key of RECORD_FLAGS) {
    if (Object.hasOwn(fallback, key)) flags[key] = fallback[key]
  }
  return flags
}

/**
 * What the server needs of a template's content file (`{ he, fallback }`, as
 * template-content-registry.js loads it, or null) to build the form its page
 * renders:
 *
 * - `{ fixed }` for a Formy-owned template: the hash of its first screen.
 * - `{ he, base, standIn, noRecord }` otherwise: the Hebrew overlay, as far as
 *   the first screen goes; what the local record says about how the page
 *   treats the template (RECORD_FLAGS); whether the local record has fields to
 *   stand in for an API record without any; and the first screen's hash when
 *   the API has no record, so the page renders the local one alone (null
 *   when there is none, so the page has nothing to render).
 */
export function templateThumbForm(slug, content) {
  const fallback = content?.fallback || null
  if (isFormyOwned(fallback)) return { fixed: pageFormHash(slug, null, content) }
  return {
    he: firstScreenHe(content?.he || null),
    base: fallback && recordFlags(fallback),
    standIn: Boolean(fallback?.structure),
    noRecord: fallback ? pageFormHash(slug, null, content) : null,
  }
}

/**
 * The hash of the first screen of the form the template's page renders, from
 * the API's record of the template (null when the API has none) and its
 * templateThumbForm(). An answer that is not a record of this template counts
 * as none, as it does on the page (fetchTemplateDetail in
 * composables/query/useTemplates.js). Null when the page renders none, or
 * when it fills in an API record without fields from the local record, whose
 * fields the build does not keep.
 */
export function templateThumbFormHash(slug, record, form) {
  if (!isPlainObject(form)) return null
  if (Object.hasOwn(form, 'fixed')) return form.fixed
  if (!isPlainObject(record) || record.slug !== slug) return form.noRecord ?? null
  const properties = record.structure?.properties
  if (form.standIn && !(Array.isArray(properties) && properties.length > 0)) return null
  return pageFormHash(slug, record, { he: form.he, fallback: form.base })
}
