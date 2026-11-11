import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { mkdir, open, readFile, stat, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { runInNewContext } from 'node:vm'
import { createTar, parseTar, type ParsedTarFileItem } from 'nanotar'
import { joinURL } from 'ufo'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const require = createRequire(import.meta.url)
const nuxtRoot = dirname(require.resolve('nuxt/package.json'))
const nuxtSource = readFileSync(join(nuxtRoot, 'dist/index.mjs'), 'utf8')
const functionStart = nuxtSource.indexOf('async function restoreCacheFromFile(')
const functionEnd = nuxtSource.indexOf('\nasync function writeCache(', functionStart)
if (functionStart < 0 || functionEnd < 0) {
  throw new Error('Nuxt cache implementation changed; review the versioned cache patch and regression harness.')
}
const restoreSource = nuxtSource.slice(functionStart, functionEnd)
const logger = { warn: vi.fn(), debug: vi.fn(), error: vi.fn() }
let fixture: string

// Execute the installed, patched Nuxt function with real tar parsing and file
// writes, without starting another Nuxt app in every CI test shard.
function cacheRestorer(parser: (data: Uint8Array) => ParsedTarFileItem[] = parseTar): (cwd: string, cacheFile: string) => Promise<boolean> {
  return runInNewContext(`(${restoreSource})`, {
    existsSync, resolve, dirname, readFile, mkdir, stat, open,
    parseTar: parser, consola: logger, console: logger, Uint8Array, Error,
  })
}

beforeEach(() => {
  fixture = mkdtempSync(join(tmpdir(), 'formy-cache-patch-'))
  vi.clearAllMocks()
})

afterEach(() => {
  rmSync(fixture, { recursive: true, force: true })
})

describe('patched Nuxt cache restoration', () => {
  it('round-trips empty, nonempty and binary files through the real cache parser', async () => {
    const archive = createTar([
      { name: 'nested/empty.mjs', data: new Uint8Array(0) },
      { name: 'entry.mjs', data: 'export default true\n' },
      { name: 'bytes.bin', data: new Uint8Array([0, 1, 127, 255]) },
    ])
    expect(parseTar(archive)[0].data).toBeUndefined()
    const cacheFile = join(fixture, 'cache.tar')
    const output = join(fixture, 'output')
    await writeFile(cacheFile, archive)

    await expect(cacheRestorer()(output, cacheFile)).resolves.toBe(true)
    expect(await readFile(join(output, 'nested/empty.mjs'))).toHaveLength(0)
    expect(await readFile(join(output, 'entry.mjs'), 'utf8')).toBe('export default true\n')
    expect(await readFile(join(output, 'bytes.bin'))).toEqual(Buffer.from([0, 1, 127, 255]))
    expect(logger.warn).not.toHaveBeenCalled()
    expect(logger.error).not.toHaveBeenCalled()
  })

  it('restores a cached empty file over stale nonempty contents', async () => {
    const output = join(fixture, 'output')
    const cacheFile = join(fixture, 'cache.tar')
    await mkdir(output)
    await writeFile(join(output, 'empty.mjs'), 'stale')
    await writeFile(cacheFile, createTar([{ name: 'empty.mjs', data: '' }]))

    await expect(cacheRestorer()(output, cacheFile)).resolves.toBe(true)
    expect(await readFile(join(output, 'empty.mjs'))).toHaveLength(0)
    expect(logger.error).not.toHaveBeenCalled()
  })

  it('preserves newer, same-sized files without truncating them', async () => {
    const output = join(fixture, 'output')
    const cacheFile = join(fixture, 'cache.tar')
    await mkdir(output)
    await writeFile(join(output, 'entry.mjs'), 'new!')
    await writeFile(cacheFile, createTar([
      { name: 'entry.mjs', data: 'old!', attrs: { mtime: 1000 } },
    ]))

    await expect(cacheRestorer()(output, cacheFile)).resolves.toBe(true)
    expect(await readFile(join(output, 'entry.mjs'), 'utf8')).toBe('new!')
    expect(logger.debug).toHaveBeenCalled()
  })

  it.each([undefined, new Uint8Array(1)])('rejects missing or truncated cached data (%j) without overwriting files', async (invalidData) => {
    const output = join(fixture, 'output')
    const cacheFile = join(fixture, 'cache.tar')
    await mkdir(output)
    await writeFile(join(output, 'entry.mjs'), 'keep this file')
    await writeFile(cacheFile, createTar([{ name: 'entry.mjs', data: 'cached' }]))
    const restore = cacheRestorer(data => parseTar(data).map(file => ({
      ...file, data: invalidData,
    })))

    await expect(restore(output, cacheFile)).rejects.toThrow('Failed to restore build cache entry: entry.mjs')
    expect(await readFile(join(output, 'entry.mjs'), 'utf8')).toBe('keep this file')
  })

  it('rejects directory records instead of treating every absent payload as empty data', async () => {
    const cacheFile = join(fixture, 'cache.tar')
    await writeFile(cacheFile, createTar([{ name: 'directory/' }]))

    await expect(cacheRestorer()(join(fixture, 'output'), cacheFile))
      .rejects.toThrow('Failed to restore build cache entry: directory/')
  })

  it('propagates a real filesystem failure instead of reporting a successful cache restore', async () => {
    const output = join(fixture, 'output')
    const cacheFile = join(fixture, 'cache.tar')
    await mkdir(join(output, 'entry.mjs'), { recursive: true })
    await writeFile(cacheFile, createTar([{ name: 'entry.mjs', data: 'cached' }]))

    await expect(cacheRestorer()(output, cacheFile)).rejects.toMatchObject({
      message: 'Failed to restore build cache entry: entry.mjs',
      cause: { code: 'EISDIR' },
    })
  })

  it('preserves the existing guard against paths outside the cache target', async () => {
    const cacheFile = join(fixture, 'cache.tar')
    await writeFile(cacheFile, createTar([{ name: 'entry.mjs', data: 'cached' }]))
    const restore = cacheRestorer(data => parseTar(data).map(file => ({
      ...file, name: '../outside.mjs',
    })))

    await expect(restore(join(fixture, 'output'), cacheFile)).resolves.toBe(true)
    expect(existsSync(join(fixture, 'outside.mjs'))).toBe(false)
    expect(logger.warn).toHaveBeenCalledExactlyOnceWith('Skipping unsafe cache path: ../outside.mjs')
  })

  it('still reports a missing cache as a miss', async () => {
    await expect(cacheRestorer()(join(fixture, 'output'), join(fixture, 'missing.tar'))).resolves.toBe(false)
  })
})

// Cached (ISR/SWR) routes render their payload on demand, so it only exists
// on the app origin. Unpatched, the SSR document pointed __NUXT_DATA__'s
// data-src and its preload at app.cdnURL, where the asset bucket answers 403,
// and every cached page hydrated without its async data once the CDN was on.
describe('patched Nuxt payload URLs', () => {
  const rendererSource = readFileSync(
    join(dirname(require.resolve('@nuxt/nitro-server')), 'runtime/handlers/renderer.mjs'),
    'utf8',
  )
  const start = rendererSource.indexOf('function buildPayloadURL(ssrContext) {')
  const end = rendererSource.indexOf('\nfunction normalizeChunks(', start)
  if (start < 0 || end < 0) {
    throw new Error('Nuxt payload URL implementation changed; review the versioned nitro-server patch.')
  }
  const cdnURL = 'https://assets.formy.co.il'

  // Nitro replaces import.meta.prerender with a constant when it bundles the
  // server, which is exactly what this does.
  function payloadURL(url: string, { prerender = false, cdn = cdnURL, baseURL = '/' } = {}): string {
    const build = runInNewContext(`(${rendererSource.slice(start, end).replaceAll('import.meta.prerender', 'prerender')})`, {
      URL, joinURL, PAYLOAD_FILENAME: '_payload.json', PAYLOAD_BUILD_ID_PARAM: '_b', prerender,
    })
    return build({ url, runtimeConfig: { app: { cdnURL: cdn, baseURL, buildId: 'build' } } })
  }

  it('points a cached route rendered at runtime at the app origin while assets come from the CDN', () => {
    expect(payloadURL('/features/webhooks')).toBe('/features/webhooks/_payload.json?_b=build')
    expect(payloadURL('/')).toBe('/_payload.json?_b=build')
  })

  it('keeps the cached route query and an app base path', () => {
    expect(payloadURL('/register?ref=home_hero')).toBe('/register/_payload.json?ref=home_hero&_b=build')
    expect(payloadURL('/blog/post', { baseURL: '/app/' })).toBe('/app/blog/post/_payload.json?_b=build')
  })

  // Backported from Nuxt 4.6 (nuxt/nuxt#36409). Against a base, a leading "//"
  // is a host: `GET //` on a cached route threw "Invalid URL" (Sentry
  // FORMY-PHP-59), and `//host/x` pointed the payload at another site.
  it('reads a request path that starts with two slashes as a path on the origin', () => {
    expect(payloadURL('//')).toBe('/_payload.json?_b=build')
    expect(payloadURL('//?x=1')).toBe('/_payload.json?x=1&_b=build')
    expect(payloadURL('///')).toBe('/_payload.json?_b=build')
    expect(payloadURL('//evil.example/path')).toBe('/evil.example/path/_payload.json?_b=build')
    expect(payloadURL('/\\evil.example')).toBe('/evil.example/_payload.json?_b=build')
    expect(payloadURL('/blog/../..//evil.example')).toBe('/evil.example/_payload.json?_b=build')
    expect(payloadURL('//evil.example', { baseURL: '/app/' })).toBe('/app/evil.example/_payload.json?_b=build')
    expect(payloadURL('//evil.example', { prerender: true })).toBe(`${cdnURL}/evil.example/_payload.json?_b=build`)
  })

  it('derives the route a payload request renders on the origin as well', () => {
    expect(rendererSource).not.toContain('new URL(ssrContext.url, "http://localhost")')
    expect(rendererSource).toContain('const payloadURL = new URL("http://localhost/" + ssrContext.url.replace(/^[/\\\\]+/, ""));')
  })

  it('still publishes a prerendered payload beside the assets on the CDN', () => {
    expect(payloadURL('/features/webhooks', { prerender: true })).toBe(`${cdnURL}/features/webhooks/_payload.json?_b=build`)
    expect(payloadURL('/features/webhooks', { prerender: true, cdn: '' })).toBe('/features/webhooks/_payload.json?_b=build')
  })

  it('agrees with the client, which also loads only prerendered payloads from the CDN', () => {
    const client = readFileSync(join(nuxtRoot, 'dist/app/composables/payload.js'), 'utf8')

    expect(client).toContain('const baseOrCdnURL = cdnURL && await isPrerendered(url) ? cdnURL : config.app.baseURL;')
  })
})

describe('dependency patches are used by the actual build', () => {
  it('applies versioned patches before local preparation and after Docker ignores lifecycle scripts', () => {
    const clientRoot = resolve(__dirname, '../..')
    const { scripts } = JSON.parse(readFileSync(join(clientRoot, 'package.json'), 'utf8'))
    const docker = readFileSync(join(clientRoot, '../docker/Dockerfile.client'), 'utf8')
    const patchesCopy = docker.indexOf('COPY ./client/patches/ ./patches/')
    expect(scripts['patches:apply']).toBe('patch-package --error-on-fail')
    expect(scripts.postinstall).toMatch(/^npm run patches:apply && /)
    expect(patchesCopy).toBeGreaterThanOrEqual(0)
    expect(patchesCopy).toBeLessThan(docker.indexOf('    npm ci --ignore-scripts'))
    expect(docker).toMatch(/npm ci --ignore-scripts && \\\n\s+npm run patches:apply/)
    for (const name of ['nuxt+3.21.11.patch', '@nuxt+nitro-server+3.21.11.patch', 'reka-ui+2.6.0.patch', 'rollup+4.62.4.patch']) {
      expect(existsSync(join(clientRoot, 'patches', name))).toBe(true)
    }
  })

  // patch-package applies a patch to another version of its package when it
  // can, and then only warns: an upgrade could carry a patch it no longer fits,
  // or drop a hunk with nobody noticing. Each patch names the one version the
  // lockfile installs, and nothing installs a second copy beside it, which the
  // patch (named for the top-level package) would leave unpatched.
  it('patches exactly the versions the lockfile installs, and the only copy of each', () => {
    const clientRoot = resolve(__dirname, '../..')
    const lock = JSON.parse(readFileSync(join(clientRoot, 'package-lock.json'), 'utf8'))
    const patches = readdirSync(join(clientRoot, 'patches')).filter(name => name.endsWith('.patch'))
    expect(patches.length).toBeGreaterThan(0)
    for (const patch of patches) {
      const [, name, version] = patch.match(/^(.+)\+([^+]+)\.patch$/) ?? []
      expect(name, patch).not.toContain('++')
      const pkg = name.startsWith('@') ? name.replace('+', '/') : name
      expect(lock.packages[`node_modules/${pkg}`]?.version, patch).toBe(version)
      expect(Object.keys(lock.packages).filter(path => path.endsWith(`node_modules/${pkg}`)), patch).toEqual([`node_modules/${pkg}`])
    }
  })
})
