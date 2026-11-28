#!/usr/bin/env node
// Checks the image sitemap against the pages it describes, on a running
// production build (docs/seo/images/README.md, "Checking the image sitemap").
//
// It reads /sitemap_index.xml and every child sitemap, then fetches the
// server-rendered HTML of every URL that has <image:image> entries and checks:
//   - the page answers 200 itself (no redirect) and is not noindex, in a
//     robots meta tag or an X-Robots-Tag header;
//   - every <image:loc> is the src of an <img> with an alt text on that page,
//     exactly: the URL the reader's browser loads, after the CDN rewrite;
//   - no URL lists one image twice or more than 1,000 images (Google's limit);
//   - every listed image on the server's own origin answers 200 with an
//     image type. Images on another origin (the asset CDN) are not fetched.
//
// --all also fetches every other URL in the sitemap and reports, per family,
// the images a page shows with an alt text that its sitemap entry does not
// list. That report is for review and never fails the run: the template
// covers, video posters and the author's portrait are left out on purpose.
//
//   node scripts/seo/sitemap-images-ssr-check.mjs [--base http://localhost:3419]
//     [--origin https://formy.co.il] [--serve] [--cdn https://assets.formy.co.il/br]
//     [--all] [--json report.json] [--concurrency 6] [--no-fetch-images]
//
// --serve starts the production build in .output for the run, at --base, and
// stops it at the end: its app URL is --origin (or --base), its assets are on
// --cdn when given, and its API is NUXT_PUBLIC_API_BASE (https://formy.co.il/api
// by default). Without --serve, the server at --base must already be running.
//
// The sitemap's URLs carry the build's public app URL. When it differs from
// --base, pages and images are fetched from --base with the same path, while
// srcs are still compared as the page's own absolute URLs.
//
// A server whose app URL is not the production one marks every page noindex
// (app.vue and server/plugins/seo-indexability.js), so a page's own noindex
// cannot be told apart there: when the home page is noindex, the run says so
// and checks no page's robots. --origin names the production origin the build
// was made for (its NUXT_PUBLIC_APP_URL): every request then carries that
// host in X-Forwarded-Host and X-Forwarded-Proto, so the server answers as it
// does in production, and the robots check runs.
//
// Exits 1 when a check fails. Run it before a release; CI does not.

import { spawn } from 'node:child_process'
import { existsSync, writeFileSync } from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'

export const MAX_IMAGES_PER_URL = 1000

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0' }

export function decodeEntities(value) {
  return String(value).replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, code) => {
    if (code[0] === '#') {
      const point = code[1] === 'x' || code[1] === 'X' ? Number.parseInt(code.slice(2), 16) : Number.parseInt(code.slice(1), 10)
      return Number.isFinite(point) ? String.fromCodePoint(point) : match
    }
    return ENTITIES[code.toLowerCase()] ?? match
  })
}

function xmlText(value) {
  const text = String(value).trim()
  const cdata = text.match(/^<!\[CDATA\[([\s\S]*)\]\]>$/)
  return cdata ? cdata[1].trim() : decodeEntities(text)
}

// The <loc> of every <sitemap> in an index.
export function parseSitemapIndex(xml) {
  return [...String(xml).matchAll(/<sitemap>([\s\S]*?)<\/sitemap>/g)]
    .map((match) => match[1].match(/<loc>([\s\S]*?)<\/loc>/))
    .filter(Boolean)
    .map((match) => xmlText(match[1]))
}

// Every <url> of a sitemap with its <image:loc> values, in document order.
export function parseSitemapUrls(xml) {
  return [...String(xml).matchAll(/<url>([\s\S]*?)<\/url>/g)].map((match) => {
    const block = match[1]
    const loc = block.match(/<loc>([\s\S]*?)<\/loc>/)
    return {
      loc: loc ? xmlText(loc[1]) : '',
      images: [...block.matchAll(/<image:loc>([\s\S]*?)<\/image:loc>/g)].map((image) => xmlText(image[1])),
    }
  })
}

const ATTRIBUTE = /([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g

function parseAttributes(source) {
  const attributes = {}
  for (const match of String(source).matchAll(ATTRIBUTE)) {
    const name = match[1].toLowerCase()
    if (name in attributes) continue
    const raw = match[2] ?? match[3] ?? match[4]
    attributes[name] = raw === undefined ? '' : decodeEntities(raw)
  }
  return attributes
}

// Every <img> element's src and alt, with the src made absolute against the
// page URL. An element without a src is skipped.
export function parseImages(html, pageUrl) {
  const images = []
  const tag = /<img\b((?:[^>"']|"[^"]*"|'[^']*')*)>/gi
  for (const match of String(html).matchAll(tag)) {
    const attributes = parseAttributes(match[1])
    if (!attributes.src) continue
    let src
    try {
      src = new URL(attributes.src, pageUrl).href
    } catch {
      continue
    }
    images.push({ src, alt: attributes.alt === undefined ? null : attributes.alt.trim() })
  }
  return images
}

// The images a sitemap entry lists that its page does not show as content:
// an image counts only where an <img> loads it with an alt text, since
// alt="" marks decoration, which the sitemap never lists.
export function imagesNotShown(listed, shown) {
  const described = new Set(shown.filter((image) => image.alt).map((image) => image.src))
  return [...listed].filter((image) => !described.has(image))
}

// The robots directives of the page's <meta name="robots"> tags.
export function robotsMeta(html) {
  const directives = []
  for (const match of String(html).matchAll(/<meta\b((?:[^>"']|"[^"]*"|'[^']*')*)>/gi)) {
    const attributes = parseAttributes(match[1])
    if ((attributes.name || '').toLowerCase() === 'robots' && attributes.content) {
      directives.push(attributes.content.toLowerCase())
    }
  }
  return directives.join(', ')
}

// True when robots directives (a meta tag's and the X-Robots-Tag header's,
// joined) keep the page out of the index.
export const robotsNoindex = (directives) => /(?:^|[\s,])(?:noindex|none)(?:$|[\s,])/i.test(String(directives || ''))

// The headers that make a request look like one to `origin` behind the
// production load balancer.
export function forwardedHeaders(origin) {
  if (!origin) return {}
  const url = new URL(origin)
  return { 'x-forwarded-host': url.host, 'x-forwarded-proto': url.protocol.replace(/:$/, '') }
}

// The family a page belongs to in the report: its first path segment.
export function pageFamily(url) {
  const path = new URL(url).pathname
  const segment = path.split('/').filter(Boolean)[0]
  return segment || 'home'
}

export function parseArgs(argv) {
  const args = { base: process.env.SITEMAP_IMAGES_CHECK_BASE || 'http://localhost:3419', origin: null, serve: false, cdn: null, all: false, json: null, concurrency: 6, fetchImages: true }
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--base') args.base = argv[++i]
    else if (arg === '--origin') args.origin = new URL(argv[++i]).origin
    else if (arg === '--serve') args.serve = true
    else if (arg === '--cdn') args.cdn = new URL(argv[++i]).href.replace(/\/+$/, '')
    else if (arg === '--all') args.all = true
    else if (arg === '--json') args.json = argv[++i]
    else if (arg === '--concurrency') args.concurrency = Math.max(1, Number(argv[++i]) || 1)
    else if (arg === '--no-fetch-images') args.fetchImages = false
    else if (arg === '--help' || arg === '-h') {
      console.log('node scripts/seo/sitemap-images-ssr-check.mjs [--base http://localhost:3419] [--origin https://formy.co.il] [--serve] [--cdn https://assets.formy.co.il/br] [--all] [--json report.json] [--concurrency 6] [--no-fetch-images]')
      process.exit(0)
    } else {
      throw new Error(`Unknown option: ${arg}`)
    }
  }
  if (args.cdn && !args.serve) throw new Error('--cdn sets the asset CDN of the server --serve starts, so it needs --serve.')
  args.base = String(args.base).replace(/\/+$/, '')
  return args
}

export function serverEnv(args, base, env = process.env) {
  const port = base.port || (base.protocol === 'https:' ? '443' : '80')
  const api = env.NUXT_PUBLIC_API_BASE || 'https://formy.co.il/api'
  return {
    ...env,
    NUXT_PUBLIC_API_BASE: api,
    NUXT_PRIVATE_API_BASE: env.NUXT_PRIVATE_API_BASE || api,
    NUXT_PUBLIC_APP_URL: args.origin || base.origin,
    ...(args.cdn ? { NUXT_APP_CDN_URL: args.cdn } : {}),
    PORT: port,
    NITRO_PORT: port,
    HOST: base.hostname,
    NITRO_HOST: base.hostname,
  }
}

async function answers(url) {
  try {
    const response = await fetch(url, { redirect: 'manual' })
    await response.body?.cancel()
    return true
  } catch {
    return false
  }
}

async function startServer(args, base) {
  const entry = fileURLToPath(new URL('../../.output/server/index.mjs', import.meta.url))
  if (!existsSync(entry)) throw new Error(`No production build at ${entry}: build first.`)
  if (await answers(`${base.origin}/`)) throw new Error(`Something already answers at ${base.origin}: stop it, or pass another --base.`)
  const env = serverEnv(args, base)
  const server = spawn(process.execPath, [entry], { env, stdio: ['ignore', 'ignore', 'inherit'] })
  const exited = new Promise((resolve) => server.once('exit', (code, signal) => resolve(signal || code)))
  const deadline = Date.now() + 120_000
  while (Date.now() < deadline) {
    const status = await Promise.race([exited, new Promise((resolve) => setTimeout(() => resolve(undefined), 1000))])
    if (status !== undefined) throw new Error(`The server exited (${status}) before it answered.`)
    if (await answers(`${base.origin}/`)) {
      console.log(`Started the build at ${base.origin}, for ${env.NUXT_PUBLIC_APP_URL}${args.cdn ? `, with its assets on ${args.cdn}` : ''}.`)
      return { server, exited }
    }
  }
  server.kill('SIGKILL')
  throw new Error(`The server did not answer at ${base.origin} within two minutes.`)
}

async function stopServer({ server, exited }) {
  if (server.exitCode === null && server.signalCode === null) {
    const timer = setTimeout(() => server.kill('SIGKILL'), 10_000)
    server.kill('SIGTERM')
    await exited
    clearTimeout(timer)
  }
}

async function pool(items, size, worker) {
  const results = new Array(items.length)
  let next = 0
  const run = async () => {
    while (next < items.length) {
      const index = next++
      results[index] = await worker(items[index], index)
    }
  }
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, run))
  return results
}

async function main() {
  const args = parseArgs(process.argv.slice(2))
  const base = new URL(args.base)
  const server = args.serve ? await startServer(args, base) : null
  try {
    const { errors } = await check(args, base)
    if (errors.length) process.exitCode = 1
  } finally {
    if (server) await stopServer(server)
  }
}

/** Runs the checks against the server at `base`, prints what it found and returns the failed checks. */
export async function check(args, base) {
  const fetchUrl = (url) => {
    const target = new URL(url)
    return target.origin === base.origin ? target.href : `${base.origin}${target.pathname}${target.search}`
  }
  const headers = { 'user-agent': 'formy-sitemap-images-ssr-check', ...forwardedHeaders(args.origin) }
  const getText = async (url) => {
    const response = await fetch(fetchUrl(url), { redirect: 'manual', headers })
    return { status: response.status, headers: response.headers, text: await response.text() }
  }
  const robotsOf = (response) => [robotsMeta(response.text), (response.headers.get('x-robots-tag') || '').toLowerCase()]
    .filter(Boolean)
    .join(', ')

  const errors = []
  const fail = (url, message) => errors.push({ url, message })

  // A deployment that marks every page noindex says nothing about one page.
  const home = await getText(`${base.origin}/`)
  const deploymentNoindex = home.status === 200 && robotsNoindex(robotsOf(home)) ? robotsOf(home) : null
  let robotsNotJudged = 0

  const index = await getText(`${base.origin}/sitemap_index.xml`)
  const children = index.status === 200 ? parseSitemapIndex(index.text) : []
  const sitemapUrls = children.length ? children : [`${base.origin}/sitemap.xml`]
  const pages = new Map()
  for (const sitemapUrl of sitemapUrls) {
    const sitemap = await getText(sitemapUrl)
    if (sitemap.status !== 200) {
      fail(sitemapUrl, `sitemap answered ${sitemap.status}`)
      continue
    }
    for (const entry of parseSitemapUrls(sitemap.text)) {
      if (!entry.loc) continue
      const page = pages.get(entry.loc) || { loc: entry.loc, images: [] }
      page.images.push(...entry.images)
      pages.set(entry.loc, page)
    }
  }

  for (const page of pages.values()) {
    const seen = new Set()
    for (const image of page.images) {
      if (!/^https?:\/\//.test(image)) fail(page.loc, `image:loc is not an absolute URL: ${image}`)
      if (seen.has(image)) fail(page.loc, `image listed twice: ${image}`)
      seen.add(image)
    }
    if (page.images.length > MAX_IMAGES_PER_URL) fail(page.loc, `${page.images.length} images, more than ${MAX_IMAGES_PER_URL}`)
  }

  const withImages = [...pages.values()].filter((page) => page.images.length)
  const toFetch = args.all ? [...pages.values()] : withImages
  const unlisted = []
  await pool(toFetch, args.concurrency, async (page) => {
    let response
    try {
      response = await getText(page.loc)
    } catch (error) {
      if (page.images.length) fail(page.loc, `page fetch failed: ${error.message}`)
      return
    }
    const listed = new Set(page.images)
    if (response.status !== 200) {
      if (listed.size) fail(page.loc, `page answered ${response.status}${response.headers.get('location') ? ` -> ${response.headers.get('location')}` : ''}`)
      return
    }
    const robots = robotsOf(response)
    if (listed.size && robotsNoindex(robots)) {
      if (deploymentNoindex) robotsNotJudged++
      else fail(page.loc, `page with images is noindex (${robots})`)
    }
    const shown = parseImages(response.text, page.loc)
    for (const image of imagesNotShown(listed, shown)) {
      fail(page.loc, `image:loc is not the src of an <img> with an alt text on the page: ${image}`)
    }
    const seenUnlisted = new Set()
    for (const image of shown) {
      if (!image.alt || listed.has(image.src) || seenUnlisted.has(image.src)) continue
      seenUnlisted.add(image.src)
      unlisted.push({ url: page.loc, src: image.src, alt: image.alt })
    }
  })

  let imagesFetched = 0
  let imagesOffOrigin = 0
  if (args.fetchImages) {
    const unique = [...new Set(withImages.flatMap((page) => page.images))]
    const appOrigins = new Set([base.origin, args.origin, ...withImages.map((page) => new URL(page.loc).origin)].filter(Boolean))
    await pool(unique, args.concurrency, async (image) => {
      let target
      try {
        target = new URL(image)
      } catch {
        return
      }
      if (!appOrigins.has(target.origin)) {
        imagesOffOrigin++
        return
      }
      const response = await fetch(fetchUrl(image), { redirect: 'manual', headers }).catch((error) => ({ status: 0, error }))
      imagesFetched++
      const type = response.headers?.get('content-type') || ''
      if (response.status !== 200 || !type.startsWith('image/')) {
        fail(image, `image answered ${response.status}${type ? ` (${type})` : ''}`)
      }
      await response.body?.cancel?.()
    })
  }

  const families = {}
  for (const page of pages.values()) {
    const family = pageFamily(page.loc)
    families[family] ||= { urls: 0, urlsWithImages: 0, images: 0, unlisted: 0 }
    families[family].urls++
    if (page.images.length) {
      families[family].urlsWithImages++
      families[family].images += page.images.length
    }
  }
  for (const item of unlisted) families[pageFamily(item.url)].unlisted++

  const total = Object.values(families).reduce((sum, family) => ({
    urls: sum.urls + family.urls,
    urlsWithImages: sum.urlsWithImages + family.urlsWithImages,
    images: sum.images + family.images,
    unlisted: sum.unlisted + family.unlisted,
  }), { urls: 0, urlsWithImages: 0, images: 0, unlisted: 0 })

  console.log(`Sitemaps: ${sitemapUrls.length}, URLs: ${pages.size}, URLs with images: ${withImages.length}, pages fetched: ${toFetch.length}`)
  if (deploymentNoindex) {
    console.log(`Robots not checked: this server marks even its home page noindex (${deploymentNoindex}), so ${robotsNotJudged} noindex page(s) with images say nothing about the pages themselves. Rerun against a build for the production app URL with --origin <that URL>.`)
  }
  console.log('family'.padEnd(16) + 'urls'.padStart(7) + 'with images'.padStart(13) + 'images'.padStart(9) + (args.all ? 'shown, not listed'.padStart(19) : ''))
  for (const [family, counts] of Object.entries(families).sort(([a], [b]) => a.localeCompare(b))) {
    console.log(family.padEnd(16) + String(counts.urls).padStart(7) + String(counts.urlsWithImages).padStart(13) + String(counts.images).padStart(9) + (args.all ? String(counts.unlisted).padStart(19) : ''))
  }
  console.log('total'.padEnd(16) + String(total.urls).padStart(7) + String(total.urlsWithImages).padStart(13) + String(total.images).padStart(9) + (args.all ? String(total.unlisted).padStart(19) : ''))
  if (args.fetchImages) console.log(`Images fetched: ${imagesFetched}, on another origin (not fetched): ${imagesOffOrigin}`)

  if (args.all && unlisted.length) {
    console.log(`\nShown with an alt text but not listed (${unlisted.length}), for review:`)
    for (const item of unlisted) console.log(`  ${new URL(item.url).pathname}  ${item.src}`)
  }

  if (args.json) {
    writeFileSync(args.json, `${JSON.stringify({
      base: base.origin,
      origin: args.origin,
      deploymentNoindex,
      sitemaps: sitemapUrls,
      families,
      total,
      pages: [...pages.values()].filter((page) => page.images.length),
      unlisted: args.all ? unlisted : undefined,
      errors,
    }, null, 2)}\n`)
  }

  if (errors.length) {
    console.log(`\n${errors.length} failed check(s):`)
    for (const error of errors) console.log(`  ${error.url}  ${error.message}`)
  } else {
    console.log(deploymentNoindex
      ? '\nEvery image:loc is the src of an <img> with an alt text on its page, and no page with images is redirected. Robots were not checked (see above).'
      : '\nEvery image:loc is the src of an <img> with an alt text on its page, and no page with images is noindex or redirected.')
  }
  return { errors }
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  main().catch((error) => {
    console.error(error)
    process.exit(1)
  })
}
