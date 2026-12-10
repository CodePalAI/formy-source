import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createApp, defineEventHandler, getRequestURL, setHeaders, setResponseStatus, toWebHandler } from 'h3'
import { createSiteConfigStack, envSiteConfig } from 'site-config-stack'
import { createRouter, toRouteMatcher } from 'radix3'
import { defu } from 'defu'
import type { NitroRouteRules } from 'nitropack/types'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { getDomain } from '../../server/utils/domain.js'
import { LEGACY_MARKETING_REDIRECTS, NOINDEXED_MARKETING_PATHS, PRUNED_TEMPLATE_TYPE_PATHS, buildRobotsTxt, pathIsIndexableMarketingRoute } from '../../lib/seo/indexability-contract.js'
import sitemap from '../../sitemap.js'

vi.mock('../../runtimeConfig', () => ({ default: {} }))
vi.mock('../../lib/ensure-server-local-storage', () => ({}))

let robotsHandler
let redirectHandler
let apiSitemapHandler
let indexingResponseHook
let renderResponseHook
let config
let routeMatcher: ReturnType<typeof toRouteMatcher<NitroRouteRules>>

beforeAll(async () => {
  vi.stubEnv('NUXT_PUBLIC_APP_URL', 'https://formy.co.il')
  vi.stubGlobal('defineNuxtConfig', <T>(value: T) => value)
  const { default: nuxtConfig } = await import('../../nuxt.config')
  if (!nuxtConfig.routeRules) throw new Error('Nuxt routeRules are required for the redirect contract')
  routeMatcher = toRouteMatcher(createRouter<NitroRouteRules>({ routes: nuxtConfig.routeRules }))
  vi.stubGlobal('defineEventHandler', defineEventHandler)
  vi.stubGlobal('defineNitroPlugin', (plugin) => plugin)
  robotsHandler = (await import('../../server/routes/robots.txt.js')).default
  redirectHandler = (await import('../../server/middleware/canonical-marketing-redirect.js')).default
  apiSitemapHandler = (await import('../../server/routes/__sitemap__/api-urls.get.js')).default
  const plugin = (await import('../../server/plugins/seo-indexability.js')).default
  plugin({ hooks: { hook: (name, handler) => {
    expect(name).toBe('beforeResponse')
    indexingResponseHook = handler
  } } })
  const embeddable = (await import('../../server/plugins/embeddable.js')).default
  embeddable({ hooks: { hook: (name, handler) => {
    expect(name).toBe('render:response')
    renderResponseHook = handler
  } } })
})

beforeEach(() => {
  config = { public: { env: 'production', appUrl: 'https://formy.co.il', apiBase: '' }, privateApiBase: null }
  vi.stubGlobal('useRuntimeConfig', () => config)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

afterAll(() => {
  vi.unstubAllEnvs()
})

function request(handler, path: string, { host = 'formy.co.il', method = 'GET', headers = {}, withRouteRules = false } = {}) {
  const app = createApp({ onBeforeResponse: indexingResponseHook })
  if (withRouteRules) {
    app.use(defineEventHandler((event) => {
      // Match Nitro's most-specific-first merge, including inherited headers.
      const rules: NitroRouteRules = defu({}, ...routeMatcher.matchAll(getRequestURL(event).pathname).reverse())
      if (rules.headers) setHeaders(event, rules.headers)
    }))
  }
  app.use(handler).use(defineEventHandler(() => 'unmodified'))
  return toWebHandler(app)(new Request(`https://${host}${path}`, {
    method,
    headers: { host, 'x-forwarded-proto': 'https', ...headers },
  }))
}

function renderedRequest(path: string, options = {}, headers = {}) {
  return request(defineEventHandler((event) => {
    const response = { headers: { ...headers }, body: 'rendered page' }
    renderResponseHook(response, { event })
    setHeaders(event, response.headers)
    return response.body
  }), path, options)
}

describe('canonical marketing HTTP redirects', () => {
  it.each(Object.entries(LEGACY_MARKETING_REDIRECTS))(
    'serves %s as a header-clean 301 with the actual Nuxt route rules',
    async (source, destination) => {
      for (const method of ['GET', 'HEAD']) {
        for (const suffix of ['', '/', '?ref=internal&utm_source=google', '/?ref=internal&utm_source=google']) {
          const response = await request(redirectHandler, `${source}${suffix}`, { method, withRouteRules: true })
          expect(response.status, `${method} ${source}${suffix}`).toBe(301)
          expect(response.headers.get('location')).toBe(`${destination}${suffix.includes('?') ? '?utm_source=google' : ''}`)
          expect(response.headers.get('x-robots-tag')).toBeNull()
          expect(response.headers.get('vary')).toContain('X-Forwarded-Host')
        }
        const target = await request(redirectHandler, destination, { method, withRouteRules: true })
        expect(target.status).toBe(200)
        expect(target.headers.has('location')).toBe(false)
        // A destination out of the index for now (allowNoindexTarget) keeps its own noindex.
        if (NOINDEXED_MARKETING_PATHS.includes(destination)) expect(target.headers.get('x-robots-tag')).toBe('noindex, follow')
        else expect(target.headers.get('x-robots-tag')).toBeNull()
      }
    },
  )

  it.each(['/admin', '/login', '/register', '/welcome', '/forms/create', '/templates/my-templates', ...PRUNED_TEMPLATE_TYPE_PATHS])(
    'preserves intentional noindex rules on %s',
    async (path) => {
      const response = await request(redirectHandler, path, { withRouteRules: true })
      expect(response.headers.get('x-robots-tag')).toContain('noindex')
    },
  )

  it.each(['GET', 'HEAD'])('keeps preview restrictions on marketing redirects for %s', async (method) => {
    const response = await request(redirectHandler, '/ai-form-builder', {
      host: 'preview.formy.co.il', method, withRouteRules: true,
    })
    expect(response.status).toBe(301)
    expect(response.headers.get('location')).toBe('/features/ai-form-builder')
    expect(response.headers.get('x-robots-tag')).toBe('noindex, nofollow')
    expect(response.headers.get('cache-control')).toBe('private, no-store')
  })

  it('keeps the AI alias in the shared redirect flow instead of an earlier inline route rule', () => {
    const source = readFileSync(resolve(__dirname, '../../pages/ai-form-builder.vue'), 'utf8')
    expect(source).not.toContain('defineRouteRules(')
    expect(source).toContain('canonicalMarketingLocation(route.fullPath)')
  })

  it.each(['GET', 'HEAD'])('permanently normalizes slashes, legacy aliases and ref for %s', async (method) => {
    const response = await request(redirectHandler, '/blog/how-to-digitally-sign-pdf-document/?ref=internal&utm_source=google', { method })
    expect(response.status).toBe(301)
    expect(response.headers.get('location')).toBe('/blog/how-to-sign-a-pdf?utm_source=google')
  })

  it.each([
    ['/templates/contact-form-template', '/templates/simple-contact-form-template'],
    ['/templates/customer-feedback-form-template', '/templates/customer-feedback-and-survey-form-template'],
    ['/solutions/appointment-scheduling', '/features/appointment-booking'],
    ['/templates/types/pharmacy_forms', '/templates'],
  ])('recovers the reported %s URL in one hop', async (source, destination) => {
    for (const method of ['GET', 'HEAD']) {
      for (const suffix of ['', '/?ref=internal&utm_source=google']) {
        const response = await request(redirectHandler, `${source}${suffix}`, { method })
        expect(response.status).toBe(301)
        expect(response.headers.get('location')).toBe(`${destination}${suffix ? '?utm_source=google' : ''}`)
      }
      const canonical = await request(redirectHandler, destination, { method })
      expect(canonical.headers.has('location')).toBe(false)
    }
  })

  // Lane H, batch H1b (2026-11-18): the blog's form-systems comparison merged
  // into the comparisons hub, in one hop, and the hub stays indexable.
  it('answers the merged form-systems comparison with one 301 to the indexable comparisons hub', async () => {
    const source = '/blog/digital-form-systems-comparison'
    expect(LEGACY_MARKETING_REDIRECTS[source]).toBe('/compare')
    expect(LEGACY_MARKETING_REDIRECTS).not.toHaveProperty('/compare')
    for (const method of ['GET', 'HEAD']) {
      for (const suffix of ['', '/', '?ref=internal&utm_source=google']) {
        const response = await request(redirectHandler, `${source}${suffix}`, { method, withRouteRules: true })
        expect(response.status, `${method} ${source}${suffix}`).toBe(301)
        expect(response.headers.get('location')).toBe(suffix.includes('?') ? '/compare?utm_source=google' : '/compare')
        expect(response.headers.get('x-robots-tag')).toBeNull()
      }
      const hub = await request(redirectHandler, '/compare', { method, withRouteRules: true })
      expect(hub.status).toBe(200)
      expect(hub.headers.has('location')).toBe(false)
      expect(hub.headers.get('x-robots-tag')).toBeNull()
    }
    expect(pathIsIndexableMarketingRoute('/compare')).toBe(true)
    const sitemapPaths = (await sitemap.urls()).map(entry => entry.url)
    expect(sitemapPaths).toContain('/compare')
    expect(sitemapPaths).not.toContain(source)
  })

  // Lane H, compare item 1 (2026-11-21): the Google Forms migration page
  // merged into its comparison, in one hop, and the comparison stays indexable.
  it('answers the merged Google Forms migration page with one 301 to the indexable comparison', async () => {
    const source = '/solutions/google-forms-alternative'
    const target = '/compare/google-forms'
    expect(LEGACY_MARKETING_REDIRECTS[source]).toBe(target)
    expect(LEGACY_MARKETING_REDIRECTS).not.toHaveProperty(target)
    for (const method of ['GET', 'HEAD']) {
      for (const suffix of ['', '/', '?ref=internal&utm_source=google']) {
        const response = await request(redirectHandler, `${source}${suffix}`, { method, withRouteRules: true })
        expect(response.status, `${method} ${source}${suffix}`).toBe(301)
        expect(response.headers.get('location')).toBe(suffix.includes('?') ? `${target}?utm_source=google` : target)
        expect(response.headers.get('x-robots-tag')).toBeNull()
      }
      const comparison = await request(redirectHandler, target, { method, withRouteRules: true })
      expect(comparison.status).toBe(200)
      expect(comparison.headers.has('location')).toBe(false)
      expect(comparison.headers.get('x-robots-tag')).toBeNull()
    }
    expect(pathIsIndexableMarketingRoute(target)).toBe(true)
    const sitemapPaths = (await sitemap.urls()).map(entry => entry.url)
    expect(sitemapPaths).toContain(target)
    expect(sitemapPaths).not.toContain(source)
  })

  // Lane H, batch H3 (2026-11-21): the hidden-costs post merged into the
  // pricing guide, in one hop, and the guide stays indexable.
  it('answers the merged hidden-costs post with one 301 to the indexable pricing guide', async () => {
    const source = '/blog/digital-signature-hidden-costs'
    const target = '/blog/digital-signature-pricing-israel'
    expect(LEGACY_MARKETING_REDIRECTS[source]).toBe(target)
    expect(LEGACY_MARKETING_REDIRECTS).not.toHaveProperty(target)
    for (const method of ['GET', 'HEAD']) {
      for (const suffix of ['', '/', '?ref=internal&utm_source=google']) {
        const response = await request(redirectHandler, `${source}${suffix}`, { method, withRouteRules: true })
        expect(response.status, `${method} ${source}${suffix}`).toBe(301)
        expect(response.headers.get('location')).toBe(suffix.includes('?') ? `${target}?utm_source=google` : target)
        expect(response.headers.get('x-robots-tag')).toBeNull()
      }
      const guide = await request(redirectHandler, target, { method, withRouteRules: true })
      expect(guide.status).toBe(200)
      expect(guide.headers.has('location')).toBe(false)
      expect(guide.headers.get('x-robots-tag')).toBeNull()
    }
    expect(pathIsIndexableMarketingRoute(target)).toBe(true)
    const sitemapPaths = (await sitemap.urls()).map(entry => entry.url)
    expect(sitemapPaths).toContain(target)
    expect(sitemapPaths).not.toContain(source)
  })

  it('uses the public forwarded host behind an internal proxy', async () => {
    const response = await request(redirectHandler, '/pricing/?ref=internal', {
      host: 'client.formy.local',
      headers: { 'x-forwarded-host': 'formy.co.il' },
    })
    expect(response.status).toBe(301)
    expect(response.headers.get('location')).toBe('/pricing')
    expect(response.headers.get('x-robots-tag')).toBeNull()
  })

  it.each([
    ['/pricing/?ref=internal', { method: 'POST' }],
    ['/forms/public-form/?ref=answer', {}],
    ['/verify?ref=SUB-9', {}],
    ['/templates/my-templates?ref=dashboard', {}],
    ['/_nuxt/', {}],
    ['/html/head/title', {}],
    ['/*', {}],
    ['/forms', {}],
    ['/templates/types/pharmacy_forms-extra', {}],
    ['/solutions/appointment-scheduling', { method: 'POST' }],
    ['/templates/contact-form-template', { host: 'customer.example.com' }],
    ['/templates/types/pharmacy_forms', { headers: { 'user-custom-domain': 'customer.example.com' } }],
    ['/pricing/?ref=internal', { host: 'customer.example.com' }],
    ['/pricing/?ref=internal', { headers: { 'user-custom-domain': 'customer.example.com' } }],
  ])('leaves functional requests and customer domains alone: %s %j', async (path, options) => {
    const response = await request(redirectHandler, path, options)
    expect(response.status).toBe(200)
    expect(response.headers.has('location')).toBe(false)
  })
})

describe('host-aware robots.txt', () => {
  it('allows production crawls and varies cached responses by the request host', async () => {
    const response = await request(robotsHandler, '/robots.txt')
    const body = await response.text()
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toContain('text/plain')
    expect(response.headers.get('cache-control')).toBe('public, max-age=3600')
    expect(response.headers.get('vary')).toContain('X-Forwarded-Host')
    expect(body.split('\n').slice(0, 3)).not.toContain('Disallow: /')
    expect(body).toContain('Sitemap: https://formy.co.il/sitemap.xml')
  })

  it.each(['staging.formy.co.il', 'dev.formy.co.il', '[::1]:3000', 'project.amplifyapp.com'])(
    'disallows the entire preview host %s even with production runtime config',
    async (host) => {
      const response = await request(robotsHandler, '/robots.txt', { host })
      const body = await response.text()
      expect(body).toContain('User-agent: *\nDisallow: /')
      expect(body).not.toContain('Allow: /register')
      expect(body).not.toContain('Allow: /forms/create/guest')
    },
  )

  it('does not advertise marketing or open its entry routes on a customer domain', async () => {
    const response = await request(robotsHandler, '/robots.txt', {
      host: 'customer.example.com',
      headers: { 'user-custom-domain': 'customer.example.com' },
    })
    const body = await response.text()
    expect(body).not.toContain('Sitemap:')
    expect(body).not.toContain('Allow: /register')
    expect(body).not.toContain('Allow: /forms/create/guest')
  })

  it('lets production self-hosted crawlers reach respondent forms without advertising marketing pages', async () => {
    config.public.appUrl = 'https://forms.customer.example.com'
    const response = await request(robotsHandler, '/robots.txt', { host: 'forms.customer.example.com' })
    const body = await response.text()
    expect(body).toContain('Allow: /forms/')
    for (const path of ['/_nuxt/', '/_fonts/', '/_font-proxy/', '/fonts/', '/img/', '/icons/', '/widgets/']) {
      expect(body).toContain(`Allow: ${path}`)
    }
    expect(body).toContain('Disallow: /')
    expect(body).toContain('Disallow: /forms/create$')
    expect(body).toContain('Disallow: /forms/*/edit$')
    expect(body).not.toContain('Allow: /register')
    expect(body).not.toContain('Allow: /forms/create/guest')
    expect(body).not.toContain('Sitemap:')
  })

  it('does not open self-hosted development forms to crawlers', async () => {
    config.public.env = 'local'
    config.public.appUrl = 'https://forms.customer.example.com'
    const response = await request(robotsHandler, '/robots.txt', { host: 'forms.customer.example.com' })
    expect(await response.text()).not.toContain('Allow: /forms/')
    const form = await renderedRequest('/forms/public-form', { host: 'forms.customer.example.com' })
    expect(form.headers.get('x-robots-tag')).toBe('noindex, nofollow')
  })

  it('does not promote a configured preview deployment through a production Host header', async () => {
    config.public.appUrl = 'https://staging.formy.co.il'
    const robots = await request(robotsHandler, '/robots.txt')
    expect(await robots.text()).toContain('User-agent: *\nDisallow: /')
    const page = await renderedRequest('/pricing')
    expect(page.headers.get('x-robots-tag')).toBe('noindex, nofollow')
    const form = await renderedRequest('/forms/public-form')
    expect(form.headers.get('x-robots-tag')).toBe('noindex, nofollow')
  })

  it('uses an absolute request origin when appUrl is not configured', async () => {
    config.public.appUrl = ''
    const response = await request(robotsHandler, '/robots.txt')
    expect(await response.text()).toContain('Sitemap: https://formy.co.il/sitemap.xml')
  })

  // The AI-training group (decision log 2026-10-16) depends on the host: Formy's
  // marketing pages on formy.co.il, nothing on hosts that serve only forms.
  it('serves the contract for each host, AI-training crawler group included', async () => {
    const production = await request(robotsHandler, '/robots.txt')
    expect(await production.text()).toBe(buildRobotsTxt({ env: 'production', origin: 'https://formy.co.il' }))

    const customerDomain = await request(robotsHandler, '/robots.txt', {
      host: 'customer.example.com',
      headers: { 'user-custom-domain': 'customer.example.com' },
    })
    expect(await customerDomain.text()).toBe(buildRobotsTxt({ env: 'production', allowEntryCrawling: false }))

    config.public.appUrl = 'https://forms.customer.example.com'
    const selfHosted = await request(robotsHandler, '/robots.txt', { host: 'forms.customer.example.com' })
    expect(await selfHosted.text()).toBe(buildRobotsTxt({ env: 'local', origin: 'https://forms.customer.example.com', formsOnly: true }))
  })

  it('extracts actual domains without treating localhost text in a path as the host', () => {
    expect(getDomain('https://customer.example.com/forms/localhost-survey')).toBe('customer.example.com')
    expect(getDomain('HTTPS://FORMY.CO.IL:443/')).toBe('formy.co.il')
    expect(getDomain('[::1]:3000')).toBe('[::1]')
    expect(getDomain('')).toBe('')
  })
})

describe('cache-safe deployment indexing headers', () => {
  it.each([
    ['/register', 'noindex, follow', '?redirect=/templates/donation-form-template?ref%3Dcompare_jotform&template=donation-form-template'],
    ['/login', 'noindex, follow', '?ref=home_hero_primary'],
    ['/report-abuse', 'noindex, nofollow', '?form=example-form'],
    ['/report-content', 'noindex, nofollow', '?form=example-form'],
    ['/forms/create/guest', 'noindex, nofollow', '?template=donation-form-template&ref=home'],
  ])('reapplies noindex to %s after cached headers without changing navigation', async (path, robots, query) => {
    const handler = defineEventHandler((event) => {
      setHeaders(event, {
        'X-Robots-Tag': 'index, follow',
        'Cache-Control': 'public, max-age=3600',
      })
      const url = getRequestURL(event)
      return `${url.pathname}${url.search}`
    })
    for (const method of ['GET', 'HEAD']) {
      for (const suffix of ['', '/', query, `/${query}`]) {
        const url = `${path}${suffix}`
        const response = await request(handler, url, { method })
        expect(response.status, `${method} ${url}`).toBe(200)
        expect(response.headers.get('x-robots-tag'), `${method} ${url}`).toBe(robots)
        expect(response.headers.get('cache-control')).toBe('public, max-age=3600')
        expect(response.headers.has('location')).toBe(false)
        if (method === 'GET') expect(await response.text()).toBe(url)
      }
    }
  })

  it.each(['/register', '/login', '/forms/create/guest'])('keeps preview policy authoritative for %s', async (path) => {
    const response = await renderedRequest(path, { host: 'preview.formy.co.il' }, {
      'X-Robots-Tag': 'noindex, follow',
      'Cache-Control': 'public, max-age=3600',
    })
    expect(response.headers.get('x-robots-tag')).toBe('noindex, nofollow')
    expect(response.headers.get('cache-control')).toBe('private, no-store')
  })

  it.each(['/register/', '/login', '/report-content?form=example', '/forms/create/guest'])(
    'sets noindex on %s even when rendering did not supply a header',
    async (path) => {
      const response = await renderedRequest(path)
      expect(response.headers.get('x-robots-tag')).toContain('noindex')
    },
  )

  it.each(['/pricing', '/templates/donation-form-template', '/forms/register', '/forms/login', '/forms/create-a-survey'])(
    'does not impose entry-page noindex on %s',
    async (path) => {
      const response = await renderedRequest(path, {}, { 'X-Robots-Tag': 'index, follow' })
      expect(response.headers.get('x-robots-tag')).toBe('index, follow')
    },
  )

  it.each([404, 429, 500, 503])('does not let restored SWR headers cache an HTTP %s response', async (status) => {
    const handler = defineEventHandler((event) => {
      setHeaders(event, { 'cache-control': 's-maxage=3600, stale-while-revalidate' })
      setResponseStatus(event, status)
      return 'unavailable page'
    })
    const response = await request(handler, '/templates/unavailable-template')
    expect(response.status).toBe(status)
    expect(response.headers.get('cache-control')).toBe('no-store')
  })

  it('never inherits marketing SWR on the authenticated template library', () => {
    const source = readFileSync(resolve(__dirname, '../../nuxt.config.ts'), 'utf8')
    // Include nested headers and multiline formatting without reading another route.
    const rule = source.match(/'\/templates\/my-templates':\s*(\{(?:[^{}]|\{[^{}]*\})*\})/)?.[1]
    expect(rule).toBeDefined()
    expect(rule).toContain('swr: false')
    expect(rule).toContain('cache: false')
    expect(rule).toContain("'Cache-Control': 'private, no-store'")
  })

  it('never caches a health-check or preview noindex decision into the production response', async () => {
    const cachedHeaders = { 'cache-control': 'public, max-age=3600' }
    const cachedBody = '<html><head><meta name="robots" content="index, follow"></head></html>'
    const cachedHandler = defineEventHandler((event) => {
      setHeaders(event, cachedHeaders)
      return cachedBody
    })

    for (const host of ['localhost:3000', 'formy.co.il', 'preview.formy.co.il', 'formy.co.il']) {
      const response = await request(cachedHandler, '/pricing', { host })
      expect(await response.text()).toBe(cachedBody)
      expect(response.headers.get('x-robots-tag')).toBe(host === 'formy.co.il' ? null : 'noindex, nofollow')
      expect(response.headers.get('cache-control')).toBe(host === 'formy.co.il' ? 'public, max-age=3600' : 'private, no-store')
      expect(response.headers.get('vary')).toContain('X-Forwarded-Host')
    }
    expect(cachedHeaders).toEqual({ 'cache-control': 'public, max-age=3600' })
  })

  it.each([
    ['/pricing', null],
    ['/pricing', 'index, follow'],
    ['/forms/public-form', null],
    ['/forms/public-form', 'index, follow'],
  ])('keeps deployment noindex authoritative for %s with page robots %s', async (path, robots) => {
    config.public.appUrl = 'https://staging.formy.co.il'
    const handler = defineEventHandler((event) => {
      setHeaders(event, { 'X-Robots-Tag': 'index, follow' })
      return `<html><head>${robots ? `<meta name="robots" content="${robots}">` : ''}</head></html>`
    })

    const response = await request(handler, path, { host: 'staging.formy.co.il' })
    expect(response.headers.get('x-robots-tag')).toBe('noindex, nofollow')
    expect(response.headers.get('cache-control')).toBe('private, no-store')
  })

  it('preserves a page-specific noindex on an otherwise indexable production host', async () => {
    const handler = defineEventHandler((event) => {
      setHeaders(event, { 'X-Robots-Tag': 'noindex, follow' })
      return 'private form'
    })
    const response = await request(handler, '/forms/public-form')
    expect(response.headers.get('x-robots-tag')).toBe('noindex, follow')
  })

  it('does not infer a customer form indexing policy from a customer subdomain name', async () => {
    const response = await request(defineEventHandler(() => 'public form'), '/forms/public-form', {
      host: 'staging.customer.example.com',
      headers: { 'user-custom-domain': 'staging.customer.example.com' },
    })
    expect(response.headers.get('x-robots-tag')).toBeNull()
  })

  it('preserves opt-in respondent indexing on a self-hosted origin', async () => {
    config.public.appUrl = 'https://forms.customer.example.com'
    const response = await request(defineEventHandler(() => 'public form'), '/forms/create-a-survey', {
      host: 'forms.customer.example.com',
    })
    expect(response.headers.get('x-robots-tag')).toBeNull()
  })

  it('does not reintroduce self-hosted noindex during the earlier rendering hook', async () => {
    config.public.appUrl = 'https://forms.customer.example.com'
    const response = await renderedRequest('/forms/public-form', { host: 'forms.customer.example.com' })
    expect(response.headers.get('x-robots-tag')).toBeNull()
    // A public form stays embeddable anywhere: only the baseline CSP, no frame-ancestors.
    expect(response.headers.get('content-security-policy')).toBe("object-src 'none'; base-uri 'self'")
    expect(response.headers.get('content-security-policy')).not.toContain('frame-ancestors')
    expect(response.headers.get('x-frame-options')).toBeNull()
  })

  it('preserves restrictive form headers through both rendering and final-response hooks', async () => {
    const response = await renderedRequest('/forms/public-form', {}, { 'X-Robots-Tag': 'noindex, follow' })
    expect(response.headers.get('x-robots-tag')).toBe('noindex, follow')
  })

  it('still blocks self-hosted application routes and preview respondent forms', async () => {
    config.public.appUrl = 'https://forms.customer.example.com'
    const application = await request(defineEventHandler(() => 'editor'), '/forms/create', {
      host: 'forms.customer.example.com',
    })
    expect(application.headers.get('x-robots-tag')).toBe('noindex, nofollow')
    const preview = await request(defineEventHandler(() => 'public form'), '/forms/create-a-survey', {
      host: 'localhost:3000',
    })
    expect(preview.headers.get('x-robots-tag')).toBe('noindex, nofollow')
  })
})

describe('runtime API sitemap wiring', () => {
  it('keeps the API source present when the image is built without an API URL', async () => {
    expect(sitemap.sources).toEqual(['/__sitemap__/api-urls'])
    const entries = [{ url: '/forms/public-form', lastmod: '2026-08-01T00:00:00.000Z' }]
    const fetch = vi.fn().mockResolvedValue(entries)
    vi.stubGlobal('$fetch', fetch)
    config.privateApiBase = 'http://api.formy.local/api/'

    const response = await request(apiSitemapHandler, '/__sitemap__/api-urls')
    expect(await response.json()).toEqual(entries)
    expect(fetch).toHaveBeenCalledWith('http://api.formy.local/api/sitemap-urls', { timeout: 5000, retry: 1 })
    expect(response.headers.get('x-robots-tag')).toBe('noindex, nofollow')
    expect(response.headers.get('cache-control')).toBe('private, no-store')
  })

  it('resolves a relative API base against the configured app origin', async () => {
    const fetch = vi.fn().mockResolvedValue([])
    vi.stubGlobal('$fetch', fetch)
    config.public.apiBase = '/api'
    await request(apiSitemapHandler, '/__sitemap__/api-urls')
    expect(fetch).toHaveBeenCalledWith('https://formy.co.il/api/sitemap-urls', expect.any(Object))
  })

  it('does not invent a source when no backend is configured', async () => {
    const fetch = vi.fn()
    vi.stubGlobal('$fetch', fetch)
    expect(await (await request(apiSitemapHandler, '/__sitemap__/api-urls')).json()).toEqual([])
    expect(fetch).not.toHaveBeenCalled()
  })

  it('reports malformed upstream data instead of silently treating it as an empty catalogue', async () => {
    vi.stubGlobal('$fetch', vi.fn().mockResolvedValue({ error: 'unavailable' }))
    config.public.apiBase = '/api'
    const response = await request(apiSitemapHandler, '/__sitemap__/api-urls')
    expect(response.status).toBe(502)
  })

  it.skipIf(!existsSync(resolve(__dirname, '../../../infra/terraform/service_client.tf')))('pins production site config using the variables its runtime module actually reads', () => {
    const source = readFileSync(resolve(__dirname, '../../../infra/terraform/service_client.tf'), 'utf8')
    expect(source).toContain('{ name = "NUXT_SITE_URL", value = "https://${var.domain_name}" }')
    expect(source).toContain('{ name = "NUXT_SITE_INDEXABLE", value = "true" }')
    const stack = createSiteConfigStack()
    stack.push({ _priority: -3, indexable: false, url: 'http://localhost:3000' })
    stack.push({ _priority: 0, ...envSiteConfig({ NUXT_SITE_URL: 'https://formy.co.il', NUXT_SITE_INDEXABLE: 'true' }) })
    expect(stack.get()).toMatchObject({ url: 'https://formy.co.il', indexable: true })
  })
})
