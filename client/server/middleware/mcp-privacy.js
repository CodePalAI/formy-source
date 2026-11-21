import { getRequestURL, sendRedirect, setResponseHeaders } from 'h3'
import { isMcpPage } from '~/lib/mcp/privacy.js'

export default defineEventHandler((event) => {
  const url = getRequestURL(event)
  if (!isMcpPage(url.pathname)) return
  setResponseHeaders(event, {
    'Cache-Control': 'no-store',
    'Referrer-Policy': 'no-referrer',
    'X-Frame-Options': 'DENY',
    'Content-Security-Policy': "frame-ancestors 'none'",
  })
  if (!/^\/settings\/mcp(?:\/|$)/.test(url.pathname)) {
    // Route rules are case-sensitive. Reject aliases before an SSR auth
    // redirect can inherit their fragment onto an instrumented login page.
    return sendRedirect(event, '/settings/mcp/consent#', 302)
  }
})
