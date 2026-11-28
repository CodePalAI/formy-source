#!/usr/bin/env node
// Smaller copies of the product captures that pages show, and AVIF where it
// is clearly smaller (lib/seo/capture-variants.js, docs/seo/images/README.md,
// "Captures"). Node only; heavy, so it runs through the heavy runner.
//
//   npm run seo:captures                 copies for new or changed masters, then the map
//   npm run seo:captures -- --only a,b   only those masters (by file stem); the map keeps the rest
//   npm run seo:captures -- --check      report only, and exit 1 on an error
//
// A master is a JPEG under public/img/product or public/img/tools (or a WebP
// there with no JPEG beside it), captured at twice its CSS size. Its copies:
// a WebP at each of CAPTURE_COPY_WIDTHS clearly below its own width, a WebP
// at its own width when it has none, and AVIF at every width when keepAvif
// says so, each named after its bytes. data/seo/capture-variants.json keeps
// each master's hash and copies (capture-records.mjs), so a later run encodes
// only a new or changed master and deletes the copies no master names; the
// map the pages read, data/seo/capture-variants.generated.js, is written
// from it.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

import { encodeCommands, runTool } from '../../../../scripts/template-videos/build-cover.mjs'
import { pageImageXmp } from '../../../lib/seo/image-metadata.js'
import { captureCopySrc } from '../../../lib/seo/capture-variants.js'
import {
  CAPTURE_MAP_FILE,
  CAPTURE_RECORD_FILE,
  checkCaptures,
  copyFiles,
  listMasters,
  mapSource,
  namedCopies,
  readRecords,
  sortedKeys,
  staleCaptures,
} from './capture-records.mjs'
import { imageSize, keepAvif } from './encode.mjs'
import { contentHash, publicFile } from './lib.mjs'

// One copy: what a phone at 2x and a column of about 768 CSS px at 1x load.
// The master serves wider screens. A copy is made only where it is clearly
// smaller than the master.
export const CAPTURE_COPY_WIDTHS = Object.freeze([800])
const COPY_SHARE = 0.8
// Fixed qualities, chosen on the captures' small text: legible at 1x, with no
// ringing around the letters (docs/seo/images/README.md, "Captures").
const QUALITY = Object.freeze({ webp: 80, avif: 56 })

function must(command, args) {
  const result = runTool(command, args)
  if (result.code !== 0) {
    throw new Error(`${command} failed (exit ${result.code}): ${(result.stderr || result.stdout).trim().split('\n').slice(-3).join(' ')}`)
  }
  return result
}

/** The widths of a master's copies: CAPTURE_COPY_WIDTHS clearly below its own width, then its own. */
export function copyWidths(width) {
  return [...CAPTURE_COPY_WIDTHS.filter(copy => copy <= COPY_SHARE * width), width]
}

function withScratch(work) {
  const dir = mkdtempSync(join(tmpdir(), 'formy-captures-'))
  try {
    return work(dir)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

function encodeOne(format, input, output, xmp) {
  const scratch = `${output}.scratch.${format}`
  for (const [command, args] of encodeCommands(format, { input, output, quality: QUALITY[format], xmp, scratch })) must(command, args)
  return readFileSync(output)
}

/**
 * Encodes one master's copies and writes them under public/. Returns its
 * record: `{ hash, width, height, copies: { format: { width: hash } } }`.
 */
export function encodeMaster(master) {
  const size = imageSize(master.file)
  return withScratch((dir) => {
    const xmp = join(dir, 'credit.xmp')
    writeFileSync(xmp, pageImageXmp('screenCapture'))
    const encoded = []
    for (const width of copyWidths(size.width)) {
      const own = width === size.width
      const png = join(dir, `w${width}.png`)
      must('magick', [`${master.file}[0]`, ...(own ? [] : ['-filter', 'Lanczos', '-resize', `${width}x`]), '-strip', `PNG24:${png}`])
      if (own && master.hasWebp) {
        encoded.push({ format: 'webp', width, bytes: statSync(publicFile(master.webp)).size, own: true })
      } else {
        const webp = encodeOne('webp', png, join(dir, `w${width}.webp`), xmp)
        encoded.push({ format: 'webp', width, bytes: webp.length, buffer: webp })
      }
      const avif = encodeOne('avif', png, join(dir, `w${width}.avif`), xmp)
      encoded.push({ format: 'avif', width, bytes: avif.length, buffer: avif })
    }
    const withAvif = keepAvif(encoded)
    const copies = {}
    for (const file of encoded) {
      if (file.format === 'avif' && !withAvif) continue
      let hash = ''
      if (!file.own) {
        hash = contentHash(file.buffer)
        const target = publicFile(captureCopySrc(master.path, file.width, hash, file.format))
        mkdirSync(join(target, '..'), { recursive: true })
        writeFileSync(target, file.buffer)
      }
      ;(copies[file.format] ||= {})[file.width] = hash
    }
    return { hash: contentHash(readFileSync(master.file)), width: size.width, height: size.height, copies: sortedKeys(copies) }
  })
}

function parseArgs(argv) {
  const args = { check: false, only: null }
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    if (arg === '--check') args.check = true
    else if (arg === '--only') args.only = new Set(String(argv[++index] || '').split(',').map(stem => stem.trim()).filter(Boolean))
    else throw new Error(`unknown argument ${arg}`)
  }
  return args
}

function build({ only }) {
  const masters = listMasters()
  const records = readRecords()
  const stale = new Set(staleCaptures({ masters, records }))
  const next = {}
  let encoded = 0
  for (const master of masters) {
    const current = records[master.path] && !stale.has(master.path)
    if (current || (only && !only.has(master.stem))) {
      if (current) next[master.path] = records[master.path]
      continue
    }
    next[master.path] = encodeMaster(master)
    encoded += 1
    const { copies } = next[master.path]
    console.log(`${master.path}: ${Object.entries(copies).map(([format, widths]) => `${format} ${Object.keys(widths).join('+')}`).join(', ')}`)
  }
  const named = namedCopies(next)
  let deleted = 0
  for (const src of copyFiles()) {
    if (named.has(src)) continue
    rmSync(publicFile(src))
    deleted += 1
  }
  writeFileSync(CAPTURE_RECORD_FILE, `${JSON.stringify(sortedKeys(next), null, 2)}\n`)
  writeFileSync(CAPTURE_MAP_FILE, mapSource(next))
  console.log(`captures: ${encoded} encoded, ${Object.keys(next).length} with copies, ${deleted} old copies deleted`)
}

function main() {
  const args = parseArgs(process.argv.slice(2))
  if (!args.check) build(args)
  const { errors, warnings } = checkCaptures()
  for (const warning of warnings) console.warn(`warn: ${warning}`)
  for (const error of errors) console.error(`error: ${error}`)
  console.log(`captures: ${errors.length} errors, ${warnings.length} warnings`)
  if (errors.length) process.exitCode = 1
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) main()
