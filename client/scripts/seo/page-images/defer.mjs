#!/usr/bin/env node
// Hides a page's images until they are rendered again, when the page changed
// in a way the live site does not show yet (docs/seo/images/README.md):
//
//   npm run seo:images:defer -- --only /templates/a,/templates/b --reason "fields renamed, not deployed yet"
//
// The page then shows no figure and falls back to its old share image, and
// `npm run seo:images:check` warns about it instead of failing. The next
// render of the page clears it.
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

import { PAGE_IMAGE_SCHEMA, normalizePageImagePath } from '../../../lib/seo/page-images.js'
import { readPageImageData, writeImageMap, writePageImageData } from './lib.mjs'

export function defer(paths, reason) {
  if (!paths.length) throw new Error('name the pages with --only')
  if (!String(reason || '').trim()) throw new Error('say why with --reason')
  const records = new Map(readPageImageData().map(record => [normalizePageImagePath(record.path), record.data]))
  for (const raw of paths) {
    const path = normalizePageImagePath(raw)
    const data = records.get(path) || { schema: PAGE_IMAGE_SCHEMA, path, inputs: { content: null, page: null }, figures: [] }
    writePageImageData(path, { ...data, pending: { reason: reason.trim() } })
  }
  writeImageMap()
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const argv = process.argv.slice(2)
  const valueOf = flag => (argv.includes(flag) ? argv[argv.indexOf(flag) + 1] : '')
  try {
    defer(valueOf('--only').split(',').map(path => path.trim()).filter(Boolean), valueOf('--reason'))
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
