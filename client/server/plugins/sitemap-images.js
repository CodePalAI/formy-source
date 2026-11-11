import { getRequestURL } from 'h3'
import { PAGE_FIGURE_IMAGES } from '~/data/seo/page-images.generated.js'
import { attachSitemapImages } from '~/lib/seo/image-sitemap.js'

// Lists each page's own figures (lib/seo/page-images.js) in its sitemap entry,
// at the URL the page's image element loads, which the asset CDN decides at
// run time. See lib/seo/image-sitemap.js. A page whose figures the build found
// older than it shows none (runtimeConfig.public.pageImagesStale), so lists none.
export default defineNitroPlugin((nitroApp) => {
  nitroApp.hooks.hook('sitemap:input', (ctx) => {
    const config = useRuntimeConfig(ctx.event)
    const fallbackOrigin = ctx.event ? getRequestURL(ctx.event).origin : ''
    const stale = new Set(config.public?.pageImagesStale || [])
    const figures = stale.size
      ? Object.fromEntries(Object.entries(PAGE_FIGURE_IMAGES).filter(([path]) => !stale.has(path)))
      : PAGE_FIGURE_IMAGES
    ctx.urls = attachSitemapImages(ctx.urls, figures, {
      origin: String(config.public?.appUrl || fallbackOrigin || '').replace(/\/+$/, ''),
      cdnURL: config.app?.cdnURL ?? '',
    })
  })
})
