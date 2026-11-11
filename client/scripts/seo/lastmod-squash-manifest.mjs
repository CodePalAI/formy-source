#!/usr/bin/env node
/**
 * Writes and checks the lastmod manifest of a squash commit.
 *
 * When a batch of work reaches `main` as ONE squashed commit, the per-commit
 * `Lastmod-Neutral: true` trailers inside the batch are lost, and every URL the
 * batch touched only presentationally would be dated to the ship day. The
 * squash commit instead carries `Lastmod-Neutral-Manifest: <path>`, and the
 * file at that path lists the URLs whose changes in the batch were all neutral
 * (scripts/seo/lastmod-neutral-manifest.mjs). This script writes that file from
 * the batch's own history and proves the result with dry runs of the real
 * generator; nothing here moves a branch or touches the working tree beyond the
 * manifest file.
 *
 * How a URL is classified, with base = the commit the squash will sit on
 * (main's tip, which the trunk must already contain) and the batch = every
 * commit in base..HEAD:
 *   1. date every URL from the trunk's history, as the generator does;
 *   2. date it again with every batch commit treated as neutral;
 *   3. date it on a simulated squash (HEAD's tree on top of base, no manifest).
 * A URL the squash would re-date (3 gives it the squash's own date) keeps its
 * date when 1 and 2 agree: nothing in the batch except neutral changes moved
 * it. Those URLs go in the manifest. The rest of the URLs the squash re-dates
 * changed for real in the batch, and the squash dates them.
 * A last dry run on a simulated squash WITH the manifest checks that every
 * listed URL keeps its trunk date, every substantive URL moves to the squash
 * date and every other URL is untouched.
 *
 * Usage (from client/, on the trunk, after merging the final main into it):
 *   npm run seo:lastmod:squash-manifest -- --name seo-geo-2026-10
 *   npm run seo:lastmod:squash-manifest -- --name seo-geo-2026-10 --base origin/main
 *   npm run seo:lastmod:squash-manifest -- --check <squash sha>
 *
 *   --name NAME    writes client/data/seo/lastmod-neutral-manifests/NAME.json
 *   --base REV     the commit the squash will sit on (default origin/main); it
 *                  must be an ancestor of HEAD
 *   --check SHA    verifies a squash commit already made (its first parent is
 *                  the base, its tree is HEAD's): its trailer, its manifest and
 *                  every URL's date at it
 *   --json         prints the report as JSON
 *
 * Exits 1 when the trunk does not contain the base, the working tree is not
 * clean, or a dry run dates a URL other than as classified. The final
 * integration steps, with every command, are in docs/seo/lastmod-squash-manifest.md.
 */
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import {
  MANIFEST_SCHEMA,
  MANIFEST_TRAILER_KEY,
  manifestPathsOf,
  parseManifest,
} from './lastmod-neutral-manifest.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
const CLIENT_ROOT = resolve(HERE, '../..')
const REPO_ROOT = resolve(CLIENT_ROOT, '..')
const GENERATOR = resolve(CLIENT_ROOT, 'scripts/generate-sitemap-lastmod.mjs')
const MANIFEST_DIR = 'client/data/seo/lastmod-neutral-manifests'
const NEUTRAL_TRAILER = 'Lastmod-Neutral: true'
const IDENTITY = {
  GIT_AUTHOR_NAME: 'Lastmod dry run',
  GIT_AUTHOR_EMAIL: 'lastmod-dry-run@formy.invalid',
  GIT_COMMITTER_NAME: 'Lastmod dry run',
  GIT_COMMITTER_EMAIL: 'lastmod-dry-run@formy.invalid',
}

function parseArgs(argv) {
  const args = {}
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    if (!arg.startsWith('--')) continue
    const next = argv[index + 1]
    if (next === undefined || next.startsWith('--')) args[arg.slice(2)] = true
    else {
      args[arg.slice(2)] = next
      index += 1
    }
  }
  return args
}

const git = (args, { env, input } = {}) => execFileSync('git', args, {
  cwd: REPO_ROOT,
  encoding: 'utf8',
  maxBuffer: 256 * 1024 * 1024,
  env: { ...process.env, ...env },
  input,
  stdio: [input === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'],
}).trim()

class Refusal extends Error {}
const fail = (message) => {
  throw new Refusal(message)
}

/** Every date a generator run writes: static pages, data-driven URLs and group keys. */
function datesOf(map) {
  const dates = new Map()
  for (const [key, value] of Object.entries(map)) {
    if (key === 'pages' || key === 'entries') continue
    if (key.startsWith('__')) continue
    if (typeof value === 'string' || value === null) dates.set(key, value)
  }
  for (const [path, iso] of Object.entries(map.pages || {})) dates.set(path, iso)
  for (const [path, iso] of Object.entries(map.entries || {})) dates.set(path, iso)
  return dates
}

const sameDate = (a, b) => {
  if (!a || !b) return !a && !b
  return Date.parse(a) === Date.parse(b)
}

/** One run of the real generator, dating from `head`, into a scratch file. */
function runGenerator({ scratch, label, head, neutralShas }) {
  const out = join(scratch, `${label}.json`)
  const env = { FORMY_SITEMAP_LASTMOD_HEAD: head, FORMY_SITEMAP_LASTMOD_OUT: out }
  if (neutralShas) {
    const file = join(scratch, `${label}.neutral.txt`)
    writeFileSync(file, `${neutralShas.join('\n')}\n`)
    env.FORMY_SITEMAP_LASTMOD_NEUTRAL_SHAS = file
  }
  execFileSync(process.execPath, [GENERATOR], {
    cwd: CLIENT_ROOT,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    env: { ...process.env, ...env },
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  return datesOf(JSON.parse(readFileSync(out, 'utf8')))
}

/**
 * A squash commit object: `tree` on top of `base`, dated `date`, never
 * referenced by a branch. `extraFiles` (repo path → contents) are added to the
 * tree through a scratch index, leaving the real index alone.
 */
function simulateSquash({ scratch, base, tree, message, date, extraFiles = {} }) {
  let squashTree = tree
  if (Object.keys(extraFiles).length) {
    const env = { GIT_INDEX_FILE: join(scratch, `index-${Math.random().toString(36).slice(2)}`) }
    git(['read-tree', tree], { env })
    for (const [path, contents] of Object.entries(extraFiles)) {
      const oid = git(['hash-object', '-w', '--stdin'], { input: contents })
      git(['update-index', '--add', '--cacheinfo', `100644,${oid},${path}`], { env })
    }
    squashTree = git(['write-tree'], { env })
  }
  return git(['commit-tree', squashTree, '-p', base], {
    env: { ...IDENTITY, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date },
    input: message,
  })
}

const FAMILIES = [
  '/templates/industries/', '/templates/types/', '/templates/', '/blog/', '/solutions/', '/compare/',
  '/videos/', '/help/', '/guides/', '/developers/', '/integrations/', '/changelog/', '/authors/',
]
const familyOf = (id, staticPages) => {
  if (!id.startsWith('/')) return 'family group key'
  if (staticPages.has(id)) return 'static page'
  return FAMILIES.find((prefix) => id.startsWith(prefix)) || 'other'
}

/**
 * Classifies every URL a squash of `trunk` onto `base` would re-date: kept
 * (only neutral changes in the batch moved its sources) or moved (a real
 * change). Three generator runs; see the header.
 */
function classify({ base, trunk, batch, scratch }) {
  const datesT = runGenerator({ scratch, label: 'trunk', head: trunk })
  const datesX = runGenerator({ scratch, label: 'trunk-without-batch', head: trunk, neutralShas: batch })
  const tree = git(['rev-parse', `${trunk}^{tree}`])
  const date = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z')
  const plain = simulateSquash({ scratch, base, tree, message: 'lastmod dry run: squash without a manifest\n', date })
  const datesS0 = runGenerator({ scratch, label: 'squash-without-manifest', head: plain })
  const plainDate = git(['show', '-s', '--format=%cI', plain])

  const touched = new Set([...datesS0].filter(([, iso]) => sameDate(iso, plainDate)).map(([id]) => id))
  const neutral = new Set([...touched].filter((id) => sameDate(datesT.get(id), datesX.get(id))))
  const moved = new Set([...touched].filter((id) => !neutral.has(id)))
  return { datesT, datesS0, tree, date, touched, neutral, moved }
}

/**
 * Dates every URL at `squash` (a real squash commit, or a simulated one
 * carrying `manifestText` at `manifestPath`) and checks each date against the
 * classification: a neutral URL keeps its trunk date, a moved URL takes the
 * squash date, and every other URL keeps the date it has without the squash.
 */
function verify({ base, classification, manifestPath, manifestText, squash, scratch }) {
  const { datesT, datesS0, tree, date, touched, neutral, moved } = classification
  const checked = squash || simulateSquash({
    scratch,
    base,
    tree,
    message: `lastmod dry run: squash with its manifest\n\n${MANIFEST_TRAILER_KEY}: ${manifestPath}\n`,
    date,
    extraFiles: { [manifestPath]: manifestText },
  })
  const datesS1 = runGenerator({ scratch, label: 'squash', head: checked })
  const squashDate = git(['show', '-s', '--format=%cI', checked])
  const listed = parseManifest(manifestText)

  const problems = []
  const ids = new Set([...datesT.keys(), ...datesS0.keys(), ...datesS1.keys()])
  for (const id of [...ids].sort()) {
    const at = datesS1.get(id)
    if (neutral.has(id)) {
      if (!listed.has(id)) problems.push(`${id}: changed only neutrally in the batch, but not in the manifest (the squash would re-date it)`)
      else if (!sameDate(at, datesT.get(id))) problems.push(`${id}: dated ${at ?? 'nothing'} at the squash, not its trunk date ${datesT.get(id) ?? 'none'}`)
    } else if (moved.has(id)) {
      if (listed.has(id)) problems.push(`${id}: changed for real in the batch, but listed as neutral (it would keep ${at ?? 'no date'})`)
      else if (!sameDate(at, squashDate)) problems.push(`${id}: changed for real in the batch, but dated ${at ?? 'nothing'}, not the squash date`)
    } else if (!sameDate(at, datesS0.get(id))) {
      problems.push(`${id}: not changed by the squash, but dated ${at ?? 'nothing'}, not ${datesS0.get(id) ?? 'none'}`)
    }
  }
  for (const id of [...listed].sort()) {
    if (!touched.has(id)) problems.push(`${id}: listed in the manifest, but the squash does not change it`)
  }

  const staticPages = new Set([...ids].filter((id) => id.startsWith('/') && !FAMILIES.some((prefix) => id.startsWith(prefix))))
  const table = new Map()
  for (const id of ids) {
    const family = familyOf(id, staticPages)
    if (!table.has(family)) table.set(family, { family, total: 0, untouched: 0, kept: 0, moved: 0 })
    const row = table.get(family)
    row.total += 1
    if (neutral.has(id)) row.kept += 1
    else if (moved.has(id)) row.moved += 1
    else row.untouched += 1
  }
  return {
    squash: checked,
    squashDate,
    kept: [...neutral].sort(),
    moved: [...moved].sort(),
    problems,
    table: [...table.values()].sort((a, b) => b.total - a.total || a.family.localeCompare(b.family)),
  }
}

function printReport({ base, trunk, batch, report, manifestPath }) {
  const totals = report.table.reduce((sum, row) => ({
    total: sum.total + row.total,
    untouched: sum.untouched + row.untouched,
    kept: sum.kept + row.kept,
    moved: sum.moved + row.moved,
  }), { total: 0, untouched: 0, kept: 0, moved: 0 })
  console.log(`[lastmod-squash] base ${base.slice(0, 12)}, trunk ${trunk.slice(0, 12)}, ${batch.length} batch commits`)
  console.log('')
  console.log('| URLs | dated | not changed by the squash | changed only neutrally: keep their date | changed for real: squash date |')
  console.log('| --- | ---: | ---: | ---: | ---: |')
  for (const row of report.table) {
    console.log(`| ${row.family} | ${row.total} | ${row.untouched} | ${row.kept} | ${row.moved} |`)
  }
  console.log(`| **all** | ${totals.total} | ${totals.untouched} | ${totals.kept} | ${totals.moved} |`)
  console.log('')
  if (report.problems.length) {
    console.log(`[lastmod-squash] ${report.problems.length} URL(s) the dry run dates other than classified:`)
    for (const problem of report.problems) console.log(`  - ${problem}`)
  } else {
    console.log(`[lastmod-squash] dry run OK: ${totals.kept} URLs keep their trunk date, ${totals.moved} move to the squash date, ${totals.untouched} are untouched.`)
  }
  if (manifestPath) console.log(`[lastmod-squash] manifest: ${manifestPath}; the squash commit's message must end with the trailer\n  ${MANIFEST_TRAILER_KEY}: ${manifestPath}\nand must not contain "${NEUTRAL_TRAILER}" anywhere (that would make the whole squash neutral).`)
}

function run(args, scratch) {
  const trunk = git(['rev-parse', 'HEAD'])
  const dirty = git(['status', '--porcelain', '--untracked-files=no'])
    .split('\n')
    .filter(line => line && !line.slice(3).startsWith(MANIFEST_DIR))
  if (dirty.length) fail(`commit or stash these first; the dry runs date committed history only:\n${dirty.join('\n')}`)

  if (args.check) {
    const squash = git(['rev-parse', `${args.check}^{commit}`])
    const parents = git(['show', '-s', '--format=%P', squash]).split(' ').filter(Boolean)
    if (parents.length !== 1) fail(`${squash.slice(0, 12)} has ${parents.length} parents; a squash has one`)
    const [base] = parents
    if (git(['rev-parse', `${squash}^{tree}`]) !== git(['rev-parse', `${trunk}^{tree}`])) {
      fail(`${squash.slice(0, 12)}'s tree is not HEAD's: check it from the trunk commit it squashes`)
    }
    const message = git(['show', '-s', '--format=%B', squash])
    if (message.includes(NEUTRAL_TRAILER)) {
      fail(`${squash.slice(0, 12)}'s message contains "${NEUTRAL_TRAILER}", which makes the whole squash neutral; remove it`)
    }
    const manifestPaths = manifestPathsOf(message)
    if (manifestPaths.length !== 1) fail(`${squash.slice(0, 12)} must carry exactly one "${MANIFEST_TRAILER_KEY}: <path>" trailer`)
    const [manifestPath] = manifestPaths
    let manifestText
    try {
      manifestText = git(['show', `${squash}:${manifestPath}`])
      parseManifest(manifestText)
    } catch (error) {
      fail(`${manifestPath} at ${squash.slice(0, 12)}: ${error.message}`)
    }
    if (git(['merge-base', base, trunk]) !== base) fail(`HEAD does not contain the squash's parent ${base.slice(0, 12)}`)
    const batch = git(['rev-list', `${base}..${trunk}`]).split('\n').filter(Boolean)
    const classification = classify({ base, trunk, batch, scratch })
    const report = verify({ base, classification, manifestPath, manifestText, squash, scratch })
    if (args.json) console.log(JSON.stringify({ base, trunk, batch: batch.length, ...report }, null, 2))
    else printReport({ base, trunk, batch, report, manifestPath })
    return report.problems.length ? 1 : 0
  }

  if (typeof args.name !== 'string' || !/^[a-z0-9][a-z0-9-]*$/.test(args.name)) {
    fail('--name <kebab-case name> is required, e.g. --name seo-geo-2026-10')
  }
  const base = git(['rev-parse', `${typeof args.base === 'string' ? args.base : 'origin/main'}^{commit}`])
  try {
    git(['merge-base', '--is-ancestor', base, trunk])
  } catch {
    fail(`HEAD does not contain ${base.slice(0, 12)}: merge it into the trunk first, so the squash's parent is the base`)
  }
  const batch = git(['rev-list', `${base}..${trunk}`]).split('\n').filter(Boolean)
  if (!batch.length) fail('nothing to squash: HEAD is the base')
  const manifestPath = `${MANIFEST_DIR}/${args.name}.json`

  const classification = classify({ base, trunk, batch, scratch })
  const neutral = [...classification.neutral].sort()
  const manifest = {
    schema: MANIFEST_SCHEMA,
    name: args.name,
    description: 'URLs (and sitemap family group keys) whose changes in the squashed batch were all lastmod-neutral. '
      + `The squash commit carries "${MANIFEST_TRAILER_KEY}: ${manifestPath}", and generate-sitemap-lastmod.mjs does not `
      + 'date these URLs by that commit; it dates every other URL the commit changes. Written by scripts/seo/lastmod-squash-manifest.mjs.',
    base,
    trunk,
    batchCommits: batch.length,
    generatedAt: new Date().toISOString(),
    urls: neutral.filter(id => id.startsWith('/')),
    groups: neutral.filter(id => !id.startsWith('/')),
  }
  const manifestText = `${JSON.stringify(manifest, null, 2)}\n`
  const report = verify({ base, classification, manifestPath, manifestText, squash: null, scratch })
  const target = resolve(REPO_ROOT, manifestPath)
  mkdirSync(dirname(target), { recursive: true })
  writeFileSync(target, manifestText)

  if (args.json) console.log(JSON.stringify({ base, trunk, batch: batch.length, manifestPath, ...report }, null, 2))
  else {
    printReport({ base, trunk, batch, report, manifestPath })
    console.log(`[lastmod-squash] wrote ${relative(REPO_ROOT, target)}: ${manifest.urls.length} URLs, ${manifest.groups.length} group keys.`)
  }
  return report.problems.length ? 1 : 0
}

function main() {
  const args = parseArgs(process.argv.slice(2))
  const scratch = mkdtempSync(join(tmpdir(), 'formy-lastmod-squash-'))
  try {
    process.exitCode = run(args, scratch)
  } catch (error) {
    if (!(error instanceof Refusal)) throw error
    console.error(`[lastmod-squash] ${error.message}`)
    process.exitCode = 1
  } finally {
    rmSync(scratch, { recursive: true, force: true })
  }
}

main()
