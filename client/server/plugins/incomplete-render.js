import { guardIncompleteRender } from '~/lib/seo/incomplete-render.js'

// A page rendered on incomplete data is served with no-store and is never
// kept in the SWR cache (lib/seo/incomplete-render.js).
export default defineNitroPlugin((nitroApp) => {
  nitroApp.hooks.hook('request', (event) => {
    guardIncompleteRender(event?.node?.res)
  })
})
