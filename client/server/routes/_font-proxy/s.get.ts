/**
 * Formy first-party Google Fonts binary proxy.
 *
 * Companion to `/_font-proxy/css`: streams the actual woff2/ttf font files from
 * `fonts.gstatic.com` through our own origin so a respondent behind an
 * Israeli content filter (NetFree / נטפרי etc.) only ever contacts
 * `formy.co.il`. See `css.get.ts` for the full rationale.
 *
 * Security (SSRF):
 *   - The `u` parameter is an absolute URL, so it is strictly validated:
 *     scheme MUST be https and host MUST be exactly `fonts.gstatic.com`.
 *     Any other host/scheme is rejected with 400. This prevents the proxy
 *     from being used to reach internal/metadata endpoints.
 */
import { defineEventHandler, getQuery, setHeader, createError } from 'h3'

const ALLOWED_HOST = 'fonts.gstatic.com'

export default defineEventHandler(async (event) => {
  const query = getQuery(event)
  const raw = typeof query.u === 'string' ? query.u : ''
  if (!raw) {
    throw createError({ statusCode: 400, statusMessage: 'Missing font URL.' })
  }

  let target: URL
  try {
    target = new URL(raw)
  } catch {
    throw createError({ statusCode: 400, statusMessage: 'Malformed font URL.' })
  }
  if (target.protocol !== 'https:' || target.hostname !== ALLOWED_HOST) {
    throw createError({ statusCode: 400, statusMessage: 'Disallowed font host.' })
  }

  let response: Response
  try {
    response = await fetch(target.toString(), { headers: { Accept: 'font/woff2,*/*;q=0.1' } })
  } catch {
    throw createError({ statusCode: 502, statusMessage: 'Upstream font file unavailable.' })
  }
  if (!response.ok) {
    throw createError({ statusCode: 502, statusMessage: 'Upstream font file unavailable.' })
  }

  const body = Buffer.from(await response.arrayBuffer())
  const contentType = response.headers.get('content-type') || 'font/woff2'

  setHeader(event, 'Content-Type', contentType)
  // Font binaries are content-addressed by Google and never change in place.
  setHeader(event, 'Cache-Control', 'public, max-age=31536000, immutable')
  setHeader(event, 'Access-Control-Allow-Origin', '*')
  return body
})
