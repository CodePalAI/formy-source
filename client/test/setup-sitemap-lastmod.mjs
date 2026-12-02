import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const clientRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const generator = resolve(clientRoot, 'scripts/generate-sitemap-lastmod.mjs')
const output = resolve(clientRoot, 'data/seo/lastmod.generated.json')
const stampFile = resolve(clientRoot, 'data/seo/lastmod.generated.stamp')

// The generator and the local modules it imports, however deep.
export function generatorCode(entry = generator) {
  const files = new Set()
  const visit = (file) => {
    if (files.has(file) || !existsSync(file)) return
    files.add(file)
    for (const [, specifier] of readFileSync(file, 'utf8').matchAll(/\b(?:from|import)\s*\(?\s*['"](\.{1,2}\/[^'"]+)['"]/g)) {
      visit(resolve(dirname(file), specifier))
    }
  }
  visit(entry)
  return [...files].sort()
}

/**
 * What the generator's output depends on, hashed. It dates every URL from
 * committed history alone (`git log`, `git show <sha>:<path>`), so an
 * uncommitted edit to a data file cannot change it: only HEAD, the
 * generator's own code and the files that exist can. A tracked file deleted
 * in the worktree drops out of the generator's listings, so deletions count.
 * Null when git is unavailable.
 */
export function sitemapLastmodStamp({ root = clientRoot, entry = generator } = {}) {
  const git = args => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
  try {
    const hash = createHash('sha256').update(git(['rev-parse', 'HEAD']))
    for (const file of generatorCode(entry)) {
      hash.update(`\0${relative(root, file)}\0`).update(readFileSync(file))
    }
    hash.update('\0deleted\0').update(git(['diff', 'HEAD', '--no-renames', '--name-only', '--diff-filter=D', '--', '.']))
    return hash.digest('hex')
  } catch {
    return null
  }
}

const readStamp = file => (existsSync(file) ? readFileSync(file, 'utf8').trim() : null)
const digestOf = file => createHash('sha256').update(readFileSync(file)).digest('hex')

/**
 * Regenerates the map unless the stamp file vouches for it. The stamp file
 * holds the stamp of the inputs and the digest of the output they produced, so
 * a map that something else rewrote since (a manual run at another HEAD, a
 * build) is regenerated too. The generator runs in `env`, the same environment
 * the skip check reads. Returns whether the generator ran.
 */
export function refreshSitemapLastmod({
  root = clientRoot,
  entry = generator,
  out = output,
  stamped = stampFile,
  env = process.env,
} = {}) {
  if (existsSync(out) && env.FORMY_SKIP_SITEMAP_LASTMOD === '1') {
    console.log('[sitemap-lastmod] FORMY_SKIP_SITEMAP_LASTMOD=1: kept the existing map')
    return false
  }

  const stamp = sitemapLastmodStamp({ root, entry })
  if (stamp && existsSync(out) && readStamp(stamped) === `${stamp} ${digestOf(out)}`) {
    console.log('[sitemap-lastmod] up to date for this HEAD and generator, not regenerated')
    return false
  }

  // A run killed mid-write must not leave a stamp vouching for its output.
  rmSync(stamped, { force: true })
  // The squash manifest's dry-run variables point a run at another commit or
  // file (generate-sitemap-lastmod.mjs); this map is always HEAD's, here.
  const generatorEnv = { ...env }
  for (const variable of ['FORMY_SITEMAP_LASTMOD_HEAD', 'FORMY_SITEMAP_LASTMOD_OUT', 'FORMY_SITEMAP_LASTMOD_NEUTRAL_SHAS']) {
    delete generatorEnv[variable]
  }
  execFileSync(process.execPath, [entry], {
    cwd: root,
    env: generatorEnv,
    stdio: 'inherit',
  })
  if (stamp && existsSync(out)) writeFileSync(stamped, `${stamp} ${digestOf(out)}\n`)
  return true
}

// Every vitest run starts here, and even a batched replay of the history
// spawns git. Regenerate only when the stamp says the output would change.
// Delete data/seo/lastmod.generated.stamp to force a run;
// FORMY_SKIP_SITEMAP_LASTMOD=1 keeps any existing output without checking.
export function setup() {
  refreshSitemapLastmod()
}
