import { getRequestURL } from 'h3'
import { PAGE_FIGURE_IMAGES } from '~/data/seo/page-images.generated.js'
import { attachSitemapImages } from '~/lib/seo/image-sitemap.js'

// Lists each page's own figures (lib/seo/page-images.js) in its sitemap entry,
// at the URL the page's image element loads, which the asset CDN decides at
// run time. See lib/seo/image-sitemap.js.
export default defineNitroPlugin((nitroApp) => {
  nitroApp.hooks.hook('sitemap:input', (ctx) => {
    const config = useRuntimeConfig(ctx.event)
    const fallbackOrigin = ctx.event ? getRequestURL(ctx.event).origin : ''
    ctx.urls = attachSitemapImages(ctx.urls, PAGE_FIGURE_IMAGES, {
      origin: String(config.public?.appUrl || fallbackOrigin || '').replace(/\/+$/, ''),
      cdnURL: config.app?.cdnURL ?? '',
    })
  })
})
