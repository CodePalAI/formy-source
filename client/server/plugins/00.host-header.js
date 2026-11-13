import { dropUnparseableHostHeaders } from '../utils/requestHost.js'

// Runs for every request before any handler, static files included, so neither
// a handler nor a response hook builds the request URL on a Host or
// X-Forwarded-Host that cannot be parsed. The 00.host-header middleware then
// answers such a request 400.
export default defineNitroPlugin((nitroApp) => {
  nitroApp.hooks.hook('request', (event) => {
    dropUnparseableHostHeaders(event)
  })
})
