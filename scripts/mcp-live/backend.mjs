import { createHash, randomBytes } from 'node:crypto'
import { access, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  assertRuntime, closeServer, createRuntime, LiveFailure, localCertificate, privateJson,
  privateRequest, processEnvironment, removeRuntime, requireLive, reservePort, rsaPair,
  runPrivate, scanPrivateFiles, sleep, startPrivate, startProxy, stopOwned, terminatePrivateProcesses,
} from './support.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')

/**
 * All returned credentials are private, synthetic and memory-only. The caller must close in finally.
 * No client build, browser, mock HTTP handler or fake authentication is started by this function.
 * @param {{qualifiedWiringSha: string, actorNames: string[], cataloguePageSize?: number, onPhase?: (phase: string) => void}} options
 */
export async function startOwnedBackend({ qualifiedWiringSha, actorNames, cataloguePageSize = 15, onPhase = () => {} }) {
  requireLive(process.env.FORMY_MCP_LIVE_E2E === '1', 'live-qualification-opt-in-required')
  requireLive(process.versions.node.split('.')[0] === '22', 'node-twenty-two-required')
  requireLive(process.cwd() === root, 'run-from-owned-worktree-root')
  requireLive(typeof qualifiedWiringSha === 'string' && /^[a-f0-9]{40}$/.test(qualifiedWiringSha)
    && qualifiedWiringSha.length === 40, 'qualified-wiring-sha-required')
  requireLive(Array.isArray(actorNames) && actorNames.length >= 2 && actorNames.length <= 20
    && new Set(actorNames).size === actorNames.length
    && actorNames.every(name => typeof name === 'string' && name.match(/^[a-z][a-z0-9-]{2,30}$/)?.[0] === name), 'invalid-synthetic-actor-names')
  requireLive(Number.isSafeInteger(cataloguePageSize) && cataloguePageSize >= 1 && cataloguePageSize <= 50, 'invalid-catalogue-page-size')
  await runPrivate('git', ['merge-base', '--is-ancestor', qualifiedWiringSha, 'HEAD'], { cwd: root, timeout: 10000 }, 'qualified-wiring-not-integrated')
  await access(join(root, 'api/vendor/autoload.php'))

  const php = process.env.MCP_LIVE_PHP || '/opt/homebrew/opt/php@8.3/bin/php'
  const fixture = join(root, 'api/tests/Mcp/Fixtures/live-browser.php')
  const services = []
  let runtime
  let proxy
  let closing
  let shutdown = false
  let privateValues = []
  const interrupted = () => { shutdown = true; terminatePrivateProcesses() }
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, interrupted)

  function healthy() {
    requireLive(!shutdown && !closing, 'qualification-interrupted')
    requireLive(services.every(service => !service.state.finished && !service.state.failed), 'owned-service-exited')
    requireLive(!proxy?.server.liveFailure, 'loopback-listener-failed')
  }

  async function waitFor(check, code, milliseconds = 30000) {
    const deadline = Date.now() + milliseconds
    while (Date.now() < deadline) {
      healthy()
      if (await check()) return
      await sleep(200)
    }
    throw new LiveFailure(code)
  }

  function close() {
    closing ||= (async () => {
      let failed = false
      for (const service of services.toReversed()) {
        try { await stopOwned(service.state, service.signal) } catch { failed = true }
      }
      if (proxy) await closeServer(proxy.server).catch(() => { failed = true })
      if (runtime && !failed) {
        try { await assertRuntime(runtime); await removeRuntime(runtime) } catch { failed = true }
      }
      privateValues = []
      for (const signal of ['SIGINT', 'SIGTERM']) process.off(signal, interrupted)
      requireLive(!failed, 'owned-backend-cleanup-failed')
    })()
    return closing
  }

  try {
    const sourceCommit = (await runPrivate('git', ['rev-parse', 'HEAD'], { cwd: root, capture: true, timeout: 10000 }, 'source-commit-unavailable')).toString().trim()
    runtime = await createRuntime(root)
    const base = processEnvironment({
      TMPDIR: join(runtime.path, 'tmp'),
      PATH: `${dirname(process.execPath)}:${dirname(php)}:${process.env.PATH || ''}`,
    })
    onPhase('owned-postgres')
    const dbPassword = randomBytes(32).toString('hex')
    privateValues.push(dbPassword)
    await runPrivate('initdb', [
      '-D', join(runtime.path, 'data'), '--username=mcp_tests', '--pwfile=/dev/fd/3',
      '--auth-host=scram-sha-256', '--auth-local=scram-sha-256', '--encoding=UTF8', '--locale=C', '--no-instructions',
    ], { cwd: root, env: base, extraInput: `${dbPassword}\n`, timeout: 60000 }, 'owned-initdb-failed')
    healthy()
    const pgPort = await reservePort()
    const pg = startPrivate('postgres', [
      '-D', join(runtime.path, 'data'), '-h', '127.0.0.1', '-p', String(pgPort), '-k', '',
      '-c', 'shared_buffers=16MB', '-c', 'max_connections=20', '-c', 'timezone=UTC',
      '-c', 'logging_collector=off', '-c', 'log_statement=none',
      '-c', 'log_min_error_statement=panic', '-c', 'log_error_verbosity=terse',
      '-c', 'log_min_messages=panic', '-c', 'log_connections=off', '-c', 'log_disconnections=off',
    ], { cwd: root, env: base })
    services.push({ name: 'postgres', state: pg, signal: 'SIGINT' })
    await waitFor(async () => {
      const ready = startPrivate('pg_isready', ['-h', '127.0.0.1', '-p', String(pgPort), '-U', 'mcp_tests', '-d', 'postgres'], { env: base, timeout: 2000 })
      await ready.done
      return !ready.failed && ready.code === 0
    }, 'owned-postgres-unresponsive')

    const tls = await localCertificate(base)
    const signing = rsaPair()
    const targets = { api: null, client: null }
    proxy = await startProxy(tls, targets)
    const origin = proxy.origin
    const appKey = `base64:${randomBytes(32).toString('base64')}`
    const jwtSecret = randomBytes(64).toString('hex')
    const encryptionKey = randomBytes(32).toString('hex')
    const cursorKey = `base64:${randomBytes(32).toString('base64')}`
    const frontSecret = randomBytes(32).toString('hex')
    privateValues.push(tls.key, signing.privateKey, appKey, jwtSecret, encryptionKey, cursorKey, frontSecret)
    const env = {
      ...base,
      APP_ENV: 'local', APP_BASE_PATH: join(root, 'api'), APP_NAME: 'Formy live MCP qualification',
      APP_KEY: appKey, APP_DEBUG: 'false', APP_URL: origin, FRONT_URL: origin, FRONT_API_SECRET: frontSecret,
      DB_CONNECTION: 'pgsql', DB_HOST: '127.0.0.1', DB_PORT: String(pgPort),
      DB_DATABASE: `formy_mcp_test_${runtime.id}`, DB_USERNAME: 'mcp_tests', DB_PASSWORD: dbPassword,
      DB_USERNAME_READONLY: 'mcp_tests', DB_PASSWORD_READONLY: dbPassword, DATABASE_URL: '', DB_URL: '',
      LOG_CHANNEL: '"null"', LOG_LEVEL: 'emergency', CACHE_STORE: 'file',
      SESSION_DRIVER: 'array', QUEUE_CONNECTION: 'database', MAIL_MAILER: 'array',
      SENTRY_LARAVEL_DSN: '', SENTRY_DSN: '', FILESYSTEM_DISK: 'local', PRICING_ENABLED: 'true',
      BCRYPT_ROUNDS: '4', JWT_SECRET: jwtSecret, JWT_SKIP_IP_UA_VALIDATION: 'false',
      FORMY_ACTOR_PROVIDER: 'auth', VIEW_COMPILED_PATH: join(runtime.path, 'storage/framework/views'),
      MCP_LIVE_RUNTIME: runtime.path, MCP_LIVE_RUN: runtime.id, MCP_LIVE_CATALOGUE_PAGE_SIZE: String(cataloguePageSize),
      FORMY_MCP_ENABLED: 'true', FORMY_MCP_OAUTH_ENABLED: 'true', FORMY_MCP_OAUTH_ISSUANCE_ENABLED: 'true',
      FORMY_MCP_ISSUER: origin, FORMY_MCP_RESOURCE_URL: `${origin}/mcp`,
      FORMY_MCP_CONSENT_URL: `${origin}/settings/mcp/consent`,
      FORMY_MCP_PRIVATE_KEY: signing.privateKey, FORMY_MCP_PUBLIC_KEY: signing.publicKey,
      FORMY_MCP_ENCRYPTION_KEY: encryptionKey, FORMY_MCP_CURSOR_KEY: cursorKey,
      FORMY_MCP_ALLOWED_ORIGINS: JSON.stringify([origin]),
    }
    for (const cache of ['CONFIG', 'EVENTS', 'PACKAGES', 'SERVICES', 'ROUTES']) {
      env[`APP_${cache}_CACHE`] = join(runtime.path, `${cache.toLowerCase()}.php`)
    }
    for (const category of ['AUTH', 'FORM', 'SUBMISSION', 'INTEGRATION', 'BILLING', 'WORKSPACE', 'NAVIGATION', 'SECURITY', 'SYSTEM']) {
      env[`AUDIT_${category}`] = 'false'
    }
    function command(args, code, input) {
      healthy()
      return runPrivate(php, ['-d', 'memory_limit=512M', '-d', 'display_errors=0', fixture, ...args], {
        cwd: join(root, 'api'), env, input, capture: true, timeout: 180000,
      }, code)
    }
    const database = privateJson(await command(['database'], 'owned-database-initialization-failed'))
    requireLive(typeof database.oid === 'string' && /^\d+$/.test(database.oid), 'owned-database-identity-missing')
    env.MCP_LIVE_PG_OID = database.oid
    onPhase('real-migrations')
    requireLive(privateJson(await command(['migrate'], 'real-migrations-failed')).migrated === true, 'real-migrations-incomplete')
    const passwords = Object.fromEntries(actorNames.map(name => [name, `Pw-${randomBytes(32).toString('base64url')}`]))
    privateValues.push(...Object.values(passwords))
    const sentinel = randomBytes(32).toString('hex')
    const seeded = privateJson(await command(['seed'], 'synthetic-seeding-failed', JSON.stringify({ actors: passwords, sentinel })))
    requireLive(Object.keys(seeded.actors).length === actorNames.length
      && actorNames.every(name => Object.hasOwn(seeded.actors, name)), 'synthetic-actors-mismatch')
    for (const [name, actor] of Object.entries(seeded.actors)) {
      actor.password = passwords[name]
      privateValues.push(actor.totp.secret)
    }
    onPhase('real-http-services')
    targets.api = await reservePort()
    const api = startPrivate(php, [
      '-d', 'memory_limit=512M', '-d', 'display_errors=0', '-d', 'log_errors=0',
      '-S', `127.0.0.1:${targets.api}`, '-t', join(root, 'api/public'), fixture,
    ], { cwd: join(root, 'api'), env })
    services.push({ name: 'api', state: api })
    await waitFor(async () => {
      try {
        const response = await privateRequest(origin, '/api/content/feature-flags', { ca: tls.cert, timeout: 2000 })
        return response.status === 200 && response.headers['x-formy-mcp-live-run'] === runtime.id
      } catch (error) {
        if (!(error instanceof LiveFailure)) throw error
        return false
      }
    }, 'real-api-unresponsive')
    const publicCa = join(runtime.path, 'test-ca.pem')
    await writeFile(publicCa, tls.cert, { flag: 'wx', mode: 0o600 })
    let frontendStarted = false
    return {
      origin, ca: tls.cert.toString(), runtimePath: runtime.path, ...seeded, sentinel,
      metadata: {
        wiring_commit: qualifiedWiringSha, source_commit: sourceCommit, node: process.versions.node,
        postgres: database.server_version, catalogue_page_size: cataloguePageSize,
        tls_fingerprint: createHash('sha256').update(tls.cert).digest('hex'),
      },
      healthy,
      scanPrivateFiles: () => {
        healthy()
        return scanPrivateFiles(join(runtime.path, 'storage'), privateValues)
      },
      startFrontend: async ({ reuseBuild = false } = {}) => {
        healthy()
        requireLive(!frontendStarted, 'frontend-already-started')
        frontendStarted = true
        const { startOwnedFrontend } = await import('./frontend.mjs')
        await startOwnedFrontend({
          root, base, origin, ca: tls.cert, publicCa, frontSecret, targets, services,
          privateValues, healthy, waitFor, onPhase, reuseBuild,
        })
      },
      close,
    }
  } catch (error) {
    await close()
    throw error instanceof LiveFailure ? error : new LiveFailure('owned-backend-start-failed')
  }
}
