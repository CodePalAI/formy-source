import { getRequestURL } from 'h3'
import { PAGE_BODY_FIGURE_IMAGES, PAGE_FIGURE_IMAGES } from '~/data/seo/page-images.generated.js'
import { sitemapEntriesWithImages } from '~/lib/seo/image-sitemap.js'

// Lists the content images each page shows in its sitemap entry, at the URL
// the page's image element loads, which the asset CDN decides at run time.
// See lib/seo/image-sitemap.js and docs/seo/images/README.md, "Image sitemap".
//
// - A page's own figures (lib/seo/page-images.js). A page whose figures the
//   build found older than it shows none (runtimeConfig.public.pageImagesStale),
//   so lists none; a figure inside a blog post's text that the build found
//   stale on its own (`<path>#<id>`) is left out alone.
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

export default defineNitroPlugin((nitroApp) => {
  nitroApp.hooks.hook('sitemap:input', async (ctx) => {
    const config = useRuntimeConfig(ctx.event)
    const fallbackOrigin = ctx.event ? getRequestURL(ctx.event).origin : ''
    const origin = String(config.public?.appUrl || fallbackOrigin || '').replace(/\/+$/, '')
    const stale = config.public?.pageImagesStale
    ctx.urls = sitemapEntriesWithImages(ctx.urls, {
      pageFigures: PAGE_FIGURE_IMAGES,
      bodyFigures: PAGE_BODY_FIGURE_IMAGES,
      content: await contentImagesFor(stale),
      stale,
    }, { origin, cdnURL: config.app?.cdnURL ?? '' })
  })
})
