import { readFileSync, readdirSync, statSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

// WHY THIS EXISTS
// ───────────────────────────────────────────────────────────────────────────
// seo-internal-link-graph guards links *between marketing pages*: it only
// inspects a target when `isAudited(to)` is true, i.e. the target sits under
// /features, /solutions, /compare, /blog, /tools, /templates or /integrations.
// Every other internal link — app routes like /home, /pricing, /forms/create —
// is skipped, so a link to a route that does not exist at all is invisible to
// it.
//
// That hole shipped a real defect: the Slack and Zapier integration pages both
// linked their step-1 "open the Formy dashboard" anchor at `/forms`, which is
// not a route (the dashboard is `/home`). Every logged-out reader following the
// first instruction on those pages hit a 404. The Webhook and Discord bodies,
// written against the same copy, correctly used `/home`.
//
// This guard resolves internal link literals against the ACTUAL page tree, so
// a typo'd or renamed route fails CI wherever it points.
const clientRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..')

const walk = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const p = resolve(dir, name)
    return statSync(p).isDirectory() ? walk(p) : [p]
  })

// Build the route table from pages/**, mirroring Nuxt's file-based routing.
const buildRoutes = () => {
  const pagesDir = resolve(clientRoot, 'pages')
  const staticRoutes = new Set<string>()
  const dynamicRoutes: RegExp[] = []

  for (const file of walk(pagesDir)) {
    if (!file.endsWith('.vue')) continue
    let route = file.slice(pagesDir.length).replace(/\.vue$/, '')
    route = route.replace(/\/index$/, '') || '/'

    if (route.includes('[')) {
      // A catch-all (pages/[...all].vue) is the 404 fallback, not a
      // destination. Counting it would make every possible path "resolve" and
      // silently turn this guard into a no-op.
      if (route.includes('[...')) continue
      // /templates/[slug] -> ^/templates/[^/]+$
      const pattern = route.replace(/\[[^\]]+\]/g, '[^/]+')
      dynamicRoutes.push(new RegExp(`^${pattern}$`))
      continue
    }
    staticRoutes.add(route)
  }
  return { staticRoutes, dynamicRoutes }
}

const { staticRoutes, dynamicRoutes } = buildRoutes()

// Routes served outside pages/** (server routes, static files in public/, and
// external redirect endpoints). Anything added here is a deliberate exemption.
const NON_PAGE_ROUTES = new Set(['/sitemap.xml', '/robots.txt'])

const resolvesToRoute = (path: string): boolean => {
  const clean = path.split('#')[0].split('?')[0].replace(/\/$/, '') || '/'
  if (NON_PAGE_ROUTES.has(clean)) return true
  // Static assets shipped from public/ (PDF samples, images, downloads).
  if (/\.[a-z0-9]{2,5}$/i.test(clean)) return true
  if (staticRoutes.has(clean)) return true
  return dynamicRoutes.some((re) => re.test(clean))
}

// Surfaces scanned: the sitewide chrome plus the integration bodies. These are
// the files whose links are rendered for logged-out visitors and crawlers.
const scanDirs = [
  'components/pages/integrations',
  'components/global',
  'components/landing',
]

// Links are written two ways in this codebase: as template attributes
// (`to="/home"`, `href="/pricing"`) and as JS object literals in declarative
// nav arrays (`{ to: '/solutions', label: … }`). Match both, or the sitewide
// chrome — where most links actually live — goes unscanned.
const linkPatterns = [
  /(?:\bto|\bhref)\s*=\s*"(\/[^"{}]*)"/g,
  /\bto:\s*'(\/[^']*)'/g,
  /\bto:\s*"(\/[^"]*)"/g,
]

const collected = scanDirs.flatMap((rel) => {
  const dir = resolve(clientRoot, rel)
  return walk(dir)
    .filter((f) => f.endsWith('.vue'))
    .flatMap((file) => {
      const src = readFileSync(file, 'utf8')
      const hits: { file: string; link: string }[] = []
      for (const pattern of linkPatterns) {
        for (const m of src.matchAll(pattern)) {
          hits.push({ file: file.slice(clientRoot.length + 1), link: m[1] })
        }
      }
      return hits
    })
})

describe('internal link targets resolve to real routes', () => {
  it('scans a meaningful population of links (the guard is not a no-op)', () => {
    expect(collected.length).toBeGreaterThan(20)
  })

  it('points every internal link at a route that exists', () => {
    const broken = collected
      .filter((row) => !resolvesToRoute(row.link))
      .map((row) => `${row.file} -> ${row.link}`)
      .sort()

    expect([...new Set(broken)]).toEqual([])
  })
})
