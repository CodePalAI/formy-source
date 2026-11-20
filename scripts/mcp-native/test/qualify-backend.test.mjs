import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import https from 'node:https'
import { registerHooks } from 'node:module'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { closeServer, listenLoopback, LiveFailure, localCertificate, processEnvironment } from '../../mcp-live/support.mjs'

const moduleUrl = new URL('../qualify-backend.mjs', import.meta.url)
const hook = registerHooks({
  load(url, context, next) {
    const loaded = next(url, context)
    return url === moduleUrl.href
      ? { ...loaded, source: `${loaded.source}\nexport { argumentsFor, failure, failureDiagnostic, metadataShape, descriptorShape, framingCases, framingScenario, framingRequest, framingObservation, framingShape, framingProgress, requireCorrectedFramingPair };` }
      : loaded
  },
})
const driver = await import(moduleUrl.href)
hook.deregister()
const wiring = '6adfb3e0aedab91140ab9cb573d5a9c3d91c4a34'
const ingress = '361530f15ca7e40364ea2324fc8e7950a093a6c9'
const origin = 'https://localhost:34567'

function metadata() {
  const resource = {
    resource: `${origin}/mcp`, authorization_servers: [origin],
    bearer_methods_supported: ['header'], scopes_supported: ['mcp:use', 'context.read'],
  }
  return [resource, {
    issuer: origin, authorization_endpoint: `${origin}/mcp/oauth/authorize`,
    token_endpoint: `${origin}/mcp/oauth/token`, revocation_endpoint: `${origin}/mcp/oauth/revoke`,
    registration_endpoint: `${origin}/mcp/oauth/register`, response_types_supported: ['code'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    token_endpoint_auth_methods_supported: ['none', 'client_secret_basic', 'client_secret_post'],
    revocation_endpoint_auth_methods_supported: ['none', 'client_secret_basic', 'client_secret_post'],
    code_challenge_methods_supported: ['S256'], scopes_supported: resource.scopes_supported,
    authorization_response_iss_parameter_supported: true,
  }]
}

test('first-run selection pins only the current wiring and corrected ingress', () => {
  assert.deepEqual(driver.argumentsFor([`--qualified-wiring=${wiring}`], { FORMY_MCP_NATIVE_INGRESS_E2E: '1' }),
    { qualifiedWiringSha: wiring, ingressSourceSha: ingress })
  for (const args of [[], ['--qualified-wiring=47ab'], [`--qualified-wiring=${wiring}`, '--original'],
    [`--qualified-wiring=${wiring}`, '--frontend'], [`--qualified-wiring=${wiring}\n`],
    [`--qualified-wiring=${wiring}`, '--ingress-source=57bf0176550f77d8cf97db8e1c8f267dac60d626']]) {
    assert.throws(() => driver.argumentsFor(args, { FORMY_MCP_NATIVE_INGRESS_E2E: '1' }),
      { message: 'native-first-options-invalid' })
  }
  assert.throws(() => driver.argumentsFor([`--qualified-wiring=${wiring}`], {}), { message: 'native-first-opt-in-required' })
})

test('instrumentation and TLS bypasses cannot be part of the first run', () => {
  for (const key of ['DEBUG', 'NODE_DEBUG', 'NODE_DEBUG_NATIVE', 'NODE_OPTIONS', 'NODE_EXTRA_CA_CERTS', 'SSLKEYLOGFILE', 'PWDEBUG']) {
    assert.throws(() => driver.argumentsFor([`--qualified-wiring=${wiring}`],
      { FORMY_MCP_NATIVE_INGRESS_E2E: '1', [key]: 'private' }), { message: 'native-first-instrumentation-forbidden' })
  }
  assert.throws(() => driver.argumentsFor([`--qualified-wiring=${wiring}`],
    { FORMY_MCP_NATIVE_INGRESS_E2E: '1', NODE_TLS_REJECT_UNAUTHORIZED: '0' }), { message: 'native-first-instrumentation-forbidden' })
})

test('failure output permits exact safe codes but never raw private diagnostic content', () => {
  assert.equal(driver.failure(new LiveFailure('native-locked-dependencies-not-restored')), 'native-locked-dependencies-not-restored')
  assert.equal(driver.failure(new Error('private-key-password')), 'native-first-run-failed')
  assert.equal(driver.failure(new LiveFailure('private-key-password')), 'native-first-run-failed')
  assert.equal(driver.failure({ message: 'native-fpm-check-failed' }), 'native-first-run-failed')
})

test('only a closed bounded diagnostic can cross the receipt boundary', () => {
  const error = new LiveFailure('native-fixture-action-failed')
  const value = { class_sha256: 'a'.repeat(64), frames: [{ file_sha256: 'b'.repeat(64), line: 12 }] }
  error.diagnostic = value
  assert.deepEqual(driver.failureDiagnostic(error), { diagnostic: value })
  const withCounts = { ...value, queue_counts: { total: 9, registration: 2, form_lifecycle: 4, form_safety: 3, unknown: 0 } }
  error.diagnostic = withCounts
  assert.deepEqual(driver.failureDiagnostic(error), { diagnostic: withCounts })
  for (const invalid of [
    { ...value, message: 'private' }, { ...value, frames: [...value.frames, { args: ['private'] }] },
    { ...value, frames: [{ file_sha256: 'b'.repeat(64), line: 0 }] },
    { ...value, frames: Array(7).fill(value.frames[0]) }, { ...value, class_sha256: 'private' },
    { ...withCounts, queue_counts: { ...withCounts.queue_counts, unknown: 'private' } },
    { ...withCounts, queue_counts: { ...withCounts.queue_counts, total: 66 } },
  ]) {
    error.diagnostic = invalid
    assert.deepEqual(driver.failureDiagnostic(error), {})
  }
})
test('HTTP diagnostics expose only bounded status counts flags and hashes', () => {
  const error = new LiveFailure('native-resource-metadata-unavailable')
  const value = {
    status: 400, no_store: true, bytes: 27, body_sha256: 'a'.repeat(64),
    zero_length_status: 200, zero_length_no_store: true, zero_length_bytes: 2048,
    zero_length_body_sha256: 'b'.repeat(64),
  }
  error.httpDiagnostic = value
  assert.deepEqual(driver.failureDiagnostic(error), { http_diagnostic: value })
  for (const invalid of [
    { ...value, body: 'private' }, { ...value, bytes: 262145 }, { ...value, status: 500 },
    { ...value, zero_length_no_store: 'private' }, { ...value, zero_length_body_sha256: 'private' },
  ]) {
    error.httpDiagnostic = invalid
    assert.deepEqual(driver.failureDiagnostic(error), {})
  }
})

test('metadata checks return only public-shape counts hashes and an explicit eligibility limitation', () => {
  const receipt = driver.metadataShape(...metadata(), origin)
  assert.equal(receipt.resource_keys, 4)
  assert.equal(receipt.issuer_keys, 12)
  assert.equal(receipt.advertised_scope_count, 2)
  assert.equal(receipt.authorization_claim, 'metadata-only-not-client-eligibility')
  assert.match(receipt.resource_sha256, /^[a-f0-9]{64}$/)
  assert.match(receipt.issuer_sha256, /^[a-f0-9]{64}$/)
  assert.equal(JSON.stringify(receipt).includes(origin), false)
})

for (const [name, alter] of [
  ['wrong resource', (r, i) => { r.resource += '/other' }],
  ['wrong issuer', (r, i) => { i.issuer += '/other' }],
  ['external token endpoint', (r, i) => { i.token_endpoint = 'https://external.example/token' }],
  ['CIMD widening', (r, i) => { i.client_id_metadata_document_supported = true }],
  ['missing issuer binding', (r, i) => { i.authorization_response_iss_parameter_supported = false }],
  ['non-S256 method', (r, i) => { i.code_challenge_methods_supported = ['plain'] }],
  ['missing revocation method', (r, i) => { delete i.revocation_endpoint_auth_methods_supported }],
  ['duplicate scope', (r, i) => { r.scopes_supported.push('context.read') }],
  ['array issuer', (r, i) => { i.issuer = [origin] }],
]) {
  test(`metadata shape rejects ${name}`, () => {
    const [resource, issuer] = metadata()
    alter(resource, issuer)
    assert.throws(() => driver.metadataShape(resource, issuer, origin), { message: 'native-first-metadata-shape' })
  })
}

function backend() {
  return {
    metadata: { catalogue_kind: 'registered-contracts-not-credential-discovery', native_generation: 0, frontend: false },
    tools: {
      'submissions.export': 'formy_export_submissions',
      'operations.status': 'formy_operation_status', 'operations.result': 'formy_operation_result',
    },
    descriptors: ['formy_export_submissions', 'formy_operation_status', 'formy_operation_result'].map(name => ({
      name, description: 'Unit-only descriptor shape.',
      inputSchema: { type: 'object' }, outputSchema: { type: 'object' },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    })),
  }
}

test('registered descriptor shape is labelled separately from credential discovery', () => {
  const receipt = driver.descriptorShape(backend())
  assert.equal(receipt.kind, 'registered-contracts-not-credential-discovery')
  assert.equal(receipt.cancellation_installed, false)
  assert.equal(receipt.descriptors, 3)
  assert.equal(receipt.operations, 3)
  assert.match(receipt.descriptors_sha256, /^[a-f0-9]{64}$/)
})

for (const [name, alter] of [
  ['cancellation', b => { b.tools['operations.cancel'] = 'formy_cancel_operation' }],
  ['generation', b => { b.metadata.native_generation = 1 }],
  ['frontend', b => { b.metadata.frontend = true }],
  ['credential discovery claim', b => { b.metadata.catalogue_kind = 'visible-tools' }],
  ['duplicate descriptors', b => { b.descriptors.push(b.descriptors[0]) }],
  ['missing descriptor', b => { b.descriptors.pop() }],
  ['absent output', b => { delete b.descriptors[0].outputSchema }],
  ['nonboolean annotation', b => { b.descriptors[0].annotations.readOnlyHint = 'false' }],
]) {
  test(`registered shape rejects ${name}`, () => {
    const candidate = backend()
    alter(candidate)
    assert.throws(() => driver.descriptorShape(candidate), { message: 'native-first-descriptor-shape' })
  })
}

test('actual entrypoint rejects missing opt-in without importing or launching a backend', () => {
  const result = spawnSync(process.execPath, [fileURLToPath(moduleUrl), '--private-canary'], {
    env: { PATH: process.env.PATH, FORMY_MCP_NATIVE_INGRESS_E2E: '' },
    encoding: 'utf8', timeout: 10000, maxBuffer: 16384,
  })
  assert.equal(result.status, 1)
  assert.equal(result.stderr, '')
  assert.equal(result.stdout.includes('private-canary'), false)
  const receipt = JSON.parse(result.stdout)
  assert.equal(receipt.ok, false)
  assert.equal(receipt.phase, 'preflight')
  assert.equal(receipt.failure, 'native-first-opt-in-required')
  assert.equal(receipt.owned_close_verified, false)
  assert.deepEqual(receipt.phases, ['cleanup'])
  assert.equal(receipt.suppressed_diagnostics, 0)
})

test('anonymous framing cases are closed and retain exact UTF-8 octet lengths', () => {
  assert.deepEqual(driver.framingCases.map(name => driver.framingScenario(name).status),
    [200, 200, 405, 405, 400, 400, 401, 400, 400, 400, 400, 400, 400, 401])
  const fixed = driver.framingScenario('fixed-length-post')
  assert.equal(fixed.headers['Content-Length'], String(fixed.body.length))
  assert.equal(fixed.body.length, fixed.body.toString('utf8').length + 1)
  assert.equal(createHash('sha256').update(fixed.body).digest('hex'),
    '3dae99669e0d074746df8bc1210bea63a7a919c9e90a9541c6c63158ac9e4b07')
  assert.equal(JSON.parse(fixed.body).params.clientInfo.name, 'native-framing-caf\u00e9')
  assert.deepEqual(fixed.body, driver.framingScenario('chunked-post').body)
  assert.equal(driver.framingScenario('bodyless-post').headers['Content-Length'], undefined)
  assert.equal(driver.framingScenario('zero-length-post').headers['Content-Length'], '0')
  assert.throws(() => driver.framingScenario('private-selector'), { message: 'native-first-framing-input-invalid' })
})

function methodBody() {
  return Buffer.from(JSON.stringify({
    jsonrpc: '2.0', error: { code: -32600, message: 'This MCP transport accepts POST only.' },
  }))
}

test('method and framing assertions cannot mistake an application or framing rejection for authentication', () => {
  const runId = '1'.repeat(20)
  const response = {
    status: 405, body: methodBody(),
    headers: new Headers({ 'Content-Type': 'application/json', 'Cache-Control': 'no-store',
      'X-Formy-Mcp-Native-Run': runId, Allow: 'POST' }),
  }
  driver.framingShape('resource-get', response, origin, runId)
  const fail = value => assert.throws(() => driver.framingShape('resource-get', value, origin, runId),
    { message: 'native-first-framing-shape' })
  fail({ ...response, status: 401 })
  fail({ ...response, body: Buffer.from('{"error":"invalid_token"}') })
  fail({ ...response, headers: new Headers({ 'Cache-Control': 'no-store' }) })
  assert.throws(() => driver.framingShape('resource-head', response, origin, runId),
    { message: 'native-first-framing-shape' })
  driver.framingShape('resource-head', { ...response, body: Buffer.alloc(0) }, origin, runId)
  assert.throws(() => driver.framingShape('fixed-length-post', { ...response, status: 400 }, origin, runId),
    { message: 'native-first-framing-shape' })
  assert.throws(() => driver.framingShape('empty-length', { ...response, status: 400 }, origin, runId),
    { message: 'native-first-framing-shape' })
  const observation = driver.framingObservation('resource-get', { ...response, body: Buffer.from('private-canary') }, runId)
  assert.equal(observation.status, 405)
  assert.equal(observation.response_body_bytes, 14)
  assert.equal(JSON.stringify(observation).includes('private-canary'), false)
})

test('sample progress correlates only the fixed pair without losing the original failing expectation', () => {
  const sample = ordinal => ({
    ordinal, cgi_length_kind: 'decimal', cgi_length_value: 165,
    http_length_kind: 'decimal', http_length_value: 165, header_length_kind: 'decimal', header_length_value: 165,
    raw_transfer_present: false, raw_transfer_chunked: false, header_transfer_present: false, header_transfer_chunked: false,
    body_bytes: 165, body_sha256: '3dae99669e0d074746df8bc1210bea63a7a919c9e90a9541c6c63158ac9e4b07',
    real_method: 'POST', effective_method: 'POST',
  })
  const observed = samples => {
    const wire = JSON.stringify({ version: 1, samples })
    return { file_bytes: Buffer.byteLength(wire), file_sha256: createHash('sha256').update(wire).digest('hex'), samples }
  }
  const initial = driver.framingProgress(undefined, observed([]), 'before-framing')
  assert.deepEqual(initial.matched_cases, [])
  const fixed = driver.framingProgress(initial, observed([sample(1)]), 'fixed-length-post')
  assert.deepEqual(fixed.matched_cases, ['fixed-length-post'])
  const edge = driver.framingProgress(fixed, observed([sample(1)]), 'length-and-transfer')
  const pair = driver.framingProgress(edge, observed([sample(1), sample(2)]), 'chunked-post')
  assert.deepEqual(pair.matched_cases, ['fixed-length-post', 'chunked-post'])
  assert.equal(driver.framingScenario('chunked-post').status, 401)
  for (const [previous, observation, name] of [
    [undefined, observed([sample(1)]), 'before-framing'],
    [initial, observed([sample(1)]), 'resource-get'],
    [initial, observed([sample(1)]), 'private-selector'],
    [fixed, observed([sample(1)]), 'fixed-length-post'],
    [initial, observed([sample(1), sample(2)]), 'chunked-post'],
    [fixed, observed([sample(1)]), 'chunked-post'],
    [fixed, observed([sample(1), sample(2), sample(3)]), 'chunked-post'],
    [fixed, observed([{ ...sample(1), cgi_length_value: 164 }, sample(2)]), 'chunked-post'],
    [initial, { ...observed([sample(1)]), path: 'private-canary' }, 'fixed-length-post'],
    [initial, { ...observed([sample(1)]), file_bytes: 2049 }, 'fixed-length-post'],
    [initial, { ...observed([sample(1)]), file_sha256: 'a'.repeat(64) }, 'fixed-length-post'],
  ]) {
    assert.throws(() => driver.framingProgress(previous, observation, name),
      { message: 'native-first-framing-observation-mismatch' })
  }
})

function correctedObservation() {
  return fingerprintObservation({
    samples: [1, 2].map(ordinal => ({
      ordinal, cgi_length_kind: 'decimal', cgi_length_value: 165,
      http_length_kind: ordinal === 1 ? 'decimal' : 'absent', http_length_value: ordinal === 1 ? 165 : null,
      header_length_kind: 'decimal', header_length_value: 165,
      raw_transfer_present: false, raw_transfer_chunked: false,
      header_transfer_present: false, header_transfer_chunked: false,
      body_bytes: 165, body_sha256: '3dae99669e0d074746df8bc1210bea63a7a919c9e90a9541c6c63158ac9e4b07',
      real_method: 'POST', effective_method: 'POST',
    })),
    matched_cases: ['fixed-length-post', 'chunked-post'],
  })
}

function fingerprintObservation(value) {
  const wire = JSON.stringify({ version: 1, samples: value.samples })
  return { ...value, file_bytes: Buffer.byteLength(wire), file_sha256: createHash('sha256').update(wire).digest('hex') }
}

test('corrected success requires the exact two unmodified source tuples and body digest', () => {
  const observation = correctedObservation()
  const before = JSON.stringify(observation)
  driver.requireCorrectedFramingPair(observation)
  assert.equal(JSON.stringify(observation), before)
  const changes = [
    value => { value.samples[0].http_length_kind = 'absent'; value.samples[0].http_length_value = null },
    value => { value.samples[1].http_length_kind = 'decimal'; value.samples[1].http_length_value = 165 },
    value => { value.samples[1].cgi_length_kind = 'empty'; value.samples[1].cgi_length_value = null },
    value => { value.samples[1].cgi_length_value = 164 },
    value => { value.samples[1].header_length_value = '165' },
    value => { value.samples[1].header_length_kind = 'absent'; value.samples[1].header_length_value = null },
    value => { value.samples[1].body_bytes = 166 },
    value => { value.samples[1].body_sha256 = 'a'.repeat(64) },
    value => { value.samples[1].real_method = 'GET' },
    value => { value.samples[1].effective_method = 'PUT' },
    value => { value.samples[1].private = 'canary' },
    value => { value.samples.reverse() },
    value => { value.samples.pop() },
    value => { value.matched_cases.reverse() },
    value => { value.private = 'canary' },
  ]
  for (const index of [0, 1]) {
    for (const field of ['raw_transfer_present', 'raw_transfer_chunked', 'header_transfer_present', 'header_transfer_chunked']) {
      changes.push(value => { value.samples[index][field] = true })
    }
  }
  for (const change of changes) {
    const candidate = correctedObservation()
    change(candidate)
    assert.throws(() => driver.requireCorrectedFramingPair(fingerprintObservation(candidate)),
      { message: 'native-first-corrected-tuple-mismatch' })
  }
  for (const change of [{ file_bytes: observation.file_bytes + 1 }, { file_sha256: 'a'.repeat(64) }]) {
    assert.throws(() => driver.requireCorrectedFramingPair({ ...observation, ...change }),
      { message: 'native-first-corrected-tuple-mismatch' })
  }
})

test('owned TLS fixture observes actual absent, fixed, invalid and chunked HTTP framing bytes', { timeout: 30000 }, async () => {
  const tls = await localCertificate(processEnvironment())
  const wrong = await localCertificate(processEnvironment())
  const runId = '1'.repeat(20)
  const wires = [], bodies = []
  const server = https.createServer(tls, (request, response) => {
    const chunks = []
    request.on('data', chunk => chunks.push(chunk))
    request.on('end', () => {
      const body = Buffer.concat(chunks)
      bodies.push(body)
      response.setHeader('X-Formy-Mcp-Native-Run', runId)
      response.setHeader('Cache-Control', 'no-store')
      response.setHeader('Content-Type', 'application/json')
      if (request.url.startsWith('/.well-known/')) return response.end('{}')
      if (request.method !== 'POST') {
        response.setHeader('Allow', 'POST')
        response.writeHead(405)
        return response.end(methodBody())
      }
      if (body.length === 0) {
        response.writeHead(400)
        return response.end('{"jsonrpc":"2.0","error":{"code":-32700,"message":"Invalid JSON."}}')
      }
      response.setHeader('WWW-Authenticate', `Bearer resource_metadata="https://localhost:${server.address().port}/.well-known/oauth-protected-resource/mcp"`)
      response.writeHead(401)
      response.end('{"error":"invalid_token"}')
    })
  })
  server.on('secureConnection', socket => {
    const chunks = []
    wires.push(chunks)
    socket.on('data', chunk => chunks.push(Buffer.from(chunk)))
  })
  server.on('clientError', (_error, socket) => {
    if (!socket.destroyed) socket.end('HTTP/1.1 400 Bad Request\r\nCache-Control: no-store\r\nContent-Length: 4\r\nConnection: close\r\n\r\nedge')
  })
  try {
    await listenLoopback(server)
    const address = `https://localhost:${server.address().port}`
    for (const name of driver.framingCases) {
      const spec = driver.framingScenario(name)
      const previous = wires.length
      const response = await driver.framingRequest(address, tls.cert, name)
      driver.framingShape(name, response, address, runId)
      assert.equal(wires.length, previous + 1)
      const wire = Buffer.concat(wires.at(-1))
      assert.ok(wire.length <= 2048)
      const split = wire.indexOf('\r\n\r\n')
      assert.ok(split > 0)
      const headers = wire.subarray(0, split).toString('ascii')
      const body = wire.subarray(split + 4)
      assert.ok(headers.startsWith(`${spec.method} ${spec.path} HTTP/1.1\r\n`))
      for (const [key, value] of Object.entries(spec.headers)) {
        for (const item of Array.isArray(value) ? value : [value]) assert.ok(`${headers}\r\n`.includes(`${key}: ${item}\r\n`))
      }
      if (!Object.hasOwn(spec.headers, 'Content-Length')) assert.equal(/content-length:/i.test(headers), false)
      if (!Object.hasOwn(spec.headers, 'Transfer-Encoding')) assert.equal(/transfer-encoding:/i.test(headers), false)
      if (spec.headers['Transfer-Encoding'] === 'chunked') {
        assert.deepEqual(body, Buffer.concat([
          Buffer.from('1\r\n'), spec.body.subarray(0, 1),
          Buffer.from(`\r\n${(spec.body.length - 1).toString(16)}\r\n`), spec.body.subarray(1),
          Buffer.from('\r\n0\r\n\r\n'),
        ]))
      } else assert.deepEqual(body, spec.body)
      if (spec.kind !== 'edge') assert.deepEqual(bodies.at(-1), spec.body)
    }
    const count = bodies.length
    await assert.rejects(driver.framingRequest(address, wrong.cert, 'resource-metadata-head'),
      { message: 'native-first-framing-request-failed' })
    assert.equal(bodies.length, count)
    await assert.rejects(driver.framingRequest('https://external.invalid:34567', tls.cert, 'bodyless-post'),
      { message: 'native-first-framing-input-invalid' })
  } finally {
    await closeServer(server)
  }
})
