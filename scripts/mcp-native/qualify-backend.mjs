import { execFileSync } from 'node:child_process'
import { createHash, X509Certificate } from 'node:crypto'
import { lstat, readFile, readdir } from 'node:fs/promises'
import https from 'node:https'
import { basename, join, resolve } from 'node:path'
import { performance } from 'node:perf_hooks'
import { fileURLToPath } from 'node:url'
import { LiveFailure, processEnvironment, requireLive } from '../mcp-live/support.mjs'

const root = fileURLToPath(new URL('../../', import.meta.url)).replace(/\/$/, '')
const wiring = '6adfb3e0aedab91140ab9cb573d5a9c3d91c4a34'
const ingress = '361530f15ca7e40364ea2324fc8e7950a093a6c9'
const ingressHash = '7a54d23dbc2915decfa7fe82a381d00484cb233bd4d509709f5af0baebc5072e'
const phases = new Set([
  'preflight', 'native-nginx-fd3-check', 'native-owned-postgres', 'native-real-provisioning',
  'native-fpm-check', 'native-nginx-start', 'native-application-readiness',
  'anonymous-surfaces', 'registered-contracts', 'tls-rejection', 'private-scan', 'anonymous-framing', 'cleanup',
  'native-database', 'native-migrate', 'native-seed', 'native-policy-initialize',
  'native-source-rows', 'native-describe-runtime',
])
const failures = new Set([
  'native-first-options-invalid', 'native-first-opt-in-required', 'native-first-instrumentation-forbidden',
  'native-locked-dependencies-not-restored', 'native-tool-directory-drift', 'native-tool-artifact-drift',
  'native-installed-tool-drift', 'native-installed-version-drift', 'native-qualified-platform-required',
  'native-disk-headroom-required', 'native-source-status-failed', 'native-committed-source-required',
  'native-unix-socket-path-too-long', 'native-certificate-failed', 'native-nginx-fd3-check-failed',
  'native-initdb-failed', 'native-database-identity-invalid', 'native-fixture-action-failed',
  'native-policy-not-initialized', 'native-source-recipe-invalid', 'native-installed-runtime-invalid',
  'native-fpm-check-failed', 'native-fastcgi-socket-invalid', 'native-fpm-master-identity-invalid',
  'native-nginx-master-identity-invalid', 'native-application-identity-missing',
  'native-feature-flags-unavailable', 'native-resource-metadata-unavailable',
  'native-resource-metadata-invalid', 'native-issuer-metadata-unavailable', 'native-issuer-metadata-invalid',
  'native-anonymous-resource-not-rejected', 'native-peer-test-failed', 'native-wrong-peer-accepted',
  'native-runtime-monitor-failed', 'native-runtime-unavailable', 'native-owned-service-exited',
  'native-process-start-failed', 'native-process-time-budget', 'native-private-capture-exceeded',
  'native-backend-start-failed', 'native-backend-cleanup-failed', 'native-private-file-scan-failed',
  'native-first-metadata-shape', 'native-first-anonymous-shape', 'native-first-descriptor-shape',
  'native-first-identity-invalid', 'native-first-tls-rejection-failed', 'native-first-cleanup-failed',
  'native-first-private-diagnostics', 'native-first-inventory-invalid',
  'native-fixture-diagnostic-invalid',
  'native-metadata-framing-probe-failed',
  'native-first-framing-input-invalid', 'native-first-framing-request-failed', 'native-first-framing-shape',
  'native-framing-observation-invalid', 'native-first-framing-observation-mismatch',
  'native-first-corrected-tuple-mismatch',
])
const hash = value => createHash('sha256').update(value).digest('hex')
const hashValue = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value) && value.length === 64
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value)
const exactKeys = (value, keys) => object(value) && Object.keys(value).sort().join(',') === [...keys].sort().join(',')
const equal = (left, right) => JSON.stringify(left) === JSON.stringify(right)
const framingCases = Object.freeze([
  'resource-metadata-head', 'issuer-metadata-head', 'resource-get', 'resource-head',
  'bodyless-post', 'zero-length-post', 'fixed-length-post',
  'empty-length', 'whitespace-length', 'negative-length', 'nondecimal-length',
  'conflicting-lengths', 'length-and-transfer', 'chunked-post',
])

// Instrumentation is what must be absent, which is not the same as an empty
// execArgv: Node 22's test runner left it empty, but Node 24 seeds it with ~28
// internal defaults (--inspect-port, --cpu-prof-interval, --stack-trace-limit,
// ...). Asserting emptiness therefore fails on the Node major this repository
// pins in client/.nvmrc, while these activating flags are the real vector.
const instrumentationFlags = new Set([
  '--inspect', '--inspect-brk', '--inspect-wait', '--debug', '--debug-brk',
  '--cpu-prof', '--heap-prof', '--prof', '--trace-events-enabled', '--report-on-signal',
])

function argumentsFor(argv, env) {
  requireLive(env.FORMY_MCP_NATIVE_INGRESS_E2E === '1', 'native-first-opt-in-required')
  requireLive(argv.length === 1 && argv[0] === `--qualified-wiring=${wiring}`, 'native-first-options-invalid')
  requireLive(process.execArgv.every(argument => !instrumentationFlags.has(argument.split('=')[0])) && [
    'DEBUG', 'NODE_DEBUG', 'NODE_DEBUG_NATIVE', 'NODE_OPTIONS', 'NODE_EXTRA_CA_CERTS', 'SSLKEYLOGFILE', 'PWDEBUG',
  ].every(name => !env[name]) && env.NODE_TLS_REJECT_UNAUTHORIZED !== '0', 'native-first-instrumentation-forbidden')
  return { qualifiedWiringSha: wiring, ingressSourceSha: ingress }
}

function failure(error) {
  return error instanceof LiveFailure && failures.has(error.message) ? error.message : 'native-first-run-failed'
}

function failureDiagnostic(error) {
  const http = error instanceof LiveFailure ? error.httpDiagnostic : null
  const base = ['status', 'no_store', 'bytes', 'body_sha256']
  const comparison = ['zero_length_status', 'zero_length_no_store', 'zero_length_bytes', 'zero_length_body_sha256']
  if (exactKeys(http, base) || exactKeys(http, [...base, ...comparison])) {
    const prefixes = Object.hasOwn(http, 'zero_length_status') ? ['', 'zero_length_'] : ['']
    if (prefixes.every(prefix => Number.isInteger(http[`${prefix}status`]) && http[`${prefix}status`] >= 100
      && http[`${prefix}status`] <= 599 && typeof http[`${prefix}no_store`] === 'boolean'
      && Number.isInteger(http[`${prefix}bytes`]) && http[`${prefix}bytes`] >= 0 && http[`${prefix}bytes`] <= 262144
      && hashValue(http[`${prefix}body_sha256`]))
      && (prefixes.length === 1 || http.status === 400)) return { http_diagnostic: { ...http } }
  }
  const value = error instanceof LiveFailure ? error.diagnostic : null
  if ((!exactKeys(value, ['class_sha256', 'frames']) && !exactKeys(value, ['class_sha256', 'frames', 'queue_counts']))
    || !hashValue(value.class_sha256)
    || !Array.isArray(value.frames) || value.frames.length > 6
    || !value.frames.every(frame => exactKeys(frame, ['file_sha256', 'line']) && hashValue(frame.file_sha256)
      && Number.isInteger(frame.line) && frame.line > 0 && frame.line < 1000000)
    || (value.queue_counts !== undefined && (!exactKeys(value.queue_counts, ['total', 'registration', 'form_lifecycle', 'form_safety', 'unknown'])
      || !Object.values(value.queue_counts).every(count => Number.isInteger(count) && count >= 0 && count <= 65)))) return {}
  return { diagnostic: { class_sha256: value.class_sha256, frames: value.frames.map(frame => ({
    file_sha256: frame.file_sha256, line: frame.line,
  })), ...(value.queue_counts === undefined ? {} : { queue_counts: { ...value.queue_counts } }) } }
}

function metadataShape(resource, issuer, origin) {
  requireLive(exactKeys(resource, ['resource', 'authorization_servers', 'bearer_methods_supported', 'scopes_supported'])
    && resource.resource === `${origin}/mcp` && equal(resource.authorization_servers, [origin])
    && equal(resource.bearer_methods_supported, ['header'])
    && Array.isArray(resource.scopes_supported) && resource.scopes_supported.length > 1
    && resource.scopes_supported.length <= 256
    && resource.scopes_supported.every(scope => typeof scope === 'string' && /^[a-z][a-z.:_-]{1,79}$/.test(scope))
    && new Set(resource.scopes_supported).size === resource.scopes_supported.length
    && resource.scopes_supported[0] === 'mcp:use',
  'native-first-metadata-shape')
  requireLive(exactKeys(issuer, [
    'issuer', 'authorization_endpoint', 'token_endpoint', 'revocation_endpoint', 'registration_endpoint',
    'response_types_supported', 'grant_types_supported', 'token_endpoint_auth_methods_supported',
    'revocation_endpoint_auth_methods_supported', 'code_challenge_methods_supported',
    'scopes_supported', 'authorization_response_iss_parameter_supported',
  ]) && issuer.issuer === origin
    && ['authorization', 'token', 'revocation', 'registration'].every((name, index) =>
      issuer[`${name}_endpoint`] === `${origin}/mcp/oauth/${['authorize', 'token', 'revoke', 'register'][index]}`)
    && equal(issuer.response_types_supported, ['code'])
    && equal(issuer.grant_types_supported, ['authorization_code', 'refresh_token'])
    && equal(issuer.token_endpoint_auth_methods_supported, ['none', 'client_secret_basic', 'client_secret_post'])
    && equal(issuer.revocation_endpoint_auth_methods_supported, issuer.token_endpoint_auth_methods_supported)
    && equal(issuer.code_challenge_methods_supported, ['S256'])
    && equal(issuer.scopes_supported, resource.scopes_supported)
    && issuer.authorization_response_iss_parameter_supported === true, 'native-first-metadata-shape')
  return {
    resource_keys: Object.keys(resource).length, issuer_keys: Object.keys(issuer).length,
    advertised_scope_count: resource.scopes_supported.length,
    authorization_claim: 'metadata-only-not-client-eligibility',
    resource_sha256: hash(JSON.stringify(resource)), issuer_sha256: hash(JSON.stringify(issuer)),
  }
}

function descriptorShape(backend) {
  requireLive(backend.metadata.catalogue_kind === 'registered-contracts-not-credential-discovery'
    && backend.metadata.native_generation === 0 && backend.metadata.frontend === false
    && Array.isArray(backend.descriptors) && backend.descriptors.length > 0 && backend.descriptors.length <= 64
    && object(backend.tools) && !Object.hasOwn(backend.tools, 'operations.cancel')
    && ['submissions.export', 'operations.status', 'operations.result'].every(name => typeof backend.tools[name] === 'string'),
  'native-first-descriptor-shape')
  const names = new Set()
  for (const descriptor of backend.descriptors) {
    requireLive(exactKeys(descriptor, ['name', 'description', 'inputSchema', 'outputSchema', 'annotations'])
      && typeof descriptor.name === 'string' && /^formy_[a-z_]+$/.test(descriptor.name)
      && !names.has(descriptor.name) && typeof descriptor.description === 'string'
      && descriptor.description.length > 0 && descriptor.description.length <= 16384
      && object(descriptor.inputSchema) && descriptor.inputSchema.type === 'object'
      && object(descriptor.outputSchema) && descriptor.outputSchema.type === 'object'
      && exactKeys(descriptor.annotations, ['readOnlyHint', 'destructiveHint', 'idempotentHint', 'openWorldHint'])
      && Object.values(descriptor.annotations).every(value => typeof value === 'boolean'),
    'native-first-descriptor-shape')
    names.add(descriptor.name)
  }
  requireLive(Object.values(backend.tools).every(name => names.has(name))
    && Buffer.byteLength(JSON.stringify(backend.descriptors)) <= 262144, 'native-first-descriptor-shape')
  return {
    kind: 'registered-contracts-not-credential-discovery', descriptors: names.size,
    operations: Object.keys(backend.tools).length, cancellation_installed: false,
    descriptors_sha256: hash(JSON.stringify(backend.descriptors)),
  }
}

function framingScenario(name) {
  requireLive(framingCases.includes(name), 'native-first-framing-input-invalid')
  const payload = Buffer.from(JSON.stringify({
    jsonrpc: '2.0', id: 1, method: 'initialize',
    params: { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'native-framing-caf\u00e9', version: '1' } },
  }))
  const spec = {
    name, method: 'POST', path: '/mcp', body: Buffer.alloc(0), status: 400, kind: 'edge',
    headers: { Accept: 'application/json, text/event-stream', 'Accept-Encoding': 'identity', Connection: 'close',
      'Content-Type': 'application/json' },
  }
  if (name.endsWith('metadata-head')) {
    spec.method = 'HEAD'
    spec.path = name === 'resource-metadata-head' ? '/.well-known/oauth-protected-resource/mcp'
      : '/.well-known/oauth-authorization-server'
    spec.status = 200
    spec.kind = 'metadata'
  } else if (name === 'resource-get' || name === 'resource-head') {
    spec.method = name === 'resource-get' ? 'GET' : 'HEAD'
    spec.status = 405
    spec.kind = 'method'
  } else if (name === 'bodyless-post' || name === 'zero-length-post') {
    spec.kind = 'parse'
    if (name === 'zero-length-post') spec.headers['Content-Length'] = '0'
  } else if (name === 'fixed-length-post' || name === 'chunked-post' || name === 'length-and-transfer') {
    spec.body = payload
    if (name !== 'chunked-post') spec.headers['Content-Length'] = String(payload.length)
    if (name !== 'fixed-length-post') spec.headers['Transfer-Encoding'] = 'chunked'
    if (name !== 'length-and-transfer') { spec.status = 401; spec.kind = 'auth' }
  } else {
    spec.headers['Content-Length'] = {
      'empty-length': '', 'whitespace-length': ' ', 'negative-length': '-1',
      'nondecimal-length': '1.5', 'conflicting-lengths': ['0', '1'],
    }[name]
  }
  return spec
}

async function framingRequest(origin, ca, name) {
  const spec = framingScenario(name)
  const base = new URL(origin)
  requireLive(base.origin === origin && base.protocol === 'https:' && base.hostname === 'localhost'
    && Number(base.port) >= 1024 && Number(base.port) <= 65535 && !base.username && !base.password
    && spec.body.length <= 1024, 'native-first-framing-input-invalid')
  const fingerprint = new X509Certificate(ca).fingerprint256
  return new Promise((resolveRequest, reject) => {
    let settled = false, verified = false, bytes = 0, timer
    const chunks = []
    const finish = (failed, response) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      request.destroy()
      if (failed) reject(new LiveFailure('native-first-framing-request-failed'))
      else resolveRequest(response)
    }
    const request = https.request(new URL(spec.path, origin), {
      method: spec.method, headers: spec.headers, ca, servername: 'localhost', rejectUnauthorized: true,
      agent: false, maxHeaderSize: 16384, ALPNProtocols: ['http/1.1'],
      lookup(hostname, options, callback) {
        if (hostname !== 'localhost') callback(new LiveFailure('native-first-framing-request-failed'))
        else if (options?.all) callback(null, [{ address: '127.0.0.1', family: 4 }])
        else callback(null, '127.0.0.1', 4)
      },
    }, response => {
      if (!verified || response.headers['content-encoding'] && response.headers['content-encoding'] !== 'identity') {
        response.destroy()
        finish(true)
        return
      }
      response.once('error', () => finish(true))
      response.on('data', chunk => {
        bytes += chunk.length
        if (bytes > 262144) finish(true)
        else chunks.push(chunk)
      })
      response.once('end', () => {
        const headers = new Headers()
        for (const [key, value] of Object.entries(response.headers)) {
          if (typeof value === 'string') headers.set(key, value)
          else if (Array.isArray(value)) for (const item of value) headers.append(key, item)
        }
        finish(false, { status: response.statusCode, headers, body: Buffer.concat(chunks) })
      })
    })
    timer = setTimeout(() => finish(true), 10000)
    request.once('error', () => finish(true))
    request.once('socket', socket => socket.once('secureConnect', () => {
      verified = socket.authorized === true && socket.remoteAddress === '127.0.0.1'
        && socket.getPeerCertificate().fingerprint256 === fingerprint
      if (!verified) finish(true)
    }))
    if (name === 'bodyless-post') {
      request.removeHeader('Content-Length')
      request.removeHeader('Transfer-Encoding')
    }
    if (spec.headers['Transfer-Encoding'] === 'chunked') {
      request.write(spec.body.subarray(0, 1))
      request.end(spec.body.subarray(1))
    } else request.end(spec.body)
  })
}

function framingObservation(name, response, runId) {
  const spec = framingScenario(name)
  return {
    case: name, expected_status: spec.status, status: response.status,
    request_body_bytes: spec.body.length, request_body_sha256: hash(spec.body),
    response_body_bytes: response.body.length, response_body_sha256: hash(response.body),
    no_store: response.headers.get('cache-control')?.includes('no-store') === true,
    native_identity: response.headers.get('x-formy-mcp-native-run') === runId,
  }
}

function framingShape(name, response, origin, runId) {
  const spec = framingScenario(name)
  requireLive(response.status === spec.status && Buffer.isBuffer(response.body) && response.body.length <= 262144
    && response.headers.get('cache-control')?.includes('no-store') && !response.headers.has('set-cookie')
    && (spec.kind === 'edge' ? !response.headers.has('x-formy-mcp-native-run')
      : response.headers.get('x-formy-mcp-native-run') === runId), 'native-first-framing-shape')
  if (spec.kind === 'edge') return
  requireLive(response.headers.get('content-type')?.startsWith('application/json'), 'native-first-framing-shape')
  if (spec.kind === 'method') requireLive(response.headers.get('allow') === 'POST', 'native-first-framing-shape')
  if (spec.method === 'HEAD') {
    requireLive(response.body.length === 0, 'native-first-framing-shape')
    return
  }
  let body
  try { body = JSON.parse(response.body.toString('utf8')) } catch { throw new LiveFailure('native-first-framing-shape') }
  if (spec.kind === 'auth') {
    requireLive(equal(body, { error: 'invalid_token' })
      && response.headers.get('www-authenticate')?.startsWith('Bearer ')
      && response.headers.get('www-authenticate')?.includes(`${origin}/.well-known/oauth-protected-resource/mcp`),
    'native-first-framing-shape')
  } else {
    requireLive(equal(body, { jsonrpc: '2.0', error: spec.kind === 'method'
      ? { code: -32600, message: 'This MCP transport accepts POST only.' }
      : { code: -32700, message: 'Invalid JSON.' } }), 'native-first-framing-shape')
  }
}

function framingProgress(previous, observation, name) {
  const code = 'native-first-framing-observation-mismatch'
  requireLive(name === 'before-framing' ? previous === undefined : framingCases.includes(name) && previous !== undefined, code)
  requireLive(exactKeys(observation, ['file_bytes', 'file_sha256', 'samples'])
    && Number.isInteger(observation.file_bytes) && observation.file_bytes > 0 && observation.file_bytes <= 2048
    && hashValue(observation.file_sha256) && Array.isArray(observation.samples), code)
  const before = previous?.samples.length ?? 0
  const expected = name === 'fixed-length-post' ? 1 : name === 'chunked-post' ? 2 : before
  requireLive(observation.samples.length === expected
    && (name !== 'fixed-length-post' || before === 0) && (name !== 'chunked-post' || before === 1)
    && equal(observation.samples.slice(0, before), previous?.samples ?? []), code)
  const wire = JSON.stringify({ version: 1, samples: observation.samples })
  requireLive(Buffer.byteLength(wire) === observation.file_bytes && hash(wire) === observation.file_sha256, code)
  return { ...observation, matched_cases: ['fixed-length-post', 'chunked-post'].slice(0, expected) }
}

function requireCorrectedFramingPair(observation) {
  const code = 'native-first-corrected-tuple-mismatch'
  requireLive(exactKeys(observation, ['file_bytes', 'file_sha256', 'samples', 'matched_cases'])
    && equal(observation.matched_cases, ['fixed-length-post', 'chunked-post']), code)
  const expected = [1, 2].map(ordinal => ({
    ordinal, cgi_length_kind: 'decimal', cgi_length_value: 165,
    http_length_kind: ordinal === 1 ? 'decimal' : 'absent', http_length_value: ordinal === 1 ? 165 : null,
    header_length_kind: 'decimal', header_length_value: 165,
    raw_transfer_present: false, raw_transfer_chunked: false,
    header_transfer_present: false, header_transfer_chunked: false,
    body_bytes: 165, body_sha256: '3dae99669e0d074746df8bc1210bea63a7a919c9e90a9541c6c63158ac9e4b07',
    real_method: 'POST', effective_method: 'POST',
  }))
  requireLive(equal(observation.samples, expected), code)
  const wire = JSON.stringify({ version: 1, samples: expected })
  requireLive(observation.file_bytes === Buffer.byteLength(wire) && observation.file_sha256 === hash(wire), code)
}

async function runtimeInventory() {
  const list = async path => {
    try { return await readdir(path) } catch (error) {
      if (error.code === 'ENOENT') return []
      throw new LiveFailure('native-first-inventory-invalid')
    }
  }
  const runtime = (await list(join(root, '.e2e/mcp-live'))).sort()
  const sockets = (await list(join(root, '.e2e'))).filter(name => /^s[a-f0-9]{16}$/.test(name)).sort()
  requireLive(runtime.length <= 100 && sockets.length <= 100, 'native-first-inventory-invalid')
  return { runtime, sockets }
}

function processIdentity(pid) {
  requireLive(Number.isSafeInteger(pid) && pid > 1, 'native-first-identity-invalid')
  const args = ['-p', String(pid), '-o', 'uid=', '-o', 'lstart=', '-o', 'comm=']
  try {
    const text = execFileSync('/bin/ps', args, {
      env: processEnvironment(), encoding: 'utf8', timeout: 1000, maxBuffer: 16384,
      stdio: ['ignore', 'pipe', 'pipe'],
    }).trim()
    requireLive(text.startsWith(`${process.getuid()} `), 'native-first-identity-invalid')
    return text
  } catch (error) {
    if (error.status === 1) return null
    throw new LiveFailure('native-first-identity-invalid')
  }
}

async function serverIdentities(backend) {
  const result = []
  for (const [name, file] of [
    ['nginx', 'nginx.pid'], ['php-fpm', 'fpm.pid'], ['postgres', 'data/postmaster.pid'],
  ]) {
    const bytes = await readFile(join(backend.runtimePath, file))
    requireLive(bytes.length <= 4096, 'native-first-identity-invalid')
    const pid = Number(bytes.toString().split('\n')[0])
    const stamp = processIdentity(pid)
    requireLive(stamp !== null && stamp.includes(name), 'native-first-identity-invalid')
    result.push({ pid, stamp })
  }
  return result
}

function rejectTls(origin, ca, wrongPeer) {
  return new Promise((resolveReject, reject) => {
    let timer
    const request = https.request(`${origin}/.well-known/oauth-authorization-server`, {
      ...(wrongPeer ? { ca, servername: 'wrong-native-peer.invalid' } : {}),
      family: 4, agent: false, rejectUnauthorized: true, maxHeaderSize: 16384,
    }, response => {
      response.destroy()
      reject(new LiveFailure('native-first-tls-rejection-failed'))
    })
    request.once('close', () => clearTimeout(timer))
    request.on('error', error => {
      const expected = wrongPeer ? ['ERR_TLS_CERT_ALTNAME_INVALID']
        : ['DEPTH_ZERO_SELF_SIGNED_CERT', 'SELF_SIGNED_CERT_IN_CHAIN', 'UNABLE_TO_VERIFY_LEAF_SIGNATURE']
      if (expected.includes(error.code)) resolveReject()
      else reject(new LiveFailure('native-first-tls-rejection-failed'))
    })
    timer = setTimeout(() => request.destroy(new LiveFailure('native-first-tls-rejection-failed')), 2000)
    request.end()
  })
}

async function run(argv, env) {
  let phase = 'preflight'
  const reached = []
  const begin = performance.now()
  let backend, http, before, sourceCommit, identities = [], receipt, baseline, upstreamObservation, suppressed = 0
  const framing = []
  const originalConsole = new Map()
  for (const method of ['debug', 'info', 'log', 'warn', 'error']) {
    originalConsole.set(method, console[method])
    console[method] = () => { suppressed++ }
  }
  function enter(value) {
    requireLive(phases.has(value), 'native-first-identity-invalid')
    phase = value
    reached.push(value)
  }
  try {
    const options = argumentsFor(argv, env)
    requireLive(process.cwd() === root, 'native-first-options-invalid')
    sourceCommit = execFileSync('/usr/bin/git', ['rev-parse', 'HEAD'], {
      cwd: root, env: processEnvironment(), encoding: 'utf8', timeout: 5000, maxBuffer: 4096,
      stdio: ['ignore', 'pipe', 'pipe'],
    }).trim()
    requireLive(/^[a-f0-9]{40}$/.test(sourceCommit), 'native-first-identity-invalid')
    before = await runtimeInventory()
    const { startOwnedNativeBackend } = await import('./backend.mjs')
    const { createPinnedHttp } = await import('../mcp-consumer/support.mjs')
    backend = await startOwnedNativeBackend({ ...options, onPhase: enter })
    backend.healthy()
    requireLive(backend.metadata.wiring_commit === wiring && backend.metadata.ingress_commit === ingress
      && backend.metadata.ingress_source_sha256 === ingressHash
      && backend.metadata.source_commit === sourceCommit, 'native-first-identity-invalid')
    identities = await serverIdentities(backend)
    const runId = basename(backend.runtimePath)
    requireLive(/^[a-f0-9]{20}$/.test(runId) && backend.runtimePath === join(root, '.e2e/mcp-live', runId),
      'native-first-identity-invalid')
    http = createPinnedHttp({ origin: backend.origin, ca: backend.ca })
    enter('anonymous-surfaces')
    const request = async (path, init = {}) => {
      backend.healthy()
      const response = await http.fetch(new URL(path, backend.origin), init)
      requireLive(response.headers.get('x-formy-mcp-native-run') === runId
        && response.headers.get('cache-control')?.includes('no-store')
        && !response.headers.has('set-cookie'), 'native-first-identity-invalid')
      return response
    }
    const resource = await request('/.well-known/oauth-protected-resource/mcp')
    const issuer = await request('/.well-known/oauth-authorization-server')
    requireLive(resource.status === 200 && issuer.status === 200
      && resource.headers.get('content-type')?.startsWith('application/json')
      && issuer.headers.get('content-type')?.startsWith('application/json'), 'native-first-metadata-shape')
    const metadata = metadataShape(await resource.json(), await issuer.json(), backend.origin)
    for (const method of ['GET', 'POST']) {
      const response = await request('/mcp', method === 'POST' ? {
        method, headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
        body: '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-11-25","capabilities":{},"clientInfo":{"name":"anonymous-native-check","version":"1"}}}',
      } : {})
      const body = await response.json()
      requireLive(method === 'GET'
        ? response.status === 405 && response.headers.get('allow') === 'POST'
          && equal(body, { jsonrpc: '2.0', error: { code: -32600, message: 'This MCP transport accepts POST only.' } })
        : response.status === 401 && response.headers.get('www-authenticate')?.startsWith('Bearer ')
          && response.headers.get('www-authenticate')?.includes(`${backend.origin}/.well-known/oauth-protected-resource/mcp`)
          && equal(body, { error: 'invalid_token' }), 'native-first-anonymous-shape')
    }
    enter('registered-contracts')
    const contracts = descriptorShape(backend)
    enter('tls-rejection')
    await rejectTls(backend.origin, backend.ca, true)
    await rejectTls(backend.origin, backend.ca, false)
    backend.healthy()
    enter('private-scan')
    await backend.scanPrivateFiles()
    requireLive(suppressed === 0, 'native-first-private-diagnostics')
    const identitiesOnly = {}
    for (const key of ['ingress_source_sha256', 'generated_nginx_sha256', 'generated_fpm_sha256', 'binary_sha256',
      'provenance_sha256', 'fastcgi_params_sha256', 'tls_fingerprint', 'profile_fingerprint']) {
      requireLive(hashValue(backend.metadata[key]), 'native-first-identity-invalid')
      identitiesOnly[key] = backend.metadata[key]
    }
    baseline = {
      source_commit: backend.metadata.source_commit, qualified_wiring: wiring,
      ingress_commit: ingress, identities: identitiesOnly, owned_masters: identities.length,
      metadata, contracts, anonymous_get_status: 405, anonymous_post_status: 401,
      wrong_peer_rejected: true, untrusted_certificate_rejected: true, bootstrap_private_scan: true,
      native_generation: 0, modules: ['draft_authoring', 'form_lifecycle', 'submission_exports'],
      requests: http.requestCount(), product_audit_qualified: false, authenticated_behavior_qualified: false,
      browser_qualified: false, worker_executed: false,
    }
    enter('anonymous-framing')
    upstreamObservation = framingProgress(undefined, await backend.readFramingObservation(), 'before-framing')
    for (const name of framingCases) {
      backend.healthy()
      const response = await framingRequest(backend.origin, backend.ca, name)
      framing.push(framingObservation(name, response, runId))
      upstreamObservation = framingProgress(upstreamObservation, await backend.readFramingObservation(), name)
      framingShape(name, response, backend.origin, runId)
    }
    requireCorrectedFramingPair(upstreamObservation)
    backend.healthy()
    await backend.scanPrivateFiles()
    requireLive(suppressed === 0, 'native-first-private-diagnostics')
    receipt = { ok: true, ...baseline, framing, upstream_observation: upstreamObservation,
      corrected_tuple_verified: true, final_private_scan: true }
  } catch (error) {
    receipt = { ok: false, phase, failure: failure(error), ...failureDiagnostic(error),
      ...(baseline ? { completed_baseline: baseline, framing } : {}),
      ...(upstreamObservation ? { upstream_observation: upstreamObservation } : {}) }
  } finally {
    const failurePhase = phase
    enter('cleanup')
    let cleanupFailed = false
    try { if (http) await http.close() } catch { cleanupFailed = true }
    try {
      if (backend) {
        await backend.close()
        await backend.close()
        const exists = await lstat(backend.runtimePath).catch(error => {
          if (error.code === 'ENOENT') return null
          throw error
        })
        requireLive(exists === null && identities.every(({ pid, stamp }) => processIdentity(pid) !== stamp),
          'native-first-cleanup-failed')
      }
      receipt.owned_close_verified = Boolean(backend)
    } catch { cleanupFailed = true }
    try {
      if (before) {
        const after = await runtimeInventory()
        requireLive(equal(before, after), 'native-first-cleanup-failed')
        receipt.runtime_inventory_restored = true
      }
    } catch { cleanupFailed = true }
    if (cleanupFailed) {
      receipt = { ...receipt, ok: false, failed_phase: failurePhase, cleanup_failed: true }
    }
    for (const [method, original] of originalConsole) console[method] = original
  }
  return {
    ...receipt, ...(sourceCommit ? { source_commit: sourceCommit } : {}),
    phases: reached, elapsed_ms: Math.ceil(performance.now() - begin),
    suppressed_diagnostics: suppressed,
  }
}

// This entry point never acquires OAuth credentials, invokes tools, or starts a frontend.
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const receipt = await run(process.argv.slice(2), process.env)
  process.stdout.write(`${JSON.stringify(receipt)}\n`)
  process.exitCode = receipt.ok ? 0 : 1
}
