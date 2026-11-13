// Sentry source maps, after the build has exited.
//
// @sentry/nuxt's Vite and Rollup plugins inject debug ids while chunks render
// and upload the maps from inside the build. In the client build that cost
// ~430 MB more heap while transforming, ~200 MB at the render peak and 27 s
// (infra/README.md, "Client build performance"). Here sentry-cli, a separate
// native process, does the same once both build phases are over:
// - every client chunk and every server script gets its debug id (Nitro's
//   traced node_modules are left alone, as the Rollup plugin left them), and
//   so does every map, even where sentry-cli missed it (pairStrayDebugIds);
// - the client chunks' .br and .gz copies are made again, the way Nitro made
//   them (nitropack's compressPublicAssets), so they carry the same ids, on
//   every core and while the maps upload;
// - both sets of maps go up as artifact bundles matched on debug ids, to the
//   same project and with no release, as the plugins uploaded them.
// Without SENTRY_AUTH_TOKEN nothing runs, as the plugins did not. A Sentry
// failure warns and never fails the build. An upload Sentry answers with a
// server error (5xx) is tried twice more, after 15 and 45 s: R46's deploy got
// a 504 Gateway Timeout on its only try on 2026-11-02, and that release was
// never symbolicated. The outcome goes into the build report, which the deploy
// turns into a warning (scripts/build-report.mjs). The maps stay where they
// were: `hidden` (no script points at them), and the asset upload leaves them
// out.
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { brotliCompress, constants, gzip } from 'node:zlib'

// Formy's own Sentry project; it must match the runtime DSN's.
export const SENTRY_ORG = 'codepal-lv'
export const SENTRY_PROJECT = 'formy-php'

// Nitro traces the server's dependencies into .output/server/node_modules.
// They are third-party files, not bundled output.
const IGNORED = ['--ignore', 'node_modules']

export function sentryToken(env = process.env) {
  const token = typeof env.SENTRY_AUTH_TOKEN === 'string' ? env.SENTRY_AUTH_TOKEN.trim() : ''
  return token || null
}

// Retries for an upload Sentry answers with a server error, and the wait
// before each.
export const UPLOAD_RETRY_DELAYS_MS = [15_000, 45_000]

// sentry-cli's own words for a failed request end with the HTTP status:
// "sentry reported an error: gateway timeout (http status: 504)".
const HTTP_STATUS = /\(http status: (\d{3})\)/i

export function runSentryCli(args, env, cli = createRequire(import.meta.url)('@sentry/cli').getPath()) {
  // Its errors go to stderr: kept to say why it failed, and passed on.
  const result = spawnSync(cli, args, { stdio: ['ignore', 'inherit', 'pipe'], env, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 })
  if (result.stderr) process.stderr.write(result.stderr)
  if (result.error) throw result.error
  if (result.status !== 0) {
    throw new Error(`sentry-cli ${args.slice(0, 2).join(' ')} exited with ${result.status ?? result.signal}${failureCause(result.stderr)}`)
  }
}

// The line of sentry-cli's stderr that says why: the one with the HTTP status,
// or else the first under "Caused by:" ("[7] Could not connect to server ...").
function failureCause(stderr) {
  const lines = (stderr ?? '').split('\n').map((line) => line.trim()).filter(Boolean)
  const http = lines.find((line) => HTTP_STATUS.test(line))
  if (http) return `: ${http.slice(0, 200)}`
  const caused = lines.findIndex((line) => /^caused by:?$/i.test(line))
  return caused >= 0 && lines[caused + 1] ? `: ${lines[caused + 1].slice(0, 200)}` : ''
}

export function isServerError(error) {
  const status = Number(reason(error).match(HTTP_STATUS)?.[1])
  return status >= 500 && status < 600
}

function sleepSync(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)
}

function existing(paths) {
  return paths.filter((path) => existsSync(path))
}

function cliEnvironment(env, token) {
  return { ...env, SENTRY_AUTH_TOKEN: token, SENTRY_DISABLE_UPDATE_CHECK: 'true' }
}

function reason(error) {
  return error instanceof Error ? error.message : String(error)
}

/** Gives every script under `paths` (and its map) a debug id. True when sentry-cli did. */
export function injectDebugIds(paths, { env = process.env, run = runSentryCli, warn = console.warn } = {}) {
  const token = sentryToken(env)
  const targets = existing(paths)
  if (!token || targets.length === 0) return false
  try {
    run(['sourcemaps', 'inject', ...IGNORED, ...targets], cliEnvironment(env, token))
    return true
  } catch (error) {
    warn('[sentry] debug ids not injected:', reason(error))
    return false
  }
}

/**
 * Gives a map the debug id sentry-cli gave its script but not the map itself.
 * sentry-cli finds a script's map through its last `//# sourceMappingURL=`
 * line, and takes one inside a string for it: @rrweb's record and replay
 * chunks carry the source of a worker, ending in such a line, in a template
 * literal. sentry-cli moves that line to the end of the chunk, looks for the
 * worker's map there, finds none, and leaves the chunk's own map without an id,
 * so Sentry cannot resolve a frame in it. Here the map beside the script gets
 * the script's id, and the moved line, which names a map that does not exist,
 * goes. Returns the number of maps paired.
 */
export function pairStrayDebugIds(paths) {
  let paired = 0
  for (const dir of existing(paths)) {
    for (const entry of readdirSync(dir, { recursive: true, withFileTypes: true })) {
      if (!entry.isFile() || !/\.m?js$/.test(entry.name) || entry.parentPath.split(/[\\/]/).includes('node_modules')) continue
      const script = join(entry.parentPath, entry.name)
      const code = readFileSync(script, 'utf8')
      const ending = code.match(/\n\/\/# sourceMappingURL=([^\s]+)\n\/\/# debugId=([0-9a-f-]{36})\s*$/)
      if (!ending || existsSync(join(entry.parentPath, ending[1])) || !existsSync(`${script}.map`)) continue
      try {
        const map = JSON.parse(readFileSync(`${script}.map`, 'utf8'))
        if (map.debug_id) continue
        map.debug_id = ending[2]
        writeFileSync(`${script}.map`, JSON.stringify(map))
        writeFileSync(script, code.replace(`\n//# sourceMappingURL=${ending[1]}\n//# debugId=`, '\n//# debugId='))
        paired++
      } catch (error) {
        console.warn('[sentry] debug id not paired for', script, reason(error))
      }
    }
  }
  return paired
}

const gzipAsync = promisify(gzip)
const brotliCompressAsync = promisify(brotliCompress)

/**
 * Makes the .gz and .br copies of the scripts under `dir` again from what they
 * hold now, by nitropack's compressPublicAssets rules: a script under 1 KiB
 * gets none; gzip at its best compression, Brotli at its maximum quality in
 * text mode. Each copy is written whole or not at all. Resolves to the number
 * of scripts compressed.
 *
 * Every script is read, and its compression queued on libuv's thread pool,
 * before this returns its promise: the pool then compresses on every core,
 * where one thread used to take ~40 s of the deploy's client build, and goes
 * on while the caller's thread waits for sentry-cli (finishSourceMaps).
 */
export async function recompressScripts(dir) {
  if (!existsSync(dir)) return 0
  const scripts = readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && /\.m?js$/.test(entry.name))
    .map((entry) => join(entry.parentPath, entry.name))
  const compressed = await Promise.all(scripts.map(recompressScript))
  return compressed.filter(Boolean).length
}

async function recompressScript(file) {
  const copies = { gz: `${file}.gz`, br: `${file}.br` }
  try {
    const contents = readFileSync(file)
    if (contents.length < 1024) {
      rmSync(copies.gz, { force: true })
      rmSync(copies.br, { force: true })
      return false
    }
    const [gz, br] = await Promise.all([
      gzipAsync(contents, { level: constants.Z_BEST_COMPRESSION }),
      brotliCompressAsync(contents, {
        params: {
          [constants.BROTLI_PARAM_MODE]: constants.BROTLI_MODE_TEXT,
          [constants.BROTLI_PARAM_QUALITY]: constants.BROTLI_MAX_QUALITY,
          [constants.BROTLI_PARAM_SIZE_HINT]: contents.length,
        },
      }),
    ])
    for (const [path, data] of [[copies.gz, gz], [copies.br, br]]) {
      writeFileSync(`${path}.tmp`, data)
      renameSync(`${path}.tmp`, path)
    }
    return true
  } catch (error) {
    // A copy that no longer matches its script must not be served: with
    // none, the script itself is.
    for (const path of Object.values(copies)) {
      rmSync(path, { force: true })
      rmSync(`${path}.tmp`, { force: true })
    }
    console.warn('[sentry] compressed copies dropped for', file, reason(error))
    return false
  }
}

/**
 * Uploads the maps under `paths` to Formy's Sentry project, again after a
 * server error (UPLOAD_RETRY_DELAYS_MS). True when sentry-cli did. `outcome`,
 * when given, gets the attempts made and the last error.
 */
export function uploadSourceMaps(paths, { env = process.env, run = runSentryCli, warn = console.warn, sleep = sleepSync, retryDelaysMs = UPLOAD_RETRY_DELAYS_MS, outcome = {} } = {}) {
  const token = sentryToken(env)
  const targets = existing(paths)
  if (!token || targets.length === 0) return false
  const args = ['sourcemaps', 'upload', '--org', SENTRY_ORG, '--project', SENTRY_PROJECT, ...IGNORED, ...targets]
  for (let attempt = 1; ; attempt++) {
    outcome.attempts = attempt
    try {
      run(args, cliEnvironment(env, token))
      delete outcome.error
      return true
    } catch (error) {
      outcome.error = reason(error).split('\n')[0].slice(0, 300)
      const delay = retryDelaysMs[attempt - 1]
      if (!isServerError(error) || delay === undefined) {
        warn('[sentry] source map upload skipped:', reason(error))
        return false
      }
      warn(`[sentry] source map upload failed (attempt ${attempt} of ${retryDelaysMs.length + 1}), retrying in ${delay / 1000} s:`, reason(error))
      sleep(delay)
    }
  }
}

/** Once the build has exited: debug ids into the client and server scripts, then the client's compressed copies again while the maps upload. */
export async function finishSourceMaps(outputDir, options = {}) {
  const { env = process.env, log = console.log, recompress = recompressScripts } = options
  if (!sentryToken(env)) {
    log('[sentry] SENTRY_AUTH_TOKEN is not set: source maps are not uploaded.')
    return { injected: false, recompressed: 0, uploaded: false }
  }
  const client = join(outputDir, 'public', '_nuxt')
  const server = join(outputDir, 'server')
  const injected = injectDebugIds([client, server], options)
  if (injected) pairStrayDebugIds([client, server])
  // Even after a failed injection: some scripts may have changed. The copies
  // are made on libuv's threads while sentry-cli uploads: it reads the scripts
  // and their maps, which neither changes, and never the copies.
  const recompressing = Promise.resolve(recompress(client))
  recompressing.catch(() => {})
  const outcome = {}
  const uploaded = uploadSourceMaps([client, server], { ...options, outcome })
  const recompressed = await recompressing
  return {
    injected,
    recompressed,
    uploaded,
    ...(outcome.attempts > 1 ? { uploadAttempts: outcome.attempts } : {}),
    ...(outcome.error ? { uploadError: outcome.error } : {}),
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await finishSourceMaps(resolve(process.argv[2] ?? '.output'))
}
