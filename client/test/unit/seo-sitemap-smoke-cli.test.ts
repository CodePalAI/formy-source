import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  INDEXABLE_STATIC_MARKETING_PATHS,
  PUBLISHED_INTEGRATION_PATHS,
  isNoindexedMarketingPath,
  isPrunedTemplateIndustrySlug,
  isPrunedTemplateTypeSlug,
  pathIsIndexableMarketingRoute,
} from '../../lib/seo/indexability-contract.js'
import { blogPosts } from '../../data/seo/blog-posts.js'
import { indexableComparePages } from '../../data/seo/comparison-pages.js'
import { solutionPages } from '../../data/seo/solution-pages.js'
import templateIndustries from '../../data/forms/templates/industries.json'
import templateTypes from '../../data/forms/templates/types.json'
import { expectedDocumentLanguage } from '../../scripts/seo-sitemap-smoke.mjs'

// The nightly runs the smoke as a CLI, where `isMain` is true and the script awaits its own run at the top level.
// Every top-level const a check reads must be initialized before that await, or each URL fails with "Cannot access
// ... before initialization", which the worker's catch reports as "uncaught" (FORMY-NIGHTLY-SMOKE-TDZ, 22 Nov
// 2026). Importing the module never runs that path, so this test runs the CLI itself against a local origin that
// serves a sitemap with every contract URL, the /sitemap page and a clean page at each URL.

const CLIENT_DIR = resolve(__dirname, '../..')
const SCRIPT = resolve(CLIENT_DIR, 'scripts/seo-sitemap-smoke.mjs')

// The URLs the script requires the sitemap to advertise (its requiredPaths), from the same sources.
const requiredPaths: string[] = [
  ...INDEXABLE_STATIC_MARKETING_PATHS,
  ...PUBLISHED_INTEGRATION_PATHS,
  ...solutionPages.map(page => `/solutions/${page.slug}`).filter(path => !isNoindexedMarketingPath(path)),
  ...indexableComparePages.map(page => `/compare/${page.slug}`),
  ...blogPosts.map(post => `/blog/${post.slug}`).filter(path => !isNoindexedMarketingPath(path)),
  ...Object.values(templateTypes as Record<string, { slug: string }>).filter(type => !isPrunedTemplateTypeSlug(type.slug)).map(type => `/templates/types/${type.slug}`),
  ...Object.values(templateIndustries as Record<string, { slug: string }>).filter(industry => !isPrunedTemplateIndustrySlug(industry.slug)).map(industry => `/templates/industries/${industry.slug}`),
]

const escapeHtml = (value: string) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

function page(origin: string, path: string, body = ''): string {
  const language = expectedDocumentLanguage(path) ?? { lang: 'he-IL', dir: 'rtl' }
  const english = language.lang === 'en'
  const title = english ? 'Example page' : 'עמוד לדוגמה'
  const description = english ? 'A short description of an example page.' : 'תיאור קצר של עמוד לדוגמה לבדיקת הסקריפט.'
  return `<!doctype html><html lang="${language.lang}" dir="${language.dir}"><head><title>${title}</title>`
    + `<meta name="description" content="${description}"><link rel="canonical" href="${escapeHtml(`${origin}${path}`)}"></head>`
    + `<body><h1>${title}</h1>${body}</body></html>`
}

async function startFixtureOrigin() {
  const paths = [...new Set(['/', '/sitemap', ...requiredPaths])]
  let origin = ''
  const server = createServer((request, response) => {
    const path = new URL(request.url ?? '/', origin).pathname
    if (path === '/sitemap.xml') {
      const urls = paths.map(item => `<url><loc>${escapeHtml(`${origin}${item}`)}</loc><lastmod>2026-11-20T00:00:00Z</lastmod></url>`)
      response.writeHead(200, { 'content-type': 'application/xml; charset=utf-8' })
      response.end(`<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.join('')}</urlset>`)
      return
    }
    if (!paths.includes(path)) {
      response.writeHead(404, { 'content-type': 'text/plain' })
      response.end('not found')
      return
    }
    const links = path === '/sitemap'
      ? paths.filter(item => pathIsIndexableMarketingRoute(item)).map(item => `<a href="${escapeHtml(item)}">${escapeHtml(item)}</a>`).join('')
      : ''
    response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
    response.end(page(origin, path, links))
  })
  await new Promise<void>(done => server.listen(0, '127.0.0.1', done))
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  return { origin, close: () => new Promise<void>(done => server.close(() => done())) }
}

function runCli(origin: string) {
  return new Promise<{ code: number | null, output: string }>((done) => {
    const child = spawn(process.execPath, [SCRIPT, '--origin', origin, '--max-urls', '20', '--concurrency', '4', '--timeout', '5000'], {
      cwd: CLIENT_DIR,
      env: { ...process.env, NUXT_PUBLIC_APP_URL: '', SEO_SMOKE_ORIGIN: '', SEO_SMOKE_FETCH_ORIGIN: '', SEO_SMOKE_REQUEST_HOST: '' },
    })
    let output = ''
    child.stdout.on('data', (chunk) => { output += chunk })
    child.stderr.on('data', (chunk) => { output += chunk })
    child.on('close', code => done({ code, output }))
  })
}

describe('seo-sitemap-smoke as a CLI', () => {
  it('checks every picked URL with all its constants initialized, and passes a clean origin', async () => {
    const fixture = await startFixtureOrigin()
    try {
      const { code, output } = await runCli(fixture.origin)
      expect(output).not.toMatch(/before initialization|uncaught:/)
      expect(output).toMatch(/\[seo-smoke\] OK — \d+ URLs passed all checks/)
      expect(code, output).toBe(0)
    }
    finally {
      await fixture.close()
    }
  }, 60000)
})
