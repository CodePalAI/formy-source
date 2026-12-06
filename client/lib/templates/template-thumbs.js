// The thumbnail of a template card (components/pages/templates/SingleTemplate.vue)
// when the template has no cover: its page's phone figure, the first screen of
// its form as respondents get it (data/seo/page-images/templates/<slug>/), cut
// from the top to the card's 4:3 frame. docs/seo/images/README.md, "Template
// thumbnails".
//
// A card shows the thumbnail when the template's page would show the figure:
// while the hash of the form the page renders still equals the hash recorded
// at capture (inputs.page, composables/useTemplatePageImages.js). A change in
// the API reaches the cards later (createTemplateFormHashes). The server
// builds that form for each template the way its page does
// (lib/templates/template-thumb-forms.js), from the API and this build's
// content files, in server/routes/_templates/thumbs.get.js.
import { pathIsInSitemapExclude } from '../seo/indexability-contract.js'
import { PAGE_FIGURE_TYPES, pageFigureFileName, pageFigurePicture, parsePageFigureFileName } from '../seo/page-images.js'

// The figure a template page's record keeps its form in
// (scripts/seo/page-images/families/templates.mjs, FIGURE_ID).
export const TEMPLATE_THUMB_FIGURE_ID = 'phone'

// How wide the card draws its image, by the grids that show the card: the
// catalog (pages/templates/index.vue), whose grid sits in a padded panel, its
// hubs and the related templates of a template page, from one column on a
// phone to four from 1280px, in a 7xl container with its gutters. The figure
// is taller than the frame, so object-cover draws it at the card's full
// width. The widest of the grids sets each value: the catalog's from 1280px,
// where the container stops growing, and the hubs' below it.
export const TEMPLATE_THUMB_SIZES = '(min-width: 1280px) 284px, (min-width: 1024px) calc(33.33vw - 43px), (min-width: 640px) calc(50vw - 40px), calc(100vw - 32px)'

const PACKED_FILE = /^(\d+)\.([0-9a-f]{12})\.(avif|webp)$/
const FORM_HASH = /^[0-9a-f]{12}$/

const templatePath = slug => `/templates/${slug}`

/**
 * Template cards with those whose page left the index
 * (lib/seo/indexability-contract.js) moved after the others, each group in
 * its own order. Such a page gets no figure, so its card shows the
 * placeholder, and a grid or a row of related templates opens with cards
 * that have an image of their own. Returns `templates` itself when none has
 * left the index.
 */
export function indexableTemplatesFirst(templates) {
  const first = []
  const last = []
  for (const template of templates) {
    (pathIsInSitemapExclude(templatePath(template?.slug)) ? last : first).push(template)
  }
  return last.length ? first.concat(last) : templates
}

/**
 * A template page's phone figure as the generated map keeps it:
 * `[form, width, height, '<width>.<hash>.<format>', ...]`, where `form` is the
 * record's inputs.page, the hash of the form the figure shows. Null when the
 * figure cannot make one.
 */
export function packTemplateThumb(slug, figure, form) {
  if (typeof form !== 'string' || !FORM_HASH.test(form) || figure?.id !== TEMPLATE_THUMB_FIGURE_ID) return null
  if (!(figure.width > 0 && figure.height > 0)) return null
  const files = []
  for (const file of Array.isArray(figure.files) ? figure.files : []) {
    const parsed = parsePageFigureFileName(file?.src)
    if (!parsed || file.src !== pageFigureFileName(templatePath(slug), TEMPLATE_THUMB_FIGURE_ID, parsed.width, parsed.hash, parsed.format)) return null
    files.push(`${parsed.width}.${parsed.hash}.${parsed.format}`)
  }
  if (!files.some(file => file.endsWith('.webp'))) return null
  return [form, figure.width, figure.height, ...files]
}

/**
 * The thumbnails to show, `slug -> [width, height, ...files]`, from the
 * generated map (`slug -> packTemplateThumb()`): those whose template's page
 * renders the form its figure shows. `forms` (slug -> templateThumbForm())
 * covers the templates whose page may show the figure, and holds a
 * Formy-owned one's hash (`fixed`); `hashes` holds the others', as the server
 * last built them from the API. Without `forms`, none show.
 */
export function freshTemplateThumbs(map = {}, { forms = null, hashes = new Map() } = {}) {
  const fresh = {}
  if (forms === null || typeof forms !== 'object') return fresh
  for (const [slug, entry] of Object.entries(map || {})) {
    const form = Object.hasOwn(forms, slug) ? forms[slug] : null
    if (form === null || typeof form !== 'object' || !Array.isArray(entry)) continue
    const [shown, ...thumb] = entry
    const hash = Object.hasOwn(form, 'fixed') ? form.fixed : hashes?.get(slug)
    if (typeof hash === 'string' && hash === shown) fresh[slug] = thumb
  }
  return fresh
}

/** A thumbnail (`[width, height, ...files]`) as its figure, or null when it is not one. */
export function templateThumbFigure(slug, thumb) {
  if (typeof slug !== 'string' || !slug || !Array.isArray(thumb)) return null
  const [width, height, ...packed] = thumb
  if (!(width > 0 && height > 0)) return null
  const files = []
  for (const name of packed) {
    const match = PACKED_FILE.exec(String(name))
    if (!match) return null
    const [, fileWidth, hash, format] = match
    files.push({
      src: pageFigureFileName(templatePath(slug), TEMPLATE_THUMB_FIGURE_ID, Number(fileWidth), hash, format),
      type: PAGE_FIGURE_TYPES[format],
      width: Number(fileWidth),
    })
  }
  return { id: TEMPLATE_THUMB_FIGURE_ID, width, height, files }
}

/**
 * What the card binds for a thumbnail: an AVIF source and a WebP image at
 * every width the figure was made at, with TEMPLATE_THUMB_SIZES. `assetUrl`
 * is usePublicAssetUrl(). Null when there is nothing to show.
 */
export function templateThumbPicture(slug, thumb, { assetUrl } = {}) {
  const figure = templateThumbFigure(slug, thumb)
  return figure ? pageFigurePicture(figure, { assetUrl, sizes: TEMPLATE_THUMB_SIZES }) : null
}

const catalogList = (response) => {
  if (Array.isArray(response)) return response
  if (Array.isArray(response?.data)) return response.data
  throw new Error('Invalid template catalog response')
}

/**
 * The hash of each template's form as its page would build it from the API
 * (`slug -> hash`), cached the way the card catalog is
 * (lib/templates/template-card-catalog.js): a fresh copy answers at once, a
 * stale one answers at once too and is refreshed in the background, a request
 * with nothing current to answer from (the first after a server starts, or
 * the first after the hashes were dropped) waits, for no longer than `waitMs`,
 * or the `waitMs` it asks with (`hashes({ waitMs })`: the image sitemap asks
 * for longer, server/utils/templateFormHashes.js), and
 * a failed read is not tried again for `retryMs`. Only the hashes are kept,
 * never the records.
 *
 * `slugs` are the templates to answer for. Each is looked up in the API's
 * public catalog (`fetchCatalog()`), and each one the catalog leaves out is
 * asked for with a request of its own, as its page asks for it
 * (`fetchTemplate(slug)`, null when the API has no record of it).
 * `hash(slug, record)` builds the hash, with `record` null when the API has
 * none. A template whose own request failed is asked for again alone after
 * `retryMs`, without reading the catalog again. One the API has no record of
 * is not asked for again for `notFoundTtlMs`: the catalog's own reads keep
 * its hash. Hashes are dropped once the
 * API has not been read for three refresh intervals (3 × `ttlMs`), since it
 * may have changed meanwhile. `complete` says the answer covers every slug
 * and may be cached.
 */
export function createTemplateFormHashes({
  slugs = [],
  fetchCatalog,
  fetchTemplate,
  hash,
  ttlMs = 10 * 60_000,
  retryMs = 30_000,
  notFoundTtlMs = 6 * 60 * 60_000,
  waitMs = 2_000,
  concurrency = 4,
  now = Date.now,
  onError = () => {},
}) {
  const wanted = new Set(slugs)
  let hashes = null
  // The templates whose own request failed on the last try.
  let missing = new Set()
  let fetchedAt = -Infinity
  let failedAt = -Infinity
  let pending = null
  // slug -> when the API last said it has no record of that template.
  const notFoundAt = new Map()

  const store = (next, slug, record) => {
    const value = hash(slug, record)
    if (value !== undefined) next.set(slug, value)
  }

  // Asks for each template alone, a few at a time. Resolves to those it could
  // not get.
  const askAlone = (next, asked) => {
    const queue = [...asked]
    const failed = new Set()
    const work = () => {
      if (queue.length === 0) return Promise.resolve()
      const slug = queue.shift()
      return Promise.resolve()
        .then(() => fetchTemplate(slug))
        .then((record) => {
          if (record == null) notFoundAt.set(slug, now())
          else notFoundAt.delete(slug)
          store(next, slug, record ?? null)
        })
        .catch((error) => {
          failed.add(slug)
          onError(error)
        })
        .then(work)
    }
    const workers = Array.from({ length: Math.min(concurrency, queue.length) }, work)
    return Promise.all(workers).then(() => failed)
  }

  const settle = (next, failed) => {
    hashes = next
    missing = failed
    if (failed.size) failedAt = now()
  }

  // One read at a time: the whole catalog, or the templates the last read missed.
  const run = (read) => {
    if (pending) return pending
    pending = Promise.resolve()
      .then(read)
      .catch((error) => {
        failedAt = now()
        onError(error)
      })
      .finally(() => {
        pending = null
      })
    return pending
  }

  const refresh = () => run(() => Promise.resolve(fetchCatalog()).then((response) => {
    const next = new Map()
    const listed = new Set()
    for (const record of catalogList(response)) {
      if (!wanted.has(record?.slug)) continue
      listed.add(record.slug)
      notFoundAt.delete(record.slug)
      store(next, record.slug, record)
    }
    const asked = []
    for (const slug of wanted) {
      if (listed.has(slug)) continue
      // Lately had no record: its hash, which needs none, without asking.
      if (now() - (notFoundAt.get(slug) ?? -Infinity) < notFoundTtlMs) store(next, slug, null)
      else asked.push(slug)
    }
    return askAlone(next, asked).then((failed) => {
      fetchedAt = now()
      settle(next, failed)
    })
  }))

  const retryMissing = () => run(() => {
    const next = new Map(hashes)
    return askAlone(next, missing).then(failed => settle(next, failed))
  })

  // Hashes older than this are not answered from (`hashes()` below).
  const isCurrent = () => Boolean(hashes) && now() - fetchedAt < 3 * ttlMs

  const ready = (wait) => {
    const fresh = Boolean(hashes) && now() - fetchedAt < ttlMs
    if (fresh && missing.size === 0) return Promise.resolve()
    if (now() - failedAt < retryMs) return Promise.resolve()
    if (isCurrent()) {
      if (fresh) retryMissing()
      else refresh()
      return Promise.resolve()
    }
    let timer
    return Promise.race([
      refresh(),
      new Promise((resolve) => {
        timer = setTimeout(resolve, wait)
      }),
    ]).finally(() => clearTimeout(timer))
  }

  return {
    hashes: ({ waitMs: wait = waitMs } = {}) => ready(wait).then(() => {
      const current = isCurrent()
      return { hashes: current ? hashes : new Map(), complete: current && missing.size === 0 }
    }),
  }
}
