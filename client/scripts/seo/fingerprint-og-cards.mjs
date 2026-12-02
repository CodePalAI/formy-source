#!/usr/bin/env node
// Byte-only publishing/checking; no generated-map import or graphics tools.
import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { lstatSync, mkdtempSync, readFileSync, readSync, readdirSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { OG_CARD_IDS, OG_CARD_WIDTH, OG_CARD_HEIGHT } from '../../data/seo/og-card-definitions.js'

const clientRoot = fileURLToPath(new URL('../../', import.meta.url))
const defaultDirectory = join(clientRoot, 'public/img/og')
const defaultManifest = join(clientRoot, 'data/seo/og-card-assets.generated.js')
const cardIdPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const fingerprintPattern = /^([a-z0-9]+(?:-[a-z0-9]+)*)\.([a-f0-9]{64})\.jpg$/
const maxJpegBytes = 4 * 1024 * 1024
const decodeBatchSize = 4
const decodeTimeoutMs = 10000
const decodedBatchMessage = 'JPEG pixels decoded\n'

function digest(bytes) {
  return createHash('sha256').update(bytes).digest('hex')
}

function readRegularFile(path, { optional = false, maxBytes = Infinity } = {}) {
  const stat = lstatSync(path, { throwIfNoEntry: false })
  if (!stat) {
    if (optional) return null
    throw new Error(`Missing OG asset: ${path}`)
  }
  if (!stat.isFile()) throw new Error(`OG asset must be a regular file: ${path}`)
  if (stat.size > maxBytes) throw new Error(`OG asset exceeds the ${maxBytes}-byte input limit: ${path}`)
  return readFileSync(path)
}

// Bound the decoder's allocations and work before it sees compressed data.
// This structural preflight is NOT validity proof: every accepted image must
// subsequently decode into pixels, without PDF.js's damaged-image recovery.
function inspectJpeg(bytes) {
  let offset = 2
  let frame = null
  let scans = 0
  while (offset < bytes.length) {
    if (bytes[offset++] !== 0xff) throw new Error('Invalid JPEG marker boundary')
    while (bytes[offset] === 0xff) offset++
    const marker = bytes[offset++]
    if (marker === 0xd9) {
      if (offset !== bytes.length || !frame || !scans) throw new Error('JPEG has no complete image scans')
      return frame
    }
    if (offset + 2 > bytes.length) throw new Error('Truncated JPEG segment')
    const length = bytes.readUInt16BE(offset)
    const end = offset + length
    if (length < 2 || end > bytes.length - 2) throw new Error('Invalid JPEG segment length')
    const start = offset + 2
    if ([0xc0, 0xc1, 0xc2].includes(marker)) {
      if (frame || length < 8) throw new Error('Invalid JPEG frame')
      const height = bytes.readUInt16BE(start + 1)
      const width = bytes.readUInt16BE(start + 3)
      const count = bytes[start + 5]
      if (bytes[start] !== 8 || !width || !height || width > OG_CARD_WIDTH || height > OG_CARD_HEIGHT) {
        throw new Error(`JPEG decoded dimensions/precision exceed 8-bit ${OG_CARD_WIDTH}x${OG_CARD_HEIGHT}`)
      }
      if (![1, 3, 4].includes(count) || length !== 8 + 3 * count) throw new Error('Invalid JPEG components')
      const ids = new Set()
      let blocks = 0
      for (let i = start + 6; i < end; i += 3) {
        const horizontal = bytes[i + 1] >> 4
        const vertical = bytes[i + 1] & 15
        if (ids.has(bytes[i]) || !horizontal || !vertical || horizontal > 4 || vertical > 4) {
          throw new Error('Invalid JPEG sampling factors')
        }
        ids.add(bytes[i])
        blocks += horizontal * vertical
      }
      if (blocks > 10) throw new Error('JPEG sampling exceeds the MCU block limit')
      frame = { width, height, ids }
    } else if (marker === 0xda) {
      const count = bytes[start]
      if (!frame || !count || count > frame.ids.size || length !== 6 + 2 * count || ++scans > 32) {
        throw new Error('Invalid JPEG scan or scan-count limit exceeded')
      }
      const selected = new Set()
      for (let i = start + 1; i < start + 1 + 2 * count; i += 2) {
        if (!frame.ids.has(bytes[i]) || selected.has(bytes[i])) throw new Error('Invalid JPEG scan component')
        selected.add(bytes[i])
      }
      const spectralStart = bytes[end - 3]
      const spectralEnd = bytes[end - 2]
      if (spectralStart > spectralEnd || spectralEnd > 63) throw new Error('Invalid JPEG spectral range')
      offset = end
      let entropyBytes = 0
      while (offset < bytes.length - 2) {
        if (bytes[offset] !== 0xff) {
          offset++
          entropyBytes++
          continue
        }
        if (bytes[offset + 1] === 0) {
          offset += 2
          entropyBytes++
          continue
        }
        if (bytes[offset + 1] >= 0xd0 && bytes[offset + 1] <= 0xd7) {
          offset += 2
          continue
        }
        break
      }
      if (!entropyBytes) throw new Error('JPEG scan has no encoded image data')
      continue
    } else if (![0xc4, 0xdb, 0xdd, 0xfe].includes(marker) && !(marker >= 0xe0 && marker <= 0xef)) {
      // In particular, reject DNL before it can change the bounded frame height.
      throw new Error('Unsupported JPEG marker')
    }
    offset = end
  }
  throw new Error('JPEG is missing its end marker')
}

function readJpg(path, pendingDecodes) {
  const bytes = readRegularFile(path, { maxBytes: maxJpegBytes })
  if (bytes.length < 5 || bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff
    || bytes.at(-2) !== 0xff || bytes.at(-1) !== 0xd9) {
    throw new Error(`Invalid JPEG signature: ${path}`)
  }
  const { width, height } = inspectJpeg(bytes)
  pendingDecodes.set(digest(bytes), { bytes, width, height })
  return bytes
}

function validateDecodedImages(images) {
  for (let offset = 0; offset < images.length; offset += decodeBatchSize) {
    const batch = images.slice(offset, offset + decodeBatchSize).map(({ bytes, width, height }) => ({
      data: bytes.toString('base64'), width, height,
    }))
    const result = spawnSync(process.execPath, [
      '--max-old-space-size=128', fileURLToPath(import.meta.url), '--decode-jpegs',
    ], {
      input: JSON.stringify(batch), encoding: 'utf8', timeout: decodeTimeoutMs,
      killSignal: 'SIGKILL', maxBuffer: 4096,
    })
    if (result.error || result.status !== 0 || result.stdout !== decodedBatchMessage || result.stderr) {
      throw new Error(`JPEG pixel decoding failed or required recovery (batch ${offset / decodeBatchSize + 1})`)
    }
  }
}

async function decodeJpegBatch() {
  const maxInputBytes = decodeBatchSize * (Math.ceil(maxJpegBytes / 3) * 4 + 128) + 2
  const chunks = []
  const buffer = Buffer.alloc(65536)
  let size = 0
  let count
  while ((count = readSync(0, buffer, 0, Math.min(buffer.length, maxInputBytes - size + 1), null))) {
    size += count
    if (size > maxInputBytes) throw new Error('JPEG decode batch input limit exceeded')
    chunks.push(Buffer.from(buffer.subarray(0, count)))
  }
  const batch = JSON.parse(Buffer.concat(chunks).toString('utf8'))
  if (!Array.isArray(batch) || !batch.length || batch.length > decodeBatchSize) throw new Error('Invalid JPEG decode batch')
  const { JpegImage, setVerbosityLevel, VerbosityLevel } = await import('pdfjs-dist/image_decoders/pdf.image_decoders.mjs')
  setVerbosityLevel(VerbosityLevel.WARNINGS)
  for (const image of batch) {
    if (typeof image.data !== 'string' || image.data.length > Math.ceil(maxJpegBytes / 3) * 4) {
      throw new Error('JPEG decode input limit exceeded')
    }
    const bytes = Buffer.from(image.data, 'base64')
    const { width, height, ids } = inspectJpeg(bytes)
    if (width !== image.width || height !== image.height) throw new Error('JPEG frame dimensions changed')
    // PDF.js warns before repairing offsets/heights. Abort that recovery before
    // it can allocate from repaired metadata. Only this isolated decoder process
    // changes console; the publishing process and client runtime are unaffected.
    const log = console.log
    console.log = () => { throw new Error('JPEG decoder attempted damaged-image recovery') }
    try {
      const jpeg = new JpegImage()
      jpeg.parse(bytes, { dnlScanLines: height })
      if (jpeg.width !== width || jpeg.height !== height || jpeg.numComponents !== ids.size
        || jpeg.components.some(component => !ids.has(component.index))) {
        throw new Error('Incomplete JPEG image components')
      }
      const pixels = jpeg.getData({ width, height, forceRGB: true })
      if (pixels.length !== width * height * 3) throw new Error('Incomplete JPEG pixel decode')
    } finally {
      console.log = log
    }
  }
  // Decoder warnings on stdout make the parent reject recovery/partial images.
  process.stdout.write(decodedBatchMessage)
}

export function fingerprintOgCards({
  directory = defaultDirectory,
  manifestPath = defaultManifest,
  cardIds = OG_CARD_IDS,
  check = false,
} = {}) {
  if (!Array.isArray(cardIds) || !cardIds.length
    || cardIds.some(id => typeof id !== 'string' || !cardIdPattern.test(id))
    || new Set(cardIds).size !== cardIds.length) {
    throw new Error('OG catalog must contain unique, nonempty, filename-safe card ids')
  }
  const ids = [...cardIds].sort()
  const legacyNames = new Set(ids.map(id => `${id}.jpg`))
  const pendingDecodes = new Map()

  // Validate the entire directory before writing anything, including retained
  // fingerprints: an immutable name must never silently acquire different bytes.
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name)
    // A directory holds the cards of one page family, each named after its own
    // bytes; scripts/seo/page-images/check.mjs checks them.
    if (entry.isDirectory()) continue
    if (!entry.isFile()) throw new Error(`OG asset must be a regular file: ${path}`)
    if (legacyNames.has(entry.name)) continue
    const fingerprint = entry.name.match(fingerprintPattern)
    if (!fingerprint) throw new Error(`Unexpected OG asset outside the catalog: ${path}`)
    if (digest(readJpg(path, pendingDecodes)) !== fingerprint[2]) {
      throw new Error(`Corrupt immutable OG asset (refusing to overwrite): ${path}`)
    }
  }

  const assets = ids.map(id => {
    const bytes = readJpg(join(directory, `${id}.jpg`), pendingDecodes)
    const hash = digest(bytes)
    const path = join(directory, `${id}.${hash}.jpg`)
    const existing = readRegularFile(path, { optional: true })
    if (existing && !existing.equals(bytes)) {
      throw new Error(`Conflicting immutable OG asset (refusing to overwrite): ${path}`)
    }
    return { id, bytes, hash, path, exists: existing !== null }
  })
  const hashes = Object.fromEntries(assets.map(({ id, hash }) => [id, hash]))
  const manifest = '// Generated by npm run seo:og:fingerprint. Do not edit.\n'
    + `export const OG_CARD_ASSET_HASHES = Object.freeze(${JSON.stringify(hashes, null, 2)})\n`
  const currentManifest = readRegularFile(manifestPath, { optional: true })
  const manifestMatches = currentManifest?.equals(Buffer.from(manifest)) === true
  validateDecodedImages([...pendingDecodes.values()])

  if (check) {
    const missing = assets.find(asset => !asset.exists)
    if (missing) throw new Error(`Missing fingerprinted OG asset: ${missing.path}; run npm run seo:og:fingerprint`)
    if (!manifestMatches) throw new Error(`Missing or stale OG digest map: ${manifestPath}; run npm run seo:og:fingerprint`)
    return hashes
  }

  for (const asset of assets) {
    if (!asset.exists) writeFileSync(asset.path, asset.bytes, { flag: 'wx' })
  }
  for (const asset of assets) {
    if (!readRegularFile(asset.path).equals(asset.bytes)) {
      throw new Error(`OG asset changed during publication: ${asset.path}`)
    }
  }

  // Publish the map last, atomically, on the same filesystem as its destination.
  // A failed run can leave unreferenced copies, but never a partially written map.
  if (!manifestMatches) {
    const work = mkdtempSync(join(dirname(manifestPath), '.og-card-assets-'))
    try {
      const temporary = join(work, 'map.js')
      writeFileSync(temporary, manifest, { flag: 'wx' })
      renameSync(temporary, manifestPath)
    } finally {
      rmSync(work, { recursive: true, force: true })
    }
  }
  return hashes
}

const entryPath = process.argv[1] ? resolve(process.argv[1]) : null
if (entryPath && lstatSync(entryPath, { throwIfNoEntry: false })
  && realpathSync(entryPath) === realpathSync(fileURLToPath(import.meta.url))) {
  try {
    const args = process.argv.slice(2)
    if (args.length === 1 && args[0] === '--decode-jpegs') {
      await decodeJpegBatch()
    } else {
      if (args.length > 1 || (args.length === 1 && args[0] !== '--check')) {
        throw new Error('Usage: node scripts/seo/fingerprint-og-cards.mjs [--check]')
      }
      const check = args[0] === '--check'
      const hashes = fingerprintOgCards({ check })
      console.log(`${check ? 'Checked' : 'Fingerprinted'} ${Object.keys(hashes).length} OG cards without rendering`)
    }
  } catch (error) {
    console.error(`OG asset error: ${(error instanceof Error ? error.message : String(error)).slice(0, 500)}`)
    process.exitCode = 1
  }
}
