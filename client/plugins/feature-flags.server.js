export default defineNuxtPlugin(async (nuxtApp) => {
  // Load feature flags during SSR using cached server route
  const featureFlagsState = useState('featureFlags', () => ({}))
  const requestFetch = useRequestFetch()

  const fetchFeatureFlags = async (query) => {
    return await requestFetch('/api/feature-flags', query ? { query } : undefined)
  }
  
  try {
    const flags = await fetchFeatureFlags()
    featureFlagsState.value = flags
  } catch (error) {
    console.error('Failed to load feature flags on server:', error)
    // Keep empty object as fallback
  }

  // Provide simple refresh capability
  nuxtApp.provide('refreshFeatureFlags', async () => {
    try {
      // Force fresh fetch by adding cache-busting timestamp
      const flags = await fetchFeatureFlags({ t: Date.now() })
      featureFlagsState.value = flags
      return flags
    } catch (error) {
      console.error('Failed to refresh feature flags:', error)
      throw error
    }
  })
}) 