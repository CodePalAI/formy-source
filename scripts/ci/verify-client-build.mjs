import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { brotliDecompressSync, gunzipSync } from 'node:zlib'

function filesBelow(root) {
  return readdirSync(root, { recursive: true, withFileTypes: true })
    .filter(entry => entry.isFile())
    .map(entry => join(entry.parentPath, entry.name))
}

export function verifyClientBuild(root, version) {
  assert(version, 'An expected release version is required')
  assert.equal(process.env.APP_VERSION, version, 'Runtime release differs from the build')
  assert.equal(process.env.NUXT_APP_VERSION, version, 'Nuxt release differs from the build')
  assert.equal(process.env.NODE_OPTIONS, '--max-old-space-size=1536', 'The runtime heap changed')
  assert.equal(
    process.env.NUXT_PUBLIC_SOURCE_CODE_URL,
    `https://github.com/CodePalAI/formy-source/archive/refs/tags/source-${version}.tar.gz`,
    'Public source provenance changed',
  )
  assert(statSync(join(root, 'server/index.mjs')).isFile(), 'Nitro entrypoint is missing')

  const publicDir = resolve(root, 'public')
  const assets = filesBelow(join(publicDir, '_nuxt'))
  assert(assets.some(file => file.endsWith('.js')), 'Client JavaScript is missing')
  assert(assets.some(file => file.endsWith('.css')), 'Client CSS is missing')
  const publicFiles = filesBelow(publicDir)
  const compressed = { gzip: 0, brotli: 0 }
  let fontReferences = 0
  let sourceMaps = 0

  for (const file of publicFiles) {
    if (file.endsWith('.gz') || file.endsWith('.br')) {
      const original = file.slice(0, -3)
      assert(existsSync(original), `Compressed asset has no original: ${relative(publicDir, file)}`)
      const isGzip = file.endsWith('.gz')
      const restored = (isGzip ? gunzipSync : brotliDecompressSync)(readFileSync(file))
      assert(restored.equals(readFileSync(original)), `Compression changed ${relative(publicDir, original)}`)
      compressed[isGzip ? 'gzip' : 'brotli']++
    }
    if (file.endsWith('.css')) {
      for (const match of readFileSync(file, 'utf8').matchAll(/url\(\s*(['"]?)([^)'"]+)\1\s*\)/g)) {
        const url = match[2].trim().split(/[?#]/, 1)[0]
        if (!/\.(?:woff2?|ttf|otf)$/i.test(url) || /^(?:https?:)?\/\//.test(url)) continue
        const target = url.startsWith('/')
          ? resolve(publicDir, `.${decodeURI(url)}`)
          : resolve(dirname(file), decodeURI(url))
        assert(target.startsWith(`${publicDir}${sep}`), 'A font reference escapes public assets')
        assert(existsSync(target), `Missing font: ${relative(publicDir, target)}`)
        const font = statSync(target)
        assert(font.isFile() && font.size > 0, `Empty font: ${relative(publicDir, target)}`)
        fontReferences++
      }
    }
  }
  assert(compressed.gzip > 0 && compressed.brotli > 0, 'Final gzip/Brotli assets are missing')
  assert(fontReferences > 0, 'No packaged font references were verified')

  for (const file of [...assets, ...filesBelow(join(root, 'server/chunks'))]) {
    if (!file.endsWith('.map')) continue
    const map = JSON.parse(readFileSync(file, 'utf8'))
    assert.equal(map.version, 3, 'Invalid source-map version')
    assert(typeof map.mappings === 'string' || Array.isArray(map.sections), 'Invalid source-map mappings')
    assert(existsSync(file.slice(0, -4)), 'Source map has no compiled asset')
    sourceMaps++
  }
  assert(sourceMaps > 0, 'Final source maps are missing')

  return { version, publicFiles: publicFiles.length, compressed, fontReferences, sourceMaps }
}

if (process.argv[1] === '-' || (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url))) {
  console.log(JSON.stringify(verifyClientBuild(process.argv[2], process.argv[3])))
}
