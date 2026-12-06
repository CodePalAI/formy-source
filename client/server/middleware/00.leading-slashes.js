import { setResponseHeader, setResponseStatus } from 'h3'
import { leadingSlashesLocation } from '../utils/leadingSlashes.js'

// Runs right after the host check: Nitro orders middleware files by name, and
// every later handler, Nuxt's renderer included, may parse the request path as
// a URL reference. A path that starts with "//" or "/\" (or reaches "//" through its
// dot segments) is answered here and never reaches them; see
// server/utils/leadingSlashes.js. This applies to every host, customer domains
// included: the location is a path, so the browser stays on the host it asked.
export default defineEventHandler((event) => {
  // The target as sent: cached handlers render from it, and the util reads it
  // decoded too, the way the other handlers see it as event.path.
  const location = leadingSlashesLocation(event.node.req.originalUrl || event.node.req.url || event.path)
  if (!location) return

  if (event.method !== 'GET' && event.method !== 'HEAD') {
    // Redirecting would change the method or replay the body elsewhere.
    setResponseStatus(event, 404)
    return ''
  }

  setResponseStatus(event, 301)
  setResponseHeader(event, 'Location', location)
  // Let Nitro's beforeResponse hook apply host-aware indexing and cache headers.
  return ''
})
