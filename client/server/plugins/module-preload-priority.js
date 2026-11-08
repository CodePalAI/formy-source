import { pathIsIndexableMarketingRoute } from '~/lib/seo/indexability-contract.js'
import { lowerModulePreloadPriority } from '../utils/modulePreloadPriority.js'

// Public marketing pages are fully server-rendered: the visitor can read them
// before any JavaScript runs. Nuxt still prints a High-priority
// <link rel="modulepreload"> for every chunk the route needs (139 on a template
// page, about 1 MB brotli). They compete with the render-blocking stylesheets,
// the font and the hero image, and when the entry chunk lands together with
// the CSS, Chrome runs hydration before the first frame, so the page paints
// only after it. Lighthouse also books every High-priority script that ended
// before first paint as a dependency of FCP and LCP.
//
// fetchpriority="low" lets the document paint first. Measured on live
// documents (Lighthouse mobile, median of 3): template-page FCP 6.4-6.8 s ->
// 1.9-2.1 s and LCP 7.0-7.3 s -> 2.4-4.6 s, with simulated TTI unchanged.
// The A/B runs, the alternatives and the risks are in
// docs/seo/decision-log/2026-10-15-template-first-paint.md.
//
// Scoped to the indexable marketing routes. App, auth and respondent pages
// (/forms/*, /signing/*) need their JavaScript before the visitor can act, so
// they keep the default priority.
export default defineNitroPlugin((nitroApp) => {
  nitroApp.hooks.hook('render:html', (html, { event }) => {
    if (!pathIsIndexableMarketingRoute(event?.path || '/')) return
    html.head = html.head.map(lowerModulePreloadPriority)
  })
})
