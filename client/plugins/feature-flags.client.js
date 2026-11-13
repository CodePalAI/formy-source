import { contentApi } from '~/api/content'

export default defineNuxtPlugin({
  name: 'feature-flags',
  // Deliberately not `enforce: 'pre'`: the fetch below goes through the
  // authenticated API client, which reads the Pinia auth store, and `pre`
  // plugins are hoisted above the plugins modules register (Pinia included).
  // Awaiting here is enough — every plugin resolves before the app mounts, so
  // components and route middleware always see populated flags.
  async setup(nuxtApp) {
    // Access the same state that was set on server
    const featureFlagsState = useState('featureFlags', () => ({}))

    // Goes through the regular API client rather than the Nitro route the
    // server plugin uses: `/api/*` is routed to Laravel at the edge, so the
    // browser can never reach `/api/feature-flags` — it resolves to an unknown
    // Laravel route and 404s. `/content/feature-flags` is the public endpoint
    // that Nitro route proxies to anyway, and it is cached server-side.
    const fetchFeatureFlags = async (options) => {
      return await contentApi.featureFlags.list(options)
    }

    // Routes rendered as SPA (`ssr: false` — the whole dashboard, the admin
    // area and the form editor) never run the server plugin, so they hydrate
    // with an empty payload and no flags at all. Left unfetched, every
    // `billing.enabled` gate reads `undefined` and silently hides the upgrade
    // prompts on exactly the surfaces meant to show them.
    if (!Object.keys(featureFlagsState.value || {}).length) {
      try {
        featureFlagsState.value = await fetchFeatureFlags()
      } catch (error) {
        // Never block app start on flags: consumers already fall back to
        // their documented defaults. Logged without the stack because a flag
        // outage is a degraded-but-working state, not a crash.
        console.warn('Feature flags unavailable on client, using defaults:', error?.message ?? error)
      }
    }

    // Provide refresh capability
    nuxtApp.provide('refreshFeatureFlags', async () => {
      try {
        // Force fresh fetch by adding a cache-busting timestamp
        const flags = await fetchFeatureFlags({ query: { t: Date.now() } })
        featureFlagsState.value = flags
        return flags
      } catch (error) {
        console.error('Failed to refresh feature flags:', error)
        throw error
      }
    })
  },
})
