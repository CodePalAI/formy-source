import { execFileSync, spawn, spawnSync, type ChildProcess } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { transform as esbuildTransform } from 'esbuild'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { rollup } from 'rollup'
import {
  assertBuildIdentity,
  assertGeneratedDist,
  createBuildIdentity,
  hashBuildInput,
  snapshotVueArtifacts,
  writeBuildIdentity,
} from '../../scripts/build-identity.mjs'
import {
  RELEASE_ROUNDS,
  TAILWIND_VITE_PLUGINS,
  buildMagicStrings,
  coarsenSourcemaps,
  createBuildStage,
  createCachedSourcemapImporter,
  createClientReleaseProbe,
  createVueSfcRelease,
  replaceSharedTailwindPlugins,
} from '../../scripts/build-stage.mjs'
import { nitroEtag } from '../../scripts/verify-public-assets.mjs'

const clientRoot = resolve(__dirname, '../..')
const require = createRequire(import.meta.url)
let fixture: string
const parents: ChildProcess[] = []
const childPids = new Set<number>()

function isRunning(pid: number) {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ESRCH') return false
    throw error
  }
}

beforeEach(() => {
  fixture = mkdtempSync(join(tmpdir(), 'formy staged build '))
  const map = JSON.stringify({
    version: 3, file: 'entry.mjs', mappings: 'AAAA', names: [],
    sources: ['../../../original.vue'], sourcesContent: ['<template>Original source</template>'],
  })
  for (const kind of ['client', 'server']) {
    const directory = join(fixture, '.nuxt/dist', kind)
    mkdirSync(directory, { recursive: true })
    writeFileSync(join(directory, 'entry.mjs'), 'export default { ready: true }\n')
    writeFileSync(join(directory, 'entry.mjs.map'), map)
  }
  writeFileSync(join(fixture, '.nuxt/dist/server/entry.mjs.map.json'), map)
})

afterEach(async () => {
  vi.unstubAllEnvs()
  for (const parent of parents.splice(0)) {
    if (parent.exitCode === null && parent.signalCode === null) {
      const closed = once(parent, 'close')
      parent.kill('SIGKILL')
      await closed
    }
  }
  for (const pid of childPids) {
    if (isRunning(pid)) process.kill(pid, 'SIGKILL')
  }
  childPids.clear()
  rmSync(fixture, { recursive: true, force: true })
})

function createNuxt() {
  return {
    options: {
      rootDir: fixture,
      buildDir: join(fixture, '.nuxt'),
      buildId: 'same-nuxt-build-id',
      ssr: true,
      sourcemap: { client: 'hidden', server: true },
      runtimeConfig: {
        public: { appVersion: 'same-source-revision' },
        privateSku: 'private-sku-not-to-be-retained',
      },
    },
  }
}

function activateStage(phase: string, args: string[] = []) {
  const nuxt = createNuxt()
  const hooks = new Map<string, (routes: Set<string>) => void>()
  const nitro = {
    options: {
      output: { publicDir: join(fixture, '.output/public') },
      static: false,
      noPublicDir: false,
      publicAssets: [{ dir: join(fixture, '.nuxt/cache/fonts'), baseURL: '/_fonts' }],
      compressPublicAssets: { gzip: true, brotli: true },
      minify: true,
      sourceMap: true,
      prerender: { routes: ['/real-route'], crawlLinks: true },
      rollupConfig: { plugins: [{ name: 'sentry-rollup-plugin' }] },
    },
    hooks: { hook: (name: string, handler: (routes: Set<string>) => void) => hooks.set(name, handler) },
  }
  const stage = createBuildStage(phase, join(fixture, 'identity.json'), args)
  stage.overrides.hooks['nitro:init'](nitro)
  stage.overrides.hooks.ready(nuxt)
  return { ...stage, nuxt, nitro, hooks }
}

function finishVue(args: string[] = []) {
  const stage = activateStage('vue', args)
  stage.overrides.hooks['build:before']()
  stage.overrides.hooks['nitro:build:before'](stage.nitro)
  stage.assertCompleted()
  return stage
}

describe('private build input and artifact identity', () => {
  it('hashes nested inputs deterministically without storing their values', () => {
    expect(hashBuildInput({ b: 1, a: { z: 2, c: 3 } })).toBe(hashBuildInput({ a: { c: 3, z: 2 }, b: 1 }))
    vi.stubEnv('FORMY_TEST_PRIVATE_INPUT', 'private-environment-not-to-be-retained')
    finishVue()
    const path = join(fixture, 'identity.json')
    expect(statSync(path).mode & 0o777).toBe(0o600)
    const metadata = readFileSync(path, 'utf8')
    expect(metadata).not.toContain('private-environment-not-to-be-retained')
    expect(metadata).not.toContain('private-sku-not-to-be-retained')
    expect(metadata).not.toContain('export default')
    expect(() => writeBuildIdentity(path, {})).toThrow()
  })

  it.each([
    'client/entry.mjs',
    'client/entry.mjs.map',
    'server/entry.mjs',
    'server/entry.mjs.map',
    'server/entry.mjs.map.json',
  ])('rejects a changed or incompletely restored %s', (name) => {
    finishVue()
    writeFileSync(join(fixture, '.nuxt/dist', name), 'changed bytes')
    const stage = activateStage('nitro')
    expect(() => stage.overrides.hooks['nitro:build:before'](stage.nitro)).toThrow(/does not match/)
  })

  it('rejects missing artifacts and missing or corrupted handoff metadata', () => {
    const identity = createBuildIdentity(createNuxt(), {})
    const path = join(fixture, 'identity.json')
    expect(() => assertBuildIdentity(path, identity)).toThrow()
    writeBuildIdentity(path, identity)
    writeFileSync(path, '{}')
    expect(() => assertBuildIdentity(path, identity)).toThrow(/does not match/)
    rmSync(join(fixture, '.nuxt/dist/client'), { recursive: true })
    expect(() => createBuildIdentity(createNuxt(), {})).toThrow(/client artifacts/)
  })

  it('does not hide real source content under dist', () => {
    const publicDir = join(fixture, '.output/public')
    expect(() => assertGeneratedDist(fixture, publicDir)).not.toThrow()
    mkdirSync(join(fixture, 'dist'))
    writeFileSync(join(fixture, 'dist/source.js'), 'export default true')
    expect(() => assertGeneratedDist(fixture, publicDir)).toThrow(/not the Nuxt public-output symlink/)
    expect(existsSync(join(fixture, 'dist/source.js'))).toBe(true)
  })

  it('accepts only the generated output symlink, not an arbitrary linked source directory', () => {
    symlinkSync('.output/public', join(fixture, 'dist'))
    expect(() => assertGeneratedDist(fixture, join(fixture, '.output/public'))).not.toThrow()
    expect(() => assertGeneratedDist(fixture, join(fixture, 'source'))).toThrow()
  })

  it('rejects linked compiled artifacts rather than omitting them from the fingerprint', () => {
    symlinkSync('entry.mjs', join(fixture, '.nuxt/dist/client/linked.mjs'))
    expect(() => createBuildIdentity(createNuxt(), {})).toThrow(/symbolic links/)
  })
})

describe('supported Nuxt stage lifecycle', () => {
  it('defers the first Nitro/public/prerender leg and keeps maps, minification and Sentry', () => {
    vi.stubEnv('CLIENT_BUILD_INTERMEDIATE_PUBLIC', undefined)
    const stage = finishVue(['--preset', 'node-server'])
    expect(stage.overrides.experimental.buildCache).toBe(true)
    expect(stage.overrides.ignore).toEqual(['dist/**'])
    expect(stage.nitro.options.static).toBe(true)
    expect(stage.nitro.options.noPublicDir).toBe(true)
    expect(stage.nitro.options.prerender).toEqual({ routes: [], crawlLinks: false })
    const routes = new Set(['/added-by-another-module'])
    stage.hooks.get('prerender:routes')?.(routes)
    expect(routes.size).toBe(0)
    expect(stage.nitro.options.minify).toBe(true)
    expect(stage.nitro.options.sourceMap).toBe(true)
    expect(stage.nitro.options.rollupConfig.plugins).toEqual([{ name: 'sentry-rollup-plugin' }])
  })

  it.each([
    { setting: 'true', skipped: false },
    { setting: 'false', skipped: true },
  ])('controls only disposable public output (intermediate=$setting)', ({ setting, skipped }) => {
    vi.stubEnv('CLIENT_BUILD_INTERMEDIATE_PUBLIC', setting)
    const stage = activateStage('vue')
    const artifacts = snapshotVueArtifacts(stage.nuxt.options.buildDir)
    const publicAssets = structuredClone(stage.nitro.options.publicAssets)
    expect(stage.nitro.options.noPublicDir).toBe(false)
    stage.overrides.hooks['nitro:build:before'](stage.nitro)
    stage.assertCompleted()
    expect(stage.nitro.options.noPublicDir).toBe(skipped)
    expect(stage.nitro.options.publicAssets).toEqual(publicAssets)
    expect(stage.nitro.options.compressPublicAssets).toEqual({ gzip: true, brotli: true })
    // The one intended write: the client chunks get their Sentry debug ids
    // before Nuxt caches them and Nitro measures them. Server artifacts are untouched.
    const after = snapshotVueArtifacts(stage.nuxt.options.buildDir)
    const server = (list: { path: string }[]) => list.filter(entry => entry.path.startsWith('server/'))
    expect(server(after)).toEqual(server(artifacts))
    expect(after).not.toEqual(artifacts)
    const client = readFileSync(join(fixture, '.nuxt/dist/client/entry.mjs'), 'utf8')
    const id = client.match(/^\/\/# debugId=([0-9a-f-]{36})$/m)?.[1]
    expect(id).toBeTruthy()
    expect(JSON.parse(readFileSync(join(fixture, '.nuxt/dist/client/entry.mjs.map'), 'utf8')).debug_id).toBe(id)
    expect(JSON.parse(readFileSync(join(fixture, 'sentry-client-injection.json'), 'utf8'))).toEqual({ injected: true, scripts: 1, paired: 0, missing: 0 })
    expect(existsSync(join(fixture, 'identity.json'))).toBe(true)
    // The identity the nitro phase checks is the one taken after injection.
    const nitro = activateStage('nitro')
    expect(() => nitro.overrides.hooks['nitro:build:before'](nitro.nitro)).not.toThrow()
  })

  it.each(['', 'yes', '0'])('rejects an unsupported intermediate-public setting (%j)', (setting) => {
    vi.stubEnv('CLIENT_BUILD_INTERMEDIATE_PUBLIC', setting)
    expect(() => activateStage('vue')).toThrow('CLIENT_BUILD_INTERMEDIATE_PUBLIC must be true or false.')
    expect(existsSync(join(fixture, 'identity.json'))).toBe(false)
  })

  it.each(['true', 'false'])('leaves final copying, compression and prerender intact (intermediate=%s)', (setting) => {
    vi.stubEnv('CLIENT_BUILD_INTERMEDIATE_PUBLIC', setting)
    finishVue(['--preset', 'node-server'])
    const stage = activateStage('nitro', ['--preset', 'node-server'])
    const options = structuredClone(stage.nitro.options)
    stage.overrides.hooks['nitro:build:before'](stage.nitro)
    stage.assertCompleted()
    expect(stage.nitro.options).toEqual({
      ...options,
      rollupConfig: {
        ...options.rollupConfig,
        plugins: [...options.rollupConfig.plugins, expect.objectContaining({ name: 'formy:heap-watch' }), expect.objectContaining({ name: 'formy:cached-vue-sourcemaps' })],
      },
    })
    expect(stage.hooks.size).toBe(0)
  })

  it('fails a cache miss instead of falling back to another full Vite build', () => {
    finishVue()
    const stage = activateStage('nitro')
    expect(() => stage.overrides.hooks['build:before']()).toThrow(/requires a matching Vue build cache/)
    expect(() => stage.assertCompleted()).toThrow(/without completing/)
  })

  it.each(['buildId', 'appVersion', 'runtimeConfig', 'arguments', 'environment', 'intermediatePublic'])('rejects changed %s inputs', (kind) => {
    if (kind === 'intermediatePublic') vi.stubEnv('CLIENT_BUILD_INTERMEDIATE_PUBLIC', 'true')
    finishVue()
    if (kind === 'environment') vi.stubEnv('FORMY_TEST_PRIVATE_INPUT', 'different-value')
    if (kind === 'intermediatePublic') vi.stubEnv('CLIENT_BUILD_INTERMEDIATE_PUBLIC', 'false')
    const stage = activateStage('nitro', kind === 'arguments' ? ['--preset', 'different-preset'] : [])
    if (kind === 'buildId') stage.nuxt.options.buildId = 'different-build'
    if (kind === 'appVersion') stage.nuxt.options.runtimeConfig.public.appVersion = 'different-source'
    if (kind === 'runtimeConfig') stage.nuxt.options.runtimeConfig.privateSku = 'different-private-sku'
    expect(() => stage.overrides.hooks['nitro:build:before'](stage.nitro)).toThrow(/does not match/)
  })

  it('does not confuse compiler-created environment markers with configured inputs', () => {
    const stage = activateStage('vue')
    vi.stubEnv('VITE_USER_NODE_ENV', 'phase-local-marker')
    stage.overrides.hooks['nitro:build:before'](stage.nitro)
    vi.unstubAllEnvs()
    const nitro = activateStage('nitro')
    expect(() => nitro.overrides.hooks['nitro:build:before'](nitro.nitro)).not.toThrow()
  })

  it('fails invalid or duplicate lifecycle transitions', () => {
    expect(() => createBuildStage('unknown', join(fixture, 'identity.json'))).toThrow(/valid phase/)
    const stage = createBuildStage('vue', join(fixture, 'identity.json'))
    expect(() => stage.overrides.hooks.ready(createNuxt())).toThrow(/did not initialize/)
    const completed = finishVue()
    expect(() => completed.overrides.hooks['nitro:build:before'](completed.nitro)).toThrow(/Invalid Nuxt build handoff/)
  })
})

describe('releasing the client build before the server build', () => {
  const tailwind = () => TAILWIND_VITE_PLUGINS.map(name => ({ name }))
  const nextJob = () => new Promise(resolve => setTimeout(resolve, 0))
  // A Rollup plugin context whose single module info is whatever `info` returns.
  const context = (info: () => object) => ({ getModuleIds: () => ['entry.js'][Symbol.iterator](), getModuleInfo: info })

  it('gives each build its own @tailwindcss/vite instance, in place', () => {
    const shared = tailwind()
    const plugins: Array<{ name: string }> = [{ name: 'vite:vue' }, ...shared, { name: 'nuxt:environments' }]
    expect(replaceSharedTailwindPlugins(plugins, tailwind)).toBe(true)
    expect(plugins.map(plugin => plugin.name)).toEqual(['vite:vue', ...TAILWIND_VITE_PLUGINS, 'nuxt:environments'])
    plugins.slice(1, 4).forEach((plugin, index) => expect(plugin).not.toBe(shared[index]))
  })

  it('leaves a plugin list without @tailwindcss/vite alone', () => {
    const plugins = [{ name: 'vite:vue' }, null, [{ name: 'nested' }]]
    expect(replaceSharedTailwindPlugins(plugins, () => { throw new Error('not called') })).toBe(false)
    expect(plugins).toEqual([{ name: 'vite:vue' }, null, [{ name: 'nested' }]])
  })

  it.each([
    ['part of an instance', [{ name: TAILWIND_VITE_PLUGINS[0] }]],
    ['two instances', [...tailwind(), ...tailwind()]],
  ])('refuses %s', (_, plugins) => {
    expect(() => replaceSharedTailwindPlugins(plugins, tailwind)).toThrow(/Expected one @tailwindcss\/vite instance/)
  })

  it('refuses a factory that returns other plugins', () => {
    expect(() => replaceSharedTailwindPlugins(tailwind(), () => [{ name: 'other' }])).toThrow(/unexpected set of plugins/)
  })

  it('matches the installed @tailwindcss/vite and the way @nuxt/ui registers it', async () => {
    const createTailwind = (await import('@tailwindcss/vite')).default
    expect(createTailwind().map(plugin => plugin.name)).toEqual(TAILWIND_VITE_PLUGINS)
    // A fresh default instance can stand in for @nuxt/ui's only while @nuxt/ui
    // passes it no options.
    const ui = readFileSync(join(clientRoot, 'node_modules/@nuxt/ui/dist/module.mjs'), 'utf8')
    expect(ui).toContain("const plugin = await import('@tailwindcss/vite').then((r) => r.default);")
    expect(ui).toContain('addVitePlugin(plugin());')
    // One copy, so the fresh instance comes from the module @nuxt/ui imports.
    const lock = JSON.parse(readFileSync(join(clientRoot, 'package-lock.json'), 'utf8'))
    expect(Object.keys(lock.packages).filter(path => path.endsWith('node_modules/@tailwindcss/vite'))).toEqual(['node_modules/@tailwindcss/vite'])
  })

  it('swaps Tailwind in both builds and checks the client build is gone before the server build starts', async () => {
    const hooks = createBuildStage('vue', join(fixture, 'identity.json')).overrides.hooks
    const shared = tailwind()
    const client = { plugins: [{ name: 'vite:vue' }, ...shared] }
    const server = { plugins: [{ name: 'vite:vue' }, ...shared] }
    await hooks['vite:configResolved'](client, { isClient: true, isServer: false })
    await hooks['vite:configResolved'](server, { isClient: false, isServer: true })
    expect(client.plugins.map(plugin => plugin.name)).toEqual(['vite:vue', ...TAILWIND_VITE_PLUGINS, 'formy:client-release-probe', 'formy:vue-sfc-release', 'formy:heap-watch'])
    expect(server.plugins.map(plugin => plugin.name)).toEqual(['vite:vue', ...TAILWIND_VITE_PLUGINS, 'formy:client-release-check', 'formy:vue-sfc-release', 'formy:heap-watch'])
    expect(client.plugins.at(-1)).not.toBe(server.plugins.at(-1))
    for (let index = 1; index <= 3; index++) {
      expect(client.plugins[index]).not.toBe(shared[index - 1])
      expect(server.plugins[index]).not.toBe(client.plugins[index])
    }
  })

  it('passes once nothing reaches the client build', async () => {
    const log = vi.fn()
    const probe = createClientReleaseProbe(log)
    probe.record.buildEnd.call(context(() => ({ module: 'released' })))
    await nextJob()
    await expect(probe.check.buildStart()).resolves.toBeUndefined()
    expect(log).toHaveBeenCalledWith(expect.stringMatching(/^\[build\] The client build was released before the server build \(\d+ MiB live\)\.$/))
  })

  it('waits for what the client build leaves in flight to let go, and says when it did', async () => {
    const log = vi.fn()
    const probe = createClientReleaseProbe(log)
    // Held until the event loop turns, as a native handle's callback holds it.
    let inFlight: object | null = { module: 'in flight' }
    probe.record.buildEnd.call(context(() => inFlight as object))
    await nextJob()
    setTimeout(() => {
      inFlight = null
    }, 20)
    await expect(probe.check.buildStart()).resolves.toBeUndefined()
    expect(log).toHaveBeenCalledWith(expect.stringMatching(/^\[build\] The client build was released before the server build \(\d+ MiB live, after \d+ more collections?\)\.$/))
  })

  it('fails the server build while anything still reaches the client build', async () => {
    const held = { module: 'held' }
    const probe = createClientReleaseProbe(vi.fn())
    probe.record.buildEnd.call(context(() => held))
    await nextJob()
    await expect(probe.check.buildStart()).rejects.toThrow(new RegExp(`still reachable as the server build starts, after ${RELEASE_ROUNDS} more collections`))
    expect(held.module).toBe('held')
  })

  it('fails the server build when the client build never reached its probe', async () => {
    await expect(createClientReleaseProbe(vi.fn()).check.buildStart()).rejects.toThrow(/without reaching its release probe/)
  })

  it('clears compiler-sfc parse results after each Vite build', () => {
    const { parse, parseCache } = require('vue/compiler-sfc')
    parse('<template><div>cached</div></template>')
    expect(parseCache.size).toBeGreaterThan(0)
    createBuildStage('vue', join(fixture, 'identity.json')).overrides.hooks['vite:compiled']()
    expect(parseCache.size).toBe(0)
  })
})

describe('releasing what @vitejs/plugin-vue keeps of each SFC', () => {
  const sfc = (label: string) => [
    '<script setup lang="ts">',
    `const label: string = '${label}'`,
    '</script>',
    '<script lang="ts">',
    'export default { name: "Probe" }',
    '</script>',
    `<template><p :title="label">{{ label }}</p></template>`,
    '<style scoped>p { color: red }</style>',
    '<i18n lang="json">{"he": {"hello": "שלום"}}</i18n>',
  ].join('\n')
  const released = /was read after the Vite build that made it had finished and released it/
  // The Vite build both builds' plugins see, with plugin-vue's api as 6.x exposes it.
  function viteBuild(release: ReturnType<typeof createVueSfcRelease>, vueOptions: { compiler: any }) {
    release.buildStart({ plugins: [{ name: 'vite:vue', api: { options: vueOptions } }, release] } as never)
    const compiler = vueOptions.compiler
    return {
      compile(filename: string, source: string) {
        const { descriptor } = compiler.parse(source, { filename, sourceMap: true })
        const script = compiler.compileScript(descriptor, { id: 'probe', inlineTemplate: true, sourceMap: true })
        return { descriptor, script }
      },
      end: () => release.buildEnd(),
    }
  }

  it('drops the ASTs and maps once the build has transformed its last module, and fails a read of one', () => {
    const log = vi.fn()
    const vueOptions = { compiler: require('vue/compiler-sfc') }
    const original = vueOptions.compiler
    const build = viteBuild(createVueSfcRelease(log), vueOptions)
    expect(vueOptions.compiler).not.toBe(original)
    const { descriptor, script } = build.compile('/app/Probe.vue', sfc('client'))
    // While the build runs, everything plugin-vue reads is there.
    expect(descriptor.template.ast.type).toBe(0)
    expect(descriptor.template.map.mappings).toMatch(/\w/)
    expect(descriptor.styles[0].map.mappings).toMatch(/\w/)
    expect(script.scriptSetupAst.length).toBeGreaterThan(0)
    expect(script.map.mappings).toMatch(/\w/)
    expect(original.parseCache.size).toBeGreaterThan(0)

    build.end()
    expect(log).toHaveBeenCalledWith('[build] Released the compiled parts of 1 SFCs.')
    for (const read of [
      () => descriptor.template.ast, () => descriptor.template.map, () => descriptor.script.map,
      () => descriptor.styles[0].map, () => descriptor.customBlocks[0].map,
      () => script.scriptAst, () => script.scriptSetupAst, () => script.map,
      // A spread reads them too, as compileScript's of a plain <script> does.
      () => ({ ...descriptor.script }),
    ]) expect(read).toThrow(released)
    // What a later sub-module request reads stays.
    expect(descriptor.styles[0].content).toContain('color: red')
    expect(descriptor.customBlocks[0].content).toContain('שלום')
    expect(script.content).toContain("label: string = 'client'")
    // compiler-sfc's parse cache would hand the next build the same objects.
    expect(original.parseCache.size).toBe(0)
    // Something may still replace a released field.
    descriptor.template.map = null
    expect(descriptor.template.map).toBeNull()
  })

  it('lets the server build parse every SFC afresh', () => {
    const vueOptions = { compiler: require('vue/compiler-sfc') }
    const client = viteBuild(createVueSfcRelease(vi.fn()), vueOptions)
    const before = client.compile('/app/Probe.vue', sfc('shared'))
    client.end()

    // plugin-vue carries its options, compiler included, over to the next build.
    const serverLog = vi.fn()
    const server = viteBuild(createVueSfcRelease(serverLog), { ...vueOptions })
    const after = server.compile('/app/Probe.vue', sfc('shared'))
    expect(after.descriptor).not.toBe(before.descriptor)
    expect(after.descriptor.template.ast.type).toBe(0)
    expect(after.script.map.mappings).toMatch(/\w/)
    server.end()
    expect(serverLog).toHaveBeenCalledWith('[build] Released the compiled parts of 1 SFCs.')
  })

  it('fails the next build on the first released descriptor a compiler hands back', () => {
    // A compiler whose cache outlives the release, as compiler-sfc's would.
    const cached = { filename: '/app/Cached.vue', template: { ast: { type: 0 }, map: { mappings: 'AAAA' } }, styles: [], customBlocks: [] }
    const vueOptions = { compiler: { parse: () => ({ descriptor: cached, errors: [] }), compileScript: () => null, parseCache: new Map() } }
    const client = viteBuild(createVueSfcRelease(vi.fn()), vueOptions)
    client.compile('/app/Cached.vue', '')
    client.end()
    const server = viteBuild(createVueSfcRelease(vi.fn()), { ...vueOptions })
    expect(() => server.compile('/app/Cached.vue', '')).toThrow(/returned the descriptor of \/app\/Cached\.vue that an earlier Vite build released/)
  })

  it('refuses a plugin-vue that no longer exposes its compiler', () => {
    const release = createVueSfcRelease(vi.fn())
    expect(() => release.buildStart({ plugins: [{ name: 'vite:vue', api: { options: {} } }] } as never)).toThrow(/no longer exposes its compiler-sfc/)
    expect(() => release.buildStart({ plugins: [] } as never)).toThrow(/no longer exposes its compiler-sfc/)
  })
})

describe('per-character source maps', () => {
  const MagicString = require('magic-string')
  // A subclass, so coarsening it leaves every other test's magic-string alone.
  const coarsened = () => {
    class Coarsened extends MagicString {}
    coarsenSourcemaps(Coarsened)
    return Coarsened
  }
  const source = 'const label = "שלום"\nexport const greet = (name) => `${label}, ${name?.trim() ?? "אורח"}`\nif (process.env.NODE_ENV !== "production") console.log(greet(/x+/.source))\n'
  const edit = (Klass: typeof MagicString) => {
    const s = new Klass(source)
    s.overwrite(source.indexOf('process.env.NODE_ENV'), source.indexOf('process.env.NODE_ENV') + 20, '"production"')
    s.prepend('import { log } from "#build/probe"\n')
    return s
  }
  // The ESM build of the magic-string the package at `specifier` imports.
  async function importedMagicString(specifier: string) {
    let directory = dirname(createRequire(require.resolve(specifier)).resolve('magic-string'))
    while (!existsSync(join(directory, 'package.json'))) directory = dirname(directory)
    const { exports } = JSON.parse(readFileSync(join(directory, 'package.json'), 'utf8'))
    const entry = typeof exports['.'] === 'string' ? exports['.'] : exports['.'].import
    return (await import(pathToFileURL(join(directory, entry)).href)).default
  }

  it('makes hires: true generate the word-boundary map, and leaves other resolutions alone', () => {
    const Coarsened = coarsened()
    const perCharacter = edit(MagicString).generateMap({ hires: true }).mappings
    const boundary = edit(MagicString).generateMap({ hires: 'boundary' }).mappings
    expect(boundary).not.toBe(perCharacter)
    expect(edit(Coarsened).generateMap({ hires: true }).mappings).toBe(boundary)
    expect(edit(Coarsened).generateDecodedMap({ hires: true }).mappings).toEqual(edit(MagicString).generateDecodedMap({ hires: 'boundary' }).mappings)
    for (const hires of [undefined, false, 'boundary']) {
      expect(edit(Coarsened).generateMap({ hires }).mappings).toBe(edit(MagicString).generateMap({ hires }).mappings)
    }
    expect(edit(Coarsened).generateMap().mappings).toBe(edit(MagicString).generateMap().mappings)
    expect(edit(MagicString).generateMap({ hires: true }).mappings).toBe(perCharacter)
  })

  it('coarsens a class once, and refuses one that does not generate maps the way it expects', () => {
    class Once extends MagicString {}
    expect(coarsenSourcemaps(Once)).toBe(true)
    expect(coarsenSourcemaps(Once)).toBe(false)
    expect(edit(Once).generateMap({ hires: true }).mappings).toBe(edit(MagicString).generateMap({ hires: 'boundary' }).mappings)
    expect(() => coarsenSourcemaps(class {})).toThrow(/generateDecodedMap/)
    expect(() => coarsenSourcemaps(undefined)).toThrow(/generateDecodedMap/)
  })

  it('covers every copy of magic-string a production build makes transform maps with', async () => {
    const copies = await buildMagicStrings()
    // Nuxt's transforms, @nuxtjs/i18n's and Nitro's @rollup/plugin-replace import it.
    for (const specifier of ['nuxt/package.json', '@nuxtjs/i18n/package.json', '@rollup/plugin-replace']) {
      expect(copies).toContain(await importedMagicString(specifier))
    }
    // @vue/compiler-sfc's compileScript requires it.
    expect(copies).toContain(createRequire(require.resolve('@vue/compiler-sfc'))('magic-string'))
    // Nuxt's auto-import and component transforms generate their maps from the
    // instance unimport returns.
    const { createUnimport } = await import('unimport')
    const { s } = await createUnimport({ imports: [{ name: 'ref', from: 'vue' }] }).injectImports('ref(1)', 'probe.js')
    expect(copies).toContain(s.constructor)
    // A new copy joins buildMagicStrings, or is listed with why a build never
    // makes per-character maps with it.
    const copiesInTree = {
      'node_modules/magic-string': 'coarsened',
      'node_modules/unimport/node_modules/magic-string': 'coarsened',
      'node_modules/@sentry/bundler-plugin-core/node_modules/magic-string': 'its plugins already ask for hires: "boundary"',
      'node_modules/@dxup/nuxt/node_modules/magic-string': 'loaded only with experimental.typescriptPlugin, which nuxt.config.ts leaves off',
      'node_modules/vite-plugin-vue-tracer/node_modules/magic-string': 'Nuxt DevTools only, never a build',
    }
    const lock = JSON.parse(readFileSync(join(clientRoot, 'package-lock.json'), 'utf8'))
    expect(Object.keys(lock.packages).filter(path => path.endsWith('node_modules/magic-string')).sort()).toEqual(Object.keys(copiesInTree).sort())
  })

  it('leaves the maps Rollup emits unchanged, minified or not', async () => {
    const sources: Record<string, string> = { 'probe.js': source }
    for (const file of ['scripts/build-stage.mjs', 'scripts/build-identity.mjs', 'data/authors.js', 'lib/changelog.js']) {
      sources[file] = readFileSync(join(clientRoot, file), 'utf8')
    }
    async function emittedMaps(Klass: typeof MagicString, minify: boolean) {
      let segments = 0
      const bundle = await rollup({
        input: Object.keys(sources),
        treeshake: false,
        logLevel: 'silent',
        plugins: [
          { name: 'sources', resolveId: (id: string) => (id in sources ? id : { id, external: true }), load: (id: string) => sources[id] ?? null },
          {
            // What @rollup/plugin-replace and Nuxt's import injection do to a module.
            name: 'per-character-maps',
            transform(code: string) {
              const s = new Klass(code)
              for (const match of code.matchAll(/process\.env\.NODE_ENV|import\.meta\.(?:dev|server|client)|typeof window/g)) {
                s.overwrite(match.index, match.index + match[0].length, '"production"')
              }
              s.prepend('const __injected = globalThis.__probe\n')
              const map = s.generateMap({ hires: true })
              segments += map.mappings.split(/[,;]/).filter(Boolean).length
              return { code: s.toString(), map }
            },
          },
          {
            // What @sentry's plugins inject into every chunk.
            name: 'chunk-injection',
            renderChunk(code: string, chunk: { fileName: string }) {
              const s = new MagicString(code, { filename: chunk.fileName })
              s.prepend(';{try{globalThis._sentryDebugIds={}}catch(e){}};')
              return { code: s.toString(), map: s.generateMap({ file: chunk.fileName, hires: 'boundary' }) }
            },
          },
          ...(minify
            ? [{ name: 'minify', renderChunk: (code: string) => esbuildTransform(code, { minify: true, sourcemap: true, loader: 'js', format: 'esm' }) }]
            : []),
        ],
      })
      try {
        const { output } = await bundle.generate({ format: 'esm', sourcemap: true })
        return { segments, maps: output.flatMap(entry => (entry.type === 'chunk' && entry.map ? [entry.map.mappings] : [])) }
      } finally {
        await bundle.close()
      }
    }
    for (const minify of [false, true]) {
      const perCharacter = await emittedMaps(MagicString, minify)
      const boundary = await emittedMaps(coarsened(), minify)
      expect(boundary.segments).toBeLessThan(perCharacter.segments * 0.75)
      expect(perCharacter.maps.join('').length).toBeGreaterThan(1000)
      expect(boundary.maps).toEqual(perCharacter.maps)
    }
  })
})

describe('original SSR source-map restoration', () => {
  function importer() {
    const buildDir = join(fixture, '.nuxt')
    return createCachedSourcemapImporter(buildDir, snapshotVueArtifacts(buildDir))
  }

  it('loads only validated cached server chunks and returns their original bytes', async () => {
    const plugin = importer()
    const path = join(fixture, '.nuxt/dist/server/entry.mjs')
    expect(await plugin.load(path)).toEqual({
      code: readFileSync(path, 'utf8'),
      map: readFileSync(`${path}.map.json`, 'utf8'),
    })
    expect(await plugin.load(join(fixture, '.nuxt/dist/client/entry.mjs'))).toBeNull()
    expect(await plugin.load(join(fixture, 'unrelated.mjs'))).toBeNull()
    expect(await plugin.load('\0virtual-module')).toBeNull()
  })

  it('preserves a native importer, including one registered after the cache handoff', async () => {
    const native = { name: 'nuxt:sourcemap-import' }
    finishVue()
    const stage = activateStage('nitro')
    stage.nitro.options.rollupConfig.plugins.push(native)
    stage.overrides.hooks['nitro:build:before'](stage.nitro)
    expect(stage.nitro.options.rollupConfig.plugins).toEqual([{ name: 'sentry-rollup-plugin' }, native, expect.objectContaining({ name: 'formy:heap-watch' })])

    const plugin = importer()
    plugin.buildStart({ plugins: [plugin, native] })
    expect(await plugin.load(join(fixture, '.nuxt/dist/server/entry.mjs'))).toBeNull()
  })

  it.each(['entry.mjs', 'entry.mjs.map.json'])('rejects changes or deletion after validation of %s', async (name) => {
    const plugin = importer()
    const path = join(fixture, '.nuxt/dist/server', name)
    writeFileSync(path, 'changed-after-handoff')
    await expect(plugin.load(join(fixture, '.nuxt/dist/server/entry.mjs'))).rejects.toThrow(/changed after/)
    rmSync(path)
    await expect(plugin.load(join(fixture, '.nuxt/dist/server/entry.mjs'))).rejects.toThrow()
  })

  it('fails malformed source maps without exposing their contents', async () => {
    const path = join(fixture, '.nuxt/dist/server/entry.mjs.map.json')
    writeFileSync(path, 'private-content-not-to-be-logged')
    await expect(importer().load(join(fixture, '.nuxt/dist/server/entry.mjs'))).rejects.toThrow('The cached SSR source map is not valid JSON.')
    writeFileSync(path, '{"version":4}')
    await expect(importer().load(join(fixture, '.nuxt/dist/server/entry.mjs'))).rejects.toThrow(/invalid format/)
  })

  it('rejects missing, unpaired, or escaping expected map records', () => {
    const buildDir = join(fixture, '.nuxt')
    expect(() => createCachedSourcemapImporter(buildDir, [])).toThrow(/missing its original source maps/)
    const records = snapshotVueArtifacts(buildDir)
    expect(() => createCachedSourcemapImporter(buildDir, records.filter((record) => record.path !== 'server/entry.mjs'))).toThrow(/matching validated server chunk/)
    expect(() => createCachedSourcemapImporter(buildDir, [
      { path: 'server/../../outside.mjs', sha256: 'hash' },
      { path: 'server/../../outside.mjs.map.json', sha256: 'hash' },
    ])).toThrow(/matching validated server chunk/)
  })

  it('makes the final Rollup map resolve original source and content, not generated SSR JavaScript', async () => {
    const bundle = await rollup({
      input: join(fixture, '.nuxt/dist/server/entry.mjs'),
      cache: false,
      plugins: [importer()],
    })
    try {
      const { output } = await bundle.generate({ format: 'esm', sourcemap: true })
      const chunk = output.find((entry) => entry.type === 'chunk')
      if (!chunk || chunk.type !== 'chunk' || !chunk.map) throw new Error('Rollup did not emit a mapped chunk.')
      expect(chunk.map.sources.some((source) => source.endsWith('original.vue'))).toBe(true)
      expect(chunk.map.sources.some((source) => source.includes('.nuxt/dist/server/entry.mjs'))).toBe(false)
      expect(chunk.map.sourcesContent).toContain('<template>Original source</template>')
      expect(chunk.map.mappings.length).toBeGreaterThan(0)
    } finally {
      await bundle.close()
    }
  })
})

const childFixture = `
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
const phase = process.argv[2]
// What the real vue phase leaves beside the handoff once it has put the
// client's debug ids in (scripts/sentry-sourcemaps.mjs injectClientDebugIds).
if (phase === 'vue' && process.env.FIXTURE_CLIENT_INJECTION !== 'none') {
  writeFileSync(join(dirname(process.argv[3]), 'sentry-client-injection.json'),
    process.env.FIXTURE_CLIENT_INJECTION ?? JSON.stringify({ injected: true, scripts: 1, paired: 0, missing: 0 }))
}
// What the real nitro phase leaves: public files and the server bundle that
// lists them (scripts/verify-public-assets.mjs reads it last).
if (phase === 'nitro' && process.env.FIXTURE_OUTPUT) {
  for (const [file, text] of Object.entries(JSON.parse(process.env.FIXTURE_OUTPUT))) {
    mkdirSync(dirname(join('.output', file)), { recursive: true })
    writeFileSync(join('.output', file), text)
  }
}
if (process.env.FIXTURE_HEAP) {
  // What each stage's heap watch leaves beside the handoff (scripts/build-report.mjs).
  for (const record of JSON.parse(process.env.FIXTURE_HEAP)[phase] ?? []) {
    appendFileSync(join(dirname(process.argv[3]), 'heap.jsonl'), JSON.stringify(record) + '\\n')
  }
  if (phase === 'nitro') mkdirSync('.output', { recursive: true })
}
appendFileSync(process.env.FIXTURE_TRACE, JSON.stringify({
  phase, pid: process.pid, parent: process.ppid, handoff: process.argv[3],
  args: process.argv.slice(4), nodeOptions: process.env.NODE_OPTIONS,
  flag: process.env.FIXTURE_FORWARD_INPUT,
}) + '\\n')
if (process.env.FIXTURE_WAIT === phase) {
  if (process.env.FIXTURE_IGNORE_TERM === '1') process.on('SIGTERM', () => {})
  console.log('FIXTURE_READY ' + process.pid)
  setTimeout(() => process.exit(92), 12000)
  setInterval(() => {}, 100)
} else if (process.env.FIXTURE_FAIL === phase) {
  process.exit(37)
}
`

function preparePipeline() {
  mkdirSync(join(fixture, 'scripts'))
  writeFileSync(join(fixture, 'scripts/build.mjs'), readFileSync(join(clientRoot, 'scripts/build.mjs')))
  writeFileSync(join(fixture, 'scripts/sentry-sourcemaps.mjs'), readFileSync(join(clientRoot, 'scripts/sentry-sourcemaps.mjs')))
  writeFileSync(join(fixture, 'scripts/build-report.mjs'), readFileSync(join(clientRoot, 'scripts/build-report.mjs')))
  writeFileSync(join(fixture, 'scripts/verify-public-assets.mjs'), readFileSync(join(clientRoot, 'scripts/verify-public-assets.mjs')))
  writeFileSync(join(fixture, 'scripts/build-stage.mjs'), childFixture)
  // The real sentry-cli and Nitro's etag, as the build resolves them; not the
  // whole node_modules, which a test below fills with its own fake Nuxt.
  for (const pkg of ['nitropack', '@sentry/cli']) {
    mkdirSync(dirname(join(fixture, 'node_modules', pkg)), { recursive: true })
    symlinkSync(realpathSync(join(clientRoot, 'node_modules', pkg)), join(fixture, 'node_modules', pkg), 'dir')
  }
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    FIXTURE_TRACE: join(fixture, 'trace.jsonl'),
    FIXTURE_FORWARD_INPUT: 'same-input',
    FIXTURE_OUTPUT: JSON.stringify(fixtureOutput()),
  }
  delete env.NODE_OPTIONS
  delete env.SENTRY_AUTH_TOKEN
  // Whether injection is required is set per test, not by the runner's CI.
  delete env.CI
  delete env.FORMY_SENTRY_INJECT_REQUIRED
  return env
}

// A .output as Nitro leaves it: one mapped public script, listed in the
// server bundle's asset table with its size and Nitro's ETag, and one mapped
// server script.
function fixtureOutput({ listedSize }: { listedSize?: number } = {}) {
  const script = 'console.log("client")\n//# sourceMappingURL=entry.js.map\n'
  const map = JSON.stringify({ version: 3, sources: ['entry.ts'], names: [], mappings: 'AAAA' })
  const etag = nitroEtag()
  const asset = (path: string, contents: string, size = Buffer.byteLength(contents)) => ({
    type: 'text/javascript; charset=utf-8', etag: etag(Buffer.from(contents)), mtime: '2026-11-20T10:00:00.000Z', size, path,
  })
  const table = {
    '/_nuxt/entry.js': asset('../public/_nuxt/entry.js', script, listedSize),
    '/_nuxt/entry.js.map': asset('../public/_nuxt/entry.js.map', map),
  }
  return {
    'public/_nuxt/entry.js': script,
    'public/_nuxt/entry.js.map': map,
    'server/index.mjs': 'export default 1\n//# sourceMappingURL=index.mjs.map\n',
    'server/index.mjs.map': JSON.stringify({ version: 3, sources: ['index.ts'], names: [], mappings: 'AAAA' }),
    'server/chunks/nitro/nitro.mjs': `const assets = ${JSON.stringify(table, null, 2)};\n\nexport { assets };\n`,
  }
}

function trace() {
  return readFileSync(join(fixture, 'trace.jsonl'), 'utf8').trim().split('\n').map((line) => JSON.parse(line))
}

describe('sequential tracked build processes', () => {
  it('forwards CLI arguments and environment through distinct sequential children and removes the handoff', () => {
    const env = preparePipeline()
    env.NODE_OPTIONS = '--stack-trace-limit=37'
    execFileSync(process.execPath, ['scripts/build.mjs', '--dotenv', 'file with spaces.env', '--preset', 'node-server'], {
      cwd: fixture, env, encoding: 'utf8', timeout: 5000,
    })
    const rows = trace()
    expect(rows.map((row) => row.phase)).toEqual(['vue', 'nitro'])
    expect(rows[0].pid).not.toBe(rows[1].pid)
    for (const row of rows) {
      expect(row.args).toEqual(['--dotenv', 'file with spaces.env', '--preset', 'node-server'])
      expect(row.nodeOptions).toBe('--stack-trace-limit=37')
      expect(row.flag).toBe('same-input')
      expect(isRunning(row.pid)).toBe(false)
      expect(existsSync(dirname(row.handoff))).toBe(false)
    }
    expect(rows[0].handoff).toBe(rows[1].handoff)
  })

  it('writes what each stage recorded of its heap, and the Sentry outcome, into the output, and says which build came close to the limit', () => {
    const env = {
      ...preparePipeline(),
      FIXTURE_HEAP: JSON.stringify({
        vue: [{ build: 'client', peakMiB: 4900, limitMiB: 5824 }, { build: 'server', peakMiB: 3200, limitMiB: 5824 }],
        nitro: [{ build: 'Nitro', peakMiB: 3300, limitMiB: 5824 }],
      }),
    }
    const result = spawnSync(process.execPath, ['scripts/build.mjs'], { cwd: fixture, env, encoding: 'utf8', timeout: 5000 })
    expect(result.status, result.stderr).toBe(0)
    const report = JSON.parse(readFileSync(join(fixture, '.output/build-report.json'), 'utf8'))
    expect(report.heap.builds.map(({ build }: { build: string }) => build)).toEqual(['client', 'server', 'Nitro'])
    expect(report.sentry).toEqual({ token: false, injected: true, clientInjected: true, serverInjected: true, uploaded: false })
    expect(result.stderr).toMatch(/^\[build\] The client build's live heap peaked at 4,900 MiB, 84% of its 5,824 MiB limit\./m)
    expect(result.stderr).not.toMatch(/server build's live heap/)
    expect(existsSync(dirname(trace()[0].handoff))).toBe(false)
  })

  it('fails where debug id injection is required and the vue phase recorded none, after still writing the report', () => {
    const env = { ...preparePipeline(), CI: 'true', FIXTURE_CLIENT_INJECTION: 'none' }
    const result = spawnSync(process.execPath, ['scripts/build.mjs'], { cwd: fixture, env, encoding: 'utf8', timeout: 5000 })
    expect(result.status).toBe(1)
    expect(result.stderr).toMatch(/^\[sentry\] debug id injection is required here and failed: the vue phase recorded no client debug id injection$/m)
    const report = JSON.parse(readFileSync(join(fixture, '.output/build-report.json'), 'utf8'))
    expect(report.sentry).toMatchObject({ injected: false, clientInjected: false })
  })

  it('fails where debug id injection is required and a client script went without its id', () => {
    const env = { ...preparePipeline(), FORMY_SENTRY_INJECT_REQUIRED: '1', FIXTURE_CLIENT_INJECTION: JSON.stringify({ injected: false, scripts: 2, paired: 0, missing: 1 }) }
    const result = spawnSync(process.execPath, ['scripts/build.mjs'], { cwd: fixture, env, encoding: 'utf8', timeout: 5000 })
    expect(result.status).toBe(1)
    expect(result.stderr).toMatch(/not every client and server script got its id/)
  })

  it('only warns about a missing client id where injection is not required, as a production image build', () => {
    const env = { ...preparePipeline(), FIXTURE_CLIENT_INJECTION: JSON.stringify({ injected: false, scripts: 2, paired: 0, missing: 1 }) }
    const result = spawnSync(process.execPath, ['scripts/build.mjs'], { cwd: fixture, env, encoding: 'utf8', timeout: 5000 })
    expect(result.status, result.stderr).toBe(0)
    const report = JSON.parse(readFileSync(join(fixture, '.output/build-report.json'), 'utf8'))
    expect(report.sentry).toEqual({ token: false, injected: false, clientInjected: false, clientMissing: 1, serverInjected: true, uploaded: false })
  })

  it('with injection required, injects the server scripts offline and passes once every id is in', () => {
    const env = { ...preparePipeline(), CI: 'true' }
    const result = spawnSync(process.execPath, ['scripts/build.mjs'], { cwd: fixture, env, encoding: 'utf8', timeout: 5000 })
    expect(result.status, result.stderr).toBe(0)
    const server = readFileSync(join(fixture, '.output/server/index.mjs'), 'utf8')
    const id = server.match(/^\/\/# debugId=([0-9a-f-]{36})$/m)?.[1]
    expect(id).toBeTruthy()
    expect(JSON.parse(readFileSync(join(fixture, '.output/server/index.mjs.map'), 'utf8')).debug_id).toBe(id)
    expect(result.stdout).toMatch(/^\[verify-public-assets\] OK: every listed file has the size and ETag the server sends$/m)
  })

  it('fails, last, when a public file no longer has the size Nitro listed for it', () => {
    const env = { ...preparePipeline(), FIXTURE_OUTPUT: JSON.stringify(fixtureOutput({ listedSize: 20 })) }
    const result = spawnSync(process.execPath, ['scripts/build.mjs'], { cwd: fixture, env, encoding: 'utf8', timeout: 5000 })
    expect(result.status).toBe(1)
    expect(result.stdout).toMatch(/^\[verify-public-assets\] MISMATCH \/_nuxt\/entry\.js: listed at 20 bytes, \d+ on disk$/m)
    expect(existsSync(join(fixture, '.output/build-report.json'))).toBe(true)
  })

  it.each(['vue', 'nitro'])('propagates a %s failure without continuing or retaining temporary state', async (phase) => {
    const env = { ...preparePipeline(), FIXTURE_FAIL: phase }
    const child = spawn(process.execPath, ['scripts/build.mjs'], { cwd: fixture, env, stdio: 'ignore' })
    parents.push(child)
    const [code] = await once(child, 'close')
    expect(code).toBe(37)
    expect(trace().map((row) => row.phase)).toEqual(phase === 'vue' ? ['vue'] : ['vue', 'nitro'])
    expect(existsSync(dirname(trace()[0].handoff))).toBe(false)
  })

  it.each([false, true])('forwards cancellation and reaps the active child (ignores SIGTERM: %s)', async (ignoresTerm) => {
    const env = {
      ...preparePipeline(),
      FIXTURE_WAIT: 'vue',
      FIXTURE_IGNORE_TERM: ignoresTerm ? '1' : '0',
    }
    const parent = spawn(process.execPath, ['scripts/build.mjs'], { cwd: fixture, env, stdio: ['ignore', 'pipe', 'pipe'] })
    parents.push(parent)
    const closed = once(parent, 'close')
    await new Promise<void>((resolveReady, reject) => {
      const timeout = setTimeout(() => reject(new Error('The fixture build child did not become ready.')), 5000)
      let output = ''
      parent.stdout?.on('data', (chunk) => {
        output += chunk.toString()
        const pid = output.match(/FIXTURE_READY (\d+)/)?.[1]
        if (!pid) return
        childPids.add(Number(pid))
        clearTimeout(timeout)
        resolveReady()
      })
      parent.once('error', reject)
    })
    const started = Date.now()
    parent.kill('SIGTERM')
    const [code] = await closed
    expect(code).toBe(143)
    expect(Date.now() - started).toBeLessThan(10000)
    expect(trace().map((row) => row.phase)).toEqual(['vue'])
    expect(isRunning(trace()[0].pid)).toBe(false)
    expect(existsSync(dirname(trace()[0].handoff))).toBe(false)
  }, 15000)

  it('keeps CLI help on the ordinary Nuxt entry point without starting build stages', () => {
    const env = preparePipeline()
    mkdirSync(join(fixture, 'node_modules/nuxt/bin'), { recursive: true })
    writeFileSync(join(fixture, 'node_modules/nuxt/bin/nuxt.mjs'), 'console.log(JSON.stringify(process.argv.slice(2)))')
    const output = execFileSync(process.execPath, ['scripts/build.mjs', '--help'], {
      cwd: fixture, env, encoding: 'utf8', timeout: 5000,
    })
    expect(JSON.parse(output)).toEqual(['build', '--help'])
    expect(existsSync(join(fixture, 'trace.jsonl'))).toBe(false)
  })
})
