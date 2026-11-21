import { isMcpPage } from '~/lib/mcp/privacy.js'
import { initializeMcpHandoff } from '~/lib/mcp/handoff.js'

export default defineNuxtPlugin({
  name: 'mcp-privacy',
  enforce: 'pre',
  setup() {
    if (isMcpPage(window.location.pathname) && window.__formyMcpPrivate !== true) initializeMcpHandoff(window)
    const router = useRouter()
    router.beforeEach((to) => {
      if (!isMcpPage(to) || (window.__formyMcpPrivate === true && !to.hash)) return
      // A fresh document prevents an already-loaded third-party recorder from
      // observing consent. The head scrubber runs before this app boots again.
      window.__formyMcpPrivate = true
      const target = new URL(to.fullPath, window.location.origin)
      // A hash-only navigation otherwise reuses the old document. This
      // non-secret marker forces a load and is removed by the head scrubber.
      if (to.hash) target.searchParams.set('_mcp_document', `${Date.now()}-${Math.random()}`)
      window.location.replace(target.pathname + target.search + target.hash)
      return false
    })
  },
})
