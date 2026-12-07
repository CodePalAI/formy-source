import { setResponseHeader, setResponseStatus } from 'h3'
import { dropUnparseableHostHeaders } from '../utils/requestHost.js'

// The first middleware (Nitro orders them by file name): a request whose Host
// or X-Forwarded-Host no URL can have gets an empty 400 here, before anything
// builds the request URL on it; see server/utils/requestHost.js. The
// host-header plugin has already dropped the header, so the response hooks
// that run for this 400 cannot throw either.
export default defineEventHandler((event) => {
  if (!dropUnparseableHostHeaders(event).length) return

  setResponseStatus(event, 400)
  setResponseHeader(event, 'Cache-Control', 'no-store')
  return ''
})
