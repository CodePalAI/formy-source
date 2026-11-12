import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, describe, expect, it } from 'vitest'
import { generatorCode, refreshSitemapLastmod, sitemapLastmodStamp } from '../setup-sitemap-lastmod.mjs'

const clientRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const roots: string[] = []

afterAll(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true })
})

// A repository shaped like the client: a generator that imports a module that
// imports another, and the data files it dates.
function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'formy-lastmod-stamp-'))
  roots.push(root)
  const write = (path: string, text: string) => {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), text)
  }
  const git = (...args: string[]) => execFileSync('git', [
    '-c', 'user.name=Stamp fixture', '-c', 'user.email=stamp-fixture@example.test',
    '-c', `core.hooksPath=${join(root, 'no-hooks')}`, '-c', 'commit.gpgsign=false', ...args,
  ], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })

  write('scripts/generate.mjs', "import { parse } from '../lib/parse.js'\nparse()\n")
  write('lib/parse.js', "export { rules } from './rules.js'\nexport const parse = () => {}\n")
  write('lib/rules.js', 'export const rules = []\n')
  write('data/a.json', '{"a":1}\n')
  write('data/b.json', '{"b":1}\n')
  git('init', '-q')
  git('add', '-A')
  git('commit', '-q', '-m', 'fixture')

  const entry = join(root, 'scripts/generate.mjs')
  return { root, entry, write, git, stamp: () => sitemapLastmodStamp({ root, entry }) }
}

describe('sitemap lastmod stamp', () => {
  it('follows the generator into every local module it imports', () => {
    const { root, entry } = fixture()

    expect(generatorCode(entry).map(file => relative(root, file))).toEqual([
      'lib/parse.js',
      'lib/rules.js',
      'scripts/generate.mjs',
    ])
    expect(generatorCode().map(file => relative(clientRoot, file))).toEqual(expect.arrayContaining([
      'data/seo/lastmod-neutral-commits.js',
      'lib/seo/indexability-contract.js',
      'scripts/generate-sitemap-lastmod.mjs',
      'scripts/seo/lastmod-entry-parsers.mjs',
      'scripts/seo/lastmod-git-history.mjs',
      'scripts/seo/lastmod-neutral-manifest.mjs',
      'scripts/templates/legacy-template-catalog.mjs',
    ]))
  })

  it('keeps the stamp through an uncommitted data edit, which cannot move a date read from git', () => {
    const { write, stamp } = fixture()
    const before = stamp()

    write('data/a.json', '{"a":2}\n')

    expect(before).toMatch(/^[0-9a-f]{64}$/)
    expect(stamp()).toBe(before)
  })

  it('changes the stamp when the generator or any module it imports changes', () => {
    const { write, git, stamp } = fixture()
    const before = stamp()

    write('lib/rules.js', 'export const rules = [1]\n')
    expect(stamp()).not.toBe(before)
    git('checkout', '--', 'lib/rules.js')
    expect(stamp()).toBe(before)

    write('scripts/generate.mjs', "import { parse } from '../lib/parse.js'\nparse(1)\n")
    expect(stamp()).not.toBe(before)
  })

  it('changes the stamp with HEAD, and when a tracked file is deleted', () => {
    const { root, write, git, stamp } = fixture()
    const before = stamp()

    rmSync(join(root, 'data/b.json'))
    expect(stamp()).not.toBe(before)
    git('checkout', '--', 'data/b.json')
    expect(stamp()).toBe(before)

    write('data/a.json', '{"a":3}\n')
    git('commit', '-q', '-am', 'edit a')
    expect(stamp()).not.toBe(before)
  })

  it('regenerates when the map is missing or is no longer the one the stamp vouches for', () => {
    const { root, write, git } = fixture()
    write('scripts/generate.mjs', [
      "import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs'",
      "appendFileSync('runs.log', 'run\\n')",
      "mkdirSync('out', { recursive: true })",
      "writeFileSync('out/map.json', '{\"generated\":true}\\n')",
      '',
    ].join('\n'))
    git('commit', '-q', '-am', 'generator writes a map')
    const options = { root, entry: join(root, 'scripts/generate.mjs'), out: join(root, 'out/map.json'), stamped: join(root, 'out/map.stamp'), env: {} }

    expect(refreshSitemapLastmod(options)).toBe(true)
    expect(refreshSitemapLastmod(options)).toBe(false)

    writeFileSync(options.out, '{"generated":"elsewhere"}\n')
    expect(refreshSitemapLastmod(options)).toBe(true)
    expect(readFileSync(options.out, 'utf8')).toBe('{"generated":true}\n')
    expect(refreshSitemapLastmod(options)).toBe(false)

    rmSync(options.out)
    expect(refreshSitemapLastmod(options)).toBe(true)

    writeFileSync(options.out, 'kept\n')
    expect(refreshSitemapLastmod({ ...options, env: { FORMY_SKIP_SITEMAP_LASTMOD: '1' } })).toBe(false)
    expect(readFileSync(options.out, 'utf8')).toBe('kept\n')
    expect(readFileSync(join(root, 'runs.log'), 'utf8')).toBe('run\nrun\nrun\n')
  })

  it('has no stamp outside a git repository, so the map is always generated there', () => {
    const root = mkdtempSync(join(tmpdir(), 'formy-lastmod-stamp-nogit-'))
    roots.push(root)
    mkdirSync(join(root, 'scripts'))
    writeFileSync(join(root, 'scripts/generate.mjs'), '\n')

    expect(sitemapLastmodStamp({ root, entry: join(root, 'scripts/generate.mjs') })).toBeNull()
  })
})
