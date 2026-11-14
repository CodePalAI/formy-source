#!/usr/bin/env node
/**
 * Carries template content changes made in the retired shared catalog
 * (content.he.json, the two runtime catalogs and pageFallbacks.js) over to the
 * per-template files that replaced it, data/templates/content/<slug>.json and
 * data/templates/field-fallbacks.json.
 *
 * A branch that forked before the split and edited those files stops on a
 * modify/delete conflict when it is rebased or merged. Resolve it with this
 * script, run from the conflicted checkout:
 *
 *   rebase:  node client/scripts/templates/port-catalog-edit.mjs --base REBASE_HEAD~ --theirs REBASE_HEAD
 *   merge:   node client/scripts/templates/port-catalog-edit.mjs --theirs MERGE_HEAD
 *
 * then `git rm` the retired files, review `git diff client/data/templates` and
 * continue. The script reads the retired catalog at --base (default: the merge
 * base of HEAD and --theirs) and at --theirs, and applies each template's
 * change to its file in the working tree three ways, one top-level key at a
 * time. A key that both sides changed differently is a conflict: that file is
 * left alone, the conflict is listed, and the script exits 1.
 *
 *   --dry-run  list what would change, and write nothing
 */
import { execFileSync } from 'node:child_process'
import { existsSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { isDeepStrictEqual } from 'node:util'
import { readLegacyTemplateCatalog, REPO_ROOT } from './legacy-template-catalog.mjs'
import { formatTemplateContentFile, splitLegacyTemplateCatalog } from './split-template-catalog.mjs'
import {
  TEMPLATE_CONTENT_DIR,
  TEMPLATE_CONTENT_SCHEMA,
  TEMPLATE_FIELD_FALLBACKS_FILE,
  readTemplateContentFiles,
  readTemplateFieldFallbacks,
  templateContentFileError,
} from '../../lib/templates/template-content-files.mjs'
import { isFormyOwned } from '../../lib/templates/formy-owned.js'

const SECTIONS = ['he', 'fallback']
const isPlainObject = value => value !== null && typeof value === 'object' && !Array.isArray(value)
const same = (a, b) => isDeepStrictEqual(a, b)
const contentOf = entry => entry && Object.fromEntries(SECTIONS.filter(section => entry[section] !== undefined).map(section => [section, entry[section]]))

// Three-way merge of one value. Returns { value } or { conflict: true };
// `value: undefined` means the key is gone.
function mergeValue(base, theirs, ours) {
  if (same(base, theirs)) return { value: ours }
  if (same(base, ours) || same(ours, theirs)) return { value: theirs }
  return { conflict: true }
}

// Three-way merge of an object, one top-level key at a time. Keys keep the
// branch's order, as the branch's page rendered them; keys only this side has
// follow, in its order.
function mergeObject(base = {}, theirs = {}, ours = {}, path, conflicts) {
  const keys = [...new Set([...Object.keys(theirs), ...Object.keys(ours), ...Object.keys(base)])]
  const merged = {}
  for (const key of keys) {
    const result = mergeValue(base[key], theirs[key], ours[key])
    if (result.conflict) conflicts.push(`${path}.${key}`)
    else if (result.value !== undefined) merged[key] = result.value
  }
  return merged
}

function mergeSection(base, theirs, ours, path, conflicts) {
  const whole = mergeValue(base, theirs, ours)
  if (!whole.conflict) return whole.value
  if (![base, theirs, ours].every(value => value === undefined || isPlainObject(value))) {
    conflicts.push(path)
    return ours
  }
  const merged = mergeObject(base, theirs, ours, path, conflicts)
  return Object.keys(merged).length ? merged : undefined
}

// The local templates' slugs in gallery order (the files are in slug order).
const localTemplatesInOrder = files => [...files]
  .filter(([, entry]) => entry.fallback)
  .sort(([, a], [, b]) => a.local_order - b.local_order)
  .map(([slug]) => slug)

/**
 * The pure port: the split catalog at the fork point and at the branch tip,
 * and the per-template files as they are now. Returns the files to write
 * (slug → entry, or null to delete), the merged field fallbacks when they
 * change, the conflicts and anything the caller should check by hand.
 */
export function portCatalogEdit({ base, theirs, ours, oursFieldFallbacks }) {
  const writes = new Map()
  const conflicts = []
  const notes = []
  let nextLocalOrder = Math.max(-1, ...[...ours.values()].map(entry => entry.local_order ?? -1)) + 1

  const slugs = [...new Set([...base.files.keys(), ...theirs.files.keys()])].sort()
  for (const slug of slugs) {
    const baseEntry = base.files.get(slug)
    const theirEntry = theirs.files.get(slug)
    const ourEntry = ours.get(slug)
    if (same(contentOf(baseEntry), contentOf(theirEntry))) continue
    // The retired catalog's shape no longer describes an owned template, and a
    // merged he/fallback file would silently replace its definition.
    if (isFormyOwned(ourEntry)) {
      conflicts.push(`${slug}: owned here ("origin": "formy"), so the branch's edit to it must be carried into its "template" by hand`)
      continue
    }

    if (!theirEntry) {
      if (!ourEntry) continue
      if (same(contentOf(ourEntry), contentOf(baseEntry))) writes.set(slug, null)
      else conflicts.push(`${slug}: the branch deleted it, and it has changed here since`)
      continue
    }
    if (!baseEntry && ourEntry && !same(contentOf(ourEntry), contentOf(theirEntry))) {
      conflicts.push(`${slug}: the branch added it, and a different one exists here`)
      continue
    }
    if (baseEntry && !ourEntry) {
      conflicts.push(`${slug}: the branch changed it, and it has been deleted here`)
      continue
    }

    const slugConflicts = []
    const entry = { schema: ourEntry?.schema ?? TEMPLATE_CONTENT_SCHEMA }
    for (const section of SECTIONS) {
      const value = mergeSection(baseEntry?.[section], theirEntry[section], ourEntry?.[section], `${slug}: ${section}`, slugConflicts)
      if (value !== undefined) entry[section] = value
    }
    if (slugConflicts.length) {
      conflicts.push(...slugConflicts.map(path => `${path} changed on both sides`))
      continue
    }

    // local_order is a position among local templates, and the positions here
    // have moved on since the fork, so it is never ported by value.
    if (entry.fallback) {
      if (ourEntry?.local_order !== undefined) entry.local_order = ourEntry.local_order
      else {
        entry.local_order = nextLocalOrder++
        notes.push(`${slug}: new local template placed last among the local templates (local_order ${entry.local_order}); move it if its position matters`)
      }
    }

    const problem = templateContentFileError(entry, slug)
    if (problem) {
      conflicts.push(`${slug}: the merged file would be invalid: ${problem}`)
      continue
    }
    if (!same(entry, ourEntry)) writes.set(slug, entry)
  }

  const baseLocal = localTemplatesInOrder(base.files)
  const theirLocal = localTemplatesInOrder(theirs.files)
  const shared = new Set(baseLocal.filter(slug => theirLocal.includes(slug)))
  if (!same(baseLocal.filter(slug => shared.has(slug)), theirLocal.filter(slug => shared.has(slug)))) {
    notes.push('the branch reordered local templates; local_order was not ported, so reorder by hand if that was intended')
  }

  let fieldFallbacks = null
  if (!same(base.fieldFallbacks, theirs.fieldFallbacks)) {
    const fieldConflicts = []
    const merged = mergeObject(base.fieldFallbacks, theirs.fieldFallbacks, oursFieldFallbacks, 'field-fallbacks', fieldConflicts)
    if (fieldConflicts.length) conflicts.push(...fieldConflicts.map(path => `${path} changed on both sides`))
    else if (!same(merged, oursFieldFallbacks)) fieldFallbacks = merged
  }

  return { writes, fieldFallbacks, conflicts, notes }
}

function option(argv, name) {
  const index = argv.indexOf(name)
  if (index === -1) return null
  const value = argv[index + 1]
  if (!value || value.startsWith('--')) throw new Error(`${name} needs a git revision`)
  return value
}

function git(args) {
  return execFileSync('git', args, { cwd: REPO_ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
}

async function readSplitAt(ref, role) {
  try {
    return splitLegacyTemplateCatalog(await readLegacyTemplateCatalog({ ref }))
  }
  catch (error) {
    throw new Error(`cannot read the retired template catalog at ${role} ${ref}: ${error.message.split('\n')[0]}\n`
      + (role === '--base'
        ? 'The branch must have forked before the split; a branch that forked after it needs no porting.'
        : 'Point --theirs at a commit that still has the retired catalog files.'))
  }
}

async function main(argv) {
  if (argv.includes('--help') || argv.includes('-h')) {
    console.log('usage: node client/scripts/templates/port-catalog-edit.mjs --theirs <ref> [--base <ref>] [--dry-run]')
    return
  }
  const theirsRef = option(argv, '--theirs')
  if (!theirsRef) throw new Error('--theirs <ref> is required: the commit whose retired-catalog changes to carry over')
  const baseRef = option(argv, '--base') || git(['merge-base', 'HEAD', theirsRef])
  const dryRun = argv.includes('--dry-run')

  const base = await readSplitAt(baseRef, '--base')
  const theirs = await readSplitAt(theirsRef, '--theirs')
  const ours = readTemplateContentFiles()
  const oursFieldFallbacks = readTemplateFieldFallbacks()
  const { writes, fieldFallbacks, conflicts, notes } = portCatalogEdit({ base, theirs, ours, oursFieldFallbacks })

  const verb = dryRun ? 'would ' : ''
  for (const [slug, entry] of writes) {
    const path = join(TEMPLATE_CONTENT_DIR, `${slug}.json`)
    const action = entry === null ? 'delete' : existsSync(path) ? 'update' : 'create'
    console.log(`${verb}${action} client/data/templates/content/${slug}.json`)
    if (dryRun) continue
    if (entry === null) rmSync(path)
    else writeFileSync(path, formatTemplateContentFile(entry))
  }
  if (fieldFallbacks) {
    console.log(`${verb}update client/data/templates/field-fallbacks.json`)
    if (!dryRun) writeFileSync(TEMPLATE_FIELD_FALLBACKS_FILE, formatTemplateContentFile(fieldFallbacks))
  }
  for (const note of notes) console.log(`note: ${note}`)
  for (const conflict of conflicts) console.error(`conflict: ${conflict}`)

  const changed = writes.size + (fieldFallbacks ? 1 : 0)
  console.log(`${changed} file${changed === 1 ? '' : 's'} ${dryRun ? 'to port' : 'ported'} from ${baseRef}..${theirsRef}, ${conflicts.length} conflict${conflicts.length === 1 ? '' : 's'}`)
  if (conflicts.length) process.exitCode = 1
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(error.message)
    process.exitCode = 1
  })
}
