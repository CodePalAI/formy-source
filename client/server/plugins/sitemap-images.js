import { getRequestURL } from 'h3'
import { PAGE_BODY_FIGURE_IMAGES, PAGE_FIGURE_IMAGES } from '~/data/seo/page-images.generated.js'
import { attachSitemapImages, pageSitemapFigures } from '~/lib/seo/image-sitemap.js'

// Lists each page's own figures (lib/seo/page-images.js) in its sitemap entry,
// at the URL the page's image element loads, which the asset CDN decides at
// run time. See lib/seo/image-sitemap.js. A page whose figures the build found
// older than it shows none (runtimeConfig.public.pageImagesStale), so lists none;
// a figure inside a blog post's text that the build found stale on its own
// (`<path>#<id>`) is left out alone.
export default defineNitroPlugin((nitroApp) => {
  nitroApp.hooks.hook('sitemap:input', (ctx) => {
    const config = useRuntimeConfig(ctx.event)
    const fallbackOrigin = ctx.event ? getRequestURL(ctx.event).origin : ''
    const figures = pageSitemapFigures(PAGE_FIGURE_IMAGES, PAGE_BODY_FIGURE_IMAGES, config.public?.pageImagesStale)
    ctx.urls = attachSitemapImages(ctx.urls, figures, {
      origin: String(config.public?.appUrl || fallbackOrigin || '').replace(/\/+$/, ''),
      cdnURL: config.app?.cdnURL ?? '',
    })
  })
})
