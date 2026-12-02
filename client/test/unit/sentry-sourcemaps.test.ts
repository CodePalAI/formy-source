import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  SENTRY_ORG,
  SENTRY_PROJECT,
  UPLOAD_RETRY_DELAYS_MS,
  clientInjectionPath,
  debugIdProblems,
  finishSourceMaps,
  injectClientDebugIds,
  injectDebugIds,
  injectionRequired,
  isServerError,
  pairStrayDebugIds,
  readClientInjection,
  runSentryCli,
  sentryToken,
  uploadSourceMaps,
  writeClientInjection,
} from '../../scripts/sentry-sourcemaps.mjs'

let output: string
// The vue phase's client output, where the client's ids now go in.
let vue: string
const client = () => join(output, 'public/_nuxt')
const server = () => join(output, 'server')
const map = (file: string, source: string) => JSON.stringify({ version: 3, file, sources: [`${file}.ts`], sourcesContent: [source], names: [], mappings: 'AAAA' })
const large = `console.log(${JSON.stringify('x'.repeat(2000))})\n`
const nearly = `console.log(${JSON.stringify('y'.repeat(800))})\n`

beforeEach(() => {
  output = mkdtempSync(join(tmpdir(), 'formy sentry maps '))
  vue = join(output, 'nuxt/dist/client')
  for (const directory of ['public/_nuxt', 'server/chunks', 'server/node_modules/dependency', 'nuxt/dist/client/_nuxt']) {
    mkdirSync(join(output, directory), { recursive: true })
  }
  writeFileSync(join(client(), 'entry.js'), large)
  writeFileSync(join(client(), 'entry.js.map'), map('entry.js', large))
  writeFileSync(join(vue, '_nuxt/entry.js'), large)
  writeFileSync(join(vue, '_nuxt/entry.js.map'), map('entry.js', large))
  writeFileSync(join(vue, '_nuxt/small.js'), nearly)
  writeFileSync(join(vue, '_nuxt/small.js.map'), map('small.js', nearly))
  writeFileSync(join(server(), 'chunks/page.mjs'), 'export const page = 1\n')
  writeFileSync(join(server(), 'chunks/page.mjs.map'), map('page.mjs', 'export const page = 1\n'))
  writeFileSync(join(server(), 'node_modules/dependency/index.js'), 'module.exports = 1\n')
})

afterEach(() => {
  rmSync(output, { recursive: true, force: true })
})

const token = { SENTRY_AUTH_TOKEN: ' test-build-token \n' }
// The real sentry-cli for inject, a stand-in for upload: tests never reach Sentry.
const realInject = (upload = vi.fn()) => (args: string[], env: NodeJS.ProcessEnv) => (args[1] === 'upload' ? upload(args, env) : runSentryCli(args, env))
const idOf = (path: string) => readFileSync(path, 'utf8').match(/\/\/# debugId=([0-9a-f-]{36})\s*$/)?.[1]

describe('when a build must have its debug ids', () => {
  it.each([
    [{}, false],
    [{ CI: 'true' }, true],
    [{ CI: '1' }, true],
    [{ CI: 'false' }, false],
    [{ CI: '0' }, false],
    [{ CI: ' ' }, false],
    [{ FORMY_SENTRY_INJECT_REQUIRED: 'true' }, true],
    [{ FORMY_SENTRY_INJECT_REQUIRED: '' }, false],
    [{ FORMY_SENTRY_INJECT_REQUIRED: 'no' }, false],
  ])('%j -> %s', (env, required) => {
    expect(injectionRequired(env)).toBe(required)
  })
})

describe('Sentry debug ids, injected with or without a token', () => {
  it.each([undefined, '', ' \n\t'])('injects without a token (%j), gives sentry-cli no empty token, and uploads nothing', (value) => {
    const run = vi.fn()
    const log = vi.fn()
    const env = { SENTRY_AUTH_TOKEN: value }
    expect(sentryToken(env)).toBeNull()
    expect(injectDebugIds([server()], { env, run })).toBe(true)
    expect(uploadSourceMaps([server()], { env, run })).toBe(false)
    expect(finishSourceMaps(output, { env, run, log })).toEqual({ serverInjected: true, uploaded: false })
    expect(run.mock.calls.map(([args]) => args[1])).toEqual(['inject', 'inject'])
    for (const [, cliEnv] of run.mock.calls) expect(cliEnv).not.toHaveProperty('SENTRY_AUTH_TOKEN')
    expect(log).toHaveBeenCalledWith('[sentry] SENTRY_AUTH_TOKEN is not set: debug ids are in, source maps are not uploaded.')
  })

  it('after the build injects only the server, then uploads both sets of maps to the same project, with no release', () => {
    const run = vi.fn()
    expect(finishSourceMaps(output, { env: token, run })).toEqual({ serverInjected: true, uploaded: true })
    expect(run.mock.calls.map(([args]) => args)).toEqual([
      ['sourcemaps', 'inject', '--ignore', 'node_modules', server()],
      ['sourcemaps', 'upload', '--org', SENTRY_ORG, '--project', SENTRY_PROJECT, '--ignore', 'node_modules', client(), server()],
    ])
    expect([SENTRY_ORG, SENTRY_PROJECT]).toEqual(['codepal-lv', 'formy-php'])
    expect(run.mock.calls[1][0]).not.toContain('--release')
    expect(run.mock.calls[1][1]).toMatchObject({ SENTRY_AUTH_TOKEN: 'test-build-token', SENTRY_DISABLE_UPDATE_CHECK: 'true' })
  })

  it('never writes under .output/public after the build', () => {
    const before = readFileSync(join(client(), 'entry.js'))
    finishSourceMaps(output, { env: token, run: realInject() })
    expect(readFileSync(join(client(), 'entry.js')).equals(before)).toBe(true)
    expect(idOf(join(server(), 'chunks/page.mjs'))).toBeDefined()
  })

  it('skips paths that were not built', () => {
    const run = vi.fn()
    rmSync(join(output, 'public'), { recursive: true })
    expect(uploadSourceMaps([client(), server()], { env: token, run })).toBe(true)
    expect(run.mock.calls[0][0].at(-1)).toBe(server())
    expect(run.mock.calls[0][0]).not.toContain(client())
    expect(injectDebugIds([join(output, 'missing')], { env: token, run })).toBe(false)
    expect(run).toHaveBeenCalledOnce()
  })

  it('outside CI, warns and goes on when sentry-cli fails', () => {
    const run = vi.fn(() => {
      throw new Error('sentry-cli sourcemaps upload exited with 1')
    })
    const warn = vi.fn()
    expect(finishSourceMaps(output, { env: token, run, warn, strict: false })).toMatchObject({ serverInjected: false, uploaded: false })
    expect(warn.mock.calls).toEqual([
      ['[sentry] debug ids not injected:', 'sentry-cli sourcemaps upload exited with 1'],
      ['[sentry] source map upload skipped:', 'sentry-cli sourcemaps upload exited with 1'],
    ])
  })

  it.each([
    ['sentry-cli fails', () => { throw new Error('sentry-cli sourcemaps inject exited with 1') }, /debug ids not injected: sentry-cli sourcemaps inject exited with 1/],
    ['sentry-cli is missing', () => { throw new Error('spawnSync sentry-cli ENOENT') }, /debug ids not injected: spawnSync sentry-cli ENOENT/],
  ])('in CI, throws when %s', (_, run, message) => {
    expect(() => finishSourceMaps(output, { env: { CI: 'true' }, run, log: vi.fn() })).toThrow(message)
    expect(() => injectDebugIds([server()], { run, strict: true })).toThrow(message)
  })

  it('in CI, throws when there is nothing to inject', () => {
    expect(() => injectDebugIds([join(output, 'missing')], { run: vi.fn(), strict: true })).toThrow(/none of .*missing exists/)
  })

  it('an upload failure never fails the build, even in CI', () => {
    const run = vi.fn((args: string[]) => {
      if (args[1] === 'upload') throw new Error('sentry-cli sourcemaps upload exited with 1: sentry reported an error: unauthorized (http status: 401)')
    })
    expect(finishSourceMaps(output, { env: { ...token, CI: 'true' }, run, warn: vi.fn() })).toMatchObject({ serverInjected: true, uploaded: false })
  })

  // sentry-cli's words for R46's failed upload, run 41465835037.
  const gatewayTimeout = new Error('sentry-cli sourcemaps upload exited with 1: sentry reported an error: gateway timeout (http status: 504)')

  it('tries an upload Sentry answered with a server error twice more, with growing waits', () => {
    expect(UPLOAD_RETRY_DELAYS_MS).toEqual([15_000, 45_000])
    const sleep = vi.fn()
    const warn = vi.fn()
    let calls = 0
    const run = vi.fn((args: string[]) => {
      if (args[1] === 'upload' && ++calls < 3) throw gatewayTimeout
    })
    expect(finishSourceMaps(output, { env: token, run, warn, sleep })).toEqual({ serverInjected: true, uploaded: true, uploadAttempts: 3 })
    expect(sleep.mock.calls).toEqual([[15_000], [45_000]])
    expect(run.mock.calls.filter(([args]) => args[1] === 'upload')).toHaveLength(3)
    expect(warn.mock.calls.map(([message]) => message)).toEqual([
      '[sentry] source map upload failed (attempt 1 of 3), retrying in 15 s:',
      '[sentry] source map upload failed (attempt 2 of 3), retrying in 45 s:',
    ])
  })

  it('gives up after the retries, says why, and still never fails the build', () => {
    const sleep = vi.fn()
    const warn = vi.fn()
    const run = vi.fn((args: string[]) => {
      if (args[1] === 'upload') throw gatewayTimeout
    })
    expect(finishSourceMaps(output, { env: token, run, warn, sleep })).toEqual({
      serverInjected: true, uploaded: false, uploadAttempts: 3, uploadError: gatewayTimeout.message,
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
    expect(finishSourceMaps(output, { env: token, run, warn: vi.fn(), sleep })).toEqual({ serverInjected: true, uploaded: false, uploadError: message })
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

  it('gives the scripts and their maps one debug id each with the installed sentry-cli, and leaves node_modules alone', () => {
    const upload = vi.fn()
    expect(injectClientDebugIds(vue, { run: realInject(upload), strict: true })).toEqual({ injected: true, scripts: 2, paired: 0, missing: 0 })
    expect(finishSourceMaps(output, { env: token, run: realInject(upload) })).toEqual({ serverInjected: true, uploaded: true })
    expect(upload).toHaveBeenCalledOnce()
    for (const script of ['nuxt/dist/client/_nuxt/entry.js', 'nuxt/dist/client/_nuxt/small.js', 'server/chunks/page.mjs']) {
      const code = readFileSync(join(output, script), 'utf8')
      const id = idOf(join(output, script))
      expect(id).toBeDefined()
      expect(code).toContain(`_sentryDebugIds[n]="${id}"`)
      expect(code).not.toContain('sourceMappingURL')
      expect(JSON.parse(readFileSync(join(output, `${script}.map`), 'utf8')).debug_id).toBe(id)
    }
    expect(readFileSync(join(server(), 'node_modules/dependency/index.js'), 'utf8')).toBe('module.exports = 1\n')
    expect(debugIdProblems(vue)).toEqual({ scripts: 2, problems: [] })
  })

  it('makes the same bytes on every build: CI ships what production ships', () => {
    injectClientDebugIds(vue, { run: realInject(), strict: true })
    const first = readFileSync(join(vue, '_nuxt/entry.js'))
    writeFileSync(join(vue, '_nuxt/entry.js'), large)
    writeFileSync(join(vue, '_nuxt/entry.js.map'), map('entry.js', large))
    injectClientDebugIds(vue, { run: realInject(), strict: true })
    expect(readFileSync(join(vue, '_nuxt/entry.js')).equals(first)).toBe(true)
  })

  // @rrweb's record and replay chunks: a worker's source in a template literal,
  // ending in that worker's sourceMappingURL line.
  it('gives a map the id sentry-cli gave its script, when a sourceMappingURL in a string misled it', () => {
    const rrweb = `const source = \`self.onmessage = () => {};\n//# sourceMappingURL=image-bitmap-data-url-worker-IJpC7g_b.js.map\n\`;\nexport const worker = new Blob([source]);\nconsole.log(${JSON.stringify('z'.repeat(1200))})\n`
    writeFileSync(join(vue, '_nuxt/rrweb.js'), rrweb)
    writeFileSync(join(vue, '_nuxt/rrweb.js.map'), map('rrweb.js', rrweb))
    expect(injectClientDebugIds(vue, { run: realInject(), strict: true })).toEqual({ injected: true, scripts: 3, paired: 1, missing: 0 })
    const code = readFileSync(join(vue, '_nuxt/rrweb.js'), 'utf8')
    const id = idOf(join(vue, '_nuxt/rrweb.js'))
    expect(id).toBeDefined()
    expect(JSON.parse(readFileSync(join(vue, '_nuxt/rrweb.js.map'), 'utf8')).debug_id).toBe(id)
    // No line left that sends a browser to a map that does not exist.
    expect(code).not.toMatch(/^\/\/# sourceMappingURL=image-bitmap-data-url-worker-IJpC7g_b\.js\.map$/m)
    // The other maps keep the ids sentry-cli gave them, and a second pass changes nothing.
    expect(JSON.parse(readFileSync(join(vue, '_nuxt/entry.js.map'), 'utf8')).debug_id).toMatch(/^[0-9a-f-]{36}$/)
    expect(pairStrayDebugIds([vue])).toBe(0)
  })

  it('in CI, refuses client output where a script or map is left without its id', () => {
    // sentry-cli "succeeds" but injects nothing: the check reads the files, not its exit code.
    expect(() => injectClientDebugIds(vue, { run: vi.fn(), strict: true })).toThrow(/2 of 2 client scripts or maps without their debug id:\n.*entry\.js: no debug id/)
    injectClientDebugIds(vue, { run: realInject(), strict: true })
    writeFileSync(join(vue, '_nuxt/small.js.map'), map('small.js', nearly))
    expect(() => injectClientDebugIds(vue, { run: vi.fn(), strict: true })).toThrow(/small\.js\.map: debug_id missing, script has [0-9a-f-]{36}/)
    rmSync(vue, { recursive: true })
    expect(() => injectClientDebugIds(vue, { run: vi.fn(), strict: true })).toThrow(/debug ids not injected: none of .* exists/)
  })

  it('outside CI, warns and reports what is missing', () => {
    const warn = vi.fn()
    expect(injectClientDebugIds(vue, { run: vi.fn(), strict: false, warn })).toEqual({ injected: false, scripts: 2, paired: 0, missing: 2 })
    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/^\[sentry\] 2 of 2 client scripts or maps without their debug id/))
    const empty = join(output, 'empty')
    mkdirSync(empty)
    expect(injectClientDebugIds(empty, { run: vi.fn(), strict: false, warn })).toEqual({ injected: false, scripts: 0, paired: 0, missing: 0 })
    expect(warn).toHaveBeenLastCalledWith(`[sentry] no client script found under ${empty} to give a debug id`)
  })

  it('takes strict from the environment when not told', () => {
    expect(() => injectClientDebugIds(vue, { run: vi.fn(), env: { FORMY_SENTRY_INJECT_REQUIRED: 'true' } })).toThrow()
    expect(() => injectClientDebugIds(vue, { run: vi.fn(), env: {}, warn: vi.fn() })).not.toThrow()
  })

  it('hands the vue phase\'s outcome to build.mjs beside the build identity', () => {
    const path = clientInjectionPath(join(output, 'private/identity.json'))
    expect(path).toBe(join(output, 'private/sentry-client-injection.json'))
    expect(readClientInjection(path)).toBeNull()
    mkdirSync(join(output, 'private'))
    writeClientInjection(path, { injected: true, scripts: 2, paired: 0, missing: 0 })
    expect(existsSync(path)).toBe(true)
    expect(readClientInjection(path)).toEqual({ injected: true, scripts: 2, paired: 0, missing: 0 })
  })
})
