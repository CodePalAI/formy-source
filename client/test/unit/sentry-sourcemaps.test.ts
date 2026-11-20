import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { brotliDecompressSync, gunzipSync, gzipSync } from 'node:zlib'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  SENTRY_ORG,
  SENTRY_PROJECT,
  UPLOAD_RETRY_DELAYS_MS,
  finishSourceMaps,
  injectDebugIds,
  isServerError,
  pairStrayDebugIds,
  recompressScripts,
  runSentryCli,
  sentryToken,
  uploadSourceMaps,
} from '../../scripts/sentry-sourcemaps.mjs'

let output: string
const client = () => join(output, 'public/_nuxt')
const server = () => join(output, 'server')
const map = (file: string, source: string) => JSON.stringify({ version: 3, file, sources: [`${file}.ts`], sourcesContent: [source], names: [], mappings: 'AAAA' })
// Large enough for Nitro to compress, like most chunks; and one that only crosses 1 KiB with its debug id.
const large = `console.log(${JSON.stringify('x'.repeat(2000))})\n`
const nearly = `console.log(${JSON.stringify('y'.repeat(800))})\n`

beforeEach(() => {
  output = mkdtempSync(join(tmpdir(), 'formy sentry maps '))
  for (const directory of ['public/_nuxt', 'server/chunks', 'server/node_modules/dependency']) {
    mkdirSync(join(output, directory), { recursive: true })
  }
  // What Nitro leaves: the large chunk with its .gz/.br copies, the smaller one without.
  writeFileSync(join(client(), 'entry.js'), large)
  writeFileSync(join(client(), 'entry.js.map'), map('entry.js', large))
  writeFileSync(join(client(), 'entry.js.gz'), gzipSync(large))
  writeFileSync(join(client(), 'entry.js.br'), 'stale')
  writeFileSync(join(client(), 'small.js'), nearly)
  writeFileSync(join(client(), 'small.js.map'), map('small.js', nearly))
  writeFileSync(join(server(), 'chunks/page.mjs'), 'export const page = 1\n')
  writeFileSync(join(server(), 'chunks/page.mjs.map'), map('page.mjs', 'export const page = 1\n'))
  writeFileSync(join(server(), 'node_modules/dependency/index.js'), 'module.exports = 1\n')
})

afterEach(() => {
  rmSync(output, { recursive: true, force: true })
})

const token = { SENTRY_AUTH_TOKEN: ' test-build-token \n' }

describe('Sentry source maps after the build', () => {
  it.each([undefined, '', ' \n\t'])('does nothing without a token (%j)', async (value) => {
    const run = vi.fn()
    const recompress = vi.fn()
    const log = vi.fn()
    const env = { SENTRY_AUTH_TOKEN: value }
    expect(sentryToken(env)).toBeNull()
    expect(injectDebugIds([server()], { env, run })).toBe(false)
    expect(uploadSourceMaps([server()], { env, run })).toBe(false)
    expect(await finishSourceMaps(output, { env, run, log, recompress })).toEqual({ injected: false, recompressed: 0, uploaded: false })
    expect(run).not.toHaveBeenCalled()
    expect(recompress).not.toHaveBeenCalled()
    expect(log).toHaveBeenCalledWith('[sentry] SENTRY_AUTH_TOKEN is not set: source maps are not uploaded.')
  })

  it('injects both bundles, compresses the client again, then uploads both sets of maps to the same project, with no release', async () => {
    const steps: string[] = []
    const run = vi.fn((args: string[]) => steps.push(args[1]))
    const recompress = vi.fn(() => (steps.push('recompress'), 2))
    expect(await finishSourceMaps(output, { env: token, run, recompress })).toEqual({ injected: true, recompressed: 2, uploaded: true })
    expect(steps).toEqual(['inject', 'recompress', 'upload'])
    expect(recompress).toHaveBeenCalledWith(client())
    expect(run.mock.calls.map(([args]) => args)).toEqual([
      ['sourcemaps', 'inject', '--ignore', 'node_modules', client(), server()],
      ['sourcemaps', 'upload', '--org', SENTRY_ORG, '--project', SENTRY_PROJECT, '--ignore', 'node_modules', client(), server()],
    ])
    expect([SENTRY_ORG, SENTRY_PROJECT]).toEqual(['codepal-lv', 'formy-php'])
    for (const [args, env] of run.mock.calls) {
      expect(args).not.toContain('--release')
      expect(env).toMatchObject({ SENTRY_AUTH_TOKEN: 'test-build-token', SENTRY_DISABLE_UPDATE_CHECK: 'true' })
    }
  })

  it('makes the compressed copies while the maps upload, and waits for both', async () => {
    const steps: string[] = []
    let copied: (count: number) => void = () => {}
    const recompress = vi.fn(() => (steps.push('recompress'), new Promise<number>((resolve) => (copied = resolve))))
    const run = vi.fn((args: string[]) => {
      steps.push(args[1])
      if (args[1] === 'upload') queueMicrotask(() => (steps.push('copied'), copied(3)))
    })
    expect(await finishSourceMaps(output, { env: token, run, recompress })).toEqual({ injected: true, recompressed: 3, uploaded: true })
    expect(steps).toEqual(['inject', 'recompress', 'upload', 'copied'])
  })

  it('compresses every script it finds, whatever the order the copies finish in', async () => {
    for (let n = 0; n < 24; n++) writeFileSync(join(client(), `chunk-${n}.js`), `console.log(${JSON.stringify(String(n).repeat(1100 + 500 * n))})\n`)
    expect(await recompressScripts(client())).toBe(25)
    for (let n = 0; n < 24; n++) {
      const code = readFileSync(join(client(), `chunk-${n}.js`))
      expect(gunzipSync(readFileSync(join(client(), `chunk-${n}.js.gz`))).equals(code)).toBe(true)
      expect(brotliDecompressSync(readFileSync(join(client(), `chunk-${n}.js.br`))).equals(code)).toBe(true)
      expect(existsSync(join(client(), `chunk-${n}.js.br.tmp`))).toBe(false)
    }
  })

  it('skips paths that were not built', async () => {
    const run = vi.fn()
    rmSync(join(output, 'public'), { recursive: true })
    expect(uploadSourceMaps([client(), server()], { env: token, run })).toBe(true)
    expect(run.mock.calls[0][0].at(-1)).toBe(server())
    expect(run.mock.calls[0][0]).not.toContain(client())
    expect(injectDebugIds([join(output, 'missing')], { env: token, run })).toBe(false)
    expect(run).toHaveBeenCalledOnce()
    expect(await recompressScripts(client())).toBe(0)
  })

  it('warns and goes on when sentry-cli fails: Sentry never fails the build', async () => {
    const run = vi.fn(() => {
      throw new Error('sentry-cli sourcemaps upload exited with 1')
    })
    const warn = vi.fn()
    const recompress = vi.fn(() => 0)
    await expect(finishSourceMaps(output, { env: token, run, warn, recompress })).resolves.toMatchObject({ injected: false, uploaded: false })
    expect(recompress).toHaveBeenCalledOnce()
    expect(warn.mock.calls).toEqual([
      ['[sentry] debug ids not injected:', 'sentry-cli sourcemaps upload exited with 1'],
      ['[sentry] source map upload skipped:', 'sentry-cli sourcemaps upload exited with 1'],
    ])
  })

  // sentry-cli's words for R46's failed upload, run 41465835037.
  const gatewayTimeout = new Error('sentry-cli sourcemaps upload exited with 1: sentry reported an error: gateway timeout (http status: 504)')

  it('tries an upload Sentry answered with a server error twice more, with growing waits', async () => {
    expect(UPLOAD_RETRY_DELAYS_MS).toEqual([15_000, 45_000])
    const sleep = vi.fn()
    const warn = vi.fn()
    let calls = 0
    const run = vi.fn((args: string[]) => {
      if (args[1] === 'upload' && ++calls < 3) throw gatewayTimeout
    })
    expect(await finishSourceMaps(output, { env: token, run, warn, sleep, recompress: () => 0 })).toEqual({ injected: true, recompressed: 0, uploaded: true, uploadAttempts: 3 })
    expect(sleep.mock.calls).toEqual([[15_000], [45_000]])
    expect(run.mock.calls.filter(([args]) => args[1] === 'upload')).toHaveLength(3)
    expect(warn.mock.calls.map(([message]) => message)).toEqual([
      '[sentry] source map upload failed (attempt 1 of 3), retrying in 15 s:',
      '[sentry] source map upload failed (attempt 2 of 3), retrying in 45 s:',
    ])
  })

  it('gives up after the retries, says why, and still never fails the build', async () => {
    const sleep = vi.fn()
    const warn = vi.fn()
    const run = vi.fn((args: string[]) => {
      if (args[1] === 'upload') throw gatewayTimeout
    })
    expect(await finishSourceMaps(output, { env: token, run, warn, sleep, recompress: () => 0 })).toEqual({
      injected: true, recompressed: 0, uploaded: false, uploadAttempts: 3, uploadError: gatewayTimeout.message,
    })
    expect(warn).toHaveBeenCalledWith('[sentry] source map upload skipped:', gatewayTimeout.message)
  })

  it.each([
    ['a client error', 'sentry-cli sourcemaps upload exited with 1: sentry reported an error: unauthorized (http status: 401)'],
    ['no HTTP status', 'sentry-cli sourcemaps upload exited with 1'],
    ['a missing binary', 'spawnSync sentry-cli ENOENT'],
  ])('does not retry %s', async (_, message) => {
    const sleep = vi.fn()
    const run = vi.fn((args: string[]) => {
      if (args[1] === 'upload') throw new Error(message)
    })
    expect(await finishSourceMaps(output, { env: token, run, warn: vi.fn(), sleep, recompress: () => 0 })).toEqual({ injected: true, recompressed: 0, uploaded: false, uploadError: message })
    expect(sleep).not.toHaveBeenCalled()
    expect(isServerError(new Error(message))).toBe(false)
  })

  it('reads the HTTP status sentry-cli reports', () => {
    for (const status of [500, 502, 503, 504]) expect(isServerError(new Error(`x (http status: ${status})`))).toBe(true)
    expect(isServerError(new Error('x (http status: 429)'))).toBe(false)
    expect(isServerError('x (HTTP status: 503)')).toBe(true)
  })

  it('says why sentry-cli failed, from what it wrote to stderr', () => {
    const cli = join(output, 'fake-sentry-cli')
    writeFileSync(cli, '#!/bin/sh\necho "error: API request failed" >&2\necho "  caused by: sentry reported an error: gateway timeout (http status: 504)" >&2\nexit 1\n', { mode: 0o755 })
    const stderr = vi.spyOn(process.stderr, 'write').mockImplementation(() => true)
    try {
      expect(() => runSentryCli(['sourcemaps', 'upload'], process.env, cli)).toThrow('sentry-cli sourcemaps upload exited with 1: caused by: sentry reported an error: gateway timeout (http status: 504)')
      expect(stderr).toHaveBeenCalledWith(expect.stringContaining('error: API request failed'))
      // Without a status, the reason sentry-cli gives under "Caused by:".
      writeFileSync(cli, '#!/bin/sh\necho "error: API request failed" >&2\necho "" >&2\necho "Caused by:" >&2\necho "    [7] Could not connect to server" >&2\necho "Add --log-level=[info|debug]" >&2\nexit 1\n', { mode: 0o755 })
      expect(() => runSentryCli(['sourcemaps', 'upload'], process.env, cli)).toThrow(/^sentry-cli sourcemaps upload exited with 1: \[7\] Could not connect to server$/)
      writeFileSync(cli, '#!/bin/sh\nexit 3\n', { mode: 0o755 })
      expect(() => runSentryCli(['sourcemaps', 'upload'], process.env, cli)).toThrow(/^sentry-cli sourcemaps upload exited with 3$/)
    } finally {
      stderr.mockRestore()
    }
  })

  it('gives the scripts and their maps one debug id each with the installed sentry-cli, and remakes the compressed copies from them', async () => {
    const upload = vi.fn()
    const run = (args: string[], env: NodeJS.ProcessEnv) => (args[1] === 'upload' ? upload(args) : runSentryCli(args, env))
    expect(await finishSourceMaps(output, { env: token, run })).toMatchObject({ injected: true, recompressed: 2, uploaded: true })
    expect(upload).toHaveBeenCalledOnce()
    for (const script of ['public/_nuxt/entry.js', 'public/_nuxt/small.js', 'server/chunks/page.mjs']) {
      const code = readFileSync(join(output, script), 'utf8')
      const id = code.match(/\/\/# debugId=([0-9a-f-]{36})\s*$/)?.[1]
      expect(id).toBeDefined()
      expect(code).toContain(`_sentryDebugIds[n]="${id}"`)
      expect(code).not.toContain('sourceMappingURL')
      expect(JSON.parse(readFileSync(join(output, `${script}.map`), 'utf8')).debug_id).toBe(id)
    }
    for (const script of ['entry.js', 'small.js']) {
      const code = readFileSync(join(client(), script))
      expect(gunzipSync(readFileSync(join(client(), `${script}.gz`))).equals(code)).toBe(true)
      expect(brotliDecompressSync(readFileSync(join(client(), `${script}.br`))).equals(code)).toBe(true)
    }
    expect(readFileSync(join(server(), 'node_modules/dependency/index.js'), 'utf8')).toBe('module.exports = 1\n')
  })

  // @rrweb's record and replay chunks: a worker's source in a template literal,
  // ending in that worker's sourceMappingURL line.
  it('gives a map the id sentry-cli gave its script, when a sourceMappingURL in a string misled it', async () => {
    const rrweb = `const source = \`self.onmessage = () => {};\n//# sourceMappingURL=image-bitmap-data-url-worker-IJpC7g_b.js.map\n\`;\nexport const worker = new Blob([source]);\nconsole.log(${JSON.stringify('z'.repeat(1200))})\n`
    writeFileSync(join(client(), 'rrweb.js'), rrweb)
    writeFileSync(join(client(), 'rrweb.js.map'), map('rrweb.js', rrweb))
    const upload = vi.fn()
    const run = (args: string[], env: NodeJS.ProcessEnv) => (args[1] === 'upload' ? upload(args) : runSentryCli(args, env))
    expect(await finishSourceMaps(output, { env: token, run })).toMatchObject({ injected: true, uploaded: true })
    const code = readFileSync(join(client(), 'rrweb.js'), 'utf8')
    const id = code.match(/\/\/# debugId=([0-9a-f-]{36})\s*$/)?.[1]
    expect(id).toBeDefined()
    expect(JSON.parse(readFileSync(join(client(), 'rrweb.js.map'), 'utf8')).debug_id).toBe(id)
    // No line left that sends a browser to a map that does not exist.
    expect(code).not.toMatch(/^\/\/# sourceMappingURL=image-bitmap-data-url-worker-IJpC7g_b\.js\.map$/m)
    expect(brotliDecompressSync(readFileSync(join(client(), 'rrweb.js.br'))).toString('utf8')).toBe(code)
    // The other maps keep the ids sentry-cli gave them, and a second pass changes nothing.
    expect(JSON.parse(readFileSync(join(client(), 'entry.js.map'), 'utf8')).debug_id).toMatch(/^[0-9a-f-]{36}$/)
    expect(pairStrayDebugIds([client(), server()])).toBe(0)
  })

  it('leaves a script under 1 KiB without compressed copies, as Nitro does', async () => {
    writeFileSync(join(client(), 'tiny.js'), 'console.log(1)\n')
    writeFileSync(join(client(), 'tiny.js.gz'), 'stale')
    expect(await recompressScripts(client())).toBe(1)
    expect(existsSync(join(client(), 'tiny.js.gz'))).toBe(false)
    expect(existsSync(join(client(), 'tiny.js.br'))).toBe(false)
    expect(existsSync(join(client(), 'small.js.gz'))).toBe(false)
    expect(brotliDecompressSync(readFileSync(join(client(), 'entry.js.br'))).toString('utf8')).toBe(large)
  })
})
