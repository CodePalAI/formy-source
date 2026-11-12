#!/usr/bin/env node
/*
 * Builds the CashCow storefront loader: public/widgets/cashcow.js (the
 * readable source) → public/widgets/cashcow.min.js (what stores load).
 *
 * The minified file is committed, like the other widgets, because it is served
 * straight from public/. Its first line records the SHA-256 of the source it
 * was built from, and `test/unit/cashcow-loader.test.ts` fails when the two
 * drift — so editing the source without rebuilding cannot ship.
 *
 *   node scripts/build-cashcow-loader.mjs          rebuild
 *   node scripts/build-cashcow-loader.mjs --check  exit 1 when stale
 */
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { transformSync } from 'esbuild'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const sourcePath = join(root, 'public/widgets/cashcow.js')
const outputPath = join(root, 'public/widgets/cashcow.min.js')

export function sourceHash(source) {
  return createHash('sha256').update(source).digest('hex')
}

export function bannerFor(source) {
  return `/*! Formy for CashCow storefronts - https://formy.co.il - source sha256:${sourceHash(source)} */`
}

const source = readFileSync(sourcePath, 'utf8')
const banner = bannerFor(source)

if (process.argv.includes('--check')) {
  const built = readFileSync(outputPath, 'utf8')
  if (!built.startsWith(banner)) {
    console.error('public/widgets/cashcow.min.js is stale: run node scripts/build-cashcow-loader.mjs')
    process.exit(1)
  }
  process.exit(0)
}

const { code } = transformSync(source, {
  minify: true,
  target: 'es2017',
  legalComments: 'none',
  // Escaped, so the file decodes the same whatever charset a CDN or the store declares.
  charset: 'ascii',
})

writeFileSync(outputPath, `${banner}\n/* eslint-disable */\n${code}`)
console.log(`wrote ${outputPath.replace(`${root}/`, '')} (${Buffer.byteLength(code)} bytes)`)
