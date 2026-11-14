// Where a /templates/{slug} page finds its optional data files: the tutorial
// video (client/data/templates/videos/<slug>.json), the page override
// (client/data/templates/pages/<slug>.json) and the cover
// (client/data/templates/covers/<slug>.json).
//
// The globs are lazy, so every file becomes its own chunk and a page loads
// only its own (or, usually, none). This module is itself imported
// lazily, by useTemplatePageExtras, so a page that hydrates without extras
// never downloads it, and the shape check is loaded only for a slug that has
// a file.

const videoFiles = import.meta.glob('../../data/templates/videos/*.json', { import: 'default' })
const pageFiles = import.meta.glob('../../data/templates/pages/*.json', { import: 'default' })
const coverFiles = import.meta.glob('../../data/templates/covers/*.json', { import: 'default' })

const slugOfPath = (path) => path.slice(path.lastIndexOf('/') + 1, -'.json'.length)
const bySlug = (files) => new Map(Object.entries(files).map(([path, load]) => [slugOfPath(path), load]))

const videoLoaders = bySlug(videoFiles)
const pageLoaders = bySlug(pageFiles)
const coverLoaders = bySlug(coverFiles)
const loaded = new Map()

function report(kind, slug, data, validate) {
  const { errors } = validate(data, { slug })
  console.error(`[template-page-extras] ignoring the ${kind} file of "${slug}": ${errors.join('; ')}`)
}

async function read(slug) {
  const [videoData, pageData, coverData, validation] = await Promise.all([
    videoLoaders.get(slug)?.(),
    pageLoaders.get(slug)?.(),
    coverLoaders.get(slug)?.(),
    import('./template-page-validation.js'),
  ])
  const {
    readTemplatePageOverride, readTemplateVideo, usableTemplateCover,
    validateTemplateCover, validateTemplatePageOverride, validateTemplateVideo,
  } = validation
  // A file that fails its shape check renders nothing rather than half a
  // page; the data-file unit test fails CI before such a file can ship.
  const video = videoData === undefined ? null : readTemplateVideo(videoData, { slug })
  const override = pageData === undefined ? null : readTemplatePageOverride(pageData, { slug })
  const cover = coverData === undefined ? null : usableTemplateCover(coverData, { slug })
  if (videoData !== undefined && !video) report('video', slug, videoData, validateTemplateVideo)
  if (pageData !== undefined && !override) report('page override', slug, pageData, validateTemplatePageOverride)
  if (coverData !== undefined && !cover) report('cover', slug, coverData, validateTemplateCover)
  return video || override || cover ? { video, override, cover } : null
}

export function hasTemplatePageExtras(slug) {
  return videoLoaders.has(slug) || pageLoaders.has(slug) || coverLoaders.has(slug)
}

// { video, override, cover } for the slug, any of them possibly null, or null
// when the slug has none of the files.
export function loadTemplatePageExtras(slug) {
  const key = String(slug || '')
  if (!hasTemplatePageExtras(key)) return Promise.resolve(null)
  if (!loaded.has(key)) {
    loaded.set(key, read(key).catch((error) => {
      loaded.delete(key)
      throw error
    }))
  }
  return loaded.get(key)
}
