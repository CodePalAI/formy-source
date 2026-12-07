import assert from 'node:assert/strict'
import childProcess, { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { EventEmitter } from 'node:events'
import fs, { readFile } from 'node:fs/promises'
import https from 'node:https'
import { registerHooks, syncBuiltinESMExports } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { performance } from 'node:perf_hooks'
import { Writable } from 'node:stream'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { closeServer, createRuntime, listenLoopback, LiveFailure, localCertificate, privateStep, processEnvironment, removeRuntime } from '../../mcp-live/support.mjs'
import { NativeHarnessFailure } from '../frontend.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..')
const moduleUrl = new URL('../backend.mjs', import.meta.url)
const frontendUrl = new URL('../frontend.mjs', import.meta.url).href
const frontendUnit = {
  epoch: () => Object.freeze({ revision: 0, transitioning: false }),
  inspect: async () => inventory(0),
  scan: async () => Object.freeze({ ...inventory(0), private_matches: 0 }),
}
globalThis.__nativeBackendFrontendUnit = frontendUnit
function productionSection(source, start, end) {
  assert.equal(source.split(start).length, 2, 'The production section must remain unique')
  assert.equal(source.split(end).length, 2, 'The production boundary must remain unique')
  const position = source.indexOf(start)
  const until = source.indexOf(end, position)
  assert.ok(until > position, 'The production section must remain bounded')
  return source.slice(position, until)
}

function cleanupUnitBinding(source) {
  const section = (start, end) => productionSection(source, start, end)
  // Bind the exact production closures without entering native startup or replacing cleanup behavior.
  return `
    function bindNativeCloseFixture(runtime, socketDirectory, directoryIdentity, primaryFailure, unit = {}) {
      const browser = unit.browser ?? true, owner = processOwner(browser), clock = startupClock(browser ? 'approval-browser' : 'none');
      const deadline = clock.deadline(), monitorFailure = undefined;
      const scanReady = true, socketOwned = true, socket = join(socketDirectory, 'f');
      const inspection = unit.inspection ?? Promise.resolve(), frontendPrivateValues = new Set();
      const startupTimer = undefined, caseTimer = undefined, monitor = undefined;
      const frontendStart = unit.frontendStart, readiness = unit.readiness, framingExpected = false, framingIdentity = undefined;
      const socketIdentity = undefined, port = undefined, pgPort = undefined;
      let closing, frontend, interrupted = false, privateValues = ['synthetic-final-scan-private-canary'];
      ${section('  const cleanup = browser ? cleanupClock() : null\n', '  const interruptedHandler = () => {')}
      ${section('  const interruptedHandler = () => {', '  const timedOut = () => {')}
      ${section('  function rememberFrontendSecrets() {', '  function healthy() {\n    if (primaryFailure)')}
      ${section('  function healthy() {\n    if (primaryFailure)', '  function remaining(')}
      ${section('  async function scan(scanFrontend = true) {', '  async function browserInspection(')}
      ${section('  async function browserInspection(', '  function close() {')}
      ${section('  function close() {', '\n  try {\n    const toolReceipt = await verifiedTools()')}
      async function observeFrontendStartup() {
        try {
          ${section('      try { frontend = await frontendStart } catch (error) {', '\n      healthy()\n      requireLive(frontend?.buildReceipt')}
        } catch (error) {
          ${section('    if (!browser) {\n      await close()', '\n    throw stampCleanup(primaryFailure)\n  }\n}')}
          throw stampCleanup(primaryFailure);
        }
      }
      async function observeFinalScan() {
        ${section('    await scan()\n', '    clearTimeout(startupTimer)\n    deadline = clock.finish()')}
      }
      return Object.freeze({
        owner, clock, interruptedHandler, observeFrontendStartup, observeFinalScan,
        cleanupDeadline: () => cleanup?.deadline(),
        comparisons: () => Object.freeze([...privateValues]),
        privateComparisons: () => Object.freeze([...frontendPrivateValues]),
        ${section('      healthy: browser ? () => browserInspection() : healthy,', '      readFramingObservation:')}
        ${section('      close,', '\n    }\n  } catch (error) {')}
      });
    }
    export { bindNativeCloseFixture };
  `
}

function healthUnitBinding(source) {
  const section = (start, end) => productionSection(source, start, end)
  return `
    const observedHealthBudget = composedBudget;
    function bindNativeHealthFixture(runtime, browser) {
      const owner = processOwner(), deadline = performance.now() + limits.caseMs;
      const cleanup = browser ? cleanupClock() : null;
      const frontend = undefined, socketIdentity = undefined, framingIdentity = undefined;
      const frontendPrivateValues = new Set(), privateValues = ['synthetic-measurement-private-canary'];
      let primaryFailure, closing, monitorFailure, interrupted = false, interruptions = 0;
      const interruptedHandler = () => { interrupted = true; interruptions++; owner.interrupt(); };
      const measurements = [];
      const composedBudget = (...args) => observedHealthBudget(...args).then(value => {
        measurements.push(value);
        return value;
      });
      ${section('  function rememberFrontendSecrets() {', '  function healthy() {\n    if (primaryFailure)')}
      ${section('  function healthy() {\n    if (primaryFailure)', '  function remaining(')}
      ${section('  async function scan(scanFrontend = true) {', '  async function browserInspection(')}
      ${section('  async function browserInspection(', '  function close() {')}
      ${section('  function stampCleanup(error) {', '  function adoptFrontendCleanup(error) {')}
      const methods = Object.freeze({
        ${section('      healthy: browser ? () => browserInspection() : healthy,', '      readFramingObservation:')}
      });
      return Object.freeze({ methods, owner, measurements, browserInspection, interruptions: () => interruptions });
    }
    export { bindNativeHealthFixture };
  `
}
const hook = registerHooks({
  resolve(specifier, context, next) {
    if (context.parentURL === moduleUrl.href && specifier === './frontend.mjs') {
      return { url: 'native-backend-unit:frontend', shortCircuit: true }
    }
    return next(specifier, context)
  },
  load(url, context, next) {
    if (url === 'native-backend-unit:frontend') return {
      format: 'module', shortCircuit: true,
      source: `export { NativeHarnessFailure } from ${JSON.stringify(frontendUrl)};
        export const getFrontendOutputRevision = () => globalThis.__nativeBackendFrontendUnit.epoch();
        export const inspectFrontendOutputs = () => globalThis.__nativeBackendFrontendUnit.inspect();
        export const scanFrontendOutputs = values => globalThis.__nativeBackendFrontendUnit.scan(values);
        export const closeOwnedNativeFrontend = promise => globalThis.__nativeBackendFrontendUnit.close(promise);
        export const stopOwnedNativeFrontend = (promise, until) => globalThis.__nativeBackendFrontendUnit.stop(promise, until);
        export const retainedNativeFrontendCleanupUntil = promise => globalThis.__nativeBackendFrontendUnit.until(promise);`,
    }
    const loaded = next(url, context)
    if (url === moduleUrl.href) return {
      ...loaded,
      source: `${loaded.source}\nexport { options, safePath, nginxConfiguration, frontendOverlay, serverEnvironment, surfaceEnvironment, fpmConfiguration, workerReceipt, processOwner, treeBudget, runtimeCensus, combinedBudget, composedBudget, frontendInventory, frontendContract, startupClock, beforeDeadline, masterPidReady, metadataFailure, explicitZeroLengthMetadata, framingArtifact, readFramingObservation, limits, browserLimits, ingressProfiles };\n${cleanupUnitBinding(String(loaded.source))}\n${healthUnitBinding(String(loaded.source))}`,
    }
    return loaded
  },
})
const native = await import(moduleUrl.href)
hook.deregister()

// A retainable owner signals a process only while `ps -o lstart= -o comm=` still reads as it
// did when spawn() returned. On Linux a process's comm is its main thread's name, and Node
// renames that thread at startup (uv_thread_setname("MainThread")): a Node fixture reads as
// the spawning thread's name until exec finishes, then as "node", then as "MainThread". A stamp
// taken in between never matches again, so retained stop rightly refuses to stop the fixture
// and the test waits out its whole deadline. Starting the Node fixtures through a link named
// after this process's own comm, which this same Node binary set, keeps one name from fork
// onward. Elsewhere `ps` reports the executable path, which does not change.
const fixtureNode = await (async () => {
  let name
  try { name = (await readFile('/proc/self/comm', 'utf8')).trim() } catch (error) {
    if (error.code === 'ENOENT') return process.execPath
    throw error
  }
  assert.match(name, /^[\w-][\w.-]{0,14}$/, 'This process comm must be usable as a link name')
  const directory = await fs.mkdtemp(join(tmpdir(), 'formy-native-node-'))
  after(() => fs.rm(directory, { recursive: true, force: true }))
  await fs.symlink(process.execPath, join(directory, name))
  return join(directory, name)
})()

const wiring = '47ab8f96d66bae0d8620d6c8f25e60581131970e'
const original = '5da532ae52f7a807967099b3f26aeec16576ce57'
const corrected = '57bf0176550f77d8cf97db8e1c8f267dac60d626'
const buffered = '361530f15ca7e40364ea2324fc8e7950a093a6c9'
const selected = { qualifiedWiringSha: wiring, ingressSourceSha: corrected }
const runtime = { root, path: join(root, '.e2e/mcp-live/11111111111111111111'), id: '11111111111111111111' }
const socket = join(root, '.e2e/s1111111111111111/f')
const origin = 'https://localhost:35467'
const secrets = Object.fromEntries([
  'appKey', 'frontSecret', 'dbPassword', 'jwtSecret', 'privateKey', 'publicKey', 'encryptionKey', 'cursorKey',
].map(name => [name, `synthetic-private-${name}-not-for-a-server`]))
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex')

function inventory(revision, totals = [[0, 0], [0, 0], [0, 0]], witnesses = {}) {
  const { dist_alias = null, runtime: owned = null } = witnesses
  const counts = [...totals, [dist_alias === null ? 0 : 1, dist_alias?.bytes ?? 0]]
  return Object.freeze({
    schema_version: 2, revision, transitioning: false, entries: counts.reduce((sum, value) => sum + value[0], 0),
    bytes: counts.reduce((sum, value) => sum + value[1], 0), dist_alias, runtime: owned,
    outputs: Object.freeze(['client/.nuxt', 'client/.output', 'client/data/seo/lastmod.generated.json', 'client/dist']
      .map((path, index) => Object.freeze({
        path, present: counts[index][0] > 0, entries: counts[index][0], bytes: counts[index][1],
      }))),
  })
}

function aliasWitness(path, target, extra = {}) {
  return Object.freeze({
    path, device: 1, inode: 2, uid: process.getuid(), nlink: 1, target, bytes: Buffer.byteLength(target), ...extra,
  })
}

function runtimeWitness(owned = runtime, generated = null, backup = null) {
  return Object.freeze({ id: owned.id, generated_parent: generated, dist_backup: backup })
}

function framingSample(ordinal) {
  return {
    ordinal, cgi_length_kind: 'decimal', cgi_length_value: 165,
    http_length_kind: 'absent', http_length_value: null,
    header_length_kind: 'decimal', header_length_value: 165,
    raw_transfer_present: true, raw_transfer_chunked: true,
    header_transfer_present: true, header_transfer_chunked: true,
    body_bytes: 165, body_sha256: '3dae99669e0d074746df8bc1210bea63a7a919c9e90a9541c6c63158ac9e4b07',
    real_method: 'POST', effective_method: 'POST',
  }
}

const framingWire = samples => Buffer.from(JSON.stringify({ version: 1, samples }))

test('framing parser permits only two canonical primitive samples with distinct ordinals', () => {
  for (const samples of [[], [framingSample(1)], [framingSample(1), framingSample(2)]]) {
    assert.deepEqual(native.framingArtifact(framingWire(samples)), { version: 1, samples })
  }
  for (const [kind, value] of [['absent', null], ['null', null], ['empty', null],
    ['decimal', 0], ['decimal', 262144], ['invalid', null], ['oversized', null]]) {
    const sample = { ...framingSample(1), cgi_length_kind: kind, cgi_length_value: value }
    assert.deepEqual(native.framingArtifact(framingWire([sample])).samples, [sample])
  }
  const invalid = [
    Buffer.from('{"version":1,"version":1,"samples":[]}'), Buffer.from('{"version":1,"samples":[]} '),
    Buffer.alloc(2049), Buffer.from('{"version":1,"samples":[],"private":"canary"}'),
    framingWire([framingSample(1), framingSample(1)]),
    framingWire([framingSample(1), framingSample(2), framingSample(3)]),
    ...[
      { private: 'canary' }, { cgi_length_kind: 'canary' }, { cgi_length_value: '165' },
      { cgi_length_value: 262145 }, { cgi_length_kind: 'absent' },
      { body_bytes: 164 }, { body_sha256: 'a'.repeat(64) }, { real_method: 'GET' },
      { effective_method: 'DELETE' }, { raw_transfer_present: false }, { header_transfer_present: 1 },
    ].map(change => framingWire([{ ...framingSample(1), ...change }])),
  ]
  for (const bytes of invalid) assert.throws(() => native.framingArtifact(bytes),
    { message: 'native-framing-observation-invalid' })
})

test('private framing reads retain original owned inode permissions bounds and closed shape', async () => {
  const owned = await createRuntime(root)
  const path = join(owned.path, 'native-upstream-framing.json')
  const held = join(owned.path, 'held-framing.json')
  try {
    await fs.writeFile(path, framingWire([]), { flag: 'wx', mode: 0o600 })
    const identity = await fs.lstat(path)
    const empty = await native.readFramingObservation(owned, identity)
    assert.deepEqual(empty, { file_bytes: framingWire([]).length, file_sha256: sha256(framingWire([])), samples: [] })
    const samples = [framingSample(1), framingSample(2)]
    await fs.writeFile(path, framingWire(samples))
    const receipt = await native.readFramingObservation(owned, identity)
    assert.deepEqual(receipt.samples, samples)
    assert.equal(receipt.file_sha256, sha256(framingWire(samples)))
    const refused = () => assert.rejects(native.readFramingObservation(owned, identity),
      { message: 'native-framing-observation-invalid' })
    await fs.chmod(path, 0o644)
    await refused()
    await fs.chmod(path, 0o600)
    await fs.link(path, held)
    await refused()
    await fs.unlink(held)
    await fs.rename(path, held)
    await fs.writeFile(path, framingWire(samples), { flag: 'wx', mode: 0o600 })
    await refused()
    await fs.unlink(path)
    await fs.symlink(held, path)
    await refused()
    await fs.unlink(path)
    await fs.rename(held, path)
    await fs.writeFile(path, Buffer.alloc(2049))
    await refused()
    await fs.writeFile(path, '{"version":1,"samples":[],"private":"canary"}')
    await refused()
    await fs.writeFile(path, framingWire(samples))
    assert.deepEqual((await native.readFramingObservation(owned, identity)).samples, samples)
  } finally {
    await removeRuntime(owned)
  }
})

test('only the launcher is exported without the unit-only module hook', async () => {
  const publicModule = await import(`${moduleUrl.href}?public-contract`)
  assert.deepEqual(Object.keys(publicModule), ['startOwnedNativeBackend'])
})

test('closed options preserve both actor and catalogue defaults', () => {
  const value = native.options(selected)
  assert.deepEqual(value.actorNames, ['primary', 'secondary'])
  assert.equal(value.cataloguePageSize, 2)
  assert.equal(value.frontendProfile, 'none')
  assert.equal(value.timingMode, 'source-default')
  value.actorNames.push('another')
  assert.deepEqual(native.options(selected).actorNames, ['primary', 'secondary'])
  for (const cataloguePageSize of [1, 50]) assert.equal(native.options({ ...selected, cataloguePageSize }).cataloguePageSize, cataloguePageSize)
})

test('nginx config-test empty PID file is pending, never a master identity', () => {
  assert.equal(native.masterPidReady(null, 34567), false)
  assert.equal(native.masterPidReady(Buffer.alloc(0), 34567), false)
  assert.equal(native.masterPidReady(Buffer.from('34567\n'), 34567), true)
  for (const invalid of ['34568\n', '0\n', '\n', '34567', '034567\n', ' 34567\n', '34567\n\n', '3.4567e4\n', 'private']) {
    assert.throws(() => native.masterPidReady(Buffer.from(invalid), 34567), { message: 'native-nginx-master-identity-invalid' })
  }
})

test('metadata failure records status and hashes but never treats an explicit-length probe as readiness', async () => {
  let probes = 0
  const error = await native.metadataFailure(new Response('private-error-body', { status: 400, headers: { 'cache-control': 'no-store' } }), async () => {
    probes++
    return new Response('private-metadata-body', { status: 200, headers: { 'cache-control': 'no-store' } })
  })
  assert.equal(error.message, 'native-resource-metadata-unavailable')
  assert.equal(error.httpDiagnostic.status, 400)
  assert.equal(error.httpDiagnostic.zero_length_status, 200)
  assert.equal(probes, 1)
  assert.equal(JSON.stringify(error.httpDiagnostic).includes('private-'), false)
  const serverFailure = await native.metadataFailure(new Response('private', { status: 503 }), async () => {
    throw new Error('A non-framing error must not trigger the diagnostic probe')
  })
  assert.equal(serverFailure.httpDiagnostic.status, 503)
  assert.equal(Object.hasOwn(serverFailure.httpDiagnostic, 'zero_length_status'), false)
})

test('diagnostic HTTPS sends actual CL0 with verified TLS and no redirect or decompression', { timeout: 15000 }, async () => {
  const tls = await localCertificate(processEnvironment())
  const wrong = await localCertificate(processEnvironment())
  const observed = []
  let mode = 'normal'
  const server = https.createServer(tls, (request, response) => {
    const chunks = []
    request.on('data', chunk => chunks.push(chunk))
    request.on('end', () => {
      observed.push({
        method: request.method, path: request.url, length: request.headers['content-length'],
        encoding: request.headers['accept-encoding'], sni: request.socket.servername,
        body: Buffer.concat(chunks).length,
      })
      response.setHeader('X-Formy-Mcp-Native-Run', runtime.id)
      response.setHeader('Cache-Control', 'no-store')
      if (mode === 'redirect') response.writeHead(302, { Location: 'https://external.invalid' })
      if (mode === 'encoding') response.setHeader('Content-Encoding', 'gzip')
      if (mode === 'headers') response.setHeader('X-Oversized-Fixture', 'x'.repeat(16385))
      if (mode === 'deadline') return
      response.end(mode === 'oversized' ? Buffer.alloc(262145) : '{}')
    })
  })
  try {
    await listenLoopback(server)
    const address = `https://localhost:${server.address().port}`
    const response = await native.explicitZeroLengthMetadata(address, tls.cert, runtime.id, 10000)
    assert.equal(response.status, 200)
    assert.deepEqual(observed, [{
      method: 'GET', path: '/.well-known/oauth-protected-resource/mcp', length: '0',
      encoding: 'identity', sni: 'localhost', body: 0,
    }])
    await assert.rejects(native.explicitZeroLengthMetadata(address, wrong.cert, runtime.id, 10000),
      { message: 'native-metadata-framing-probe-failed' })
    assert.equal(observed.length, 1)
    mode = 'redirect'
    assert.equal((await native.explicitZeroLengthMetadata(address, tls.cert, runtime.id, 10000)).status, 302)
    assert.equal(observed.length, 2)
    for (mode of ['encoding', 'oversized', 'headers']) {
      await assert.rejects(native.explicitZeroLengthMetadata(address, tls.cert, runtime.id, 10000),
        { message: 'native-metadata-framing-probe-failed' })
    }
    assert.equal(observed.length, 5)
    mode = 'deadline'
    await assert.rejects(native.explicitZeroLengthMetadata(address, tls.cert, runtime.id, 50),
      { message: 'native-metadata-framing-probe-failed' })
  } finally {
    await closeServer(server)
  }
})

for (const [name, input] of [
  ['missing object', undefined], ['null', null], ['array', []],
  ['inherited options', Object.create(selected)],
  ['missing wiring', { ingressSourceSha: corrected }],
  ['short wiring', { ...selected, qualifiedWiringSha: '47ab8f9' }],
  ['newline wiring', { ...selected, qualifiedWiringSha: `${wiring}\n` }],
  ['missing ingress', { qualifiedWiringSha: wiring }],
  ['unapproved ingress', { ...selected, ingressSourceSha: wiring }],
  ['coerced ingress', { ...selected, ingressSourceSha: new String(corrected) }],
  ['actor widening', { ...selected, actorNames: ['primary', 'secondary', 'admin'] }],
  ['actor symbol override', { ...selected, actorNames: Object.assign(['primary', 'secondary'], { [Symbol.iterator]: () => [] }) }],
  ['reversed actors', { ...selected, actorNames: ['secondary', 'primary'] }],
  ['invalid actor type', { ...selected, actorNames: 'primary,secondary' }],
  ['zero page', { ...selected, cataloguePageSize: 0 }],
  ['large page', { ...selected, cataloguePageSize: 51 }],
  ['fractional page', { ...selected, cataloguePageSize: 1.5 }],
  ['coerced page', { ...selected, cataloguePageSize: '2' }],
  ['null callback', { ...selected, onPhase: null }],
  ['asynchronous callback', { ...selected, onPhase: async () => {} }],
  ['generator callback', { ...selected, onPhase: function * () {} }],
  ['browser with old ingress', { ...selected, frontendProfile: 'approval-browser' }],
  ['none with short session', { ...selected, timingMode: 'short-session' }],
  ['unknown frontend', { ...selected, frontendProfile: 'arbitrary' }],
  ['unknown timing', { ...selected, timingMode: 4 }],
  ['null frontend', { ...selected, frontendProfile: null }],
  ['null timing', { ...selected, timingMode: null }],
  ['frontend factory', { ...selected, frontend: () => {} }],
  ['module selector', { ...selected, modules: ['cancellation'] }],
  ['budget selector', { ...selected, treeBytes: 1024 * 1024 * 1024 }],
  ['TTL override', { ...selected, jwtTtl: 4 }],
  ['arbitrary command', { ...selected, command: 'migrate' }],
  ['unrecognized symbol', { ...selected, [Symbol('input')]: true }],
  ['nonenumerable override', Object.defineProperty({ ...selected }, 'extra', { value: true })],
  ['accessor', { ...selected, get onPhase() { throw new Error('Accessor must not run') } }],
]) {
  test(`rejects ${name} before any launch`, () => {
    assert.throws(() => native.options(input), error => error.name === 'LiveFailure')
  })
}

test('the public entry point rejects an absent opt-in before spawning or networking', async t => {
  const previous = process.env.FORMY_MCP_NATIVE_INGRESS_E2E
  delete process.env.FORMY_MCP_NATIVE_INGRESS_E2E
  const spawn = t.mock.method(childProcess, 'spawn', () => { throw new Error('A service must not launch') })
  syncBuiltinESMExports()
  try {
    await assert.rejects(native.startOwnedNativeBackend(selected), { message: 'native-qualification-opt-in-required' })
    assert.equal(spawn.mock.callCount(), 0)
  } finally {
    if (previous === undefined) delete process.env.FORMY_MCP_NATIVE_INGRESS_E2E
    else process.env.FORMY_MCP_NATIVE_INGRESS_E2E = previous
    t.mock.restoreAll()
    syncBuiltinESMExports()
  }
})

test('the accepted ceilings are fixed rather than caller overrides', () => {
  assert.equal(Object.isFrozen(native.limits), true)
  assert.deepEqual(native.limits, {
    startupMs: 180000, workerMs: 90000, caseMs: 900000, captureBytes: 1048576,
    treeBytes: 268435456, freeBytes: 2147483648, treeEntries: 12000,
    nginxWorkers: 1, fpmChildren: 2, postgresConnections: 20,
  })
  assert.deepEqual(native.browserLimits, { buildMs: 600000, cleanupMs: 90000, transitionMs: 1000 })
  assert.equal(Object.isFrozen(native.browserLimits), true)
})

test('only the reviewed browser and named preboot timing combinations are accepted', () => {
  for (const timingMode of ['source-default', 'short-session']) {
    const value = native.options({ ...selected, ingressSourceSha: buffered, frontendProfile: 'approval-browser', timingMode })
    assert.equal(value.frontendProfile, 'approval-browser')
    assert.equal(value.timingMode, timingMode)
  }
  assert.throws(() => native.frontendContract(), { message: 'native-frontend-composition-unavailable' })
})

test('startup excludes only one bounded build and never resets native or Nitro lifetimes', () => {
  const clock = native.startupClock('approval-browser', 100)
  assert.equal(clock.deadline(), 180100)
  clock.phase('frontend-build', 30100)
  assert.equal(clock.deadline(), 630100)
  clock.phase('frontend-nitro', 130100)
  assert.equal(clock.deadline(), 280100)
  clock.phase('frontend-ingress', 200100)
  assert.equal(clock.deadline(), 280100)
  assert.equal(clock.finish(210100), 940100)
  assert.equal(clock.cleanupDeadline(210100), 300100)
  assert.equal(clock.cleanupDeadline(1000000), 1030100)
  assert.throws(() => clock.finish(210101), { message: 'native-startup-time-budget' })
  const none = native.startupClock('none', 100)
  assert.equal(none.finish(1100), 901100)
})

test('startup refuses duplicate phases missing ingress and exact deadline exhaustion', () => {
  for (const at of [180000, 180001]) {
    assert.throws(() => native.startupClock('approval-browser', 0).phase('frontend-build', at))
  }
  const build = native.startupClock('approval-browser', 0)
  build.phase('frontend-build', 100)
  assert.throws(() => build.phase('frontend-build', 101), { message: 'native-frontend-phase-invalid' })
  assert.throws(() => build.phase('frontend-nitro', 600100), { message: 'native-startup-time-budget' })
  const missing = native.startupClock('approval-browser', 0)
  missing.phase('frontend-build', 100)
  missing.phase('frontend-nitro', 200)
  assert.throws(() => missing.finish(1000), { message: 'native-startup-time-budget' })
  missing.phase('frontend-ingress', 1000)
  assert.throws(() => missing.finish(180100), { message: 'native-startup-time-budget' })
})

test('one absolute cleanup deadline rejects both unfinished and late-resolved work', async () => {
  await assert.rejects(native.beforeDeadline(new Promise(() => {}), performance.now() + 5),
    { message: 'native-cleanup-time-budget' })
  await assert.rejects(native.beforeDeadline(Promise.resolve('not-a-pass'), performance.now() - 1),
    { message: 'native-cleanup-time-budget' })
  const deadline = performance.now() + 1000
  assert.equal(await native.beforeDeadline(Promise.resolve('first'), deadline), 'first')
  assert.equal(await native.beforeDeadline(Promise.resolve('second'), deadline), 'second')
})

for (const commit of [original, corrected, buffered]) {
  test(`preserves all non-topology source bytes for ${native.ingressProfiles[commit].name} ingress`, () => {
    const source = execFileSync('/usr/bin/git', ['show', `${commit}:docker/nginx.prod.conf`], {
      cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 5000, maxBuffer: 65536,
    })
    const configured = native.nginxConfiguration(source, commit, runtime.path, socket, 35467)
    assert.equal(sha256(source), native.ingressProfiles[commit].hash)
    assert.ok(configured.includes('ssl_certificate_key /dev/fd/3;'))
    assert.ok(configured.includes(`worker_processes ${native.limits.nginxWorkers};`))
    assert.ok(configured.includes(`fastcgi_pass unix:${socket};`))
    assert.equal(configured.includes('proxy_pass'), source.includes('proxy_pass'))
    const serverSource = configured.slice(configured.indexOf('# Production nginx config'), -3)
    const restored = serverSource
      .replace([
        'listen 127.0.0.1:35467 ssl default_server;',
        `    ssl_certificate ${runtime.path}/public-ca.pem;`,
        '    ssl_certificate_key /dev/fd/3;',
        '    ssl_protocols TLSv1.2 TLSv1.3;',
        '    ssl_session_cache off;',
        '    ssl_session_tickets off;',
      ].join('\n'), 'listen 80 default_server;')
      .replace('server_name localhost;', 'server_name _;')
      .replace(`root ${root}/api/public;`, 'root /usr/share/nginx/html/public;')
      .replaceAll(`include ${root}/.e2e/mcp-native-tools/nginx-1.31.6-974ed5298a5e/conf/fastcgi_params;`, 'include fastcgi_params;')
      .replaceAll(`fastcgi_pass unix:${socket};`, 'fastcgi_pass 127.0.0.1:9000;')
      .replaceAll(`fastcgi_param SCRIPT_FILENAME ${root}/api/tests/Mcp/Fixtures/native-ingress.php;`,
        'fastcgi_param SCRIPT_FILENAME $document_root/index.php;')
      .replaceAll(`${runtime.path}/logs/nginx-access.log`, '/dev/stdout')
      .replaceAll(`${runtime.path}/logs/nginx-error.log`, '/dev/stderr')
    assert.equal(restored, source)
    assert.throws(() => native.nginxConfiguration(`${source}\n`, commit, runtime.path, socket, 35467),
      { message: 'native-ingress-source-drift' })
    assert.throws(() => native.nginxConfiguration(source, commit, `${runtime.path};evil`, socket, 35467),
      { message: 'native-path-invalid' })
    assert.throws(() => native.nginxConfiguration(source, commit, runtime.path, socket, 80),
      { message: 'native-listener-port-invalid' })
  })
}

test('source profiles remain separately pinned rather than normalizing their differences', () => {
  assert.deepEqual(Object.keys(native.ingressProfiles), [original, corrected, buffered])
  assert.equal(native.ingressProfiles[original].name, 'original-source')
  assert.equal(native.ingressProfiles[corrected].name, 'corrected-source')
  assert.equal(native.ingressProfiles[buffered].name, 'buffered-transfer-source')
  assert.equal(native.ingressProfiles[original].hash, '278a89c1435cbafa2b5225d01926c6e763f57373d9d06e31d2da70cd623d4f20')
  assert.equal(native.ingressProfiles[corrected].hash, 'fb1b265045e7ca75b0a2ea312965d5bf3c76d052d15599d3a700a137dada8e6e')
  assert.equal(native.ingressProfiles[buffered].hash, '7a54d23dbc2915decfa7fe82a381d00484cb233bd4d509709f5af0baebc5072e')
  assert.equal(native.options({ ...selected, ingressSourceSha: buffered }).ingressSourceSha, buffered)
  for (const source of ['HEAD', 'main', 'c97b9337bc71d0de77decaf7e8c4876d9b289667', '/tmp/config']) {
    assert.throws(() => native.options({ ...selected, ingressSourceSha: source }))
  }
  for (const value of ['/tmp/a\nb', '/tmp/a;command', '/tmp/../a', 'relative/path', '/tmp/a b']) {
    assert.throws(() => native.safePath(value), { message: 'native-path-invalid' })
  }
})

test('the browser overlay is exactly three local proxy blocks and inverts to the pinned source', () => {
  const source = execFileSync('/usr/bin/git', ['show', `${buffered}:docker/nginx.prod.conf`], {
    cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 5000, maxBuffer: 65536,
  })
  const ingress = Object.freeze({ host: '127.0.0.1', port: 35469 })
  const overlay = native.frontendOverlay(runtime.path, ingress)
  const configured = native.nginxConfiguration(source, buffered, runtime.path, socket, 35467, ingress)
  const apiOnly = native.nginxConfiguration(source, buffered, runtime.path, socket, 35467)
  const proxy = [
    'proxy_pass http://127.0.0.1:35469;', 'proxy_http_version 1.1;',
    'proxy_set_header Host $http_host;', 'proxy_set_header X-Forwarded-Host $http_host;',
    'proxy_set_header X-Forwarded-Proto $scheme;', 'proxy_set_header X-Forwarded-Port $server_port;',
    'proxy_set_header X-Forwarded-For $remote_addr;', 'proxy_set_header Connection "";',
    'proxy_redirect off;', 'proxy_request_buffering on;', 'proxy_buffering off;', 'proxy_max_temp_file_size 0;',
  ].map(line => `        ${line}`).join('\n')
  const rootBlock = `    location / {\n        error_log ${runtime.path}/logs/nginx-error.log warn;\n${proxy}\n    }`
  const privateBlocks = ['location ~* ^/settings/mcp(?:/|$)', 'location = /login'].map(location =>
    `    ${location} {\n        access_log ${runtime.path}/logs/nginx-access.log mcp_safe;\n        error_log /dev/null;\n${proxy}\n    }`)
    .join('\n\n') + '\n\n'
  assert.equal(overlay.next_root, rootBlock)
  assert.equal(overlay.private_blocks, privateBlocks)
  assert.equal(overlay.source_commit, buffered)
  assert.equal(overlay.source_sha256, native.ingressProfiles[buffered].hash)
  assert.equal(configured.replace(privateBlocks, '').replace(rootBlock,
    `    location / {\n        error_log ${runtime.path}/logs/nginx-error.log warn;\n        try_files $uri $uri/ /index.php$is_args$args;\n    }`),
  apiOnly)
  assert.equal(configured.match(/proxy_pass http:\/\/127\.0\.0\.1:35469;/g).length, 3)
  assert.equal(configured.includes('/api/_nuxt_icon'), false)
  assert.match(overlay.template_sha256, /^[a-f0-9]{64}$/)
  assert.equal(native.frontendOverlay(`${runtime.path}a`, Object.freeze({ host: '127.0.0.1', port: 35470 })).template_sha256,
    overlay.template_sha256)
  assert.notEqual(native.frontendOverlay(runtime.path, Object.freeze({ host: '127.0.0.1', port: 35470 })).overlay_sha256,
    overlay.overlay_sha256)
  for (const value of [
    { host: '127.0.0.1', port: 35469 },
    Object.freeze({ host: 'localhost', port: 35469 }),
    Object.freeze({ host: '127.0.0.1', port: '35469' }),
    Object.freeze({ host: '127.0.0.1', port: 65536 }),
    Object.freeze({ host: '127.0.0.1', port: 35469, upstream: 'arbitrary' }),
  ]) assert.throws(() => native.frontendOverlay(runtime.path, value), { message: 'native-frontend-ingress-invalid' })
})

test('native environments have the same actual bootstrap identity and no timing override', () => {
  const base = { PATH: '/fixed/bin', HOME: `${runtime.path}/home`, TZ: 'UTC' }
  const env = native.serverEnvironment(base, runtime, origin, 35468, 2, secrets)
  const expectedKeys = Object.keys(env).sort()
  assert.equal(env.DB_HOST, '127.0.0.1')
  assert.equal(env.DB_DATABASE, `formy_mcp_test_${runtime.id}`)
  assert.equal(env.APP_DEBUG, 'false')
  assert.equal(env.FORMY_NATIVE_ENTITLEMENT_AUTHORITY_GENERATION, '0')
  assert.equal(env.QUEUE_CONNECTION, 'database')
  assert.equal(env.FORMY_MCP_ARTIFACTS_DISK, 'mcp-private')
  assert.equal(env.FORMY_MCP_RESOURCE_URL, `${origin}/mcp`)
  assert.equal(env.FORMY_MCP_ALLOWED_ORIGINS, JSON.stringify([origin]))
  assert.equal('JWT_TTL' in env, false)
  assert.equal('FORMY_MCP_CLIENT_PROFILES' in env, false)
  assert.equal('FORMY_MCP_TOKEN_TTL' in env, false)
  for (const surface of ['native-provision', 'native-http', 'native-worker']) {
    const configured = native.surfaceEnvironment(env, surface)
    assert.equal(configured.FORMY_MCP_NATIVE_PROVISION, surface === 'native-provision' ? '1' : '0')
    assert.equal(configured.FORMY_MCP_ENABLED, String(surface === 'native-http'))
    assert.equal(configured.FORMY_MCP_ARTIFACTS_ENABLED, String(surface === 'native-http'))
    assert.equal(configured.FORMY_MCP_OPERATION_ADMISSION_ENABLED, String(surface === 'native-http'))
    assert.equal(configured.FORMY_MCP_OAUTH_ENABLED, String(surface !== 'native-provision'))
    assert.equal(configured.FORMY_MCP_OAUTH_ISSUANCE_ENABLED, String(surface !== 'native-provision'))
    assert.deepEqual(JSON.parse(configured.FORMY_MCP_OPERATION_MODULES),
      surface === 'native-provision' ? [] : ['draft_authoring', 'form_lifecycle', 'submission_exports'])
    for (const key of expectedKeys) assert.equal(configured[key], env[key])
  }
  assert.throws(() => native.surfaceEnvironment(env, 'reader'), { message: 'native-surface-invalid' })
})

test('browser HTTP provision and worker share only the fixed four-module and timing recipe', () => {
  for (const timing of ['source-default', 'short-session']) {
    const env = native.serverEnvironment({}, runtime, origin, 35468, 2, secrets, 'approval-browser', timing)
    assert.equal(env.FORMY_MCP_NATIVE_FRONTEND_PROFILE, 'approval-browser')
    assert.equal(env.FORMY_MCP_NATIVE_TIMING_MODE, timing)
    assert.equal(env.JWT_TTL, timing === 'short-session' ? '4' : undefined)
    assert.equal(env.FORMY_NATIVE_ENTITLEMENT_AUTHORITY_GENERATION, '0')
    for (const surface of ['native-provision', 'native-http', 'native-worker']) {
      const configured = native.surfaceEnvironment(env, surface)
      assert.deepEqual(JSON.parse(configured.FORMY_MCP_OPERATION_MODULES), surface === 'native-provision'
        ? [] : ['draft_authoring', 'form_lifecycle', 'submission_exports', 'cancellation'])
      assert.equal(configured.FORMY_MCP_OPERATION_ADMISSION_ENABLED, String(surface === 'native-http'))
      assert.equal(configured.FORMY_MCP_ENABLED, String(surface === 'native-http'))
      assert.equal(configured.FORMY_MCP_ARTIFACTS_ENABLED, String(surface === 'native-http'))
      assert.equal(configured.JWT_TTL, env.JWT_TTL)
    }
  }
  assert.throws(() => native.serverEnvironment({ JWT_TTL: '1' }, runtime, origin, 35468, 2, secrets),
    { message: 'native-composition-environment-invalid' })
  for (const env of [
    { FORMY_MCP_NATIVE_FRONTEND_PROFILE: 'approval-browser' },
    { FORMY_MCP_NATIVE_TIMING_MODE: 'source-default' },
    { JWT_TTL: '10080' },
    { FORMY_MCP_NATIVE_FRONTEND_PROFILE: 'approval-browser', FORMY_MCP_NATIVE_TIMING_MODE: 'short-session' },
    { FORMY_MCP_NATIVE_FRONTEND_PROFILE: 'approval-browser', FORMY_MCP_NATIVE_TIMING_MODE: 'short-session', JWT_TTL: '4.0' },
  ]) assert.throws(() => native.surfaceEnvironment(env, 'native-worker'),
    { message: 'native-composition-environment-invalid' })
})

test('the cross-root sum accepts exact ceilings and refuses every one-over case', () => {
  const outputs = inventory(0, [[1, 10], [1, 20], [1, 30]])
  assert.equal(native.frontendInventory(outputs), outputs)
  assert.deepEqual(native.combinedBudget({ bytes: native.limits.treeBytes - 60, entries: native.limits.treeEntries - 3 }, outputs),
    { bytes: native.limits.treeBytes, entries: native.limits.treeEntries })
  assert.throws(() => native.combinedBudget({ bytes: native.limits.treeBytes - 59, entries: 0 }, outputs),
    { message: 'native-runtime-size-exceeded' })
  assert.throws(() => native.combinedBudget({ bytes: 0, entries: native.limits.treeEntries - 2 }, outputs),
    { message: 'native-runtime-entry-invalid' })
  assert.deepEqual(native.combinedBudget({ bytes: 0, entries: 0 }, inventory(0)), { bytes: 0, entries: 0 })
  assert.throws(() => native.frontendInventory(Object.freeze({ ...outputs, bytes: 59 })),
    { message: 'native-frontend-inventory-invalid' })
  assert.throws(() => native.frontendInventory(Object.freeze({ ...outputs, transitioning: true })),
    { message: 'native-frontend-inventory-invalid' })
})

test('v2 inventory accepts only the frozen four-root witness contract and accounts aliases once', () => {
  const original = aliasWitness('client/dist', '.output/public', { owned: false })
  const generated = Object.freeze({ path: 'frontend-generated', device: 1, inode: 3, uid: process.getuid(), mode: 0o700 })
  const backup = aliasWitness('frontend-outputs/3', join(root, 'client/.output/public'))
  const current = aliasWitness('client/dist', join(runtime.path, 'frontend-generated/output/public'), { inode: 4, owned: true })
  for (const witnesses of [
    {}, { dist_alias: original },
    { runtime: runtimeWitness(runtime, generated, backup) },
    { dist_alias: current, runtime: runtimeWitness(runtime, generated, backup) },
  ]) {
    const snapshot = inventory(0, [[1, 10], [0, 0], [1, 5]], witnesses)
    assert.equal(native.frontendInventory(snapshot, runtime.path), snapshot)
    assert.equal(snapshot.entries, 2 + (witnesses.dist_alias ? 1 : 0))
    assert.equal(snapshot.bytes, 15 + (witnesses.dist_alias?.bytes ?? 0))
    assert.equal(Object.isFrozen(snapshot.outputs[3]), true)
  }
  const snapshot = inventory(0, undefined, { dist_alias: current, runtime: runtimeWitness(runtime, generated, backup) })
  assert.deepEqual(native.combinedBudget({ bytes: backup.bytes, entries: 1 }, snapshot),
    { bytes: backup.bytes + current.bytes, entries: 2 })
  assert.throws(() => native.combinedBudget({ bytes: native.limits.treeBytes - current.bytes + 1, entries: 0 }, snapshot),
    { message: 'native-runtime-size-exceeded' })
})

test('v2 inventory refuses forged paths owners targets sizes schemas and mutable witnesses', () => {
  const original = aliasWitness('client/dist', '.output/public', { owned: false })
  const generated = Object.freeze({ path: 'frontend-generated', device: 1, inode: 3, uid: process.getuid(), mode: 0o700 })
  const backup = aliasWitness('frontend-outputs/3', '.output/public')
  const snapshot = inventory(0, undefined, { dist_alias: original, runtime: runtimeWitness(runtime, generated) })
  const invalid = [
    Object.freeze({ ...snapshot, schema_version: 1 }), Object.freeze({ ...snapshot, selector: 'private-canary' }),
    Object.freeze({ ...snapshot, [Symbol('extra')]: 'private-canary' }),
    Object.freeze({ ...snapshot, dist_alias: null }),
    Object.freeze({ ...snapshot, dist_alias: undefined }),
    Object.freeze({ ...snapshot, dist_alias: Object.freeze({
      ...original, get owned() { throw new Error('A DTO accessor must never execute') },
    }) }),
    Object.freeze({ ...snapshot, outputs: Object.freeze(snapshot.outputs.slice(0, 3)) }),
    Object.freeze({ ...snapshot, dist_alias: { ...original } }),
    Object.freeze({ ...snapshot, runtime: { ...snapshot.runtime } }),
    ...[
      { path: 'client/elsewhere' }, { target: './.output/public', bytes: 16 },
      { target: '/outside/private', bytes: 16 }, { bytes: original.bytes + 1 },
      { device: -1 }, { inode: 0 }, { inode: Number.MAX_SAFE_INTEGER + 1 },
      { uid: process.getuid() + 1 }, { nlink: 2 }, { owned: 1 }, { owned: true },
      { extra: false },
    ].map(change => inventory(0, undefined, { dist_alias: Object.freeze({ ...original, ...change }) })),
    ...[
      { id: 'a'.repeat(20) }, { id: runtime.id + '0' }, { arbitrary: true },
      { generated_parent: Object.freeze({ ...generated, path: 'frontend/other' }) },
      { generated_parent: Object.freeze({ ...generated, uid: process.getuid() + 1 }) },
      { generated_parent: Object.freeze({ ...generated, mode: 0o755 }) },
      { generated_parent: Object.freeze({ ...generated, device: '1' }) },
      { dist_backup: Object.freeze({ ...backup, path: 'frontend-outputs/0' }) },
      { dist_backup: Object.freeze({ ...backup, target: join(runtime.path, 'frontend-generated/output/public') }) },
      { dist_backup: Object.freeze({ ...backup, nlink: 2 }) },
    ].map(change => inventory(0, undefined, { runtime: Object.freeze({ ...runtimeWitness(runtime, generated), ...change }) })),
  ]
  for (const value of invalid) assert.throws(() => native.frontendInventory(value, runtime.path),
    { message: 'native-frontend-inventory-invalid' })
})

test('FPM configuration references finite environment names without persisting their values', () => {
  const env = native.surfaceEnvironment(native.serverEnvironment({}, runtime, origin, 35468, 2, secrets), 'native-http')
  const configured = native.fpmConfiguration(runtime.path, socket, env, 'qualification', 20)
  assert.ok(configured.includes('pm = static\npm.max_children = 2\n'))
  assert.ok(configured.includes('clear_env = yes\n'))
  assert.ok(configured.includes(`listen = ${socket}\nlisten.mode = 0600\n`))
  assert.equal(configured.split('\n').filter(line => line.startsWith('env[')).length, Object.keys(env).length)
  for (const [name, value] of Object.entries(env)) assert.ok(configured.includes(`env[${name}] = $${name}`))
  for (const value of Object.values(secrets)) assert.equal(configured.includes(value), false)
  assert.equal(configured.includes('JWT_TTL'), false)
  assert.throws(() => native.fpmConfiguration(runtime.path, socket, { 'bad\nkey': 'secret' }, 'owner', 20))
  assert.throws(() => native.fpmConfiguration(runtime.path, socket, env, 'owner;evil', 20))
})

test('worker receipts preserve actual non-success outcomes and only the three false surface flags', () => {
  const receipt = {
    processed_jobs: 1, operation_state: 'failed', effect_state: 'failed', queued_jobs: 0,
    resource_route: false, artifact_route: false, admission_enabled: false,
  }
  assert.deepEqual(native.workerReceipt(receipt), receipt)
  for (const changed of [
    { ...receipt, processed_jobs: 0 }, { ...receipt, processed_jobs: '1' },
    { ...receipt, operation_state: 'ok' }, { ...receipt, effect_state: 'success' },
    { ...receipt, queued_jobs: 2 }, { ...receipt, resource_route: true },
    { ...receipt, artifact_route: true }, { ...receipt, admission_enabled: true },
    { ...receipt, oauth_routes: false }, { ...receipt, operation_id: 'not-a-receipt-output' },
  ]) assert.throws(() => native.workerReceipt(changed), { message: 'native-worker-receipt-invalid' })
})

function fakeTree(t, { bytes = 0, entries = 1, free = native.limits.freeBytes, symlink = false, uid = process.getuid(), special = false } = {}) {
  t.mock.method(fs, 'readdir', async () => Array.from({ length: entries }, (_, index) => `file-${index}`))
  t.mock.method(fs, 'lstat', async () => ({
    uid, size: bytes, isDirectory: () => false, isFile: () => !special, isSymbolicLink: () => symlink,
  }))
  t.mock.method(fs, 'statfs', async () => ({ bavail: free, bsize: 1 }))
  syncBuiltinESMExports()
  t.after(() => { t.mock.restoreAll(); syncBuiltinESMExports() })
}

function fakeOwnedTree(t, sizes = [10]) {
  const state = { sizes, rootReads: 0, replaced: false, hardlink: false, symlink: false }
  t.mock.method(fs, 'readdir', async () => state.sizes.map((_, index) => `file-${index}`))
  t.mock.method(fs, 'realpath', async path => path)
  t.mock.method(fs, 'statfs', async () => ({ bavail: native.limits.freeBytes, bsize: 1 }))
  t.mock.method(fs, 'lstat', async path => {
    const directory = path === runtime.path
    if (directory) state.rootReads++
    return {
      uid: process.getuid(), dev: 1, ino: directory && state.replaced && state.rootReads > 1 ? 2 : 1,
      nlink: state.hardlink ? 2 : 1,
      size: directory ? 0 : state.sizes[Number(path.slice(path.lastIndexOf('-') + 1))],
      isDirectory: () => directory, isFile: () => !directory,
      isSymbolicLink: () => state.symlink && !directory,
    }
  })
  syncBuiltinESMExports()
  t.after(() => {
    t.mock.restoreAll()
    syncBuiltinESMExports()
    frontendUnit.epoch = () => Object.freeze({ revision: 0, transitioning: false })
    frontendUnit.inspect = async () => inventory(0)
  })
  return state
}

test('stable partial-claim census includes prior backups once and every remaining or fresh output root', async t => {
  fakeOwnedTree(t, [100, 10])
  frontendUnit.inspect = async () => inventory(0, [[1, 0], [2, 20], [1, 30]])
  assert.deepEqual(await native.composedBudget(runtime.path), { bytes: 160, entries: 6 })
})

test('an empty prior-output set remains a genuine zero census rather than assumed future capacity', async t => {
  fakeOwnedTree(t, [100])
  assert.deepEqual(await native.composedBudget(runtime.path), { bytes: 100, entries: 1 })
})

test('a tracked restore transition cannot falsely double-count the same prior output', async t => {
  const mib = 1024 * 1024
  const state = fakeOwnedTree(t, [100 * mib, 120 * mib])
  let revision = 0, inspections = 0
  frontendUnit.epoch = () => Object.freeze({ revision, transitioning: false })
  frontendUnit.inspect = async () => {
    inspections++
    state.sizes = [100 * mib]
    revision = 2
    return inventory(2, [[1, 120 * mib], [0, 0], [0, 0]])
  }
  assert.deepEqual(await native.composedBudget(runtime.path), { bytes: 220 * mib, entries: 2 })
  assert.equal(inspections, 3)
})

test('a real runtime overrun is not retried or erased by a later ownership epoch', async t => {
  fakeOwnedTree(t, [native.limits.treeBytes + 1])
  let reads = 0
  frontendUnit.epoch = () => Object.freeze({ revision: reads++, transitioning: false })
  await assert.rejects(native.composedBudget(runtime.path), { message: 'native-runtime-size-exceeded' })
  assert.equal(reads, 1)
})

test('unknown inode replacement never becomes a retryable lease move', async t => {
  const state = fakeOwnedTree(t)
  state.replaced = true
  let reads = 0
  frontendUnit.epoch = () => Object.freeze({ revision: reads++, transitioning: false })
  await assert.rejects(native.composedBudget(runtime.path), { message: 'native-runtime-owner-changed' })
  assert.equal(reads, 1)
})

for (const kind of ['hardlink', 'symlink']) {
  test(`the composed runtime census refuses unsupported ${kind} nodes`, async t => {
    const state = fakeOwnedTree(t)
    state[kind] = true
    await assert.rejects(native.composedBudget(runtime.path), { name: 'LiveFailure' })
  })
}

test('only a witnessed exact frontend transition is retryable and the fixed wait cannot restart', async t => {
  fakeOwnedTree(t)
  const { NativeHarnessFailure } = await import(frontendUrl)
  let inspections = 0
  frontendUnit.inspect = async () => {
    inspections++
    throw new NativeHarnessFailure('frontend-output-transition')
  }
  await assert.rejects(native.composedBudget(runtime.path), { code: 'frontend-output-transition' })
  assert.equal(inspections, 1)
  frontendUnit.epoch = () => Object.freeze({ revision: 1, transitioning: true })
  const started = performance.now()
  await assert.rejects(native.composedBudget(runtime.path), { message: 'native-frontend-transition-time-budget' })
  assert.ok(performance.now() - started >= native.browserLimits.transitionMs)
})

test('rewound epochs and non-transition privacy errors fail instead of being treated as empty outputs', async t => {
  fakeOwnedTree(t)
  const { NativeHarnessFailure } = await import(frontendUrl)
  frontendUnit.epoch = () => Object.freeze({ revision: 2, transitioning: false })
  await assert.rejects(native.composedBudget(runtime.path), { message: 'native-frontend-epoch-invalid' })
  frontendUnit.inspect = async () => { throw new NativeHarnessFailure('private-value-persisted') }
  await assert.rejects(native.composedBudget(runtime.path), { code: 'private-value-persisted' })
})

async function generatedFixture(t) {
  const owned = await createRuntime(root)
  const initial = await native.runtimeCensus(owned.path, true)
  const parent = join(owned.path, 'frontend-generated')
  const backups = join(owned.path, 'frontend-outputs')
  await fs.mkdir(parent, { mode: 0o700 })
  await fs.mkdir(backups, { mode: 0o700 })
  await fs.mkdir(join(parent, 'output'), { mode: 0o700 })
  await fs.writeFile(join(parent, 'output/payload'), 'synthetic', { mode: 0o600 })
  await fs.symlink('.output/public', join(backups, '3'))
  const parentInfo = await fs.lstat(parent)
  const aliasInfo = await fs.lstat(join(backups, '3'))
  const generated = Object.freeze({
    path: 'frontend-generated', device: parentInfo.dev, inode: parentInfo.ino, uid: parentInfo.uid, mode: 0o700,
  })
  const backup = aliasWitness('frontend-outputs/3', '.output/public', {
    device: aliasInfo.dev, inode: aliasInfo.ino, uid: aliasInfo.uid, nlink: aliasInfo.nlink,
  })
  const record = runtimeWitness(owned, generated, backup)
  let snapshot = inventory(0, undefined, { runtime: record })
  frontendUnit.epoch = () => Object.freeze({ revision: snapshot.revision, transitioning: false })
  frontendUnit.inspect = async () => snapshot
  t.after(async () => {
    t.mock.restoreAll()
    syncBuiltinESMExports()
    frontendUnit.epoch = () => Object.freeze({ revision: 0, transitioning: false })
    frontendUnit.inspect = async () => inventory(0)
    await removeRuntime(owned)
  })
  return {
    owned, parent, backups, initial, record, snapshot,
    setSnapshot(value) { snapshot = value },
  }
}

async function healthFixture(t, browser = true) {
  let fixture
  if (browser) fixture = await generatedFixture(t)
  else {
    const owned = await createRuntime(root)
    fixture = { owned }
    t.after(async () => {
      t.mock.restoreAll()
      syncBuiltinESMExports()
      await removeRuntime(owned)
    })
  }
  for (const name of ['logs', 'home', 'client_body', 'fastcgi', 'proxy', 'scgi', 'uwsgi']) {
    await fs.mkdir(join(fixture.owned.path, name), { mode: 0o700 })
  }
  return { ...fixture, ...native.bindNativeHealthFixture(fixture.owned, browser) }
}

test('measured browser health returns the exact frozen current census after both health checks', async t => {
  const fixture = await healthFixture(t)
  const expected = await native.composedBudget(fixture.owned.path)
  const healthy = fixture.owner.healthy
  const readdir = fs.readdir.bind(fs)
  let healthChecks = 0, rootScans = 0
  t.mock.method(fixture.owner, 'healthy', () => { healthChecks++; healthy() })
  t.mock.method(fs, 'readdir', async (...args) => {
    if (args[0] === fixture.owned.path) {
      rootScans++
      assert.equal(healthChecks, rootScans * 2 - 1, 'Each census must follow its own pre-health check')
    }
    return readdir(...args)
  })
  syncBuiltinESMExports()
  const first = await fixture.methods.healthy()
  assert.deepEqual(first, expected)
  assert.equal(first, fixture.measurements[0], 'Return the actual census object, not a reconstructed result')
  assert.deepEqual(Reflect.ownKeys(first), ['bytes', 'entries'])
  assert.ok(Object.isFrozen(first))
  assert.ok(Object.values(first).every(value => Number.isSafeInteger(value) && Number.isFinite(value) && value >= 0))
  assert.throws(() => { first.bytes = 0 }, TypeError)
  assert.equal(healthChecks, 2)
  assert.equal(rootScans, 1)
  assert.equal(fixture.measurements.length, 1)
  await fs.writeFile(join(fixture.parent, 'new-observation'), 'later', { mode: 0o600 })
  const second = await fixture.methods.healthy()
  assert.equal(second, fixture.measurements[1])
  assert.notEqual(second, first)
  assert.deepEqual(second, { bytes: first.bytes + 5, entries: first.entries + 1 })
  assert.deepEqual(first, expected, 'Earlier samples must not become mutable last-good or peak records')
  assert.equal(healthChecks, 4)
  assert.equal(rootScans, 2)
  assert.equal(fixture.measurements.length, 2)
  await fs.unlink(join(fixture.parent, 'new-observation'))
  const third = await fixture.methods.healthy()
  assert.equal(third, fixture.measurements[2])
  assert.notEqual(third, first)
  assert.deepEqual(third, expected, 'A later smaller census is an observation, not a cached maximum')
  assert.equal(healthChecks, 6)
  assert.equal(rootScans, 3)
  assert.equal(fixture.measurements.length, 3)
  assert.equal(fixture.interruptions(), 0)
})

test('measured browser health stays pending until its real filesystem census and post-health check finish', async t => {
  const fixture = await healthFixture(t)
  const readdir = fs.readdir.bind(fs)
  let release, entered
  const gate = new Promise(resolve => { release = resolve })
  const reached = new Promise(resolve => { entered = resolve })
  const healthy = fixture.owner.healthy
  let healthChecks = 0, settled = false
  t.mock.method(fixture.owner, 'healthy', () => { healthChecks++; healthy() })
  t.mock.method(fs, 'readdir', async (...args) => {
    if (args[0] === fixture.owned.path) { entered(); await gate }
    return readdir(...args)
  })
  syncBuiltinESMExports()
  const pending = fixture.methods.healthy().then(value => { settled = true; return value })
  try {
    await reached
    assert.equal(healthChecks, 1)
    assert.equal(fixture.measurements.length, 0)
    assert.equal(settled, false)
  } finally { release() }
  const sample = await pending
  assert.ok(sample && Object.isFrozen(sample))
  assert.equal(sample, fixture.measurements[0])
  assert.equal(healthChecks, 2)
  assert.equal(fixture.measurements.length, 1)
})

for (const phase of ['pre', 'post']) {
  for (const previous of [false, true]) {
    test(`measured browser health rejects ${phase}-health failure with previous sample ${previous}`, async t => {
      const fixture = await healthFixture(t)
      if (previous) await fixture.methods.healthy()
      const samplesBefore = fixture.measurements.length
      const failure = new LiveFailure(`native-unit-${phase}-health-failed`)
      const healthy = fixture.owner.healthy
      let checks = 0, resolved = false
      t.mock.method(fixture.owner, 'healthy', () => {
        healthy()
        checks++
        if (checks === (phase === 'pre' ? 1 : 2)) throw failure
      })
      await assert.rejects(fixture.methods.healthy().then(value => { resolved = true; return value }),
        error => error === failure)
      assert.equal(resolved, false, 'A failed observation must not resolve with a current or previous sample')
      assert.equal(fixture.measurements.length, samplesBefore + (phase === 'post' ? 1 : 0))
      assert.equal(checks, phase === 'pre' ? 1 : 2)
      const afterFailure = fixture.measurements.length
      await assert.rejects(fixture.methods.healthy(), error => error === failure)
      assert.equal(fixture.measurements.length, afterFailure, 'A latched failure may never fall back to a cached sample')
      assert.equal(fixture.interruptions(), 2)
    })
  }
}

for (const kind of ['budget', 'ownership']) {
  test(`measured browser health rejects real ${kind} failure rather than its earlier successful sample`, async t => {
    const fixture = await healthFixture(t)
    await fixture.methods.healthy()
    assert.equal(fixture.measurements.length, 1)
    if (kind === 'budget') await fs.truncate(join(fixture.parent, 'output/payload'), native.limits.treeBytes + 1)
    else {
      await fs.rename(fixture.parent, join(fixture.owned.path, 'retained-generated-parent'))
      await fs.mkdir(fixture.parent, { mode: 0o700 })
    }
    let failure
    await assert.rejects(fixture.methods.healthy(), error => {
      failure = error
      return error.message === (kind === 'budget' ? 'native-runtime-size-exceeded' : 'native-runtime-owner-changed')
    })
    assert.equal(fixture.measurements.length, 1)
    await assert.rejects(fixture.methods.healthy(), error => error === failure)
    assert.equal(fixture.measurements.length, 1)
    assert.ok((await fs.lstat(fixture.owned.path)).isDirectory())
  })
}

for (const browser of [false, true]) {
  test(`measured health leaves public private-scan completion void for browser profile ${browser}`, async t => {
    const fixture = await healthFixture(t, browser)
    let privateScans = 0
    t.mock.method(frontendUnit, 'scan', async values => {
      assert.ok(values instanceof Set)
      privateScans++
      return Object.freeze({ ...await frontendUnit.inspect(), private_matches: 0 })
    })
    if (browser) assert.equal(await fixture.browserInspection(true), undefined)
    assert.equal(await fixture.methods.scanPrivateFiles(), undefined)
    assert.equal(privateScans, browser ? 2 : 0)
    assert.equal(fixture.measurements.length, browser ? 2 : 0)
    assert.equal(fixture.interruptions(), 0)
  })
}

test('measured health never turns a rejected private scan into a numeric sample', async t => {
  const fixture = await healthFixture(t)
  await fixture.methods.healthy()
  await fs.writeFile(join(fixture.owned.path, 'logs/private-canary'), 'synthetic-measurement-private-canary', { mode: 0o600 })
  await assert.rejects(fixture.methods.scanPrivateFiles(), { message: 'plaintext-private-value-persisted' })
  await assert.rejects(fixture.methods.healthy(), { message: 'plaintext-private-value-persisted' })
  assert.equal(fixture.measurements.length, 2, 'The rejected private scan must not cause a fallback or another census')
})

test('measured health preserves API-only synchronous zero-argument void behavior without a frontend census', async t => {
  const fixture = await healthFixture(t, false)
  const healthy = fixture.owner.healthy
  let checks = 0
  t.mock.method(fixture.owner, 'healthy', () => { checks++; healthy() })
  t.mock.method(frontendUnit, 'epoch', () => { throw new Error('API-only health must not read frontend state') })
  t.mock.method(frontendUnit, 'inspect', () => { throw new Error('API-only health must not measure frontend outputs') })
  assert.equal(fixture.methods.healthy.length, 0)
  assert.equal(fixture.methods.healthy(), undefined)
  assert.equal(fixture.methods.healthy(), undefined)
  assert.equal(checks, 2)
  assert.equal(fixture.measurements.length, 0)
})

test('v2 runtime counts the private generated tree and sole registered alias without following its target', async t => {
  const fixture = await generatedFixture(t)
  const totals = await native.composedBudget(fixture.owned.path)
  assert.deepEqual(totals, {
    bytes: fixture.initial.bytes + Buffer.byteLength('synthetic') + Buffer.byteLength('.output/public'),
    entries: fixture.initial.entries + 5,
  })
  await fs.rm(join(fixture.parent, 'output'), { recursive: true })
  await fs.mkdir(join(fixture.parent, 'output'), { mode: 0o700 })
  await fs.writeFile(join(fixture.parent, 'output/fresh'), 'fresh', { mode: 0o600 })
  assert.deepEqual(await native.composedBudget(fixture.owned.path), {
    bytes: fixture.initial.bytes + 5 + Buffer.byteLength('.output/public'),
    entries: fixture.initial.entries + 5,
  })
})

for (const kind of ['unregistered-link', 'package-link', 'hardlink', 'alias-target', 'alias-inode', 'parent-inode', 'parent-mode']) {
  test(`v2 runtime refuses ${kind} rather than adopting or excluding it`, async t => {
    const fixture = await generatedFixture(t)
    if (kind === 'unregistered-link') {
      fixture.setSnapshot(inventory(0, undefined, { runtime: runtimeWitness(fixture.owned, fixture.record.generated_parent) }))
    } else if (kind === 'package-link') {
      await fs.symlink('payload', join(fixture.parent, 'output/package'))
    } else if (kind === 'hardlink') {
      await fs.link(join(fixture.parent, 'output/payload'), join(fixture.parent, 'output/package'))
    } else if (kind === 'alias-target') {
      await fs.unlink(join(fixture.backups, '3'))
      await fs.symlink('/outside/private', join(fixture.backups, '3'))
    } else if (kind === 'alias-inode') {
      await fs.rename(join(fixture.backups, '3'), join(fixture.owned.path, 'retained-alias'))
      await fs.symlink('.output/public', join(fixture.backups, '3'))
    } else if (kind === 'parent-inode') {
      await fs.rename(fixture.parent, join(fixture.owned.path, 'retained-parent'))
      await fs.mkdir(fixture.parent, { mode: 0o700 })
    } else await fs.chmod(fixture.parent, 0o755)
    await assert.rejects(native.composedBudget(fixture.owned.path), { name: 'LiveFailure' })
  })
}

test('v2 census retries only a witnessed ownership transition, never a replacement', async t => {
  const fixture = await generatedFixture(t)
  let epochReads = 0, inspections = 0
  frontendUnit.epoch = () => Object.freeze({ revision: epochReads++ === 0 ? 0 : 2, transitioning: false })
  frontendUnit.inspect = async () => ++inspections === 1 ? inventory(0)
    : Object.freeze({ ...fixture.snapshot, revision: 2 })
  await native.composedBudget(fixture.owned.path)
  assert.equal(inspections, 3)
  await fs.rename(fixture.parent, join(fixture.owned.path, 'retained-parent'))
  await fs.mkdir(fixture.parent, { mode: 0o700 })
  epochReads = 0
  frontendUnit.inspect = async () => fixture.snapshot
  await assert.rejects(native.composedBudget(fixture.owned.path), { message: 'native-runtime-owner-changed' })
  assert.equal(epochReads, 1)
})

test('v2 unchanged epochs cannot conceal changed ownership witnesses or vanished registered nodes', async t => {
  const fixture = await generatedFixture(t)
  let inspections = 0
  frontendUnit.inspect = async () => ++inspections === 1 ? fixture.snapshot
    : inventory(0, undefined, { runtime: runtimeWitness(fixture.owned,
      Object.freeze({ ...fixture.record.generated_parent, inode: fixture.record.generated_parent.inode + 1 }),
      fixture.record.dist_backup) })
  await assert.rejects(native.composedBudget(fixture.owned.path), { message: 'native-frontend-owner-changed' })
  frontendUnit.inspect = async () => fixture.snapshot
  await fs.unlink(join(fixture.backups, '3'))
  await assert.rejects(native.composedBudget(fixture.owned.path), { message: 'native-runtime-snapshot-changed' })
})

test('v2 generated payload overrun stays fatal before reading a later epoch', async t => {
  const fixture = await generatedFixture(t)
  await fs.truncate(join(fixture.parent, 'output/payload'), native.limits.treeBytes + 1)
  let reads = 0
  frontendUnit.epoch = () => Object.freeze({ revision: reads++, transitioning: false })
  await assert.rejects(native.composedBudget(fixture.owned.path), { message: 'native-runtime-size-exceeded' })
  assert.equal(reads, 1)
})

test('v2 generated child disappearance within a census is never an uncounted or retryable build phase', async t => {
  const fixture = await generatedFixture(t)
  const readdir = fs.readdir.bind(fs)
  let removed = false, reads = 0
  t.mock.method(fs, 'readdir', async (...args) => {
    const result = await readdir(...args)
    if (args[0] === join(fixture.parent, 'output') && !removed) {
      removed = true
      await fs.unlink(join(fixture.parent, 'output/payload'))
    }
    return result
  })
  syncBuiltinESMExports()
  frontendUnit.epoch = () => Object.freeze({ revision: reads++, transitioning: false })
  await assert.rejects(native.composedBudget(fixture.owned.path), { message: 'native-runtime-owner-changed' })
  assert.equal(reads, 1)
})

test('v2 within-census generated child replacement remains fatal under an unchanged parent', async t => {
  const fixture = await generatedFixture(t)
  const readdir = fs.readdir.bind(fs)
  let replaced = false
  t.mock.method(fs, 'readdir', async (...args) => {
    const result = await readdir(...args)
    if (args[0] === join(fixture.parent, 'output') && !replaced) {
      replaced = true
      await fs.rename(join(fixture.parent, 'output'), join(fixture.parent, 'retained-output'))
      await fs.mkdir(join(fixture.parent, 'output'), { mode: 0o700 })
      await fs.writeFile(join(fixture.parent, 'output/payload'), 'replacement', { mode: 0o600 })
    }
    return result
  })
  syncBuiltinESMExports()
  await assert.rejects(native.composedBudget(fixture.owned.path), { message: 'native-runtime-owner-changed' })
})

test('v2 alias identity checks reject foreign owners and extra hardlinks on the actual slot', async t => {
  const fixture = await generatedFixture(t)
  const lstat = fs.lstat.bind(fs)
  let invalid = { uid: process.getuid() + 1 }
  t.mock.method(fs, 'lstat', async (...args) => {
    const result = await lstat(...args)
    if (args[0] === join(fixture.backups, '3')) Object.assign(result, invalid)
    return result
  })
  syncBuiltinESMExports()
  await assert.rejects(native.composedBudget(fixture.owned.path), { message: 'native-runtime-entry-invalid' })
  invalid = { nlink: 2 }
  await assert.rejects(native.composedBudget(fixture.owned.path), { message: 'native-runtime-entry-invalid' })
})

test('v2 fixed frontend scan roots may not become unscanned regular files', async t => {
  const fixture = await generatedFixture(t)
  await fs.writeFile(join(fixture.owned.path, 'frontend'), 'synthetic-private-value', { mode: 0o600 })
  await assert.rejects(native.composedBudget(fixture.owned.path, ['synthetic-private-value']),
    { message: 'native-runtime-entry-invalid' })
})

test('v2 fixed frontend privacy scanning covers link text and generated bytes without following aliases', async t => {
  const fixture = await generatedFixture(t)
  assert.deepEqual(await native.composedBudget(fixture.owned.path, ['absent-synthetic-private-value']),
    await native.composedBudget(fixture.owned.path))
  await assert.rejects(native.composedBudget(fixture.owned.path, ['.output/public']),
    { message: 'plaintext-private-value-persisted' })
  const privateValue = 'synthetic-private-across-chunk-boundary'
  await fs.writeFile(join(fixture.parent, 'output/payload'), Buffer.concat([
    Buffer.alloc(65530, 65), Buffer.from(privateValue), Buffer.alloc(10, 66),
  ]))
  await assert.rejects(native.composedBudget(fixture.owned.path, [privateValue]),
    { message: 'plaintext-private-value-persisted' })
  await fs.writeFile(join(fixture.parent, 'output/payload'), 'clean', { mode: 0o600 })
  await fs.writeFile(join(fixture.backups, '2'), privateValue, { mode: 0o600 })
  await assert.rejects(native.composedBudget(fixture.owned.path, [privateValue]),
    { message: 'plaintext-private-value-persisted' })
  await fs.unlink(join(fixture.backups, '2'))
  await fs.mkdir(join(fixture.owned.path, 'frontend'), { mode: 0o700 })
  await fs.writeFile(join(fixture.owned.path, 'frontend/config'), privateValue, { mode: 0o600 })
  await assert.rejects(native.composedBudget(fixture.owned.path, [privateValue]),
    { message: 'plaintext-private-value-persisted' })
})

test('the runtime tree accepts exactly 256MiB and 2GiB free at the boundary', async t => {
  fakeTree(t, { bytes: native.limits.treeBytes })
  assert.equal(await native.treeBudget(runtime.path), native.limits.treeBytes)
})

for (const [name, settings, message] of [
  ['one-byte excess', { bytes: native.limits.treeBytes + 1 }, 'native-runtime-size-exceeded'],
  ['aggregate size excess', { bytes: 134217729, entries: 2 }, 'native-runtime-size-exceeded'],
  ['insufficient free disk', { free: native.limits.freeBytes - 1 }, 'native-disk-headroom-required'],
  ['excess entry count', { entries: native.limits.treeEntries + 1 }, 'native-runtime-entry-invalid'],
  ['symlink', { symlink: true }, 'native-runtime-entry-invalid'],
  ['different owner', { uid: process.getuid() + 1 }, 'native-runtime-entry-invalid'],
  ['unexpected special file', { special: true }, 'native-runtime-special-file'],
]) {
  test(`runtime budget rejects ${name} without creating native files`, async t => {
    fakeTree(t, settings)
    await assert.rejects(native.treeBudget(runtime.path), { name: 'LiveFailure', message })
  })
}

function fakeProcesses(t, { descendants = [], stubborn = false, orphan = false } = {}) {
  const children = []
  const signals = []
  const live = new Set(descendants)
  const identities = new Map()
  let pid = 30000
  const finish = (child, code = 0) => {
    live.delete(child.pid)
    if (!orphan) for (const descendant of descendants) live.delete(descendant)
    child.emit('exit', code)
    child.emit('close', code)
  }
  const sendSignal = (target, signal) => {
    assert.equal(live.has(target), true, 'Only an owned live mock PID can receive a signal')
    signals.push([target, signal])
    if (signal === 'SIGSTOP' || (stubborn && signal !== 'SIGKILL')) return true
    const child = children.find(item => item.pid === target)
    if (child) finish(child)
    else live.delete(target)
    return true
  }
  t.mock.method(process, 'kill', sendSignal)
  t.mock.method(childProcess, 'spawn', (command, args, config) => {
    const child = new EventEmitter()
    child.pid = ++pid
    child.command = command
    child.args = args
    child.config = config
    child.input = []
    child.extra = []
    child.stdin = new Writable({ write(chunk, encoding, done) { child.input.push(Buffer.from(chunk)); done() } })
    child.stdout = new EventEmitter()
    child.stderr = new EventEmitter()
    child.stdio = [child.stdin, child.stdout, child.stderr]
    if (config.stdio.length === 4) child.stdio[3] = new Writable({
      write(chunk, encoding, done) { child.extra.push(Buffer.from(chunk)); done() },
    })
    child.kill = signal => sendSignal(child.pid, signal)
    live.add(child.pid)
    children.push(child)
    return child
  })
  const queries = t.mock.method(childProcess, 'spawnSync', (command, args) => {
    if (command === '/usr/bin/pgrep') {
      assert.equal(args[0], '-P')
      const ids = live.has(Number(args[1])) && Number(args[1]) === children[0]?.pid
        ? descendants.filter(id => live.has(id)) : []
      return { status: ids.length ? 0 : 1, stdout: ids.join('\n') }
    }
    assert.equal(command, '/bin/ps')
    assert.equal(args[0], '-p')
    if (args.slice(2).join(',') === '-o,ppid=') {
      return live.has(Number(args[1])) ? { status: 0, stdout: String(children[0]?.pid) } : { status: 1, stdout: '' }
    }
    assert.deepEqual(args.slice(2), ['-o', 'lstart=', '-o', 'comm='])
    return live.has(Number(args[1]))
      ? { status: 0, stdout: identities.get(Number(args[1])) ?? `fixed-start mock-${args[1]}` }
      : { status: 1, stdout: '' }
  })
  syncBuiltinESMExports()
  t.after(() => { t.mock.restoreAll(); syncBuiltinESMExports() })
  return { children, signals, live, finish, identities, queries }
}

async function nativeCloseFixture(t, primaryFailure, unit = {}) {
  const owned = await createRuntime(root)
  const socketDirectory = join(root, '.e2e', `s${owned.id.slice(0, 16)}`)
  const held = `${owned.path}-retained-original`
  const identities = new Map([[owned.path, await fs.lstat(owned.path)]])
  const maybeStat = path => fs.lstat(path).catch(error => {
    if (error.code === 'ENOENT') return null
    throw error
  })
  await fs.mkdir(socketDirectory, { mode: 0o700 })
  const directoryIdentity = await fs.lstat(socketDirectory)
  identities.set(socketDirectory, directoryIdentity)
  await fs.writeFile(join(socketDirectory, 'owner'), JSON.stringify({ root, id: owned.id }), { flag: 'wx', mode: 0o600 })
  const populate = async () => {
    for (const name of ['storage', 'logs', 'tmp', 'home', 'client_body', 'fastcgi', 'proxy', 'scgi', 'uwsgi']) {
      await fs.mkdir(join(owned.path, name), { recursive: true, mode: 0o700 })
    }
    await fs.writeFile(join(owned.path, 'owner'), JSON.stringify({ root, id: owned.id }), { mode: 0o600 })
    await fs.writeFile(join(owned.path, 'retention-witness'), 'synthetic-owned-retention-witness', { mode: 0o600 })
  }
  await populate()
  frontendUnit.epoch = () => Object.freeze({ revision: 0, transitioning: false })
  frontendUnit.inspect = async () => inventory(0)
  t.after(async () => {
    t.mock.restoreAll()
    syncBuiltinESMExports()
    frontendUnit.epoch = () => Object.freeze({ revision: 0, transitioning: false })
    frontendUnit.inspect = async () => inventory(0)
    delete frontendUnit.close
    delete frontendUnit.stop
    delete frontendUnit.until
    process.off('SIGINT', binding.interruptedHandler)
    process.off('SIGTERM', binding.interruptedHandler)
    for (const [path, expected] of identities) {
      const current = await maybeStat(path)
      if (!current) continue
      assert.ok(current.isDirectory() && !current.isSymbolicLink() && current.uid === process.getuid()
        && current.dev === expected.dev && current.ino === expected.ino, 'Only an identity-proven test directory may be disposed')
      assert.deepEqual(JSON.parse(await fs.readFile(join(path, 'owner'), 'utf8')), { root, id: owned.id })
    }
    for (const path of identities.keys()) if (await maybeStat(path)) await fs.rm(path, { recursive: true })
  })
  const binding = native.bindNativeCloseFixture(owned, socketDirectory, directoryIdentity, primaryFailure, unit)
  frontendUnit.until ??= () => binding.cleanupDeadline()
  return {
    ...binding, owned, socketDirectory, held, maybeStat,
    async replaceDuringScan() {
      assert.equal(await maybeStat(held), null)
      await fs.rename(owned.path, held)
      identities.set(held, identities.get(owned.path))
      await fs.mkdir(owned.path, { mode: 0o700 })
      identities.set(owned.path, await fs.lstat(owned.path))
      await populate()
      await fs.writeFile(join(owned.path, 'foreign-sentinel'), 'synthetic-replacement-must-survive', { mode: 0o600 })
    },
  }
}

for (const scenario of ['replaced-runtime', 'unregistered-alias', 'scan-io-failure', 'private-match']) {
  for (const prior of [false, true]) {
    test(`final scan retention: ${scenario}, existing primary failure ${prior}`, async t => {
      const fake = fakeProcesses(t)
      const primary = prior ? new LiveFailure('native-existing-case-failed') : undefined
      const fixture = await nativeCloseFixture(t, primary)
      const process = fixture.owner.start('/synthetic/owned-close-fixture', [], { env: {}, service: 'fpm' })
      const readdir = fs.readdir.bind(fs)
      const rm = fs.rm.bind(fs)
      const disposals = []
      let rootScans = 0
      if (scenario === 'unregistered-alias') {
        await fs.mkdir(join(fixture.owned.path, 'frontend-outputs'), { mode: 0o700 })
        await fs.symlink('.output/public', join(fixture.owned.path, 'frontend-outputs/3'))
      } else if (scenario === 'scan-io-failure') {
        await fs.rmdir(join(fixture.owned.path, 'logs'))
      } else if (scenario === 'private-match') {
        await fs.writeFile(join(fixture.owned.path, 'logs/private-fixture'), 'synthetic-final-scan-private-canary', { mode: 0o600 })
      }
      t.mock.method(fs, 'readdir', async (...args) => {
        const result = await readdir(...args)
        if (args[0] === fixture.owned.path) {
          rootScans++
          assert.equal(fake.live.size, 0, 'Owned processes must stop before final scanning')
          if (scenario === 'replaced-runtime' && rootScans === 1) await fixture.replaceDuringScan()
        }
        return result
      })
      t.mock.method(fs, 'rm', async (path, ...args) => {
        if ([fixture.owned.path, fixture.socketDirectory].includes(path)) {
          disposals.push(path === fixture.owned.path ? 'runtime' : 'socket')
        }
        return rm(path, ...args)
      })
      syncBuiltinESMExports()
      const pending = fixture.close()
      assert.equal(fixture.close(), pending)
      const error = await pending.then(() => null, error => error)
      const runtimeInfo = await fixture.maybeStat(fixture.owned.path)
      const socketInfo = await fixture.maybeStat(fixture.socketDirectory)
      const originalInfo = await fixture.maybeStat(fixture.held)
      t.diagnostic(JSON.stringify({
        scenario, prior_primary: prior, runtime_retained: runtimeInfo !== null, socket_retained: socketInfo !== null,
        original_retained: scenario === 'replaced-runtime' ? originalInfo !== null : null,
        owned_processes_stopped: fake.live.size === 0, destructive_calls: disposals.length,
      }))
      assert.ok(rootScans > 0)
      assert.ok(runtimeInfo?.isDirectory(), 'A failed final scan must retain the actual runtime tree')
      assert.ok(socketInfo?.isDirectory(), 'A failed final scan must retain socket containment')
      if (scenario === 'replaced-runtime') {
        assert.notEqual(runtimeInfo.ino, originalInfo.ino)
        assert.equal(await fs.readFile(join(fixture.owned.path, 'foreign-sentinel'), 'utf8'), 'synthetic-replacement-must-survive')
        assert.equal(await fs.readFile(join(fixture.held, 'retention-witness'), 'utf8'), 'synthetic-owned-retention-witness')
      }
      assert.equal(await fs.readFile(join(fixture.owned.path, 'retention-witness'), 'utf8'), 'synthetic-owned-retention-witness')
      assert.deepEqual(disposals, [], 'A rejected final scan must prohibit every destructive containment call')
      assert.deepEqual(fake.signals, [[process.child.pid, 'SIGQUIT']])
      assert.equal(error?.cleanup_failed, true)
      assert.equal(error.cleanup_failure_code, 'native-backend-cleanup-failed')
      if (primary) assert.equal(error, primary, 'The original primary failure must survive cleanup')
      else assert.equal(error.message, 'native-backend-cleanup-failed')
      await assert.rejects(fixture.close(), error)
    })
  }
}

test('final scan cleanup uses one absolute ninety-second deadline across elapsed filesystem work', async t => {
  const fake = fakeProcesses(t)
  const fixture = await nativeCloseFixture(t)
  fixture.owner.start('/synthetic/owned-close-fixture', [], { env: {}, service: 'fpm' })
  let now = 100000
  const deadlines = []
  const setTimeout = globalThis.setTimeout
  const readdir = fs.readdir.bind(fs)
  t.mock.method(performance, 'now', () => now)
  t.mock.method(globalThis, 'setTimeout', (callback, delay, ...args) => {
    if (delay > 5000) deadlines.push(now + delay)
    return setTimeout(callback, delay, ...args)
  })
  t.mock.method(fs, 'readdir', async (...args) => {
    const result = await readdir(...args)
    if (args[0] === fixture.owned.path) now += 1000
    return result
  })
  syncBuiltinESMExports()
  await fixture.close()
  assert.deepEqual(deadlines, [190000], 'One shared cleanup timer must span every filesystem phase')
  assert.ok(now > 100000, 'Filesystem work must consume the original clock, not start another one')
  assert.equal(await fixture.maybeStat(fixture.owned.path), null)
  assert.equal(await fixture.maybeStat(fixture.socketDirectory), null)
  assert.equal(fake.live.size, 0)
})

for (const prior of [false, true]) {
  test(`final scan successful cleanup preserves ordinary disposal and primary failure ${prior}`, async t => {
    const fake = fakeProcesses(t)
    const primary = prior ? new LiveFailure('native-existing-startup-failed') : undefined
    const fixture = await nativeCloseFixture(t, primary)
    const process = fixture.owner.start('/synthetic/owned-close-fixture', [], { env: {}, service: 'fpm' })
    const pending = fixture.close()
    assert.equal(fixture.close(), pending)
    if (primary) {
      await assert.rejects(pending, error => error === primary)
      assert.equal(Object.hasOwn(primary, 'cleanup_failed'), false)
    } else await pending
    assert.equal(await fixture.maybeStat(fixture.owned.path), null)
    assert.equal(await fixture.maybeStat(fixture.socketDirectory), null)
    assert.deepEqual(fake.signals, [[process.child.pid, 'SIGQUIT']])
    assert.equal(fake.live.size, 0)
    assert.equal(native.browserLimits.cleanupMs, 90000)
  })
}

test('retained stop is a distinct browser handle operation and keeps real owned containment', async t => {
  const primary = new LiveFailure('native-source-not-quiescent')
  const fixture = await nativeCloseFixture(t, primary)
  const state = fixture.owner.start(fixtureNode, [
    '-e', 'process.stdout.write("owned-retain-fixture\\n"); setInterval(() => {}, 1000)',
  ], { env: processEnvironment({ PATH: '/usr/bin:/bin', HOME: '/nonexistent' }) })
  try {
    await new Promise((resolveReady, reject) => {
      state.child.stdout.once('data', resolveReady)
      state.child.once('error', reject)
    })
    assert.equal(typeof fixture.stopAndRetain, 'function', 'Unsafe source quiescence requires an explicit retained-stop seam')
    const stopped = fixture.stopAndRetain(performance.now() + 2000)
    assert.equal(fixture.stopAndRetain(performance.now() + 3000), stopped)
    assert.equal(await stopped, undefined)
    assert.equal(state.finished, true)
    assert.equal(state.stdout.toString(), 'owned-retain-fixture\n')
    assert.deepEqual(fixture.comparisons(), ['synthetic-final-scan-private-canary'])
    assert.equal(await fs.readFile(join(fixture.owned.path, 'retention-witness'), 'utf8'), 'synthetic-owned-retention-witness')
    assert.ok((await fixture.maybeStat(fixture.socketDirectory))?.isDirectory())
    await assert.rejects(fixture.close(), error => error === primary)
    assert.ok((await fixture.maybeStat(fixture.owned.path))?.isDirectory())
  } finally {
    await fixture.owner.close()
  }
})

function deferred() {
  let resolve, reject
  const promise = new Promise((accept, refuse) => { resolve = accept; reject = refuse })
  promise.catch(() => {})
  return { promise, resolve, reject }
}

function producerFailure(until, code = 'frontend-start-failed') {
  const error = new NativeHarnessFailure(code)
  if (until !== undefined) Object.defineProperty(error, 'cleanupUntil', { value: until, configurable: true })
  return error
}

async function ownedRetainDummy(owner) {
  const state = owner.start(fixtureNode, [
    '-e', 'process.stdout.write("retained-dummy-ready\\n"); setInterval(() => {}, 1000)',
  ], { env: processEnvironment({ PATH: '/usr/bin:/bin', HOME: '/nonexistent' }) })
  await new Promise((resolveReady, reject) => {
    state.child.stdout.once('data', resolveReady)
    state.child.once('error', reject)
  })
  const identity = execFileSync('/bin/ps', ['-p', String(state.child.pid), '-o', 'lstart=', '-o', 'comm='], {
    env: processEnvironment(), encoding: 'utf8', timeout: 1000,
  }).trim()
  if (state.identity !== identity) {
    // The owner would refuse to stop this dummy, so stop it here and fail now rather than at a deadline.
    state.child.kill('SIGKILL')
    await native.beforeDeadline(state.done, performance.now() + 2000)
    assert.fail(`The owner stamped the dummy ${JSON.stringify(state.identity)}, but it runs as ${JSON.stringify(identity)}`)
  }
  return {
    state,
    async finishFixture() {
      // Fixture hygiene is outside the asserted retained-stop deadline and never counts as its success.
      if (!state.finished) {
        const current = execFileSync('/bin/ps', ['-p', String(state.child.pid), '-o', 'lstart=', '-o', 'comm='], {
          env: processEnvironment(), encoding: 'utf8', timeout: 1000,
        }).trim()
        assert.equal(current, identity, 'Only the original dummy may receive the fixture teardown signal')
        state.child.kill('SIGKILL')
      }
      await native.beforeDeadline(state.done, performance.now() + 2000)
    },
  }
}

function fixtureProcessStamp(pid, until) {
  assert.ok(performance.now() < until)
  const result = childProcess.spawnSync('/bin/ps', ['-p', String(pid), '-o', 'lstart=', '-o', 'comm='], {
    env: processEnvironment(), encoding: 'utf8', maxBuffer: 16384,
    timeout: Math.max(1, Math.min(1000, Math.ceil(until - performance.now()))),
  })
  assert.ok(performance.now() < until)
  if (result.status === 1 && !result.error) return null
  assert.equal(result.error, undefined)
  assert.equal(result.status, 0)
  return result.stdout.trim()
}

test('retained stop independently stops a genuinely recorded child holding pipes after its root exits', async t => {
  const owner = native.processOwner(true)
  const childCode = 'process.stdout.write("held-child-ready\\n"); setInterval(() => {}, 1000); setTimeout(() => process.exit(92), 15000)'
  const rootCode = `
    const { spawn } = require('node:child_process')
    process.on('SIGUSR2', () => process.exit(0))
    const child = spawn(process.execPath, ['-e', ${JSON.stringify(childCode)}], { stdio: ['ignore', 'inherit', 'inherit'] })
    child.once('error', () => process.exit(91))
    process.stdout.write('held-root-ready\\n')
    setInterval(() => {}, 1000)
    setTimeout(() => process.exit(93), 20000)
  `
  let state, childPid, childStamp, other
  try {
    other = await ownedRetainDummy(owner)
    state = owner.start(fixtureNode, ['-e', rootCode], {
      env: processEnvironment({ PATH: '/usr/bin:/bin', HOME: '/nonexistent' }), service: true,
    })
    const bootstrapUntil = performance.now() + 5000
    await native.beforeDeadline(new Promise((resolve, reject) => {
      const ready = () => {
        if (state.stdout.includes('held-child-ready\n')) {
          state.child.stdout.off('data', ready)
          resolve()
        }
      }
      state.child.stdout.on('data', ready)
      state.child.once('error', reject)
      ready()
    }), bootstrapUntil)
    const children = owner.rememberChildren(state)
    assert.equal(children.length, 1)
    childPid = children[0]
    childStamp = fixtureProcessStamp(childPid, bootstrapUntil)
    assert.ok(childStamp)
    const exited = new Promise(resolve => state.child.once('exit', resolve))
    assert.equal(fixtureProcessStamp(state.child.pid, bootstrapUntil), state.identity)
    state.child.kill('SIGUSR2')
    await native.beforeDeadline(exited, bootstrapUntil)
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(state.exited, true)
    assert.equal(state.unexpectedExit, true)
    assert.equal(state.finished, false, 'The genuine child must still hold its exited root pipe open')
    assert.equal(fixtureProcessStamp(childPid, bootstrapUntil), childStamp)
    const captured = Buffer.from(state.stdout)
    const until = performance.now() + 1500
    const stopped = owner.stopAndRetain(until)
    stopped.catch(() => {})
    assert.equal(owner.stopAndRetain(until), stopped)
    await native.beforeDeadline(Promise.all([state.done, other.state.done]), until)
    while (fixtureProcessStamp(childPid, until) !== null) {
      await new Promise(resolve => setTimeout(resolve, Math.min(10, Math.max(1, until - performance.now()))))
    }
    await assert.rejects(stopped, { message: 'native-owned-process-cleanup-failed' })
    assert.equal(state.finished, true)
    assert.equal(other.state.finished, true)
    assert.deepEqual(state.stdout, captured)
    assert.equal(other.state.stdout.toString(), 'retained-dummy-ready\n')
    t.diagnostic(JSON.stringify({
      genuine_root_exited: true, child_recorded_before_exit: true, inherited_pipe_initially_open: true,
      child_stopped_before_original_deadline: true, other_owner_stopped: true,
      buffers_retained: true, original_root_failure_retained: true,
    }))
  } finally {
    // Fixture hygiene has fresh identity authority; neither it nor the safety exits
    // qualify the stop. Kill first and assert afterwards: a stranded tree outlives the
    // whole run on its safety exits and starves every later retained-stop test.
    const cleanupUntil = performance.now() + 3000
    const observed = []
    if (state && childPid === undefined && !state.exited) {
      const children = owner.rememberChildren(state)
      observed.push(['recorded children', children.length <= 1, true])
      if (children.length) {
        childPid = children[0]
        childStamp = fixtureProcessStamp(childPid, cleanupUntil)
      }
    }
    if (childPid !== undefined) {
      const current = fixtureProcessStamp(childPid, cleanupUntil)
      if (current !== null) {
        observed.push(['child identity', current, childStamp])
        process.kill(childPid, 'SIGKILL')
      }
    }
    if (state && !state.exited) {
      observed.push(['root identity', fixtureProcessStamp(state.child.pid, cleanupUntil), state.identity])
      state.child.kill('SIGKILL')
    }
    if (state) await native.beforeDeadline(state.done, cleanupUntil)
    if (other) await other.finishFixture()
    for (const [label, actual, expected] of observed) assert.equal(actual, expected, label)
  }
})

test('retained stop begins all genuine owner stops before awaiting frontend or readiness quiescence', async t => {
  const start = deferred(), stopped = deferred(), readiness = deferred()
  const calls = []
  frontendUnit.stop = (promise, until) => {
    assert.equal(promise, start.promise)
    calls.push(['frontend', until])
    return stopped.promise
  }
  frontendUnit.close = () => { assert.fail('Retention must never invoke normal frontend close') }
  const primary = new LiveFailure('native-source-not-quiescent')
  const fixture = await nativeCloseFixture(t, primary, {
    frontendStart: start.promise, readiness: { close() { calls.push(['readiness']); return readiness.promise } },
  })
  const dummy = await ownedRetainDummy(fixture.owner)
  try {
    const until = performance.now() + 2000
    let resolved = false
    const stop = fixture.stopAndRetain(until)
    stop.then(() => { resolved = true })
    assert.throws(() => fixture.owner.start(process.execPath, ['-e', 'throw 0'], { env: {} }), { message: 'native-interrupted' })
    await dummy.state.done
    assert.equal(resolved, false)
    assert.deepEqual(calls, [['frontend', until], ['readiness']])
    assert.equal(dummy.state.stdout.toString(), 'retained-dummy-ready\n')
    assert.deepEqual(fixture.privateComparisons(), ['synthetic-final-scan-private-canary'])
    const close = fixture.close()
    close.catch(() => {})
    stopped.resolve()
    start.resolve({})
    readiness.resolve()
    await stop
    await assert.rejects(close, error => error === primary)
    assert.equal(fixture.close(), close)
    assert.ok(await fixture.maybeStat(fixture.owned.path))
    assert.ok(await fixture.maybeStat(fixture.socketDirectory))
  } finally { await dummy.finishFixture() }
})

for (const reason of [undefined, null, false, 0]) {
  test(`retained stop preserves rejection even for falsey frontend reason ${String(reason)}`, async t => {
    const start = Promise.resolve({})
    const calls = []
    frontendUnit.stop = promise => { assert.equal(promise, start); calls.push('frontend'); return Promise.reject(reason) }
    frontendUnit.close = () => { assert.fail('No ordinary frontend close') }
    const primary = new LiveFailure('native-existing-case-failed')
    const fixture = await nativeCloseFixture(t, primary, {
      frontendStart: start, readiness: { close() { calls.push('readiness'); return Promise.resolve() } },
    })
    const dummy = await ownedRetainDummy(fixture.owner)
    try {
      // This cleanup settles in ~100ms; 20s is headroom. The timeouts it once hit were not runner
      // stalls but the Node fixture identity drift described at fixtureNode.
      const until = performance.now() + 20000
      const stop = fixture.stopAndRetain(until)
      await assert.rejects(stop, { message: 'native-backend-cleanup-failed' })
      await native.beforeDeadline(dummy.state.done, until)
      assert.equal(dummy.state.finished, true)
      assert.deepEqual(calls, ['frontend', 'readiness'])
      assert.equal(fixture.stopAndRetain(performance.now() + 20000), stop)
      await assert.rejects(fixture.close(), error => error === primary && error.cleanup_failed === true)
      assert.ok(await fixture.maybeStat(fixture.owned.path))
      assert.deepEqual(fixture.comparisons(), ['synthetic-final-scan-private-canary'])
    } finally { await dummy.finishFixture() }
  })
}

test('retained stop never removes either replaced containment or its original and never scans', async t => {
  const fixture = await nativeCloseFixture(t, new LiveFailure('native-existing-owner-unknown'))
  await fixture.replaceDuringScan()
  await fs.mkdir(join(fixture.owned.path, 'frontend-outputs'), { mode: 0o700 })
  await fs.symlink('.output/public', join(fixture.owned.path, 'frontend-outputs/3'))
  const dummy = await ownedRetainDummy(fixture.owner)
  t.mock.method(frontendUnit, 'inspect', () => { assert.fail('No census may certify an unknown source close') })
  t.mock.method(fs, 'rm', () => { assert.fail('No retained containment may be removed') })
  syncBuiltinESMExports()
  try {
    await fixture.stopAndRetain(performance.now() + 2000)
    await assert.rejects(fixture.close())
    assert.equal(dummy.state.finished, true)
    assert.equal(await fs.readFile(join(fixture.owned.path, 'foreign-sentinel'), 'utf8'), 'synthetic-replacement-must-survive')
    assert.equal(await fs.readFile(join(fixture.held, 'retention-witness'), 'utf8'), 'synthetic-owned-retention-witness')
    assert.equal(await fs.readlink(join(fixture.owned.path, 'frontend-outputs/3')), '.output/public')
    assert.ok(await fixture.maybeStat(fixture.socketDirectory))
  } finally { await dummy.finishFixture() }
})

test('retained deadline tightening keeps one cached result and cannot dispose after late quiescence', async t => {
  const start = deferred(), stopped = deferred()
  const deadlines = []
  frontendUnit.stop = (promise, until) => { assert.equal(promise, start.promise); deadlines.push(until); return stopped.promise }
  frontendUnit.close = () => { assert.fail('No normal close') }
  const fixture = await nativeCloseFixture(t, undefined, { frontendStart: start.promise })
  const first = performance.now() + 2000
  const pending = fixture.stopAndRetain(first)
  pending.catch(() => {})
  const tighter = performance.now() + 25
  assert.equal(fixture.stopAndRetain(tighter), pending)
  await assert.rejects(pending, error => error.message === 'native-backend-cleanup-failed' && error.cleanupUntil === tighter)
  stopped.resolve()
  start.resolve({})
  await new Promise(resolveTurn => setImmediate(resolveTurn))
  assert.equal(fixture.stopAndRetain(performance.now() + 5000), pending)
  await assert.rejects(fixture.close())
  assert.deepEqual(deadlines, [first, tighter, tighter])
  assert.ok(await fixture.maybeStat(fixture.owned.path))
})

for (const [name, deadline] of [
  ['nonfinite', () => NaN], ['infinite', () => Infinity], ['wall-clock', () => Date.now()],
  ['string', () => '1000'], ['missing', () => undefined], ['expired', () => performance.now() - 1],
]) {
  test(`known browser owner latches ${name} deadline failure without another cleanup allowance`, async t => {
    const start = deferred(), deadlines = []
    frontendUnit.stop = (promise, until) => {
      assert.equal(promise, start.promise)
      deadlines.push(until)
      return Promise.reject(producerFailure(until, 'frontend-retained-stop-unknown'))
    }
    frontendUnit.close = () => { assert.fail('Invalid cleanup input cannot authorize restoration') }
    const fixture = await nativeCloseFixture(t, undefined, { frontendStart: start.promise })
    const requested = deadline()
    const stop = fixture.stopAndRetain(requested)
    await assert.rejects(stop, { message: 'native-backend-cleanup-failed' })
    assert.equal(fixture.stopAndRetain(performance.now() + 2000), stop)
    fixture.interruptedHandler()
    await assert.rejects(fixture.close())
    assert.ok(deadlines.every(value => value === deadlines[0]))
    assert.equal(deadlines[0], name === 'expired' ? requested : undefined)
    assert.ok(await fixture.maybeStat(fixture.owned.path))
    assert.deepEqual(fixture.privateComparisons(), ['synthetic-final-scan-private-canary'])
    start.reject(producerFailure(deadlines[0]))
  })
}

test('retention wins a pending ordinary close and still observes the genuine process stop', async t => {
  const inspection = deferred()
  const fixture = await nativeCloseFixture(t, undefined, { inspection: inspection.promise })
  const dummy = await ownedRetainDummy(fixture.owner)
  try {
    const close = fixture.close()
    close.catch(() => {})
    const stop = fixture.stopAndRetain(performance.now() + 2000)
    await stop
    await assert.rejects(close, { message: 'native-backend-retained' })
    inspection.resolve()
    await new Promise(resolveTurn => setImmediate(resolveTurn))
    assert.equal(dummy.state.finished, true)
    assert.equal(fixture.close(), close)
    assert.ok(await fixture.maybeStat(fixture.owned.path))
    assert.deepEqual(fixture.comparisons(), ['synthetic-final-scan-private-canary'])
  } finally { await dummy.finishFixture() }
})

test('late final-startup census settlement cannot pass the publication boundary after retention', async t => {
  const entered = deferred(), release = deferred()
  const fixture = await nativeCloseFixture(t)
  const readdir = fs.readdir.bind(fs)
  let observed = false
  t.mock.method(fs, 'readdir', async (path, ...args) => {
    if (path === fixture.owned.path && !observed) {
      observed = true
      entered.resolve()
      await release.promise
    }
    return readdir(path, ...args)
  })
  syncBuiltinESMExports()
  const finalScan = fixture.observeFinalScan()
  finalScan.catch(() => {})
  await entered.promise
  await fixture.stopAndRetain(performance.now() + 1000)
  release.resolve()
  await assert.rejects(finalScan, { message: 'native-runtime-unavailable' })
  await assert.rejects(fixture.close(), { message: 'native-backend-retained' })
  assert.ok(await fixture.maybeStat(fixture.owned.path))
})

test('a retained request after a real disposal boundary reports uncertainty rather than restoration', async t => {
  const fixture = await nativeCloseFixture(t)
  const entered = deferred(), release = deferred(), disposed = deferred()
  const rm = fs.rm.bind(fs)
  t.mock.method(fs, 'rm', async (path, ...args) => {
    if (path === fixture.socketDirectory) {
      entered.resolve()
      await release.promise
      return rm(path, ...args).then(disposed.resolve, error => { disposed.reject(error); throw error })
    }
    return rm(path, ...args)
  })
  syncBuiltinESMExports()
  const close = fixture.close()
  close.catch(() => {})
  await entered.promise
  const until = performance.now() + 1000
  const stop = fixture.stopAndRetain(until)
  await assert.rejects(stop, { message: 'native-backend-cleanup-failed' })
  await assert.rejects(close)
  release.resolve()
  await native.beforeDeadline(disposed.promise, until)
  assert.ok(await fixture.maybeStat(fixture.owned.path), 'No subsequent runtime removal is allowed')
})

test('ordinary close cannot report a fresh success after retention was requested too late', async t => {
  const fixture = await nativeCloseFixture(t)
  const ordinary = fixture.close()
  await ordinary
  assert.equal(await fixture.maybeStat(fixture.owned.path), null)
  await assert.rejects(fixture.stopAndRetain(performance.now() + 1000), { message: 'native-backend-cleanup-failed' })
  const retainedClose = fixture.close()
  assert.notEqual(retainedClose, ordinary)
  await assert.rejects(retainedClose, { message: 'native-backend-cleanup-failed' })
  assert.equal(fixture.close(), retainedClose)
})

test('retained stopping reports uncertainty after ordinary process buffer disposal', async t => {
  const fixture = await nativeCloseFixture(t)
  const dummy = await ownedRetainDummy(fixture.owner)
  try {
    await fixture.owner.close(performance.now() + 2000)
    assert.equal(dummy.state.stdout.length, 0)
    await assert.rejects(fixture.stopAndRetain(performance.now() + 1000), { message: 'native-backend-cleanup-failed' })
    await assert.rejects(fixture.close(), { message: 'native-backend-cleanup-failed' })
    assert.ok(await fixture.maybeStat(fixture.owned.path))
    assert.ok(await fixture.maybeStat(fixture.socketDirectory))
  } finally { await dummy.finishFixture() }
})

test('a synchronous frontend close failure retains comparisons and starts the separate retained stop', async t => {
  const start = Promise.resolve({})
  const until = performance.now() + 2000
  const fixture = await nativeCloseFixture(t, undefined, { frontendStart: start })
  let retainedCalls = 0
  frontendUnit.close = () => { throw producerFailure(until, 'frontend-close-failed') }
  frontendUnit.stop = (promise, deadline) => {
    assert.equal(promise, start)
    assert.equal(deadline, until)
    retainedCalls++
    return Promise.resolve()
  }
  await assert.rejects(fixture.close(), { message: 'native-backend-cleanup-failed' })
  assert.equal(retainedCalls, 1)
  assert.deepEqual(fixture.comparisons(), ['synthetic-final-scan-private-canary'])
  assert.ok(await fixture.maybeStat(fixture.owned.path))
})

test('a frozen retained primary uses a fixed wrapper with observable cleanup failure', async t => {
  const primary = Object.freeze(new LiveFailure('native-original-primary'))
  const fixture = await nativeCloseFixture(t, primary)
  await fixture.stopAndRetain(performance.now() + 1000)
  await assert.rejects(fixture.close(), error => {
    assert.notEqual(error, primary)
    assert.equal(error.message, 'native-backend-retained')
    assert.equal(error.cleanup_failed, true)
    assert.equal(error.cleanup_failure_code, 'native-backend-retained')
    assert.equal(Object.getOwnPropertyDescriptor(error, 'cleanupUntil').enumerable, false)
    return true
  })
})

for (const kind of ['configurable-data', 'configurable-accessor', 'nonconfigurable-data']) {
  test(`retained cleanup replaces only its own clock, not a poisoned ${kind} primary timestamp`, async t => {
    const primary = new LiveFailure('native-original-primary')
    let getterCalls = 0
    Object.defineProperty(primary, 'cleanupUntil', kind === 'configurable-accessor'
      ? { get() { getterCalls++; return Date.now() }, configurable: true }
      : { value: Date.now(), configurable: kind === 'configurable-data' })
    const fixture = await nativeCloseFixture(t, primary)
    const until = performance.now() + 1000
    await fixture.stopAndRetain(until)
    await assert.rejects(fixture.close(), error => {
      assert.equal(error === primary, kind !== 'nonconfigurable-data')
      assert.equal(error.cleanup_failed, true)
      const descriptor = Object.getOwnPropertyDescriptor(error, 'cleanupUntil')
      assert.equal(descriptor.value, until)
      assert.equal(descriptor.enumerable, false)
      assert.equal(getterCalls, 0)
      assert.equal(JSON.stringify(error).includes('cleanupUntil'), false)
      return true
    })
  })
}

test('missing producer provenance removes a poisoned timestamp rather than minting a cleanup clock', async t => {
  const primary = new LiveFailure('native-original-primary')
  Object.defineProperty(primary, 'cleanupUntil', { value: Date.now(), configurable: true })
  const start = deferred()
  frontendUnit.stop = () => Promise.reject(producerFailure(undefined))
  const fixture = await nativeCloseFixture(t, primary, { frontendStart: start.promise })
  const pending = fixture.observeFrontendStartup()
  start.reject(producerFailure(undefined))
  await assert.rejects(pending, error => {
    assert.equal(error, primary)
    assert.equal(Object.hasOwn(error, 'cleanupUntil'), false)
    assert.equal(error.cleanup_failed, true)
    return true
  })
  assert.ok(await fixture.maybeStat(fixture.owned.path))
})

test('a frozen browser startup primary cannot escape cleanup as a raw mutation error', async t => {
  const primary = Object.freeze(new LiveFailure('native-original-primary'))
  const start = deferred()
  frontendUnit.close = () => Promise.resolve()
  const fixture = await nativeCloseFixture(t, primary, { frontendStart: start.promise })
  const until = performance.now() + 1000
  const pending = fixture.observeFrontendStartup()
  start.reject(producerFailure(until))
  await assert.rejects(pending, error => {
    assert.ok(error instanceof LiveFailure)
    assert.equal(error.message, 'native-backend-cleanup-failed')
    assert.equal(error.cleanup_failed, true)
    assert.equal(Object.getOwnPropertyDescriptor(error, 'cleanupUntil').value, until)
    return true
  })
  assert.equal(await fixture.maybeStat(fixture.owned.path), null)
})

test('extra retained-stop arguments latch a cached failure without creating a new clock', async t => {
  const fixture = await nativeCloseFixture(t)
  const stop = fixture.stopAndRetain(performance.now() + 1000, 'unsupported')
  assert.ok(stop instanceof Promise)
  await assert.rejects(stop, error => error.message === 'native-backend-cleanup-failed'
    && !Object.hasOwn(error, 'cleanupUntil'))
  assert.equal(fixture.stopAndRetain(performance.now() + 1000), stop)
  await assert.rejects(fixture.close())
  assert.deepEqual(fixture.comparisons(), ['synthetic-final-scan-private-canary'])
  assert.ok(await fixture.maybeStat(fixture.owned.path))
})

for (const boundary of ['pre-census', 'post-census', 'ownership', 'private-scan']) {
  test(`browser ${boundary} rejection preserves its actual cleanup clock through nested source private steps`, async t => {
    const primary = boundary === 'pre-census' ? new LiveFailure('native-existing-case-failed') : undefined
    const fixture = await nativeCloseFixture(t, primary)
    const readdir = fs.readdir.bind(fs)
    let rootReads = 0
    t.mock.method(fs, 'readdir', async (path, ...args) => {
      const result = await readdir(path, ...args)
      if (path === fixture.owned.path) {
        rootReads++
        if (boundary === 'post-census') fixture.owner.interrupt()
      }
      return result
    })
    syncBuiltinESMExports()
    if (boundary === 'ownership') await fs.symlink('retention-witness', join(fixture.owned.path, 'unexpected-alias'))
    if (boundary === 'private-scan') {
      await fs.writeFile(join(fixture.owned.path, 'logs/private-fixture'), 'synthetic-final-scan-private-canary', { mode: 0o600 })
    }
    const observed = boundary === 'private-scan' ? fixture.scanPrivateFiles() : fixture.healthy()
    const failure = await observed.then(() => assert.fail('The failed observation must reject'), error => error)
    assert.ok(failure instanceof LiveFailure)
    if (primary) assert.equal(failure, primary)
    if (boundary === 'pre-census') assert.equal(rootReads, 0)
    if (boundary === 'post-census') assert.ok(rootReads > 0)
    const descriptor = Object.getOwnPropertyDescriptor(failure, 'cleanupUntil')
    assert.ok(descriptor && Object.hasOwn(descriptor, 'value'), 'The genuine observation cleanup clock must reach its caller')
    assert.equal(descriptor.value, fixture.cleanupDeadline())
    assert.equal(descriptor.enumerable, false)
    assert.ok(Number.isFinite(descriptor.value))
    await assert.rejects(privateStep('native-source-action-failed', () =>
      privateStep('native-source-http-failed', () => Promise.reject(failure))), error => {
      assert.equal(error, failure)
      assert.deepEqual(Object.getOwnPropertyDescriptor(error, 'cleanupUntil'), descriptor)
      assert.equal(JSON.stringify(error).includes('cleanupUntil'), false)
      return true
    })
    await assert.rejects(fixture.close(), error => error === failure)
    assert.ok(await fixture.maybeStat(fixture.owned.path))
  })
}

test('retained stopping cannot retrospectively certify a deadline before the observed stop', async t => {
  const fixture = await nativeCloseFixture(t)
  const before = performance.now()
  const stop = fixture.stopAndRetain(before + 1000)
  await stop
  await assert.rejects(fixture.stopAndRetain(before - 1), { message: 'native-backend-cleanup-failed' })
  await assert.rejects(fixture.stopAndRetain(NaN), { message: 'native-backend-cleanup-failed' })
  assert.equal(fixture.stopAndRetain(performance.now() + 1000), stop, 'Valid repeats observe the original completed stop')
  await assert.rejects(fixture.close(), { message: 'native-backend-retained' })
  assert.ok(await fixture.maybeStat(fixture.owned.path))
})

test('the monitor handler exposes its earlier horizon synchronously after a later successful cached stop', async t => {
  const primary = new LiveFailure('native-runtime-monitor-failed')
  const fixture = await nativeCloseFixture(t, primary)
  const dummy = await ownedRetainDummy(fixture.owner)
  try {
    assert.equal(typeof fixture.retainedCleanupUntil, 'function')
    fixture.interruptedHandler()
    const original = fixture.retainedCleanupUntil()
    const stopped = fixture.stopAndRetain(original)
    await stopped
    assert.equal(dummy.state.finished, true)
    const unrelated = new Error('Synthetic unrelated browser error')
    assert.equal(Object.hasOwn(unrelated, 'cleanupUntil'), false)
    const laterCallerUntil = performance.now() + 90000
    assert.ok(laterCallerUntil > original)
    const laterStop = fixture.stopAndRetain(laterCallerUntil)
    assert.equal(laterStop, stopped)
    assert.equal(fixture.retainedCleanupUntil(), original)
    assert.equal(await laterStop, undefined)
    assert.equal(fixture.retainedCleanupUntil(), original)
    assert.equal(Object.hasOwn(laterStop, 'cleanupUntil'), false)
    assert.equal(Object.hasOwn(unrelated, 'cleanupUntil'), false)
    await assert.rejects(fixture.close(), error => error === primary)
    assert.ok(await fixture.maybeStat(fixture.owned.path))
  } finally { await dummy.finishFixture() }
})

test('the retained clock reader rejects before the latch and never initializes a cleanup window', async t => {
  const fixture = await nativeCloseFixture(t)
  assert.equal(fixture.cleanupDeadline(), undefined)
  assert.throws(() => fixture.retainedCleanupUntil(), { message: 'native-retained-cleanup-clock-unavailable' })
  assert.equal(fixture.cleanupDeadline(), undefined)
  await fixture.close()
})

test('the retained clock reader rejects an ordinary cleanup clock without changing that cleanup', async t => {
  const inspection = deferred()
  const fixture = await nativeCloseFixture(t, undefined, { inspection: inspection.promise })
  const closing = fixture.close()
  const until = fixture.cleanupDeadline()
  assert.ok(Number.isFinite(until))
  assert.throws(() => fixture.retainedCleanupUntil(), { message: 'native-retained-cleanup-clock-unavailable' })
  assert.equal(fixture.cleanupDeadline(), until)
  inspection.resolve()
  await closing
  assert.equal(await fixture.maybeStat(fixture.owned.path), null)
})

test('the retained clock reader has zero arguments and no timer or filesystem side effects', async t => {
  const fixture = await nativeCloseFixture(t)
  const until = performance.now() + 2000
  const stopped = fixture.stopAndRetain(until)
  await stopped
  const setTimeout = t.mock.method(globalThis, 'setTimeout', () => { assert.fail('A read must not arm a timer') })
  const clearTimeout = t.mock.method(globalThis, 'clearTimeout', () => { assert.fail('A read must not change a timer') })
  const readdir = t.mock.method(fs, 'readdir', () => { assert.fail('A read must not inspect files') })
  syncBuiltinESMExports()
  try {
    for (let index = 0; index < 20; index++) assert.equal(fixture.retainedCleanupUntil(), until)
    assert.throws(() => fixture.retainedCleanupUntil('unsupported'), { message: 'native-retained-cleanup-clock-unavailable' })
    assert.equal(fixture.cleanupDeadline(), until)
    assert.equal(setTimeout.mock.callCount(), 0)
    assert.equal(clearTimeout.mock.callCount(), 0)
    assert.equal(readdir.mock.callCount(), 0)
  } finally {
    t.mock.restoreAll()
    syncBuiltinESMExports()
  }
  await assert.rejects(fixture.close(), { message: 'native-backend-retained' })
})

test('a stricter later stop synchronously updates the read horizon without replacing its Promise', async t => {
  const fixture = await nativeCloseFixture(t)
  assert.equal(typeof fixture.retainedCleanupUntil, 'function')
  const timers = new Set()
  const setTimeout = globalThis.setTimeout, clearTimeout = globalThis.clearTimeout
  t.mock.method(globalThis, 'setTimeout', (...args) => {
    const timer = setTimeout(...args)
    timers.add(timer)
    return timer
  })
  t.mock.method(globalThis, 'clearTimeout', timer => { timers.delete(timer); return clearTimeout(timer) })
  const first = performance.now() + 2000
  const stopped = fixture.stopAndRetain(first)
  await stopped
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(timers.size, 0)
  const tighter = first - 1000
  assert.equal(fixture.stopAndRetain(tighter), stopped)
  assert.equal(fixture.retainedCleanupUntil(), tighter)
  assert.equal(timers.size, 0, 'Completed-stop tightening must not leave a renewed timer')
  assert.equal(await stopped, undefined)
  assert.equal(fixture.stopAndRetain(performance.now() + 3000), stopped)
  assert.equal(fixture.retainedCleanupUntil(), tighter)
  await assert.rejects(fixture.close())
})

test('the retained clock reader returns its real past horizon rather than renewing it', async t => {
  const fixture = await nativeCloseFixture(t)
  assert.equal(typeof fixture.retainedCleanupUntil, 'function')
  const until = performance.now() + 1000
  await fixture.stopAndRetain(until)
  t.mock.method(performance, 'now', () => until + 1)
  assert.equal(fixture.retainedCleanupUntil(), until)
  assert.ok(performance.now() >= fixture.retainedCleanupUntil(), 'The caller must classify expiry as failure')
  assert.equal(fixture.cleanupDeadline(), until)
  await assert.rejects(fixture.close())
})

test('the retained clock reader never fabricates a horizon for an invalid first stop', async t => {
  const fixture = await nativeCloseFixture(t)
  assert.equal(typeof fixture.retainedCleanupUntil, 'function')
  await assert.rejects(fixture.stopAndRetain(NaN))
  assert.throws(() => fixture.retainedCleanupUntil(), { message: 'native-retained-cleanup-clock-unavailable' })
  assert.equal(fixture.cleanupDeadline(), undefined)
  await assert.rejects(fixture.close())
})

test('a genuinely requested zero horizon is observable but is not an unset-clock fallback', async t => {
  const fixture = await nativeCloseFixture(t)
  const stopped = fixture.stopAndRetain(0)
  assert.equal(fixture.retainedCleanupUntil(), 0)
  await assert.rejects(stopped)
  assert.equal(fixture.retainedCleanupUntil(), 0)
  await assert.rejects(fixture.close())
  assert.ok(await fixture.maybeStat(fixture.owned.path))
})

test('the earlier frontend Nitro origin is adopted before the backend retained stop returns', async t => {
  let now = 0
  t.mock.method(performance, 'now', () => now)
  const start = Promise.resolve({})
  const frontendStopped = Promise.resolve()
  const frontendOrigin = 10, backendObservation = 11
  const frontendUntil = frontendOrigin + 900000
  let reads = 0
  frontendUnit.stop = promise => { assert.equal(promise, start); return frontendStopped }
  frontendUnit.until = promise => { assert.equal(promise, start); reads++; return frontendUntil }
  const fixture = await nativeCloseFixture(t, undefined, { frontendStart: start })
  fixture.clock.phase('frontend-build', 1)
  fixture.clock.phase('frontend-nitro', backendObservation)
  fixture.clock.phase('frontend-ingress', 12)
  now = frontendUntil - 200
  assert.equal(fixture.clock.cleanupDeadline(), backendObservation + 900000)
  const stopped = fixture.stopAndRetain(now + 1000)
  assert.equal(fixture.retainedCleanupUntil(), frontendUntil)
  assert.equal(reads, 1, 'The actual frontend clock must be observed synchronously')
  await stopped
  assert.equal(fixture.retainedCleanupUntil(), frontendUntil)
  assert.equal(reads, 2, 'Settlement must observe any tighter actual frontend clock')
  await assert.rejects(fixture.close())
})

test('a cached successful frontend stop still transfers its earlier horizon synchronously', async t => {
  const start = Promise.resolve({})
  const frontendStopped = Promise.resolve()
  await frontendStopped
  const until = performance.now() + 2000
  const earlier = until - 1000
  frontendUnit.stop = promise => { assert.equal(promise, start); return frontendStopped }
  frontendUnit.until = promise => { assert.equal(promise, start); return earlier }
  const fixture = await nativeCloseFixture(t, undefined, { frontendStart: start })
  const stopped = fixture.stopAndRetain(until)
  assert.equal(fixture.retainedCleanupUntil(), earlier)
  assert.equal(await stopped, undefined)
  assert.equal(fixture.stopAndRetain(performance.now() + 3000), stopped)
  assert.equal(fixture.retainedCleanupUntil(), earlier)
  await assert.rejects(fixture.close())
})

test('an expired frontend cap precedes backend identity probes or signals', async t => {
  const fake = fakeProcesses(t)
  const start = Promise.resolve({})
  const until = performance.now() + 2000
  const expired = performance.now() - 1
  frontendUnit.stop = () => Promise.resolve()
  frontendUnit.until = promise => { assert.equal(promise, start); return expired }
  const fixture = await nativeCloseFixture(t, undefined, { frontendStart: start })
  const state = fixture.owner.start('/fixed/root', [], { env: {} })
  const probes = fake.queries.mock.callCount()
  const stopped = fixture.stopAndRetain(until)
  fake.finish(state.child)
  await assert.rejects(stopped)
  assert.equal(fixture.retainedCleanupUntil(), expired)
  assert.equal(fake.queries.mock.callCount(), probes, 'An expired cap cannot authorize identity queries')
  assert.deepEqual(fake.signals, [])
  await assert.rejects(fixture.close())
})

test('unknown frontend clock ownership still independently stops a real backend dummy and retains files', async t => {
  const start = Promise.resolve({})
  frontendUnit.stop = () => Promise.resolve()
  frontendUnit.until = promise => {
    assert.equal(promise, start)
    throw new NativeHarnessFailure('frontend-retained-cleanup-clock-unavailable')
  }
  const fixture = await nativeCloseFixture(t, undefined, { frontendStart: start })
  const dummy = await ownedRetainDummy(fixture.owner)
  try {
    const until = performance.now() + 2000
    const stopped = fixture.stopAndRetain(until)
    await assert.rejects(stopped, { message: 'native-backend-cleanup-failed' })
    await native.beforeDeadline(dummy.state.done, until)
    assert.equal(dummy.state.finished, true)
    assert.ok(await fixture.maybeStat(fixture.owned.path))
    assert.ok(await fixture.maybeStat(fixture.socketDirectory))
    await assert.rejects(fixture.close())
  } finally { await dummy.finishFixture() }
})

test('frontend stop settlement transfers a later tightening while draining that exact stop work', async t => {
  const start = Promise.resolve({})
  const frontendStop = deferred()
  const until = performance.now() + 3000
  let frontendUntil = until - 1000
  frontendUnit.stop = promise => { assert.equal(promise, start); return frontendStop.promise }
  frontendUnit.until = promise => { assert.equal(promise, start); return frontendUntil }
  const fixture = await nativeCloseFixture(t, undefined, { frontendStart: start })
  const stopped = fixture.stopAndRetain(until)
  assert.equal(fixture.retainedCleanupUntil(), frontendUntil)
  frontendUntil -= 500
  frontendStop.resolve()
  await stopped
  assert.equal(fixture.retainedCleanupUntil(), frontendUntil)
  await assert.rejects(fixture.close())
})

test('a failed frontend clock read still drains the actual stop Promise and its late rejection', async t => {
  const start = Promise.resolve({})
  let rejectFrontend
  const actualStop = new Promise((_, reject) => { rejectFrontend = reject })
  const until = performance.now() + 2000
  let calls = 0
  frontendUnit.stop = promise => { assert.equal(promise, start); calls++; return actualStop }
  frontendUnit.until = () => { throw new NativeHarnessFailure('frontend-retained-cleanup-clock-unavailable') }
  const fixture = await nativeCloseFixture(t, undefined, { frontendStart: start })
  await assert.rejects(fixture.stopAndRetain(until), { message: 'native-backend-cleanup-failed' })
  assert.equal(calls, 1)
  rejectFrontend(producerFailure(until, 'frontend-retained-stop-unknown'))
  await new Promise(resolve => setImmediate(resolve))
  await assert.rejects(actualStop, { code: 'frontend-retained-stop-unknown' })
  await assert.rejects(fixture.close())
  assert.ok(await fixture.maybeStat(fixture.owned.path))
})

test('an absent frontend start is not replaced by a synthetic frontend clock', async t => {
  frontendUnit.stop = () => { assert.fail('No frontend stop owner exists') }
  frontendUnit.until = () => { assert.fail('No frontend clock owner exists') }
  const fixture = await nativeCloseFixture(t)
  const until = performance.now() + 1000
  const stopped = fixture.stopAndRetain(until)
  assert.equal(fixture.retainedCleanupUntil(), until)
  await stopped
  await assert.rejects(fixture.close())
})

test('retained stopping intersects the already-established Nitro lifetime rather than restarting ninety seconds', async t => {
  const start = deferred(), stopped = deferred()
  let now = 0
  t.mock.method(performance, 'now', () => now)
  const deadlines = []
  frontendUnit.stop = (promise, until) => { assert.equal(promise, start.promise); deadlines.push(until); return stopped.promise }
  const fixture = await nativeCloseFixture(t, undefined, { frontendStart: start.promise })
  fixture.clock.phase('frontend-build', 100)
  fixture.clock.phase('frontend-nitro', 1100)
  fixture.clock.phase('frontend-ingress', 1200)
  now = 900900
  const stop = fixture.stopAndRetain(now + 1000)
  stop.catch(() => {})
  assert.deepEqual(deadlines, [901100])
  now = 901100
  stopped.resolve()
  await assert.rejects(stop, error => error.cleanupUntil === 901100)
  await assert.rejects(fixture.close())
})

test('a rejected retained frontend stop tightens the backend wait to that producer clock immediately', async t => {
  const start = deferred(), readiness = deferred()
  const original = performance.now() + 2000
  const earlier = performance.now() + 25
  const fixture = await nativeCloseFixture(t, undefined, {
    frontendStart: start.promise, readiness: { close: () => readiness.promise },
  })
  frontendUnit.stop = () => Promise.reject(producerFailure(earlier, 'frontend-retained-stop-deadline'))
  const stop = fixture.stopAndRetain(original)
  await assert.rejects(stop, error => error.cleanupUntil === earlier && error.message === 'native-backend-cleanup-failed')
  readiness.resolve()
  await assert.rejects(fixture.close())
  assert.ok(await fixture.maybeStat(fixture.owned.path))
})

for (const signal of ['SIGINT', 'SIGTERM']) {
  test(`unexpected browser ${signal} latches retention before cancellation and blocks late creation`, async t => {
    const fixture = await nativeCloseFixture(t)
    const dummy = await ownedRetainDummy(fixture.owner)
    process.on(signal, fixture.interruptedHandler)
    try {
      process.emit(signal)
      assert.throws(() => fixture.owner.start(process.execPath, ['-e', 'throw 0'], { env: {} }), { message: 'native-interrupted' })
      await fixture.stopAndRetain(performance.now() + 2000)
      await assert.rejects(fixture.close(), { message: 'native-interrupted' })
      assert.equal(dummy.state.finished, true)
      assert.ok(await fixture.maybeStat(fixture.owned.path))
    } finally {
      process.off(signal, fixture.interruptedHandler)
      await dummy.finishFixture()
    }
  })
}

test('API-only closure retains its original public shape and ordinary successful cleanup', async t => {
  const fixture = await nativeCloseFixture(t, undefined, { browser: false })
  assert.equal(Object.hasOwn(fixture, 'stopAndRetain'), false)
  assert.equal(Object.hasOwn(fixture, 'retainedCleanupUntil'), false)
  assert.equal(await fixture.close(), undefined)
  assert.equal(await fixture.maybeStat(fixture.owned.path), null)
  assert.equal(await fixture.maybeStat(fixture.socketDirectory), null)
})

for (const scenario of ['remaining', 'expired', 'missing', 'accessor', 'wall-clock']) {
  test(`frontend startup ${scenario} clock rejection cannot grant a new backend cleanup window`, async t => {
    const start = deferred()
    let now = 100000
    const until = scenario === 'remaining' ? 100100 : 99999
    const error = producerFailure(['remaining', 'expired'].includes(scenario) ? until : undefined)
    let getterCalls = 0
    if (scenario === 'accessor') Object.defineProperty(error, 'cleanupUntil', { get() { getterCalls++; return now + 90000 } })
    if (scenario === 'wall-clock') Object.defineProperty(error, 'cleanupUntil', { value: Date.now() })
    const stops = []
    frontendUnit.close = () => Promise.resolve()
    frontendUnit.stop = (promise, value) => { assert.equal(promise, start.promise); stops.push(value); return Promise.resolve() }
    const fixture = await nativeCloseFixture(t, undefined, { frontendStart: start.promise })
    t.mock.method(performance, 'now', () => now)
    const pending = fixture.observeFrontendStartup()
    start.reject(error)
    const failure = await pending.then(() => null, rejected => rejected)
    assert.equal(failure.message, 'native-frontend-start-failed')
    assert.equal(getterCalls, 0)
    const descriptor = Object.getOwnPropertyDescriptor(failure, 'cleanupUntil')
    if (['remaining', 'expired'].includes(scenario)) {
      assert.equal(descriptor.value, until)
      assert.equal(descriptor.enumerable, false)
    } else assert.equal(descriptor, undefined)
    assert.equal(JSON.stringify(failure).includes('cleanupUntil'), false)
    if (scenario === 'remaining') {
      assert.equal(await fixture.maybeStat(fixture.owned.path), null)
      assert.deepEqual(stops, [])
    } else {
      assert.ok(await fixture.maybeStat(fixture.owned.path))
      assert.ok(stops.length > 0)
      assert.ok(stops.every(value => value === (scenario === 'expired' ? until : undefined)))
      now += 90000
      fixture.interruptedHandler()
      await assert.rejects(fixture.close())
      assert.ok(stops.every(value => value === (scenario === 'expired' ? until : undefined)))
    }
  })
}

test('initial browser process identity is immutable and replacement cannot bless a foreign child', async t => {
  const fake = fakeProcesses(t, { descendants: [31001] })
  const owner = native.processOwner(true)
  const first = owner.start('/fixed/first', [], { env: {} })
  const second = owner.start('/fixed/second', [], { env: {} })
  assert.equal(Object.getOwnPropertyDescriptor(first, 'identity').writable, false)
  fake.identities.set(first.child.pid, 'replacement-start foreign-command')
  const stop = owner.stopAndRetain(performance.now() + 2000)
  stop.catch(() => {})
  const rootQueries = fake.queries.mock.calls.filter(({ arguments: [command, args] }) =>
    command === '/usr/bin/pgrep' && Number(args[1]) === first.child.pid).length
  assert.equal(rootQueries, 0, 'A changed parent must not authorize even child enumeration/adoption')
  assert.equal(second.finished, true)
  assert.deepEqual(fake.signals, [[second.child.pid, 'SIGSTOP'], [second.child.pid, 'SIGKILL']])
  fake.finish(first.child)
  await assert.rejects(stop, { message: 'native-owned-process-cleanup-failed' })
})

test('a remembered child identity cannot be overwritten by a new generation', async t => {
  const fake = fakeProcesses(t, { descendants: [31001] })
  const owner = native.processOwner(true)
  const state = owner.start('/fixed/root', [], { env: {} })
  assert.deepEqual(owner.rememberChildren(state), [31001])
  fake.identities.set(31001, 'replacement-child different-command')
  assert.throws(() => owner.rememberChildren(state), { message: 'native-process-identity-failed' })
  const stop = owner.stopAndRetain(performance.now() + 1000)
  stop.catch(() => {})
  assert.deepEqual(fake.signals, [])
  fake.finish(state.child)
  await assert.rejects(stop, { message: 'native-owned-process-cleanup-failed' })
})

test('an observed root identity loss remains uncertain after a later pipe-close', async t => {
  const fake = fakeProcesses(t)
  const owner = native.processOwner(true)
  const state = owner.start('/fixed/root', [], { env: {} })
  fake.identities.set(state.child.pid, 'replacement-start foreign-command')
  assert.throws(() => owner.rememberChildren(state), { message: 'native-process-identity-failed' })
  fake.finish(state.child)
  await assert.rejects(owner.stopAndRetain(performance.now() + 1000),
    { message: 'native-owned-process-cleanup-failed' })
  assert.deepEqual(fake.signals, [])
})

test('a root exit fences identity observation while its original pipe-close is still pending', async t => {
  const fake = fakeProcesses(t)
  const owner = native.processOwner(true)
  const state = owner.start('/fixed/root', [], { env: {} })
  state.child.emit('exit', 0)
  const observed = fake.queries.mock.callCount()
  assert.deepEqual(owner.rememberChildren(state), [])
  const stop = owner.stopAndRetain(performance.now() + 1000)
  state.child.emit('close', 0)
  fake.live.delete(state.child.pid)
  await stop
  assert.deepEqual(fake.signals, [])
  assert.equal(fake.queries.mock.callCount(), observed, 'Exited root must not discover a replacement generation')
})

for (const condition of ['unknown', 'reused']) {
  test(`an exited root refuses ${condition} child identity while other recorded owners stop`, async t => {
    const fake = fakeProcesses(t, { descendants: [31001, 31002], orphan: true })
    const owner = native.processOwner(true)
    const state = owner.start('/fixed/root', [], { env: {}, service: true })
    assert.deepEqual(owner.rememberChildren(state), [31001, 31002])
    const other = owner.start('/fixed/other', [], { env: {} })
    state.child.stdout.emit('data', Buffer.from('root-private-capture'))
    state.child.emit('exit', 0)
    fake.identities.set(state.child.pid, 'replacement-root unrelated-command')
    fake.identities.set(31001, condition === 'unknown' ? '' : 'replacement-child unrelated-command')
    const observed = fake.queries.mock.callCount()
    const stopped = owner.stopAndRetain(performance.now() + 1000)
    stopped.catch(() => {})
    state.child.emit('close', 0)
    await assert.rejects(stopped, { message: 'native-owned-process-cleanup-failed' })
    assert.equal(fake.live.has(31001), true)
    assert.equal(fake.live.has(state.child.pid), true)
    assert.equal(fake.live.has(31002), false)
    assert.equal(other.finished, true)
    assert.deepEqual(fake.signals, [
      [other.child.pid, 'SIGSTOP'], [other.child.pid, 'SIGKILL'],
      [31002, 'SIGSTOP'], [31002, 'SIGKILL'],
    ])
    assert.equal(state.stdout.toString(), 'root-private-capture')
    const afterExit = fake.queries.mock.calls.slice(observed)
    assert.ok(afterExit.every(({ arguments: [command, args] }) =>
      (command !== '/usr/bin/pgrep' || Number(args[1]) === other.child.pid)
        && !(command === '/bin/ps' && Number(args[1]) === state.child.pid)),
    'No new ancestry or exited/reused root observation may authorize descendants')
  })
}

test('an expired retained deadline cannot authorize a recorded orphan query or signal', async t => {
  const fake = fakeProcesses(t, { descendants: [31001], orphan: true })
  const owner = native.processOwner(true)
  const state = owner.start('/fixed/root', [], { env: {}, service: true })
  assert.deepEqual(owner.rememberChildren(state), [31001])
  state.child.emit('exit', 0)
  state.child.emit('close', 0)
  fake.live.delete(state.child.pid)
  const observed = fake.queries.mock.callCount()
  await assert.rejects(owner.stopAndRetain(performance.now() - 1), { message: 'native-owned-process-cleanup-failed' })
  assert.equal(fake.queries.mock.callCount(), observed)
  assert.deepEqual(fake.signals, [])
  assert.equal(fake.live.has(31001), true)
})

test('ordinary browser close cannot signal an exited root while waiting for its pipe-close', async t => {
  const fake = fakeProcesses(t)
  const owner = native.processOwner(true)
  const state = owner.start('/fixed/root', [], { env: {} })
  state.child.emit('exit', 0)
  const closed = owner.close(performance.now() + 1000)
  state.child.emit('close', 0)
  fake.live.delete(state.child.pid)
  await closed
  assert.deepEqual(fake.signals, [])
})

test('browser pre-retention failure cannot signal a replacement root generation', async t => {
  const fake = fakeProcesses(t, { descendants: [31001] })
  const owner = native.processOwner(true)
  const state = owner.start('/fixed/root', [], { env: {} })
  fake.identities.set(state.child.pid, 'replacement-start foreign-command')
  state.child.stdin.emit('error', new Error('private-input-error'))
  assert.deepEqual(fake.signals, [])
  fake.finish(state.child)
  await assert.rejects(owner.stopAndRetain(performance.now() + 1000),
    { message: 'native-owned-process-cleanup-failed' })
})

test('process ownership captures both streams and keeps FD3 inputs out of arguments', async t => {
  const fake = fakeProcesses(t)
  const owner = native.processOwner()
  const result = owner.run('/fixed/tool', ['config-check'], {
    env: { PATH: '/fixed' }, input: 'private-input', fd3: 'private-key', timeout: 1000,
  }, 'unit-command-failed')
  const child = fake.children[0]
  child.stdout.emit('data', Buffer.from('{"ok":true}'))
  child.stderr.emit('data', Buffer.from('private diagnostic'))
  fake.finish(child)
  assert.equal((await result).toString(), '{"ok":true}')
  assert.equal(owner.capturedBytes(), Buffer.byteLength('{"ok":true}private diagnostic'))
  assert.equal(Buffer.concat(child.input).toString(), 'private-input')
  assert.equal(Buffer.concat(child.extra).toString(), 'private-key')
  assert.deepEqual(child.args, ['config-check'])
  assert.equal(child.config.detached, false)
  assert.deepEqual(child.config.stdio, ['pipe', 'pipe', 'pipe', 'pipe'])
  await owner.close()
  assert.deepEqual(fake.signals, [])
})

test('the one-MiB capture ceiling aggregates stdout stderr and prior processes', async t => {
  const fake = fakeProcesses(t)
  const owner = native.processOwner()
  const first = owner.start('/fixed/one', [], { env: {} })
  first.child.stdout.emit('data', Buffer.alloc(524288))
  fake.finish(first.child)
  await first.done
  const second = owner.start('/fixed/two', [], { env: {} })
  second.child.stderr.emit('data', Buffer.alloc(524288))
  second.child.stdout.emit('data', Buffer.from('x'))
  await second.done
  assert.equal(second.failure, 'native-private-capture-exceeded')
  assert.equal(second.stdout.length, 0)
  assert.throws(() => owner.healthy(), { message: 'native-private-capture-exceeded' })
  assert.deepEqual(fake.signals, [[second.child.pid, 'SIGSTOP'], [second.child.pid, 'SIGKILL']])
  await owner.close()
})

test('private stdin descriptor and process errors fail with fixed codes', async t => {
  const fake = fakeProcesses(t)
  const owner = native.processOwner()
  const state = owner.start('/fixed/tool', [], { env: {}, fd3: 'private-key' })
  state.child.stdio[3].emit('error', new Error('must-not-render-the-private-key'))
  await state.done
  assert.equal(state.failure, 'native-private-descriptor-failed')
  assert.throws(() => owner.healthy(), error =>
    error.message === 'native-private-descriptor-failed' && !error.message.includes('must-not-render'))
  await owner.close()
  assert.equal(fake.live.size, 0)
})

test('nonzero command exits expose only the fixed caller code', async t => {
  const fake = fakeProcesses(t)
  const owner = native.processOwner()
  const result = owner.run('/fixed/tool', [], { env: {} }, 'native-fixture-action-failed')
  fake.children[0].stderr.emit('data', Buffer.from('private raw exception'))
  fake.finish(fake.children[0], 1)
  await assert.rejects(result, { name: 'LiveFailure', message: 'native-fixture-action-failed' })
  await owner.close()
})

test('a spawn error is not treated as successful execution', async t => {
  const fake = fakeProcesses(t)
  const owner = native.processOwner()
  const result = owner.run('/missing/tool', [], { env: {} }, 'native-fixture-action-failed')
  fake.children[0].emit('error', new Error('private machine path'))
  fake.finish(fake.children[0], 1)
  await assert.rejects(result, { name: 'LiveFailure', message: 'native-process-start-failed' })
  await owner.close()
})

test('graceful timeout escalates through only the owned frozen process tree', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const fake = fakeProcesses(t, { descendants: [31001], stubborn: true })
  const owner = native.processOwner()
  const state = owner.start('/fixed/fpm', [], { env: {}, service: 'fpm' })
  const closing = owner.close()
  t.mock.timers.tick(5000)
  await closing
  assert.deepEqual(fake.signals, [
    [state.child.pid, 'SIGQUIT'], [state.child.pid, 'SIGSTOP'], [31001, 'SIGSTOP'],
    [31001, 'SIGKILL'], [state.child.pid, 'SIGKILL'],
  ])
  assert.equal(fake.live.size, 0)
})

test('a command deadline terminates only its owned mock process tree', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const fake = fakeProcesses(t, { descendants: [31001, 31002] })
  const owner = native.processOwner()
  const state = owner.start('/fixed/worker', ['worker-once'], { env: {}, timeout: native.limits.workerMs })
  t.mock.timers.tick(native.limits.workerMs - 1)
  assert.deepEqual(fake.signals, [])
  t.mock.timers.tick(1)
  await state.done
  assert.equal(state.failure, 'native-process-time-budget')
  assert.deepEqual(fake.signals, [
    [state.child.pid, 'SIGSTOP'], [31001, 'SIGSTOP'], [31002, 'SIGSTOP'],
    [31002, 'SIGKILL'], [31001, 'SIGKILL'], [state.child.pid, 'SIGKILL'],
  ])
  await owner.close()
})

test('normal cleanup is reverse-owned and verifies tracked workers disappear', async t => {
  const fake = fakeProcesses(t, { descendants: [31001, 31002] })
  const owner = native.processOwner()
  const postgres = owner.start('/fixed/postgres', [], { env: {}, service: 'postgres' })
  const fpm = owner.start('/fixed/fpm', [], { env: {}, service: 'fpm' })
  const nginx = owner.start('/fixed/nginx', [], { env: {}, service: 'nginx' })
  assert.deepEqual(owner.rememberChildren(postgres), [31001, 31002])
  owner.healthy()
  await owner.close()
  assert.deepEqual(fake.signals, [[nginx.child.pid, 'SIGQUIT'], [fpm.child.pid, 'SIGQUIT'], [postgres.child.pid, 'SIGINT']])
  assert.equal(fake.live.size, 0)
})

test('unexpected service exit and surviving tracked descendants never count as clean readiness', async t => {
  const fake = fakeProcesses(t, { descendants: [31001], orphan: true })
  const owner = native.processOwner()
  const state = owner.start('/fixed/postgres', [], { env: {}, service: 'postgres' })
  owner.rememberChildren(state)
  fake.finish(state.child, 1)
  assert.throws(() => owner.healthy(), { message: 'native-owned-service-exited' })
  await assert.rejects(owner.close(), { message: 'native-owned-process-cleanup-failed' })
})

test('an unexpected master exit cannot certify cleanup from an incomplete child observation', async t => {
  const fake = fakeProcesses(t)
  const owner = native.processOwner()
  const state = owner.start('/fixed/fpm', [], { env: {}, service: 'fpm' })
  fake.finish(state.child, 1)
  await assert.rejects(owner.close(), { message: 'native-owned-process-cleanup-failed' })
})

test('pool growth past the fixed native bound is rejected', async t => {
  fakeProcesses(t, { descendants: [31001, 31002] })
  const owner = native.processOwner()
  const state = owner.start('/fixed/nginx', [], { env: {}, service: 'nginx' })
  assert.throws(() => owner.rememberChildren(state), { message: 'native-nginx-worker-bound' })
  owner.interrupt()
  await state.done
  await owner.close()
})

test('source wiring has only the fixed owned producer without fallback or shared process termination', async () => {
  const source = await readFile(moduleUrl, 'utf8')
  assert.equal(source.includes('terminatePrivateProcesses'), false)
  assert.equal(source.includes('startOwnedBackend('), false)
  assert.equal(source.includes('startFrontend'), false)
  assert.equal(source.includes('startProxy'), false)
  assert.equal(source.includes("env.JWT_TTL = '4'"), true)
  assert.equal(source.includes('npm '), false)
  assert.ok(source.includes("['status', '--porcelain', '--untracked-files=normal']"))
  assert.ok(source.includes("await command('initialize-empty')"))
  assert.ok(source.includes("await command('describe-runtime', {}, 'native-worker')"))
  assert.ok(source.includes("await command('seed-export-rows', { selected_forms: selectedForms })"))
  assert.ok(source.indexOf("'native-nginx-fd3-check-failed'") < source.indexOf("'native-owned-postgres'"))
  assert.ok(source.includes("import * as nativeFrontend from './frontend.mjs'"))
  assert.ok(source.includes('frontendStart = nativeFrontend.startOwnedNativeFrontend({'))
  assert.ok(source.includes('nativeFrontend.closeOwnedNativeFrontend(frontendStart)'))
  assert.ok(source.includes("publicCaPath: join(runtime.path, 'public-ca.pem')"))
  assert.ok(source.includes('await frontend.verifyThroughIngress()'))
  assert.ok(source.includes('rememberFrontendSecrets()'))
})
