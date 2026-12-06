import { getRequestURL } from 'h3'
import formFigures from '#template-form-figures'
import forms from '#template-thumb-forms'
import { PAGE_BODY_FIGURE_IMAGES, PAGE_FIGURE_IMAGES, TEMPLATE_THUMBS } from '~/data/seo/page-images.generated.js'
import { hiddenTemplateFigures, sitemapEntriesWithImages } from '~/lib/seo/image-sitemap.js'
import { freshTemplateThumbs } from '~/lib/templates/template-thumbs.js'
import { sitemapTemplateFormHashes } from '../utils/templateFormHashes.js'

// Lists the content images each page shows in its sitemap entry, at the URL
// the page's image element loads, which the asset CDN decides at run time.
// See lib/seo/image-sitemap.js and docs/seo/images/README.md, "Image sitemap".
//
// - A page's own figures (lib/seo/page-images.js). A page whose figures the
//   build found older than it shows none (runtimeConfig.public.pageImagesStale),
//   so lists none; a figure inside a blog post's text that the build found
//   stale on its own (`<path>#<id>`) is left out alone.
// - A template page's phone figure and the captures inside its text only
//   while the page renders the form they picture, as its card's thumbnail
//   (/_templates/thumbs): by the build's hash for Formy's own templates and
//   the API's records for the others. Since the sitemap is cached as it is
//   built, it waits up to SITEMAP_WAIT_MS (12 s) for the server's first read
//   of the API, where a page waits 2 s (sitemapTemplateFormHashes); hashes
//   read in the last 30 minutes answer at once. If the read fails or takes
//   longer, only Formy's own templates list them, and a log line, at most one
//   every 10 minutes, says how many template pages it lists without them, and
//   why. The diagrams inside a page's text are listed either way, as the page
//   shows them (composables/useTemplatePageImages.js).
// - The captures and figures of every other page (lib/seo/content-image-sitemap.js),
//   read from the data each page renders. The module and the bodies it reads
//   load on the first sitemap request, once per process, and never in a page.
//   Should they fail to load or to read a page's data, the sitemap still
//   lists the other images.
// - The images inside a template's description where the repository decides
//   it (an owned template, a page override or Hebrew content), which
//   sitemap.js names on the template's entry and which load from the site
//   itself.
let contentImages = null
const loadContentImages = () => {
  contentImages ||= import('~/lib/seo/content-image-sitemap.js').catch((error) => {
    contentImages = null
    throw error
  })
  return contentImages
}
const contentImagesFor = (stale) => loadContentImages()
  .then((module) => module.contentSitemapImages(stale))
  .catch((error) => {
    console.error('[sitemap-images] content images not listed:', error?.message || String(error))
    return {}
  })

const isObject = value => value !== null && typeof value === 'object'

// The sitemap is built once for each host and protocol it is asked for
// (@nuxtjs/sitemap keys its cache on them), so more than once in a cache
// period: the line below is logged at most once every NOTICE_INTERVAL_MS.
const NOTICE_INTERVAL_MS = 10 * 60_000
let noticedAt = -Infinity

// One line when the sitemap lists template pages without the figures that
// picture their form because it does not know their form: how many, and why,
// in fixed words.
function noteUnknownForms(hashes) {
  const pages = Object.keys(isObject(formFigures) ? formFigures : TEMPLATE_THUMBS)
  let unknown = pages
  let why = 'the build could not tell which figures picture a form, so none of their figures are listed'
  if (isObject(forms)) {
    unknown = pages.filter(slug => isObject(forms[slug]) && !Object.hasOwn(forms[slug], 'fixed') && !hashes.has(slug))
    why = hashes.size
      ? 'the API did not answer for some templates'
      : 'the API\'s templates could not be read in time, so only Formy\'s own templates list theirs'
  }
  if (!unknown.length || Date.now() - noticedAt < NOTICE_INTERVAL_MS) return
  noticedAt = Date.now()
  console.warn(`[sitemap-images] ${unknown.length} template page(s) listed without the figures that picture their form until the sitemap is built again: ${why}`)
}

// The templates whose page renders the form its figures picture, by the
// answer the template cards get.
const templatesShowingFigures = () => Promise.resolve()
  .then(() => sitemapTemplateFormHashes() ?? { hashes: new Map(), complete: false })
  .then(({ hashes, complete }) => {
    if (!complete) noteUnknownForms(hashes)
    return Object.keys(freshTemplateThumbs(TEMPLATE_THUMBS, { forms, hashes }))
  })
  .catch((error) => {
    console.error('[sitemap-images] template figures not listed:', error?.message || String(error))
    return []
  })

export default defineNitroPlugin((nitroApp) => {
  nitroApp.hooks.hook('sitemap:input', async (ctx) => {
    const config = useRuntimeConfig(ctx.event)
    const fallbackOrigin = ctx.event ? getRequestURL(ctx.event).origin : ''
    const origin = String(config.public?.appUrl || fallbackOrigin || '').replace(/\/+$/, '')
    const stale = config.public?.pageImagesStale
    const [content, shown] = await Promise.all([contentImagesFor(stale), templatesShowingFigures()])
    const hidden = hiddenTemplateFigures(formFigures, shown, { thumbs: TEMPLATE_THUMBS, bodyFigures: PAGE_BODY_FIGURE_IMAGES })
    ctx.urls = sitemapEntriesWithImages(ctx.urls, {
      pageFigures: PAGE_FIGURE_IMAGES,
      bodyFigures: PAGE_BODY_FIGURE_IMAGES,
      content,
      stale: [...(Array.isArray(stale) ? stale : []), ...hidden],
    }, { origin, cdnURL: config.app?.cdnURL ?? '' })
  })
})
