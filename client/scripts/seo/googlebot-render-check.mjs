#!/usr/bin/env node
// Renders public pages the way Google's Web Rendering Service does (Googlebot
// UA, 1024x10000 viewport) while failing JavaScript chunks, and reports what
// the renderer ends up with: the final URL, the robots meta, the canonical
// and whether the server-rendered content survived.
//
// A chunk the renderer skips or fails to fetch must never turn an indexable,
// server-rendered page into a redirect to "/" or a noindex error page. That
// is what Search Console reported as "Page with redirect" and "Excluded by
// noindex" for pages whose server HTML was fine.
//
//   node scripts/seo/googlebot-render-check.mjs \
//     [--base https://formy.co.il] [--canonical-base https://formy.co.il] [--paths /a,/b] \
//     [--modes baseline,route-chunk,startup-chunks,late-chunks] [--assert] [--out result.json]
//
// or `npm run audit:seo:render -- <the same options>` from client/.
//
// Modes:
//   baseline        no request is failed.
//   route-chunk     the page component chunk of the requested route fails, so
//                   the initial client navigation cannot resolve.
//   startup-chunks  every JavaScript chunk the server HTML does not preload
//                   fails while the app is starting, before it mounts: plugin
//                   imports and route middleware.
//   late-chunks     every JavaScript chunk the server HTML does not preload
//                   fails: route middleware, plugin imports, lazy components
//                   and link prefetches.
//
// --assert exits non-zero unless every render keeps the requested URL without
// navigating or reloading, has no noindex, keeps a self canonical, and still
// shows the server-rendered <h1> and at least 90% of the text the page's
// <main> shows with JavaScript off. The canonical is expected on
// --canonical-base (default: --base), so a local production build can be
// checked against the public origin it renders canonicals for.

import { createRequire } from 'node:module'
import { writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const clientDir = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const require = createRequire(resolve(clientDir, 'package.json'))
const { chromium } = require('@playwright/test')

export const GOOGLEBOT_UA = 'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; Googlebot/2.1; +http://www.google.com/bot.html) Chrome/141.0.0.0 Safari/537.36'
const DEFAULT_PATHS = [
  '/templates/employee-onboarding-form-template',
  '/features/conversion-tracking',
  '/templates/types/donation_forms',
  '/templates/customer-complaint-form-template',
]
const DEFAULT_MODES = ['baseline', 'route-chunk', 'startup-chunks', 'late-chunks']
const VIEWPORT = { width: 1024, height: 10000 }
// Share of the server-rendered main text a render must still show.
const MIN_MAIN_TEXT_KEPT = 0.9

function parseArgs(argv) {
  const args = { base: process.env.RENDER_CHECK_BASE_URL || 'https://formy.co.il', canonicalBase: null, paths: DEFAULT_PATHS, modes: DEFAULT_MODES, assert: false, out: null, settleMs: 4000 }
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    const next = () => argv[++i]
    if (arg === '--base') args.base = next()
    else if (arg === '--canonical-base') args.canonicalBase = next()
    else if (arg === '--paths') args.paths = next().split(',').map((p) => p.trim()).filter(Boolean)
    else if (arg === '--modes') args.modes = next().split(',').map((m) => m.trim()).filter(Boolean)
    else if (arg === '--assert') args.assert = true
    else if (arg === '--out') args.out = next()
    else if (arg === '--settle-ms') args.settleMs = Number(next())
    else throw new Error(`Unknown argument: ${arg}`)
  }
  args.base = args.base.replace(/\/+$/, '')
  args.canonicalBase = (args.canonicalBase || args.base).replace(/\/+$/, '')
  return args
}

const chunkName = (url) => {
  try {
    const { pathname } = new URL(url)
    return pathname.includes('/_nuxt/') ? pathname.slice(pathname.lastIndexOf('/') + 1) : null
  } catch {
    return null
  }
}

const pathOf = (url) => {
  try {
    return new URL(url).pathname
  } catch {
    return url
  }
}

const textOf = (html, re) => (html.match(re)?.[1] || '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim()

function readServerHtml(html, pageUrl) {
  const entry = html.match(/<script[^>]+type="module"[^>]+src="([^"]+)"/)?.[1] || null
  const preloaded = new Set()
  for (const match of html.matchAll(/<link[^>]+rel="modulepreload"[^>]+href="([^"]+)"/g)) {
    const name = chunkName(new URL(match[1], pageUrl).href)
    if (name) preloaded.add(name)
  }
  if (entry) preloaded.add(chunkName(new URL(entry, pageUrl).href))
  return {
    entry: entry ? new URL(entry, pageUrl).href : null,
    preloaded,
    robots: [...html.matchAll(/<meta[^>]+name="robots"[^>]+content="([^"]*)"/g)].map((m) => m[1]),
    canonical: html.match(/<link[^>]+rel="canonical"[^>]+href="([^"]+)"/)?.[1] || null,
    h1: textOf(html, /<h1[^>]*>([\s\S]*?)<\/h1>/),
  }
}

// Nuxt's route table lives in the entry chunk as
// {name:"…",path:"/templates/:slug()",…component:()=>L(()=>import("./X.js")…)}.
function routeChunkFor(entrySource, path) {
  const records = []
  for (const match of entrySource.matchAll(/path:"([^"]*)"/g)) {
    const importMatch = entrySource.slice(match.index, match.index + 600).match(/import\("\.\/([^"]+\.js)"\)/)
    if (importMatch) records.push({ pattern: match[1], chunk: importMatch[1] })
  }
  const toRegExp = (pattern) => new RegExp(`^${pattern
    .replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    .replace(/:[A-Za-z0-9_]+\\\(\\\)/g, '[^/]+')}/?$`)
  const exact = records.find((record) => record.pattern === path)
  if (exact) return exact.chunk
  return records.find((record) => !record.pattern.includes('*') && toRegExp(record.pattern).test(path))?.chunk || null
}

// Runs in the page. Visible text only: innerText skips scripts, styles and
// anything hidden.
function measureMainText() {
  const root = document.querySelector('main') || document.querySelector('#__nuxt') || document.body
  return (root?.innerText || '').replace(/\s+/g, ' ').trim().length
}

// What the server-rendered page shows before any script runs.
async function serverMainText(browser, url) {
  const context = await browser.newContext({ userAgent: GOOGLEBOT_UA, viewport: VIEWPORT, javaScriptEnabled: false })
  const page = await context.newPage()
  try {
    await page.goto(url, { waitUntil: 'load', timeout: 60000 })
    return await page.evaluate(measureMainText)
  } finally {
    await context.close()
  }
}

async function renderOnce(browser, { base, canonicalBase, path, mode, server, entrySource, settleMs }) {
  const url = `${base}${path}`
  const context = await browser.newContext({ userAgent: GOOGLEBOT_UA, viewport: VIEWPORT, serviceWorkers: 'block' })
  const page = await context.newPage()
  const documents = []
  const navigations = []
  const failed = []
  page.on('load', () => documents.push(page.url()))
  // A script navigation can be superseded before it commits (a later reload
  // wins in Chrome), but Google's renderer records the first one as a
  // redirect, so every main-frame navigation request counts.
  page.on('request', (request) => {
    if (request.isNavigationRequest() && request.frame() === page.mainFrame()) navigations.push(request.url())
  })

  const routeChunk = mode === 'route-chunk' ? routeChunkFor(entrySource, path) : null
  if (mode === 'route-chunk' && !routeChunk) throw new Error(`No route chunk found for ${path}`)

  await page.route(/\/_nuxt\/.+\.js(\?.*)?$/, async (route) => {
    const name = chunkName(route.request().url())
    const lazy = !!name && !server.preloaded.has(name)
    let fail = (mode === 'route-chunk' && name === routeChunk) || (mode === 'late-chunks' && lazy)
    // Vue sets __vue_app__ on the root container when the app mounts, after
    // every plugin ran and the initial navigation resolved.
    if (mode === 'startup-chunks' && lazy) {
      fail = !(await page.evaluate(() => !!document.querySelector('#__nuxt')?.__vue_app__).catch(() => false))
    }
    if (fail) {
      failed.push(name)
      return route.abort('failed')
    }
    return route.continue()
  })

  await page.goto(url, { waitUntil: 'load', timeout: 60000 }).catch((error) => documents.push(`goto error: ${error.message}`))
  await page.waitForLoadState('networkidle', { timeout: 20000 }).catch(() => {})
  await page.waitForTimeout(settleMs)
  await page.waitForLoadState('load', { timeout: 20000 }).catch(() => {})

  const rendered = await Promise.all([
    page.evaluate(() => ({
      robots: [...document.querySelectorAll('meta[name="robots"]')].map((el) => el.getAttribute('content')),
      canonical: [...document.querySelectorAll('link[rel="canonical"]')].map((el) => el.getAttribute('href')),
      h1: (document.querySelector('h1')?.textContent || '').replace(/\s+/g, ' ').trim(),
      errorPage: !!document.querySelector('img[src$="/img/icons/plant.png"]'),
    })),
    page.evaluate(measureMainText),
  ])
    .then(([values, mainText]) => ({ ...values, mainText }))
    .catch((error) => ({ robots: [], canonical: [], h1: '', errorPage: false, mainText: 0, evaluateError: error.message }))

  const finalUrl = page.url()
  await context.close()

  const finalPath = pathOf(finalUrl)
  const selfCanonical = `${canonicalBase}${path}`
  const problems = []
  if (finalPath !== path) problems.push(`url changed to ${finalPath}`)
  const strayNavigations = [...new Set(navigations.slice(1).map(pathOf).filter((target) => target !== path))]
  if (strayNavigations.length) problems.push(`navigated to ${strayNavigations.join(', ')}`)
  if (navigations.length > 1) problems.push(`reloaded ${navigations.length - 1}x`)
  if (rendered.robots.some((value) => /noindex/i.test(value || ''))) problems.push(`robots ${rendered.robots.join(' | ')}`)
  if (rendered.canonical.length !== 1 || rendered.canonical[0] !== selfCanonical) problems.push(`canonical ${rendered.canonical.join(' | ') || '(none)'}`)
  if (rendered.errorPage) problems.push('error page shown')
  if (server.h1 && rendered.h1 !== server.h1) problems.push('server-rendered <h1> missing')
  const mainTextKept = !server.mainText || rendered.mainText >= server.mainText * MIN_MAIN_TEXT_KEPT
  if (!mainTextKept) problems.push(`main text ${rendered.mainText} of ${server.mainText} characters`)

  return {
    path,
    mode,
    routeChunk,
    failedRequests: failed.length,
    failedChunks: [...new Set(failed)].slice(0, 12),
    documents,
    navigations,
    finalUrl,
    robots: rendered.robots,
    canonical: rendered.canonical,
    errorPage: rendered.errorPage,
    h1Kept: !server.h1 || rendered.h1 === server.h1,
    h1: rendered.h1,
    ssrH1: server.h1,
    mainText: rendered.mainText,
    ssrMainText: server.mainText,
    mainTextKept,
    ok: problems.length === 0,
    problems,
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2))
  const browser = await chromium.launch()
  const results = []
  try {
    for (const path of args.paths) {
      const pageUrl = `${args.base}${path}`
      const response = await fetch(pageUrl, { headers: { 'user-agent': GOOGLEBOT_UA } })
      const html = await response.text()
      const server = readServerHtml(html, pageUrl)
      if (!server.entry) throw new Error(`No entry script in ${pageUrl} (HTTP ${response.status})`)
      server.mainText = await serverMainText(browser, pageUrl)
      const entrySource = await fetch(server.entry).then((res) => res.text())
      console.log(`\n${path}  (SSR ${response.status}, robots ${server.robots.join(' | ') || '(none)'}, canonical ${server.canonical || '(none)'}, main text ${server.mainText} characters)`)

      for (const mode of args.modes) {
        const result = await renderOnce(browser, { base: args.base, canonicalBase: args.canonicalBase, path, mode, server, entrySource, settleMs: args.settleMs })
        results.push({ ...result, ssrStatus: response.status, ssrRobots: server.robots, ssrCanonical: server.canonical })
        console.log(`  ${result.ok ? 'OK  ' : 'FAIL'} ${mode.padEnd(14)} failed=${String(result.failedRequests).padStart(3)} navigations=${result.navigations.map(pathOf).join(' > ')} final=${result.finalUrl} robots=${result.robots.join(' | ') || '(none)'} canonical=${result.canonical.join(' | ') || '(none)'} main=${result.mainText}/${server.mainText}${result.errorPage ? ' ERROR-PAGE' : ''}${result.h1Kept ? '' : ' H1-LOST'}`)
      }
    }
  } finally {
    await browser.close()
  }

  if (args.out) writeFileSync(args.out, `${JSON.stringify(results, null, 2)}\n`)
  const failures = results.filter((result) => !result.ok)
  console.log(`\n${results.length - failures.length}/${results.length} renders kept the server-rendered page.`)
  if (args.assert && failures.length) process.exit(1)
}

main().catch((error) => {
  console.error(error)
  process.exit(2)
})
