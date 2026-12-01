import { appendResponseHeader, getRequestHeader, getRequestURL, getResponseStatus, setResponseHeader } from 'h3'
import { canWriteResponseHeaders } from '../utils/responseHeaders.js'
import {
  getCrawlableNoindexRobots,
  pathIsInSitemapExclude,
  pathMatchesPattern,
  shouldDeferToFormIndexing,
  shouldIndexDeployment,
} from '~/lib/seo/indexability-contract.js'

export default defineNitroPlugin((nitroApp) => {
  // Run after SWR has restored the response. A preview/health-check host must
  // never bake its noindex decision into the shared production HTML cache.
  nitroApp.hooks.hook('beforeResponse', (event) => {
    // Cached (SWR) routes reach this hook with the response already flushed;
    // writing headers then throws ERR_HTTP_HEADERS_SENT and turns a delivered
    // page into a 500. See `canWriteResponseHeaders`.
    if (!canWriteResponseHeaders(event)) return

    try {
      applyIndexabilityHeaders(event)
    } catch (err) {
      // Indexability headers are advisory. Never let them fail a response that
      // has otherwise rendered successfully.
      console.error('[seo-indexability] failed to apply headers', err)
    }
  })
})

function applyIndexabilityHeaders(event) {
  const config = useRuntimeConfig(event)
  const host = getRequestHeader(event, 'x-forwarded-host') || getRequestHeader(event, 'host') || ''
  appendResponseHeader(event, 'Vary', 'Host, X-Forwarded-Host')
  // Nitro restores route-level SWR headers even on unsuccessful renders.
  if (getResponseStatus(event) >= 400) {
    setResponseHeader(event, 'Cache-Control', 'no-store')
  }

  const path = getRequestURL(event).pathname
  const entryRobots = getCrawlableNoindexRobots(path)
  if (entryRobots) {
    setResponseHeader(event, 'X-Robots-Tag', entryRobots)
  }
  const isRespondentForm = pathMatchesPattern(path, '/forms/*') && !pathIsInSitemapExclude(path)
  // Self-hosted respondent forms keep their explicit form-level policy;
  // recognized development/preview hosts remain blocked even for those forms.
  const deferToForm = isRespondentForm
    && shouldDeferToFormIndexing({ ...config.public, host })

  const indexableDeployment = shouldIndexDeployment({ ...config.public, host: '' })
    && shouldIndexDeployment({ ...config.public, host })
  if (!deferToForm && !indexableDeployment) {
    setResponseHeader(event, 'X-Robots-Tag', 'noindex, nofollow')
    setResponseHeader(event, 'Cache-Control', 'private, no-store')
  }
}
