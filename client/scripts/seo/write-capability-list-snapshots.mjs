#!/usr/bin/env node
/**
 * Rewrites data/seo/capability-lists/<route>.json, the set of templates each
 * /features page renders in its CapabilityTemplates list, from the current
 * template content files (scripts/seo/capability-list-snapshots.mjs).
 *
 *   cd client && node scripts/seo/write-capability-list-snapshots.mjs
 *
 * A changed snapshot moves its page's sitemap lastmod, so commit it in a
 * commit of its own without the Lastmod-Neutral trailer
 * (docs/seo/decision-log/2026-11-22-lastmod-capability-lists.md).
 */
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  CAPABILITY_LIST_PAGES,
  CAPABILITY_LIST_SNAPSHOT_DIR,
  CLIENT_DIR,
  capabilityListSnapshot,
  capabilityListSnapshotFile,
  readCapabilityIndex,
  serializeCapabilityListSnapshot,
} from './capability-list-snapshots.mjs'

const index = readCapabilityIndex()
const dir = join(CLIENT_DIR, CAPABILITY_LIST_SNAPSHOT_DIR)
mkdirSync(dir, { recursive: true })

const kept = new Set()
for (const page of CAPABILITY_LIST_PAGES) {
  const file = capabilityListSnapshotFile(page.route)
  kept.add(file)
  const text = serializeCapabilityListSnapshot(capabilityListSnapshot(page, index))
  let before = null
  try { before = readFileSync(join(CLIENT_DIR, file), 'utf8') }
  catch (error) { if (error.code !== 'ENOENT') throw error }
  if (before === text) continue
  writeFileSync(join(CLIENT_DIR, file), text)
  console.log(`${before === null ? 'created' : 'updated'} client/${file}`)
}
for (const name of readdirSync(dir)) {
  const file = `${CAPABILITY_LIST_SNAPSHOT_DIR}/${name}`
  if (kept.has(file)) continue
  rmSync(join(CLIENT_DIR, file))
  console.log(`removed client/${file}`)
}
