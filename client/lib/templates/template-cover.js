import { DEFAULT_TEMPLATE_MEDIA_BASE_URL, templateMediaUrl } from './template-media.js'

// A template's cover: the Formy-made still described by
// data/templates/covers/<slug>.json and published beside the tutorial media
// as <slug>-cover.<version>.{avif,webp,jpg} (data/templates/README.md, "The
// cover"). Its 1280 JPG is the template's image_url, an owned template's
// included ("Owned templates").
//
// Names and URLs only, so Node, the app and the API derive the same ones.
// Reading the file is the runtime's part: readTemplateCover() in Node
// (template-content-files.mjs) and loadTemplateCover() in the app
// (template-content-registry.js) for an owned template's record; a template
// page reads it through template-page-registry.js (checked by
// template-page-validation.js), and a card finds its version in
// template-cover-index.js. scripts/template-videos/build-cover.mjs encodes the
// files TEMPLATE_COVER_VARIANTS lists and writes the data file.

export const TEMPLATE_COVER_SCHEMA = 1

// What an owned template shows while it has no cover: Formy's own neutral
// preview, never a stock or upstream image.
export const TEMPLATE_COVER_FALLBACK_IMAGE_URL = '/img/social-preview.jpg'

const COVER_VERSION = /^[0-9a-f]{8}$/

// Enough of a cover to name its files. The cover validator checks the rest.
export function isTemplateCover(cover, slug) {
  return cover?.schema === TEMPLATE_COVER_SCHEMA
    && cover.slug === slug
    && typeof cover.version === 'string'
    && COVER_VERSION.test(cover.version)
}

/**
 * The image_url of the template `slug` given its parsed cover file (or null):
 * the cover's 1280 JPG, resolved like every template media file so the base
 * URL stays configuration; the neutral fallback when there is no usable cover.
 */
export function coverImageUrl(slug, cover, { baseUrl = DEFAULT_TEMPLATE_MEDIA_BASE_URL, cdnURL = '' } = {}) {
  if (!isTemplateCover(cover, slug)) return TEMPLATE_COVER_FALLBACK_IMAGE_URL
  return templateMediaUrl(`${slug}-cover.${cover.version}.jpg`, { baseUrl, cdnURL }) ?? TEMPLATE_COVER_FALLBACK_IMAGE_URL
}

export const isTemplateCoverVersion = value => typeof value === 'string' && COVER_VERSION.test(value)

const COVER_SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const namesCover = (slug, version) => typeof slug === 'string' && COVER_SLUG.test(slug) && isTemplateCoverVersion(version)

// The seven files, in the order their bytes are hashed into the version and
// listed in the data file's `bytes`. Budgets are in bytes (KB = 1000 bytes):
// build-cover.mjs lowers the quality until a file fits, and a file that still
// does not is a warning, except og:image past `limit`, which WhatsApp drops
// from its link previews.
export const TEMPLATE_COVER_VARIANTS = Object.freeze([
  Object.freeze({ key: 'avif', name: 'cover', format: 'avif', width: 1280, height: 720, budget: 100_000 }),
  Object.freeze({ key: 'webp', name: 'cover', format: 'webp', width: 1280, height: 720, budget: 150_000 }),
  Object.freeze({ key: 'jpg', name: 'cover', format: 'jpg', width: 1280, height: 720, budget: 220_000 }),
  Object.freeze({ key: 'avif640', name: 'cover-640', format: 'avif', width: 640, height: 360, budget: 35_000 }),
  Object.freeze({ key: 'webp640', name: 'cover-640', format: 'webp', width: 640, height: 360, budget: 50_000 }),
  Object.freeze({ key: 'jpg640', name: 'cover-640', format: 'jpg', width: 640, height: 360, budget: 80_000 }),
  Object.freeze({ key: 'og', name: 'og', format: 'jpg', width: 1200, height: 630, budget: 250_000, limit: 300_000 }),
])

export const TEMPLATE_COVER_KEYS = Object.freeze(TEMPLATE_COVER_VARIANTS.map(variant => variant.key))

const variantOf = key => TEMPLATE_COVER_VARIANTS.find(variant => variant.key === key)

// { avif: '<slug>-cover.<version>.avif', ..., og: '<slug>-og.<version>.jpg' }
export function templateCoverBasenames(slug, version) {
  return Object.fromEntries(TEMPLATE_COVER_VARIANTS.map(variant => [
    variant.key,
    `${slug}-${variant.name}.${version}.${variant.format}`,
  ]))
}

// The width the cover is drawn at, as each `<picture>` tells the browser
// (`sizes`). Object-cover draws the 16:9 cover at the height of its box:
// - the hero: a 24rem box (narrower on a phone, by its gutters), 4:3 from md
//   up, where the cover is drawn a third wider than the box;
// - a 4:3 card (SingleTemplate): the cover is drawn 4/3 of the card's width;
// - the gallery's 2.2:1 featured banner: the card's width.
// Only two widths exist, so these steer the choice between 640w and 1280w.
export const TEMPLATE_COVER_HERO_SIZES = '(min-width: 768px) 32rem, (min-width: 416px) 24rem, calc(100vw - 2rem)'
export const TEMPLATE_COVER_CARD_SIZES = '(min-width: 1024px) 26rem, (min-width: 640px) 66vw, 133vw'
export const TEMPLATE_COVER_BANNER_SIZES = '(min-width: 640px) 22rem, 100vw'

/**
 * What a card or the hero binds for the cover `version` of `slug`: AVIF, then
 * WebP, each at 640w and 1280w, and the JPG for every other browser; `config`
 * is templateMediaConfig(useRuntimeConfig()) and `sizes` one of the sizes
 * above. `preload` is the hero's <head> preload: the AVIF candidates with the
 * same sizes, so the browser preloads exactly the file the <picture> then
 * picks (a browser without AVIF skips a preload of that type). Null when there
 * is no cover to show, so the caller keeps its catalog image.
 */
export function templateCoverPicture(slug, version, config = {}, { sizes = TEMPLATE_COVER_CARD_SIZES } = {}) {
  if (!namesCover(slug, version)) return null
  const names = templateCoverBasenames(slug, version)
  const url = key => templateMediaUrl(names[key], config)
  // The seven names share the slug: one that does not resolve means none do.
  if (!url('jpg')) return null
  const srcset = (small, large) => `${url(small)} 640w, ${url(large)} 1280w`
  const { width, height } = variantOf('jpg')
  const avif = srcset('avif640', 'avif')
  return {
    sources: [
      { type: 'image/avif', srcset: avif, sizes },
      { type: 'image/webp', srcset: srcset('webp640', 'webp'), sizes },
    ],
    src: url('jpg'),
    srcset: srcset('jpg640', 'jpg'),
    sizes,
    width,
    height,
    preload: { href: url('avif'), imagesrcset: avif, imagesizes: sizes, type: 'image/avif' },
  }
}

/**
 * The cover's og:image: the 1200×630 centre crop, the size WhatsApp, Facebook
 * and LinkedIn draw a link preview at. A public-folder URL stays relative, as
 * the page's meta tags make every image URL absolute.
 */
export function templateCoverOgImage(slug, version, config = {}) {
  if (!namesCover(slug, version)) return null
  const url = templateMediaUrl(templateCoverBasenames(slug, version).og, config)
  if (!url) return null
  const { width, height } = variantOf('og')
  return { url, width, height, type: 'image/jpeg' }
}

// The size of the image image_url names (the 1280 JPG), for structured data.
export const TEMPLATE_COVER_IMAGE_SIZE = Object.freeze({ width: variantOf('jpg').width, height: variantOf('jpg').height })

/**
 * `template` with its cover as its image: image_url becomes the cover's 1280
 * JPG, so every reader of the template's image (the per-template structured
 * data, the share card's fallback) shows the cover. `cover` is what the page
 * registry read from the data file ({ slug, version, alt }), or null, which
 * leaves the template as it is.
 */
export function applyTemplateCover(template, cover, config = {}) {
  if (!template || !cover || !namesCover(cover.slug, cover.version)) return template
  const url = templateMediaUrl(templateCoverBasenames(cover.slug, cover.version).jpg, config)
  return url ? { ...template, image_url: url } : template
}
