import { collections } from '#nuxt-icon-server-bundle'
import { startIconPreload } from '../utils/iconPreload.js'

// Starts importing the icon collections server-rendered pages need when the
// server starts (server/utils/iconPreload.js). The first requests wait for
// them, never longer than ICON_PRELOAD_WAIT_MS, and every request hands the
// sets loaded so far to plugins/icon-preload.server.js.
export default defineNitroPlugin((nitroApp) => {
  const preload = startIconPreload(collections)
  nitroApp.hooks.hook('request', event => preload.ready.then(() => {
    event.context.formyIconSets = preload.sets
  }))
})
