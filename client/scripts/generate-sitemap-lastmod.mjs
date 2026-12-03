#!/usr/bin/env node
/**
 * Generate per-source sitemap lastmod metadata from git history.
 *
 * For each tracked source file the sitemap's URL groups depend on, capture
 * the last-commit ISO timestamp via `git log -1 --format=%cI`. Write the
 * result to `client/data/seo/lastmod.generated.json`, which `sitemap.js`
 * reads at module-load time.
 *
 * Why: inside the production Docker image every file's filesystem mtime is
 * reset to image-build time, so `fs.statSync(...).mtimeMs` collapses to a
 * single deploy timestamp and Google sees "everything updated today" on
 * every release. Generating this JSON on the CI runner (where the .git
 * directory is present) and shipping it inside the image preserves real
 * per-source-file freshness signals across deploys.
 *
 * Three layers are written:
 *   - group keys (`templateContent`, `blog`, ...): legacy source summaries,
 *     not a substitute for an individual URL's unknown modification date.
 *   - `pages`: one date per static marketing URL, derived from that URL's own
 *     page SFC. Static marketing routes are 1:1 with a page file, so they do
 *     not need to share a family date — and sharing one actively hurts, because
 *     Google only honours lastmod while it is accurate per URL.
 *   - `entries`: one date per data-driven URL (`/templates/{slug}`,
 *     `/blog/{slug}`, `/solutions/{slug}`, ...). These families are N URLs
 *     rendered from ONE data file, so a file-level git date stamps every URL in
 *     the family with the same second. Measured on the live sitemap 2026-07-31:
 *     339 of 459 URLs carried a family date, 202 `/templates/{slug}` URLs
 *     sharing the single timestamp 2026-07-30T17:46:42Z. Each entry is instead
 *     dated by walking that data file's history and recording the commit where
 *     that entry's own text last changed.
 *
 * Commits whose message carries the `Lastmod-Neutral: true` trailer are skipped
 * when dating a path (see LASTMOD_NEUTRAL_TRAILER below), as are commits listed
 * in `client/data/seo/lastmod-neutral-commits.js` — the retroactive equivalent
 * for cosmetic sweeps that shipped before the trailer could be added.
 * Neutral snapshots still advance per-entry comparison baselines; only their
 * dates are suppressed, so a later real edit cannot inherit the cosmetic diff.
 *
 * A squash commit may instead carry a `Lastmod-Neutral-Manifest: <path>`
 * trailer naming a JSON file committed in it, which lists the URLs whose
 * changes in the squashed batch were all neutral. That commit is skipped for
 * those URLs only (scripts/seo/lastmod-neutral-manifest.mjs); it dates every
 * other URL it changes. scripts/seo/lastmod-squash-manifest.mjs writes the
 * manifest and checks a squash against it.
 *
 * Usage:
 *   node client/scripts/generate-sitemap-lastmod.mjs
 *
 * For the squash manifest's dry runs, three environment variables point a run
 * elsewhere; none is set in a normal build:
 *   FORMY_SITEMAP_LASTMOD_HEAD          the commit to date from, instead of HEAD
 *                                       (the working tree must hold its files)
 *   FORMY_SITEMAP_LASTMOD_OUT           where to write the map, instead of
 *                                       client/data/seo/lastmod.generated.json
 *   FORMY_SITEMAP_LASTMOD_NEUTRAL_SHAS  a file of full SHAs, one per line, to
 *                                       treat as neutral in addition to the above
 *
 * Exit codes: 0 on success (always; partial failures fall back to null
 * entries rather than inventing a modification date).
 */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { isLastmodNeutralCommit } from '../data/seo/lastmod-neutral-commits.js'
import {
  CHANGELOG_DATA_DIR,
  CHANGELOG_MONTH_FILE_PATTERN,
  INDEXABLE_STATIC_MARKETING_PATHS,
  INTEGRATION_GUIDE_SOURCES,
  changelogMonthSource,
  staticMarketingDataSources,
  staticMarketingPageSources,
} from '../lib/seo/indexability-contract.js'
import { ENTRY_PARSERS } from './seo/lastmod-entry-parsers.mjs'
import { entryDigests, historyReplay, loadVersionEntries } from './seo/lastmod-git-history.mjs'
import { loadNeutralManifests, manifestSuppresses } from './seo/lastmod-neutral-manifest.mjs'
import { LEGACY_TEMPLATE_CATALOG_FILES } from './templates/legacy-template-catalog.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
const CLIENT_ROOT = resolve(HERE, '..')
const REPO_ROOT = resolve(CLIENT_ROOT, '..')
const OUTPUT = process.env.FORMY_SITEMAP_LASTMOD_OUT
  ? resolve(process.env.FORMY_SITEMAP_LASTMOD_OUT)
  : resolve(CLIENT_ROOT, 'data/seo/lastmod.generated.json')
// The commit every history read starts from.
const HEAD_REV = process.env.FORMY_SITEMAP_LASTMOD_HEAD || 'HEAD'
// Commits a dry run treats as neutral on top of the trailer and the reviewed
// list: lastmod-squash-manifest.mjs passes a whole batch to ask what each URL's
// date would be without it.
const EXTRA_NEUTRAL_SHAS = (() => {
  const file = process.env.FORMY_SITEMAP_LASTMOD_NEUTRAL_SHAS
  if (!file) return new Set()
  return new Set(readFileSync(resolve(file), 'utf8').split('\n').map(line => line.trim().toLowerCase()).filter(Boolean))
})()

// The shared Hebrew catalogues that data/templates/content/<slug>.json
// replaced, with the parser for each. They are deleted, so they are kept out of
// SOURCES' on-disk paths, but their history still dates every template up to
// the split: see the retired `/templates/` family in ENTRY_FAMILIES.
const RETIRED_TEMPLATE_CATALOGUES = [
  [LEGACY_TEMPLATE_CATALOG_FILES.json, 'json'],
  [LEGACY_TEMPLATE_CATALOG_FILES.runtime, 'keyedCatalog'],
  [LEGACY_TEMPLATE_CATALOG_FILES.overrides, 'keyedCatalog'],
]

// Legacy source summaries: logical key → source paths (newest wins).
// sitemap.js uses the per-URL maps below rather than these family-wide dates.
const SOURCES = {
  templateContent: [
    ...RETIRED_TEMPLATE_CATALOGUES.map(([relativePath]) => relativePath),
    'client/data/templates/content',
  ],
  templateIndustries: [
    'client/data/forms/templates/industries.json',
    'client/data/forms/templates/meta.he.js',
  ],
  templateTypes: [
    'client/data/forms/templates/types.json',
    'client/data/forms/templates/meta.he.js',
  ],
  integrations: [
    'client/data/integrations',
    'client/lib/integrations',
    'client/pages/integrations/index.vue',
    'client/pages/integrations/[slug].vue',
    'client/components/pages/integrations',
  ],
  solutions: 'client/data/seo/solution-pages.js',
  comparisons: 'client/data/seo/comparison-pages.js',
  blog: 'client/data/seo/blog-posts.js',
  videos: 'client/data/seo/how-to-videos.catalog.js',
  staticMarketing: 'client/lib/seo/indexability-contract.js',
}

// URL families where ONE data file renders MANY sitemap URLs. `SOURCES` above
// can only date those families as a block: every `/templates/{slug}` URL
// inherited the git date of content.he.json, so editing one template re-stamped
// all 202 of them as "modified today". That is the same defect the `pages` map
// fixed for static marketing routes, at three times the scale, and it is
// verifiably false — Google can see the page it re-crawls is byte-identical to
// the one it already had. Google honours lastmod only while it is consistently
// accurate, so a family date does not merely add nothing, it spends the
// property's only per-URL crawl-priority signal on noise.
//
// Each family below is dated per entry by replaying the data file's git history
// and recording, for every entry key, the commit where that entry's own text
// last changed. Each source is `[repo path, parser name]`; `prefix` + entry key
// forms the sitemap URL. A `retired` family's files no longer exist, and are
// replayed from history all the same.
const ENTRY_FAMILIES = [
  { prefix: '/blog/', sources: [['client/data/seo/blog-posts.js', 'slugArray']] },
  { prefix: '/solutions/', sources: [['client/data/seo/solution-pages.js', 'slugArray']] },
  { prefix: '/compare/', sources: [['client/data/seo/comparison-pages.js', 'slugArray']] },
  { prefix: '/videos/', sources: [['client/data/seo/how-to-videos.catalog.js', 'slugArray']] },
  // Help-center articles: each article's title, summary and metadata in the
  // shared catalog. Its body is its own file, dated in PER_FILE_FAMILIES, and
  // the newer of the two wins. pages/help/[slug].vue, which every article
  // shares, dates none of them.
  { prefix: '/help/', sources: [['client/data/help/catalog.js', 'slugArray']] },
  // Workflow guides (plan item #29): each guide's title, summary and metadata
  // in the shared catalog. Its body is its own file, dated in
  // PER_FILE_FAMILIES, and the newer of the two wins. pages/guides/[slug].vue,
  // which every guide shares, dates none of them.
  { prefix: '/guides/', sources: [['client/data/guides/catalog.js', 'slugArray']] },
  // Developer docs (plan item #32): each page's title, summary and metadata in
  // the shared catalog. Its body is its own file, dated in PER_FILE_FAMILIES,
  // and the newer of the two wins. pages/developers/[slug].vue, which every
  // page shares, dates none of them.
  { prefix: '/developers/', sources: [['client/data/developers/catalog.js', 'slugArray']] },
  // Integration setup guides: each guide's heading, title and description in
  // the shared metadata map. Its body is dated per file below
  // (INTEGRATION_GUIDE_SOURCES), and the newer of the two wins.
  { prefix: '/integrations/', sources: [['client/data/integrations/meta.he.js', 'integrationGuideMeta']] },
  {
    prefix: '/templates/types/',
    sources: [
      ['client/data/forms/templates/types.json', 'json'],
      ['client/data/forms/templates/meta.he.js', 'taxonomyTypes'],
    ],
  },
  {
    prefix: '/templates/industries/',
    sources: [
      ['client/data/forms/templates/industries.json', 'json'],
      ['client/data/forms/templates/meta.he.js', 'taxonomyIndustries'],
    ],
  },
  {
    prefix: '/templates/',
    // Template detail pages rendered from the committed Hebrew catalogue plus
    // the runtime catalogues until each template's content moved to its own
    // data/templates/content/<slug>.json, in a Lastmod-Neutral commit that
    // deleted them. Their history still holds the date each template last
    // changed before that move, so it is replayed although the files are gone;
    // later changes date the template through its own file (PER_FILE_FAMILIES).
    // Newest change across the sources wins, mirroring the group key's rule.
    retired: true,
    sources: RETIRED_TEMPLATE_CATALOGUES,
  },
]

// URL families where each URL also has files of its OWN: a template page's
// tutorial video, page override, content and cover
// (client/data/templates/README.md), named `<slug>.json`. The file's last
// content commit dates its URL directly, and is folded into the entry date
// from the catalogues above (newest wins), because the page renders all of
// them: the cover is its hero image, share image and primary image. Every
// content file was created by the Lastmod-Neutral commit that retired the
// catalogues, so it dates its URL only once a real edit lands.
const PER_FILE_FAMILIES = [
  {
    prefix: '/templates/',
    dirs: ['client/data/templates/videos', 'client/data/templates/pages', 'client/data/templates/content', 'client/data/templates/covers'],
  },
  // A help article's body, data/help/articles/<slug>.js.
  { prefix: '/help/', dirs: ['client/data/help/articles'], ext: '.js' },
  // An upgraded industry hub's use-case guide (plan item #27),
  // data/seo/industry-hubs/<industry slug>.js. Its check date lives in
  // data/seo/industry-hub-provenance.js, so a re-check never re-dates the hub.
  { prefix: '/templates/industries/', dirs: ['client/data/seo/industry-hubs'], ext: '.js' },
  // A workflow guide's body, data/guides/bodies/<slug>.js.
  { prefix: '/guides/', dirs: ['client/data/guides/bodies'], ext: '.js' },
  // A developer doc's body, data/developers/pages/<slug>.js.
  { prefix: '/developers/', dirs: ['client/data/developers/pages'], ext: '.js' },
]

// A template page that also renders a data module of its own, outside its
// per-template files: that module dates the page too, newest wins. The
// employer section of /templates/form-101 lives in
// data/seo/form-101-employer-packet.js (SEO #30), so a change there is a
// change to that page and to no other template page.
// freelance-service-agreement's page shows its API row's description, which
// its Hebrew layer does not replace, so the refresh that writes that row
// dates the page as well (D6, 2026-11-16).
const TEMPLATE_PAGE_DATA_SOURCES = {
  'form-101': ['client/data/seo/form-101-employer-packet.js'],
  'freelance-service-agreement-form-template': ['api/resources/data/forms/templates/content-refresh-2026-11-16.json'],
}

// In a shallow clone (`actions/checkout` without fetch-depth: 0) the single
// grafted commit looks like it added every file in the tree, so
// `git log -1 -- <path>` returns that same commit for every path. The output
// would look healthy — valid ISO strings everywhere — while actually stamping
// the entire site with one date, the precise regression this script exists to
// prevent. Treat git as unusable in that case and fall back to the previously
// committed values instead.
const isShallowRepo = (() => {
  try {
    const out = execFileSync(
      'git',
      ['rev-parse', '--is-shallow-repository'],
      { cwd: REPO_ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }
    ).trim()
    return out === 'true'
  } catch {
    // No git at all (e.g. a Docker build context without .git): the existing
    // per-path fallbacks below already handle that.
    return false
  }
})()

// Site-wide chrome refactors (navbar, footer, layout) touch every page SFC in
// one commit. Left unfiltered they stamp an entire URL family with a single
// date and claim hundreds of pages were rewritten that day — the exact
// inaccuracy this script exists to prevent, and one Google is documented to
// respond to by ignoring lastmod altogether. A commit carrying this trailer
// asserts "this changed chrome, not content" and is skipped when dating pages.
// Chrome changes still ship immediately; only the freshness claim is withheld.
export const LASTMOD_NEUTRAL_TRAILER = 'Lastmod-Neutral: true'

// `--grep` can only skip commits that declared themselves neutral while they
// were being authored. A cosmetic sweep that shipped without the trailer is
// still sitting in published history, and re-tagging it would mean rewriting
// `main`. `client/data/seo/lastmod-neutral-commits.js` is the retroactive
// half of the same rule: a reviewed list of SHAs whose changes to page/data
// files were presentational. Both mechanisms suppress dates in every layer.
// Entry replay retains neutral snapshots, unlike a newest-date lookup.
const isExtraNeutral = sha => EXTRA_NEUTRAL_SHAS.has(String(sha).toLowerCase())

function withoutNeutralCommits(lines) {
  return lines.filter(({ sha }) => !isLastmodNeutralCommit(sha) && !isExtraNeutral(sha))
}

// Squash commits that list, per URL, which of their changes were neutral
// (scripts/seo/lastmod-neutral-manifest.mjs): sha → suppressed URLs and keys.
const manifests = isShallowRepo
  ? new Map()
  : loadNeutralManifests({ repoRoot: REPO_ROOT, head: HEAD_REV, neutralTrailer: LASTMOD_NEUTRAL_TRAILER })

// Parse `%H %cI` log output into `{ sha, iso }`, in the order git emitted it.
function parseCommitLog(out) {
  if (!out) return []
  return out.split('\n').map((line) => {
    const [sha, iso] = line.trim().split(' ')
    return { sha, iso }
  }).filter(({ sha, iso }) => sha && iso)
}

// One walk of the commit graph answers both history questions below for every
// path, from two git processes instead of one per path
// (scripts/seo/lastmod-git-history.mjs).
const history = historyReplay({ repoRoot: REPO_ROOT, trailer: LASTMOD_NEUTRAL_TRAILER, head: HEAD_REV })

function gitCommitLog(relativePath) {
  if (isShallowRepo) return []

  const replayed = history.log(relativePath)
  if (replayed) return withoutNeutralCommits(replayed)

  try {
    const out = execFileSync(
      'git',
      [
        'log',
        '--format=%H %cI',
        '--invert-grep',
        '--fixed-strings',
        `--grep=${LASTMOD_NEUTRAL_TRAILER}`,
        HEAD_REV,
        '--',
        relativePath,
      ],
      { cwd: REPO_ROOT, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] }
    ).trim()
    return withoutNeutralCommits(parseCommitLog(out))
  } catch {
    return []
  }
}

// `id` is the URL (or legacy group key) the path is dated for: a squash
// manifest can make a commit neutral for some URLs and not others.
function gitLastCommitIso(relativePath, id = null) {
  // Deliberately not `git log -1`: the newest commit may be one this repo has
  // declared lastmod-neutral, and the honest date is then the newest commit
  // below it that did change content.
  const newest = gitCommitLog(relativePath).find(({ sha }) => !manifestSuppresses(manifests, sha, id))
  return newest ? newest.iso : null
}

function newestOf(paths, id = null) {
  let newest = null
  for (const p of paths) {
    const iso = gitLastCommitIso(p, id)
    if (!iso) continue
    if (!newest || iso > newest) newest = iso
  }
  return newest
}

const fileVersions = new Map()

function gitFileVersions(relativePath) {
  if (isShallowRepo) return []
  if (fileVersions.has(relativePath)) return fileVersions.get(relativePath)

  const replayed = history.versions(relativePath)
  if (replayed) {
    const versions = replayed.map(({ sha, parents, iso, grep }) => ({
      sha,
      parents,
      iso,
      neutral: isLastmodNeutralCommit(sha) || isExtraNeutral(sha) || grep,
    }))
    fileVersions.set(relativePath, versions)
    return versions
  }

  try {
    const out = execFileSync(
      'git',
      [
        'log',
        '--format=%H%x00%P%x00%cI%x00%B%x00',
        '--full-history',
        '--parents',
        '--topo-order',
        '--reverse',
        HEAD_REV,
        '--',
        relativePath,
      ],
      { cwd: REPO_ROOT, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] }
    ).trim()
    // Keep neutral snapshots and merge provenance. --parents rewrites omitted
    // non-file commits to retained ancestors; topological order puts them first.
    // NUL fields keep multiline messages separate from SHA/parent/date records.
    const fields = out.split('\0')
    const versions = []
    for (let index = 0; index + 3 < fields.length; index += 4) {
      const sha = fields[index].trim()
      const iso = fields[index + 2].trim()
      if (!sha || !iso) continue
      versions.push({
        sha,
        parents: fields[index + 1].trim().split(' ').filter(Boolean),
        iso,
        neutral: isLastmodNeutralCommit(sha) || isExtraNeutral(sha) || fields[index + 3].includes(LASTMOD_NEUTRAL_TRAILER),
      })
    }
    fileVersions.set(relativePath, versions)
    return versions
  } catch {
    return []
  }
}

function gitShowFile(sha, relativePath) {
  try {
    return execFileSync(
      'git',
      ['show', `${sha}:${relativePath}`],
      { cwd: REPO_ROOT, encoding: 'utf8', maxBuffer: 128 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] }
    )
  } catch {
    return null
  }
}

// A version's entries as text digests: from the batch the main script loads
// before the replay, or else from one `git show`. A version that does not
// parse has none, which preserves the skip behavior for historical formats.
let loadedVersionEntries = () => undefined

function versionEntries(sha, relativePath, parserName) {
  const loaded = loadedVersionEntries(sha, relativePath, parserName)
  if (loaded !== undefined) return loaded
  const source = gitShowFile(sha, relativePath)
  return source === null ? null : entryDigests(parserName, source)
}

function inheritEntryDate(dates, key, parents) {
  for (const parent of parents) {
    const iso = parent.dates.get(key)
    if (iso && (!dates.has(key) || Date.parse(iso) > Date.parse(dates.get(key)))) dates.set(key, iso)
  }
}

// Replay file ancestry, not adjacent log records: sibling branches are not
// each other's baselines. Matching parent text carries its own date through a
// merge; new material text gets the commit date. Unparseable versions forward
// their nearest parsed ancestors instead of inventing a rewrite. `prefix` makes
// an entry key its URL, for a squash manifest that is neutral for some entries.
function lastEntryChangeDates(relativePath, parserName, prefix = '') {
  const parse = ENTRY_PARSERS[parserName]
  const dates = new Map()
  if (!parse) return dates

  const versions = gitFileVersions(relativePath)
  const remainingChildren = new Map()
  for (const { parents } of versions) {
    for (const parent of parents) remainingChildren.set(parent, (remainingChildren.get(parent) || 0) + 1)
  }
  const snapshots = new Map()
  let tip = []
  for (const { sha, parents, iso, neutral: versionNeutral } of versions) {
    if (parents.some(parent => !snapshots.has(parent))) {
      console.warn(`[sitemap-lastmod] WARNING: incomplete entry ancestry for ${relativePath}; retaining prior dates.`)
      return dates
    }
    const inherited = [...new Set(parents.flatMap(parent => snapshots.get(parent)))]
    const entries = versionEntries(sha, relativePath, parserName)
    tip = inherited

    if (entries?.size) {
      const currentDates = new Map()
      for (const [key, body] of entries) {
        const matching = inherited.filter(parent => parent.entries.get(key) === body)
        // A squash manifest is neutral for some entries of its commit only.
        const neutral = versionNeutral || manifestSuppresses(manifests, sha, `${prefix}${key}`)
        if (!neutral && matching.length === 0) currentDates.set(key, iso)
        else inheritEntryDate(currentDates, key, matching.length ? matching : inherited)
      }
      tip = [{ entries, dates: currentDates }]
    }
    if (remainingChildren.get(sha)) snapshots.set(sha, tip)

    // Retain only live branch tips/fork bases, not every large catalog snapshot.
    for (const parent of parents) {
      const remaining = remainingChildren.get(parent) - 1
      remainingChildren.set(parent, remaining)
      if (remaining === 0) snapshots.delete(parent)
    }
  }

  for (const snapshot of tip) {
    for (const key of snapshot.dates.keys()) inheritEntryDate(dates, key, tip)
  }
  return dates
}

function readExistingGeneratedMap() {
  if (!existsSync(OUTPUT)) return {}

  try {
    const parsed = JSON.parse(readFileSync(OUTPUT, 'utf8'))
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    return {}
  }
}

function validIso(value) {
  if (typeof value !== 'string' || !value) return false
  return !Number.isNaN(new Date(value).getTime())
}

const existing = readExistingGeneratedMap()

const result = {}
let resolved = 0
let preserved = 0
for (const [key, source] of Object.entries(SOURCES)) {
  const iso = Array.isArray(source) ? newestOf(source, key) : gitLastCommitIso(source, key)
  if (iso) {
    result[key] = iso
    resolved++
    continue
  }

  if (validIso(existing[key])) {
    result[key] = existing[key]
    preserved++
    continue
  }

  result[key] = null
}

// Per-URL dates for the static marketing family. Each of these routes renders
// from its page SFC, so its own git history is the honest lastmod, together
// with the data modules the page renders (STATIC_MARKETING_PAGE_DATA_SOURCES,
// inside staticMarketingPageSources) and any data it lists
// (staticMarketingDataSources).
// Without this every static marketing URL inherited the date of
// indexability-contract.js, which re-dates the whole family whenever any single
// unrelated route is added — an inaccurate signal Google is documented to stop
// trusting, leaving the crawler with no per-URL freshness information at all.
const existingPages = existing.pages && typeof existing.pages === 'object' ? existing.pages : {}
const pages = {}
let pagesResolved = 0
for (const path of INDEXABLE_STATIC_MARKETING_PATHS) {
  const candidates = [...staticMarketingPageSources(path), ...staticMarketingDataSources(path)].filter((relativePath) => {
    return existsSync(resolve(REPO_ROOT, relativePath))
  })
  const iso = newestOf(candidates, path)
  if (iso) {
    pages[path] = iso
    pagesResolved++
    continue
  }

  // No git history (shallow clone, brand-new file): keep the previous value
  // rather than re-dating the URL to deploy time.
  if (validIso(existingPages[path])) pages[path] = existingPages[path]
}
result.pages = pages

// Per-URL dates for the data-driven families. Without this, one edit to one
// blog post / template / solution page re-stamps every URL in that family with
// the same timestamp: an inaccuracy Google can verify on its next crawl, and is
// documented to answer by ignoring lastmod. Entries whose file has no usable
// history keep their previously generated value; entries with neither fall
// through to the family date in sitemap.js, i.e. exactly today's behaviour.
const existingEntries = existing.entries && typeof existing.entries === 'object' ? existing.entries : {}
const entries = {}
let entriesResolved = 0
// Every historical version the replay below reads, fetched in one batch.
loadedVersionEntries = await loadVersionEntries({
  repoRoot: REPO_ROOT,
  sources: ENTRY_FAMILIES.flatMap(family => family.sources
    .filter(([relativePath, parserName]) => ENTRY_PARSERS[parserName]
      && (family.retired || existsSync(resolve(REPO_ROOT, relativePath))))
    .map(([relativePath, parserName]) => ({ path: relativePath, parserName, versions: gitFileVersions(relativePath) }))),
})
for (const family of ENTRY_FAMILIES) {
  const newestPerKey = new Map()
  for (const [relativePath, parserName] of family.sources) {
    if (!family.retired && !existsSync(resolve(REPO_ROOT, relativePath))) continue
    for (const [key, iso] of lastEntryChangeDates(relativePath, parserName, family.prefix)) {
      const current = newestPerKey.get(key)
      if (!current || iso > current) newestPerKey.set(key, iso)
    }
  }

  for (const [key, iso] of newestPerKey) {
    entries[`${family.prefix}${key}`] = iso
    entriesResolved++
  }
}
for (const family of PER_FILE_FAMILIES) {
  const ext = family.ext || '.json'
  for (const dir of family.dirs) {
    if (!existsSync(resolve(REPO_ROOT, dir))) continue
    for (const fileName of readdirSync(resolve(REPO_ROOT, dir))) {
      if (!fileName.endsWith(ext)) continue
      const path = `${family.prefix}${fileName.slice(0, -ext.length)}`
      const iso = gitLastCommitIso(`${dir}/${fileName}`, path)
      if (!iso) continue
      if (!entries[path] || Date.parse(iso) > Date.parse(entries[path])) {
        if (!entries[path]) entriesResolved++
        entries[path] = iso
      }
    }
  }
}
for (const [slug, files] of Object.entries(TEMPLATE_PAGE_DATA_SOURCES)) {
  const path = `/templates/${slug}`
  const iso = newestOf(files.filter((relativePath) => existsSync(resolve(REPO_ROOT, relativePath))), path)
  if (!iso) continue
  if (!entries[path] || Date.parse(iso) > Date.parse(entries[path])) {
    if (!entries[path]) entriesResolved++
    entries[path] = iso
  }
}
// Each integration guide is also dated by its own files: its article body and
// what only that body renders (INTEGRATION_GUIDE_SOURCES). Never by
// pages/integrations/[slug].vue, which every guide shares.
for (const [slug, files] of Object.entries(INTEGRATION_GUIDE_SOURCES)) {
  const path = `/integrations/${slug}`
  const iso = newestOf(files.filter((relativePath) => existsSync(resolve(REPO_ROOT, relativePath))), path)
  if (!iso) continue
  if (!entries[path] || Date.parse(iso) > Date.parse(entries[path])) {
    if (!entries[path]) entriesResolved++
    entries[path] = iso
  }
}
// Each monthly changelog digest is dated by its own month file
// (client/data/changelog/<yyyy-mm>.js): a new entry re-dates its month only.
// Never by pages/changelog/[month].vue, which every digest shares.
if (existsSync(resolve(REPO_ROOT, CHANGELOG_DATA_DIR))) {
  for (const fileName of readdirSync(resolve(REPO_ROOT, CHANGELOG_DATA_DIR))) {
    const match = CHANGELOG_MONTH_FILE_PATTERN.exec(fileName)
    if (!match) continue
    const path = `/changelog/${match[1]}`
    const iso = gitLastCommitIso(changelogMonthSource(match[1]), path)
    if (!iso) continue
    if (!entries[path] || Date.parse(iso) > Date.parse(entries[path])) {
      if (!entries[path]) entriesResolved++
      entries[path] = iso
    }
  }
}
for (const [path, iso] of Object.entries(existingEntries)) {
  if (!entries[path] && validIso(iso)) entries[path] = iso
}
result.entries = entries

result.__generatedAt = new Date().toISOString()

mkdirSync(dirname(OUTPUT), { recursive: true })
writeFileSync(OUTPUT, `${JSON.stringify(result, null, 2)}\n`, 'utf8')

console.log(
  `[sitemap-lastmod] wrote ${OUTPUT} (${resolved}/${Object.keys(SOURCES).length} sources resolved via git, ${preserved} preserved from existing map, `
  + `${pagesResolved}/${INDEXABLE_STATIC_MARKETING_PATHS.length} static marketing pages dated individually, `
  + `${entriesResolved} data-driven URLs dated individually)`
)

if (isShallowRepo) {
  console.warn(
    '[sitemap-lastmod] WARNING: shallow git clone detected — per-path history is unavailable, so no date was derived from git. '
    + 'Check out with fetch-depth: 0 to produce real per-URL lastmod values.'
  )
}
