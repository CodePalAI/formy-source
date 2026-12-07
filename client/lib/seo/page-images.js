/**
 * @fileoverview Formy's own images of a page: the share card a page sends as
 * og:image, and the figures it shows in its content (docs/seo/images/README.md).
 *
 * Every indexable page gets a card of its own: a 1200×630 JPEG that shows the
 * page's real subject, made by `npm run seo:images:render` and served from
 * /img/og/<family>/. A page whose reader is helped by a picture also gets
 * figures: a real capture of the product (a template's form on a phone, a
 * step of a how-to) or a simple original diagram, served from
 * /img/figures/<family>/ as WebP at two widths, with AVIF beside it where
 * it is clearly smaller (scripts/seo/page-images/encode.mjs). A blog post's cover
 * is a figure too: its card, at three widths, with no caption.
 *
 * One JSON file per page holds both: data/seo/page-images/<key>/record.json,
 * where the key is the page's path without its first slash, and '/' is index
 * (PAGE_IMAGE_RECORD_FILE below). The card reaches the page's head through a
 * server-only map (data/seo/page-images.generated.js, server/plugins/page-cards.js),
 * so no page has to load anything for its card; a page with figures loads its
 * own file (composables/usePageImages.js).
 *
 * Files under /img are cached as immutable for a year, so every file name
 * carries a hash of its bytes, and a changed image is a new file.
 *
 * Google's rules this module keeps (https://developers.google.com/search/docs/appearance/google-images):
 *   - a figure is an image element with its own descriptive alt text, width and
 *     height, and a caption next to it;
 *   - structured data describes a figure with the URL the page shows, never an
 *     image the page does not show (the card is og:image only);
 *   - the image sitemap lists the same URL.
 *
 * Plain ESM with no imports, so build scripts and server code can read it too.
 */

export const PAGE_IMAGE_SCHEMA = 1

export const PAGE_CARD_SIZE = Object.freeze({ width: 1200, height: 630 })
export const PAGE_CARD_TYPE = 'image/jpeg'
export const PAGE_CARD_ROOT = '/img/og'
export const PAGE_FIGURE_ROOT = '/img/figures'

/**
 * The directories under /img/og and /img/figures that hold page images: one per
 * page family. The OG card checker (scripts/seo/fingerprint-og-cards.mjs)
 * leaves these to `seo:images:check`.
 */
export const PAGE_IMAGE_FAMILIES = Object.freeze([
  'about',
  'accessibility-statement',
  'authors',
  'blog',
  'changelog',
  'compare',
  'developers',
  'editorial-policy',
  'features',
  'guides',
  'help',
  'hebrew-form-builder',
  'home',
  'integrations',
  'partners',
  'pricing',
  'privacy-policy',
  'refund-policy',
  'security-policy',
  'sitemap',
  'solutions',
  'templates',
  'terms-conditions',
  'tools',
  'videos',
])

/**
 * The figure a page shows its card in, at the top of a blog post and as its
 * thumbnail in the blog's list. It repeats the card, so it has no caption.
 */
export const PAGE_COVER_FIGURE_ID = 'cover'

/**
 * The picture beside the title of a page that offers templates (a solution
 * page, the government forms hub): the real phone captures of its templates on
 * Formy's light ground, 4:3, with no words of its own
 * (scripts/seo/page-images/hero.mjs). It is the page's largest image above
 * the fold, so it loads eagerly.
 */
export const PAGE_HERO_FIGURE_ID = 'hero'
export const PAGE_HERO_SIZE = Object.freeze({ width: 1200, height: 900 })

/**
 * The kinds of figure a blog post or a template page may show inside its
 * text, each under the section whose heading its record names (`section`;
 * docs/seo/images/README.md, "Figures inside blog posts" and "Figures inside
 * template pages"): a template's own phone figure, shown as it is from the
 * template's files ('phone', in a post only: a template page shows its own
 * already); a diagram drawn from an HTML file in the repository ('diagram');
 * or a capture of the product made on a local app stack ('capture'). Their
 * ids are kebab-case words, never the cover's, the hero's or a template
 * page's own phone figure's.
 */
export const PAGE_BODY_FIGURE_KINDS = Object.freeze(['phone', 'diagram', 'capture'])
// How each kind is made (PAGE_IMAGE_SOURCE_TYPES): a phone or a capture is a
// screen captured from the product, a diagram is coded in HTML and CSS.
export const PAGE_BODY_FIGURE_SOURCE_TYPES = Object.freeze({ phone: 'screenCapture', diagram: 'digitalCreation', capture: 'screenCapture' })
const BODY_FIGURE_ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const BLOG_POST_PATH = /^\/blog\/[a-z0-9]+(?:-[a-z0-9]+)*$/
const TEMPLATE_PAGE_PATH = /^\/templates\/[a-z0-9]+(?:-[a-z0-9]+)*$/
// The id of a template page's own figure: its form's first screen on a phone.
const TEMPLATE_PHONE_ID = 'phone'

/** Whether a figure sits inside the text of its page (a blog post's or a template page's in-body figure). */
export const isPageBodyFigure = figure => typeof figure?.section === 'string'

/**
 * How runtimeConfig.public.pageImagesStale names one in-body figure to hide:
 * `<path>#<id>`. A bare path hides the page's other figures (its cover).
 */
export const pageBodyFigureStaleKey = (path, id) => `${normalizePageImagePath(path)}#${id}`

/**
 * How each image was made, as IPTC and schema.org name it
 * (https://cv.iptc.org/newscodes/digitalsourcetype/). Nothing here is
 * generated by AI: a figure is a capture of the running product, a card puts a
 * capture or the page's own words on Formy's background, and a diagram is
 * drawn. AI-made media keep their own codes in lib/seo/ai-media.js.
 */
export const PAGE_IMAGE_SOURCE_TYPES = Object.freeze({
  screenCapture: Object.freeze({
    iptc: 'http://cv.iptc.org/newscodes/digitalsourcetype/screenCapture',
    schema: 'https://schema.org/ScreenCaptureDigitalSource',
  }),
  composite: Object.freeze({
    iptc: 'http://cv.iptc.org/newscodes/digitalsourcetype/composite',
    schema: 'https://schema.org/CompositeDigitalSource',
  }),
  digitalCreation: Object.freeze({
    iptc: 'http://cv.iptc.org/newscodes/digitalsourcetype/digitalCreation',
    schema: 'https://schema.org/DigitalArtDigitalSource',
  }),
})

/** Who made the images, in their files and in the page's structured data. */
export const PAGE_IMAGE_CREDIT = Object.freeze({
  creator: 'Formy',
  creditText: 'Formy',
  copyrightNotice: '© Formy מבית CodePal',
})

export const PAGE_FIGURE_TYPES = Object.freeze({
  avif: 'image/avif',
  webp: 'image/webp',
})

const HASH_PATTERN = '[0-9a-f]{12}'
const SLUG_PATTERN = '[a-z0-9]+(?:-[a-z0-9]+)*'

/** A page's path as the image files key it: no query, no hash, no trailing slash. */
export function normalizePageImagePath(path) {
  const raw = String(path || '/').split(/[?#]/)[0].trim()
  if (!raw || raw === '/') return '/'
  const withSlash = raw.startsWith('/') ? raw : `/${raw}`
  return withSlash.replace(/\/+$/, '') || '/'
}

/** A page's key: its path without the leading '/', and 'index' for '/'. */
export function pageImageKey(path) {
  const normalized = normalizePageImagePath(path)
  return normalized === '/' ? 'index' : normalized.slice(1)
}

export function pageImagePathFromKey(key) {
  const value = String(key || '').replace(/\.json$/, '')
  return value === 'index' ? '/' : `/${value}`
}

// Every page's record has this one file name, in a directory named after the
// page's key: data/seo/page-images/<key>/record.json. Each record is a lazy
// chunk (lib/seo/page-image-registry.js), and Rollup names a chunk after its
// file, so a record named after a long slug made a server file
// dist/server/_nuxt/<slug>-<hash>.js.map.json longer than 100 bytes. Nuxt's
// build cache hands the Vue build to the isolated Nitro phase in a ustar
// archive whose names stop at 100 bytes (scripts/build-stage.mjs), so that file
// did not survive the handoff, and the deploy of 2026-11-08 failed on it.
export const PAGE_IMAGE_RECORD_FILE = 'record.json'

/** A page's record, relative to data/seo/page-images. */
export function pageImageRecordFile(path) {
  return `${pageImageKey(path)}/${PAGE_IMAGE_RECORD_FILE}`
}

/** The key of a record file relative to data/seo/page-images, or null when it is not a record. */
export function pageImageKeyFromRecordFile(file) {
  const value = String(file || '').split('\\').join('/')
  const suffix = `/${PAGE_IMAGE_RECORD_FILE}`
  return value.endsWith(suffix) && value.length > suffix.length ? value.slice(0, -suffix.length) : null
}

/** The family directory of a page: its first path segment, or 'home'. */
export function pageImageFamily(path) {
  const normalized = normalizePageImagePath(path)
  return normalized === '/' ? 'home' : normalized.split('/')[1]
}

/**
 * The file name stem of a page's images: its path without the family, with
 * '/' as '--' and '_' as '-'. A family's own hub (/templates) is 'index'.
 */
export function pageImageStem(path) {
  const normalized = normalizePageImagePath(path)
  const rest = normalized.split('/').slice(2).join('--').replace(/_/g, '-')
  return rest || 'index'
}

export function pageCardFileName(path, hash) {
  return `${PAGE_CARD_ROOT}/${pageImageFamily(path)}/${pageImageStem(path)}.${hash}.jpg`
}

export function pageFigureFileName(path, figureId, width, hash, format) {
  return `${PAGE_FIGURE_ROOT}/${pageImageFamily(path)}/${pageImageStem(path)}-${figureId}-${width}.${hash}.${format}`
}

const CARD_FILE = new RegExp(`^${PAGE_CARD_ROOT}/(${SLUG_PATTERN})/(${SLUG_PATTERN}(?:--${SLUG_PATTERN})*)\\.(${HASH_PATTERN})\\.jpg$`)
// A figure id is one word, so the name splits one way: <stem>-<figure>-<width>.
const FIGURE_ID_PATTERN = '[a-z0-9]+'
const FIGURE_FILE = new RegExp(`^${PAGE_FIGURE_ROOT}/(${SLUG_PATTERN})/(${SLUG_PATTERN}(?:--${SLUG_PATTERN})*)-(${FIGURE_ID_PATTERN})-(\\d+)\\.(${HASH_PATTERN})\\.(avif|webp)$`)

export function parsePageCardFileName(src) {
  const match = CARD_FILE.exec(String(src || ''))
  return match ? { family: match[1], stem: match[2], hash: match[3] } : null
}

export function parsePageFigureFileName(src) {
  const match = FIGURE_FILE.exec(String(src || ''))
  return match
    ? { family: match[1], stem: match[2], figureId: match[3], width: Number(match[4]), hash: match[5], format: match[6] }
    : null
}

/** JSON with sorted keys, so the same value always hashes the same. */
export function stableStringify(value) {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort()
      .filter(key => value[key] !== undefined)
      .map(key => `${JSON.stringify(key)}:${stableStringify(value[key])}`)
      .join(',')}}`
  }
  return JSON.stringify(value ?? null)
}

// cyrb53 (public domain), run twice with different seeds: a fast hash that
// gives the same answer in Node and in the browser. Not for security: it only
// tells whether the inputs of an image changed.
function cyrb53(text, seed) {
  let h1 = 0xdeadbeef ^ seed
  let h2 = 0x41c6ce57 ^ seed
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index)
    h1 = Math.imul(h1 ^ code, 2654435761)
    h2 = Math.imul(h2 ^ code, 1597334677)
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  return (2097151 & h2) * 4294967296 + (h1 >>> 0)
}

/** A 12-hex-digit hash of any JSON value. */
export function stableHash(value) {
  const text = typeof value === 'string' ? value : stableStringify(value)
  return `${cyrb53(text, 1).toString(16).padStart(14, '0').slice(-6)}${cyrb53(text, 2).toString(16).padStart(14, '0').slice(-6)}`
}

/**
 * The share card of a page, as the head needs it: a root-relative src, its
 * size, type and alt text.
 */
export function pageCardMeta(card) {
  if (!card?.src || !parsePageCardFileName(card.src) || !card.alt) return null
  return {
    src: card.src,
    width: card.width || PAGE_CARD_SIZE.width,
    height: card.height || PAGE_CARD_SIZE.height,
    type: PAGE_CARD_TYPE,
    alt: card.alt,
  }
}

/**
 * The lookup the server plugin hands each request: the card of a path, or
 * null. `cards` is the generated map, path → [src, alt].
 */
export function createPageCardLookup(cards = {}) {
  return (path) => {
    const entry = cards[normalizePageImagePath(path)]
    if (!Array.isArray(entry)) return null
    return pageCardMeta({ src: entry[0], alt: entry[1] })
  }
}

const byWidth = (a, b) => a.width - b.width

/**
 * The picture element of a figure: an AVIF source and a WebP image, each with every
 * width the figure was made at. `assetUrl` turns a public path into the URL
 * the page loads it from (usePublicAssetUrl).
 */
export function pageFigurePicture(figure, { assetUrl = path => path, sizes } = {}) {
  const files = Array.isArray(figure?.files) ? figure.files : []
  const srcset = type => files
    .filter(file => file.type === type)
    .sort(byWidth)
    .map(file => `${assetUrl(file.src)} ${file.width}w`)
    .join(', ')
  const webp = files.filter(file => file.type === PAGE_FIGURE_TYPES.webp).sort(byWidth)
  const largest = webp[webp.length - 1]
  if (!largest) return null
  const avifSrcset = srcset(PAGE_FIGURE_TYPES.avif)
  return {
    sources: avifSrcset ? [{ type: PAGE_FIGURE_TYPES.avif, srcset: avifSrcset, sizes: sizes || figure.sizes }] : [],
    src: assetUrl(largest.src),
    srcset: srcset(PAGE_FIGURE_TYPES.webp),
    sizes: sizes || figure.sizes,
    width: figure.width,
    height: figure.height,
    alt: figure.alt,
  }
}

/**
 * The <head> preload of a figure's picture (pageFigurePicture) with the same
 * `sizes`: its AVIF candidates where it has them, so the browser preloads the
 * file the picture then picks, and `type` makes a browser without AVIF skip
 * the preload rather than fetch a file it will not use; its WebP ones
 * otherwise. `media` keeps it to the screens that show the picture.
 */
export function pageFigurePreload(figure, { assetUrl = path => path, sizes, media } = {}) {
  // No WebP, no picture (pageFigurePicture), so nothing to preload.
  if (!pageFigurePrimaryFile(figure)) return null
  const files = Array.isArray(figure?.files) ? figure.files : []
  const ofType = type => files.filter(file => file.type === type).sort(byWidth)
  const avif = ofType(PAGE_FIGURE_TYPES.avif)
  const chosen = avif.length ? avif : ofType(PAGE_FIGURE_TYPES.webp)
  if (!chosen.length) return null
  return {
    rel: 'preload',
    as: 'image',
    href: assetUrl(chosen[chosen.length - 1].src),
    imagesrcset: chosen.map(file => `${assetUrl(file.src)} ${file.width}w`).join(', '),
    imagesizes: sizes || figure.sizes,
    type: avif.length ? PAGE_FIGURE_TYPES.avif : PAGE_FIGURE_TYPES.webp,
    ...(media ? { media } : {}),
    fetchpriority: 'high',
  }
}

/**
 * A page's image data as the page shows it: without the figures the build
 * found older than the page (`stale`, runtimeConfig.public.pageImagesStale;
 * scripts/seo/page-images/stale.mjs). A listed path hides the page's cover
 * and figures; a listed `<path>#<id>` (pageBodyFigureStaleKey) hides that one
 * figure inside the text, which a listed path leaves alone. A page waiting
 * for a render (`pending`) shows no figure inside its text. The card stays.
 */
export function withoutStaleFigures(data, path, stale) {
  const figures = Array.isArray(data?.figures) ? data.figures : []
  if (!figures.length) return data
  const list = Array.isArray(stale) ? stale : []
  if (!list.length && !data.pending) return data
  const key = normalizePageImagePath(path)
  const pageStale = list.includes(key)
  const kept = figures.filter(figure => (isPageBodyFigure(figure)
    ? !data.pending && !list.includes(pageBodyFigureStaleKey(key, figure.id))
    : !pageStale))
  return kept.length === figures.length ? data : { ...data, figures: kept }
}

/**
 * A page's hero (PAGE_HERO_FIGURE_ID), from the heroes the build carries
 * (data/seo/page-heroes.generated.js), or null when it has none or the build
 * found it older than the page (`stale`, as withoutStaleFigures).
 */
export function pageHeroFigure(heroes, path, stale) {
  const key = normalizePageImagePath(path)
  const hero = heroes?.[key] || null
  return hero && Array.isArray(stale) && stale.includes(key) ? null : hero
}

/** The file a figure's image element falls back to, and that its markup names. */
export function pageFigurePrimaryFile(figure) {
  const webp = (figure?.files || []).filter(file => file.type === PAGE_FIGURE_TYPES.webp).sort(byWidth)
  return webp[webp.length - 1] || null
}

const toAbsolute = (url, origin) => {
  if (!url || /^https?:\/\//i.test(url)) return url || null
  const base = String(origin || '').replace(/\/+$/, '')
  return base ? `${base}${url.startsWith('/') ? url : `/${url}`}` : url
}

/**
 * The ImageObject of a figure the page shows, with the URL of the very file
 * its image element loads (`assetUrl`, then made absolute with the site origin when
 * the CDN is off).
 */
export function pageFigureImageObject(figure, { assetUrl = path => path, origin = '', id } = {}) {
  const file = pageFigurePrimaryFile(figure)
  if (!file) return null
  const url = toAbsolute(assetUrl(file.src), origin)
  const sourceType = PAGE_IMAGE_SOURCE_TYPES[figure.sourceType]
  const base = String(origin || '').replace(/\/+$/, '')
  return {
    '@type': 'ImageObject',
    ...(id ? { '@id': id } : {}),
    url,
    contentUrl: url,
    encodingFormat: file.type,
    width: file.width,
    height: file.height,
    ...(figure.caption ? { caption: figure.caption } : {}),
    ...(base ? { creator: { '@id': `${base}/#organization` } } : {}),
    creditText: PAGE_IMAGE_CREDIT.creditText,
    copyrightNotice: PAGE_IMAGE_CREDIT.copyrightNotice,
    ...(sourceType ? { digitalSourceType: sourceType.schema } : {}),
  }
}

/** The image sitemap entry of a figure: the same URL its markup names. */
export function pageFigureSitemapSource(figure) {
  return pageFigurePrimaryFile(figure)?.src || null
}

/**
 * What is wrong with a page's image data, as a list of messages. Checks the
 * shape only; scripts/seo/page-images/check.mjs also reads the files.
 */
export function validatePageImageData(data, { path } = {}) {
  const errors = []
  const where = path || data?.path || '(unknown page)'
  if (!data || typeof data !== 'object') return [`${where}: not an object`]
  if (data.schema !== PAGE_IMAGE_SCHEMA) errors.push(`${where}: schema must be ${PAGE_IMAGE_SCHEMA}`)
  if (path && normalizePageImagePath(data.path) !== normalizePageImagePath(path)) {
    errors.push(`${where}: path says ${data.path}`)
  }
  const family = pageImageFamily(data.path)
  const stem = pageImageStem(data.path)
  if (data.card) {
    const parsed = parsePageCardFileName(data.card.src)
    if (!parsed) errors.push(`${where}: card src ${data.card.src} is not /img/og/<family>/<name>.<hash>.jpg`)
    else if (parsed.family !== family || parsed.stem !== stem) errors.push(`${where}: card src ${data.card.src} belongs to another page`)
    if (data.card.width !== PAGE_CARD_SIZE.width || data.card.height !== PAGE_CARD_SIZE.height) {
      errors.push(`${where}: card must be ${PAGE_CARD_SIZE.width}×${PAGE_CARD_SIZE.height}`)
    }
    if (!String(data.card.alt || '').trim()) errors.push(`${where}: card has no alt text`)
    if (!PAGE_IMAGE_SOURCE_TYPES[data.card.sourceType]) errors.push(`${where}: card has no known sourceType`)
    for (const entry of data.card.previous || []) {
      const retired = parsePageCardFileName(entry?.src)
      if (!retired || retired.family !== family || retired.stem !== stem) errors.push(`${where}: retired card ${entry?.src} is not one of this page's cards`)
      if (!(entry?.bytes > 0)) errors.push(`${where}: retired card ${entry?.src} has no byte count`)
      if (!/^\d{4}-\d{2}-\d{2}$/.test(entry?.until || '')) errors.push(`${where}: retired card ${entry?.src} has no last day (until)`)
    }
  }
  const figureIds = new Set()
  for (const figure of Array.isArray(data.figures) ? data.figures : []) {
    const label = `${where} figure ${figure?.id || '(no id)'}`
    const inBody = isPageBodyFigure(figure)
    if (inBody) errors.push(...bodyFigureErrors(figure, { label, path: data.path }))
    else if (!figure?.id || !new RegExp(`^${FIGURE_ID_PATTERN}$`).test(figure.id)) errors.push(`${label}: id must be one lowercase word`)
    if (figureIds.has(figure?.id)) errors.push(`${label}: duplicate id`)
    figureIds.add(figure?.id)
    if (!String(figure?.alt || '').trim()) errors.push(`${label}: no alt text`)
    if (figure?.id === PAGE_COVER_FIGURE_ID) {
      if (figure.caption !== undefined) errors.push(`${label}: a cover repeats the card, so it has no caption`)
    } else if (!String(figure?.caption || '').trim()) errors.push(`${label}: no caption`)
    if (!(figure?.width > 0 && figure?.height > 0)) errors.push(`${label}: no width and height`)
    else if (figure.id === PAGE_HERO_FIGURE_ID && figure.width * PAGE_HERO_SIZE.height !== figure.height * PAGE_HERO_SIZE.width) {
      errors.push(`${label}: a hero fills a 4:3 frame, so it is ${PAGE_HERO_SIZE.width}×${PAGE_HERO_SIZE.height} or a size in that ratio`)
    }
    if (!PAGE_IMAGE_SOURCE_TYPES[figure?.sourceType]) errors.push(`${label}: no known sourceType`)
    const files = Array.isArray(figure?.files) ? figure.files : []
    const widthsOf = type => files.filter(file => file.type === type).map(file => file.width).sort((a, b) => a - b).join(',')
    // AVIF is optional, but comes at every width the WebP does, so a browser
    // that takes it never gets a smaller picture.
    if (!widthsOf(PAGE_FIGURE_TYPES.webp)) errors.push(`${label}: no ${PAGE_FIGURE_TYPES.webp} file`)
    else if (widthsOf(PAGE_FIGURE_TYPES.avif) && widthsOf(PAGE_FIGURE_TYPES.avif) !== widthsOf(PAGE_FIGURE_TYPES.webp)) {
      errors.push(`${label}: its AVIF files are not at the widths of its WebP files`)
    }
    // A figure inside a post's text is named after its page and its id, which
    // may hold a hyphen, so its names are matched whole; a template's phone
    // figure keeps the names of the template's own files.
    const owner = inBody && figure.kind === 'phone' ? { path: figure.source, id: 'phone' } : { path: data.path, id: figure?.id }
    for (const file of files) {
      const parsed = parsePageFigureFileName(file.src)
      if (!parsed) {
        errors.push(`${label}: ${file.src} is not /img/figures/<family>/<name>-<figure>-<width>.<hash>.<avif|webp>`)
        continue
      }
      const belongs = inBody
        ? file.src === pageFigureFileName(owner.path, owner.id, parsed.width, parsed.hash, parsed.format)
        : parsed.family === family && parsed.stem === stem && parsed.figureId === figure.id
      if (!belongs) {
        errors.push(`${label}: ${file.src} belongs to another figure`)
      }
      if (parsed.width !== file.width) errors.push(`${label}: ${file.src} says width ${parsed.width}, data says ${file.width}`)
      if (PAGE_FIGURE_TYPES[parsed.format] !== file.type) errors.push(`${label}: ${file.src} is not ${file.type}`)
      if (!(file.height > 0)) errors.push(`${label}: ${file.src} has no height`)
      if (Math.abs(file.width / file.height - figure.width / figure.height) > 0.01) {
        errors.push(`${label}: ${file.src} is not the figure's aspect ratio`)
      }
    }
  }
  return errors
}

const HASH = new RegExp(`^${HASH_PATTERN}$`)

/**
 * What is wrong with the record of a figure inside the text of a blog post or
 * a template page: where it sits, what it shows, how it was made and what it
 * was made from. The registries (data/seo/page-image-cards/blog.js and
 * data/seo/template-page-figures.js) and the check
 * (scripts/seo/page-images/families/blog-figures.mjs) say the rest.
 */
function bodyFigureErrors(figure, { label, path }) {
  const errors = []
  const page = normalizePageImagePath(path)
  const template = TEMPLATE_PAGE_PATH.test(page)
  if (!template && !BLOG_POST_PATH.test(page)) errors.push(`${label}: only a blog post or a template page shows figures inside its text`)
  if (!BODY_FIGURE_ID.test(String(figure.id || ''))) errors.push(`${label}: id must be lowercase words joined by hyphens`)
  else if ([PAGE_COVER_FIGURE_ID, PAGE_HERO_FIGURE_ID].includes(figure.id)) errors.push(`${label}: id ${figure.id} is taken by the page's own ${figure.id}`)
  else if (template && figure.id === TEMPLATE_PHONE_ID) errors.push(`${label}: id ${figure.id} is taken by the template's own phone figure`)
  if (!figure.section.trim()) errors.push(`${label}: no section`)
  // A template page's figure may sit after one element of its section.
  if (figure.after !== undefined && (!template || typeof figure.after !== 'string' || !figure.after.trim())) {
    errors.push(`${label}: after is the words of an element of its section, on a template page only`)
  }
  if (!PAGE_BODY_FIGURE_KINDS.includes(figure.kind)) {
    errors.push(`${label}: kind must be one of ${PAGE_BODY_FIGURE_KINDS.join(', ')}`)
    return errors
  }
  if (template && figure.kind === 'phone') errors.push(`${label}: a template page shows its own phone figure, never another's`)
  const source = String(figure.source || '')
  if (figure.kind === 'phone' ? !TEMPLATE_PAGE_PATH.test(source) : !BODY_FIGURE_ID.test(source)) {
    errors.push(`${label}: source ${figure.source} is not ${figure.kind === 'phone' ? 'a template page (/templates/<slug>)' : `the name of a ${figure.kind}`}`)
  }
  if (figure.sourceType !== PAGE_BODY_FIGURE_SOURCE_TYPES[figure.kind]) errors.push(`${label}: a ${figure.kind} is ${PAGE_BODY_FIGURE_SOURCE_TYPES[figure.kind]}`)
  if (figure.link !== undefined) {
    const link = figure.link
    const keys = link && typeof link === 'object' ? Object.keys(link).sort().join(',') : ''
    if (keys !== 'label,to' || !/^\/(?!\/)\S*$/.test(String(link.to)) || !String(link.label).trim()) {
      errors.push(`${label}: link is { to, label }, to a path on the site`)
    }
  }
  if (!HASH.test(String(figure.inputs?.content || '')) || !HASH.test(String(figure.inputs?.image || ''))) {
    errors.push(`${label}: inputs.content and inputs.image are the hashes it was made from`)
  }
  if (figure.kind === 'diagram' && !HASH.test(String(figure.inputs?.renderer || ''))) errors.push(`${label}: a diagram keeps the version of its renderer (inputs.renderer)`)
  if (figure.kind === 'capture') {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(figure.capturedAt || ''))) errors.push(`${label}: a capture says the day it was taken (capturedAt, YYYY-MM-DD)`)
    if (!/^[0-9a-f]{40}$/.test(String(figure.stackCommit || ''))) errors.push(`${label}: a capture names the full commit of the app stack it was taken on (stackCommit)`)
    if (!/^[\w.-]+$/.test(String(figure.captureRun || ''))) errors.push(`${label}: a capture names the capture run its still came from (captureRun)`)
    const crop = figure.crop
    if (!crop || !['x', 'y', 'width', 'height'].every(key => Number.isInteger(crop[key]) && crop[key] >= 0)) errors.push(`${label}: a capture keeps the crop it was cut to (crop: { x, y, width, height })`)
    if (!HASH.test(String(figure.inputs?.scene || '')) || !HASH.test(String(figure.inputs?.encoder || ''))) {
      errors.push(`${label}: a capture keeps the hashes of the scene that took it and of its importer (inputs.scene, inputs.encoder)`)
    }
    if (template && !HASH.test(String(figure.inputs?.form || ''))) {
      errors.push(`${label}: a capture on a template page keeps the hash of the template's forms it shows (inputs.form)`)
    }
  }
  return errors
}
