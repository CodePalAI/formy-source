// The build's last step: proves Nitro's public asset table still describes
// the files it serves. Read only; it never changes the table or a file.
//
// While it builds, Nitro measures every file in .output/public and writes its
// size and ETag into the server bundle (nitropack's public-assets-data). Its
// static handler serves each file with that Content-Length and ETag. A file
// written after Nitro measured it is cut off at the old length: on 2026-11-20
// production served sIxrWnFt.js as 129,457 of its 129,815 bytes, and its map
// as 92 bytes, in the middle of its debug_id, because Sentry's debug ids were
// injected after the build. They now go in before Nitro reads the files
// (scripts/sentry-sourcemaps.mjs), and this check fails the build, in CI and
// in the production image alike, should anything write to them afterwards.
//
// For every entry: the file must exist, and its size and ETag (Nitro's own
// `etag`) must match the table. A .gz or .br copy listed beside its plain file
// must also decompress to that file's bytes, so a copy that went stale fails
// too. Files on disk the table does not list are only counted.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { brotliDecompressSync, gunzipSync } from 'node:zlib'

// How the table reaches the server bundle: nitropack's public-assets-data
// module is `export default ${JSON.stringify(assets, null, 2)};`, which Rollup
// prints as `const assets = {...};` at the start of a line (`assets$1` should
// it rename it). Its body is JSON, so it opens on a quoted key, and no line
// inside it is `};`: unstorage's `assets$1 = {`, which holds methods, is not it.
const TABLE = /^const assets(?:\$\d+)? = (\{\}|\{\n {2}"[\s\S]*?\n\});$/gm
const COPY = /\.(gz|br)$/
const SHOWN = 50

// Nitro's own ETag: the `etag` package nitropack depends on.
export function nitroEtag() {
  const require = createRequire(import.meta.url)
  return createRequire(require.resolve('nitropack/package.json'))('etag')
}

function filesUnder(dir, keep) {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name))
    .filter(keep)
}

/** Nitro's public asset table, read from the server scripts under `serverDir`. */
export function readPublicAssetTable(serverDir) {
  const scripts = filesUnder(serverDir, (file) => file.endsWith('.mjs') && !file.slice(serverDir.length).split(/[\\/]/).includes('node_modules'))
  const found = []
  for (const file of scripts) {
    for (const match of readFileSync(file, 'utf8').matchAll(TABLE)) found.push({ file, body: match[1] })
  }
  if (found.length !== 1) {
    throw new Error(`Nitro's public asset table: expected one in the server scripts under ${serverDir}, found ${found.length}`)
  }
  const [{ file, body }] = found
  try {
    return { file, assets: JSON.parse(body) }
  } catch (error) {
    throw new Error(`Nitro's public asset table in ${file} is not JSON: ${error instanceof Error ? error.message : String(error)}`)
  }
}

function decompress(id, bytes) {
  return id.endsWith('.br') ? brotliDecompressSync(bytes) : gunzipSync(bytes)
}

/**
 * Checks every entry of Nitro's public asset table in `outputDir` (.output)
 * against its file. Returns `{ ok, file, checked, problems, unlisted, lines }`;
 * never throws for a mismatch, only reports it.
 */
export function verifyPublicAssets(outputDir, { createEtag = nitroEtag() } = {}) {
  const serverDir = join(outputDir, 'server')
  const publicDir = join(outputDir, 'public')
  const problems = []
  const counts = { files: 0, maps: 0, gz: 0, br: 0 }
  let table
  try {
    table = readPublicAssetTable(serverDir)
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    return { ok: false, file: null, checked: 0, problems: [message], unlisted: 0, lines: [`FAILED: ${message}`] }
  }
  const { file, assets } = table
  const listed = new Set()
  for (const [id, asset] of Object.entries(assets)) {
    if (asset.data !== undefined) {
      problems.push(`${id}: inlined in the table, not served from a file`)
      continue
    }
    const path = resolve(serverDir, asset.path)
    listed.add(path)
    if (id.endsWith('.map')) counts.maps++
    else if (id.endsWith('.gz')) counts.gz++
    else if (id.endsWith('.br')) counts.br++
    else counts.files++
    if (!existsSync(path)) {
      problems.push(`${id}: listed, and ${path} is missing`)
      continue
    }
    const contents = readFileSync(path)
    const size = statSync(path).size
    const etag = createEtag(contents)
    if (asset.size !== size) problems.push(`${id}: listed at ${asset.size} bytes, ${size} on disk`)
    if (asset.etag !== etag) problems.push(`${id}: listed with ETag ${asset.etag}, the file's is ${etag}`)
    const plainId = id.replace(COPY, '')
    if (plainId !== id && assets[plainId]?.path) {
      const plainPath = resolve(serverDir, assets[plainId].path)
      if (existsSync(plainPath)) {
        let same
        try {
          same = decompress(id, contents).equals(readFileSync(plainPath))
        } catch (error) {
          problems.push(`${id}: does not decompress (${error instanceof Error ? error.message : String(error)})`)
          continue
        }
        if (!same) problems.push(`${id}: does not decompress to ${plainId}`)
      }
    }
  }
  const unlisted = existsSync(publicDir) ? filesUnder(publicDir, (path) => !listed.has(path)).length : 0
  const checked = Object.keys(assets).length
  const lines = [
    `table: ${file}`,
    `checked ${checked} entries (${counts.files} files, ${counts.maps} maps, ${counts.gz} .gz, ${counts.br} .br); ${unlisted} files in public are not listed`,
    ...problems.slice(0, SHOWN).map((problem) => `MISMATCH ${problem}`),
    ...(problems.length > SHOWN ? [`... and ${problems.length - SHOWN} more`] : []),
    problems.length === 0 ? 'OK: every listed file has the size and ETag the server sends' : `FAILED: ${problems.length} mismatches; the server would send these files cut off or stale`,
  ]
  return { ok: problems.length === 0, file, checked, problems, unlisted, lines }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const result = verifyPublicAssets(resolve(process.argv[2] ?? fileURLToPath(new URL('../.output', import.meta.url))))
  for (const line of result.lines) console.log(`[verify-public-assets] ${line}`)
  process.exitCode = result.ok ? 0 : 1
}
