import { execFileSync, spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'

import {
  MANIFEST_SCHEMA,
  manifestPathsOf,
  parseManifest,
} from '../../scripts/seo/lastmod-neutral-manifest.mjs'

// A batch shipped as ONE squashed commit loses every per-commit
// `Lastmod-Neutral: true` trailer inside it. The squash instead names a
// manifest of the URLs whose batch changes were all neutral
// (scripts/seo/lastmod-neutral-manifest.mjs), written from the batch's own
// history by scripts/seo/lastmod-squash-manifest.mjs. This builds that history
// for real: main, a trunk with neutral and substantive commits and a sync merge
// from main, then the squash, and runs the real generator on it.
const clientRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const roots: string[] = []
const day = (n: number) => `2024-03-${String(n).padStart(2, '0')}T12:00:00.000Z`
const MANIFEST = 'client/data/seo/lastmod-neutral-manifests/batch.json'

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

function squashFixture() {
  const root = mkdtempSync(join(tmpdir(), 'formy-lastmod-squash-'))
  roots.push(root)
  const cache = mkdtempSync(join(tmpdir(), 'formy-lastmod-squash-cache-'))
  roots.push(cache)
  const write = (path: string, text: string) => {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), text)
  }
  for (const path of [
    'scripts/generate-sitemap-lastmod.mjs',
    'scripts/seo/lastmod-entry-parsers.mjs',
    'scripts/seo/lastmod-git-history.mjs',
    'scripts/seo/lastmod-neutral-manifest.mjs',
    'scripts/seo/lastmod-squash-manifest.mjs',
    'scripts/templates/legacy-template-catalog.mjs',
  ]) {
    mkdirSync(dirname(join(root, 'client', path)), { recursive: true })
    copyFileSync(resolve(clientRoot, path), join(root, 'client', path))
  }
  write('client/package.json', '{"type":"module"}\n')
  write('.gitignore', 'client/data/seo/lastmod.generated.json\n')
  write('client/lib/seo/indexability-contract.js', `
    export const INDEXABLE_STATIC_MARKETING_PATHS = ['/pricing', '/features/x']
    export const staticMarketingPageSources = path => [\`client/pages\${path}.vue\`]
    export const staticMarketingDataSources = () => []
    export const INTEGRATION_GUIDE_SOURCES = {}
    export const CHANGELOG_DATA_DIR = 'client/data/changelog'
    export const CHANGELOG_MONTH_FILE_PATTERN = /^(\\d{4}-\\d{2})\\.js$/
    export const changelogMonthSource = slug => \`client/data/changelog/\${slug}.js\`
  `)
  write('client/data/seo/lastmod-neutral-commits.js', 'export const isLastmodNeutralCommit = () => false\n')

  // `npm run test` sets NODE_OPTIONS to import ./scripts/node-localstorage-polyfill.mjs,
  // a path relative to client/. The generator and the manifest script run with
  // the scratch repository as their working directory, where that file does not
  // exist, so a node child that inherits it cannot start. Neither needs it.
  const { NODE_OPTIONS: _vitestNodeOptions, ...inherited } = process.env
  const env = (date?: string) => ({
    ...inherited,
    FORMY_SITEMAP_LASTMOD_CACHE: cache,
    ...(date ? { GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date } : {}),
  })
  const git = (args: string[], date?: string, input?: string) => execFileSync('git', [
    '-c', 'user.name=Lastmod fixture', '-c', 'user.email=lastmod-fixture@example.test',
    '-c', `core.hooksPath=${join(root, 'no-hooks')}`, '-c', 'commit.gpgsign=false', ...args,
  ], { cwd: root, encoding: 'utf8', input, stdio: [input === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'], env: env(date) }).trim()
  const commit = (message: string, n: number) => {
    git(['add', '-A'])
    git(['commit', '-q', '-m', message], day(n))
    return git(['rev-parse', 'HEAD'])
  }
  const blog = (posts: Record<string, string>) => write('client/data/seo/blog-posts.js',
    `export const blogPosts = [\n${Object.entries(posts).map(([slug, title]) => `  {\n    slug: '${slug}',\n    title: '${title}',\n  },`).join('\n')}\n]\n`)
  const generate = (head?: string) => {
    const out = join(root, 'client/data/seo/lastmod.generated.json')
    execFileSync(process.execPath, [join(root, 'client/scripts/generate-sitemap-lastmod.mjs')], {
      cwd: join(root, 'client'),
      encoding: 'utf8',
      env: { ...env(), ...(head ? { FORMY_SITEMAP_LASTMOD_HEAD: head } : {}) },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    const map = JSON.parse(readFileSync(out, 'utf8'))
    const dateOf = (url: string) => {
      const iso = map.pages?.[url] ?? map.entries?.[url]
      return iso ? new Date(iso).toISOString() : null
    }
    return { map, dateOf }
  }
  const manifestScript = (...args: string[]) => spawnSync(process.execPath, [join(root, 'client/scripts/seo/lastmod-squash-manifest.mjs'), ...args], {
    cwd: join(root, 'client'),
    encoding: 'utf8',
    env: env(),
  })

  git(['init', '-q', '-b', 'main'])
  write('client/pages/pricing.vue', '<template><p>Plans</p></template>\n')
  write('client/pages/features/x.vue', '<template><p>X</p></template>\n')
  blog({ a: 'A', b: 'B', c: 'C' })
  commit('initial', 1)
  blog({ a: 'A revised', b: 'B', c: 'C' })
  commit('main: rewrite post a', 2)

  git(['checkout', '-q', '-b', 'trunk'])
  write('client/pages/pricing.vue', '<template><p class="mt-2">Plans</p></template>\n')
  blog({ a: 'A revised', b: 'B, with a link', c: 'C, with a link' })
  commit('trunk: links and markup\n\nLastmod-Neutral: true', 3)
  write('client/pages/features/x.vue', '<template><p>X, now with Y</p></template>\n')
  blog({ a: 'A revised', b: 'B, with a link', c: 'C rewritten, with a link' })
  commit('trunk: rewrite feature x and post c', 4)

  git(['checkout', '-q', 'main'])
  blog({ a: 'A revised again', b: 'B', c: 'C' })
  const mainTip = commit('main: rewrite post a again', 5)
  git(['checkout', '-q', 'trunk'])
  git(['merge', '-q', '--no-edit', 'main'], day(6))
  write('client/pages/pricing.vue', '<template><p class="mt-3">Plans</p></template>\n')
  commit('trunk: one more markup tweak\n\nLastmod-Neutral: true', 7)

  return { root, git, commit, write, blog, generate, manifestScript, mainTip }
}

describe('lastmod squash manifest', () => {
  it('reads trailers only as lines of their own, and rejects anything that is not a manifest', () => {
    expect(manifestPathsOf(`Ship it\n\nLastmod-Neutral-Manifest: ${MANIFEST}\n`)).toEqual([MANIFEST])
    expect(manifestPathsOf('the squash carries a Lastmod-Neutral-Manifest: trailer')).toEqual([])
    expect([...parseManifest(JSON.stringify({ schema: MANIFEST_SCHEMA, urls: ['/a'], groups: ['blog'] }))]).toEqual(['/a', 'blog'])
    expect(() => parseManifest(JSON.stringify({ urls: ['/a'] }))).toThrow(/manifest/)
    expect(() => parseManifest(JSON.stringify({ schema: MANIFEST_SCHEMA, urls: ['a'] }))).toThrow(/path/)
  })

  // A dozen synchronous git commands and the generator in a scratch repo: on a
  // loaded machine they outrun vitest's 5 s default (preflight timed out here).
  it('keeps the trunk date of every URL a squash changed only neutrally, and dates the rest by the squash', () => {
    const { root, git, commit, write, generate, manifestScript, mainTip } = squashFixture()

    // The trunk's own dates: neutral commits never date a URL.
    const trunk = generate()
    expect(trunk.dateOf('/pricing')).toBe(day(1))
    expect(trunk.dateOf('/blog/b')).toBe(day(1))
    expect(trunk.dateOf('/blog/c')).toBe(day(4))
    expect(trunk.dateOf('/features/x')).toBe(day(4))
    expect(trunk.dateOf('/blog/a')).toBe(day(5))

    const written = manifestScript('--name', 'batch', '--base', 'main')
    expect(written.status, written.stderr + written.stdout).toBe(0)
    expect(written.stdout).toContain('dry run OK: 2 URLs keep their trunk date')
    const manifest = JSON.parse(readFileSync(join(root, MANIFEST), 'utf8'))
    expect(manifest).toMatchObject({ schema: MANIFEST_SCHEMA, base: mainTip, urls: ['/blog/b', '/pricing'], groups: [] })
    commit('trunk: the lastmod manifest of the squash', 8)
    const trunkTip = git(['rev-parse', 'HEAD'])

    // Squashed WITHOUT the manifest, the neutral-only URLs move to the ship day.
    const bare = git(['commit-tree', `${trunkTip}^{tree}`, '-p', mainTip, '-m', 'Ship the batch'], day(10))
    const withoutManifest = generate(bare)
    expect(withoutManifest.dateOf('/pricing')).toBe(day(10))
    expect(withoutManifest.dateOf('/blog/b')).toBe(day(10))

    // Squashed WITH it, each URL keeps the date the trunk gave it, a real
    // change takes the ship day, and post a, already on main, is untouched.
    const squash = git(['commit-tree', `${trunkTip}^{tree}`, '-p', mainTip, '-F', '-'], day(10),
      `Ship the batch\n\nLastmod-Neutral-Manifest: ${MANIFEST}\n`)
    const shipped = generate(squash)
    expect(shipped.dateOf('/pricing')).toBe(day(1))
    expect(shipped.dateOf('/blog/b')).toBe(day(1))
    expect(shipped.dateOf('/blog/c')).toBe(day(10))
    expect(shipped.dateOf('/features/x')).toBe(day(10))
    expect(shipped.dateOf('/blog/a')).toBe(day(5))

    // The check accepts that squash from the trunk, and refuses the bare one
    // and one whose message would make the whole squash neutral.
    const checked = manifestScript('--check', squash)
    expect(checked.status, checked.stderr + checked.stdout).toBe(0)
    expect(manifestScript('--check', bare).stderr).toContain('trailer')
    const allNeutral = git(['commit-tree', `${trunkTip}^{tree}`, '-p', mainTip, '-F', '-'], day(10),
      `Ship the batch\n\nLastmod-Neutral: true\nLastmod-Neutral-Manifest: ${MANIFEST}\n`)
    expect(manifestScript('--check', allNeutral).stderr).toContain('makes the whole squash neutral')

    // The manifest speaks for the squash only: a later real edit dates the URL.
    git(['checkout', '-q', 'main'])
    git(['reset', '-q', '--hard', squash])
    write('client/pages/pricing.vue', '<template><p class="mt-3">Plans, now yearly</p></template>\n')
    commit('main: a real pricing change', 11)
    const later = generate()
    expect(later.dateOf('/pricing')).toBe(day(11))
    expect(later.dateOf('/blog/b')).toBe(day(1))
  }, 30_000)

  it('refuses a base the trunk does not contain', () => {
    const { git, commit, write, manifestScript } = squashFixture()
    git(['checkout', '-q', 'main'])
    write('client/pages/features/x.vue', '<template><p>X on main</p></template>\n')
    commit('main: moves on after the last sync', 9)
    git(['checkout', '-q', 'trunk'])
    const refused = manifestScript('--name', 'batch', '--base', 'main')
    expect(refused.status).toBe(1)
    expect(refused.stderr).toContain('merge it into the trunk first')
  })
})
