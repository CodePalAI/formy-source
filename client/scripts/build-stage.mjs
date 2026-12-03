import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { join, resolve, sep } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { setFlagsFromString } from 'node:v8'
import { runInNewContext } from 'node:vm'
import { createHeapWatch, heapRecorder, heapRecordsPath, heapWatchPlugin } from './build-report.mjs'
import {
  assertBuildIdentity,
  assertGeneratedDist,
  createBuildIdentity,
  hashBuildInput,
  snapshotVueArtifacts,
  writeBuildIdentity,
} from './build-identity.mjs'
import { clientInjectionPath, injectClientDebugIds, writeClientInjection } from './sentry-sourcemaps.mjs'

const require = createRequire(import.meta.url)

// Releasing the client build. The Vue phase runs Nuxt's client and server Vite
// builds in one process, so anything that still reaches the finished client
// build keeps its whole Rollup graph alive through the server build. On
// 2026-10-13 that was 3.7 GiB, which took the phase to 6.5 GiB live: more than
// the 7.75 GiB CI runner can hold, so the build spent most of its 20-45 minutes
// swapping. Heap snapshots found two holders that outlast the client build:
// - @nuxt/ui registers one @tailwindcss/vite instance for both builds. It keeps
//   each build's CSS roots, whose compilers hold that build's plugin context,
//   and its resolved config. Each build now gets a fresh instance.
// - @nuxtjs/i18n's macro transform runs compiler-sfc's parse() over compiled
//   code. The failed results stay in compiler-sfc's module-level parseCache, and
//   their errors' stack frames hold the plugin context. It is cleared after
//   each build.
// With both gone the phase peaked at ~3.8 GiB live that day (later measurements
// are with CLIENT_BUILD_HEAP_MB in docker/Dockerfile.client). The server build
// starts by checking that the client build was released, so a dependency that
// adds another holder fails the build there, saying so, rather than slowing it
// down or running it out of heap.
export const TAILWIND_VITE_PLUGINS = [
  '@tailwindcss/vite:scan',
  '@tailwindcss/vite:generate:serve',
  '@tailwindcss/vite:generate:build',
]

// Swaps the @tailwindcss/vite plugins in a Vite plugin list for a fresh
// instance's, in place. Returns false when there are none.
export function replaceSharedTailwindPlugins(plugins, createTailwind) {
  const positions = []
  plugins.forEach((plugin, index) => {
    if (TAILWIND_VITE_PLUGINS.includes(plugin?.name)) positions.push(index)
  })
  if (positions.length === 0) return false
  const found = positions.map((index) => plugins[index].name)
  if (found.join() !== TAILWIND_VITE_PLUGINS.join()) {
    throw new Error(`Expected one @tailwindcss/vite instance among the Vite plugins, found: ${found.join(', ')}.`)
  }
  const fresh = [createTailwind()].flat()
  if (fresh.map((plugin) => plugin?.name).join() !== TAILWIND_VITE_PLUGINS.join()) {
    throw new Error('@tailwindcss/vite returned an unexpected set of plugins.')
  }
  positions.forEach((index, offset) => {
    plugins[index] = fresh[offset]
  })
  return true
}

// Collects twice. A native handle lets go of what its callbacks reach only
// once its weak callbacks have run, after the collection that found it
// unreachable, so one collection can leave the client build reachable until
// the next. Vite's reporter leaves hundreds of zlib handles from measuring each
// client chunk's gzip size: on 2026-10-14 one collection failed the check in
// most local builds, and in none with that measurement turned off.
let gc
function collectGarbage() {
  if (!gc) {
    setFlagsFromString('--expose-gc')
    gc = runInNewContext('gc')
  }
  gc()
  gc()
}

// A Rollup module's info object is owned by the build's module graph and holds
// that graph through its getters: it is collectable exactly when nothing reaches
// the graph any more. The check runs at the server build's buildStart, after
// Vite has resolved the server config: until then Nuxt's own nuxt:environments
// plugin, which both builds share, still holds the config of the build before.
//
// What the client build leaves in flight lets go only once the event loop has
// turned: native handles whose weak callbacks have not run yet, and their own
// callbacks. On 2026-10-17 that outlasted the two collections in most cold
// builds of a branch with more client chunks, and passed in others. So before
// failing, the check yields and collects again, a bounded number of times: a
// real holder outlasts every round, and the log says which round let go.
export const RELEASE_ROUNDS = 8
const RELEASE_PAUSE_MS = 50

export function createClientReleaseProbe(log = console.log) {
  let reference
  return {
    record: {
      name: 'formy:client-release-probe',
      buildEnd() {
        const [id] = this.getModuleIds()
        const info = id === undefined ? null : this.getModuleInfo(id)
        reference = info ? new WeakRef(info) : undefined
      },
    },
    check: {
      name: 'formy:client-release-check',
      async buildStart() {
        if (!reference) throw new Error('The client build finished without reaching its release probe.')
        collectGarbage()
        let round = 0
        while (reference.deref() !== undefined && round < RELEASE_ROUNDS) {
          round += 1
          await new Promise((resolve) => setImmediate(resolve))
          await new Promise((resolve) => setTimeout(resolve, RELEASE_PAUSE_MS))
          collectGarbage()
        }
        if (reference.deref() !== undefined) {
          throw new Error(`The client Vite build is still reachable as the server build starts, after ${RELEASE_ROUNDS} more collections, which roughly doubles the Vue phase heap. Something new holds it; see "Releasing the client build" in scripts/build-stage.mjs.`)
        }
        const after = round === 0 ? '' : `, after ${round} more collection${round === 1 ? '' : 's'}`
        log(`[build] The client build was released before the server build (${Math.round(process.memoryUsage().heapUsed / 1048576)} MiB live${after}).`)
      },
    },
  }
}

// Releasing what @vitejs/plugin-vue keeps of each SFC. The plugin caches every
// SFC's descriptor in a module-level Map for the life of the process, and its
// compiled script in a WeakMap keyed by that descriptor. They hold the
// template's AST, the Babel ASTs of the script blocks, and compiler-sfc's
// per-character maps of the blocks (a mapping for every character that is not
// whitespace), which no plugin reads once the SFC's own modules are compiled.
// A heap profile of the client build on 2026-11-03 found 750 MiB of them still
// held at its end. Once a Vite build has transformed its last module, nothing
// reads a descriptor again: the next build parses every SFC afresh
// (compiler-sfc's parse cache would hand it the same objects back, so it is
// cleared here as well as after the Vue phase). So each build's buildEnd drops
// those fields from every descriptor and compiled script it made, and leaves in
// their place a getter that fails the build if anything reads one after all,
// rather than letting it compile without its AST or source map.
export const RELEASED_SFC_FIELDS = {
  template: ['ast', 'map'],
  block: ['map'],
  script: ['scriptAst', 'scriptSetupAst', 'map'],
}
const TRACKED_SFC_COMPILER = Symbol.for('formy.build-stage.tracked-sfc-compiler')

function releaseField(owner, field) {
  if (!owner || !Object.hasOwn(owner, field)) return
  Object.defineProperty(owner, field, {
    configurable: true,
    enumerable: true,
    get() {
      throw new Error(`An SFC's ${field} was read after the Vite build that made it had finished and released it; see "Releasing what @vitejs/plugin-vue keeps" in scripts/build-stage.mjs.`)
    },
    set(value) {
      Object.defineProperty(owner, field, { configurable: true, enumerable: true, writable: true, value })
    },
  })
}

export function releaseSfcDescriptor(descriptor) {
  for (const field of RELEASED_SFC_FIELDS.template) releaseField(descriptor.template, field)
  for (const block of [descriptor.script, descriptor.scriptSetup, ...(descriptor.styles ?? []), ...(descriptor.customBlocks ?? [])]) {
    for (const field of RELEASED_SFC_FIELDS.block) releaseField(block, field)
  }
}

export function releaseCompiledScript(script) {
  for (const field of RELEASED_SFC_FIELDS.script) releaseField(script, field)
}

export function createVueSfcRelease(log = console.log) {
  const descriptors = new Set()
  const scripts = new Set()
  let compiler
  return {
    name: 'formy:vue-sfc-release',
    buildStart(options) {
      const vueOptions = options.plugins.find((plugin) => plugin?.name === 'vite:vue')?.api?.options
      if (typeof vueOptions?.compiler?.parse !== 'function' || typeof vueOptions.compiler.compileScript !== 'function') {
        throw new Error('@vitejs/plugin-vue no longer exposes its compiler-sfc as api.options.compiler; see "Releasing what @vitejs/plugin-vue keeps" in scripts/build-stage.mjs.')
      }
      let tracked = vueOptions.compiler
      if (!tracked[TRACKED_SFC_COMPILER]) {
        const original = tracked
        const state = { original, released: new WeakSet(), sink: null }
        tracked = Object.create(original, {
          [TRACKED_SFC_COMPILER]: { value: state },
          parse: {
            value(source, parseOptions) {
              const result = original.parse(source, parseOptions)
              if (state.released.has(result.descriptor)) {
                throw new Error(`compiler-sfc returned the descriptor of ${result.descriptor.filename} that an earlier Vite build released; see "Releasing what @vitejs/plugin-vue keeps" in scripts/build-stage.mjs.`)
              }
              state.sink?.descriptors.add(result.descriptor)
              return result
            },
          },
          compileScript: {
            value(descriptor, scriptOptions) {
              const script = original.compileScript(descriptor, scriptOptions)
              if (script) state.sink?.scripts.add(script)
              return script
            },
          },
        })
        vueOptions.compiler = tracked
      }
      compiler = tracked[TRACKED_SFC_COMPILER]
      compiler.sink = { descriptors, scripts }
    },
    buildEnd() {
      if (!compiler) return
      for (const descriptor of descriptors) {
        releaseSfcDescriptor(descriptor)
        compiler.released.add(descriptor)
      }
      for (const script of scripts) releaseCompiledScript(script)
      log(`[build] Released the compiled parts of ${descriptors.size} SFCs.`)
      descriptors.clear()
      scripts.clear()
      compiler.sink = null
      compiler.original.parseCache?.clear()
      compiler = undefined
    },
  }
}

function hasNativeSourcemapImporter(plugins) {
  return plugins.flat(Infinity).some((plugin) => plugin?.name === 'nuxt:sourcemap-import')
}

// Per-character source maps. Nuxt's transforms, @vue/compiler-sfc's
// compileScript and @rollup/plugin-replace, which Nitro runs over every module
// and every rendered chunk, ask magic-string for `hires: true`: a mapping for
// every character they leave in place. Rollup keeps each module's transform
// maps until its chunks render. `hires: 'boundary'`, which Vite and @sentry's
// plugins already use, maps the start of every word and every character outside
// a word. That is every token boundary, which is where Rollup's chunk maps, the
// minifier's and @sentry's look positions up, and where a stack frame points; a
// position inside a word resolves to the word's start.
// At the same 5120 MiB heap on 2026-10-17 this took the Nitro phase's live peak
// from 4080-4320 to 3310 MiB, the client build's from 4570-4600 to 4150 MiB and
// the server build's from 4060-4090 to 3780 MiB. The emitted client maps came
// out byte for byte the same. The server maps shrank from 132 to 79 MiB and
// resolve as before: of 17.8 million positions, 51 moved to another column of
// the same line, all on one line that Nuxt generates for an `await`.
const COARSENED_SOURCEMAPS = Symbol.for('formy.build-stage.boundary-sourcemaps')

// Makes `hires: true` mean `hires: 'boundary'` for one MagicString class, in
// place. Returns false when it already does.
export function coarsenSourcemaps(MagicString) {
  const prototype = MagicString?.prototype
  if (typeof prototype?.generateDecodedMap !== 'function') {
    throw new Error('magic-string no longer generates maps through generateDecodedMap; see "Per-character source maps" in scripts/build-stage.mjs.')
  }
  if (Object.hasOwn(prototype, COARSENED_SOURCEMAPS)) return false
  const generateDecodedMap = prototype.generateDecodedMap
  Object.defineProperty(prototype, 'generateDecodedMap', {
    configurable: true,
    writable: true,
    value: function (options) {
      return generateDecodedMap.call(this, options?.hires === true ? { ...options, hires: 'boundary' } : options)
    },
  })
  Object.defineProperty(prototype, COARSENED_SOURCEMAPS, { value: true })
  return true
}

// The copies of magic-string a build makes transform maps with: the hoisted one
// in both module formats, and the one unimport bundles, whose instances Nuxt's
// auto-import and component transforms generate their maps from. Requiring an
// ESM-only release (magic-string 1.x) returns its namespace, not the class.
export async function buildMagicStrings() {
  const unimport = createRequire(createRequire(require.resolve('nuxt/package.json')).resolve('unimport/package.json'))
  const required = require('magic-string')
  return [...new Set([
    typeof required === 'function' ? required : required.default,
    (await import('magic-string')).default,
    (await import(pathToFileURL(unimport.resolve('magic-string')).href)).default,
  ])]
}

export function createCachedSourcemapImporter(buildDir, artifacts, requireMaps = true) {
  const serverDir = resolve(buildDir, 'dist/server')
  const records = new Map(artifacts.map((artifact) => [artifact.path, artifact]))
  const sources = new Map()
  for (const artifact of artifacts) {
    if (!artifact.path.startsWith('server/') || !artifact.path.endsWith('.map.json')) continue
    const codePath = artifact.path.slice(0, -9)
    const source = resolve(buildDir, 'dist', codePath)
    const code = records.get(codePath)
    if (!source.startsWith(`${serverDir}${sep}`) || !/\.m?js$/.test(source) || !code) {
      throw new Error('A cached SSR source map has no matching validated server chunk.')
    }
    sources.set(source, { code: code.sha256, map: artifact.sha256 })
  }
  if (requireMaps && sources.size === 0) {
    throw new Error('The cached SSR build is missing its original source maps.')
  }
  let enabled = true
  return {
    name: 'formy:cached-vue-sourcemaps',
    buildStart(options) {
      enabled = !hasNativeSourcemapImporter(options.plugins)
    },
    async load(id) {
      const source = resolve(id)
      const expected = sources.get(source)
      if (!enabled || !expected) return null
      const code = await readFile(source, 'utf8')
      const map = await readFile(`${source}.map.json`, 'utf8')
      const digest = (value) => createHash('sha256').update(value).digest('hex')
      if (digest(code) !== expected.code || digest(map) !== expected.map) {
        throw new Error('Cached SSR code or source-map bytes changed after the build handoff.')
      }
      let parsed
      try {
        parsed = JSON.parse(map)
      } catch (error) {
        if (!(error instanceof SyntaxError)) throw error
        throw new Error('The cached SSR source map is not valid JSON.')
      }
      if (parsed?.version !== 3 || typeof parsed.mappings !== 'string' || !Array.isArray(parsed.sources) || !Array.isArray(parsed.names)) {
        throw new Error('The cached SSR source map has an invalid format.')
      }
      return { code, map }
    },
  }
}

export function createBuildStage(phase, identityPath, args = []) {
  if (!['vue', 'nitro'].includes(phase) || !identityPath) {
    throw new Error('A build stage requires a valid phase and a private handoff path.')
  }
  const intermediatePublic = process.env.CLIENT_BUILD_INTERMEDIATE_PUBLIC ?? 'false'
  if (!['true', 'false'].includes(intermediatePublic)) {
    throw new Error('CLIENT_BUILD_INTERMEDIATE_PUBLIC must be true or false.')
  }
  let nuxt
  let nitro
  let inputs
  let completed = false
  let createTailwind
  const clientRelease = createClientReleaseProbe()
  const heapWatch = createHeapWatch({ onRecord: heapRecorder(heapRecordsPath(identityPath)) })
  const overrides = {
    experimental: { buildCache: true },
    ignore: ['dist/**'],
    hooks: {
      'nitro:init': (instance) => {
        nitro = instance
      },
      // Nuxt calls this for each of its two Vite builds, after every module has
      // extended the config and before the build starts.
      'vite:configResolved': async (config, { isClient, isServer }) => {
        createTailwind ??= (await import('@tailwindcss/vite')).default
        replaceSharedTailwindPlugins(config.plugins, createTailwind)
        if (isClient) config.plugins.push(clientRelease.record)
        if (isServer) config.plugins.push(clientRelease.check)
        config.plugins.push(createVueSfcRelease())
        config.plugins.push(heapWatchPlugin(heapWatch, isClient ? 'client' : 'server'))
      },
      'vite:compiled': () => {
        require('vue/compiler-sfc').parseCache.clear()
      },
      ready: (instance) => {
        if (!nitro) throw new Error('Nuxt did not initialize the Nitro builder.')
        nuxt = instance
        assertGeneratedDist(nuxt.options.rootDir, nitro.options.output.publicDir)
        // Capture configured inputs before Vite adds its own phase-local environment markers.
        inputs = {
          environment: hashBuildInput(process.env),
          args: [...args],
          nodeFlags: [...process.execArgv],
          nodeVersion: process.version,
          platform: process.platform,
          arch: process.arch,
        }
      },
      'build:before': () => {
        if (phase === 'nitro') {
          throw new Error('The isolated Nitro phase requires a matching Vue build cache. Restart the build.')
        }
      },
      'nitro:build:before': (instance) => {
        if (!nuxt || !inputs || completed) throw new Error('Invalid Nuxt build handoff lifecycle.')
        if (phase === 'vue') {
          // The client chunks' Sentry debug ids, now: Nuxt caches these files
          // for the nitro phase right after this hook, and Nitro copies,
          // compresses and measures them for its public asset table. Every
          // byte the asset table describes is then final
          // (scripts/sentry-sourcemaps.mjs).
          writeClientInjection(clientInjectionPath(identityPath), injectClientDebugIds(join(nuxt.options.buildDir, 'dist', 'client')))
        }
        const artifacts = snapshotVueArtifacts(nuxt.options.buildDir)
        const identity = createBuildIdentity(nuxt, inputs, artifacts)
        if (phase === 'vue') {
          writeBuildIdentity(identityPath, identity)
          // Vite and its map uploads have finished. Let Nuxt cache/finalize them
          // normally, without retaining their heap during the subsequent Nitro build.
          instance.options.static = true
          // Final Nitro preparation removes this output before copying/compressing it again.
          if (intermediatePublic === 'false') instance.options.noPublicDir = true
          instance.options.prerender.routes = []
          instance.options.prerender.crawlLinks = false
          instance.hooks.hook('prerender:routes', (routes) => routes.clear())
        } else {
          assertBuildIdentity(identityPath, identity)
          const plugins = instance.options.rollupConfig?.plugins
          if (Array.isArray(plugins)) plugins.push(heapWatchPlugin(heapWatch, 'Nitro'))
          // Nuxt's Vite builder registers its map importer only while compiling.
          // A cache hit needs the same original .map.json bytes restored to Rollup.
          if (nuxt.options.sourcemap?.server && !nuxt.options.dev) {
            if (!Array.isArray(plugins)) throw new Error('Unexpected Nitro plugin configuration.')
            if (!hasNativeSourcemapImporter(plugins)) {
              plugins.push(createCachedSourcemapImporter(nuxt.options.buildDir, artifacts, nuxt.options.ssr !== false))
            }
          }
        }
        completed = true
      },
    },
  }
  return {
    overrides,
    heapWatch,
    assertCompleted() {
      if (!completed) throw new Error('Nuxt finished without completing the expected build handoff.')
    },
  }
}

export async function runBuildStage(phase, identityPath, args) {
  const stage = createBuildStage(phase, identityPath, args)
  for (const MagicString of await buildMagicStrings()) coarsenSourcemaps(MagicString)
  const { runCommand } = await import('@nuxt/cli')
  await runCommand('build', [...args], { overrides: stage.overrides })
  stage.heapWatch.end()
  stage.assertCompleted()
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await runBuildStage(process.argv[2], process.argv[3], process.argv.slice(4))
}
