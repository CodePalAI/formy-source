import { spawn, spawnSync } from 'node:child_process'
import { createHash, randomBytes, X509Certificate } from 'node:crypto'
import { constants, lstatSync } from 'node:fs'
import { access, lstat, mkdir, open, readFile, readdir, readlink, realpath, rm, statfs, writeFile } from 'node:fs/promises'
import https from 'node:https'
import net from 'node:net'
import { userInfo } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { performance } from 'node:perf_hooks'
import { fileURLToPath } from 'node:url'
import { isDeepStrictEqual } from 'node:util'
import {
  assertRuntime, closeServer, createRuntime, listenLoopback, LiveFailure, privateJson,
  processEnvironment, removeRuntime, requireLive, reservePort, rsaPair, scanPrivateFiles, sleep,
} from '../mcp-live/support.mjs'
import { createPinnedHttp } from '../mcp-consumer/support.mjs'
import * as nativeFrontend from './frontend.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const minimumWiring = '47ab8f96d66bae0d8620d6c8f25e60581131970e'
const cache = join(root, '.e2e/mcp-native-tools/nginx-1.31.6-974ed5298a5e')
const php = '/opt/homebrew/opt/php@8.3/bin/php'
const fpm = '/opt/homebrew/opt/php@8.3/sbin/php-fpm'
const pg = '/opt/homebrew/opt/postgresql@16/bin'
const openssl = '/opt/homebrew/Cellar/openssl@3/3.6.3/bin/openssl'
const fixture = join(root, 'api/tests/Mcp/Fixtures/native-ingress.php')
const framingFile = 'native-upstream-framing.json'
const framingFileBytes = 2048
const framingBodyHash = '3dae99669e0d074746df8bc1210bea63a7a919c9e90a9541c6c63158ac9e4b07'
const modules = Object.freeze(['draft_authoring', 'form_lifecycle', 'submission_exports'])
const browserModules = Object.freeze([...modules, 'cancellation'])
const browserIngress = '361530f15ca7e40364ea2324fc8e7950a093a6c9'
const frontendPaths = Object.freeze(['client/.nuxt', 'client/.output', 'client/data/seo/lastmod.generated.json', 'client/dist'])
const frontendRuntimePaths = Object.freeze(['frontend', 'frontend-outputs', 'frontend-generated'])
const limits = Object.freeze({
  startupMs: 180000, workerMs: 90000, caseMs: 900000, captureBytes: 1048576,
  treeBytes: 268435456, freeBytes: 2147483648, treeEntries: 12000,
  nginxWorkers: 1, fpmChildren: 2, postgresConnections: 20,
})
const browserLimits = Object.freeze({ buildMs: 600000, cleanupMs: 90000, transitionMs: 1000 })
const ingressProfiles = Object.freeze({
  '5da532ae52f7a807967099b3f26aeec16576ce57': Object.freeze({
    name: 'original-source', hash: '278a89c1435cbafa2b5225d01926c6e763f57373d9d06e31d2da70cd623d4f20',
  }),
  '57bf0176550f77d8cf97db8e1c8f267dac60d626': Object.freeze({
    name: 'corrected-source', hash: 'fb1b265045e7ca75b0a2ea312965d5bf3c76d052d15599d3a700a137dada8e6e',
  }),
  '361530f15ca7e40364ea2324fc8e7950a093a6c9': Object.freeze({
    name: 'buffered-transfer-source', hash: '7a54d23dbc2915decfa7fe82a381d00484cb233bd4d509709f5af0baebc5072e',
  }),
})
const toolHashes = Object.freeze({
  'sbin/nginx': '5f6fd3ccbeb9528ed17f1ba06927aaa39637bb211382d301dba520c484fc6ea2',
  'provenance.json': '4aa99efee5bd42ffa64651f02d7d6afbdc20064321ed3d2c182edc23e585fd02',
  'conf/fastcgi_params': 'f37852d0113de30fa6bfc3d9b180ef99383c06739530dd482a8538503afd5a58',
})
const libraryHashes = Object.freeze({
  '/opt/homebrew/opt/openssl@3/lib/libssl.3.dylib': 'ffd8ac6981000def0928367924b6cb1e7a98712efbc06e2a2f3f750138bd89ca',
  '/opt/homebrew/opt/openssl@3/lib/libcrypto.3.dylib': 'a12805a18cd5e4f733fa8727b91afa08b587f9da5a760517cd79cb508a3a3f71',
  '/opt/homebrew/opt/pcre2/lib/libpcre2-8.0.dylib': 'fc0491cc252c2938b6c37d1b6b4d7bfedffb9edb2519c47cef577637eddb73d5',
})
const hash = bytes => createHash('sha256').update(bytes).digest('hex')
const sha = value => typeof value === 'string' && /^[a-f0-9]{40}$/.test(value) && value.length === 40
const uuid = value => typeof value === 'string' && /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(value)
  && value.length === 36
const integerId = value => Number.isSafeInteger(value) && value > 0

function options(input) {
  requireLive(input !== null && typeof input === 'object' && !Array.isArray(input)
    && [Object.prototype, null].includes(Object.getPrototypeOf(input)), 'native-options-required')
  requireLive(Reflect.ownKeys(input).every(key => typeof key === 'string'
    && ['qualifiedWiringSha', 'ingressSourceSha', 'actorNames', 'cataloguePageSize', 'onPhase', 'frontendProfile', 'timingMode'].includes(key)
    && Object.getOwnPropertyDescriptor(input, key).get === undefined), 'unsupported-native-option')
  const {
    qualifiedWiringSha, ingressSourceSha, actorNames = ['primary', 'secondary'],
    cataloguePageSize = 2, onPhase = () => {}, frontendProfile = 'none', timingMode = 'source-default', ...extra
  } = input
  requireLive(Reflect.ownKeys(extra).length === 0, 'unsupported-native-option')
  requireLive(sha(qualifiedWiringSha) && sha(ingressSourceSha) && Object.hasOwn(ingressProfiles, ingressSourceSha),
    'native-source-identity-required')
  requireLive(Array.isArray(actorNames) && actorNames.length === 2
    && Reflect.ownKeys(actorNames).every(key => ['0', '1', 'length'].includes(key))
    && actorNames[0] === 'primary' && actorNames[1] === 'secondary', 'native-actor-selection-invalid')
  requireLive(Number.isSafeInteger(cataloguePageSize) && cataloguePageSize >= 1 && cataloguePageSize <= 50,
    'invalid-catalogue-page-size')
  requireLive(typeof onPhase === 'function' && Object.prototype.toString.call(onPhase) === '[object Function]',
    'native-phase-callback-invalid')
  composition(frontendProfile, timingMode)
  requireLive(frontendProfile !== 'approval-browser' || ingressSourceSha === browserIngress, 'native-browser-ingress-required')
  return {
    qualifiedWiringSha, ingressSourceSha, actorNames: ['primary', 'secondary'], cataloguePageSize,
    onPhase, frontendProfile, timingMode,
  }
}

function composition(frontendProfile, timingMode) {
  requireLive(['none', 'approval-browser'].includes(frontendProfile)
    && ['source-default', 'short-session'].includes(timingMode)
    && (timingMode !== 'short-session' || frontendProfile === 'approval-browser'), 'native-composition-invalid')
  return frontendProfile === 'approval-browser' ? browserModules : modules
}

function startupClock(frontendProfile, startedAt = performance.now()) {
  composition(frontendProfile, 'source-default')
  const browser = frontendProfile === 'approval-browser'
  let buildStart, buildEnd, ingress = false, complete = false
  const until = () => buildStart === undefined ? startedAt + limits.startupMs
    : buildEnd === undefined ? buildStart + browserLimits.buildMs
      : startedAt + limits.startupMs + buildEnd - buildStart
  return Object.freeze({
    deadline: until,
    phase(name, now = performance.now()) {
      requireLive(browser && !complete && Number.isFinite(now) && now >= startedAt && now < until(),
        'native-startup-time-budget')
      if (name === 'frontend-build') {
        requireLive(buildStart === undefined, 'native-frontend-phase-invalid')
        buildStart = now
      } else if (name === 'frontend-nitro') {
        requireLive(buildStart !== undefined && buildEnd === undefined && now >= buildStart,
          'native-frontend-phase-invalid')
        buildEnd = now
      } else {
        requireLive(name === 'frontend-ingress' && buildEnd !== undefined && !ingress && now >= buildEnd,
          'native-frontend-phase-invalid')
        ingress = true
      }
    },
    finish(now = performance.now()) {
      requireLive(!complete && now >= startedAt && now < until() && (!browser || ingress), 'native-startup-time-budget')
      complete = true
      return browser ? buildEnd + limits.caseMs - browserLimits.cleanupMs : now + limits.caseMs
    },
    cleanupDeadline(now = performance.now()) {
      return Math.min(now + browserLimits.cleanupMs, buildEnd === undefined ? Infinity : buildEnd + limits.caseMs)
    },
  })
}

function frontendContract() {
  requireLive(['startOwnedNativeFrontend', 'closeOwnedNativeFrontend', 'stopOwnedNativeFrontend',
    'retainedNativeFrontendCleanupUntil', 'getFrontendOutputRevision', 'inspectFrontendOutputs', 'scanFrontendOutputs']
    .every(name => typeof nativeFrontend[name] === 'function'),
  'native-frontend-composition-unavailable')
}

function frontendEpoch(value) {
  requireLive(frozenFields(value, ['revision', 'transitioning'])
    && Number.isSafeInteger(value.revision) && value.revision >= 0 && typeof value.transitioning === 'boolean',
  'native-frontend-epoch-invalid')
  return value
}

function frozenFields(value, fields) {
  return value !== null && typeof value === 'object' && !Array.isArray(value) && Object.isFrozen(value)
    && Object.getPrototypeOf(value) === Object.prototype && Reflect.ownKeys(value).length === fields.length
    && Reflect.ownKeys(value).every(key => fields.includes(key)
      && Object.hasOwn(Object.getOwnPropertyDescriptor(value, key), 'value'))
}

function frontendAlias(value, path, runtimePath) {
  const outside = path === 'client/dist'
  requireLive(frozenFields(value, ['path', 'device', 'inode', 'uid', 'nlink', 'target', 'bytes', ...(outside ? ['owned'] : [])])
    && value.path === path && Number.isSafeInteger(value.device) && value.device >= 0
    && integerId(value.inode) && value.uid === process.getuid() && value.nlink === 1
    && typeof value.target === 'string' && value.target.length <= 4096
    && Number.isSafeInteger(value.bytes) && value.bytes === Buffer.byteLength(value.target)
    && (!outside || typeof value.owned === 'boolean')
    && (!outside || !value.owned || typeof runtimePath === 'string'), 'native-frontend-inventory-invalid')
  const targets = outside && value.owned
    ? [join(runtimePath, 'frontend-generated/output/public')]
    : ['.output/public', join(root, 'client/.output/public')]
  requireLive(targets.includes(value.target), 'native-frontend-inventory-invalid')
}

function frontendRuntime(value, runtimePath) {
  if (value === null) return
  requireLive(frozenFields(value, ['id', 'generated_parent', 'dist_backup'])
    && typeof value.id === 'string' && /^[a-f0-9]{20}$/.test(value.id) && value.id.length === 20
    && runtimePath === join(root, '.e2e/mcp-live', value.id), 'native-frontend-inventory-invalid')
  const parent = value.generated_parent
  if (parent !== null) requireLive(frozenFields(parent, ['path', 'device', 'inode', 'uid', 'mode'])
    && parent.path === 'frontend-generated' && Number.isSafeInteger(parent.device) && parent.device >= 0
    && integerId(parent.inode) && parent.uid === process.getuid() && parent.mode === 0o700,
  'native-frontend-inventory-invalid')
  if (value.dist_backup !== null) frontendAlias(value.dist_backup, 'frontend-outputs/3', runtimePath)
}

function frontendInventory(value, runtimePath) {
  requireLive(frozenFields(value, ['schema_version', 'bytes', 'entries', 'outputs', 'revision', 'transitioning', 'dist_alias', 'runtime'])
    && value.schema_version === 2
    && value.transitioning === false && Number.isSafeInteger(value.revision) && value.revision >= 0
    && Number.isSafeInteger(value.bytes) && value.bytes >= 0
    && Number.isSafeInteger(value.entries) && value.entries >= 0
    && Array.isArray(value.outputs) && Object.isFrozen(value.outputs) && value.outputs.length === 4
    && Object.getPrototypeOf(value.outputs) === Array.prototype && Reflect.ownKeys(value.outputs).length === 5
    && Reflect.ownKeys(value.outputs).every(key => ['0', '1', '2', '3', 'length'].includes(key)
      && Object.hasOwn(Object.getOwnPropertyDescriptor(value.outputs, key), 'value')),
  'native-frontend-inventory-invalid')
  frontendRuntime(value.runtime, runtimePath)
  if (value.dist_alias !== null) {
    frontendAlias(value.dist_alias, 'client/dist', runtimePath)
    requireLive(value.dist_alias.owned !== true || value.runtime?.generated_parent !== null
      && value.runtime?.generated_parent !== undefined, 'native-frontend-inventory-invalid')
  }
  let bytes = 0, entries = 0
  for (const [index, output] of value.outputs.entries()) {
    requireLive(frozenFields(output, ['bytes', 'entries', 'path', 'present'])
      && output.path === frontendPaths[index] && typeof output.present === 'boolean'
      && Number.isSafeInteger(output.bytes) && output.bytes >= 0
      && Number.isSafeInteger(output.entries) && output.entries >= 0
      && (output.present ? output.entries > 0 : output.entries === 0 && output.bytes === 0),
    'native-frontend-inventory-invalid')
    bytes += output.bytes
    entries += output.entries
  }
  const alias = value.outputs[3]
  requireLive(bytes === value.bytes && entries === value.entries
    && alias.present === (value.dist_alias !== null)
    && alias.entries === (value.dist_alias === null ? 0 : 1)
    && alias.bytes === (value.dist_alias?.bytes ?? 0), 'native-frontend-inventory-invalid')
  return value
}

function combinedBudget(runtime, outputs) {
  requireLive(Number.isSafeInteger(runtime.bytes) && runtime.bytes >= 0
    && Number.isSafeInteger(runtime.entries) && runtime.entries >= 0, 'native-runtime-inventory-invalid')
  const bytes = runtime.bytes + outputs.bytes
  const entries = runtime.entries + outputs.entries
  requireLive(bytes <= limits.treeBytes, 'native-runtime-size-exceeded')
  requireLive(entries <= limits.treeEntries, 'native-runtime-entry-invalid')
  return Object.freeze({ bytes, entries })
}

async function composedBudget(runtimePath, privateValues = null) {
  const until = performance.now() + browserLimits.transitionMs
  while (performance.now() < until) {
    const before = frontendEpoch(nativeFrontend.getFrontendOutputRevision())
    if (before.transitioning) { await sleep(10); continue }
    let runtime, outputs, previous
    try {
      previous = frontendInventory(await nativeFrontend.inspectFrontendOutputs(), runtimePath)
      combinedBudget({ bytes: 0, entries: 0 }, previous)
      requireLive(previous.revision >= before.revision, 'native-frontend-epoch-invalid')
      if (previous.revision !== before.revision) { await sleep(10); continue }
      runtime = await runtimeCensus(runtimePath, true, previous.runtime, privateValues)
      outputs = frontendInventory(await nativeFrontend.inspectFrontendOutputs(), runtimePath)
      combinedBudget({ bytes: 0, entries: 0 }, outputs)
    } catch (error) {
      const transition = error instanceof nativeFrontend.NativeHarnessFailure && error.code === 'frontend-output-transition'
      const moved = error instanceof LiveFailure && error.message === 'native-runtime-snapshot-changed'
      if (!transition && !moved) throw error
      const after = frontendEpoch(nativeFrontend.getFrontendOutputRevision())
      requireLive(after.revision >= before.revision, 'native-frontend-epoch-invalid')
      if (before.revision === after.revision && !after.transitioning) throw error
      await sleep(10)
      continue
    }
    const after = frontendEpoch(nativeFrontend.getFrontendOutputRevision())
    requireLive(after.revision >= before.revision && outputs.revision >= before.revision,
      'native-frontend-epoch-invalid')
    if (before.revision === outputs.revision && before.revision === after.revision && !after.transitioning) {
      requireLive(isDeepStrictEqual(previous.runtime, outputs.runtime)
        && isDeepStrictEqual(previous.dist_alias, outputs.dist_alias), 'native-frontend-owner-changed')
      combinedBudget(runtime, previous)
      return combinedBudget(runtime, outputs)
    }
    await sleep(10)
  }
  throw new LiveFailure('native-frontend-transition-time-budget')
}

async function beforeDeadline(promise, deadline) {
  let timer
  if (performance.now() >= deadline) {
    promise.catch(() => {})
    throw new LiveFailure('native-cleanup-time-budget')
  }
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(new LiveFailure('native-cleanup-time-budget')),
        Math.max(0, Math.ceil(deadline - performance.now())))
    }),
  ]).then(value => {
    requireLive(performance.now() < deadline, 'native-cleanup-time-budget')
    return value
  }).finally(() => clearTimeout(timer))
}

function cleanupClock() {
  let until, timer, failure, rejectExpired
  const expired = new Promise((_, reject) => { rejectExpired = reject })
  expired.catch(() => {})
  const fail = () => {
    failure ||= new LiveFailure('native-cleanup-time-budget')
    clearTimeout(timer)
    rejectExpired(failure)
    return failure
  }
  const check = () => {
    if (failure || until === undefined || performance.now() >= until) throw fail()
  }
  return Object.freeze({
    deadline: () => until,
    tighten(value) {
      if (failure) {
        if (Number.isFinite(value) && value >= 0 && until !== undefined && value < until) until = value
        throw failure
      }
      if (!Number.isFinite(value) || value < 0 || value > performance.now() + browserLimits.cleanupMs) throw fail()
      if (until === undefined || value < until) {
        until = value
        clearTimeout(timer)
        if (performance.now() >= until) fail()
        else if (!failure) timer = setTimeout(fail, Math.max(0, Math.ceil(until - performance.now())))
      }
      return until
    },
    check, fail,
    failed: () => failure !== undefined,
    wait(value, cancelled) {
      const pending = Promise.resolve(value)
      pending.catch(() => {})
      try { check() } catch (error) { return Promise.reject(error) }
      return Promise.race([pending, expired, ...(cancelled ? [cancelled] : [])]).then(result => {
        check()
        return result
      })
    },
    finish: () => clearTimeout(timer),
  })
}

function nativeFailure(error) {
  if (error instanceof LiveFailure) return error
  const failure = new LiveFailure(error instanceof nativeFrontend.NativeHarnessFailure
    ? `native-${error.code}` : 'native-backend-start-failed')
  if (error?.cleanup_failed === true || typeof error?.cleanupCode === 'string') {
    failure.cleanup_failed = true
    failure.cleanup_failure_code = 'native-frontend-cleanup-failed'
  }
  return failure
}

function safePath(path) {
  requireLive(typeof path === 'string' && path.startsWith('/') && path.length <= 4096
    && /^[A-Za-z0-9_./-]+$/.test(path) && resolve(path) === path, 'native-path-invalid')
  return path
}

function replaceExactly(text, from, to, count) {
  requireLive(text.split(from).length - 1 === count, 'native-ingress-source-drift')
  return text.replaceAll(from, to)
}

function frontendOverlay(runtimePath, ingress) {
  const fields = ingress !== null && typeof ingress === 'object' ? Reflect.ownKeys(ingress) : []
  requireLive(fields.length === 2 && fields.includes('host') && fields.includes('port')
    && fields.every(key => Object.hasOwn(Object.getOwnPropertyDescriptor(ingress, key), 'value'))
    && Object.isFrozen(ingress) && ingress.host === '127.0.0.1'
    && Number.isInteger(ingress.port) && ingress.port > 1024 && ingress.port <= 65535,
  'native-frontend-ingress-invalid')
  safePath(runtimePath)
  const proxy = [
    'proxy_pass http://127.0.0.1:{{NITRO_PORT}};',
    'proxy_http_version 1.1;',
    'proxy_set_header Host $http_host;',
    'proxy_set_header X-Forwarded-Host $http_host;',
    'proxy_set_header X-Forwarded-Proto $scheme;',
    'proxy_set_header X-Forwarded-Port $server_port;',
    'proxy_set_header X-Forwarded-For $remote_addr;',
    'proxy_set_header Connection "";',
    'proxy_redirect off;',
    'proxy_request_buffering on;',
    'proxy_buffering off;',
    'proxy_max_temp_file_size 0;',
  ]
  const block = (location, directives) => [
    `    ${location} {`, ...directives.map(value => `        ${value}`), '    }',
  ].join('\n')
  const template = {
    version: 'approval-browser-v1', source_commit: browserIngress, source_sha256: ingressProfiles[browserIngress].hash,
    previous_root: block('location /', [
      'error_log {{RUNTIME_PATH}}/logs/nginx-error.log warn;', 'try_files $uri $uri/ /index.php$is_args$args;',
    ]),
    next_root: block('location /', ['error_log {{RUNTIME_PATH}}/logs/nginx-error.log warn;', ...proxy]),
    anchor: '    # Paths that Laravel owns',
    private_blocks: ['location ~* ^/settings/mcp(?:/|$)', 'location = /login'].map(location => block(location, [
      'access_log {{RUNTIME_PATH}}/logs/nginx-access.log mcp_safe;', 'error_log /dev/null;', ...proxy,
    ])).join('\n\n') + '\n\n',
  }
  const templateWire = JSON.stringify(template) + '\n'
  const rendered = privateJson(Buffer.from(templateWire.replaceAll('{{RUNTIME_PATH}}', runtimePath)
    .replaceAll('{{NITRO_PORT}}', String(ingress.port))))
  return Object.freeze({
    ...rendered, template_sha256: hash(templateWire),
    overlay_sha256: hash(`${rendered.next_root}\n\n${rendered.private_blocks}`),
  })
}

function nginxConfiguration(source, ingressSourceSha, runtimePath, socket, port, frontendIngress = null) {
  requireLive(hash(source) === ingressProfiles[ingressSourceSha]?.hash, 'native-ingress-source-drift')
  requireLive(Number.isInteger(port) && port > 1024 && port <= 65535, 'native-listener-port-invalid')
  for (const path of [root, runtimePath, socket, cache, fixture]) safePath(path)
  let configured = replaceExactly(source, 'listen 80 default_server;', [
    `listen 127.0.0.1:${port} ssl default_server;`,
    `    ssl_certificate ${runtimePath}/public-ca.pem;`,
    '    ssl_certificate_key /dev/fd/3;',
    '    ssl_protocols TLSv1.2 TLSv1.3;',
    '    ssl_session_cache off;',
    '    ssl_session_tickets off;',
  ].join('\n'), 1)
  configured = replaceExactly(configured, 'server_name _;', 'server_name localhost;', 1)
  configured = replaceExactly(configured, 'root /usr/share/nginx/html/public;', `root ${root}/api/public;`, 1)
  configured = replaceExactly(configured, 'include fastcgi_params;', `include ${cache}/conf/fastcgi_params;`, 4)
  configured = replaceExactly(configured, 'fastcgi_pass 127.0.0.1:9000;', `fastcgi_pass unix:${socket};`, 4)
  configured = replaceExactly(configured, 'fastcgi_param SCRIPT_FILENAME $document_root/index.php;',
    `fastcgi_param SCRIPT_FILENAME ${fixture};`, 4)
  // Only log destinations change; the source formats, conditions and suppression remain intact.
  configured = configured.replaceAll('/dev/stdout', `${runtimePath}/logs/nginx-access.log`)
    .replaceAll('/dev/stderr', `${runtimePath}/logs/nginx-error.log`)
  if (frontendIngress !== null) {
    requireLive(ingressSourceSha === browserIngress, 'native-browser-ingress-required')
    const overlay = frontendOverlay(runtimePath, frontendIngress)
    const before = configured
    configured = replaceExactly(configured, overlay.previous_root, overlay.next_root, 1)
    configured = replaceExactly(configured, overlay.anchor, overlay.private_blocks + overlay.anchor, 1)
    const restored = replaceExactly(replaceExactly(configured,
      overlay.private_blocks + overlay.anchor, overlay.anchor, 1), overlay.next_root, overlay.previous_root, 1)
    requireLive(restored === before, 'native-frontend-overlay-drift')
  }
  return [
    'daemon off;', 'master_process on;', `worker_processes ${limits.nginxWorkers};`,
    `pid ${runtimePath}/nginx.pid;`, `error_log ${runtimePath}/logs/nginx-global.log notice;`,
    'events { worker_connections 128; }', 'http {',
    ...['client_body', 'fastcgi', 'proxy', 'scgi', 'uwsgi'].map(name => `  ${name}_temp_path ${runtimePath}/${name};`),
    configured, '}', '',
  ].join('\n')
}

function environment(runtime) {
  return processEnvironment({
    PATH: `${dirname(process.execPath)}:${dirname(php)}:${pg}:${dirname(openssl)}:/usr/bin:/bin:/usr/sbin:/sbin`,
    HOME: join(runtime.path, 'home'), TMPDIR: join(runtime.path, 'tmp'),
    LANG: 'C', LC_ALL: 'C', OPENSSL_CONF: '/dev/null',
  })
}

function serverEnvironment(base, runtime, origin, pgPort, pageSize, secrets, frontendProfile = 'none', timingMode = 'source-default') {
  composition(frontendProfile, timingMode)
  requireLive(!Object.hasOwn(base, 'JWT_TTL') && !Object.hasOwn(base, 'FORMY_MCP_NATIVE_FRONTEND_PROFILE')
    && !Object.hasOwn(base, 'FORMY_MCP_NATIVE_TIMING_MODE'), 'native-composition-environment-invalid')
  const env = {
    ...base,
    APP_ENV: 'local', APP_BASE_PATH: join(root, 'api'), APP_NAME: 'Formy native MCP qualification',
    APP_KEY: secrets.appKey, APP_DEBUG: 'false', APP_URL: origin, FRONT_URL: origin, FRONT_API_SECRET: secrets.frontSecret,
    DB_CONNECTION: 'pgsql', DB_HOST: '127.0.0.1', DB_PORT: String(pgPort),
    DB_DATABASE: `formy_mcp_test_${runtime.id}`, DB_USERNAME: 'mcp_tests', DB_PASSWORD: secrets.dbPassword,
    DB_USERNAME_READONLY: 'mcp_tests', DB_PASSWORD_READONLY: secrets.dbPassword, DATABASE_URL: '', DB_URL: '',
    LOG_CHANNEL: '"null"', LOG_LEVEL: 'emergency', CACHE_STORE: 'file',
    SESSION_DRIVER: 'array', QUEUE_CONNECTION: 'database', MAIL_MAILER: 'array',
    SENTRY_LARAVEL_DSN: '', SENTRY_DSN: '', FILESYSTEM_DISK: 'local', PRICING_ENABLED: 'true',
    BCRYPT_ROUNDS: '4', JWT_SECRET: secrets.jwtSecret, JWT_SKIP_IP_UA_VALIDATION: 'false',
    FORMY_ACTOR_PROVIDER: 'auth', VIEW_COMPILED_PATH: join(runtime.path, 'storage/framework/views'),
    MCP_LIVE_RUNTIME: runtime.path, MCP_LIVE_RUN: runtime.id, MCP_LIVE_CATALOGUE_PAGE_SIZE: String(pageSize),
    FORMY_MCP_NATIVE_INGRESS_E2E: '1', FORMY_NATIVE_ENTITLEMENT_AUTHORITY_GENERATION: '0',
    FORMY_MCP_ISSUER: origin, FORMY_MCP_RESOURCE_URL: `${origin}/mcp`,
    FORMY_MCP_CONSENT_URL: `${origin}/settings/mcp/consent`,
    FORMY_MCP_PRIVATE_KEY: secrets.privateKey, FORMY_MCP_PUBLIC_KEY: secrets.publicKey,
    FORMY_MCP_ENCRYPTION_KEY: secrets.encryptionKey, FORMY_MCP_CURSOR_KEY: secrets.cursorKey,
    FORMY_MCP_ALLOWED_ORIGINS: JSON.stringify([origin]), FORMY_MCP_ARTIFACTS_DISK: 'mcp-private',
  }
  for (const name of ['CONFIG', 'EVENTS', 'PACKAGES', 'SERVICES', 'ROUTES']) {
    env[`APP_${name}_CACHE`] = join(runtime.path, `${name.toLowerCase()}.php`)
  }
  for (const category of ['AUTH', 'FORM', 'SUBMISSION', 'INTEGRATION', 'BILLING', 'WORKSPACE', 'NAVIGATION', 'SECURITY', 'SYSTEM']) {
    env[`AUDIT_${category}`] = 'false'
  }
  if (frontendProfile === 'approval-browser') {
    env.FORMY_MCP_NATIVE_FRONTEND_PROFILE = frontendProfile
    env.FORMY_MCP_NATIVE_TIMING_MODE = timingMode
    if (timingMode === 'short-session') env.JWT_TTL = '4'
  }
  return env
}

function surfaceEnvironment(env, surface) {
  requireLive(['native-provision', 'native-http', 'native-worker'].includes(surface), 'native-surface-invalid')
  const provision = surface === 'native-provision'
  const http = surface === 'native-http'
  requireLive(Object.hasOwn(env, 'FORMY_MCP_NATIVE_FRONTEND_PROFILE') === Object.hasOwn(env, 'FORMY_MCP_NATIVE_TIMING_MODE'),
    'native-composition-environment-invalid')
  const recipe = composition(env.FORMY_MCP_NATIVE_FRONTEND_PROFILE ?? 'none', env.FORMY_MCP_NATIVE_TIMING_MODE ?? 'source-default')
  requireLive(env.FORMY_MCP_NATIVE_TIMING_MODE === 'short-session'
    ? env.JWT_TTL === '4' : !Object.hasOwn(env, 'JWT_TTL'), 'native-composition-environment-invalid')
  return {
    ...env,
    FORMY_MCP_NATIVE_PROVISION: provision ? '1' : '0',
    FORMY_MCP_ENABLED: String(http), FORMY_MCP_ARTIFACTS_ENABLED: String(http),
    FORMY_MCP_OAUTH_ENABLED: String(!provision), FORMY_MCP_OAUTH_ISSUANCE_ENABLED: String(!provision),
    FORMY_MCP_OPERATION_MODULES: JSON.stringify(provision ? [] : recipe),
    FORMY_MCP_OPERATION_ADMISSION_ENABLED: String(http),
  }
}

function fpmConfiguration(runtimePath, socket, env, username, gid) {
  for (const path of [runtimePath, socket, root]) safePath(path)
  requireLive(/^[a-zA-Z0-9_-]+$/.test(username) && Number.isSafeInteger(gid) && gid >= 0, 'native-owner-invalid')
  requireLive(Object.keys(env).every(name => /^[A-Z][A-Z0-9_]*$/.test(name)), 'native-environment-key-invalid')
  return [
    '[global]', `pid = ${runtimePath}/fpm.pid`, `error_log = ${runtimePath}/logs/fpm.log`,
    'log_level = notice', 'daemonize = no', 'process_control_timeout = 2s',
    '[native]', `user = ${username}`, `group = ${gid}`,
    `listen = ${socket}`, 'listen.mode = 0600', 'listen.backlog = 8',
    'pm = static', `pm.max_children = ${limits.fpmChildren}`,
    'rlimit_core = 0', `chdir = ${root}/api`, 'clear_env = yes',
    'catch_workers_output = yes', 'decorate_workers_output = no', 'security.limit_extensions = .php',
    'php_admin_value[memory_limit] = 512M', 'php_admin_flag[display_errors] = off',
    'php_admin_flag[log_errors] = off', 'php_admin_flag[expose_php] = off',
    ...Object.keys(env).sort().map(name => `env[${name}] = $${name}`), '',
  ].join('\n')
}

function workerReceipt(value) {
  requireLive(value !== null && typeof value === 'object' && !Array.isArray(value)
    && Object.keys(value).sort().join(',') === 'admission_enabled,artifact_route,effect_state,operation_state,processed_jobs,queued_jobs,resource_route'
    && value.processed_jobs === 1 && [0, 1].includes(value.queued_jobs)
    && value.resource_route === false && value.artifact_route === false && value.admission_enabled === false
    && ['awaiting_approval', 'queued', 'running', 'accepted', 'delivered', 'succeeded', 'partially_succeeded',
      'failed', 'cancelled', 'uncertain', 'expired', 'denied', 'revoked', 'stale'].includes(value.operation_state)
    && ['pending', 'leased', 'sending', 'accepted', 'delivered', 'succeeded', 'failed', 'cancelled', 'uncertain'].includes(value.effect_state),
  'native-worker-receipt-invalid')
  return value
}

function framingArtifact(bytes) {
  const code = 'native-framing-observation-invalid'
  requireLive(Buffer.isBuffer(bytes) && bytes.length <= framingFileBytes, code)
  let value
  try { value = privateJson(bytes) } catch { throw new LiveFailure(code) }
  requireLive(value !== null && typeof value === 'object' && !Array.isArray(value)
    && Object.keys(value).join(',') === 'version,samples' && value.version === 1
    && Array.isArray(value.samples) && value.samples.length <= 2
    && JSON.stringify(value) === bytes.toString('utf8'), code)
  const keys = ['ordinal', 'cgi_length_kind', 'cgi_length_value', 'http_length_kind', 'http_length_value',
    'header_length_kind', 'header_length_value', 'raw_transfer_present', 'raw_transfer_chunked',
    'header_transfer_present', 'header_transfer_chunked', 'body_bytes', 'body_sha256', 'real_method', 'effective_method']
  for (const [index, sample] of value.samples.entries()) {
    requireLive(sample !== null && typeof sample === 'object' && !Array.isArray(sample)
      && Object.keys(sample).join(',') === keys.join(',') && sample.ordinal === index + 1
      && sample.body_bytes === 165 && sample.body_sha256 === framingBodyHash
      && sample.real_method === 'POST' && sample.effective_method === 'POST', code)
    for (const source of ['cgi', 'http', 'header']) {
      const kind = sample[`${source}_length_kind`], length = sample[`${source}_length_value`]
      requireLive(['absent', 'null', 'empty', 'decimal', 'invalid', 'oversized'].includes(kind)
        && (kind === 'decimal' ? Number.isInteger(length) && length >= 0 && length <= 262144 : length === null), code)
    }
    for (const source of ['raw', 'header']) {
      requireLive(typeof sample[`${source}_transfer_present`] === 'boolean'
        && typeof sample[`${source}_transfer_chunked`] === 'boolean'
        && (!sample[`${source}_transfer_chunked`] || sample[`${source}_transfer_present`]), code)
    }
  }
  return value
}

function framingFileIdentity(info, expected) {
  requireLive(info.isFile() && !info.isSymbolicLink() && info.uid === process.getuid()
    && (info.mode & 0o7777) === 0o600 && info.nlink === 1 && info.size <= framingFileBytes
    && info.dev === expected.dev && info.ino === expected.ino, 'native-framing-observation-invalid')
}

async function readFramingObservation(runtime, expected) {
  let file
  try {
    await assertRuntime(runtime)
    await privateDirectory(runtime.path)
    const path = join(runtime.path, framingFile)
    const before = await lstat(path)
    framingFileIdentity(before, expected)
    file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW)
    const opened = await file.stat()
    framingFileIdentity(opened, expected)
    requireLive(opened.size === before.size && opened.mtimeMs === before.mtimeMs, 'native-framing-observation-invalid')
    const buffer = Buffer.alloc(framingFileBytes + 1)
    const { bytesRead } = await file.read(buffer, 0, buffer.length, 0)
    const after = await file.stat(), current = await lstat(path)
    for (const info of [after, current]) {
      framingFileIdentity(info, expected)
      requireLive(info.size === opened.size && info.mtimeMs === opened.mtimeMs
        && bytesRead === info.size, 'native-framing-observation-invalid')
    }
    const bytes = buffer.subarray(0, bytesRead)
    const value = framingArtifact(bytes)
    return { file_bytes: bytes.length, file_sha256: hash(bytes), samples: value.samples }
  } catch {
    throw new LiveFailure('native-framing-observation-invalid')
  } finally {
    if (file) {
      try { await file.close() } catch { throw new LiveFailure('native-framing-observation-invalid') }
    }
  }
}

function processQueryTimeout(until) {
  requireLive(until === Infinity || (Number.isFinite(until) && performance.now() < until), 'native-cleanup-time-budget')
  return Math.max(1, Math.min(1000, Math.ceil(until - performance.now())))
}

function processStamp(pid, until = Infinity) {
  const result = spawnSync('/bin/ps', ['-p', String(pid), '-o', 'lstart=', '-o', 'comm='], {
    env: processEnvironment(), encoding: 'utf8', timeout: processQueryTimeout(until), maxBuffer: 16384,
  })
  requireLive(until === Infinity || performance.now() < until, 'native-cleanup-time-budget')
  if (result.status === 1 && !result.error) return null
  requireLive(result.status === 0 && !result.error && result.stdout.trim().length > 0, 'native-process-identity-failed')
  return result.stdout.trim()
}

function masterPidReady(bytes, expected) {
  if (bytes === null || (Buffer.isBuffer(bytes) && bytes.length === 0)) return false
  requireLive(Buffer.isBuffer(bytes) && bytes.length <= 10 && Number.isSafeInteger(expected) && expected > 1
    && bytes.equals(Buffer.from(`${expected}\n`)),
  'native-nginx-master-identity-invalid')
  return true
}

async function metadataFailure(response, explicitZeroLength) {
  const body = Buffer.from(await response.arrayBuffer())
  const diagnostic = {
    status: response.status, no_store: response.headers.get('cache-control')?.includes('no-store') === true,
    bytes: body.length, body_sha256: hash(body),
  }
  if (response.status === 400) {
    const comparison = await explicitZeroLength()
    const compared = Buffer.from(await comparison.arrayBuffer())
    Object.assign(diagnostic, {
      zero_length_status: comparison.status,
      zero_length_no_store: comparison.headers.get('cache-control')?.includes('no-store') === true,
      zero_length_bytes: compared.length, zero_length_body_sha256: hash(compared),
    })
  }
  const error = new LiveFailure('native-resource-metadata-unavailable')
  error.httpDiagnostic = diagnostic
  return error
}

function childPids(pid, until = Infinity) {
  const result = spawnSync('/usr/bin/pgrep', ['-P', String(pid)], {
    env: processEnvironment(), encoding: 'utf8', timeout: processQueryTimeout(until), maxBuffer: 4096,
  })
  requireLive(until === Infinity || performance.now() < until, 'native-cleanup-time-budget')
  if (result.status === 1 && !result.error) return []
  requireLive(result.status === 0 && !result.error, 'native-child-enumeration-failed')
  const ids = result.stdout.trim().split('\n').filter(Boolean)
  requireLive(ids.length <= 32 && ids.every(value => /^[1-9][0-9]{0,8}$/.test(value)), 'native-child-count-exceeded')
  return ids.map(Number)
}

function processParent(pid, until) {
  const result = spawnSync('/bin/ps', ['-p', String(pid), '-o', 'ppid='], {
    env: processEnvironment(), encoding: 'utf8', timeout: processQueryTimeout(until), maxBuffer: 1024,
  })
  requireLive(performance.now() < until, 'native-cleanup-time-budget')
  if (result.status === 1 && !result.error) return null
  requireLive(result.status === 0 && !result.error && /^[1-9][0-9]*$/.test(result.stdout.trim()),
    'native-process-identity-failed')
  return Number(result.stdout.trim())
}

function signal(pid, name) {
  try { process.kill(pid, name) } catch (error) {
    if (error.code !== 'ESRCH') throw new LiveFailure('native-process-signal-failed')
  }
}

function processOwner(retainable = false) {
  const states = new Set()
  const knownChildren = new Map()
  const stopClock = cleanupClock()
  let retained = false, retainedStop, retainedFailure, retainedStoppedAt, cancelClosing, buffersReleased = false
  const retaining = new Promise(resolveRetained => { cancelClosing = resolveRetained })
  let bytes = 0
  let fault
  const assertIdentity = (pid, expected, until) => {
    requireLive(typeof expected === 'string' && processStamp(pid, until) === expected, 'native-process-identity-failed')
  }
  const rememberChildren = (state, until = Infinity) => {
    try {
      if (state.exited || state.finished || !state.child.pid) return []
      if (retainable) assertIdentity(state.child.pid, state.identity, until)
      const children = childPids(state.child.pid, until)
      if (state.service === 'nginx') requireLive(children.length <= limits.nginxWorkers, 'native-nginx-worker-bound')
      if (state.service === 'fpm') requireLive(children.length <= limits.fpmChildren, 'native-fpm-child-bound')
      const observed = new Map()
      for (const pid of children) {
        const stamp = processStamp(pid, until)
        if (stamp === null) continue
        if (retainable) {
          requireLive(processParent(pid, until) === state.child.pid, 'native-process-identity-failed')
          assertIdentity(pid, stamp, until)
          requireLive(!knownChildren.has(pid) || knownChildren.get(pid) === stamp, 'native-process-identity-failed')
        }
        observed.set(pid, stamp)
      }
      if (retainable) assertIdentity(state.child.pid, state.identity, until)
      for (const [pid, stamp] of observed) if (!retainable || !knownChildren.has(pid)) knownChildren.set(pid, stamp)
      return children
    } catch (error) {
      if (retainable) {
        retainedFailure ||= new LiveFailure('native-owned-process-cleanup-failed')
        fault ||= 'native-process-identity-failed'
      }
      throw error
    }
  }
  function terminate(state, until = retained ? stopClock.deadline() : Infinity) {
    if (state.exited || state.finished || !state.child.pid) return
    requireLive(!retained || Number.isFinite(until), 'native-cleanup-time-budget')
    state.stopping = true
    const frozen = []
    const visit = (pid, depth, parent) => {
      requireLive(depth < 8 && frozen.length < 64, 'native-process-tree-exceeded')
      if (retainable) {
        const expected = depth === 0 ? state.identity : knownChildren.get(pid)
        const current = processStamp(pid, until)
        requireLive(current !== null, 'native-process-identity-failed')
        if (depth === 0) {
          requireLive(!state.identityFailure && typeof expected === 'string' && current === expected,
            'native-process-identity-failed')
        } else {
          assertIdentity(parent, parent === state.child.pid ? state.identity : knownChildren.get(parent), until)
          requireLive(processParent(pid, until) === parent, 'native-process-identity-failed')
          assertIdentity(pid, current, until)
          requireLive(expected === undefined || current === expected, 'native-process-identity-failed')
          if (expected === undefined) knownChildren.set(pid, current)
        }
      }
      processQueryTimeout(until)
      signal(pid, 'SIGSTOP')
      frozen.push(pid)
      for (const child of childPids(pid, until)) visit(child, depth + 1, pid)
    }
    try { visit(state.child.pid, 0) } finally {
      let failed = false
      for (const pid of frozen.toReversed()) {
        try {
          if (retainable) assertIdentity(pid, pid === state.child.pid ? state.identity : knownChildren.get(pid), until)
          signal(pid, 'SIGKILL')
        } catch { failed = true }
      }
      requireLive(!failed, 'native-owned-termination-failed')
    }
  }
  function start(command, args, { cwd = root, env, input, fd3, timeout = 0, service = false } = {}) {
    requireLive(!fault, fault || 'native-process-owner-failed')
    const child = spawn(command, args, {
      cwd, env, detached: false, stdio: ['pipe', 'pipe', 'pipe', ...(fd3 === undefined ? [] : ['pipe'])],
    })
    const state = {
      child, service, stopping: false, unexpectedExit: false, exited: false, finished: false,
      code: null, failure: null, stdout: Buffer.alloc(0), stderr: Buffer.alloc(0),
      identity: undefined, identityFailure: false,
    }
    states.add(state)
    const fail = code => {
      state.failure ||= code
      fault ||= code
      try { terminate(state) } catch {
        fault = 'native-owned-termination-failed'
        if (retainable) retainedFailure ||= new LiveFailure('native-owned-process-cleanup-failed')
      }
    }
    for (const name of ['stdout', 'stderr']) child[name].on('data', chunk => {
      bytes += chunk.length
      if (bytes > limits.captureBytes) {
        fail('native-private-capture-exceeded')
        return
      }
      state[name] = Buffer.concat([state[name], chunk])
    })
    let timer
    state.done = new Promise(resolveDone => {
      child.once('error', () => { state.failure = 'native-process-start-failed'; fault ||= state.failure })
      child.once('exit', () => {
        state.unexpectedExit = Boolean(state.service && !state.stopping)
        state.exited = true
      })
      child.once('close', code => {
        state.finished = true
        state.code = code
        clearTimeout(timer)
        resolveDone()
      })
    })
    child.stdin.on('error', () => fail('native-private-input-failed'))
    child.stdin.end(input)
    if (fd3 !== undefined) {
      child.stdio[3].on('error', () => fail('native-private-descriptor-failed'))
      child.stdio[3].end(fd3)
    }
    if (timeout) timer = setTimeout(() => fail('native-process-time-budget'), timeout)
    if (retainable && child.pid) {
      let identity
      try { identity = processStamp(child.pid) } catch { state.identityFailure = true }
      Object.defineProperty(state, 'identity', { value: identity, writable: false, configurable: false })
    }
    return state
  }
  async function run(command, args, config, code) {
    const state = start(command, args, config)
    await state.done
    requireLive(!retained, 'native-interrupted')
    if (state.failure || state.code !== 0) {
      const error = new LiveFailure(state.failure || code)
      if (code === 'native-fixture-action-failed') {
        const diagnostic = state.stderr.toString().split('\n').find(line => line.startsWith('FORMY_NATIVE_FAILURE '))
        if (diagnostic) {
          const value = privateJson(Buffer.from(diagnostic.slice('FORMY_NATIVE_FAILURE '.length)))
          requireLive(['class_sha256,frames', 'class_sha256,frames,queue_counts'].includes(Object.keys(value).sort().join(','))
            && typeof value.class_sha256 === 'string' && /^[a-f0-9]{64}$/.test(value.class_sha256)
            && Array.isArray(value.frames) && value.frames.length <= 6
            && value.frames.every(frame => Object.keys(frame).sort().join(',') === 'file_sha256,line'
              && typeof frame.file_sha256 === 'string' && /^[a-f0-9]{64}$/.test(frame.file_sha256)
              && Number.isInteger(frame.line) && frame.line > 0 && frame.line < 1000000)
            && (value.queue_counts === undefined || (Object.keys(value.queue_counts).sort().join(',')
              === 'form_lifecycle,form_safety,registration,total,unknown'
              && Object.values(value.queue_counts).every(count => Number.isInteger(count) && count >= 0 && count <= 65))),
          'native-fixture-diagnostic-invalid')
          error.diagnostic = value
        }
      }
      throw error
    }
    const output = state.stdout
    state.stdout = Buffer.alloc(0)
    state.stderr = Buffer.alloc(0)
    return output
  }
  function healthy() {
    requireLive(!fault, fault || 'native-process-owner-failed')
    requireLive([...states].every(state => !state.service || (!state.exited && !state.finished)), 'native-owned-service-exited')
    if (retainable) requireLive([...states].every(state => state.exited || state.finished
      || (typeof state.identity === 'string' && !state.identityFailure)), 'native-process-identity-failed')
  }
  function exitsWithin(state, milliseconds) {
    let timer
    return Promise.race([
      state.done.then(() => true),
      new Promise(resolveExit => { timer = setTimeout(() => resolveExit(false), milliseconds) }),
      retaining.then(() => false),
    ]).finally(() => clearTimeout(timer))
  }
  async function close(until = Infinity) {
    if (retained) return retainedStop
    let failed = retainable && retainedFailure !== undefined
    for (const state of [...states].toReversed()) {
      try {
        if (state.unexpectedExit) failed = true
        if (!state.finished) {
          if (!retainable || !state.exited) {
            rememberChildren(state, until)
            state.stopping = true
            processQueryTimeout(until)
            const name = state.service === 'postgres' ? 'SIGINT' : state.service ? 'SIGQUIT' : 'SIGTERM'
            if (retainable) {
              assertIdentity(state.child.pid, state.identity, until)
              signal(state.child.pid, name)
            } else state.child.kill(name)
          }
          const exited = await exitsWithin(state, Math.min(5000, Math.max(0, until - performance.now())))
          if (retained) return retainedStop
          if (!exited) {
            terminate(state, until)
            requireLive(await exitsWithin(state, Math.min(3000, Math.max(0, until - performance.now()))), 'native-process-close-timeout')
          }
        }
        if (retained) return retainedStop
        buffersReleased = true
        state.stdout = Buffer.alloc(0)
        state.stderr = Buffer.alloc(0)
      } catch { failed = true }
    }
    for (const [pid, stamp] of knownChildren) {
      if (retained) return retainedStop
      try { requireLive(processStamp(pid, until) !== stamp, 'native-owned-child-survived') } catch { failed = true }
    }
    requireLive(until === Infinity || performance.now() < until, 'native-owned-process-cleanup-failed')
    requireLive(!failed, 'native-owned-process-cleanup-failed')
  }
  function stopAndRetain(until) {
    retained = true
    fault ||= 'native-interrupted'
    cancelClosing()
    if (retainedStoppedAt !== undefined) {
      if (arguments.length !== 1 || !Number.isFinite(until) || until < retainedStoppedAt
        || until > performance.now() + browserLimits.cleanupMs) {
        return Promise.reject(new LiveFailure('native-owned-process-cleanup-failed'))
      }
      try { stopClock.tighten(until) } catch (error) {
        requireLive(error instanceof LiveFailure && error.message === 'native-cleanup-time-budget',
          'native-owned-process-cleanup-failed')
      }
      stopClock.finish()
      return retainedStop
    }
    try {
      requireLive(retainable && arguments.length === 1, 'native-owned-process-cleanup-failed')
      stopClock.tighten(until)
    } catch {
      retainedFailure ||= new LiveFailure('native-owned-process-cleanup-failed')
      stopClock.fail()
    }
    if (retainedStop) return retainedStop
    if (buffersReleased) retainedFailure ||= new LiveFailure('native-owned-process-cleanup-failed')
    let resolveStop, rejectStop
    retainedStop = new Promise((resolve, reject) => { resolveStop = resolve; rejectStop = reject })
    retainedStop.catch(() => {})
    for (const state of [...states].toReversed()) {
      if (state.unexpectedExit) retainedFailure ||= new LiveFailure('native-owned-process-cleanup-failed')
      try {
        if (!state.finished) {
          stopClock.check()
          rememberChildren(state, stopClock.deadline())
          terminate(state, stopClock.deadline())
        }
      } catch { retainedFailure ||= new LiveFailure('native-owned-process-cleanup-failed') }
    }
    for (const [pid, stamp] of knownChildren) {
      try {
        stopClock.check()
        const current = processStamp(pid, stopClock.deadline())
        if (current === null) continue
        requireLive(current === stamp, 'native-process-identity-failed')
        processQueryTimeout(stopClock.deadline())
        signal(pid, 'SIGSTOP')
        assertIdentity(pid, stamp, stopClock.deadline())
        signal(pid, 'SIGKILL')
      } catch { retainedFailure ||= new LiveFailure('native-owned-process-cleanup-failed') }
    }
    stopClock.wait(Promise.all([...states].map(state => state.done))).then(() => {
      for (const [pid, stamp] of knownChildren) {
        requireLive(processStamp(pid, stopClock.deadline()) !== stamp, 'native-owned-child-survived')
      }
      requireLive([...states].every(state => state.finished) && !retainedFailure, 'native-owned-process-cleanup-failed')
      retainedStoppedAt = performance.now()
    }).then(resolveStop, () => {
      retainedFailure ||= new LiveFailure('native-owned-process-cleanup-failed')
      rejectStop(retainedFailure)
    }).finally(() => stopClock.finish())
    return retainedStop
  }
  return {
    start, run, close, stopAndRetain, healthy, rememberChildren, capturedBytes: () => bytes,
    inspect() {
      healthy()
      for (const state of states) if (state.service) rememberChildren(state)
    },
    interrupt() {
      fault ||= 'native-interrupted'
      for (const state of states) {
        try { terminate(state) } catch { fault = 'native-owned-termination-failed' }
      }
    },
  }
}

async function privateDirectory(path, create = false) {
  if (create) await mkdir(path, { mode: 0o700 })
  const info = await lstat(path)
  requireLive(info.isDirectory() && !info.isSymbolicLink() && info.uid === process.getuid()
    && (info.mode & 0o777) === 0o700 && await realpath(path) === path, 'native-directory-not-private')
  return info
}

async function runtimeAlias(path, expected) {
  const before = await lstat(path)
  requireLive(before.isSymbolicLink() && before.uid === process.getuid() && before.nlink === 1
    && Number.isSafeInteger(before.size) && before.size > 0 && before.size <= 4096, 'native-runtime-entry-invalid')
  const target = await readlink(path)
  requireLive(['.output/public', join(root, 'client/.output/public')].includes(target)
    && before.size === Buffer.byteLength(target), 'native-runtime-entry-invalid')
  requireLive(expected !== null, 'native-runtime-snapshot-changed')
  requireLive(before.dev === expected.device && before.ino === expected.inode && before.uid === expected.uid
    && before.size === expected.bytes && target === expected.target, 'native-runtime-owner-changed')
  const after = await lstat(path)
  requireLive(after.isSymbolicLink() && after.dev === before.dev && after.ino === before.ino
    && after.uid === before.uid && after.nlink === 1 && after.size === before.size
    && await readlink(path) === target, 'native-runtime-owner-changed')
  return Buffer.from(target)
}

async function scanRuntimeFile(path, expected, needles) {
  const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW)
  try {
    const before = await handle.stat()
    const same = info => info.isFile() && info.nlink === 1 && info.uid === process.getuid()
      && info.dev === before.dev && info.ino === before.ino && info.size === before.size
      && info.mtimeMs === before.mtimeMs && info.ctimeMs === before.ctimeMs
    requireLive(same(before) && same(expected), 'native-runtime-owner-changed')
    const chunk = Buffer.alloc(65536)
    const overlap = needles.reduce((maximum, value) => Math.max(maximum, value.length - 1), 0)
    let bytes = 0, tail = Buffer.alloc(0)
    while (true) {
      const { bytesRead } = await handle.read(chunk, 0, Math.min(chunk.length, before.size - bytes + 1), null)
      if (bytesRead === 0) break
      bytes += bytesRead
      requireLive(bytes <= before.size, 'native-runtime-owner-changed')
      const part = Buffer.concat([tail, chunk.subarray(0, bytesRead)])
      requireLive(needles.every(value => !part.includes(value)), 'plaintext-private-value-persisted')
      tail = part.subarray(Math.max(0, part.length - overlap))
    }
    requireLive(bytes === before.size && same(await handle.stat()) && same(await lstat(path)),
      'native-runtime-owner-changed')
  } finally { await handle.close() }
}

async function runtimeCensus(path, strict = false, frontend = null, privateValues = null) {
  if (strict) frontendRuntime(frontend, path)
  const generatedPath = join(path, 'frontend-generated')
  const aliasPath = join(path, 'frontend-outputs/3')
  const needles = privateValues?.filter(Boolean).map(value => Buffer.from(value))
  let bytes = 0
  let entries = 0
  let generatedSeen = false, aliasSeen = false
  async function walk(directory) {
    const before = strict ? await lstat(directory) : null
    if (strict) requireLive(before.isDirectory() && !before.isSymbolicLink()
      && before.uid === process.getuid() && await realpath(directory) === directory, 'native-runtime-entry-invalid')
    if (strict && directory === generatedPath) {
      requireLive((before.mode & 0o7777) === 0o700, 'native-runtime-entry-invalid')
      requireLive(frontend?.generated_parent !== null && frontend?.generated_parent !== undefined,
        'native-runtime-snapshot-changed')
      requireLive(before.dev === frontend.generated_parent.device && before.ino === frontend.generated_parent.inode,
        'native-runtime-owner-changed')
      generatedSeen = true
    }
    const children = await readdir(directory)
    for (const entry of children) {
      const item = join(directory, entry)
      const info = await lstat(item).catch(error => {
        if (error.code === 'ENOENT' && !strict) return null
        throw error
      })
      if (!info) continue
      requireLive(++entries <= limits.treeEntries && info.uid === process.getuid(), 'native-runtime-entry-invalid')
      if (strict && item === aliasPath) {
        const target = await runtimeAlias(item, frontend?.dist_backup ?? null)
        aliasSeen = true
        bytes += target.length
        requireLive(bytes <= limits.treeBytes, 'native-runtime-size-exceeded')
        if (needles) requireLive(needles.every(value => !target.includes(value)), 'plaintext-private-value-persisted')
        continue
      }
      requireLive(!info.isSymbolicLink()
        && (!strict || !frontendRuntimePaths.some(name => item === join(path, name)) || info.isDirectory()),
        'native-runtime-entry-invalid')
      if (info.isDirectory()) await walk(item)
      else {
        requireLive(info.isFile() && (!strict || info.nlink === 1), 'native-runtime-special-file')
        if (strict) requireLive(Number.isSafeInteger(info.size) && info.size >= 0, 'native-runtime-entry-invalid')
        bytes += info.size
        requireLive(bytes <= limits.treeBytes, 'native-runtime-size-exceeded')
        if (needles && frontendRuntimePaths.some(name => item.startsWith(`${join(path, name)}/`))) {
          await scanRuntimeFile(item, info, needles)
        }
      }
    }
    if (strict) {
      const after = await lstat(directory)
      requireLive(after.isDirectory() && !after.isSymbolicLink() && before.dev === after.dev && before.ino === after.ino,
        'native-runtime-owner-changed')
      if (directory === generatedPath) requireLive(after.uid === process.getuid() && (after.mode & 0o7777) === 0o700,
        'native-runtime-owner-changed')
    }
  }
  try {
    await walk(path)
    if (strict) requireLive((!frontend?.generated_parent || generatedSeen) && (!frontend?.dist_backup || aliasSeen),
      'native-runtime-snapshot-changed')
  } catch (error) {
    if (strict && error.code === 'ENOENT') {
      const movingBackup = typeof error.path === 'string' && [0, 1, 2, 3].some(index => {
        const backup = join(path, 'frontend-outputs', String(index))
        return error.path === backup || error.path.startsWith(`${backup}/`)
      })
      throw new LiveFailure(movingBackup || error.path === generatedPath
        ? 'native-runtime-snapshot-changed' : 'native-runtime-owner-changed')
    }
    throw error
  }
  const disk = await statfs(root)
  requireLive(disk.bavail * disk.bsize >= limits.freeBytes, 'native-disk-headroom-required')
  return Object.freeze({ bytes, entries })
}

async function treeBudget(path) {
  return (await runtimeCensus(path)).bytes
}

async function verifiedTools() {
  for (const path of [join(root, '.e2e'), join(root, '.e2e/mcp-native-tools'), cache]) {
    const info = await lstat(path)
    requireLive(info.isDirectory() && !info.isSymbolicLink() && info.uid === process.getuid()
      && (info.mode & 0o022) === 0 && await realpath(path) === path, 'native-tool-directory-drift')
  }
  for (const [name, expected] of Object.entries(toolHashes)) {
    const path = join(cache, name)
    const info = await lstat(path)
    requireLive(info.isFile() && !info.isSymbolicLink() && info.uid === process.getuid()
      && hash(await readFile(path)) === expected, 'native-tool-artifact-drift')
  }
  for (const [path, expected] of Object.entries({
    ...libraryHashes,
    [php]: '5748785421825cfbcb6406ae09db105f839d1f08b7673a55455b04a91d2603f5',
    [fpm]: '97b41d16cbac4fc4d3ec4461c07b39139f8897b19590712e795f12bf35709075',
  })) requireLive(hash(await readFile(path)) === expected, 'native-installed-tool-drift')
  requireLive(await realpath(dirname(openssl)) === '/opt/homebrew/Cellar/openssl@3/3.6.3/bin'
    && await realpath(pg) === '/opt/homebrew/Cellar/postgresql@16/16.14/bin', 'native-installed-version-drift')
  await access(join(root, 'api/vendor/autoload.php'))
  const lock = privateJson(await readFile(join(root, 'api/composer.lock')))
  const installed = privateJson(await readFile(join(root, 'api/vendor/composer/installed.json')))
  const packages = new Map(installed.packages.map(item => [item.name, item.version]))
  requireLive([...lock.packages, ...lock['packages-dev']].every(item => packages.get(item.name) === item.version),
    'native-locked-dependencies-not-restored')
  return {
    nginx: '1.31.6', php: '8.3.30', postgres: '16.14',
    binary_sha256: toolHashes['sbin/nginx'], provenance_sha256: toolHashes['provenance.json'],
    fastcgi_params_sha256: toolHashes['conf/fastcgi_params'],
  }
}

async function peerMismatch(origin, ca) {
  return new Promise((resolveMismatch, reject) => {
    const request = https.request(`${origin}/.well-known/oauth-authorization-server`, {
      ca, family: 4, agent: false, rejectUnauthorized: true, servername: 'wrong-native-peer.invalid',
    }, response => {
      response.destroy()
      reject(new LiveFailure('native-wrong-peer-accepted'))
    })
    request.setTimeout(2000, () => request.destroy())
    request.on('error', error => error.code === 'ERR_TLS_CERT_ALTNAME_INVALID'
      ? resolveMismatch() : reject(new LiveFailure('native-peer-test-failed')))
    request.end()
  })
}

function explicitZeroLengthMetadata(origin, ca, run, milliseconds) {
  const url = new URL(origin)
  requireLive(url.origin === origin && url.protocol === 'https:' && url.hostname === 'localhost'
    && !url.username && !url.password && Number(url.port) > 1024
    && typeof run === 'string' && /^[a-f0-9]{20}$/.test(run) && run.length === 20
    && Number.isInteger(milliseconds) && milliseconds > 0 && milliseconds <= 10000,
  'native-metadata-framing-probe-failed')
  const fingerprint = new X509Certificate(ca).fingerprint256
  return new Promise((resolveResponse, reject) => {
    let settled = false
    let peerVerified = false
    const finish = (error, response) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      request.destroy()
      if (error) reject(new LiveFailure('native-metadata-framing-probe-failed'))
      else resolveResponse(response)
    }
    const request = https.request({
      hostname: 'localhost', port: Number(url.port), servername: 'localhost',
      path: '/.well-known/oauth-protected-resource/mcp', method: 'GET',
      ca, rejectUnauthorized: true, agent: false, maxHeaderSize: 16384,
      lookup(hostname, options, callback) {
        if (hostname !== 'localhost') callback(new LiveFailure('native-metadata-framing-probe-failed'))
        else if (options?.all) callback(null, [{ address: '127.0.0.1', family: 4 }])
        else callback(null, '127.0.0.1', 4)
      },
      headers: { 'Content-Length': '0', Accept: 'application/json', 'Accept-Encoding': 'identity', Connection: 'close' },
    }, response => {
      response.once('error', () => finish(true))
      if (!peerVerified || response.headers['x-formy-mcp-native-run'] !== run
        || !Number.isInteger(response.statusCode) || response.statusCode < 200 || response.statusCode > 599
        || (response.headers['content-encoding'] !== undefined && response.headers['content-encoding'] !== 'identity')) {
        finish(true)
        return
      }
      const chunks = []
      let bytes = 0
      response.on('data', chunk => {
        bytes += chunk.length
        if (bytes > 262144) finish(true)
        else chunks.push(chunk)
      })
      response.once('end', () => {
        if (settled) return
        const body = [204, 205, 304].includes(response.statusCode) ? null : Buffer.concat(chunks)
        finish(false, new Response(body, {
          status: response.statusCode, headers: { 'Cache-Control': response.headers['cache-control'] ?? '' },
        }))
      })
    })
    const timer = setTimeout(() => finish(true), milliseconds)
    request.once('error', () => finish(true))
    request.once('socket', socket => socket.once('secureConnect', () => {
      peerVerified = socket.authorized === true && socket.remoteAddress === '127.0.0.1'
        && socket.getPeerCertificate().fingerprint256 === fingerprint
      if (!peerVerified) finish(true)
    }))
    request.end()
  })
}

/**
 * Owned native fixture; source/unit qualification is not native application or browser qualification.
 * Requires the exact locally restored lock graph and verified native cache, without installing either.
 * Browser composition requires the separately integrated static producer and buffered-transfer ingress.
 * V2 counts the immutable private generated parent and one witnessed dist backup, never following its link.
 * Browser healthy() returns its frozen {bytes, entries} census observation, not a peak or future-fit guarantee.
 * Registered mutation/record descriptors are not credential-visible SDK discovery or cancellation readiness.
 * Credentials stay in memory; scan acquired secrets separately and always await close() in finally.
 * @param {{qualifiedWiringSha: string, ingressSourceSha: string, actorNames?: ['primary', 'secondary'], cataloguePageSize?: number, onPhase?: (phase: string) => void, frontendProfile?: 'none' | 'approval-browser', timingMode?: 'source-default' | 'short-session'}} input
 */
export async function startOwnedNativeBackend(input) {
  const enteredAt = performance.now()
  const selected = options(input)
  const browser = selected.frontendProfile === 'approval-browser'
  requireLive(process.env.FORMY_MCP_NATIVE_INGRESS_E2E === '1', 'native-qualification-opt-in-required')
  const [nodeMajor, nodeMinor] = process.versions.node.split('.').map(Number)
  requireLive(nodeMajor === 22 && nodeMinor >= 19 && process.platform === 'darwin' && process.arch === 'arm64',
    'native-qualified-platform-required')
  requireLive(process.cwd() === root && await realpath(root) === root && process.getuid() !== 0,
    'native-owned-worktree-required')
  requireLive(['DEBUG', 'NODE_DEBUG', 'NODE_DEBUG_NATIVE', 'NODE_OPTIONS', 'NODE_EXTRA_CA_CERTS', 'SSLKEYLOGFILE', 'PWDEBUG']
    .every(name => !process.env[name]) && process.env.NODE_TLS_REJECT_UNAUTHORIZED !== '0', 'native-instrumentation-forbidden')
  if (browser) frontendContract()
  const owner = processOwner(browser)
  const clock = startupClock(selected.frontendProfile, browser ? enteredAt : performance.now())
  let deadline = clock.deadline()
  let interrupted = false
  let runtime, socketDirectory, socket, port, pgPort, readiness, closing, monitor, monitoring = false
  let socketIdentity, directoryIdentity, framingIdentity, framingExpected = false
  let monitorFailure, workerActive = false, caseTimer, scanReady = false, socketOwned = false
  let frontendStart, frontend, overlay, primaryFailure
  let inspection = Promise.resolve()
  let privateValues = []
  const frontendPrivateValues = new Set()
  const cleanup = browser ? cleanupClock() : null
  let retained = false, retainedStop, retainedFailure, retainedStoppedAt, disposalStarted = false, readinessClose, backendRetainedStop
  let closingSucceeded = false, retainedClosing
  let rejectOrdinaryClose
  const retaining = new Promise((_, reject) => { rejectOrdinaryClose = reject })
  retaining.catch(() => {})
  const interruptedHandler = () => {
    if (browser) {
      primaryFailure ||= new LiveFailure('native-interrupted')
      stopAndRetain(cleanup.deadline() ?? (cleanup.failed() ? undefined : clock.cleanupDeadline())).catch(() => {})
    } else { interrupted = true; owner.interrupt() }
  }
  const timedOut = () => {
    if (browser) primaryFailure ||= new LiveFailure('native-startup-time-budget')
    interruptedHandler()
  }
  let startupTimer = setTimeout(timedOut, Math.max(0, deadline - performance.now()))
  for (const name of ['SIGINT', 'SIGTERM']) process.on(name, interruptedHandler)

  function frontendPhase(name) {
    clock.phase(name)
    deadline = clock.deadline()
    clearTimeout(startupTimer)
    startupTimer = setTimeout(timedOut, Math.max(0, deadline - performance.now()))
    selected.onPhase(name)
  }
  function rememberFrontendSecrets() {
    for (const value of privateValues) frontendPrivateValues.add(value)
  }
  function healthy() {
    if (primaryFailure) throw primaryFailure
    requireLive(!interrupted && !closing && !monitorFailure && performance.now() < deadline,
      monitorFailure || 'native-runtime-unavailable')
    owner.healthy()
    if (frontend) {
      try { frontend.healthy() } catch (error) { primaryFailure ||= nativeFailure(error); throw primaryFailure }
    }
    if (socketIdentity) {
      let current, directory
      try { current = lstatSync(socket); directory = lstatSync(socketDirectory) } catch {
        throw new LiveFailure('native-socket-identity-lost')
      }
      requireLive(current.isSocket() && current.uid === process.getuid() && (current.mode & 0o777) === 0o600
        && current.dev === socketIdentity.dev && current.ino === socketIdentity.ino
        && directory.isDirectory() && !directory.isSymbolicLink()
        && directory.dev === directoryIdentity.dev && directory.ino === directoryIdentity.ino,
      'native-socket-identity-lost')
    }
  }
  function remaining(maximum = limits.startupMs) {
    healthy()
    return Math.max(1, Math.min(maximum, Math.ceil(deadline - performance.now())))
  }
  async function waitFor(action, code) {
    while (performance.now() < deadline) {
      healthy()
      if (await action()) return
      await sleep(Math.min(100, remaining()))
    }
    throw new LiveFailure(code)
  }
  async function scan(scanFrontend = true) {
    await assertRuntime(runtime)
    if (browser) {
      await composedBudget(runtime.path, privateValues)
      rememberFrontendSecrets()
      if (scanFrontend) await nativeFrontend.scanFrontendOutputs(frontendPrivateValues)
    } else await treeBudget(runtime.path)
    if (framingIdentity) {
      const observation = await readFramingObservation(runtime, framingIdentity)
      const wire = JSON.stringify({ version: 1, samples: observation.samples })
      requireLive(privateValues.every(value => !wire.includes(value)), 'native-private-configuration-persisted')
    }
    for (const name of ['storage', 'logs', 'tmp', 'home', 'client_body', 'fastcgi', 'proxy', 'scgi', 'uwsgi']) {
      await scanPrivateFiles(join(runtime.path, name), privateValues)
    }
    for (const name of ['nginx.conf', 'php-fpm.conf']) {
      const bytes = await readFile(join(runtime.path, name)).catch(error => {
        if (error.code === 'ENOENT') return Buffer.alloc(0)
        throw error
      })
      requireLive(privateValues.every(value => !bytes.includes(Buffer.from(value))), 'native-private-configuration-persisted')
    }
  }
  async function browserInspection(privateScan = false) {
    try {
      healthy()
      let measured
      if (privateScan) await scan()
      else measured = await composedBudget(runtime.path)
      healthy()
      return measured
    } catch (error) {
      primaryFailure ||= nativeFailure(error)
      interruptedHandler()
      throw stampCleanup(primaryFailure)
    }
  }
  function close() {
    if (retained && closingSucceeded) {
      retainedClosing ||= closeRetained()
      return retainedClosing
    }
    if (closing) return closing
    clearTimeout(startupTimer)
    clearTimeout(caseTimer)
    clearInterval(monitor)
    closing = (async () => {
      if (retained) return closeRetained()
      let failed = false
      if (browser) {
        try {
          cleanup.tighten(cleanup.deadline() ?? clock.cleanupDeadline())
          cleanup.check()
        } catch {
          stopAndRetain(cleanup.deadline()).catch(() => {})
          return closeRetained()
        }
      }
      const cleanupStep = async action => {
        const pending = Promise.resolve().then(() => {
          if (browser) {
            requireLive(!retained, 'native-backend-retained')
            cleanup.check()
          }
          return action()
        })
        return browser ? cleanup.wait(pending, retaining) : pending
      }
      let frontendClose
      if (frontendStart) {
        rememberFrontendSecrets()
        try {
          frontendClose = nativeFrontend.closeOwnedNativeFrontend(frontendStart)
          requireLive(frontendClose instanceof Promise, 'native-frontend-cleanup-failed')
          frontendClose = frontendClose.catch(error => {
            adoptFrontendCleanup(error)
            if (!retained) {
              retainedFailure ||= new LiveFailure('native-backend-cleanup-failed')
              stopAndRetain(cleanup.deadline()).catch(() => {})
            }
            throw error
          })
          frontendClose.catch(() => {})
        } catch (error) {
          failed = true
          adoptFrontendCleanup(error)
          retainedFailure ||= new LiveFailure('native-backend-cleanup-failed')
          if (!retained) stopAndRetain(cleanup.deadline()).catch(() => {})
        }
      }
      try { await cleanupStep(() => inspection) } catch { failed = true }
      if (retained) return closeRetained()
      if (frontendClose) {
        try { await cleanupStep(() => frontendClose) } catch { failed = true }
      }
      if (retained) return closeRetained()
      try { await cleanupStep(() => closeReadiness()) } catch { failed = true }
      try { await cleanupStep(() => owner.close(browser ? cleanup.deadline() : Infinity)) } catch {
        failed = true
        if (browser) stopAndRetain(cleanup.deadline()).catch(() => {})
      }
      if (retained) return closeRetained()
      if (framingExpected && !failed) {
        try {
          requireLive(framingIdentity !== undefined, 'native-framing-observation-invalid')
          await cleanupStep(() => readFramingObservation(runtime, framingIdentity))
        } catch { failed = true }
      }
      if (runtime && scanReady && !failed) {
        try { await cleanupStep(() => scan(!browser)) } catch { failed = true }
      }
      if (!failed && socketOwned) {
        try {
          const directory = await cleanupStep(() => privateDirectory(socketDirectory))
          requireLive(directory.dev === directoryIdentity.dev && directory.ino === directoryIdentity.ino,
            'native-socket-owner-mismatch')
          const marker = privateJson(await readFile(join(socketDirectory, 'owner')))
          requireLive(marker.root === root && marker.id === runtime.id, 'native-socket-owner-mismatch')
          const info = await lstat(socket).catch(error => {
            if (error.code === 'ENOENT') return null
            throw error
          })
          requireLive(info === null || (info.isSocket() && info.uid === process.getuid()
            && (!socketIdentity || (info.dev === socketIdentity.dev && info.ino === socketIdentity.ino))), 'native-socket-replaced')
          await cleanupStep(() => {
            disposalStarted = true
            return rm(socketDirectory, { recursive: true })
          })
        } catch { failed = true }
      }
      if (retained) return closeRetained()
      for (const listener of [port, pgPort].filter(Boolean)) {
        if (failed) break
        const probe = net.createServer()
        try { await cleanupStep(() => listenLoopback(probe, listener)); await closeServer(probe) } catch { failed = true }
      }
      if (!failed && runtime) {
        try {
          await cleanupStep(() => {
            disposalStarted = true
            return removeRuntime(runtime)
          })
        } catch { failed = true }
      }
      if (retained) return closeRetained()
      cleanup?.finish()
      for (const name of ['SIGINT', 'SIGTERM']) process.off(name, interruptedHandler)
      privateValues = []
      if (browser && failed) throw markCleanupFailure('native-backend-cleanup-failed')
      if (primaryFailure) throw stampCleanup(primaryFailure)
      requireLive(!failed, 'native-backend-cleanup-failed')
    })().then(value => {
      if (retained) return closeRetained()
      closingSucceeded = true
      return value
    })
    return closing
  }

  function closeReadiness() {
    if (readinessClose) return readinessClose
    try { readinessClose = Promise.resolve(readiness?.close()) } catch {
      readinessClose = Promise.reject(new LiveFailure('native-backend-cleanup-failed'))
    }
    readinessClose.catch(() => {})
    return readinessClose
  }

  function stampCleanup(error) {
    if (!browser) return error
    const until = cleanup.deadline()
    try {
      if (Number.isFinite(until)) {
        Object.defineProperty(error, 'cleanupUntil', { value: until, enumerable: false, configurable: true })
      } else if (Object.hasOwn(error, 'cleanupUntil')) {
        requireLive(Reflect.deleteProperty(error, 'cleanupUntil'), 'native-backend-cleanup-failed')
      }
      return error
    } catch {
      const failure = new LiveFailure('native-backend-cleanup-failed')
      failure.cleanup_failed = true
      failure.cleanup_failure_code = 'native-backend-cleanup-failed'
      if (Number.isFinite(until)) Object.defineProperty(failure, 'cleanupUntil', { value: until, enumerable: false, configurable: true })
      return failure
    }
  }

  function adoptFrontendCleanup(error) {
    const previous = cleanup.deadline()
    try {
      requireLive(error instanceof nativeFrontend.NativeHarnessFailure, 'native-frontend-cleanup-failed')
      const descriptor = Object.getOwnPropertyDescriptor(error, 'cleanupUntil')
      requireLive(descriptor && Object.hasOwn(descriptor, 'value') && Number.isFinite(descriptor.value),
        'native-frontend-cleanup-failed')
      cleanup.tighten(descriptor.value)
      cleanup.check()
    } catch {
      retainedFailure ||= new LiveFailure('native-backend-cleanup-failed')
      cleanup.fail()
      if (!retained) stopAndRetain(cleanup.deadline()).catch(() => {})
    }
    if (retained && cleanup.deadline() !== previous) {
      owner.stopAndRetain(cleanup.deadline()).catch(() => {})
    }
  }

  function observeFrontendRetainedCleanup() {
    const previous = cleanup.deadline()
    try {
      cleanup.tighten(nativeFrontend.retainedNativeFrontendCleanupUntil(frontendStart))
    } catch {
      retainedFailure ||= new LiveFailure('native-backend-cleanup-failed')
      cleanup.fail()
    }
    if (backendRetainedStop && cleanup.deadline() !== previous) {
      owner.stopAndRetain(cleanup.deadline()).catch(() => {})
    }
  }

  function markCleanupFailure(code, preserveExisting = false) {
    primaryFailure ||= new LiveFailure(code)
    try {
      primaryFailure.cleanup_failed = true
      if (!preserveExisting || !primaryFailure.cleanup_failure_code) primaryFailure.cleanup_failure_code = code
    } catch {
      primaryFailure = new LiveFailure(code)
      primaryFailure.cleanup_failed = true
      primaryFailure.cleanup_failure_code = code
    }
    return stampCleanup(primaryFailure)
  }

  function closeRetained() {
    return retainedStop.then(() => {
      throw markCleanupFailure('native-backend-retained', true)
    }, () => {
      throw markCleanupFailure('native-backend-cleanup-failed')
    })
  }

  function retainedCleanupUntil() {
    requireLive(browser && retained && arguments.length === 0, 'native-retained-cleanup-clock-unavailable')
    const until = cleanup.deadline()
    requireLive(Number.isFinite(until), 'native-retained-cleanup-clock-unavailable')
    return until
  }

  function stopAndRetain(cleanupUntil) {
    retained = true
    interrupted = true
    clearTimeout(startupTimer)
    clearTimeout(caseTimer)
    clearInterval(monitor)
    rejectOrdinaryClose(new LiveFailure('native-backend-retained'))
    if (retainedStoppedAt !== undefined) {
      if (arguments.length !== 1 || !Number.isFinite(cleanupUntil) || cleanupUntil < retainedStoppedAt
        || cleanupUntil > performance.now() + browserLimits.cleanupMs) {
        return Promise.reject(stampCleanup(new LiveFailure('native-backend-cleanup-failed')))
      }
      try { cleanup.tighten(cleanupUntil) } catch (error) {
        requireLive(error instanceof LiveFailure && error.message === 'native-cleanup-time-budget',
          'native-backend-cleanup-failed')
      }
      cleanup.finish()
      return retainedStop
    }
    try {
      requireLive(browser && arguments.length === 1, 'native-backend-cleanup-failed')
      cleanup.tighten(cleanupUntil)
      cleanup.tighten(clock.cleanupDeadline())
    } catch {
      retainedFailure ||= new LiveFailure('native-backend-cleanup-failed')
      cleanup?.fail()
    }
    const first = retainedStop === undefined
    let resolveStop, rejectStop
    if (first) {
      retainedStop = new Promise((resolve, reject) => { resolveStop = resolve; rejectStop = reject })
      retainedStop.catch(() => {})
    }
    const stopped = []
    const attempt = action => {
      try {
        const pending = action()
        requireLive(pending instanceof Promise, 'native-backend-cleanup-failed')
        pending.catch(() => {})
        stopped.push(pending)
      } catch { stopped.push(Promise.reject(new LiveFailure('native-backend-cleanup-failed'))) }
    }
    const until = cleanup?.deadline()
    if (frontendStart) {
      rememberFrontendSecrets()
      attempt(() => {
        const pending = nativeFrontend.stopOwnedNativeFrontend(frontendStart, until)
        requireLive(pending instanceof Promise, 'native-frontend-cleanup-failed')
        return pending.then(value => {
          observeFrontendRetainedCleanup()
          return value
        }, error => {
          adoptFrontendCleanup(error)
          observeFrontendRetainedCleanup()
          throw error
        })
      })
      observeFrontendRetainedCleanup()
    }
    attempt(() => {
      backendRetainedStop = owner.stopAndRetain(cleanup?.deadline())
      return backendRetainedStop
    })
    attempt(() => closeReadiness())
    const results = Promise.allSettled(stopped)
    if (!first) {
      results.then(values => {
        if (values.some(value => value.status === 'rejected')) {
          retainedFailure ||= new LiveFailure('native-backend-cleanup-failed')
          cleanup?.fail()
        }
      })
      return retainedStop
    }
    cleanup.wait(results).then(values => {
      requireLive(!disposalStarted && !retainedFailure && values.every(value => value.status === 'fulfilled'),
        'native-backend-cleanup-failed')
      retainedStoppedAt = performance.now()
    }).then(resolveStop, () => {
      retainedFailure ||= new LiveFailure('native-backend-cleanup-failed')
      rejectStop(stampCleanup(retainedFailure))
    }).finally(() => cleanup.finish())
    return retainedStop
  }

  try {
    const toolReceipt = await verifiedTools()
    const preflightEnv = processEnvironment({ PATH: '/usr/bin:/bin:/usr/sbin:/sbin', HOME: '/nonexistent' })
    const git = (args, code) => owner.run('/usr/bin/git', args, { env: preflightEnv, timeout: remaining(10000) }, code)
    await git(['merge-base', '--is-ancestor', minimumWiring, selected.qualifiedWiringSha], 'native-wiring-too-old')
    await git(['merge-base', '--is-ancestor', selected.qualifiedWiringSha, 'HEAD'], 'native-wiring-not-integrated')
    requireLive((await git(['status', '--porcelain', '--untracked-files=normal'], 'native-source-status-failed')).length === 0,
      'native-committed-source-required')
    const sourceCommit = (await git(['rev-parse', 'HEAD'], 'native-source-commit-failed')).toString().trim()
    requireLive(!browser || selected.qualifiedWiringSha === sourceCommit, 'native-browser-source-pin-required')
    const source = (await git(['show', `${selected.ingressSourceSha}:docker/nginx.prod.conf`],
      'native-ingress-source-unavailable')).toString()
    const disk = await statfs(root)
    healthy()
    requireLive(disk.bavail * disk.bsize >= limits.freeBytes, 'native-disk-headroom-required')
    runtime = await createRuntime(root)
    healthy()
    await privateDirectory(runtime.path)
    socketDirectory = join(root, '.e2e', `s${runtime.id.slice(0, 16)}`)
    socket = join(socketDirectory, 'f')
    requireLive(Buffer.byteLength(socket) <= 103, 'native-unix-socket-path-too-long')
    await git(['check-ignore', '--quiet', runtime.path], 'native-runtime-must-be-ignored')
    await git(['check-ignore', '--quiet', socketDirectory], 'native-socket-must-be-ignored')
    directoryIdentity = await privateDirectory(socketDirectory, true)
    await writeFile(join(socketDirectory, 'owner'), JSON.stringify({ root, id: runtime.id }), { flag: 'wx', mode: 0o600 })
    socketOwned = true
    for (const name of ['home', 'logs', 'client_body', 'fastcgi', 'proxy', 'scgi', 'uwsgi']) {
      await privateDirectory(join(runtime.path, name), true)
    }
    framingExpected = true
    await writeFile(join(runtime.path, framingFile), '{"version":1,"samples":[]}', { flag: 'wx', mode: 0o600 })
    framingIdentity = await lstat(join(runtime.path, framingFile))
    framingFileIdentity(framingIdentity, framingIdentity)
    scanReady = true
    monitor = setInterval(() => {
      if (monitoring || closing) return
      monitoring = true
      inspection = (browser ? composedBudget(runtime.path) : treeBudget(runtime.path)).then(() => owner.inspect()).catch(error => {
        if (browser) primaryFailure ||= nativeFailure(error)
        monitorFailure = 'native-runtime-monitor-failed'
        interruptedHandler()
      }).finally(() => { monitoring = false })
      inspection.then(() => {
        if (monitorFailure) close().catch(() => { if (!browser) monitorFailure = 'native-backend-cleanup-failed' })
      })
    }, 1000)
    monitor.unref()
    const base = environment(runtime)
    const tlsKey = rsaPair().privateKey
    privateValues.push(tlsKey, tlsKey.split('\n').find(line => /^[A-Za-z0-9+/]{64}$/.test(line)))
    const ca = await owner.run(openssl, [
      'req', '-new', '-x509', '-sha256', '-days', '1', '-key', '/dev/stdin',
      '-subj', '/CN=localhost', '-addext', 'subjectAltName=DNS:localhost',
    ], { env: base, input: tlsKey, timeout: remaining(15000) }, 'native-certificate-failed')
    requireLive(new X509Certificate(ca).checkHost('localhost') === 'localhost', 'native-certificate-host-mismatch')
    await writeFile(join(runtime.path, 'public-ca.pem'), ca, { flag: 'wx', mode: 0o600 })
    port = await reservePort()
    const origin = `https://localhost:${port}`
    const browserFrontSecret = browser ? randomBytes(32).toString('hex') : undefined
    if (browser) {
      privateValues.push(browserFrontSecret)
      rememberFrontendSecrets()
      await composedBudget(runtime.path)
      await nativeFrontend.scanFrontendOutputs(frontendPrivateValues)
      healthy()
      frontendStart = nativeFrontend.startOwnedNativeFrontend({
        origin, runtimePath: runtime.path, publicCaPath: join(runtime.path, 'public-ca.pem'),
        frontSecret: browserFrontSecret, qualifiedWiringSha: selected.qualifiedWiringSha, onPhase: frontendPhase,
      })
      try { frontend = await frontendStart } catch (error) {
        adoptFrontendCleanup(error)
        throw error
      }
      healthy()
      requireLive(frontend?.buildReceipt?.fresh === true
        && frontend.buildReceipt.qualified_wiring_sha === selected.qualifiedWiringSha
        && frontend.buildReceipt.harness_sha === sourceCommit
        && JSON.stringify(frontend.buildReceipt.completed_stages) === '["vue","nitro"]'
        && typeof frontend.verifyThroughIngress === 'function' && typeof frontend.close === 'function',
      'native-frontend-receipt-invalid')
      overlay = frontendOverlay(runtime.path, frontend.ingress)
      await composedBudget(runtime.path)
    }
    const nginxConfig = nginxConfiguration(source, selected.ingressSourceSha, runtime.path, socket, port, frontend?.ingress ?? null)
    const nginxPath = join(runtime.path, 'nginx.conf')
    await writeFile(nginxPath, nginxConfig, { flag: 'wx', mode: 0o600 })
    selected.onPhase('native-nginx-fd3-check')
    await owner.run(join(cache, 'sbin/nginx'), ['-t', '-e', 'stderr', '-p', `${runtime.path}/`, '-c', nginxPath],
      { env: base, fd3: tlsKey, timeout: remaining(10000) }, 'native-nginx-fd3-check-failed')
    requireLive((await readFile(join(runtime.path, 'nginx.pid'))).length === 0, 'native-nginx-preflight-pid-not-empty')

    const keys = rsaPair()
    const secrets = {
      dbPassword: randomBytes(32).toString('hex'), appKey: `base64:${randomBytes(32).toString('base64')}`,
      jwtSecret: randomBytes(64).toString('hex'), encryptionKey: randomBytes(32).toString('hex'),
      cursorKey: `base64:${randomBytes(32).toString('base64')}`, frontSecret: browserFrontSecret ?? randomBytes(32).toString('hex'),
      ...keys,
    }
    privateValues.push(...Object.entries(secrets).filter(([key]) => key !== 'publicKey').map(([, value]) => value),
      keys.privateKey.split('\n').find(line => /^[A-Za-z0-9+/]{64}$/.test(line)))
    pgPort = await reservePort()
    const env = serverEnvironment(base, runtime, origin, pgPort, selected.cataloguePageSize, secrets,
      selected.frontendProfile, selected.timingMode)
    selected.onPhase('native-owned-postgres')
    await owner.run(join(pg, 'initdb'), [
      '-D', join(runtime.path, 'data'), '--username=mcp_tests', '--pwfile=/dev/fd/3',
      '--auth-host=scram-sha-256', '--auth-local=scram-sha-256', '--encoding=UTF8', '--locale=C', '--no-instructions',
    ], { env: base, fd3: `${secrets.dbPassword}\n`, timeout: remaining(60000) }, 'native-initdb-failed')
    const postgres = owner.start(join(pg, 'postgres'), [
      '-D', join(runtime.path, 'data'), '-h', '127.0.0.1', '-p', String(pgPort), '-k', '',
      '-c', 'shared_buffers=16MB', '-c', `max_connections=${limits.postgresConnections}`, '-c', 'timezone=UTC',
      '-c', 'logging_collector=off', '-c', 'log_statement=none', '-c', 'log_min_error_statement=panic',
      '-c', 'log_error_verbosity=terse', '-c', 'log_min_messages=panic',
      '-c', 'log_connections=off', '-c', 'log_disconnections=off',
    ], { env: base, service: 'postgres' })
    await waitFor(async () => {
      const ready = owner.start(join(pg, 'pg_isready'), [
        '-h', '127.0.0.1', '-p', String(pgPort), '-U', 'mcp_tests', '-d', 'postgres',
      ], { env: base, timeout: remaining(2000) })
      await ready.done
      return !ready.failure && ready.code === 0
    }, 'native-postgres-not-ready')
    owner.rememberChildren(postgres)
    const command = async (action, payload = {}, surface = 'native-provision', maximum = limits.startupMs) => {
      const wire = JSON.stringify(payload)
      requireLive(Buffer.byteLength(wire) <= 4096, 'native-command-input-too-large')
      selected.onPhase({
        database: 'native-database', migrate: 'native-migrate', seed: 'native-seed',
        'initialize-empty': 'native-policy-initialize', 'seed-export-rows': 'native-source-rows',
        'describe-runtime': 'native-describe-runtime', 'worker-once': 'native-worker-once',
      }[action])
      const bytes = await owner.run(php, [
        '-n', '-d', 'memory_limit=512M', '-d', 'display_errors=0', '-d', 'log_errors=0', fixture, action,
      ], {
        cwd: join(root, 'api'), env: surfaceEnvironment(env, surface),
        input: wire, timeout: remaining(maximum),
      }, 'native-fixture-action-failed')
      return privateJson(bytes)
    }
    const database = await command('database')
    requireLive(typeof database.oid === 'string' && /^[1-9][0-9]*$/.test(database.oid)
      && /^16\.14(?: |$)/.test(database.server_version), 'native-database-identity-invalid')
    env.MCP_LIVE_PG_OID = database.oid
    selected.onPhase('native-real-provisioning')
    requireLive((await command('migrate')).migrated === true, 'native-migrations-incomplete')
    const passwords = Object.fromEntries(selected.actorNames.map(name => [name, `Pw-${randomBytes(32).toString('base64url')}`]))
    privateValues.push(...Object.values(passwords))
    const sentinel = randomBytes(32).toString('hex')
    const seeded = await command('seed', { actors: passwords, sentinel })
    requireLive(Object.keys(seeded.actors).join(',') === 'primary,secondary', 'native-seeded-actors-invalid')
    for (const [name, actor] of Object.entries(seeded.actors)) {
      requireLive([actor.id, actor.workspace_id, actor.form_id, actor.denied_form_id].every(integerId)
        && typeof actor.totp?.secret === 'string' && actor.totp.secret.length >= 16, 'native-seeded-actor-invalid')
      actor.password = passwords[name]
      privateValues.push(actor.totp.secret)
    }
    const policy = await command('initialize-empty')
    requireLive(policy.initialized === true && policy.policy_revision === 1 && policy.profile_id === 'native-ingress',
      'native-policy-not-initialized')
    const selectedForms = Object.fromEntries(Object.entries(seeded.actors).map(([name, actor]) => [name, {
      user_id: actor.id, workspace_id: actor.workspace_id, form_id: actor.form_id,
    }]))
    const sourceRows = await command('seed-export-rows', { selected_forms: selectedForms })
    requireLive(sourceRows.recipe === 'exact-byte-v1' && Object.keys(sourceRows.forms).join(',') === 'primary,secondary',
      'native-source-recipe-invalid')
    for (const [name, value] of Object.entries(sourceRows.forms)) {
      requireLive(value.form_id === seeded.actors[name].form_id && Array.isArray(value.submission_ids)
        && value.submission_ids.length === 4 && value.submission_ids.every(integerId)
        && new Set(value.submission_ids).size === 4, 'native-source-selection-invalid')
    }
    const installed = await command('describe-runtime', {}, 'native-worker')
    requireLive(installed.catalogue_kind === 'registered-contracts-not-credential-discovery'
      && JSON.stringify(installed.modules) === JSON.stringify([...composition(selected.frontendProfile, selected.timingMode)].sort())
      && installed.native_generation === 0
      && installed.policy_revision === 1 && installed.profile_id === 'native-ingress'
      && /^[a-f0-9]{64}$/.test(installed.profile_fingerprint)
      && Array.isArray(installed.descriptors) && installed.descriptors.length > 0
      && typeof installed.tools['submissions.export'] === 'string'
      && (browser ? typeof installed.tools['operations.cancel'] === 'string' : !Object.hasOwn(installed.tools, 'operations.cancel')),
    'native-installed-runtime-invalid')

    const httpEnv = surfaceEnvironment(env, 'native-http')
    const fpmConfig = fpmConfiguration(runtime.path, socket, httpEnv, userInfo().username, process.getgid())
    const fpmPath = join(runtime.path, 'php-fpm.conf')
    await writeFile(fpmPath, fpmConfig, { flag: 'wx', mode: 0o600 })
    selected.onPhase('native-fpm-check')
    await owner.run(fpm, ['-n', '-t', '-y', fpmPath, '-p', `${runtime.path}/`],
      { env: httpEnv, timeout: remaining(10000) }, 'native-fpm-check-failed')
    const phpFpm = owner.start(fpm, ['-n', '-F', '-O', '-y', fpmPath, '-p', `${runtime.path}/`],
      { env: httpEnv, service: 'fpm' })
    await waitFor(async () => {
      const info = await lstat(socket).catch(error => {
        if (error.code === 'ENOENT') return null
        throw error
      })
      if (!info) return false
      requireLive(info.isSocket() && info.uid === process.getuid() && (info.mode & 0o777) === 0o600,
        'native-fastcgi-socket-invalid')
      const pid = Number((await readFile(join(runtime.path, 'fpm.pid'))).toString().trim())
      requireLive(pid === phpFpm.child.pid, 'native-fpm-master-identity-invalid')
      const children = owner.rememberChildren(phpFpm)
      requireLive(children.length <= limits.fpmChildren, 'native-fpm-child-bound')
      if (children.length !== limits.fpmChildren) return false
      socketIdentity = info
      return true
    }, 'native-fpm-not-ready')
    selected.onPhase('native-nginx-start')
    const nginx = owner.start(join(cache, 'sbin/nginx'), ['-e', 'stderr', '-p', `${runtime.path}/`, '-c', nginxPath],
      { env: base, fd3: tlsKey, service: 'nginx' })
    await waitFor(async () => {
      const pid = await readFile(join(runtime.path, 'nginx.pid')).catch(error => {
        if (error.code === 'ENOENT') return null
        throw error
      })
      if (!masterPidReady(pid, nginx.child.pid)) return false
      const children = owner.rememberChildren(nginx)
      requireLive(children.length <= limits.nginxWorkers, 'native-nginx-worker-bound')
      return children.length === limits.nginxWorkers
    }, 'native-nginx-not-ready')
    healthy()
    readiness = createPinnedHttp({ origin, ca: ca.toString() })
    selected.onPhase('native-application-readiness')
    const read = async (path, init = {}) => {
      const response = await readiness.fetch(new URL(path, origin), { ...init, signal: AbortSignal.timeout(remaining(10000)) })
      requireLive(response.headers.get('x-formy-mcp-native-run') === runtime.id, 'native-application-identity-missing')
      return response
    }
    const flags = await read('/api/content/feature-flags')
    requireLive(flags.status === 200, 'native-feature-flags-unavailable')
    await flags.body?.cancel()
    const resource = await read('/.well-known/oauth-protected-resource/mcp')
    if (resource.status !== 200 || !resource.headers.get('cache-control')?.includes('no-store')) {
      throw await metadataFailure(resource, () => explicitZeroLengthMetadata(origin, ca, runtime.id, remaining(10000)))
    }
    const resourceMetadata = await resource.json()
    requireLive(resourceMetadata.resource === `${origin}/mcp`
      && JSON.stringify(resourceMetadata.authorization_servers) === JSON.stringify([origin]), 'native-resource-metadata-invalid')
    const issuer = await read('/.well-known/oauth-authorization-server')
    requireLive(issuer.status === 200 && issuer.headers.get('cache-control')?.includes('no-store'),
      'native-issuer-metadata-unavailable')
    const issuerMetadata = await issuer.json()
    requireLive(issuerMetadata.issuer === origin && issuerMetadata.registration_endpoint === `${origin}/mcp/oauth/register`,
      'native-issuer-metadata-invalid')
    const methodRejected = await read('/mcp')
    requireLive(methodRejected.status === 405 && methodRejected.headers.get('allow') === 'POST'
      && methodRejected.headers.get('cache-control')?.includes('no-store')
      && JSON.stringify(await methodRejected.json()) === JSON.stringify({
        jsonrpc: '2.0', error: { code: -32600, message: 'This MCP transport accepts POST only.' },
      }), 'native-anonymous-resource-not-rejected')
    const anonymous = await read('/mcp', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
      body: '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-11-25","capabilities":{},"clientInfo":{"name":"anonymous-native-check","version":"1"}}}',
    })
    requireLive(anonymous.status === 401 && anonymous.headers.get('cache-control')?.includes('no-store')
      && anonymous.headers.get('www-authenticate')?.includes(`${origin}/.well-known/oauth-protected-resource/mcp`)
      && JSON.stringify(await anonymous.json()) === '{"error":"invalid_token"}',
    'native-anonymous-resource-not-rejected')
    await peerMismatch(origin, ca)
    await (browser ? closeReadiness() : readiness.close())
    if (!retained) readiness = undefined
    if (browser) healthy()
    if (frontend) await frontend.verifyThroughIngress()
    if (browser) healthy()
    await scan()
    if (browser) healthy()
    clearTimeout(startupTimer)
    deadline = clock.finish()
    caseTimer = setTimeout(() => {
      if (browser) primaryFailure ||= new LiveFailure('native-case-time-budget')
      interruptedHandler()
      close().catch(() => { if (!browser) monitorFailure = 'native-backend-cleanup-failed' })
    }, Math.max(0, deadline - performance.now()))
    caseTimer.unref()
    return {
      origin, ca: ca.toString(), runtimePath: runtime.path, actors: seeded.actors,
      field_ids: seeded.field_ids, tools: installed.tools, descriptors: installed.descriptors,
      source_rows: sourceRows, sentinel,
      metadata: Object.freeze({
        wiring_commit: selected.qualifiedWiringSha, source_commit: sourceCommit,
        ingress_commit: selected.ingressSourceSha, ingress_profile: ingressProfiles[selected.ingressSourceSha].name,
        ingress_source_sha256: hash(source), generated_nginx_sha256: hash(nginxConfig), generated_fpm_sha256: hash(fpmConfig),
        ...toolReceipt, node: process.versions.node, catalogue_page_size: selected.cataloguePageSize,
        tls_fingerprint: hash(ca), profile_fingerprint: installed.profile_fingerprint,
        catalogue_kind: installed.catalogue_kind, native_generation: 0, frontend: browser,
        ...(browser ? {
          frontend_profile: selected.frontendProfile, timing_mode: selected.timingMode,
          build_receipt: frontend.buildReceipt, frontend_overlay_template_sha256: overlay.template_sha256,
          frontend_overlay_sha256: overlay.overlay_sha256,
        } : {}),
      }),
      healthy: browser ? () => browserInspection() : healthy,
      scanPrivateFiles: async () => {
        if (browser) await browserInspection(true)
        else { healthy(); await scan() }
      },
      readFramingObservation: async (...args) => {
        requireLive(args.length === 0, 'native-framing-observation-invalid')
        if (browser) await browserInspection()
        else healthy()
        return readFramingObservation(runtime, framingIdentity)
      },
      workOne: async operationId => {
        if (browser) await browserInspection()
        else healthy()
        requireLive(uuid(operationId) && !workerActive, 'native-worker-input-or-concurrency-invalid')
        workerActive = true
        try {
          const result = workerReceipt(await command('worker-once', { operation_id: operationId }, 'native-worker', limits.workerMs))
          if (browser) await browserInspection()
          else healthy()
          return result
        } finally { workerActive = false }
      },
      close,
      ...(browser ? { stopAndRetain, retainedCleanupUntil } : {}),
    }
  } catch (error) {
    if (!browser) {
      await close()
      throw error instanceof LiveFailure ? error : new LiveFailure('native-backend-start-failed')
    }
    primaryFailure ||= nativeFailure(error)
    try { await close() } catch (cleanupError) {
      if (cleanupError !== primaryFailure) {
        primaryFailure = markCleanupFailure('native-backend-cleanup-failed')
      }
    }
    throw stampCleanup(primaryFailure)
  }
}
