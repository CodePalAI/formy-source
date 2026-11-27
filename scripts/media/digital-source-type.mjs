#!/usr/bin/env node
// Reads and writes the IPTC Digital Source Type of Formy's media files: the
// field that says a file was made with generative AI, which Google reads from
// an image (https://developers.google.com/search/docs/appearance/structured-data/image-license-metadata#iptc-photo-metadata).
// SEO + GEO plan item #6; the codes and the wording are in client/lib/seo/ai-media.js.
//
//   node scripts/media/digital-source-type.mjs check [--expect <code>] <file>...
//   node scripts/media/digital-source-type.mjs embed --type <code> <file>...
//
// `check` prints each file's code (or "none") and exits 1 when a file has none,
// or a code other than --expect. It reads JPEG, WebP, AVIF and MP4.
//
// `embed` writes one XMP packet holding only the code, in place and without
// re-encoding: into a JPEG as an APP1 segment (an older XMP segment is
// replaced, every other byte is kept), into a WebP with webpmux. An AVIF has
// no lossless route here: give avifenc the packet at encode time (--xmp), as
// scripts/template-videos/build-cover.mjs does. A file that already carries
// exactly this packet is left alone, so a rerun changes nothing.
//
// Codes: trainedAlgorithmicMedia (a generated image), compositeSynthetic (a
// composite with generated elements, such as a video poster: a generated photo
// under Formy's badge and headline).
//
// /video/** and /img/** are cached as immutable by file name. A metadata-only
// change keeps every pixel, so it may keep the name: the deploy invalidates the
// edge whenever the public tree changes, and a cached copy shows the same
// picture.

import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { extname, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { IPTC_DIGITAL_SOURCE_TYPE, digitalSourceTypeXmp } from '../../client/lib/seo/ai-media.js'

const XMP_APP1_HEADER = Buffer.from('http://ns.adobe.com/xap/1.0/\0', 'latin1')
const MAX_SEGMENT_PAYLOAD = 0xFFFF - 2
const CODE_BY_URI = new Map(Object.entries(IPTC_DIGITAL_SOURCE_TYPE).map(([code, uri]) => [uri, code]))
const CODES = Object.keys(IPTC_DIGITAL_SOURCE_TYPE)

const USAGE = `Usage:
  node scripts/media/digital-source-type.mjs check [--expect <code>] <file>...
  node scripts/media/digital-source-type.mjs embed --type <code> <file>...

Codes: ${CODES.join(', ')}`

class UsageError extends Error {}

/** The header segments of a JPEG, up to and including its first scan (SOS). */
export function jpegSegments(bytes) {
  if (bytes.length < 4 || bytes[0] !== 0xFF || bytes[1] !== 0xD8) throw new Error('not a JPEG (no SOI marker)')
  const segments = []
  let offset = 2
  while (offset + 4 <= bytes.length) {
    if (bytes[offset] !== 0xFF) throw new Error(`malformed JPEG: no marker at byte ${offset}`)
    const marker = bytes[offset + 1]
    // Fill bytes and the markers that carry no length.
    if (marker === 0xFF) {
      offset += 1
      continue
    }
    if (marker === 0x01 || (marker >= 0xD0 && marker <= 0xD8)) {
      offset += 2
      continue
    }
    if (marker === 0xD9) break
    const end = offset + 2 + bytes.readUInt16BE(offset + 2)
    if (end > bytes.length) throw new Error(`malformed JPEG: segment 0x${marker.toString(16)} runs past the file`)
    segments.push({ marker, start: offset, end })
    // The entropy-coded scan follows SOS: nothing after it is a header.
    if (marker === 0xDA) break
    offset = end
  }
  return segments
}

const isXmpSegment = (bytes, segment) => segment.marker === 0xE1
  && bytes.subarray(segment.start + 4, segment.start + 4 + XMP_APP1_HEADER.length).equals(XMP_APP1_HEADER)

/** The code a file's metadata states (its URI when Formy has no name for it), or null. */
export function readDigitalSourceType(bytes) {
  const match = Buffer.from(bytes).toString('latin1').match(/DigitalSourceType(?:\s*=\s*"|>)\s*([^"<\s]+)/)
  if (!match) return null
  return CODE_BY_URI.get(match[1]) ?? match[1]
}

/**
 * The JPEG with one XMP APP1 segment holding `xmp`, right after the JFIF
 * (APP0) and Exif (APP1) segments that open the file, instead of any XMP
 * segment it had. Every other byte is kept, so the picture does not change.
 */
export function withJpegXmp(bytes, xmp) {
  const payload = Buffer.concat([XMP_APP1_HEADER, Buffer.from(xmp, 'utf8')])
  if (payload.length > MAX_SEGMENT_PAYLOAD) throw new Error('the XMP packet does not fit in one JPEG segment')
  const segment = Buffer.alloc(4 + payload.length)
  segment.writeUInt16BE(0xFFE1, 0)
  segment.writeUInt16BE(payload.length + 2, 2)
  payload.copy(segment, 4)

  const parts = []
  let cursor = 0
  for (const each of jpegSegments(bytes)) {
    if (!isXmpSegment(bytes, each)) continue
    parts.push(bytes.subarray(cursor, each.start))
    cursor = each.end
  }
  parts.push(bytes.subarray(cursor))
  const withoutXmp = Buffer.concat(parts)

  let insertAt = 2
  for (const each of jpegSegments(withoutXmp)) {
    if (each.marker !== 0xE0 && each.marker !== 0xE1) break
    insertAt = each.end
  }
  return Buffer.concat([withoutXmp.subarray(0, insertAt), segment, withoutXmp.subarray(insertAt)])
}

function runTool(command, args) {
  const result = spawnSync(command, args, { encoding: 'utf8' })
  if (result.error?.code === 'ENOENT') return { code: 127, stderr: `${command}: not found` }
  return { code: result.status ?? 1, stderr: result.stderr || '' }
}

/** Writes the code into one file: 'written' or 'unchanged'. Throws on a format it cannot take. */
export function embedFile(path, code, { exec = runTool } = {}) {
  const xmp = digitalSourceTypeXmp(code)
  const bytes = readFileSync(path)
  const type = extname(path).toLowerCase()
  if (type === '.jpg' || type === '.jpeg') {
    const next = withJpegXmp(bytes, xmp)
    if (next.equals(bytes)) return 'unchanged'
    writeFileSync(path, next)
    return 'written'
  }
  if (type === '.webp') {
    if (bytes.includes(Buffer.from(xmp, 'utf8'))) return 'unchanged'
    const xmpPath = `${path}.xmp.tmp`
    const output = `${path}.out.tmp`
    writeFileSync(xmpPath, xmp)
    try {
      const result = exec('webpmux', ['-set', 'xmp', xmpPath, path, '-o', output])
      if (result.code !== 0) throw new Error(`webpmux failed (exit ${result.code}): ${result.stderr.trim()}`)
      renameSync(output, path)
    }
    finally {
      rmSync(xmpPath, { force: true })
      rmSync(output, { force: true })
    }
    return 'written'
  }
  throw new Error('only a JPEG or a WebP takes the field without re-encoding; give avifenc --xmp at encode time')
}

export function parseArgs(argv) {
  const [command, ...rest] = argv
  if (!command || command === '--help' || command === '-h') return { help: true }
  if (command !== 'check' && command !== 'embed') throw new UsageError(`unknown command "${command}"`)
  const options = { command, code: null, files: [] }
  for (let index = 0; index < rest.length; index++) {
    const arg = rest[index]
    if (arg === (command === 'embed' ? '--type' : '--expect')) {
      const value = rest[++index]
      if (!CODES.includes(value)) throw new UsageError(`${arg} needs one of: ${CODES.join(', ')}`)
      options.code = value
    }
    else if (arg.startsWith('--')) throw new UsageError(`unknown option ${arg}`)
    else options.files.push(arg)
  }
  if (!options.files.length) throw new UsageError('give at least one file')
  if (command === 'embed' && !options.code) throw new UsageError('embed needs --type <code>')
  return options
}

export function run(argv, { log = console.log, error = console.error, exec = runTool } = {}) {
  let options
  try {
    options = parseArgs(argv)
  }
  catch (problem) {
    if (!(problem instanceof UsageError)) throw problem
    error(`${problem.message}\n\n${USAGE}`)
    return 2
  }
  if (options.help) {
    log(USAGE)
    return 0
  }
  let failed = false
  for (const file of options.files) {
    const path = resolve(file)
    if (!existsSync(path)) {
      error(`${file}: no such file`)
      failed = true
      continue
    }
    try {
      if (options.command === 'embed') {
        log(`${embedFile(path, options.code, { exec })}  ${file}  ${options.code}`)
        continue
      }
      const found = readDigitalSourceType(readFileSync(path))
      const ok = Boolean(found) && (!options.code || found === options.code)
      if (!ok) failed = true
      log(`${ok ? 'ok  ' : 'FAIL'}  ${file}  ${found || 'none'}`)
    }
    catch (problem) {
      error(`${file}: ${problem.message}`)
      failed = true
    }
  }
  return failed ? 1 : 0
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  process.exitCode = run(process.argv.slice(2))
}
