import { addCollection } from '@iconify/vue'

// Adds the icon sets server/plugins/icon-preload.js has loaded to Iconify's
// storage, each once per server process. Server-rendered icons from those
// collections then resolve without a fetch and without Nuxt Icon's timeout
// (server/utils/iconPreload.js). A set that finishes loading after the first
// requests is added by the next request.
const added = new WeakSet()

export default defineNuxtPlugin({
  name: 'formy:icon-preload',
  enforce: 'pre',
  setup() {
    const sets = useRequestEvent()?.context?.formyIconSets
    if (!sets?.length) return
    for (const set of sets) {
      if (added.has(set)) continue
      addCollection(set)
      added.add(set)
    }
  },
})
