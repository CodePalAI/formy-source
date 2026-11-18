// Squash manifests for generate-sitemap-lastmod.mjs.
//
// A batch of work can reach `main` as ONE squashed commit (the SEO + GEO plan
// shipped that way). Squashing drops every per-commit `Lastmod-Neutral: true`
// trailer, so each URL the batch changed only presentationally (a markup
// sweep, a new inbound link, a nav or footer edit) would be dated to the ship
// day although its content did not change. Google honours lastmod only while it
// is consistently accurate, so that one commit would spend the whole sitemap's
// freshness signal.
//
// The squash commit therefore carries a trailer naming a JSON file committed
// in it:
//
//   Lastmod-Neutral-Manifest: client/data/seo/lastmod-neutral-manifests/<name>.json
//
// The file lists the URLs (and the legacy family group keys) whose changes in
// the squashed batch were all neutral. At that commit, and only there, those
// URLs are not modified: each keeps the date the history below gives it. Every
// other URL the commit changes is dated by it, and every later commit dates
// every URL as usual. `scripts/seo/lastmod-squash-manifest.mjs` writes the
// manifest from the batch's own history and checks the squash against it; the
// steps are in docs/seo/lastmod-squash-manifest.md.
import { execFileSync } from 'node:child_process'

export const MANIFEST_TRAILER_KEY = 'Lastmod-Neutral-Manifest'
export const MANIFEST_SCHEMA = 'formy.lastmod-neutral-manifest/v1'

// A trailer is a line of its own; a mention of the key inside a sentence is not.
const TRAILER_LINE = new RegExp(`^${MANIFEST_TRAILER_KEY}:[ \\t]*(\\S+)[ \\t]*$`, 'gm')

/** The manifest paths a commit message names in its trailers. */
export function manifestPathsOf(message) {
  return [...String(message || '').matchAll(TRAILER_LINE)].map((match) => match[1])
}

/**
 * The ids a manifest suppresses: its URLs (`/…`) and its group keys. Throws on
 * anything that is not a manifest, so a malformed file suppresses nothing.
 */
export function parseManifest(text) {
  const manifest = JSON.parse(text)
  if (!manifest || typeof manifest !== 'object' || manifest.schema !== MANIFEST_SCHEMA) {
    throw new Error(`not a ${MANIFEST_SCHEMA} manifest`)
  }
  const urls = Array.isArray(manifest.urls) ? manifest.urls : []
  const groups = Array.isArray(manifest.groups) ? manifest.groups : []
  if (urls.some((url) => typeof url !== 'string' || !url.startsWith('/'))) throw new Error('every url must be a path')
  if (groups.some((group) => typeof group !== 'string' || !group || group.startsWith('/'))) {
    throw new Error('every group must be a family key')
  }
  return new Set([...urls, ...groups])
}

const NO_MANIFESTS = new Map()

/**
 * sha → the ids its manifest suppresses, for every commit reachable from `head`
 * whose message carries the trailer. A manifest that is missing at its commit
 * or does not parse suppresses nothing (the commit then dates every URL it
 * changes, the safe direction), with a warning. No git: no manifests.
 */
export function loadNeutralManifests({ repoRoot, head = 'HEAD', neutralTrailer, warn = console.warn }) {
  let log
  try {
    log = execFileSync('git', [
      'log', '--fixed-strings', `--grep=${MANIFEST_TRAILER_KEY}:`, '--format=%H%x00%B%x00', head,
    ], { cwd: repoRoot, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] })
  } catch {
    return NO_MANIFESTS
  }
  const fields = log.split('\0')
  const manifests = new Map()
  for (let index = 0; index + 1 < fields.length; index += 2) {
    const sha = fields[index].trim()
    const message = fields[index + 1]
    const paths = manifestPathsOf(message)
    if (!sha || !paths.length) continue
    if (neutralTrailer && message.includes(neutralTrailer)) {
      warn(`[sitemap-lastmod] WARNING: ${sha.slice(0, 12)} carries both "${neutralTrailer}" and a ${MANIFEST_TRAILER_KEY} trailer; `
        + 'the neutral trailer makes the whole commit neutral, so its manifest changes nothing.')
    }
    const ids = new Set()
    for (const path of paths) {
      try {
        const text = execFileSync('git', ['show', `${sha}:${path}`], {
          cwd: repoRoot, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'],
        })
        for (const id of parseManifest(text)) ids.add(id)
      } catch (error) {
        warn(`[sitemap-lastmod] WARNING: ${sha.slice(0, 12)} names ${path} as its lastmod manifest, `
          + `which ${error?.message ? `failed: ${error.message}` : 'is missing at that commit'}; it suppresses nothing.`)
      }
    }
    if (ids.size) manifests.set(sha, ids)
  }
  return manifests
}

/** Whether `sha`'s manifest says it did not modify `id` (a URL or a group key). */
export const manifestSuppresses = (manifests, sha, id) => Boolean(id) && Boolean(manifests.get(sha)?.has(id))
