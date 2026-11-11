/**
 * Formy first-party Google Fonts CSS proxy.
 *
 * Public form-fill pages let the form owner pick any Google font; the
 * respondent's browser then loads `fonts.googleapis.com/css` + the woff2
 * binaries from `fonts.gstatic.com`. Those are two *additional* third-party
 * origins on the respondent critical path.
 *
 * Israeli "kosher" filters (NetFree / נטפרי, Rimon, 019) are MITM TLS
 * proxies that allow/block PER hostname and block everything by default.
 * Every extra origin is an independent thing that can be blocked — when
 * `fonts.googleapis.com` is blocked the form renders in a fallback system
 * font (degraded brand), and the SNI round-trips add latency behind the
 * filter. Routing the font CSS *and* its binaries through our own origin
 * means a filtered respondent only ever talks to `formy.co.il`, which is a
 * single classified domain.
 *
 * This route fetches the upstream CSS server-side (our ECS task is not
 * behind the filter), then rewrites every `fonts.gstatic.com` binary URL to
 * the sibling `/_font-proxy/s` proxy so the font files flow first-party too.
 *
 * The route lives under `/_font-proxy`, not `/_fonts`: @nuxt/fonts serves its
 * own files from `/_fonts` as a public asset directory that does not fall
 * through, so a route there is never reached (it returned 404 in production).
 * `test/unit/font-proxy-route.test.ts` keeps the two apart.
 *
 * Security:
 *   - The upstream host is hard-pinned to `fonts.googleapis.com`; only the
 *     `family`/`display` query values are forwarded, and only after a strict
 *     allowlist-charset + length check (no SSRF, no request smuggling).
 */
import { defineEventHandler, getQuery, setHeader, createError } from 'h3'

const UPSTREAM = 'https://fonts.googleapis.com/css'
// Family values look like `Open+Sans:wght@400,500,700` — letters, digits,
// spaces/plus, and the axis punctuation Google uses. Anything else is a
// malformed/hostile value and is rejected.
const FAMILY_ALLOWED = /^[A-Za-z0-9 +:,@.;_-]{1,200}$/
const DISPLAY_ALLOWED = new Set(['auto', 'block', 'swap', 'fallback', 'optional'])
// A modern desktop Chrome UA so Google returns woff2 (the smallest, most
// widely cached format) rather than legacy ttf.
const PROXY_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'

export default defineEventHandler(async (event) => {
  const query = getQuery(event)
  const familyRaw = typeof query.family === 'string' ? query.family : ''
  const displayRaw = typeof query.display === 'string' ? query.display : 'swap'

  if (!familyRaw || !FAMILY_ALLOWED.test(familyRaw)) {
    throw createError({ statusCode: 400, statusMessage: 'Invalid font family.' })
  }
  const display = DISPLAY_ALLOWED.has(displayRaw) ? displayRaw : 'swap'

  // Build the upstream query manually: the Google CSS API expects the raw
  // `:` and `@` axis separators, which URLSearchParams would percent-encode.
  // Spaces are normalised to `+` exactly as the browser would send them.
  const upstreamFamily = familyRaw.replace(/ /g, '+')
  const upstreamUrl = `${UPSTREAM}?family=${upstreamFamily}&display=${display}`

  let css: string
  try {
    const response = await fetch(upstreamUrl, {
      headers: { 'User-Agent': PROXY_UA, Accept: 'text/css,*/*;q=0.1' },
    })
    if (!response.ok) {
      throw createError({ statusCode: 502, statusMessage: 'Upstream font CSS unavailable.' })
    }
    css = await response.text()
  } catch (error) {
    if (error && typeof error === 'object' && 'statusCode' in error) throw error
    throw createError({ statusCode: 502, statusMessage: 'Upstream font CSS unavailable.' })
  }

  // Rewrite every gstatic binary URL to the first-party `/_font-proxy/s` proxy so
  // the font files never hit a third-party origin in the respondent's browser.
  const rewritten = css.replace(
    /https:\/\/fonts\.gstatic\.com\/[^)"']+/g,
    (match) => `/_font-proxy/s?u=${encodeURIComponent(match)}`,
  )

  setHeader(event, 'Content-Type', 'text/css; charset=utf-8')
  // Font CSS is effectively immutable per family/weight set; cache a day at
  // the browser and a week at the edge so we rarely re-hit Google.
  setHeader(event, 'Cache-Control', 'public, max-age=86400, s-maxage=604800')
  return rewritten
})
