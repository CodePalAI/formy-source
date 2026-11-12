// Cached server API route for feature flags
export default defineCachedEventHandler(async () => {
  const config = useRuntimeConfig()
  
  // Call Laravel API directly with proper headers
  const apiBase = config.privateApiBase || config.public.apiBase
  
  try {
    const response = await $fetch('/content/feature-flags', {
      baseURL: apiBase,
      headers: {
        'accept': 'application/json',
        ...(config.apiSecret && { 'x-api-secret': config.apiSecret })
      }
    })
    
    return response
  } catch (error) {
    console.error('Failed to fetch feature flags from Laravel API:', error)
    // Return empty object as fallback to prevent breaking the app
    return {}
  }
}, {
  // Formy: 60s instead of 10min so a stale flag value (e.g. cached during
  // a rolling deploy when an old API task answered first) auto-clears
  // within ~1 min instead of locking the SSR-rendered marketing pages
  // out of GSC for ten minutes after every deploy.
  maxAge: 60,
  name: 'feature-flags',
  getKey: (event) => {
    // Bake the build SHA into the cache key so a new client image can
    // never read a value cached by a previous image. The `t=` query
    // parameter still works for explicit client-side cache busts.
    const config = useRuntimeConfig()
    const version = config.appVersion || 'dev'
    const url = new URL(event.node.req.url || '', 'http://localhost')
    const timestamp = url.searchParams.get('t')
    return timestamp ? `${version}:${timestamp}` : `${version}:global`
  },
  swr: true // Serve stale while revalidating in background
})