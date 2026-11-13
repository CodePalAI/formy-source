import { readFileSync, existsSync, writeFileSync } from 'node:fs'
import { spawn, spawnSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const scriptPath = fileURLToPath(import.meta.url)
const scriptsDir = path.dirname(scriptPath)
const clientRoot = path.resolve(scriptsDir, '..')
const nuxtBin = path.join(clientRoot, 'node_modules/nuxt/bin/nuxt.mjs')
const resetGeneratedArtifactsBin = path.join(clientRoot, 'scripts/reset-stale-generated-artifacts.mjs')

const printOnly = process.argv.includes('--print-api-base')
const forwardedArgs = process.argv.slice(2).filter((arg) => arg !== '--print-api-base')
const hostDevDotenvPath = path.join(clientRoot, '.env.host-dev.local')

const explicitCandidates = [
  process.env.NUXT_PUBLIC_API_BASE,
  process.env.NUXT_PRIVATE_API_BASE,
  toLocalHttpBase(process.env.FORMY_API_PORT),
].filter(Boolean)

const fallbackCandidates = [
  ...buildPreferredLocalPortCandidates(),
  'http://localhost:8081',
  'http://127.0.0.1:8081',
  'http://localhost:8080',
  'http://127.0.0.1:8080',
]

const resolvedApiBase = await resolveExplicitApiBase(explicitCandidates)
  || await resolveApiBase(fallbackCandidates)

if (!resolvedApiBase) {
  console.error(
    '[host-dev] Could not resolve a working Formy API base. ' +
      'Set NUXT_PUBLIC_API_BASE and NUXT_PRIVATE_API_BASE to the published backend, ' +
      'for example http://localhost:8082.'
  )
  process.exit(1)
}

if (printOnly) {
  console.log(resolvedApiBase)
  process.exit(0)
}

const resolvedAppUrl = resolvePublicAppUrl(forwardedArgs)

const devEnv = {
  ...process.env,
  NODE_TLS_REJECT_UNAUTHORIZED: process.env.NODE_TLS_REJECT_UNAUTHORIZED || '0',
  NODE_OPTIONS: mergeNodeOptions(process.env.NODE_OPTIONS),
  NUXT_PUBLIC_API_BASE: resolvedApiBase,
  NUXT_PRIVATE_API_BASE: resolvedApiBase,
  ...(resolvedAppUrl ? { NUXT_PUBLIC_APP_URL: resolvedAppUrl } : {}),
}

runGeneratedArtifactsGuard(devEnv)
writeHostDevDotenv(hostDevDotenvPath, {
  NUXT_PUBLIC_API_BASE: resolvedApiBase,
  NUXT_PRIVATE_API_BASE: resolvedApiBase,
  ...(resolvedAppUrl ? { NUXT_PUBLIC_APP_URL: resolvedAppUrl } : {}),
})

const childArgs = [nuxtBin, 'dev', '--dotenv', path.basename(hostDevDotenvPath), ...forwardedArgs]

// nuxi/nitro can crash mid-restart with `read ECONNRESET` (in-flight HMR
// sockets torn down during a `nuxt.config.ts`-triggered restart) and exit
// the process. We auto-respawn so the local dev port stays up across these
// transient teardowns. Manual stops (Ctrl-C / SIGTERM) are honored — we only
// retry on unexpected non-zero exits, with a short backoff and a small cap
// to avoid pathological respawn loops.
const RESTART_BACKOFF_MS = 750
const RESTART_MAX_BURST = 5
const RESTART_BURST_WINDOW_MS = 30_000

let stopping = false
let respawnTimer = null
let recentRestarts = []
let child = null

const stopChild = (signal) => {
  stopping = true
  if (respawnTimer != null) {
    clearTimeout(respawnTimer)
    respawnTimer = null
  }
  if (child && !child.killed) {
    try { child.kill(signal || 'SIGTERM') } catch { /* noop */ }
  }
}

for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  process.on(sig, () => {
    stopChild(sig)
  })
}

const spawnChild = () => {
  child = spawn(process.execPath, childArgs, {
    cwd: clientRoot,
    stdio: 'inherit',
    env: devEnv,
  })

  child.on('error', (error) => {
    console.error('[host-dev] Failed to start Nuxt dev server:', error)
    if (!stopping) process.exit(1)
  })

  child.on('exit', (code, signal) => {
    if (stopping) {
      if (signal) {
        process.kill(process.pid, signal)
        return
      }
      process.exit(code ?? 0)
      return
    }

    if (signal) {
      // Forward fatal external signals (e.g. user-issued SIGTERM)
      process.kill(process.pid, signal)
      return
    }

    if ((code ?? 0) === 0) {
      process.exit(0)
      return
    }

    const now = Date.now()
    recentRestarts = recentRestarts.filter((t) => now - t < RESTART_BURST_WINDOW_MS)
    recentRestarts.push(now)
    if (recentRestarts.length > RESTART_MAX_BURST) {
      console.error(
        `[host-dev] Nuxt dev server exited with code ${code} more than ${RESTART_MAX_BURST} times in ` +
          `${RESTART_BURST_WINDOW_MS / 1000}s — giving up. Investigate the upstream error and rerun.`
      )
      process.exit(code)
      return
    }

    console.warn(
      `[host-dev] Nuxt dev server exited with code ${code} — respawning in ${RESTART_BACKOFF_MS}ms ` +
        '(transient ECONNRESET / restart crash).'
    )
    respawnTimer = setTimeout(() => {
      respawnTimer = null
      spawnChild()
    }, RESTART_BACKOFF_MS)
  })
}

console.log(`[host-dev] Using Formy API base ${resolvedApiBase}`)
spawnChild()

function toLocalHttpBase(portValue) {
  if (!portValue) {
    return null
  }

  return `http://localhost:${portValue}`
}

function resolvePublicAppUrl(args) {
  const explicitAppUrl = normalizeAbsoluteBase(process.env.NUXT_PUBLIC_APP_URL)

  if (explicitAppUrl) {
    return explicitAppUrl
  }

  const host = normalizePublicHost(
    readCliOption(args, ['--host', '-h']) || process.env.NUXT_HOST || 'localhost'
  )
  const port = readCliOption(args, ['--port', '-p']) || process.env.NUXT_PORT || '3000'

  if (!host) {
    return null
  }

  return `http://${host}:${port}`
}

function readCliOption(args, optionNames) {
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index]

    if (optionNames.includes(arg)) {
      return args[index + 1] || null
    }

    const matchedOption = optionNames.find((optionName) => arg.startsWith(`${optionName}=`))

    if (matchedOption) {
      return arg.slice(matchedOption.length + 1) || null
    }
  }

  return null
}

function normalizePublicHost(host) {
  if (!host) {
    return null
  }

  const normalizedHost = host.trim()

  if (!normalizedHost) {
    return null
  }

  if (['0.0.0.0', '::', '[::]'].includes(normalizedHost)) {
    return 'localhost'
  }

  return normalizedHost
}

function writeHostDevDotenv(dotenvPath, overrides) {
  const sourceDotenvPath = path.join(clientRoot, '.env')
  const sourceLines = existsSync(sourceDotenvPath)
    ? readFileSync(sourceDotenvPath, 'utf8').split(/\r?\n/)
    : []
  const pendingOverrides = new Map(
    Object.entries(overrides).filter(([, value]) => typeof value === 'string' && value.length > 0)
  )
  const outputLines = []

  for (const line of sourceLines) {
    const keyMatch = line.match(/^([A-Za-z_][A-Za-z0-9_]*)=/)

    if (!keyMatch) {
      outputLines.push(line)
      continue
    }

    const key = keyMatch[1]

    if (pendingOverrides.has(key)) {
      outputLines.push(`${key}=${pendingOverrides.get(key)}`)
      pendingOverrides.delete(key)
      continue
    }

    outputLines.push(line)
  }

  if (outputLines.length > 0 && outputLines[outputLines.length - 1] !== '') {
    outputLines.push('')
  }

  for (const [key, value] of pendingOverrides) {
    outputLines.push(`${key}=${value}`)
  }

  outputLines.push('')
  writeFileSync(dotenvPath, outputLines.join('\n'))
}

function mergeNodeOptions(existingOptions = '') {
  const localStorageOption = '--localstorage-file=.nuxt/localstorage'
  // During Nuxt's `nuxt.config.ts` hot-restart cycle, in-flight HMR/HTTP
  // sockets are torn down and surface as `read ECONNRESET` unhandled
  // rejections. Node 15+ defaults to `--unhandled-rejections=throw`, which
  // kills the dev process and silently drops the port. Demoting these to a
  // warning keeps the dev server alive across restarts. Dev-only — production
  // builds don't run through this wrapper.
  const unhandledRejectionsOption = '--unhandled-rejections=warn'

  let merged = existingOptions || ''

  if (!merged.includes('--localstorage-file=')) {
    merged = `${merged} ${localStorageOption}`.trim()
  }

  if (!merged.includes('--unhandled-rejections=')) {
    merged = `${merged} ${unhandledRejectionsOption}`.trim()
  }

  return merged
}

function runGeneratedArtifactsGuard(env) {
  const result = spawnSync(
    process.execPath,
    [resetGeneratedArtifactsBin],
    {
      cwd: clientRoot,
      stdio: 'inherit',
      env,
    }
  )

  if (result.error) {
    console.error('[host-dev] Failed to run generated-artifact guard:', result.error)
    process.exit(1)
  }

  if ((result.status ?? 0) !== 0) {
    process.exit(result.status ?? 1)
  }
}

async function resolveExplicitApiBase(candidates) {
  const seen = new Set()
  const trustExplicitApiBase = process.env.FORMY_TRUST_API_BASE === 'true'

  for (const candidate of candidates) {
    const normalizedCandidate = normalizeAbsoluteBase(candidate)

    if (!normalizedCandidate || seen.has(normalizedCandidate)) {
      continue
    }

    seen.add(normalizedCandidate)

    if (isKnownBadLocalBase(normalizedCandidate)) {
      console.warn(`[host-dev] Ignoring known-bad local API base ${normalizedCandidate}`)
      continue
    }

    if (trustExplicitApiBase || !isLocalCandidate(normalizedCandidate)) {
      return normalizedCandidate
    }

    if (await isReachableApiBase(normalizedCandidate)) {
      return normalizedCandidate
    }

    console.warn(`[host-dev] Ignoring unreachable local API base ${normalizedCandidate}`)
  }

  return null
}

async function resolveApiBase(candidates) {
  const seen = new Set()

  for (const candidate of candidates) {
    const normalizedCandidate = normalizeAbsoluteBase(candidate)

    if (!normalizedCandidate || seen.has(normalizedCandidate)) {
      continue
    }

    seen.add(normalizedCandidate)

    if (isKnownBadLocalBase(normalizedCandidate)) {
      continue
    }

    if (await isReachableApiBase(normalizedCandidate)) {
      return normalizedCandidate
    }
  }

  return null
}

function normalizeAbsoluteBase(candidate) {
  if (!candidate) {
    return null
  }

  try {
    const url = new URL(candidate)

    if (!['http:', 'https:'].includes(url.protocol)) {
      return null
    }

    const pathname = url.pathname === '/' ? '' : url.pathname.replace(/\/$/, '')

    return `${url.origin}${pathname}`
  }
  catch {
    return null
  }
}

function isKnownBadLocalBase(candidate) {
  const url = new URL(candidate)

  if (url.hostname === 'ingress') {
    return true
  }

  return ['localhost', '127.0.0.1'].includes(url.hostname) && url.port === '8080'
}

function isLocalCandidate(candidate) {
  const url = new URL(candidate)

  return ['localhost', '127.0.0.1', 'ingress'].includes(url.hostname)
}

function buildPreferredLocalPortCandidates() {
  const candidates = []

  for (let port = 8082; port <= 8092; port += 1) {
    candidates.push(`http://localhost:${port}`)
    candidates.push(`http://127.0.0.1:${port}`)
  }

  return candidates
}

async function isReachableApiBase(candidate) {
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 1500)

  try {
    const response = await fetch(withPath(candidate, 'content/feature-flags'), {
      headers: {
        accept: 'application/json',
      },
      signal: controller.signal,
    })

    if (!response.ok) {
      return false
    }

    const contentType = response.headers.get('content-type') || ''

    if (!contentType.includes('application/json')) {
      return false
    }

    const payload = await response.json()

    return Boolean(payload && typeof payload === 'object' && 'self_hosted' in payload)
  }
  catch {
    return false
  }
  finally {
    clearTimeout(timeout)
  }
}

function withPath(base, relativePath) {
  return `${base.replace(/\/$/, '')}/${relativePath.replace(/^\//, '')}`
}