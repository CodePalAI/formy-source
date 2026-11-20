import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { setFlagsFromString } from 'node:v8'
import { runInNewContext } from 'node:vm'
import { describe, expect, it } from 'vitest'
import type { rollup as Rollup } from 'rollup'

// client/patches/rollup+*.patch: Module.setSource re-wraps each map transform()
// already wrapped lazily, and reading `mappings` to do so decoded the first
// wrapper's copy. Whatever still held that wrapper (a plugin context does, and
// most of the client build's modules were held) kept the decoded arrays: 450
// MiB in the client build. The patched wrappers share one cache, which
// setSource re-encodes. PATCHES.md says when the patch can go.
const clientRoot = resolve(__dirname, '../..')

// The package directory `name` resolves to from `from`, as Node finds it.
function packageDir(from: string, name: string) {
  const found = createRequire(join(from, 'package.json')).resolve.paths(name)
    ?.map(path => join(path, name))
    .find(path => existsSync(join(path, 'package.json')))
  if (!found) throw new Error(`${name} does not resolve from ${from}`)
  return found
}

// The Rollup each build loads: Vite's for the client and server builds,
// nitropack's (through Nuxt's Nitro server) for Nitro.
const vite = packageDir(clientRoot, 'vite')
const nitropack = packageDir(packageDir(packageDir(clientRoot, 'nuxt'), '@nuxt/nitro-server'), 'nitropack')
const builds = { Vite: packageDir(vite, 'rollup'), Nitro: packageDir(nitropack, 'rollup') }
const patched = join(clientRoot, 'node_modules/rollup')

let gc: () => void
function liveBytes() {
  if (!gc) {
    setFlagsFromString('--expose-gc')
    gc = runInNewContext('gc')
  }
  gc()
  gc()
  return process.memoryUsage().heapUsed
}

const SEGMENTS = 1_000_000

async function heldAfterBuild(rollup: typeof Rollup) {
  // One original line, a mapping for each of its first million columns: about
  // 5 MB encoded, over 40 MB decoded.
  const mappings = `AAAA${',CAAC'.repeat(SEGMENTS - 1)}`
  const contexts: unknown[] = []
  const before = liveBytes()
  const bundle = await rollup({
    input: 'entry',
    logLevel: 'silent',
    plugins: [
      {
        name: 'mapped',
        resolveId: id => (id === 'entry' ? id : null),
        load: id => (id === 'entry' ? 'export default 1\n' : null),
        transform: code => ({ code: `${code}\n`, map: { version: 3, sources: ['entry'], names: [], mappings } }),
      },
      {
        name: 'holder',
        transform() {
          contexts.push(this)
          return null
        },
      },
    ],
  })
  const held = liveBytes() - before
  const { output } = await bundle.generate({ sourcemap: true })
  await bundle.close()
  expect(contexts).toHaveLength(1)
  return { held, map: output[0].map! }
}

describe('Rollup keeps one copy of each transform map', () => {
  // A Vite or Nuxt upgrade that brought its own Rollup would build with a copy
  // the patch (named for the top-level package) leaves unpatched.
  it('in the one patched copy, which Vite and Nitro both load', () => {
    expect(builds).toEqual({ Vite: patched, Nitro: patched })
    const lock = JSON.parse(readFileSync(join(clientRoot, 'package-lock.json'), 'utf8'))
    expect(Object.keys(lock.packages).filter(path => path.endsWith('node_modules/rollup'))).toEqual(['node_modules/rollup'])
  })

  it.each([
    ['ES module', async () => (await import(pathToFileURL(join(patched, 'dist/es/rollup.js')).href)).rollup],
    ['CommonJS', async () => createRequire(import.meta.url)(join(patched, 'dist/rollup.js')).rollup],
  ])('in its %s build, encoded, however long a plugin holds its context', async (_, load) => {
    const { held, map } = await heldAfterBuild(await load() as typeof Rollup)
    expect(held).toBeLessThan(20 * 1024 * 1024)
    // The chunk map still traces through the transform map.
    expect(map.sources).toEqual(['entry'])
    expect(map.mappings.startsWith('AAAA')).toBe(true)
  })
})
