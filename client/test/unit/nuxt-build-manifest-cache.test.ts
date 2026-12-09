import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { createRouter, toRouteMatcher } from 'radix3'
import { defu } from 'defu'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { NitroRouteRules } from 'nitropack/types'

const __dirname = dirname(fileURLToPath(import.meta.url))

vi.mock('../../runtimeConfig', () => ({ default: {} }))
vi.mock('../../sitemap', () => ({ default: {} }))
vi.mock('../../lib/ensure-server-local-storage', () => ({}))

const immutable = 'public, max-age=31536000, immutable'
const mutable = 'public, max-age=60, must-revalidate'
const releaseSha = 'a50689c95d0e1f2a3b4c5d6e7f8091a2b3c4d5e6'
let routeRules: Record<string, NitroRouteRules>
let matcher: ReturnType<typeof toRouteMatcher<NitroRouteRules>>
let boundSwrStaleWindow: (rules: any) => number
let releaseBuildId: (env?: Record<string, string | undefined>) => string | undefined
let configuredBuildId: unknown

beforeAll(() => {
  vi.stubEnv('NUXT_PUBLIC_APP_URL', 'https://formy.co.il')
  vi.stubEnv('APP_VERSION', releaseSha)
  vi.stubGlobal('defineNuxtConfig', <T>(config: T) => config)
  return import('../../nuxt.config').then((mod) => {
    const config = mod.default
    if (!config.routeRules) throw new Error('Nuxt routeRules are required for the cache contract')
    routeRules = config.routeRules
    boundSwrStaleWindow = mod.boundSwrStaleWindow
    releaseBuildId = mod.releaseBuildId
    configuredBuildId = config.buildId
    matcher = toRouteMatcher(createRouter<NitroRouteRules>({ routes: routeRules }))
  })
})

afterAll(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

function rulesFor(url: string): NitroRouteRules {
  const pathname = new URL(url, 'https://formy.co.il').pathname
  // Nitro merges matches from most-specific to least-specific.
  return defu({}, ...matcher.matchAll(pathname).reverse())
}

describe('origin Nuxt build-manifest cache policy', () => {
  it.each([
    '/_nuxt/builds/latest.json',
    '/_nuxt/builds/latest.json?t=1788647193438',
    '/_nuxt/builds/latest.json?existing-client=1',
  ])('keeps the mutable build pointer short-lived: %s', (url) => {
    expect(rulesFor(url).headers?.['Cache-Control']).toBe(mutable)
  })

  it('limits the exception to the exact mutable pointer', () => {
    expect(routeRules['/_nuxt/builds/latest.json']).toEqual({
      headers: { 'Cache-Control': mutable },
    })
    expect(routeRules['/_nuxt/**']).toEqual({
      headers: { 'Cache-Control': immutable },
    })
  })

  it.each([
    '/_nuxt/D-6BVJon.js',
    '/_nuxt/entry.CLCEZHiH.css',
    '/_nuxt/builds/meta/96033cec-8943-439a-8296-068338aa98cf.json',
    '/_nuxt/builds/meta/another-build-id.json?version=1',
    '/_nuxt/builds/latest.json.backup',
    '/_nuxt/builds/nested/latest.json',
    '/img/og/digital-signature.jpg',
    '/fonts/rubik/Rubik-Hebrew-Latin-subset.woff2',
  ])('preserves immutable caching outside the exact exception: %s', (url) => {
    expect(rulesFor(url).headers?.['Cache-Control']).toBe(immutable)
  })

  it.each([
    '/auth/callback',
    '/email/verify/example',
    '/pro-offer/example',
    '/signing/example',
    '/templates/my-templates',
  ])('preserves private no-store and noindex boundaries: %s', (url) => {
    expect(rulesFor(url).headers).toMatchObject({
      'Cache-Control': 'private, no-store',
      'X-Robots-Tag': 'noindex, nofollow',
    })
  })

  it('does not add indexing or response-cache directives to build manifests', () => {
    for (const url of [
      '/_nuxt/builds/latest.json',
      '/_nuxt/builds/meta/96033cec-8943-439a-8296-068338aa98cf.json',
    ]) {
      expect(rulesFor(url)).toEqual({
        headers: { 'Cache-Control': url.endsWith('/latest.json') ? mutable : immutable },
      })
    }
  })
})

describe('release build id', () => {
  // The CDN's latest.json is shared by the whole fleet. A redeploy of a live
  // commit rebuilds the image under the same tag while ECS keeps the running
  // digest, so a per-compile id would announce a release that never shipped.
  it('names the image build after the commit it was built from', () => {
    expect(configuredBuildId).toBe(releaseSha)
  })

  it('gives every compile of one commit the same id', () => {
    expect(releaseBuildId({ APP_VERSION: releaseSha })).toBe(releaseSha)
    expect(releaseBuildId({ NUXT_APP_VERSION: releaseSha })).toBe(releaseSha)
    expect(releaseBuildId({ APP_VERSION: releaseSha, NUXT_APP_VERSION: 'dev' })).toBe(releaseSha)
  })

  it.each([
    {},
    { APP_VERSION: 'dev', NUXT_APP_VERSION: 'dev' },
    { APP_VERSION: 'unknown' },
    { APP_VERSION: 'dev', NUXT_APP_VERSION: releaseSha },
    { APP_VERSION: releaseSha.slice(0, 9) },
    { APP_VERSION: releaseSha.toUpperCase() },
    { APP_VERSION: `${releaseSha}\n` },
    { APP_VERSION: `../${releaseSha.slice(3)}` },
  ])('leaves a build that is not a release to Nuxt: %j', (env) => {
    expect(releaseBuildId(env)).toBeUndefined()
  })
})

describe('SWR stale-while-revalidate window', () => {
  // Nitro appends a bare `stale-while-revalidate` unless `staleMaxAge` is set
  // (nitropack/dist/runtime/internal/cache.mjs). RFC 5861 requires a
  // delta-seconds argument, and a valueless directive lets shared caches replay
  // an expired document indefinitely. Stale marketing HTML references hashed
  // /_nuxt chunks that no longer exist in the running image, which is what
  // surfaces as "Failed to fetch dynamically imported module" for crawlers.
  //
  // The bound is applied to Nitro's resolved rules, so these cases use the
  // post-normalization shape (`cache: {swr: true, maxAge}`) rather than the
  // `swr: 3600` shorthand authored in nuxt.config.
  it('bounds an SWR rule that has no window yet', () => {
    const rules = { '/': { swr: 3600, cache: { swr: true, maxAge: 3600 } } }
    expect(boundSwrStaleWindow(rules)).toBe(1)
    expect(rules['/'].cache).toEqual({ swr: true, maxAge: 3600, staleMaxAge: 600 })
  })

  it('covers rules that never passed through the nuxt.config literal', () => {
    // `experimental.inlineRouteRules` lets pages declare their own rules, and
    // Nuxt mirrors each one onto a generated payload route.
    const rules = {
      '/about': { swr: 3600, cache: { swr: true, maxAge: 3600 } },
      '/about/_payload.json': { swr: 3600, cache: { swr: true, maxAge: 3600 } },
    }
    expect(boundSwrStaleWindow(rules)).toBe(2)
    for (const rule of Object.values(rules)) {
      expect(rule.cache.staleMaxAge).toBe(600)
    }
  })

  it('leaves routes that opted out of response caching untouched', () => {
    const rules = {
      '/templates/**': { swr: false, cache: false as const },
      '/_nuxt/**': { headers: { 'Cache-Control': immutable } },
      '/some-redirect': { redirect: { to: '/', statusCode: 301 } },
    }
    const snapshot = structuredClone(rules)
    expect(boundSwrStaleWindow(rules as never)).toBe(0)
    expect(rules).toEqual(snapshot)
  })

  it('never overrides an explicitly authored window', () => {
    const rules = { '/blog/**': { cache: { swr: true, maxAge: 3600, staleMaxAge: 30 } } }
    expect(boundSwrStaleWindow(rules)).toBe(0)
    expect(rules['/blog/**'].cache.staleMaxAge).toBe(30)
  })

  it('tolerates an absent or empty rule set', () => {
    expect(boundSwrStaleWindow(undefined)).toBe(0)
    expect(boundSwrStaleWindow({})).toBe(0)
  })

  it('is wired into the build for every SWR route', () => {
    // Guards the hook itself: without it the bound never reaches the output,
    // and nothing else in the config applies `staleMaxAge`.
    const source = readFileSync(resolve(__dirname, '../../nuxt.config.ts'), 'utf8')
    expect(source).toMatch(/'nitro:build:before'\s*\(nitro\)\s*\{[\s\S]*?boundSwrStaleWindow\(/)
  })
})
