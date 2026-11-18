/**
 * @fileoverview The images a template's page shows inside its description:
 * the <img> elements of the description's HTML that have an alt text, in
 * order. The page renders the description as it is
 * (pages/templates/[slug].vue, `safeTemplateDescription`), so each loads its
 * `src` from the page's own origin.
 *
 * sitemap.js lists them with the template's entry (SITEMAP_ORIGIN_IMAGES),
 * only where the repository decides the description the page shows: an owned
 * template's content file, or another template's page override or Hebrew
 * content, which the page shows over the API's record of it.
 */

import { isFormyOwned } from './formy-owned.js'
import { resolveTemplateDetail, templatePageTransform } from './template-detail.js'
import { isLocallyAuthoredTemplate } from './template-localization.js'
import { applyTemplatePageOverride } from './template-page-override.js'

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: '\'', '#39': '\'' }

const decode = (value) => value.replace(/&(amp|lt|gt|quot|apos|#39);/g, (_, name) => ENTITIES[name])

function attribute(tag, name) {
  const match = tag.match(new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`, 'i'))
  return match ? decode(match[1] ?? match[2] ?? match[3] ?? '').trim() : null
}

/**
 * The content images in a piece of HTML: { src, alt } for each <img> with a
 * source and a non-empty alt text, in order, each source once. An image with
 * alt="" is decoration and is left out.
 */
export function htmlContentImages(html) {
  if (typeof html !== 'string' || !html) return []
  const seen = new Set()
  const images = []
  for (const [tag] of html.matchAll(/<img\b[^>]*>/gi)) {
    const src = attribute(tag, 'src')
    const alt = attribute(tag, 'alt')
    if (!src || !alt || seen.has(src)) continue
    seen.add(src)
    images.push({ src, alt })
  }
  return images
}

/**
 * Whether the repository decides the description a template's page shows.
 * An owned template is its content file alone. Any other template's page
 * merges the API's record over its local one (`fallback`), then shows the
 * description of its page override, or else of its Hebrew content
 * (localizeTemplate). Only a template with neither, or an author's own
 * template without a page override, shows the API's own description.
 */
export function templateDescriptionIsLocal(content, override = null) {
  if (isFormyOwned(content?.fallback)) return true
  if (override?.description !== undefined) return true
  return content?.he?.description !== undefined && !isLocallyAuthoredTemplate(content?.fallback)
}

/**
 * The files a template's page shows in its description, as the page resolves
 * the template (resolveTemplateDetail with templatePageTransform) and applies
 * its page override. `content` is templateContentEntry()'s `{ he, fallback }`,
 * and `override` the template's page override. The API's record is taken to
 * list the template as its local record does, as the sitemap's entry for the
 * page itself does. Empty for an unlisted template, which the sitemap does not
 * list, and for a description that only the API knows.
 */
export function templateDescriptionImages(slug, content, override = null) {
  if (!templateDescriptionIsLocal(content, override)) return []
  const template = resolveTemplateDetail(slug, null, content, { transform: templatePageTransform })
  if (!template || template.publicly_listed === false) return []
  return htmlContentImages(applyTemplatePageOverride(template, override)?.description).map((image) => image.src)
}
