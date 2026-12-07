#!/usr/bin/env node
/**
 * Downloads the PDF fonts (lib/forms/pdf/pdfFontSpecs.js) from Google Fonts
 * into public/fonts/pdf and regenerates lib/forms/pdf/pdfFontManifest.generated.js.
 *
 * The renderer embeds these files into each document (lib/forms/pdf/pdfFonts.js)
 * instead of fetching Google Fonts at render time. Run this after changing the
 * font list or to pick up a new font version:
 *
 *   node scripts/fetch-pdf-fonts.mjs
 *
 * It asks Google for the same stylesheet Chromium gets, keeps every script
 * subset in Google's order, and stores each family's OFL licence beside its
 * files. Files a new run no longer references are deleted.
 */
import { createHash } from 'node:crypto'
import { mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { PDF_FONT_SPECS } from '../lib/forms/pdf/pdfFontSpecs.js'

const clientRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const fontsRoot = join(clientRoot, 'public/fonts/pdf')
const manifestPath = join(clientRoot, 'lib/forms/pdf/pdfFontManifest.generated.js')

// The headless Chromium the renderer runs; Google serves woff2 with unicode-range subsets to it.
const USER_AGENT = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/131.0.0.0 Safari/537.36'
const GSTATIC = /^https:\/\/fonts\.gstatic\.com\/s\/([a-z0-9]+)\/(v\d+)\/([A-Za-z0-9_-]+\.woff2)$/

async function fetchOk(url, as) {
  const response = await fetch(url, { headers: { 'User-Agent': USER_AGENT } })
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`)
  return as === 'text' ? response.text() : Buffer.from(await response.arrayBuffer())
}

function parseFaces(css, family) {
  const faces = []
  for (const [, body] of css.matchAll(/@font-face\s*\{([^}]*)\}/g)) {
    const prop = name => body.match(new RegExp(`${name}:\\s*([^;]+);`))?.[1].trim()
    const faceFamily = prop('font-family')?.replace(/^'|'$/g, '')
    if (faceFamily !== family) throw new Error(`${family}: unexpected face for ${faceFamily}`)
    const url = prop('src')?.match(/^url\(([^)]+)\) format\('woff2'\)$/)?.[1]
    const parts = url?.match(GSTATIC)
    if (!parts) throw new Error(`${family}: unexpected src ${prop('src')}`)
    faces.push({
      style: prop('font-style'),
      weight: Number(prop('font-weight')),
      display: prop('font-display'),
      unicodeRange: prop('unicode-range'),
      url,
      dir: parts[1],
      file: `${parts[1]}/${parts[2]}/${parts[3]}`,
    })
  }
  if (!faces.length) throw new Error(`${family}: no @font-face in the stylesheet`)
  return faces
}

/**
 * One face per (style, file, unicode-range), its weights collapsed into a
 * range. A variable font serves every requested weight from one file, so this
 * keeps each file once in the document; a static family keeps a face per weight.
 */
function collapseFaces(family, requestedWeights, faces) {
  const byKey = new Map()
  for (const face of faces) {
    const key = `${face.style}|${face.file}|${face.unicodeRange}`
    const entry = byKey.get(key) || { ...face, weights: [] }
    entry.weights.push(face.weight)
    byKey.set(key, entry)
  }

  return [...byKey.values()].map(({ weights, weight: _weight, ...face }) => {
    const sorted = [...new Set(weights)].sort((a, b) => a - b)
    const span = requestedWeights.filter(w => w >= sorted[0] && w <= sorted[sorted.length - 1])
    if (span.join() !== sorted.join()) {
      throw new Error(`${family}: ${face.file} serves weights ${sorted.join()}, not a contiguous run of ${requestedWeights.join()}`)
    }
    return { ...face, weight: sorted.length > 1 ? `${sorted[0]} ${sorted[sorted.length - 1]}` : String(sorted[0]) }
  })
}

function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    return statSync(path).isDirectory() ? walk(path) : [path]
  })
}

mkdirSync(fontsRoot, { recursive: true })
const families = {}
const files = {}
const licences = new Map()

for (const spec of PDF_FONT_SPECS) {
  const query = `family=${spec.family.replace(/ /g, '+')}:wght@${spec.weights}&display=swap`
  const css = await fetchOk(`https://fonts.googleapis.com/css2?${query}`, 'text')
  const faces = parseFaces(css, spec.family)
  const requestedWeights = spec.weights.split(';').map(Number)

  for (const face of faces) {
    if (files[face.file]) continue
    const bytes = await fetchOk(face.url)
    if (bytes.subarray(0, 4).toString('latin1') !== 'wOF2') throw new Error(`${face.url}: not a woff2 file`)
    const path = join(fontsRoot, face.file)
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, bytes)
    files[face.file] = { sha256: createHash('sha256').update(bytes).digest('hex'), bytes: bytes.length }
  }

  const dir = faces[0].dir
  const version = faces[0].file.split('/')[1]
  if (!licences.has(dir)) {
    const licence = await fetchOk(`https://raw.githubusercontent.com/google/fonts/main/ofl/${dir}/OFL.txt`, 'text')
    if (!/SIL OPEN FONT LICENSE/i.test(licence)) throw new Error(`${dir}: OFL.txt is not the SIL Open Font License`)
    writeFileSync(join(fontsRoot, dir, 'OFL.txt'), licence)
    licences.set(dir, { family: spec.family, version })
  }

  families[spec.family] = {
    weights: spec.weights,
    faces: collapseFaces(spec.family, requestedWeights, faces)
      .map(({ style, weight, display, unicodeRange, file }) => ({ style, weight, display, unicodeRange, file })),
  }
}

const keep = new Set([...Object.keys(files).map(file => join(fontsRoot, file)), ...[...licences.keys()].map(dir => join(fontsRoot, dir, 'OFL.txt')), join(fontsRoot, 'README.md')])
for (const path of walk(fontsRoot)) {
  if (!keep.has(path)) rmSync(path)
}
for (const dir of readdirSync(fontsRoot)) {
  const path = join(fontsRoot, dir)
  if (statSync(path).isDirectory()) {
    for (const version of readdirSync(path)) {
      const versionPath = join(path, version)
      if (statSync(versionPath).isDirectory() && !readdirSync(versionPath).length) rmSync(versionPath, { recursive: true })
    }
  }
}

const sortedFiles = Object.fromEntries(Object.entries(files).sort(([a], [b]) => a.localeCompare(b)))
writeFileSync(manifestPath, `// Generated by scripts/fetch-pdf-fonts.mjs. Do not edit by hand.
// The fonts every PDF embeds: per family, its @font-face rules in Google
// Fonts' order; per file under public/fonts/pdf, its SHA-256 and size.

export const PDF_FONT_FAMILIES = Object.freeze(${JSON.stringify(families, null, 2)})

export const PDF_FONT_FILES = Object.freeze(${JSON.stringify(sortedFiles, null, 2)})
`)

const rows = [...licences.entries()].map(([dir, { family, version }]) => {
  const bytes = Object.entries(files).filter(([file]) => file.startsWith(`${dir}/`)).reduce((sum, [, f]) => sum + f.bytes, 0)
  return `| ${family} | \`${dir}/${version}\` | ${families[family].weights.replace(/;/g, ', ')} | ${Math.round(bytes / 1024)} KB | SIL OFL 1.1 ([\`${dir}/OFL.txt\`](${dir}/OFL.txt)) |`
})
writeFileSync(join(fontsRoot, 'README.md'), `# PDF fonts

The fonts Formy's PDFs are drawn in. The PDF renderer embeds them into each
document (\`client/lib/forms/pdf/pdfFonts.js\`), so rendering a PDF never fetches
a font from a third party.

Downloaded from Google Fonts by \`client/scripts/fetch-pdf-fonts.mjs\` (do not
edit by hand; rerun the script). Every family is licensed under the SIL Open
Font License 1.1; each directory holds its \`OFL.txt\`, taken from
[google/fonts](https://github.com/google/fonts). The OFL permits bundling and
embedding the fonts, including in the PDFs we generate.

| Family | Files | Weights | Size | Licence |
| --- | --- | --- | --- | --- |
${rows.join('\n')}

Every script subset Google serves is kept (Hebrew, Latin, Latin Extended,
Cyrillic, Greek, Vietnamese, math and symbols, where the family has them),
and each is drawn only for the characters in its \`unicode-range\`.
`)

const total = Object.values(files).reduce((sum, f) => sum + f.bytes, 0)
console.log(`${Object.keys(files).length} files, ${Math.round(total / 1024)} KB, ${licences.size} families -> ${relative(clientRoot, fontsRoot).split(sep).join('/')}`)
