#!/usr/bin/env node
// Makes the pages' own product captures (../feature-captures.mjs,
// FEATURE_CAPTURES) from a run of run-blog-stills.sh: for each still, the
// crop its scene chose, cut at the still's own pixels and scaled to the
// master's width with Lanczos, written under public/img/product (or the
// directory its entry names) as a progressive JPEG and a WebP of the same
// size, both without metadata (as test/unit/feature-hero-screenshots.test.ts
// asks of a page's hero), and its record in data/seo/feature-captures.json.
// Then `npm run seo:captures -- --only <names>` makes the smaller copies the
// pages offer.
//
//   node scripts/seo/page-images/captures/feature-masters.mjs --stills <run folder|latest> [--only embed-code,sheets-new]
//
// A still is taken as a blog figure's is (../still.mjs, stillProblems): from a
// clean checkout, by its scene as it is now. /img/** is cached for a year, so
// a master that main already ships is never given new bytes: name the new
// capture anew in FEATURE_CAPTURES and on the pages that show it.
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join, relative } from 'node:path'
import { parseArgs } from 'node:util'

import { scaledPng } from '../encode.mjs'
import {
  FEATURE_CAPTURES,
  FEATURE_CAPTURE_RECORD_FILE,
  featureMasterFiles,
  readFeatureCaptures,
} from '../feature-captures.mjs'
import { CLIENT_ROOT, contentHash, publicFile } from '../lib.mjs'
import { pngSize, readStills, stillProblems, stillsFolder } from '../still.mjs'
import { scenarioSources, stillScenario } from './scenario.mjs'

// The qualities of the October heroes first (JPEG 82, WebP 80), then down the
// ladder until the file fits. A page's hero loads eagerly as its LCP image;
// the test allows 180 KB and 100 KB, and these leave room under that.
const LADDER = Object.freeze({
  jpg: Object.freeze([82, 80, 78, 76, 74, 72]),
  webp: Object.freeze([80, 78, 76, 74, 72, 70]),
})
const BUDGET = Object.freeze({ jpg: 150_000, webp: 90_000 })
const REPO = join(CLIENT_ROOT, '..')

function encode(format, input, output, quality) {
  if (format === 'jpg') {
    execFileSync('magick', [input, '-strip', '-sampling-factor', '4:2:0', '-interlace', 'JPEG', '-quality', String(quality), '-define', 'jpeg:optimize-coding=true', output])
  } else {
    execFileSync('cwebp', ['-quiet', '-q', String(quality), '-m', '6', '-sharp_yuv', '-metadata', 'none', input, '-o', output])
  }
  return readFileSync(output)
}

/** The smallest-loss encoding of `input` within the budget: `{ bytes, quality }`. */
function encodeWithin(format, input, scratch) {
  for (const quality of LADDER[format]) {
    const bytes = encode(format, input, join(scratch, `master.${format}`), quality)
    if (bytes.length <= BUDGET[format]) return { bytes, quality }
  }
  throw new Error(`${format} over ${BUDGET[format]} bytes even at quality ${LADDER[format].at(-1)}; crop the still tighter`)
}

/** The bytes main ships under `src`, or null when it ships none. */
function shippedBytes(src) {
  try {
    return execFileSync('git', ['-C', REPO, 'show', `origin/main:client/public${src}`], { stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 16 * 1024 * 1024 })
  } catch {
    return null
  }
}

function makeMaster(name, { still: id, width }, folder, manifest) {
  const still = manifest.stills.find(entry => entry.id === id)
  const crop = still?.crop
  if (!crop) throw new Error(`${name}: ${folder} has no still ${id} with a crop; capture it with run-blog-stills.sh`)
  const scenario = commit => {
    try {
      return stillScenario(id, scenarioSources(commit))
    } catch {
      return null
    }
  }
  const now = stillScenario(id)
  const problems = stillProblems(manifest, id, crop, { folder, scenario, now, size: pngSize })
  if (problems.length) throw new Error(`${name}: ${problems.join('; ')}`)
  const scale = still.deviceScaleFactor
  const deviceCrop = [crop.x, crop.y, crop.width, crop.height].map(value => Math.round(value * scale))
  const outWidth = Math.min(width, deviceCrop[2])
  const scratch = mkdtempSync(join(tmpdir(), 'feature-master-'))
  try {
    const png = join(scratch, 'master.png')
    writeFileSync(png, scaledPng(join(folder, still.file), { crop: deviceCrop, width: outWidth }))
    const size = pngSize(png)
    const files = {}
    for (const [format, src] of Object.entries(featureMasterFiles(name))) {
      const { bytes, quality } = encodeWithin(format, png, scratch)
      const shipped = shippedBytes(src)
      if (shipped && !shipped.equals(bytes)) {
        throw new Error(`${name}: main already ships ${src}, and /img/** is cached for a year; give this capture a new name in FEATURE_CAPTURES and on its pages`)
      }
      writeFileSync(publicFile(src), bytes)
      files[format] = { hash: contentHash(bytes), bytes: bytes.length, quality }
    }
    return {
      still: id,
      scene: now.hash,
      capturedAt: still.capturedAt,
      stackCommit: still.product.commit,
      captureRun: basename(folder),
      crop,
      width: size.width,
      height: size.height,
      files,
    }
  } finally {
    rmSync(scratch, { recursive: true, force: true })
  }
}

const sorted = value => (value && typeof value === 'object' && !Array.isArray(value)
  ? Object.fromEntries(Object.keys(value).sort().map(key => [key, sorted(value[key])]))
  : value)

const { values } = parseArgs({ options: { stills: { type: 'string' }, only: { type: 'string' } } })
if (!values.stills) {
  console.error('usage: feature-masters.mjs --stills <run folder|latest> [--only <still,still>]')
  process.exit(2)
}
const folder = stillsFolder(values.stills)
const manifest = readStills(folder)
const only = values.only ? new Set(values.only.split(',').map(part => part.trim()).filter(Boolean)) : null
const chosen = Object.entries(FEATURE_CAPTURES).filter(([name, { still }]) => !only || only.has(still) || only.has(name))
if (only && !chosen.length) {
  console.error(`--only ${values.only}: no feature capture takes that still (${Object.values(FEATURE_CAPTURES).map(entry => entry.still).join(', ')})`)
  process.exit(2)
}
const records = readFeatureCaptures()
let failed = 0
for (const [name, entry] of chosen) {
  try {
    const record = makeMaster(name, entry, folder, manifest)
    records[name] = record
    console.log(`${name}: ${record.width}x${record.height}, JPEG ${record.files.jpg.bytes} bytes (q${record.files.jpg.quality}), WebP ${record.files.webp.bytes} bytes (q${record.files.webp.quality}), from ${record.captureRun}/${entry.still}`)
  } catch (error) {
    failed += 1
    console.error(`error: ${error.message}`)
  }
}
writeFileSync(FEATURE_CAPTURE_RECORD_FILE, `${JSON.stringify(sorted(records), null, 2)}\n`)
console.log(`recorded in ${relative(REPO, FEATURE_CAPTURE_RECORD_FILE)}; next: npm run seo:captures -- --only ${chosen.map(([name]) => name).join(',')}`)
process.exitCode = failed ? 1 : 0
