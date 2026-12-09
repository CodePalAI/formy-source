import { getRequestURL } from 'h3'
import { applySitemapLastmodFloors, attachSitemapVideos, orderSitemapVideoElements, sitemapVideoConfig } from '~/lib/seo/video-sitemap.js'

// Turns the build-time video sources that sitemap.js attaches to /templates
// and /videos URLs into <video:video> entries with absolute URLs, using the
// same runtime origin, CDN and media base as the pages' VideoObject, and
// keeps the date a template page's own files give it when the API source
// lists the same URL. See lib/seo/video-sitemap.js.
export default defineNitroPlugin((nitroApp) => {
  nitroApp.hooks.hook('sitemap:input', (ctx) => {
    const fallbackOrigin = ctx.event ? getRequestURL(ctx.event).origin : ''
    ctx.urls = applySitemapLastmodFloors(
      attachSitemapVideos(ctx.urls, sitemapVideoConfig(useRuntimeConfig(ctx.event), fallbackOrigin)),
    )
  })

  nitroApp.hooks.hook('sitemap:output', (ctx) => {
    ctx.sitemap = orderSitemapVideoElements(ctx.sitemap)
  })
})
