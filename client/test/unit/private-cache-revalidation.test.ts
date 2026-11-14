import { describe, expect, it } from 'vitest'
import { isNavigationRequest, withPrivateRevalidation } from '../../server/utils/privateCacheRevalidation.js'

/**
 * Nitro emits `s-maxage` + `stale-while-revalidate` for SWR routes. Both only
 * address shared caches, so the browser is left with no stated freshness
 * lifetime and falls back to the RFC 9111 heuristic — measured against
 * production, a re-navigation reported `transferSize: 0` / `deliveryType:
 * "cache"`, i.e. no revalidation at all.
 *
 * Because a deploy rewrites most hashed `/_nuxt` filenames and the running
 * image only holds the current build, that silently-reused document points at
 * chunks that now 404 ("Failed to fetch dynamically imported module").
 */
describe('withPrivateRevalidation', () => {
  it('pins the private lifetime on the shape Nitro ships for SWR routes', () => {
    expect(withPrivateRevalidation('s-maxage=3600, stale-while-revalidate=600')).toBe(
      's-maxage=3600, stale-while-revalidate=600, max-age=0, must-revalidate',
    )
  })

  it('leaves shared-cache directives intact so SWR keeps its latency win', () => {
    const next = withPrivateRevalidation('s-maxage=3600, stale-while-revalidate=600')
    expect(next).toContain('s-maxage=3600')
    expect(next).toContain('stale-while-revalidate=600')
  })

  it('rewrites the 304 that would otherwise undo the fix', () => {
    // h3's `handleCacheHeaders` answers a conditional request with this, and
    // RFC 9111 section 4.3.4 has the browser fold it into the stored entry —
    // so one revalidation would buy another hour of not revalidating.
    expect(withPrivateRevalidation('public, max-age=3600, s-maxage=3600')).toBe(
      'public, max-age=0, s-maxage=3600, must-revalidate',
    )
  })

  it('never touches immutable build assets', () => {
    // `/_nuxt` is content-addressed; forcing revalidation there would discard
    // the caching the whole build depends on.
    expect(withPrivateRevalidation('public, max-age=31536000, immutable')).toBeNull()
  })

  it('only acts on shared-cache responses, not on anything cacheable', () => {
    // The point is to state the private half of a *shared*-cache instruction.
    // A response that never addressed a shared cache is not this defect.
    expect(withPrivateRevalidation('public')).toBeNull()
    expect(withPrivateRevalidation('public, max-age=3600')).toBeNull()
    expect(withPrivateRevalidation('stale-while-revalidate=600')).toBeNull()
  })

  it('leaves uncacheable and already-revalidated responses alone', () => {
    // seo-indexability downgrades non-indexable hosts and error responses.
    for (const value of [
      'no-store',
      'private, no-store',
      's-maxage=3600, no-cache',
      's-maxage=3600, must-revalidate',
      's-maxage=600, private',
    ]) {
      expect(withPrivateRevalidation(value)).toBeNull()
    }
  })

  it('ignores anything that is not a usable header value', () => {
    for (const value of [undefined, null, '', '   ', 42, {}]) {
      expect(withPrivateRevalidation(value)).toBeNull()
    }
  })

  it('is idempotent, so repeated passes cannot stack directives', () => {
    const once = withPrivateRevalidation('s-maxage=3600, stale-while-revalidate=600')
    expect(withPrivateRevalidation(once)).toBeNull()

    const twice = withPrivateRevalidation('public, max-age=3600, s-maxage=3600')
    expect(withPrivateRevalidation(twice)).toBeNull()
  })

  it('matches directives case-insensitively and tolerates loose spacing', () => {
    expect(withPrivateRevalidation('S-MAXAGE=3600,  Stale-While-Revalidate=600')).toBe(
      'S-MAXAGE=3600, Stale-While-Revalidate=600, max-age=0, must-revalidate',
    )
    expect(withPrivateRevalidation('S-MAXAGE=3600, MAX-AGE=60')).toBe(
      'S-MAXAGE=3600, max-age=0, must-revalidate',
    )
  })

  it('does not mistake s-maxage for a stated private lifetime', () => {
    expect(withPrivateRevalidation('s-maxage=3600')).toBe(
      's-maxage=3600, max-age=0, must-revalidate',
    )
  })
})

/**
 * The rewrite replaces `max-age`, so it must reach only documents. Subresources
 * that deliberately pair both directives have to keep theirs.
 */
describe('isNavigationRequest', () => {
  it('accepts a browser document navigation', () => {
    expect(isNavigationRequest({ 'sec-fetch-dest': 'document' })).toBe(true)
  })

  it('rejects subresources that legitimately pair max-age with s-maxage', () => {
    // `/_font-proxy/css` ships `public, max-age=86400, s-maxage=604800`.
    expect(isNavigationRequest({ 'sec-fetch-dest': 'style' })).toBe(false)
    expect(isNavigationRequest({ 'sec-fetch-dest': 'script' })).toBe(false)
    expect(isNavigationRequest({ 'sec-fetch-dest': 'font' })).toBe(false)
  })

  it('falls back to Accept for crawlers, which drive most of these errors', () => {
    // Googlebot is ~82% of the reported chunk failures and sends no
    // sec-fetch-dest.
    expect(isNavigationRequest({ accept: 'text/html,application/xhtml+xml' })).toBe(true)
    expect(isNavigationRequest({ accept: 'text/css,*/*;q=0.1' })).toBe(false)
  })

  it('prefers sec-fetch-dest over Accept when both are present', () => {
    // Browsers send `Accept: text/html,...` on some subresource requests too.
    expect(isNavigationRequest({
      'sec-fetch-dest': 'style',
      accept: 'text/html,application/xhtml+xml',
    })).toBe(false)
  })

  it('declines when neither signal is present', () => {
    expect(isNavigationRequest({})).toBe(false)
    expect(isNavigationRequest(undefined)).toBe(false)
  })
})
