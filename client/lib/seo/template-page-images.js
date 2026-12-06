// What a template page's images show, reduced to a hash (docs/seo/images/README.md).
//
// The phone figure and the share card of /templates/<slug> are screenshots of
// the template's own form. They stay true only while the form they show is the
// form the page renders, so the page compares two hashes before it shows them:
//
// - `templateRenderHash(form)` hashes what the first screen of the form is made
//   of: its look and its first fields. The renderer records it from the live
//   page it captures; the page computes it from the form it is about to render
//   and hides both images when the two differ, so an edited form (here or in
//   the API) never sits next to a picture of its old self.
// - `templateContentInputs(entry)` is the same idea for CI, which has only the
//   repository: the template's content file. `npm run seo:images:check` warns
//   when it no longer matches what the images were rendered from, since the
//   page already hides the images that show another form, and fails only when
//   the branch under test made it so (scripts/seo/page-images/branch-stale.mjs).
//
// The template cards show the phone figure too, as a thumbnail, and never
// render the form. The server builds each template's form the way its page
// does and compares the same render hash (lib/templates/template-thumb-forms.js).
// The image sitemap takes the same answer, and lists a template page's figures
// by templatePageShowsFigure() below (lib/seo/image-sitemap.js).
import { isPageBodyFigure, stableHash } from './page-images.js'

/** How many fields can show on the first screen of a phone: a safe upper bound. */
export const TEMPLATE_IMAGE_FIELDS = 8

// The form settings that change how its first screen looks.
export const TEMPLATE_IMAGE_SETTINGS = Object.freeze([
  'title',
  'description',
  'hide_title',
  'submit_button_text',
  'layout_rtl',
  'language',
  'color',
  'theme',
  'dark_mode',
  'font_family',
  'size',
  'border_radius',
  'uppercase_labels',
  'presentation_style',
  'width',
  'transparent_background',
  'logo_picture',
  'cover_picture',
  'no_branding',
  'settings',
])

export function templateRenderInputs(structure) {
  if (!structure || typeof structure !== 'object' || !Array.isArray(structure.properties)) return null
  const settings = {}
  for (const key of TEMPLATE_IMAGE_SETTINGS) {
    if (structure[key] !== undefined && structure[key] !== null) settings[key] = structure[key]
  }
  // A field's id says nothing about how it looks.
  const fields = structure.properties.slice(0, TEMPLATE_IMAGE_FIELDS).map(property => (
    property && typeof property === 'object'
      ? Object.fromEntries(Object.entries(property).filter(([key]) => key !== 'id'))
      : property
  ))
  return { settings, fields }
}

/** The hash of the form's first screen, or null for a template without fields. */
export function templateRenderHash(structure) {
  const inputs = templateRenderInputs(structure)
  return inputs ? stableHash(inputs) : null
}

/** The id of a template page's own figure: its form's first screen on a phone. */
export const TEMPLATE_FIGURE_ID = 'phone'

/**
 * Whether a template page shows a figure of its record
 * (composables/useTemplatePageImages.js): its phone figure, and a capture
 * inside its text, only while the page renders the form they picture
 * (`fresh`); a diagram inside its text pictures the page's words, and shows
 * either way. The image sitemap lists a template page's figures by the same
 * rule (templateFormFigureKeys in lib/seo/image-sitemap.js).
 */
export function templatePageShowsFigure(figure, fresh) {
  if (!isPageBodyFigure(figure)) return fresh === true && figure?.id === TEMPLATE_FIGURE_ID
  return fresh === true || figure.kind !== 'capture'
}

/**
 * The hash of everything in a template's content file that its images show:
 * the Hebrew name, and the first screen of each structure the file holds (the
 * Hebrew overlay, the local fallback and an owned template's own record).
 * Changing what it hashes, here or in templateRenderInputs, makes every
 * template page's images stale with no content file changed, and the check
 * works out a branch's base with this code too
 * (scripts/seo/page-images/branch-stale.mjs), so it only warns: settle them in
 * the same branch (docs/seo/images/README.md, "Stale images made by a branch").
 */
export function templateContentInputs(entry) {
  if (!entry || typeof entry !== 'object') return null
  return stableHash({
    name: entry.he?.name ?? entry.template?.name ?? entry.fallback?.name ?? null,
    he: templateRenderInputs(entry.he?.structure),
    fallback: templateRenderInputs(entry.fallback?.structure),
    owned: templateRenderInputs(entry.template?.structure),
  })
}

/**
 * The hash of every form a template's content file holds, whole: each field
 * and setting of the Hebrew overlay, the local fallback and an owned
 * template's own record. A capture of the form filled in, or of what it sends
 * (a figure inside the template page's text), can show any field, so it is
 * stale when any of them changes.
 */
export function templateFormInputs(entry) {
  if (!entry || typeof entry !== 'object') return null
  const whole = structure => (structure && typeof structure === 'object' ? structure : null)
  return stableHash({
    he: whole(entry.he?.structure),
    fallback: whole(entry.fallback?.structure),
    owned: whole(entry.template?.structure),
  })
}
