#!/usr/bin/env node
/*
 * Size budget, gzipped. The side panel's entry loads on every Fireberry
 * page, open or not, so it stays tiny; each surface's JavaScript stays
 * under 150 KB once open.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gzipSync } from 'node:zlib'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const KB = 1024
const LIMITS = {
  side: { entry: 15 * KB, total: 150 * KB },
  record: { entry: 150 * KB, total: 150 * KB },
  global: { entry: 150 * KB, total: 150 * KB },
}

let failed = false
for (const [component, limit] of Object.entries(LIMITS)) {
  const html = readFileSync(join(root, 'dist', component, 'index.html'), 'utf8')
  const entryName = /src="\/assets\/([^"]+\.js)"/.exec(html)?.[1]
  const assets = join(root, 'dist', component, 'assets')
  let total = 0
  let entry = 0
  for (const file of readdirSync(assets).filter((name) => name.endsWith('.js'))) {
    const size = gzipSync(readFileSync(join(assets, file)), { level: 9 }).length
    total += size
    if (file === entryName) entry = size
  }
  const line = `${component.padEnd(7)} entry ${(entry / KB).toFixed(1).padStart(6)} KB / ${limit.entry / KB} KB   all JS ${(total / KB).toFixed(1).padStart(6)} KB / ${limit.total / KB} KB`
  if (entry > limit.entry || total > limit.total) {
    failed = true
    console.error(`budget: over  ${line}`)
  } else {
    console.log(`budget: ok    ${line}`)
  }
}
process.exit(failed ? 1 : 0)
