export default defineNitroPlugin((nitroApp) => {
  nitroApp.hooks.hook('request', (event) => {
    if (event.method !== 'GET' && event.method !== 'HEAD') return

    // H3 1.x ORs the validators, returning 304 for a changed ETag when the date
    // still matches. RFC 9110 section 13.1.3 gives If-None-Match precedence.
    // Run before both Nitro's SWR handler and static-asset conditional checks.
    const headers = event.node.req.headers
    if (headers['if-none-match'] !== undefined) {
      delete headers['if-modified-since']
    }
  })
})
