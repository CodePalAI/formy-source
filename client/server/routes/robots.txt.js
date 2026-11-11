// Formy: serve a dynamic robots.txt that always references an absolute
// sitemap URL based on the deployed origin (NUXT_PUBLIC_APP_URL). When the
// environment is not production, we additionally instruct crawlers to ignore
// the entire host so staging/preview URLs don't leak into search indexes
// even if individual pages forget a `noindex` meta tag.
//
// Production deployments default to allowing all crawlers and exposing the
// canonical sitemap. Keep `public/robots.txt` absent so Nuxt public asset
// serving cannot bypass this host-aware route.
import { appendResponseHeader, getRequestHeader, getRequestURL, setHeader } from 'h3'
import { buildRobotsTxt, getRobotsTxtEnv, normalizeOrigin, shouldDeferToFormIndexing } from '~/lib/seo/indexability-contract.js'

export default defineEventHandler((event) => {
  const config = useRuntimeConfig(event)
  const origin = normalizeOrigin(config.public?.appUrl) || getRequestURL(event, { xForwardedHost: true }).origin
  const env = config.public?.env || 'local'
  const host = getRequestHeader(event, 'x-forwarded-host') || getRequestHeader(event, 'host') || ''
  const robotsEnv = getRobotsTxtEnv({ env, host, appUrl: origin })
  const formsOnly = robotsEnv !== 'production' && shouldDeferToFormIndexing({ ...config.public, host })
  const isCustomDomain = Boolean(getRequestHeader(event, 'user-custom-domain'))

  setHeader(event, 'Content-Type', 'text/plain; charset=utf-8')
  setHeader(event, 'Cache-Control', 'public, max-age=3600')
  appendResponseHeader(event, 'Vary', 'User-Custom-Domain')

  return buildRobotsTxt({
    env: robotsEnv,
    formsOnly,
    allowEntryCrawling: !isCustomDomain,
    // The marketing sitemap belongs to the main site, not a customer's form domain.
    origin: isCustomDomain ? '' : origin,
  })
})
