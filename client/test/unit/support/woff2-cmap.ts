import { brotliDecompressSync } from 'node:zlib'

/**
 * Minimal WOFF2 → cmap reader.
 *
 * We need to know which codepoints a subset font ACTUALLY contains so the
 * `unicode-range` in css/fonts.css can be checked against reality. Declaring a
 * range the file does not cover is worse than not declaring it: the browser
 * picks that face, finds no glyph, and then walks the rest of the stack,
 * downloading every catch-all face on the way. That is a silent ~110 KB
 * regression on the LCP path, and the text still lands in a system fallback.
 *
 * Written by hand rather than pulled from a library because the only font
 * parser in the tree (fontkit) is a transitive dependency that does not import
 * cleanly. WOFF2 stores its tables Brotli-compressed, and node ships Brotli, so
 * this needs nothing extra. Only `cmap` is read, and `cmap` is never subject to
 * the WOFF2 table transforms (those apply to glyf/loca), so its bytes are
 * exactly as they would be in the equivalent TTF.
 */

/** Table tags addressable by 6-bit index in the WOFF2 table directory. */
const KNOWN_TAGS = [
  'cmap', 'head', 'hhea', 'hmtx', 'maxp', 'name', 'OS/2', 'post',
  'cvt ', 'fpgm', 'glyf', 'loca', 'prep', 'CFF ', 'VORG', 'EBDT',
  'EBLC', 'gasp', 'hdmx', 'kern', 'LTSH', 'PCLT', 'VDMX', 'vhea',
  'vmtx', 'BASE', 'GDEF', 'GPOS', 'GSUB', 'EBSC', 'JSTF', 'MATH',
  'CBDT', 'CBLC', 'COLR', 'CPAL', 'SVG ', 'sbix', 'acnt', 'avar',
  'bdat', 'bloc', 'bsln', 'cvar', 'fdsc', 'feat', 'fmtx', 'fvar',
  'gvar', 'hsty', 'just', 'lcar', 'mort', 'morx', 'opbd', 'prop',
  'trak', 'Zapf', 'Silf', 'Glat', 'Gloc', 'Feat', 'Sill',
]

/** WOFF2's variable-length integer: 7 bits per byte, high bit = continue. */
function readUIntBase128(buf: Buffer, offset: number): [number, number] {
  let value = 0
  for (let i = 0; i < 5; i++) {
    const byte = buf.readUInt8(offset + i)
    value = (value << 7) | (byte & 0x7f)
    if ((byte & 0x80) === 0) return [value >>> 0, offset + i + 1]
  }
  throw new Error('malformed UIntBase128 in WOFF2 table directory')
}

/** Pull the raw `cmap` table out of a WOFF2 file. */
function extractCmapTable(woff2: Buffer): Buffer {
  if (woff2.toString('latin1', 0, 4) !== 'wOF2') throw new Error('not a WOFF2 file')

  const numTables = woff2.readUInt16BE(12)
  const totalCompressedSize = woff2.readUInt32BE(20)

  let offset = 48
  const tables: Array<{ tag: string, length: number }> = []
  for (let i = 0; i < numTables; i++) {
    const flags = woff2.readUInt8(offset)
    offset += 1

    const tagIndex = flags & 0x3f
    let tag: string
    if (tagIndex === 0x3f) {
      tag = woff2.toString('latin1', offset, offset + 4)
      offset += 4
    }
    else {
      tag = KNOWN_TAGS[tagIndex]
    }

    let length: number
    ;[length, offset] = readUIntBase128(woff2, offset)

    // glyf/loca may carry a transform, which stores a second length. For those
    // two tags transform version 0 means "transformed"; for every other tag a
    // non-zero version means transformed.
    const transformVersion = (flags >> 6) & 0x03
    const transformed = (tag === 'glyf' || tag === 'loca')
      ? transformVersion === 0
      : transformVersion !== 0
    if (transformed) {
      ;[length, offset] = readUIntBase128(woff2, offset)
    }

    tables.push({ tag, length })
  }

  const decompressed = brotliDecompressSync(woff2.subarray(offset, offset + totalCompressedSize))

  let cursor = 0
  for (const table of tables) {
    if (table.tag === 'cmap') return decompressed.subarray(cursor, cursor + table.length)
    cursor += table.length
  }
  throw new Error('WOFF2 file has no cmap table')
}

function readFormat4(cmap: Buffer, start: number, out: Set<number>): void {
  const segCountX2 = cmap.readUInt16BE(start + 6)
  const segCount = segCountX2 / 2
  const endBase = start + 14
  const startBase = endBase + segCountX2 + 2
  const deltaBase = startBase + segCountX2
  const rangeBase = deltaBase + segCountX2

  for (let seg = 0; seg < segCount; seg++) {
    const end = cmap.readUInt16BE(endBase + seg * 2)
    const first = cmap.readUInt16BE(startBase + seg * 2)
    if (first === 0xffff) continue

    const idDelta = cmap.readInt16BE(deltaBase + seg * 2)
    const idRangeOffset = cmap.readUInt16BE(rangeBase + seg * 2)

    for (let cp = first; cp <= end; cp++) {
      let glyph: number
      if (idRangeOffset === 0) {
        glyph = (cp + idDelta) & 0xffff
      }
      else {
        const address = rangeBase + seg * 2 + idRangeOffset + (cp - first) * 2
        if (address + 1 >= cmap.length) continue
        glyph = cmap.readUInt16BE(address)
        if (glyph !== 0) glyph = (glyph + idDelta) & 0xffff
      }
      if (glyph !== 0) out.add(cp)
    }
  }
}

function readFormat12(cmap: Buffer, start: number, out: Set<number>): void {
  const nGroups = cmap.readUInt32BE(start + 12)
  for (let i = 0; i < nGroups; i++) {
    const base = start + 16 + i * 12
    const first = cmap.readUInt32BE(base)
    const last = cmap.readUInt32BE(base + 4)
    for (let cp = first; cp <= last; cp++) out.add(cp)
  }
}

/** Every codepoint the font can actually render. */
export function readCodepoints(woff2: Buffer): Set<number> {
  const cmap = extractCmapTable(woff2)
  const numSubtables = cmap.readUInt16BE(2)
  const covered = new Set<number>()

  for (let i = 0; i < numSubtables; i++) {
    const recordBase = 4 + i * 8
    const subtableOffset = cmap.readUInt32BE(recordBase + 4)
    const format = cmap.readUInt16BE(subtableOffset)
    if (format === 4) readFormat4(cmap, subtableOffset, covered)
    else if (format === 12) readFormat12(cmap, subtableOffset, covered)
  }

  return covered
}
