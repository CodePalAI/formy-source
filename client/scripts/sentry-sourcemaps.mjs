// Sentry debug ids and source maps, outside the build's heap.
//
// @sentry/nuxt's Vite and Rollup plugins inject debug ids while chunks render
// and upload the maps from inside the build. In the client build that cost
// ~430 MB more heap while transforming, ~200 MB at the render peak and 27 s
// (infra/README.md, "Client build performance"). Here sentry-cli, a separate
// native process, does the same:
// - the client chunks get their debug ids in .nuxt/dist/client at the end of
//   the vue phase (injectClientDebugIds, called from scripts/build-stage.mjs),
//   before Nuxt caches them for the nitro phase and before Nitro copies,
//   compresses and measures them. Nitro's public asset table, which sets the
//   Content-Length and ETag formy.co.il serves, is made from the final bytes.
//   Injecting after the build (as this module did until 2026-11-20) changed
//   the files under a table that still held the old sizes: browsers cut every
//   script at its old length (sIxrWnFt.js: 129457 of its 129815 bytes, its
//   .map at 92 bytes, in the middle of its debug_id);
// - once the build has exited, every server script gets its debug id
//   (finishSourceMaps). Nitro's traced node_modules are left alone, as the
//   Rollup plugin left them. The server's files are not in the asset table;
// - every map gets its script's id, even where sentry-cli missed it
//   (pairStrayDebugIds);
// - both sets of maps go up as artifact bundles matched on debug ids, to the
//   same project and with no release, as the plugins uploaded them.
// Injecting needs no network and no token, and sentry-cli derives each id from
// the file's contents, so every build, CI's included, makes the bytes the
// production build makes. Only the upload needs SENTRY_AUTH_TOKEN. In CI
// (CI or FORMY_SENTRY_INJECT_REQUIRED set) a build whose scripts did not all
// get their ids fails; elsewhere it warns. An upload failure warns and never
// fails the build. An upload Sentry answers with a server error (5xx) is tried
// twice more, after 15 and 45 s: R46's deploy got a 504 Gateway Timeout on its
// only try on 2026-11-02, and that release was never symbolicated. The outcome
// goes into the build report, which the deploy turns into a warning
// (scripts/build-report.mjs). The maps stay where they were: `hidden` (no
// script points at them), and the asset upload leaves them out.
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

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

// The token only when there is one: sentry-cli must not get an empty or
// "null" SENTRY_AUTH_TOKEN for an offline inject.
function cliEnvironment(env, token = null) {
  const cliEnv = { ...env, SENTRY_DISABLE_UPDATE_CHECK: 'true' }
  delete cliEnv.SENTRY_AUTH_TOKEN
  if (token) cliEnv.SENTRY_AUTH_TOKEN = token
  return cliEnv
}

/** True when a build must fail rather than ship scripts without debug ids: in CI. */
export function injectionRequired(env = process.env) {
  const flag = (value) => typeof value === 'string' && value.trim() !== '' && !/^(0|false|no)$/i.test(value.trim())
  return flag(env.CI) || flag(env.FORMY_SENTRY_INJECT_REQUIRED)
}

function reason(error) {
  return error instanceof Error ? error.message : String(error)
}

/**
 * Gives every script under `paths` (and its map) a debug id. Needs no token.
 * True when sentry-cli did; a failure warns, or throws when `strict`.
 */
export function injectDebugIds(paths, { env = process.env, run = runSentryCli, warn = console.warn, strict = false } = {}) {
  const targets = existing(paths)
  if (targets.length === 0) {
    if (strict) throw new Error(`[sentry] debug ids not injected: none of ${paths.join(', ')} exists`)
    return false
  }
  try {
    run(['sourcemaps', 'inject', ...IGNORED, ...targets], cliEnvironment(env))
    return true
  } catch (error) {
    if (strict) throw new Error(`[sentry] debug ids not injected: ${reason(error)}`, { cause: error })
    warn('[sentry] debug ids not injected:', reason(error))
    return false
  }
}

function scriptsUnder(dir) {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && /\.m?js$/.test(entry.name) && !entry.parentPath.split(/[\\/]/).includes('node_modules'))
    .map((entry) => join(entry.parentPath, entry.name))
}

const DEBUG_ID_LINE = /\n\/\/# debugId=([0-9a-f-]{36})\s*$/

/**
 * The scripts under `dir` without a debug id, and those whose map lacks it or
 * holds another. Read only.
 */
export function debugIdProblems(dir) {
  const problems = []
  let scripts = 0
  for (const script of existsSync(dir) ? scriptsUnder(dir) : []) {
    scripts++
    const id = readFileSync(script, 'utf8').match(DEBUG_ID_LINE)?.[1]
    if (!id) {
      problems.push(`${script}: no debug id`)
      continue
    }
    if (!existsSync(`${script}.map`)) continue
    let mapId
    try {
      mapId = JSON.parse(readFileSync(`${script}.map`, 'utf8')).debug_id
    } catch (error) {
      problems.push(`${script}.map: unreadable (${reason(error)})`)
      continue
    }
    if (mapId !== id) problems.push(`${script}.map: debug_id ${mapId ?? 'missing'}, script has ${id}`)
  }
  return { scripts, problems }
}

/**
 * The client chunks' debug ids, in the vue phase's output (.nuxt/dist/client)
 * before Nitro copies, compresses and measures it. Throws when `strict` and a
 * script or map is left without its id; warns otherwise.
 */
export function injectClientDebugIds(dir, options = {}) {
  const { strict = injectionRequired(options.env ?? process.env), warn = console.warn } = options
  const injected = injectDebugIds([dir], { ...options, strict })
  const paired = injected ? pairStrayDebugIds([dir]) : 0
  const { scripts, problems } = debugIdProblems(dir)
  if (problems.length > 0 || scripts === 0) {
    const message = scripts === 0
      ? `[sentry] no client script found under ${dir} to give a debug id`
      : `[sentry] ${problems.length} of ${scripts} client scripts or maps without their debug id:\n  ${problems.slice(0, 20).join('\n  ')}`
    if (strict) throw new Error(message)
    warn(message)
  }
  return { injected: injected && problems.length === 0 && scripts > 0, scripts, paired, missing: problems.length }
}

// The vue phase's injectClientDebugIds outcome, for build.mjs's report: beside
// the build identity, in the build's private directory.
export function clientInjectionPath(identityPath) {
  return join(dirname(identityPath), 'sentry-client-injection.json')
}

export function writeClientInjection(path, outcome) {
  writeFileSync(path, `${JSON.stringify(outcome)}\n`)
}

export function readClientInjection(path) {
  return existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : null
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
    for (const script of scriptsUnder(dir)) {
      const code = readFileSync(script, 'utf8')
      const ending = code.match(/\n\/\/# sourceMappingURL=([^\s]+)\n\/\/# debugId=([0-9a-f-]{36})\s*$/)
      if (!ending || existsSync(join(dirname(script), ending[1])) || !existsSync(`${script}.map`)) continue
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

/**
 * Once the build has exited: debug ids into the server scripts, then both sets
 * of maps up to Sentry. The client's ids are already in (injectClientDebugIds,
 * in the vue phase); nothing here writes under .output/public.
 */
export function finishSourceMaps(outputDir, options = {}) {
  const { env = process.env, log = console.log } = options
  const client = join(outputDir, 'public', '_nuxt')
  const server = join(outputDir, 'server')
  const strict = options.strict ?? injectionRequired(env)
  const serverInjected = injectDebugIds([server], { ...options, strict })
  if (serverInjected) pairStrayDebugIds([server])
  if (!sentryToken(env)) {
    log('[sentry] SENTRY_AUTH_TOKEN is not set: debug ids are in, source maps are not uploaded.')
    return { serverInjected, uploaded: false }
  }
  const outcome = {}
  const uploaded = uploadSourceMaps([client, server], { ...options, outcome })
  return {
    serverInjected,
    uploaded,
    ...(outcome.attempts > 1 ? { uploadAttempts: outcome.attempts } : {}),
    ...(outcome.error ? { uploadError: outcome.error } : {}),
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  finishSourceMaps(resolve(process.argv[2] ?? '.output'))
}
