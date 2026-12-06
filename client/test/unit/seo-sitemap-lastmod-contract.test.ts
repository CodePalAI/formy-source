import { execFileSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { blogPosts } from '../../data/seo/blog-posts.js'
import templateIndustries from '../../data/forms/templates/industries.json'
import templateTypes from '../../data/forms/templates/types.json'
import { isLastmodNeutralCommit, LASTMOD_NEUTRAL_COMMITS } from '../../data/seo/lastmod-neutral-commits.js'
import {
  INDEXABLE_STATIC_MARKETING_PATHS,
  isPrunedTemplateIndustrySlug,
  isPrunedTemplateTypeSlug,
  staticMarketingDataSources,
  staticMarketingPageSources,
} from '../../lib/seo/indexability-contract.js'
import { TEMPLATE_VIDEOS_DIR } from '../../lib/templates/template-content-files.mjs'
import { isFormyOwned } from '../../lib/templates/formy-owned.js'
import { readTemplateContentFiles } from '../../lib/templates/template-content-files.mjs'
import { readTemplatePageOverride } from '../../lib/templates/template-page-validation.js'
import { israelMidnightIso } from '../../lib/video/media-time.js'
import { ENTRY_PARSERS } from '../../scripts/seo/lastmod-entry-parsers.mjs'
import { loadNeutralManifests, manifestSuppresses } from '../../scripts/seo/lastmod-neutral-manifest.mjs'

const clientRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const repoRoot = resolve(clientRoot, '..')
const read = (relativePath: string) => readFileSync(resolve(clientRoot, relativePath), 'utf8')

async function sitemapDates() {
  const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue({
    ok: true, json: async () => [],
  } as Response)
  try {
    const { default: sitemap } = await import('../../sitemap.js')
    return new Map((await sitemap.urls()).map(entry => [entry.url, entry.lastmod]))
  } finally {
    fetchMock.mockRestore()
  }
}

// A template page override's `last_reviewed` (client/data/templates/README.md)
// is an authored date, like a blog post's updatedAt, and so is an owned
// template's `revamped_at` (its content file): sitemap.js takes the newest of
// them and the git evidence. In a commit the file's own commit is the newer,
// but not before the file is committed, as a worker runs these tests.
function authoredTemplateDates() {
  const dates = new Map<string, number>()
  const floor = (slug: string, day: string | null | undefined) => {
    const iso = day ? israelMidnightIso(day) : null
    if (!iso) return
    const path = `/templates/${slug}`
    dates.set(path, Math.max(dates.get(path) ?? 0, new Date(iso).getTime()))
  }
  const dir = resolve(clientRoot, 'data/templates/pages')
  if (existsSync(dir)) {
    for (const file of readdirSync(dir).filter(name => name.endsWith('.json'))) {
      const slug = file.slice(0, -'.json'.length)
      floor(slug, readTemplatePageOverride(JSON.parse(read(`data/templates/pages/${file}`)), { slug })?.last_reviewed)
    }
  }
  for (const [slug, file] of readTemplateContentFiles()) {
    if (isFormyOwned(file)) floor(slug, file.revamped_at)
  }
  return dates
}

const fixtureRoots: string[] = []
const fixtureSlugs = ['form-101', 'form-116', 'form-119', 'form-1345', 'form-1346']
const fixtureDate = (day: number) => `2024-01-${String(day).padStart(2, '0')}T12:00:00.000Z`

function historyFixture() {
  const root = mkdtempSync(join(tmpdir(), 'formy-lastmod-history-'))
  fixtureRoots.push(root)
  // A retired catalogue: the generator still replays its history to date the
  // templates it held (ENTRY_FAMILIES in generate-sitemap-lastmod.mjs).
  const sourcePath = 'client/data/forms/templates/content.he.runtime.overrides.txt'
  const mapPath = join(root, 'client/data/seo/lastmod.generated.json')
  const write = (path: string, text: string) => {
    const destination = join(root, path)
    mkdirSync(dirname(destination), { recursive: true })
    writeFileSync(destination, text)
  }
  // The parse cache lives outside the fixture's repository and is kept across
  // its runs, so later runs read versions back from it.
  const cache = mkdtempSync(join(tmpdir(), 'formy-lastmod-cache-'))
  fixtureRoots.push(cache)
  for (const path of [
    'scripts/generate-sitemap-lastmod.mjs',
    'scripts/seo/lastmod-entry-parsers.mjs',
    'scripts/seo/lastmod-git-history.mjs',
    'scripts/seo/lastmod-neutral-manifest.mjs',
    'scripts/templates/legacy-template-catalog.mjs',
  ]) {
    const destination = join(root, 'client', path)
    mkdirSync(dirname(destination), { recursive: true })
    copyFileSync(resolve(clientRoot, path), destination)
  }
  write('client/package.json', '{"type":"module"}\n')
  write('.gitignore', 'client/data/seo/lastmod.generated.json\n')
  write('client/lib/seo/indexability-contract.js', `
    export const INDEXABLE_STATIC_MARKETING_PATHS = ['/pricing']
    export const staticMarketingPageSources = () => ['client/pages/pricing.vue']
    export const INTEGRATION_GUIDE_SOURCES = {}
    export const staticMarketingDataSources = () => []
    export const CHANGELOG_DATA_DIR = 'client/data/changelog'
    export const CHANGELOG_MONTH_FILE_PATTERN = /^(\\d{4}-\\d{2})\\.js$/
    export const changelogMonthSource = slug => \`client/data/changelog/\${slug}.js\`
  `)
  const reviewed: string[] = []
  const review = (sha?: string) => {
    if (sha) reviewed.push(sha)
    write('client/data/seo/lastmod-neutral-commits.js',
      `export const isLastmodNeutralCommit = sha => ${JSON.stringify(reviewed)}.includes(sha)\n`)
  }
  review()
  const git = (args: string[], date?: string) => execFileSync('git', [
    '-c', 'user.name=Lastmod fixture', '-c', 'user.email=lastmod-fixture@example.test',
    '-c', `core.hooksPath=${join(root, 'no-hooks')}`, '-c', 'commit.gpgsign=false', ...args,
  ], {
    cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, ...(date ? { GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date } : {}) },
  }).trim()
  git(['init', '-q'])
  const commit = (message: string, day: number) => {
    git(['add', '-A'])
    git(['commit', '-q', '-m', message], fixtureDate(day))
    return git(['rev-parse', 'HEAD'])
  }
  const catalog = (format: number, real119 = false, titles: Record<string, string> = {}) => {
    const rows = fixtureSlugs.map(slug => {
      const title = JSON.stringify(titles[slug] ?? (real119 && slug === 'form-119' ? 'Verified new Form 119 guidance' : `Original ${slug}`))
      const body = format ? `{\n${' '.repeat(format + 2)}title: ${title}\n  }` : `{ title: ${title} }`
      return `  '${slug}': ${body}`
    })
    write(sourcePath, `export const catalog = {\n${rows.join(',\n')}\n}\n`)
  }
  const run = (withoutGit = false) => {
    execFileSync(process.execPath, [join(root, 'client/scripts/generate-sitemap-lastmod.mjs')], {
      cwd: clientRoot, encoding: 'utf8', timeout: 15000, maxBuffer: 65536,
      env: { ...process.env, FORMY_SITEMAP_LASTMOD_CACHE: cache, ...(withoutGit ? { PATH: '' } : {}) },
    })
    return JSON.parse(readFileSync(mapPath, 'utf8'), (_key, value) =>
      typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(value) ? new Date(value).toISOString() : value)
  }
  return { root, sourcePath, mapPath, write, review, git, commit, catalog, run }
}

afterEach(() => {
  for (const root of fixtureRoots.splice(0)) rmSync(root, { recursive: true, force: true })
})

// Each case commits a fixture history and runs the generator on it as a
// subprocess, several times in some cases: the unit default of 5 s is too
// tight for that on a loaded machine.
describe('neutral snapshots in per-entry lastmod replay', { timeout: 30_000 }, () => {
  it('dates simultaneous blog revisions together, then advances only the changed post', () => {
    const history = historyFixture()
    const writeBlog = (first: string, second: string) => history.write(
      'client/data/seo/blog-posts.js',
      `export const blogPosts = [
        { slug: 'first', heroAlt: '${first}' },
        { slug: 'second', heroAlt: '${second}' },
      ]\n`,
    )
    writeBlog('Original first image', 'Original second image')
    history.commit('Publish two posts', 1)
    expect(history.run().entries).toEqual({
      '/blog/first': fixtureDate(1), '/blog/second': fixtureDate(1),
    })

    writeBlog('Accurate first image description', 'Accurate second image description')
    history.commit('Correct both image descriptions', 2)
    expect(history.run().entries).toEqual({
      '/blog/first': fixtureDate(2), '/blog/second': fixtureDate(2),
    })

    writeBlog('Further first image correction', 'Accurate second image description')
    history.commit('Correct only the first post', 3)
    expect(history.run().entries).toEqual({
      '/blog/first': fixtureDate(3), '/blog/second': fixtureDate(2),
    })

    history.write('client/data/editorial/blog-reviews.json', '{"reviewedAt":"2024-01-04"}\n')
    history.commit('Update administrative review records only', 4)
    for (let build = 0; build < 2; build += 1) {
      expect(history.run().entries).toEqual({
        '/blog/first': fixtureDate(3), '/blog/second': fixtureDate(2),
      })
    }
  }, 20000)

  it('dates the last comparison by its own text, never by code after the array or a new neighbour', () => {
    const history = historyFixture()
    const writeComparisons = (entries: [string, string][], groups: string) => history.write(
      'client/data/seo/comparison-pages.js',
      `export const comparisonPages = [\n${entries.map(([slug, title]) => `  {\n    slug: '${slug}',\n    title: '${title}',\n  },\n`).join('')}]\n\n`
        + `export const comparisonCategories = [\n  { id: 'all', slugs: [${groups}] },\n]\n`,
    )
    writeComparisons([['first', 'First'], ['last', 'Last']], `'first', 'last'`)
    history.commit('Publish two comparisons', 1)
    expect(history.run().entries).toEqual({ '/compare/first': fixtureDate(1), '/compare/last': fixtureDate(1) })

    // Hub groups and helpers live after the array: changing them dates no comparison.
    writeComparisons([['first', 'First'], ['last', 'Last']], `'last', 'first'`)
    history.commit('Reorder the hub group only', 2)
    expect(history.run().entries).toEqual({ '/compare/first': fixtureDate(1), '/compare/last': fixtureDate(1) })

    // A comparison appended after the last one dates only itself.
    writeComparisons([['first', 'First'], ['last', 'Last'], ['added', 'Added']], `'last', 'first', 'added'`)
    history.commit('Append a comparison', 3)
    expect(history.run().entries).toEqual({
      '/compare/first': fixtureDate(1), '/compare/last': fixtureDate(1), '/compare/added': fixtureDate(3),
    })

    // A change inside an entry still dates it, the new last entry included.
    writeComparisons([['first', 'First'], ['last', 'Last, corrected'], ['added', 'Added']], `'last', 'first', 'added'`)
    history.commit('Correct the formerly last comparison', 4)
    writeComparisons([['first', 'First'], ['last', 'Last, corrected'], ['added', 'Added, corrected']], `'last', 'first', 'added'`)
    history.commit('Correct the last comparison', 5)
    expect(history.run().entries).toEqual({
      '/compare/first': fixtureDate(1), '/compare/last': fixtureDate(4), '/compare/added': fixtureDate(5),
    })
  }, 20000)

  it.each([
    { kind: 'material', order: ['a', 'b'], neutralMerge: false },
    { kind: 'material', order: ['b', 'a'], neutralMerge: false },
    { kind: 'trailer', order: ['a', 'b'], neutralMerge: false },
    { kind: 'trailer', order: ['b', 'a'], neutralMerge: false },
    { kind: 'reviewed', order: ['a', 'b'], neutralMerge: false },
    { kind: 'reviewed', order: ['b', 'a'], neutralMerge: false },
    { kind: 'material', order: ['a', 'b'], neutralMerge: true },
  ])('preserves branch provenance for $kind/$order with neutralMerge=$neutralMerge', ({ kind, order, neutralMerge }) => {
    const history = historyFixture()
    history.catalog(1)
    const base = history.commit('Base A and B', 1)
    history.git(['checkout', '-q', '-b', 'branch-a', base])
    history.catalog(1, false, { 'form-101': kind === 'material' ? 'Changed A' : 'Original form-101 ' })
    const changeA = history.commit(`Change A${kind === 'trailer' ? '\n\nLastmod-Neutral: true' : ''}`, 2)
    history.write('client/unrelated.json', '{"checkpoint":true}\n')
    history.commit('Unrelated checkpoint after A', 4)
    history.git(['checkout', '-q', '-b', 'branch-b', base])
    history.catalog(1, false, { 'form-1346': 'Changed B' })
    history.commit('Change B independently', 3)
    history.git(['checkout', '-q', '-b', 'integrated', base])
    for (const [index, branch] of order.entries()) {
      history.git(['merge', '--no-ff', '-q', '-m',
        `Merge ${branch}${neutralMerge ? '\n\nLastmod-Neutral: true' : ''}`, `branch-${branch}`], fixtureDate(index + 5))
    }
    if (kind === 'reviewed') history.review(changeA)
    const graph = history.git(['log', '--full-history', '--parents', '--topo-order', '--reverse',
      '--format=%h %p %s', '--', history.sourcePath])
    expect(history.run().entries, graph).toEqual(Object.fromEntries(fixtureSlugs.map(slug => [
      `/templates/${slug}`,
      fixtureDate(slug === 'form-1346' ? 3 : slug === 'form-101' && kind === 'material' ? 2 : 1),
    ])))
  }, 20000)

  it('dates genuinely new merge resolution text but inherits the other merged entry date', () => {
    const history = historyFixture()
    history.catalog(1)
    const base = history.commit('Base A and B', 1)
    history.git(['checkout', '-q', '-b', 'branch-a', base])
    history.catalog(1, false, { 'form-101': 'A from branch one' })
    history.commit('First A change', 2)
    history.git(['checkout', '-q', '-b', 'branch-b', base])
    history.catalog(1, false, { 'form-101': 'A from branch two', 'form-1346': 'Changed B' })
    history.commit('Competing A and independent B', 3)
    history.git(['checkout', '-q', 'branch-a'])
    expect(() => history.git(['merge', '--no-ff', '--no-commit', 'branch-b'], fixtureDate(5))).toThrow()
    history.catalog(1, false, { 'form-101': 'Newly resolved A', 'form-1346': 'Changed B' })
    history.commit('Resolve A with new text', 6)
    expect(history.run().entries).toEqual(Object.fromEntries(fixtureSlugs.map(slug => [
      `/templates/${slug}`, fixtureDate(slug === 'form-101' ? 6 : slug === 'form-1346' ? 3 : 1),
    ])))
  })

  it('does not leak dates from catalog changes discarded by a merge', () => {
    const history = historyFixture()
    history.catalog(1)
    const base = history.commit('Base A and B', 1)
    history.git(['checkout', '-q', '-b', 'branch-a', base])
    history.catalog(1, false, { 'form-101': 'Accepted A' })
    history.commit('Change A', 2)
    history.git(['checkout', '-q', '-b', 'branch-b', base])
    history.catalog(1, false, { 'form-1346': 'Rejected B' })
    history.commit('Change B', 3)
    history.git(['checkout', '-q', 'branch-a'])
    history.git(['merge', '--no-ff', '-s', 'ours', '-q', '-m', 'Keep the A branch catalog', 'branch-b'], fixtureDate(5))
    expect(history.run().entries).toEqual(Object.fromEntries(fixtureSlugs.map(slug => [
      `/templates/${slug}`, fixtureDate(slug === 'form-101' ? 2 : 1),
    ])))
  })

  it('keeps the newest matching parent provenance instead of assigning a merge date', () => {
    const history = historyFixture()
    history.catalog(1)
    const base = history.commit('Base', 1)
    history.git(['checkout', '-q', '-b', 'branch-a', base])
    history.catalog(1, false, { 'form-101': 'Same new A' })
    history.commit('Earlier identical change', 2)
    history.git(['checkout', '-q', '-b', 'branch-b', base])
    history.catalog(1, false, { 'form-101': 'Same new A' })
    history.commit('Later identical change', 3)
    history.git(['checkout', '-q', 'branch-a'])
    history.git(['merge', '--no-ff', '-q', '-m', 'Merge identical results', 'branch-b'], fixtureDate(5))
    expect(history.run().entries['/templates/form-101']).toBe(fixtureDate(3))
  })

  it('still dates a real single-parent revert rather than reusing an older matching snapshot', () => {
    const history = historyFixture()
    history.catalog(1)
    history.commit('Original', 1)
    history.catalog(1, false, { 'form-101': 'Changed A' })
    history.commit('Material A change', 2)
    history.catalog(1)
    history.commit('Revert A', 3)
    expect(history.run().entries['/templates/form-101']).toBe(fixtureDate(3))
  })

  it.each([
    { mechanisms: ['trailer'] },
    { mechanisms: ['reviewed SHA'] },
    { mechanisms: ['trailer', 'reviewed SHA'] },
  ])('advances $mechanisms baselines without dating neutral or unchanged entries', ({ mechanisms }) => {
    const history = historyFixture()
    history.catalog(0)
    history.write('client/pages/pricing.vue', '<template>Original pricing</template>\n')
    history.commit('Original content', 1)
    const originalEntries = Object.fromEntries(fixtureSlugs.map(slug => [`/templates/${slug}`, fixtureDate(1)]))
    expect(history.run().entries).toEqual(originalEntries)

    for (const [index, mechanism] of mechanisms.entries()) {
      history.catalog(index + 1)
      history.write('client/pages/pricing.vue', `<template>  Original pricing  </template>\n${'\n'.repeat(index)}`)
      const sha = history.commit(
        `Cosmetic formatting\n\nNo material content change.\n\n${mechanism === 'trailer' ? 'Lastmod-Neutral: true' : 'Reviewed separately'}`,
        index + 2,
      )
      if (mechanism === 'reviewed SHA') history.review(sha)
      const neutral = history.run()
      expect(neutral.entries).toEqual(originalEntries)
      expect(neutral.templateContent).toBe(fixtureDate(1))
      expect(neutral.pages['/pricing']).toBe(fixtureDate(1))
    }

    history.catalog(mechanisms.length, true)
    history.commit('Material Form 119 correction', mechanisms.length + 2)
    const changed = history.run()
    expect(changed.entries).toEqual({
      ...originalEntries, '/templates/form-119': fixtureDate(mechanisms.length + 2),
    })
    expect(changed.templateContent).toBe(fixtureDate(mechanisms.length + 2))
    expect(changed.pages['/pricing']).toBe(fixtureDate(1))
  }, 20000)

  it('keeps the last parsed neutral baseline across an unparseable historical snapshot', () => {
    const history = historyFixture()
    history.catalog(0)
    history.commit('Original content', 1)
    history.catalog(1)
    history.commit('Cosmetic formatting\n\nLastmod-Neutral: true', 2)
    history.write(history.sourcePath, 'Unparseable historical catalogue')
    history.commit('Historical format not understood by this parser', 3)
    history.catalog(1, true)
    history.commit('Material Form 119 correction', 4)
    expect(history.run().entries).toEqual(Object.fromEntries(fixtureSlugs.map(slug => [
      `/templates/${slug}`, fixtureDate(slug === 'form-119' ? 4 : 1),
    ])))
  })

  it('keeps each template\'s catalogue date through the neutral split into content files, then dates only the edited file', () => {
    const history = historyFixture()
    const contentFile = (slug: string) => `client/data/templates/content/${slug}.json`
    const writeContent = (slug: string, title: string) =>
      history.write(contentFile(slug), `${JSON.stringify({ schema: 1, he: { title } }, null, 2)}\n`)
    history.catalog(1)
    history.commit('Original content', 1)
    history.catalog(1, false, { 'form-116': 'Revised form-116' })
    history.commit('Revise Form 116', 2)

    // The split: the catalogue is deleted and each template moves, unchanged,
    // to its own file in one commit that declares itself neutral.
    rmSync(join(history.root, history.sourcePath))
    for (const slug of fixtureSlugs) writeContent(slug, slug === 'form-116' ? 'Revised form-116' : `Original ${slug}`)
    history.commit('Move each template to its own content file\n\nLastmod-Neutral: true', 3)
    const beforeSplit = Object.fromEntries(fixtureSlugs.map(slug => [
      `/templates/${slug}`, fixtureDate(slug === 'form-116' ? 2 : 1),
    ]))
    expect(history.run().entries).toEqual(beforeSplit)

    writeContent('form-119', 'Verified new Form 119 guidance')
    history.commit('Correct Form 119', 4)
    writeContent('form-5329', 'New Form 5329 page')
    history.commit('Add Form 5329', 5)
    expect(history.run().entries).toEqual({
      ...beforeSplit,
      '/templates/form-119': fixtureDate(4),
      '/templates/form-5329': fixtureDate(5),
    })
  })

  it('dates a template page by its cover file, but not by a neutral re-encode', () => {
    const history = historyFixture()
    const writeCover = (slug: string, version: string) => history.write(
      `client/data/templates/covers/${slug}.json`,
      `${JSON.stringify({ schema: 1, slug, version, alt: 'טופס פתוח על שולחן עבודה ליד עט', bytes: { jpg: 180000 } }, null, 2)}\n`,
    )
    history.catalog(1)
    history.commit('Original content', 1)
    history.write('client/data/templates/covers/.gitkeep', '')
    writeCover('form-116', '0a1b2c3d')
    history.commit('Add the Form 116 cover', 2)
    writeCover('form-116', '4e5f6a7b')
    history.commit('Re-encode the Form 116 cover\n\nLastmod-Neutral: true', 3)

    expect(history.run().entries).toEqual({
      ...Object.fromEntries(fixtureSlugs.map(slug => [`/templates/${slug}`, fixtureDate(1)])),
      '/templates/form-116': fixtureDate(2),
    })
  })

  it.each(['shallow', 'git unavailable'])('preserves existing dates, or no dates, with %s history', (mode) => {
    const history = historyFixture()
    history.catalog(0)
    history.write('client/pages/pricing.vue', '<template>Original pricing</template>\n')
    const sha = history.commit('Original content', 1)
    if (mode === 'shallow') history.write('.git/shallow', `${sha}\n`)
    const existing = {
      templateContent: fixtureDate(1),
      pages: { '/pricing': fixtureDate(1) },
      entries: { '/templates/form-101': fixtureDate(1) },
    }
    writeFileSync(history.mapPath, JSON.stringify(existing))
    const preserved = history.run(mode === 'git unavailable')
    expect(preserved.templateContent).toBe(existing.templateContent)
    expect(preserved.pages).toEqual(existing.pages)
    expect(preserved.entries).toEqual(existing.entries)
    rmSync(history.mapPath)
    const empty = history.run(mode === 'git unavailable')
    expect(empty.templateContent).toBeNull()
    expect(empty.pages).toEqual({})
    expect(empty.entries).toEqual({})
  })
})

// Keys declared in the generator's SOURCES map (logical key → repo path).
const generatorKeys = (() => {
  const src = read('scripts/generate-sitemap-lastmod.mjs')
  const sourcesBlock = src.slice(src.indexOf('const SOURCES = {'), src.indexOf('function gitLastCommitIso'))
  const keys = new Set<string>()
  for (const match of sourcesBlock.matchAll(/^\s{2}([A-Za-z][A-Za-z0-9]*)\s*:/gm)) {
    keys.add(match[1])
  }
  return keys
})()

// This map is a gitignored build artifact derived from git history, not a
// committed source file. Vitest's global setup generates it before collection
// for both npm scripts and direct Vitest invocations.
const GENERATED_MAP = 'data/seo/lastmod.generated.json'
const REGENERATE = 'run `npm run sitemap:lastmod` from client/'

const generatedMap = (() => {
  if (!existsSync(resolve(clientRoot, GENERATED_MAP))) {
    throw new Error(`${GENERATED_MAP} does not exist. It is generated from git history rather than committed — ${REGENERATE}.`)
  }

  const parsed = JSON.parse(read(GENERATED_MAP)) as Record<string, unknown>

  // A shallow clone (or a checkout with no .git) gives the generator no history
  // to date from, so it writes null for every source. Say that once, here,
  // instead of letting each date assertion below re-report the same
  // environmental cause as though the site's content were at fault.
  if (generatorKeys.size > 0 && [...generatorKeys].every((key) => parsed[key] === null)) {
    throw new Error(`${GENERATED_MAP} carries no dates, which means it was generated without git history. Re-${REGENERATE} in a full clone (CI checks out with fetch-depth: 0).`)
  }

  return parsed
})()

// Repo-relative `client/...` source paths declared inside the generator's
// SOURCES map. Each is the file/dir whose git last-commit date becomes a
// sitemap group's <lastmod>.
const generatorSourcePaths = (() => {
  const src = read('scripts/generate-sitemap-lastmod.mjs')
  const sourcesBlock = src.slice(src.indexOf('const SOURCES = {'), src.indexOf('function gitLastCommitIso'))
  return [...sourcesBlock.matchAll(/'(client\/[^']+)'/g)].map((match) => match[1])
})()

const isValidIso = (value: unknown) =>
  typeof value === 'string' && value.length > 0 && !Number.isNaN(new Date(value).getTime())

describe('sitemap lastmod freshness contract', () => {
  it('never falls back to checkout/build mtimes for unknown modification dates', () => {
    expect(read('sitemap.js')).not.toMatch(/statSync|mtimeMs|safeFileLastmod/)
  })

  it('ships a committed git-derived timestamp for every generator source', () => {
    const missing = [...generatorKeys].filter((key) => !isValidIso(generatedMap[key]))
    expect(missing, `lastmod.generated.json missing/invalid ISO for: ${missing.join(', ')}`).toEqual([])
  })

  it('covers comparisons and blog explicitly (previously absent)', () => {
    for (const key of ['comparisons', 'blog']) {
      expect(generatorKeys.has(key), `generator SOURCES missing "${key}"`).toBe(true)
      expect(isValidIso(generatedMap[key]), `lastmod.generated.json missing ISO for "${key}"`).toBe(true)
    }
  })

  it('records when the map was generated', () => {
    expect(isValidIso(generatedMap.__generatedAt)).toBe(true)
  })

  it('points every generator source at a path that exists on disk', () => {
    // The generator derives each group's <lastmod> from `git log -1` on these
    // paths. A rename/typo here makes git return nothing, so the key silently
    // falls back to file mtime -> deploy time inside the container: the whole
    // group reverts to "everything updated today". That degradation passes the
    // key-contract tests above (the key still exists), so guard the paths too.
    expect(generatorSourcePaths.length).toBeGreaterThan(0)
    const missing = generatorSourcePaths.filter((relativePath) => !existsSync(resolve(repoRoot, relativePath)))
    expect(missing, `generate-sitemap-lastmod.mjs SOURCES paths missing on disk: ${missing.join(', ')}`).toEqual([])
  })
})

describe('static marketing per-URL lastmod contract', () => {
  // Static marketing routes (/features/*, /tools/*, /pricing, legal pages...)
  // used to share ONE <lastmod>: the git date of indexability-contract.js. That
  // file changes whenever any single unrelated route is added, so all ~65 URLs
  // were re-stamped "modified today" together — inaccurate for every URL that
  // did not change. Google only honours lastmod while it is accurate per URL,
  // so the shared date destroyed the crawl-scheduling signal for the family
  // with the highest commercial intent on the site. These tests pin the fix.
  const pages = (generatedMap.pages ?? {}) as Record<string, unknown>
  const sitemapSrc = read('sitemap.js')

  it('resolves every static marketing URL to a page file that exists', () => {
    expect(INDEXABLE_STATIC_MARKETING_PATHS.length).toBeGreaterThan(0)
    const unresolved = INDEXABLE_STATIC_MARKETING_PATHS.filter((path: string) => {
      return !staticMarketingPageSources(path).some((relativePath: string) => existsSync(resolve(repoRoot, relativePath)))
    })
    expect(unresolved, `static marketing URLs with no backing page SFC: ${unresolved.join(', ')}`).toEqual([])
  })

  it('dates /videos by the template videos it lists, as well as by its page', () => {
    // A new template video adds a card to /videos (TemplateVideoGuides.vue),
    // so it re-dates the URL. A data source that moved would date nothing.
    expect(staticMarketingDataSources('/videos').map((source: string) => `${resolve(repoRoot, source)}/`))
      .toEqual([TEMPLATE_VIDEOS_DIR])
    const missing = INDEXABLE_STATIC_MARKETING_PATHS.flatMap((path: string) => staticMarketingDataSources(path))
      .filter((source: string) => !existsSync(resolve(repoRoot, source)))
    expect(missing, `static marketing data sources that do not exist: ${missing.join(', ')}`).toEqual([])
  })

  it('ships a git-derived date for every static marketing URL', () => {
    const missing = INDEXABLE_STATIC_MARKETING_PATHS.filter((path: string) => !isValidIso(pages[path]))
    expect(missing, `lastmod.generated.json "pages" missing/invalid ISO for: ${missing.join(', ')}`).toEqual([])
  })

  it('emits each static URL’s own evidence even when several dates are equal', async () => {
    const dates = await sitemapDates()
    for (const path of INDEXABLE_STATIC_MARKETING_PATHS) {
      expect(dates.get(path), path).toBe(new Date(String(pages[path])).toISOString())
    }
  })

  it('ignores site-chrome-only commits when dating a page', () => {
    // A navbar/footer/layout refactor touches every page SFC in one commit. If
    // the generator honoured it, the whole family would collapse onto that
    // commit's date and claim hundreds of pages were rewritten — the exact
    // inaccuracy the test above guards. The generator skips commits carrying a
    // `Lastmod-Neutral: true` trailer so chrome ships without the false claim.
    const generatorSrc = read('scripts/generate-sitemap-lastmod.mjs')
    expect(generatorSrc).toContain("LASTMOD_NEUTRAL_TRAILER = 'Lastmod-Neutral: true'")
    expect(generatorSrc).toContain('--invert-grep')
    expect(generatorSrc).toContain('--fixed-strings')
    expect(generatorSrc).toContain('`--grep=${LASTMOD_NEUTRAL_TRAILER}`')
  })

  it('can retire a cosmetic sweep that shipped without the trailer', () => {
    // The trailer can only be written while a commit is authored. On 2026-08-16
    // three presentational sweeps (mobile h1 type scale, two axe passes) landed
    // on main without one and became the newest commit for all 32 /features/*
    // page SFCs, collapsing the family onto a single date — and `main` cannot be
    // rewritten to add the trailer after the fact. The generator therefore also
    // filters a reviewed SHA list, which is what makes the assertion above
    // recoverable rather than a permanently red build.
    const generatorSrc = read('scripts/generate-sitemap-lastmod.mjs')
    expect(generatorSrc).toContain('isLastmodNeutralCommit')
    expect(generatorSrc).toContain('lastmod-neutral-commits.js')
    // Single-date lookups exclude neutral commits. Entry replay must instead
    // retain their snapshots, annotating them so only date assignment is skipped.
    expect(generatorSrc).not.toMatch(/'log',\s*\n\s*'-1',/)
    const walkBlock = generatorSrc.slice(
      generatorSrc.indexOf('function gitFileVersions'),
      generatorSrc.indexOf('function gitShowFile'),
    )
    expect(walkBlock).toContain('isLastmodNeutralCommit(sha)')
    expect(walkBlock).not.toContain('withoutNeutralCommits(')
    const lookupBlock = generatorSrc.slice(
      generatorSrc.indexOf('function gitCommitLog'),
      generatorSrc.indexOf('function newestOf')
    )
    expect(lookupBlock, 'the per-path date lookup does not filter neutral commits').toContain('withoutNeutralCommits(')
  })

  it('keeps every listed neutral commit reviewable and real', () => {
    // An unexplained SHA is an unauditable freshness suppression: it silently
    // holds a URL's date back with no record of why that was legitimate.
    expect(Array.isArray(LASTMOD_NEUTRAL_COMMITS)).toBe(true)
    const malformed = LASTMOD_NEUTRAL_COMMITS.filter((commit: { sha?: string, reason?: string }) => {
      return !/^[0-9a-f]{7,40}$/.test(String(commit?.sha ?? ''))
        || String(commit?.reason ?? '').trim().length < 20
    })
    expect(malformed, 'neutral commits need a hex SHA and a written reason').toEqual([])

    const shas = LASTMOD_NEUTRAL_COMMITS.map((commit: { sha: string }) => commit.sha.toLowerCase())
    expect(new Set(shas).size, 'duplicate SHA in the neutral commit list').toBe(shas.length)
    expect(isLastmodNeutralCommit(shas[0])).toBe(true)
    expect(isLastmodNeutralCommit('0'.repeat(40)), 'unlisted commits must stay dated').toBe(false)
  })

  it('makes sitemap.js read the per-URL map instead of one family date', () => {
    expect(sitemapSrc).toContain('GENERATED_LASTMOD.pages')
    expect(sitemapSrc).toContain('staticMarketingPageLastmod')
    expect(sitemapSrc).toContain('normalizeLastmod(GENERATED_PAGE_LASTMOD[path])')
    // The old call stamped every entry with STATIC_MARKETING_LASTMOD in one go.
    expect(sitemapSrc).not.toContain('withLastmod(STATIC_MARKETING_SITEMAP_ENTRIES')
  })
})

describe('template JSON-LD freshness coherence contract', () => {
  // The template structured-data `dateModified` must stay coherent with the
  // sitemap <lastmod>. Israeli gov-form content lives in its client content
  // file (data/templates/content/<slug>.json), so the API record's frozen `updated_at`
  // understates real freshness and disagrees with the git-derived sitemap date.
  // These tests pin the seam that resolves that mismatch.
  const runtimeConfigSrc = read('runtimeConfig.js')
  const slugPageSrc = read('pages/templates/[slug].vue')

  it('does not expose a shared modification-date override for unrelated templates', () => {
    expect(runtimeConfigSrc).not.toContain('templateContentLastmod')
    expect(runtimeConfigSrc).not.toContain('NUXT_PUBLIC_SEO_TEMPLATE_CONTENT_LASTMOD')
    expect(slugPageSrc).toContain('lastmod.generated.json')
  })

  it('does not trust the frozen API updated_at for gov-form dateModified', () => {
    // Every template Article/CreativeWork dateModified must route through the
    // coherent computed, never the raw `localizedTemplate.value.updated_at`.
    expect(slugPageSrc).not.toMatch(/dateModified:\s*localizedTemplate\.value\?\.updated_at/)
    expect(slugPageSrc).toContain('templateContentDateModified')
  })

  it('uses updated_at and the template’s own git date, never a catalog-wide update', () => {
    expect(slugPageSrc).toContain('pickLaterDate')
    expect(slugPageSrc).toContain('sitemapLastmod.entries?.[`/templates/${localizedTemplate.value?.slug}`]')
    expect(slugPageSrc).not.toContain('runtimeConfig.public?.seo?.templateContentLastmod')
  })
})

describe('data-driven per-URL lastmod contract', () => {
  // The families below are N sitemap URLs rendered from ONE data file, so a
  // file-level git date stamps every URL in the family with the same second.
  // Measured on the live sitemap 2026-07-31: 339 of 459 URLs carried a family
  // date, and 202 of the 204 /templates/{slug} URLs shared the identical
  // timestamp 2026-07-30T17:46:42Z. Editing one template therefore announced
  // 204 modifications, 203 of them false — and Google verifies that on its next
  // crawl. lastmod is the only per-URL crawl-priority signal a sitemap carries,
  // so a family date does not merely add nothing: it spends the signal on
  // noise, which is how a live, 200-returning, sitemap-listed, footer-linked
  // URL can go un-crawled indefinitely. These tests pin the per-entry fix.
  const entries = (generatedMap.entries ?? {}) as Record<string, unknown>
  const sitemapSrc = read('sitemap.js')

  const familiesUnderContract = [
    // 20 since 2026-11-26: the 4 Nov helpful content verdicts merged or retired 14 posts
    // (docs/seo/decision-log/2026-11-26-k-lane-merges-executed.md) and noindexed others.
    { prefix: '/blog/', minUrls: 20 },
    { prefix: '/solutions/', minUrls: 10 },
    { prefix: '/compare/', minUrls: 8 },
    // Every type and industry hub the contract keeps in the sitemap: the taxonomy
    // minus PRUNED_TEMPLATE_TYPE_SLUGS and PRUNED_TEMPLATE_INDUSTRY_SLUGS. A hub
    // that merges leaves the taxonomy with its 301.
    {
      prefix: '/templates/types/',
      minUrls: Object.keys(templateTypes).filter(slug => !isPrunedTemplateTypeSlug(slug)).length,
    },
    {
      prefix: '/templates/industries/',
      minUrls: Object.keys(templateIndustries).filter(slug => !isPrunedTemplateIndustrySlug(slug)).length,
    },
    // Dated by each guide's body and metadata entry since 2026-10-16. 8 since
    // 2026-11-26, when the Stripe and Webhook guides merged into feature pages.
    { prefix: '/integrations/', minUrls: 8 },
  ]

  it('emits a per-entry map at all', () => {
    expect(Object.keys(entries).length, 'lastmod.generated.json has no "entries" map').toBeGreaterThan(300)
  })

  it('ships a valid ISO date for every entry', () => {
    const invalid = Object.entries(entries).filter(([, iso]) => !isValidIso(iso)).map(([path]) => path)
    expect(invalid, `lastmod.generated.json "entries" has invalid ISO for: ${invalid.join(', ')}`).toEqual([])
  })

  it('matches actual changed blog entries to their latest non-neutral committed revision', () => {
    const source = 'client/data/seo/blog-posts.js'
    const git = (...args: string[]) => execFileSync('git', args, {
      cwd: repoRoot, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'],
    }).trim()
    const snapshot = (sha: string) => {
      try {
        return ENTRY_PARSERS.slugArray(git('show', `${sha}:${source}`))
      } catch (error) {
        if (error && typeof error === 'object' && 'stderr' in error
          && /does not exist in|exists on disk, but not in/.test(String(error.stderr))) {
          return new Map<string, string>()
        }
        throw error
      }
    }
    const revisions = git('log', '--full-history', '--topo-order', '--format=%H %cI', '--', source).split('\n')
    // A commit's Lastmod-Neutral-Manifest leaves the posts it lists undated, as the generator does.
    const manifests = loadNeutralManifests({ repoRoot, neutralTrailer: 'Lastmod-Neutral: true', warn: () => {} })
    for (const revision of revisions) {
      const [sha, iso] = revision.split(' ')
      if (isLastmodNeutralCommit(sha) || git('show', '-s', '--format=%B', sha).includes('Lastmod-Neutral: true')) continue
      const after = snapshot(sha)
      const parents = git('rev-list', '--parents', '-n', '1', sha).split(' ').slice(1).map(snapshot)
      const changed = blogPosts.filter(post =>
        after.has(post.slug) && parents.every(parent => after.get(post.slug) !== parent.get(post.slug))
        && !manifestSuppresses(manifests, sha, `/blog/${post.slug}`))
      if (changed.length === 0) continue
      for (const post of changed) {
        expect(new Date(String(entries[`/blog/${post.slug}`])).toISOString(), `${post.slug} changed in ${sha}`)
          .toBe(new Date(iso).toISOString())
      }
      return
    }
    throw new Error('No committed blog content revision found')
  })

  for (const { prefix, minUrls } of familiesUnderContract) {
    it(`emits ${prefix}* dates from each URL’s own evidence`, async () => {
      const family = [...await sitemapDates()].filter(([path]) => path.startsWith(prefix))
      expect(family.length, `expected at least ${minUrls} ${prefix}* entries`).toBeGreaterThanOrEqual(minUrls)
      for (const [path, lastmod] of family) {
        expect(isValidIso(entries[path]), `missing per-URL evidence: ${path}`).toBe(true)
        const post = prefix === '/blog/' ? blogPosts.find(post => path === `/blog/${post.slug}`) : null
        const authored = post ? new Date(post.updatedAt || post.publishedAt).getTime() : 0
        expect(lastmod, path).toBe(new Date(Math.max(
          new Date(String(entries[path])).getTime(), authored,
        )).toISOString())
      }
    })
  }

  it('emits each template detail URL’s own date without a cohort-size requirement', async () => {
    const family = [...await sitemapDates()].filter(([path]) =>
      path.startsWith('/templates/')
      && !INDEXABLE_STATIC_MARKETING_PATHS.includes(path)
      && !path.startsWith('/templates/types/')
      && !path.startsWith('/templates/industries/'))
    // 118 since the 2026-11-26 sweep noindexed the skeleton templates and retired the US-only ones.
    expect(family.length, 'expected the template detail family to be present').toBeGreaterThanOrEqual(110)
    const authored = authoredTemplateDates()
    for (const [path, lastmod] of family) {
      expect(isValidIso(entries[path]), `missing per-URL evidence: ${path}`).toBe(true)
      expect(lastmod, path).toBe(new Date(Math.max(
        new Date(String(entries[path])).getTime(), authored.get(path) ?? 0,
      )).toISOString())
    }
  })

  it('dates every published blog post individually', () => {
    const missing = blogPosts
      .map((post: { slug: string }) => post.slug)
      .filter((slug: string) => !isValidIso(entries[`/blog/${slug}`]))
    expect(missing, `blog posts with no per-entry lastmod: ${missing.join(', ')}`).toEqual([])
  })

  it('never lets a blog post report a date older than its authored updatedAt', () => {
    // sitemap.js takes the newest of (authored updatedAt, git entry date), so a
    // post whose author date is ahead of git keeps the author date. Without
    // that rule, adding git dating would silently move dates backwards.
    expect(sitemapSrc).toContain('newestLastmod(authored, fromGit)')
  })

  it('makes sitemap.js read the per-entry map for every data-driven family', () => {
    expect(sitemapSrc).toContain('GENERATED_LASTMOD.entries')
    expect(sitemapSrc).toContain('entryLastmod(`/solutions/${page.slug}`')
    expect(sitemapSrc).toContain('entryLastmod(`/compare/${page.slug}`')
    expect(sitemapSrc).toContain('entryLastmod(`/templates/types/${feature.slug}`')
    expect(sitemapSrc).toContain('entryLastmod(`/templates/industries/${feature.slug}`')
    expect(sitemapSrc).toContain('entryLastmod(`/templates/${slug}`')
  })

  it('honours the Lastmod-Neutral trailer when dating entries too', () => {
    // A bulk reformat of a data file rewrites every entry's text and would
    // otherwise re-collapse the family onto that commit's date — or the next
    // real edit's date if the neutral comparison snapshot were dropped.
    const generatorSrc = read('scripts/generate-sitemap-lastmod.mjs')
    const walkBlock = generatorSrc.slice(generatorSrc.indexOf('function gitFileVersions'))
    expect(walkBlock).not.toContain('--invert-grep')
    expect(walkBlock).toContain('.includes(LASTMOD_NEUTRAL_TRAILER)')
    expect(walkBlock).toContain('if (!neutral && matching.length === 0)')
    expect(walkBlock).toContain('snapshots.set(sha, tip)')
    expect(walkBlock).toContain('--parents')
    expect(walkBlock).not.toContain('--first-parent')
  })

  it('leaves an unknown entry undated instead of substituting another entry’s update', () => {
    expect(sitemapSrc).toContain('normalizeLastmod(GENERATED_ENTRY_LASTMOD[path])')
    expect(sitemapSrc).not.toContain('familyFallback')
  })
})

describe('gov-form blog freshness date-integrity contract', () => {
  // Every blog freshness signal derives from these two fields: the sitemap
  // <lastmod> (updatedAt || publishedAt), the BlogPosting `dateModified`
  // (updatedAt), the OpenGraph articleModifiedTime, and the visible "עודכן ב"
  // line. A post whose body changes but whose updatedAt is left stale therefore
  // ships a <lastmod> that understates reality — and Google explicitly de-trusts
  // a lastmod that does not match reality (a date-only/insignificant bump is not
  // a real modification). These assertions pin date integrity so that class of
  // silent freshness regression fails the build instead of shipping.
  const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/
  const isIsoDate = (value: unknown) =>
    typeof value === 'string' && ISO_DATE.test(value) && !Number.isNaN(new Date(value).getTime())
  // A generous future tolerance (2 days) keeps the check self-maintaining across
  // timezones/clock skew while still catching gross typos (e.g. a wrong year).
  const futureBound = Date.now() + 2 * 24 * 60 * 60 * 1000

  it('gives every blog post a valid, well-ordered publishedAt and updatedAt', () => {
    const violations: string[] = []
    for (const post of blogPosts) {
      if (!isIsoDate(post.publishedAt)) violations.push(`${post.slug}: invalid publishedAt=${post.publishedAt}`)
      if (!isIsoDate(post.updatedAt)) violations.push(`${post.slug}: invalid updatedAt=${post.updatedAt}`)
      if (isIsoDate(post.publishedAt) && isIsoDate(post.updatedAt)
        && new Date(post.updatedAt).getTime() < new Date(post.publishedAt).getTime()) {
        violations.push(`${post.slug}: updatedAt ${post.updatedAt} precedes publishedAt ${post.publishedAt}`)
      }
      if (isIsoDate(post.updatedAt) && new Date(post.updatedAt).getTime() > futureBound) {
        violations.push(`${post.slug}: updatedAt ${post.updatedAt} is in the future`)
      }
    }
    expect(violations, violations.join('\n')).toEqual([])
  })

  it('keeps the Israeli gov-form blog cluster present and freshness-dated', () => {
    // The cluster this freshness sweep targets (the form-100/101/106/.../1514 explainers;
    // eight since the helpful-content merges of 1345, 1346, 250, 5329 and 501 into their templates).
    const govFormPosts = blogPosts.filter((post) => post.category === 'טפסים ממשלתיים')
    expect(govFormPosts.length, 'expected the gov-form explainer cluster to be present').toBeGreaterThanOrEqual(8)
    const undated = govFormPosts.filter((post) => !isIsoDate(post.updatedAt)).map((post) => post.slug)
    expect(undated, `gov-form blog posts missing a valid updatedAt: ${undated.join(', ')}`).toEqual([])
  })
})
