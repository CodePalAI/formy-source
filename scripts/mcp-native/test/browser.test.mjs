import assert from 'node:assert/strict'
import fs from 'node:fs'
import asyncFs, { chmod, link, mkdir, mkdtemp, rename, rm, symlink, truncate, writeFile } from 'node:fs/promises'
import { createRequire, registerHooks, syncBuiltinESMExports } from 'node:module'
import { homedir, userInfo } from 'node:os'
import { join, resolve } from 'node:path'
import { test } from 'node:test'
import { pathToFileURL } from 'node:url'
import {
  cancellationWireRequirement, containsPrivateValue, createNeutralRuntime, guardCaseId, nativeRequirements, removeNeutralRuntime,
  installedNativeChromium, nativeBrowserSpki, nativeCaseBatches, nativeExecutionLease, nativePrivacySourceGates, nativeSourcePins,
  browserRunnerEnvironment, nativeCaptureContextOptions, nativeCaptureLaunchOptions, nativeCaptureProfile, nativeNeutralSpki,
  parseNativeBrowserArguments, requireNativeArtifactObservation, requireNativeExecution, requireNativePrivacyExecution,
  scanNeutralOutputs, secretVariants, validateNeutralReport,
  assertBrowserRuntime, createBrowserRuntime, nativeCasePlan, nativeRunnerLimits, nativeRuntimeDeadline, observeNativeProcessExit,
  scanBrowserOutputs, validateNativeCaseEvidence,
  assertNativeQuarantine, closeNativeQuarantine, openNativeQuarantine, qualifyNativeIsolateExit, removeBrowserRuntime,
  validateNativeCompletion,
} from '../browser.mjs'
import { closedEnvironment, NativeHarnessFailure, startObservedProcess } from '../frontend.mjs'
import {
  nativeChromiumRelativeExecutable, readCaptureChromiumInstallation, validateCaptureManifestBytes,
  validateNativeCaptureProfile, verifyCaptureSourceInputs, verifyPrivateCaptureEntry,
} from '../capture-bootstrap.mjs'

const repo = resolve(new URL('../../..', import.meta.url).pathname)
const canaries = ['615093', 'G7ac329d']
const failure = code => error => error instanceof NativeHarnessFailure && error.code === code
const report = () => ({
  kind: 'formy-mcp-native-private-report', status: 'failed', unexpected_output: false, fatal: false,
  cases: [{ id: guardCaseId, status: 'failed', expected_failure: true, attachments: 0, retries: 0, guard_armed: true }],
})

async function fixture(t) {
  await mkdir(join(repo, '.e2e'), { recursive: true })
  const root = await mkdtemp(join(repo, '.e2e/mcp-native-guard-test-'))
  await writeFile(join(root, '.git'), 'public neutral filesystem test marker')
  t.after(() => rm(root, { recursive: true }))
  return createNeutralRuntime(root)
}

let controlledEntrySequence = 0

async function controlledEntry(t, mode = 'privacy-guard', fault = '') {
  const selection = mode === 'privacy-guard' ? Object.freeze({ mode }) : parseNativeBrowserArguments([
    '--native-browser', `--qualified-wiring=${'a'.repeat(40)}`, '--batch=approval-errors',
  ], { FORMY_MCP_NATIVE_INGRESS_E2E: '1' })
  const runtime = await createBrowserRuntime(selection)
  const streams = await openNativeQuarantine(runtime)
  const birth = fs.lstatSync(runtime.path)
  t.after(async () => {
    await closeNativeQuarantine(runtime)
    const stat = fs.lstatSync(runtime.path)
    assert.equal(stat.dev, birth.dev)
    assert.equal(stat.ino, birth.ino)
    assert.equal(fs.realpathSync(runtime.path), runtime.path)
    await rm(runtime.path, { recursive: true })
  })
  const installation = readCaptureChromiumInstallation()
  const environment = { ...browserRunnerEnvironment(runtime, installation, mode === 'privacy-guard' ? canaries : []) }
  const ownerPath = join(runtime.path, 'owner'), quarantinePath = join(runtime.path, 'quarantine.owner')
  const originalOwner = fs.readFileSync(ownerPath)
  const originalQuarantine = fs.readFileSync(quarantinePath)
  const rewrite = (path, bytes, mutate) => {
    const value = JSON.parse(bytes)
    mutate(value)
    fs.writeFileSync(path, JSON.stringify(value))
  }
  const ownerMutations = {
    extra: value => { value.unapproved = true },
    root: value => { value.root += '/foreign' },
    id: value => { value.id = '0'.repeat(20) },
    kind: value => { value.kind = 'foreign-owner' },
    version: value => { value.version = 3 },
    uid: value => { value.uid++ },
    device: value => { value.device++ },
    inode: value => { value.inode++ },
    selection: value => { value.selection = { mode: 'native-browser' } },
    'future-start': value => { value.started += 1000000; value.deadline += 1000000 },
    expired: value => { value.started -= 1000000; value.deadline -= 1000000 },
    'wrong-duration': value => { value.deadline++ },
    'noninteger-deadline': value => { value.deadline += 0.5 },
    'wiring-sha': value => { value.selection.qualifiedWiringSha = 'b'.repeat(40) },
    'batch-name': value => { value.selection.selector.value = 'exports' },
    'case-order': value => { value.selection.caseIds.reverse() },
    'timing-mode': value => { value.selection.timingMode = 'short-session' },
  }
  if (fault.startsWith('owner-') && ownerMutations[fault.slice(6)]) {
    rewrite(ownerPath, originalOwner, ownerMutations[fault.slice(6)])
  }
  for (const [prefix, path] of [['owner', ownerPath], ['quarantine', quarantinePath]]) {
    if (fault === `${prefix}-missing`) fs.unlinkSync(path)
    if (fault === `${prefix}-malformed`) fs.writeFileSync(path, '{')
    if (fault === `${prefix}-mode`) fs.chmodSync(path, 0o640)
    if (fault === `${prefix}-oversize`) fs.writeFileSync(path, 'x'.repeat(32769))
    if (fault === `${prefix}-hardlink`) fs.linkSync(path, `${path}.unit-hardlink`)
    if (fault === `${prefix}-symlink`) {
      fs.renameSync(path, `${path}.unit-original`)
      fs.symlinkSync(`${path}.unit-original`, path)
    }
    if (fault === `${prefix}-directory`) { fs.unlinkSync(path); fs.mkdirSync(path, { mode: 0o700 }) }
  }
  if (fault === 'quarantine-extra') rewrite(quarantinePath, originalQuarantine, value => { value.extra = true })
  if (fault === 'quarantine-version') rewrite(quarantinePath, originalQuarantine, value => { value.version++ })
  if (fault === 'quarantine-partial') rewrite(quarantinePath, originalQuarantine, value => { delete value.stderr })
  if (fault === 'quarantine-stamp') rewrite(quarantinePath, originalQuarantine, value => { value.stdout.changed++ })
  const outputPath = join(runtime.path, 'tmp/isolate.stdout')
  if (fault === 'stream-output') fs.writeFileSync(outputPath, 'public-unit-output')
  if (fault === 'stream-truncate') { fs.writeFileSync(outputPath, 'public-unit-output'); fs.truncateSync(outputPath, 0) }
  if (fault === 'stream-mode') fs.chmodSync(outputPath, 0o640)
  if (fault === 'stream-hardlink') fs.linkSync(outputPath, `${outputPath}.unit-hardlink`)
  if (fault === 'stream-replacement') {
    fs.renameSync(outputPath, `${outputPath}.unit-original`)
    fs.writeFileSync(outputPath, '', { flag: 'wx', mode: 0o600 })
  }
  if (fault === 'already-claimed') fs.writeFileSync(join(runtime.path, 'isolate.claim'), '{}', { flag: 'wx', mode: 0o600 })
  if (fault === 'environment-mode') environment.MCP_NATIVE_MODE = mode === 'privacy-guard' ? 'native-browser' : 'privacy-guard'
  if (fault === 'environment-extra') environment.DEBUG_FILE = join(runtime.path, 'forbidden')

  const tag = `?preimport-unit=${++controlledEntrySequence}`
  const bootstrapUrl = new URL('../capture-bootstrap.mjs', import.meta.url).href
  const browserUrl = new URL('../browser.mjs', import.meta.url).href
  const entryPath = join(repo, 'client/test/e2e',
    mode === 'privacy-guard' ? 'mcp-native-privacy-guard.spec.ts' : 'mcp-native-operations.spec.ts')
  const entryUrl = pathToFileURL(entryPath).href
  const observed = { fixtureAttempts: 0, vendorAttempts: 0, contentReads: 0, sourceVerification: false }
  const state = { sourceChanged: false, now: undefined, fdFault: fault, heldReplacements: 0 }
  const originalFs = Object.fromEntries(['openSync', 'readFileSync', 'lstatSync', 'fstatSync'].map(key => [key, fs[key]]))
  const originals = {
    argv: process.argv, execArgv: process.execArgv, env: process.env, exitCode: process.exitCode, now: Date.now,
  }
  const descriptors = new Map()
  const receiptStats = new Map()
  const alteredStat = (stat, values) => Object.assign(Object.create(Object.getPrototypeOf(stat)), stat, values)
  const hooks = registerHooks({
    resolve(specifier, context, next) {
      if (specifier.includes('mcp-native-fixture.ts')) {
        observed.fixtureAttempts++
        throw new Error('PUBLIC_UNIT_FIXED_FIXTURE_IMPORT_DENIED')
      }
      if (!specifier.startsWith('node:') && (specifier.includes('/node_modules/')
        || (!specifier.startsWith('.') && !specifier.startsWith('file:') && !specifier.startsWith('/')))) {
        observed.vendorAttempts++
        throw new Error('PUBLIC_UNIT_VENDOR_IMPORT_DENIED')
      }
      const resolved = next(specifier, context)
      if (resolved.url === bootstrapUrl && [entryUrl + tag, browserUrl + tag].includes(context.parentURL)) {
        return { ...resolved, url: bootstrapUrl + tag }
      }
      return resolved
    },
    load(url, context, next) {
      if (url.includes('/node_modules/') || url.includes('mcp-native-fixture.ts')) {
        observed.vendorAttempts++
        throw new Error('PUBLIC_UNIT_VENDOR_EVALUATION_DENIED')
      }
      const loaded = next(url, context)
      if (url !== browserUrl + tag || fault !== 'held-privacy') return loaded
      const source = typeof loaded.source === 'string' ? loaded.source : Buffer.from(loaded.source).toString()
      const enabled = 'export const nativeExecutionLease = Object.freeze({ privacy_guard: true, native_browser: false })'
      const held = 'export const nativeExecutionLease = Object.freeze({ privacy_guard: false, native_browser: false })'
      assert.equal(source.split(enabled).length, 2)
      assert.equal(++state.heldReplacements, 1)
      return { ...loaded, source: source.replace(enabled, held) }
    },
  })
  const restore = () => {
    hooks.deregister()
    Object.assign(fs, originalFs)
    syncBuiltinESMExports()
    process.argv = originals.argv
    process.execArgv = originals.execArgv
    process.env = originals.env
    process.exitCode = originals.exitCode
    Date.now = originals.now
  }
  try {
    const bootstrap = await import(bootstrapUrl + tag)
    const browser = await import(browserUrl + tag)
    fs.openSync = (...args) => {
      const fd = originalFs.openSync(...args)
      descriptors.set(fd, String(args[0]))
      return fd
    }
    fs.readFileSync = (...args) => {
      const target = typeof args[0] === 'number' ? descriptors.get(args[0]) : String(args[0])
      if ([streams.stdout.fd, streams.stderr.fd, 1, 2].includes(args[0])
        || /\/tmp\/isolate\.(stdout|stderr)$/.test(target || '')) {
        observed.contentReads++
        throw new Error('PUBLIC_UNIT_QUARANTINE_CONTENT_READ_DENIED')
      }
      const bytes = originalFs.readFileSync(...args)
      if (target === join(repo, 'client/lib/auth/jwt.js')) {
        observed.sourceVerification = true
        if (!state.sourceChanged) {
          state.sourceChanged = true
          for (const [kind, path, bytes] of [['late-owner', ownerPath, originalOwner], ['late-quarantine', quarantinePath, originalQuarantine]]) {
            if (fault === kind) {
              const stat = originalFs.lstatSync(path)
              fs.writeFileSync(path, bytes)
              fs.utimesSync(path, stat.atime, new Date(stat.mtimeMs + 1000))
            }
          }
          if (fault === 'late-expiry') state.now = runtime.owner.deadline
          if (fault === 'late-environment') process.env.HOME = join(runtime.path, 'foreign-home')
          if (fault === 'late-output') fs.writeFileSync(outputPath, 'public-unit-output')
        }
      }
      return bytes
    }
    fs.lstatSync = (...args) => {
      const stat = originalFs.lstatSync(...args)
      if (args[0] === runtime.path && fault.startsWith('directory-')) {
        const key = { uid: 'uid', mode: 'mode', device: 'dev', inode: 'ino' }[fault.slice(10)]
        if (key) return alteredStat(stat, { [key]: key === 'mode' ? (stat.mode & ~0o777) | 0o755 : stat[key] + 1 })
      }
      for (const [kind, path] of [['owner', ownerPath], ['quarantine', quarantinePath]]) {
        if (args[0] !== path) continue
        if (fault === `${kind}-file-uid`) return alteredStat(stat, { uid: stat.uid + 1 })
        if (fault === `${kind}-read-replaced`) {
          const count = (receiptStats.get(path) || 0) + 1
          receiptStats.set(path, count)
          if (count > 1) return alteredStat(stat, { ctimeMs: stat.ctimeMs + 1 })
        }
      }
      if (fault === 'stream-same-identity' && args[0] === join(runtime.path, 'tmp/isolate.stderr')) {
        return originalFs.lstatSync(outputPath)
      }
      return stat
    }
    fs.fstatSync = (fd, ...args) => {
      if (fd === 1 || fd === 2) {
        if (state.fdFault === 'stream-closed-fd' && fd === 2) throw new Error('PUBLIC_UNIT_CLOSED_FD')
        const actualFd = state.fdFault === 'stream-wrong-fd' ? streams.stderr.fd
          : (fd === 1 || fault === 'stream-same-identity' ? streams.stdout.fd : streams.stderr.fd)
        const stat = originalFs.fstatSync(actualFd, ...args)
        return state.fdFault === 'stream-uid' ? alteredStat(stat, { uid: stat.uid + 1 }) : stat
      }
      return originalFs.fstatSync(fd, ...args)
    }
    if (fault === 'stream-same-identity') {
      rewrite(quarantinePath, originalQuarantine, value => { value.stderr = value.stdout })
    }
    syncBuiltinESMExports()
    process.argv = [process.execPath, entryPath]
    process.execArgv = []
    process.env = environment
    Date.now = () => state.now ?? originals.now()
    if (fault === 'equal-deadline') state.now = runtime.owner.deadline
    let restored = false
    return {
      runtime, bootstrap, browser, observed, state, environment, streams,
      run: () => import(entryUrl + tag),
      restore() { if (!restored) { restored = true; restore() } },
    }
  } catch (error) {
    restore()
    throw error
  }
}

test('keeps19 distinct real requirements, including18 default-timing and1 separate short-session case', () => {
  assert.equal(nativeRequirements.length, 19)
  assert.equal(new Set(nativeRequirements.map(item => item.id)).size, 19)
  assert.equal(nativeRequirements.filter(item => item.timingMode === 'source-default').length, 18)
  assert.equal(nativeRequirements.filter(item => item.timingMode === 'short-session').length, 1)
  assert.equal(nativeRequirements.filter(item => item.profile === 'submission-export-cancel').length, 3)
  for (const item of nativeRequirements) {
    assert.ok(item.gates.includes('native-backend') && item.gates.includes('browser-ingress'))
    assert.throws(() => requireNativeExecution(item.id), failure('native-execution-gates-unresolved'))
  }
  assert.throws(() => requireNativeExecution('invented'), failure('unknown-native-requirement'))
})

test('requires the public cancellation operation selector without changing the native two-key contract', () => {
  assert.deepEqual(cancellationWireRequirement.sdk_required_keys, ['operation', 'operation_id', 'idempotency_key'])
  assert.deepEqual(cancellationWireRequirement.native_required_keys, ['operation_id', 'idempotency_key'])
  assert.equal(cancellationWireRequirement.operation, 'operations.cancel')
  assert.equal(cancellationWireRequirement.requires_pinned_discovery, true)
  assert.equal(cancellationWireRequirement.two_key_wire_fallback, false)
})

test('six closed batches cover each actual requirement once and order destructive authority cases last', () => {
  assert.equal(Object.keys(nativeCaseBatches).length, 6)
  assert.deepEqual(Object.values(nativeCaseBatches).flat().slice().sort(), nativeRequirements.map(value => value.id).sort())
  assert.deepEqual(nativeCaseBatches['authority-conflicts'], [
    'approval-connection-revoked', 'approval-authority-narrowed', 'approval-row-revision-stale', 'approval-form-revision-stale',
  ])
  assert.equal(nativeSourcePins.narrowing, 'cfde00b450411ab8d4f4ee2c22cf9a491559d40d')
})

test('parses only an explicit native case or finite batch with required source pin and opt-in', () => {
  const env = { FORMY_MCP_NATIVE_INGRESS_E2E: '1' }
  assert.deepEqual(parseNativeBrowserArguments(['--privacy-guard'], env), { mode: 'privacy-guard' })
  for (const requirement of nativeRequirements) {
    const selected = parseNativeBrowserArguments(
      ['--native-browser', `--qualified-wiring=${'a'.repeat(40)}`, `--case=${requirement.id}`], env,
    )
    assert.deepEqual(selected.caseIds, [requirement.id])
    assert.equal(selected.timingMode, requirement.timingMode)
    assert.equal(Object.isFrozen(selected.caseIds), true)
  }
  for (const [name, ids] of Object.entries(nativeCaseBatches)) {
    const selected = parseNativeBrowserArguments(
      ['--native-browser', `--batch=${name}`, `--qualified-wiring=${'b'.repeat(40)}`], env,
    )
    assert.deepEqual(selected.caseIds, ids)
    assert.equal(selected.qualifiedWiringSha, 'b'.repeat(40))
  }
})

test('rejects missing opt-in, arbitrary grep/options, duplicate selectors and caller config overrides', () => {
  assert.throws(() => parseNativeBrowserArguments(['--privacy-guard'], {}), failure('native-browser-opt-in-required'))
  const pin = `--qualified-wiring=${'a'.repeat(40)}`
  for (const args of [
    [], ['--native-browser'], ['--privacy-guard', '--native-browser'],
    ['--native-browser', pin, '--case=not-a-case'], ['--native-browser', pin, '--batch=all'],
    ['--native-browser', pin, '--grep=.*'], ['--native-browser', pin, '--config=other'],
    ['--native-browser', pin, '--batch=exports', '--case=approval-denied'],
    ['--native-browser', '--qualified-wiring=HEAD', '--batch=exports'],
    ['--native-browser', pin, pin], ['--native-browser', pin, '--batch=exports --headed'],
  ]) assert.throws(() => parseNativeBrowserArguments(args, { FORMY_MCP_NATIVE_INGRESS_E2E: '1' }), NativeHarnessFailure)
})

test('neutral permission alone does not promote artifact, credential or native qualification', () => {
  assert.deepEqual(nativeExecutionLease, { privacy_guard: true, native_browser: false })
  assert.doesNotThrow(() => requireNativePrivacyExecution())
  assert.deepEqual(nativePrivacySourceGates, { credential_isolate: false, browser_artifact_observability: false })
  assert.deepEqual(Object.keys(nativePrivacySourceGates).filter(name => !nativePrivacySourceGates[name]),
    ['credential_isolate', 'browser_artifact_observability'])
})

test('the exact test-only held initializer still refuses the neutral controller before discovery or allocation', async t => {
  const control = await controlledEntry(t, 'privacy-guard', 'held-privacy')
  const originalRead = fs.readFileSync
  const originalMkdir = asyncFs.mkdir
  const attempts = { reads: 0, allocations: 0 }
  try {
    assert.equal(control.state.heldReplacements, 1)
    assert.deepEqual(control.browser.nativeExecutionLease, { privacy_guard: false, native_browser: false })
    fs.readFileSync = () => { attempts.reads++; throw new Error('PUBLIC_UNIT_CONTROLLER_DISCOVERY_DENIED') }
    asyncFs.mkdir = async () => { attempts.allocations++; throw new Error('PUBLIC_UNIT_CONTROLLER_ALLOCATION_DENIED') }
    syncBuiltinESMExports()
    assert.throws(() => control.browser.requireNativePrivacyExecution(), failure('native-privacy-execution-held'))
    await assert.rejects(() => control.browser.runNeutralPrivacyGuard(), failure('native-privacy-execution-held'))
    assert.deepEqual(attempts, { reads: 0, allocations: 0 })
    assert.deepEqual(control.observed, { fixtureAttempts: 0, vendorAttempts: 0, contentReads: 0, sourceVerification: false })
  } finally {
    fs.readFileSync = originalRead
    asyncFs.mkdir = originalMkdir
    syncBuiltinESMExports()
    control.restore()
  }
})

test('preclose samples cannot open the artifact observation gate or qualify later credential work', () => {
  assert.equal(nativePrivacySourceGates.browser_artifact_observability, false)
  assert.throws(() => requireNativeArtifactObservation(), failure('native-browser-artifact-observability-unqualified'))
})

test('controller and isolate separately convert the public wall ceiling without exchanging performance timestamps', () => {
  const wall = 1800000000000
  assert.equal(nativeRuntimeDeadline(wall + 90000, 1000, wall), 91000)
  assert.equal(nativeRuntimeDeadline(wall + 90000, 250, wall + 5000), 85250)
  for (const deadline of [wall, wall - 1, wall + 900001, Infinity]) {
    assert.throws(() => nativeRuntimeDeadline(deadline, 1000, wall), failure('native-runtime-deadline-invalid'))
  }
})

test('controller exit observation is bounded even if the genuine process completion never settles', async () => {
  let finish, published = false
  const pending = new Promise(resolve => { finish = resolve })
  const until = performance.now() + 25
  const observed = observeNativeProcessExit(pending, until).then(() => { published = true })
  await assert.rejects(observed, failure('native-isolate-process-deadline'))
  finish({ kind: 'public-unit-late-exit' })
  await Promise.resolve()
  await Promise.resolve()
  assert.equal(published, false)
  await assert.rejects(() => observeNativeProcessExit(Promise.resolve({}), until), failure('native-isolate-process-deadline'))
})

test('controller exit observation preserves an on-time result and handles rejection with an already-invalid clock', async () => {
  const result = Object.freeze({ kind: 'public-unit-exit' })
  assert.equal(await observeNativeProcessExit(Promise.resolve(result), performance.now() + 1000), result)
  await assert.rejects(() => observeNativeProcessExit(Promise.reject(new Error('public-unit-failure')), 1),
    failure('native-isolate-process-deadline'))
  for (const until of [undefined, NaN, Infinity, Symbol('public-unit-invalid-clock'), Date.now() + 90000]) {
    await assert.rejects(() => observeNativeProcessExit(Promise.resolve(result), until), failure('native-isolate-process-deadline'))
  }
})

test('verifies the fixed input closure and inert full-Chromium path without importing Playwright code', () => {
  const require = createRequire(join(repo, 'client/package.json'))
  const loaded = () => Object.keys(require.cache).filter(path => /node_modules\/(?:@playwright\/test|playwright(?:-core)?)\//.test(path))
  assert.deepEqual(loaded(), [])
  const identity = installedNativeChromium()
  assert.equal(identity.engine, 'chromium')
  assert.equal(identity.playwright, '1.58.2')
  assert.equal(identity.revision, '1208')
  assert.equal(identity.version, '145.0.7632.6')
  assert.deepEqual(identity.capture_profile, nativeCaptureProfile)
  assert.equal(Object.hasOwn(identity, 'capture_sha256'), false)
  assert.ok(identity.executable.endsWith('/chromium-1208/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing'))
  assert.deepEqual(loaded(), [])
})

test('the portable manifest is a fixed noncyclic source/data/namespace input, not runtime-generated expectations', () => {
  const bytes = fs.readFileSync(join(repo, 'scripts/mcp-native/capture-source-manifest.json'))
  const value = validateCaptureManifestBytes(bytes)
  assert.equal(value.modules.length, 29)
  assert.equal(value.packages.length, 21)
  assert.ok(value.modules.every(item => item.path !== value.bootstrap && item.sha256.length === 64))
  assert.ok(value.data.some(item => item.path === 'client/i18n/lang/he.json'
    && item.sha256 === 'bb32a92c267943ffeed6a939dda807809feb3c92cf2dc984d385e548254daaa3'))
  assert.ok(value.modules.find(item => item.path === 'scripts/mcp-native/frontend.mjs').imports.some(edge =>
    edge.kind === 'deferred-package' && edge.specifier === 'acorn'))
  assert.ok(value.resolutions.some(item => item.kind === 'self-import' && item.specifier === '@modelcontextprotocol/client/_shims'))
  assert.ok(value.packages.some(item => item.root === 'client/node_modules/playwright/node_modules/fsevents'))
  assert.ok(value.absent_package_scopes.includes('client/test/e2e/helpers/package.json'))
  assert.doesNotMatch(bytes.toString(), /\/Users\/|\/home\/|session-state|"(?:uid|inode|mtime|ctime|mode)":/)
  assert.throws(() => validateCaptureManifestBytes(Buffer.concat([bytes, Buffer.from('\n')])))
  const altered = Buffer.from(bytes)
  altered[altered.length - 2] ^= 1
  assert.throws(() => validateCaptureManifestBytes(altered))
  assert.throws(() => verifyCaptureSourceInputs(repo))
})

test('capture profile rejects stale, extra, malformed or received-as-expected values', () => {
  assert.equal(validateNativeCaptureProfile(nativeCaptureProfile), nativeCaptureProfile)
  for (const value of [
    null, [], {}, { ...nativeCaptureProfile, profile_id: 'formy-mcp-stock-capture-disabled-v2' },
    { ...nativeCaptureProfile, manifest_sha256: 'a'.repeat(64) },
    { ...nativeCaptureProfile, package_content_sha256: 'b'.repeat(64) },
    { ...nativeCaptureProfile, engine_sha256: 'c'.repeat(64) },
    { ...nativeCaptureProfile, package_content_sha256: null },
  ]) assert.throws(() => validateNativeCaptureProfile(value))
  let calls = 0
  const getter = { ...nativeCaptureProfile }
  Object.defineProperty(getter, 'profile_id', { enumerable: true, get() { calls++; return nativeCaptureProfile.profile_id } })
  assert.throws(() => validateNativeCaptureProfile(getter))
  assert.equal(calls, 0)
})

test('namespace additions and source/package byte drift refuse without changing installed inputs', t => {
  const originalRead = fs.readFileSync
  const originalOpen = fs.openSync
  const originalList = fs.readdirSync
  const descriptors = new Map()
  let mutation = 'source'
  const sourcePath = join(repo, 'client/lib/mcp/privacy.js')
  const packagePath = join(repo, 'client/node_modules/@babel/runtime/LICENSE')
  fs.openSync = (...args) => {
    const fd = originalOpen(...args)
    descriptors.set(fd, String(args[0]))
    return fd
  }
  fs.readFileSync = (...args) => {
    const value = originalRead(...args)
    if (Buffer.isBuffer(value) && descriptors.get(args[0]) === (mutation === 'source' ? sourcePath : packagePath)) {
      const altered = Buffer.from(value)
      altered[0] ^= 1
      return altered
    }
    return value
  }
  fs.readdirSync = (...args) => {
    const entries = originalList(...args)
    return mutation === 'extra' && args[0] === join(repo, 'client/node_modules/@babel/runtime')
      ? [...entries, 'unexpected-package-file'] : entries
  }
  syncBuiltinESMExports()
  t.after(() => {
    fs.openSync = originalOpen; fs.readFileSync = originalRead; fs.readdirSync = originalList
    syncBuiltinESMExports()
  })
  assert.throws(() => verifyCaptureSourceInputs(), error => error.code === 'native-capture-input-changed')
  mutation = 'package'
  assert.throws(() => verifyCaptureSourceInputs(), error => error.code === 'native-capture-input-changed')
  mutation = 'extra'
  assert.throws(() => verifyCaptureSourceInputs(), error => error.code === 'native-capture-namespace-changed')
})

test('the resolver follows Apple CPU detection rather than process architecture and refuses other profiles', () => {
  const expected = 'chromium-1208/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing'
  assert.equal(nativeChromiumRelativeExecutable('darwin', '25.1.0', ['Apple M4']), expected)
  assert.equal(nativeChromiumRelativeExecutable('darwin', '20.0.0', ['Apple M1']), expected)
  for (const [platform, release, models] of [
    ['linux', '25.1.0', ['Apple M4']], ['darwin', '19.0.0', ['Apple M4']],
    ['darwin', '25.1.0', ['Intel']], ['darwin', '25.1.0', []], ['darwin', '25', ['Apple M4']],
  ]) assert.throws(() => nativeChromiumRelativeExecutable(platform, release, models))
  assert.throws(() => verifyPrivateCaptureEntry('privacy-guard'))
  assert.throws(() => verifyPrivateCaptureEntry('native-browser'))
})

test('the inert resolver refuses ambient browser/platform overrides and npm aliases', t => {
  const keys = ['PLAYWRIGHT_BROWSERS_PATH', 'PLAYWRIGHT_HOST_PLATFORM_OVERRIDE',
    'npm_config_playwright_browsers_path', 'npm_package_config_playwright_browsers_path',
    'npm_config_playwright_host_platform_override', 'npm_package_config_playwright_host_platform_override']
  const previous = Object.fromEntries(keys.map(key => [key, process.env[key]]))
  t.after(() => {
    for (const key of keys) {
      if (previous[key] === undefined) delete process.env[key]
      else process.env[key] = previous[key]
    }
  })
  for (const key of keys) {
    process.env[key] = 'public-invalid-override'
    assert.throws(() => readCaptureChromiumInstallation())
    delete process.env[key]
  }
})

test('controller HOME and browser overrides cannot be relaxed by any ambient native mode', () => {
  const original = { ...process.env }
  const accountHome = userInfo().homedir
  const registry = join(accountHome, 'Library/Caches/ms-playwright')
  try {
    for (const home of [accountHome, join(repo, '.e2e/public-foreign-home')]) {
      for (const override of [undefined, registry, `${registry}/foreign`]) {
        for (const mode of [undefined, 'privacy-guard', 'native-browser']) {
          process.env.HOME = home
          assert.equal(homedir(), home)
          delete process.env.PLAYWRIGHT_BROWSERS_PATH
          delete process.env.MCP_NATIVE_MODE
          if (override !== undefined) process.env.PLAYWRIGHT_BROWSERS_PATH = override
          if (mode !== undefined) process.env.MCP_NATIVE_MODE = mode
          if (home === accountHome && override === undefined) {
            assert.equal(readCaptureChromiumInstallation().registry, registry)
          } else {
            assert.throws(() => readCaptureChromiumInstallation(),
              error => error.code === 'native-capture-environment-unqualified')
          }
          for (const alias of ['PLAYWRIGHT_HOST_PLATFORM_OVERRIDE', 'npm_config_playwright_host_platform_override',
            'npm_package_config_playwright_host_platform_override', 'npm_config_playwright_browsers_path',
            'npm_package_config_playwright_browsers_path']) {
            process.env[alias] = alias.includes('browsers_path') ? registry : 'mac14-arm64'
            assert.throws(() => readCaptureChromiumInstallation(),
              error => error.code === 'native-capture-environment-unqualified')
            delete process.env[alias]
          }
        }
      }
    }
  } finally {
    for (const key of Object.keys(process.env)) if (!Object.hasOwn(original, key)) delete process.env[key]
    Object.assign(process.env, original)
  }
})

test('private admission cannot be manufactured by a caller object or environment-only invocation', async () => {
  for (const args of [[], [{ verified: true }]]) {
    const bootstrap = await import(new URL(`../capture-bootstrap.mjs?unadmitted-unit=${++controlledEntrySequence}`, import.meta.url))
    assert.throws(() => bootstrap.readVerifiedPrivateCaptureRuntime(...args), error => error.code === 'native-capture-entry-unqualified')
  }
})

for (const fault of [
  'owner-missing', 'owner-malformed', 'owner-extra', 'owner-root', 'owner-id', 'owner-kind', 'owner-version',
  'owner-uid', 'owner-device', 'owner-inode', 'owner-selection', 'owner-future-start', 'owner-expired',
  'owner-wrong-duration', 'owner-noninteger-deadline', 'equal-deadline',
  'owner-mode', 'owner-oversize', 'owner-hardlink', 'owner-symlink', 'owner-directory', 'owner-read-replaced', 'owner-file-uid',
  'directory-uid', 'directory-mode', 'directory-device', 'directory-inode',
  'quarantine-missing', 'quarantine-malformed', 'quarantine-extra', 'quarantine-version', 'quarantine-partial',
  'quarantine-mode', 'quarantine-oversize', 'quarantine-hardlink', 'quarantine-symlink', 'quarantine-directory', 'quarantine-stamp',
  'quarantine-read-replaced', 'quarantine-file-uid',
  'stream-output', 'stream-truncate', 'stream-mode', 'stream-hardlink', 'stream-replacement',
  'stream-wrong-fd', 'stream-closed-fd', 'stream-same-identity', 'stream-uid',
  'already-claimed', 'environment-mode', 'environment-extra',
  'owner-wiring-sha', 'owner-batch-name', 'owner-case-order', 'owner-timing-mode',
  'late-owner', 'late-quarantine', 'late-expiry', 'late-environment', 'late-output',
]) {
  test(`pre-import ${fault} refuses before the fixed fixture can be reached; controlled source only`, async t => {
    const mode = ['owner-wiring-sha', 'owner-batch-name', 'owner-case-order', 'owner-timing-mode'].includes(fault)
      ? 'native-browser' : 'privacy-guard'
    const control = await controlledEntry(t, mode, fault)
    try {
      await control.run()
      assert.equal(process.exitCode, 2)
      assert.equal(control.observed.fixtureAttempts, 0)
      assert.equal(control.observed.vendorAttempts, 0)
      assert.equal(control.observed.contentReads, 0)
      assert.equal(control.observed.sourceVerification, fault.startsWith('late-'))
      assert.throws(() => control.bootstrap.readVerifiedPrivateCaptureRuntime(), error =>
        error instanceof control.bootstrap.NativeCaptureFailure && error.code === 'native-capture-entry-unqualified')
      assert.throws(() => control.bootstrap.verifyPrivateCaptureEntry(mode), error =>
        error.code === 'native-capture-entry-unqualified')
    } finally { control.restore() }
  })
}

for (const mode of ['privacy-guard', 'native-browser']) {
  test(`positive ${mode} owned-source admission reaches only the denying import barrier, never vendor evaluation`, async t => {
    const control = await controlledEntry(t, mode)
    try {
      await control.run()
      assert.deepEqual(control.observed, { fixtureAttempts: 1, vendorAttempts: 0, contentReads: 0, sourceVerification: true })
      assert.equal(process.exitCode, 2)
      const runtime = control.bootstrap.readVerifiedPrivateCaptureRuntime()
      assert.equal(runtime, control.bootstrap.readVerifiedPrivateCaptureRuntime())
      assert.equal(runtime.ownerBytes, control.runtime.ownerBytes)
      assert.equal(runtime.owner.deadline, control.runtime.owner.deadline)
      assert.equal(Object.isFrozen(runtime), true)
      assert.equal(Object.isFrozen(runtime.owner), true)
      assert.equal(Object.isFrozen(runtime.selection), true)
      if (mode === 'native-browser') {
        assert.equal(Object.isFrozen(runtime.selection.selector), true)
        assert.equal(Object.isFrozen(runtime.selection.caseIds), true)
      }
      assert.equal(fs.existsSync(join(runtime.path, 'isolate.claim')), false)
      assert.deepEqual(control.bootstrap.verifyPrivateCaptureEntry(mode), nativeCaptureProfile)
      assert.equal(control.bootstrap.readVerifiedPrivateCaptureRuntime(), runtime)
      if (mode === 'privacy-guard') assert.equal(control.browser.readBrowserRuntime(), runtime)
      else assert.throws(() => control.browser.readBrowserRuntime(), failure('native-execution-gates-unresolved'))
      assert.throws(() => control.browser.readBrowserRuntime({ ...process.env, HOME: '/foreign' }),
        failure('invalid-native-runner-environment'))
      assert.throws(() => control.bootstrap.readCaptureChromiumInstallation(),
        error => error.code === 'native-capture-environment-unqualified')
      fs.writeFileSync(join(runtime.path, 'isolate.claim'), JSON.stringify({
        version: 1, runtime_id: runtime.owner.id, execution: 'standalone-playwright-library',
      }), { flag: 'wx', mode: 0o600 })
      assert.equal(control.bootstrap.readVerifiedPrivateCaptureRuntime(), runtime)
      control.state.now = runtime.owner.deadline
      assert.throws(() => control.bootstrap.readVerifiedPrivateCaptureRuntime(), error => error.code === 'native-runner-owner-mismatch')
      control.state.now = undefined
      assert.throws(() => control.bootstrap.verifyPrivateCaptureEntry(mode), error => error.code === 'native-capture-entry-unqualified')
    } finally { control.restore() }
  })
}

test('an admitted original owner cannot be replaced or renewed, and structural cleanup remains available after expiry', async t => {
  const control = await controlledEntry(t)
  try {
    await control.run()
    assert.equal(control.observed.fixtureAttempts, 1)
    const runtime = control.bootstrap.readVerifiedPrivateCaptureRuntime()
    const updated = { ...runtime.owner, started: runtime.owner.started + 1, deadline: runtime.owner.deadline + 1 }
    fs.writeFileSync(join(runtime.path, 'owner'), JSON.stringify(updated))
    assert.throws(() => control.bootstrap.readVerifiedPrivateCaptureRuntime(), error => error.code === 'native-runner-owner-mismatch')
    fs.writeFileSync(join(runtime.path, 'owner'), runtime.ownerBytes)
    assert.throws(() => control.bootstrap.verifyPrivateCaptureEntry('privacy-guard'), error => error.code === 'native-capture-entry-unqualified')
    control.state.now = runtime.owner.deadline + 1
    await assertBrowserRuntime(control.runtime)
    assertNativeQuarantine(control.runtime, 'parent')
  } finally { control.restore() }
})

test('fixed desktop/mobile context options cannot enable captures, downloads, state imports or ignored TLS', () => {
  for (const mobile of [false, true]) {
    const value = nativeCaptureContextOptions(mobile)
    assert.deepEqual(value, {
      locale: 'he-IL', viewport: mobile ? { width: 390, height: 844 } : { width: 1280, height: 900 },
      reducedMotion: 'reduce', serviceWorkers: 'block', acceptDownloads: false, ignoreHTTPSErrors: false,
    })
    assert.equal(Object.isFrozen(value), true)
    assert.equal(Object.isFrozen(value.viewport), true)
  }
  for (const value of [undefined, null, 'mobile', { recordVideo: {} }]) assert.throws(() => nativeCaptureContextOptions(value))
  assert.throws(() => nativeCaptureContextOptions(false, { recordHar: {} }))
})

test('the same fixed launch constructor emits only the reviewed public SPKI and closed environments', async t => {
  const control = await controlledEntry(t)
  try {
    await control.run()
    assert.equal(control.observed.fixtureAttempts, 1)
    const input = control.bootstrap.readVerifiedPrivateCaptureRuntime()
    const { browser } = input
    const runtime = input
    const until = performance.now() + 10000
    const launchOptions = control.browser.nativeCaptureLaunchOptions
    const options = launchOptions(input, until, { kind: 'neutral' })
    assert.deepEqual(Object.keys(options).sort(), [
      'acceptDownloads', 'args', 'downloadsPath', 'env', 'executablePath', 'handleSIGHUP', 'handleSIGINT',
      'handleSIGTERM', 'headless', 'ignoreHTTPSErrors', 'locale', 'reducedMotion', 'serviceWorkers',
      'timeout', 'tracesDir', 'viewport',
    ].sort())
    assert.deepEqual(options.args, [`--ignore-certificate-errors-spki-list=${nativeNeutralSpki}`])
    assert.equal(Object.isFrozen(options.args), true)
    assert.ok(options.timeout > 0 && options.timeout <= 10000)
    assert.equal(options.executablePath, browser.executable)
    assert.equal(options.downloadsPath, join(runtime.path, 'downloads'))
    assert.equal(options.tracesDir, join(runtime.path, 'traces'))
    assert.deepEqual(options.env, { ...closedEnvironment(runtime.path), PLAYWRIGHT_NO_COPY_PROMPT: '1' })
    const env = control.environment
    assert.deepEqual(Object.keys(env).sort(), [
      'PATH', 'HOME', 'TMPDIR', 'LANG', 'TZ', 'CI', 'PLAYWRIGHT_NO_COPY_PROMPT', 'PLAYWRIGHT_BROWSERS_PATH',
      'PWTEST_CACHE_DIR', 'FORMY_MCP_NATIVE_INGRESS_E2E', 'MCP_NATIVE_MODE', 'MCP_NATIVE_RUNTIME',
      'MCP_NATIVE_OUTPUT', 'MCP_NATIVE_CANARIES',
    ].sort())
    for (const trust of [{ kind: 'custom' }, { kind: 'neutral', args: [] }, { kind: 'native-ca', certificate: 'not-a-certificate' }]) {
      assert.throws(() => launchOptions(input, until, trust), NativeHarnessFailure)
    }
    assert.throws(() => launchOptions({ ...input, browser: { ...browser, executable: '/usr/bin/true' } }, until, { kind: 'neutral' }),
      failure('native-capture-launch-unqualified'))
    assert.throws(() => launchOptions(input, 0, { kind: 'neutral' }), failure('native-capture-launch-deadline'))
    assert.throws(() => nativeCaptureLaunchOptions(input, until, { kind: 'neutral' }), failure('native-capture-entry-unqualified'))
    assert.equal(control.observed.vendorAttempts, 0)
  } finally { control.restore() }
})

test('stock Test step titles expose synthetic credentials before reporter filtering, so the isolate gate stays closed', () => {
  const require = createRequire(join(repo, 'client/package.json'))
  const { renderTitleForCall, getActionGroup } = require(join(repo, 'client/node_modules/playwright-core/lib/utils/isomorphic/protocolFormatter.js'))
  for (const value of canaries) {
    const metadata = { type: 'Frame', method: 'fill', params: { value, selector: 'input[name=mcp-current-two-factor]' } }
    assert.equal(containsPrivateValue(renderTitleForCall(metadata), [value]), true)
    assert.equal(getActionGroup(metadata), undefined)
  }
  const url = `https://localhost:9443/mcp/oauth/authorize?state=${canaries[1]}&client_id=public-unit-client`
  assert.equal(containsPrivateValue(renderTitleForCall({ type: 'Frame', method: 'goto', params: { url } }), [canaries[1]]), true)
  const approval = 'https://localhost:9443/settings/mcp/approvals/00000000-0000-4000-8000-000000000001#handoff=' + 'a'.repeat(64)
  assert.equal(renderTitleForCall({ type: 'Frame', method: 'goto', params: { url: approval } }).includes('#handoff='), false)
  assert.equal(nativePrivacySourceGates.credential_isolate, false)
})

test('never derives browser trust from malformed or private-key input', () => {
  for (const value of ['', 'not a certificate', '-----BEGIN PRIVATE KEY-----\npublic-test-string',
    '-----BEGIN CERTIFICATE-----\ninvalid\n-----END CERTIFICATE-----']) {
    assert.throws(() => nativeBrowserSpki(value), failure('invalid-native-browser-ca'))
  }
})

async function runnerFixture(t) {
  const selected = parseNativeBrowserArguments(['--native-browser', `--qualified-wiring=${'a'.repeat(40)}`,
    '--case=approval-denied'], { FORMY_MCP_NATIVE_INGRESS_E2E: '1' })
  const runtime = await createBrowserRuntime(selected)
  t.after(async () => {
    await assertBrowserRuntime(runtime)
    await rm(runtime.path, { recursive: true })
  })
  return runtime
}

async function quarantineFixture(t) {
  const runtime = await runnerFixture(t)
  const files = await openNativeQuarantine(runtime)
  t.after(() => closeNativeQuarantine(runtime))
  assertNativeQuarantine(runtime, 'parent')
  return { runtime, files }
}

function forbidQuarantineReads(t) {
  const originalOpen = fs.openSync
  const originalAsync = asyncFs.open
  let attempts = 0
  const guarded = (path, flags) => {
    const readable = typeof flags === 'number' ? (flags & 3) !== fs.constants.O_WRONLY : !String(flags).startsWith('w')
    if (readable && /\/tmp\/isolate\.(stdout|stderr)$/.test(String(path))) {
      attempts++
      throw new Error('UNIT_PARENT_MUST_NOT_READ_QUARANTINE')
    }
  }
  fs.openSync = (...args) => { guarded(args[0], args[1]); return originalOpen(...args) }
  asyncFs.open = (...args) => { guarded(args[0], args[1]); return originalAsync(...args) }
  syncBuiltinESMExports()
  t.after(() => {
    fs.openSync = originalOpen
    asyncFs.open = originalAsync
    syncBuiltinESMExports()
  })
  return () => attempts
}

for (const stream of ['stdout', 'stderr']) {
  test(`unexpected public short output on ${stream} is quarantined, never parent-read, and retained as failure`, async t => {
    const reads = forbidQuarantineReads(t)
    const { runtime, files } = await quarantineFixture(t)
    const child = startObservedProcess(process.execPath, ['-e',
      `process.${stream}.write("${stream === 'stdout' ? canaries[0] : canaries[1]}");setInterval(()=>{},1000)`], {
      cwd: runtime.path, env: closedEnvironment(runtime.path), timeoutMs: 5000, maxBytes: 0, privateOutputFiles: files,
    })
    const result = await child.done
    await child.close()
    assert.equal(result.stdout, null)
    assert.equal(result.stderr, null)
    assert.equal(result.failed, true)
    await assert.rejects(() => qualifyNativeIsolateExit(runtime, result), failure('native-isolate-process-failed'))
    await assert.rejects(() => removeBrowserRuntime(runtime), NativeHarnessFailure)
    assert.equal(fs.existsSync(runtime.path), true)
    assert.equal(reads(), 0)
  })
}

for (const mutation of ['replacement', 'missing', 'write-then-truncate', 'hardlink', 'mode']) {
  test(`quarantine ${mutation} cannot be deleted or normalized into successful cleanup`, async t => {
    const reads = forbidQuarantineReads(t)
    const { runtime } = await quarantineFixture(t)
    const path = join(runtime.path, 'tmp/isolate.stdout')
    if (mutation === 'replacement') {
      await rename(path, join(runtime.path, 'tmp/replaced.stdout'))
      await writeFile(path, '', { flag: 'wx', mode: 0o600 })
    } else if (mutation === 'missing') await rm(path)
    else if (mutation === 'write-then-truncate') { await writeFile(path, canaries[0]); await truncate(path, 0) }
    else if (mutation === 'hardlink') await link(path, join(runtime.path, 'tmp/linked.stdout'))
    else await chmod(path, 0o640)
    assert.throws(() => assertNativeQuarantine(runtime, 'parent'), NativeHarnessFailure)
    await assert.rejects(() => removeBrowserRuntime(runtime), NativeHarnessFailure)
    assert.equal(fs.existsSync(runtime.path), true)
    assert.equal(reads(), 0)
  })
}

test('a silent dummy exit is not a completion receipt and remains contained without parent reads', async t => {
  const reads = forbidQuarantineReads(t)
  const { runtime, files } = await quarantineFixture(t)
  const child = startObservedProcess(process.execPath, ['-e', 'process.exitCode=0'], {
    cwd: runtime.path, env: closedEnvironment(runtime.path), timeoutMs: 5000, maxBytes: 0, privateOutputFiles: files,
  })
  const result = await child.done
  await child.close()
  assert.equal(result.quiesced, true)
  await assert.rejects(() => qualifyNativeIsolateExit(runtime, result), failure('native-completion-unavailable'))
  await assert.rejects(() => removeBrowserRuntime(runtime), NativeHarnessFailure)
  assert.equal(fs.existsSync(runtime.path), true)
  assert.equal(reads(), 0)
})

test('a tracked late dummy descendant cannot turn an earlier empty stream observation into success', async t => {
  const reads = forbidQuarantineReads(t)
  const { runtime, files } = await quarantineFixture(t)
  const script = [
    'const {spawn}=require("node:child_process");',
    `spawn(process.execPath,["-e",'setTimeout(()=>process.stdout.write("${canaries[0]}"),350);setTimeout(()=>{},2500)'],{stdio:["ignore",1,2]});`,
    'setTimeout(()=>process.exit(0),250);',
  ].join('')
  const child = startObservedProcess(process.execPath, ['-e', script], {
    cwd: runtime.path, env: closedEnvironment(runtime.path), timeoutMs: 5000, maxBytes: 0, privateOutputFiles: files,
  })
  const result = await child.done
  await new Promise(resolve => setTimeout(resolve, 250))
  await child.close()
  assert.equal(result.quiesced, true)
  assert.equal(result.failed, true)
  assert.equal(result.stdout, null)
  await assert.rejects(() => qualifyNativeIsolateExit(runtime, result), NativeHarnessFailure)
  await assert.rejects(() => removeBrowserRuntime(runtime), NativeHarnessFailure)
  assert.equal(reads(), 0)
})

test('quarantine counts toward the unchanged runner budget even before any private content read', async t => {
  const reads = forbidQuarantineReads(t)
  const { runtime } = await quarantineFixture(t)
  await truncate(join(runtime.path, 'tmp/isolate.stderr'), nativeRunnerLimits.bytes + 1)
  await assert.rejects(() => scanBrowserOutputs(runtime), failure('native-runner-byte-budget'))
  await assert.rejects(() => removeBrowserRuntime(runtime), NativeHarnessFailure)
  assert.equal(reads(), 0)
})

function publicCompletion(selection) {
  const plan = nativeCasePlan(selection.caseIds[0])
  const evidence = {
    id: plan.id, outcome: plan.outcome, worker_invocations: plan.worker_invocations, source_mutations: plan.source_mutations,
    artifact_format: null, artifact_bytes: 0, timing_mode: plan.timing_mode, native_session_seconds: plan.native_session_seconds,
    privacy_observed: true, physical_authority_cleanup: 'not_claimed',
  }
  return {
    kind: 'mcp-native-library-completion-v3', ok: true, writers_stopped: true, private_scan_complete: true,
    capture_profile: { ...nativeCaptureProfile },
    case_ids: selection.caseIds, transient_artifact_boundary: 'stock-auto-removed-empty-directory-with-no-enabled-reviewed-writer',
    audit_boundary: 'frontend-first-party-defaults-backend-audit-disabled',
    report: { kind: 'formy-mcp-native-private-report', status: 'passed', fatal: false, unexpected_output: false,
      cases: [{ id: plan.id, status: 'passed', expected_failure: false, guard_armed: false, attachments: 0, retries: 0, evidence }] },
    runner_boundary: { bytes: 1024, entries: 12, limit_bytes: 134217728, limit_entries: 20000,
      measurement: 'quiescent-private-census-before-publication' },
    backend_boundary: {
      limit_bytes: 268435456, limit_entries: 12000, authority: 'native-owner-plus-four-frontend-roots',
      combined_runner_fit: 'not_claimed', observed_successful_samples: 3,
      observed_successful_high_water: { bytes: 1024, entries: 12 }, true_peak: 'not_claimed',
    },
    source: {
      execution: 'standalone-playwright-library', harness_sha: 'a'.repeat(40), client_tree: 'b'.repeat(40),
      client_lock_sha256: 'c'.repeat(64), sdk_lock_sha256: 'd'.repeat(64), node: '22.23.2',
      qualified_wiring_sha: selection.qualifiedWiringSha,
      ingress_sha256: nativeSourcePins.ingress_sha256,
      frontend_build: { fresh: true, completed_stages: ['vue', 'nitro'], config_sha256: 'e'.repeat(64),
        nuxt_version: '3.17.5', playwright_version: '1.58.2' },
    },
  }
}

function publicNeutralCompletion() {
  const selection = parseNativeBrowserArguments(['--native-browser', `--qualified-wiring=${'a'.repeat(40)}`,
    '--case=approval-denied'], { FORMY_MCP_NATIVE_INGRESS_E2E: '1' })
  const value = publicCompletion(selection)
  value.case_ids = [guardCaseId]
  value.report = report()
  value.backend_boundary = null
  value.source.qualified_wiring_sha = null
  value.source.ingress_sha256 = null
  value.source.frontend_build = null
  return value
}

async function admittedWriter(t, held = false) {
  const control = await controlledEntry(t, 'privacy-guard', held ? 'held-privacy' : '')
  try {
    await control.run()
    assert.deepEqual(control.observed, { fixtureAttempts: 1, vendorAttempts: 0, contentReads: 0, sourceVerification: true })
    assert.equal(process.exitCode, 2)
    const runtime = control.bootstrap.readVerifiedPrivateCaptureRuntime()
    assert.equal(runtime.owner.deadline, control.runtime.owner.deadline)
    assert.equal(control.state.heldReplacements, held ? 1 : 0)
    return { control, runtime, value: publicNeutralCompletion() }
  } catch (error) {
    control.restore()
    throw error
  }
}

test('the actual writer publishes only a synthetic neutral candidate without promoting gates or reaccessing the bookmark', async t => {
  const { control, runtime, value } = await admittedWriter(t)
  try {
    await control.browser.claimNativeIsolate(runtime)
    delete process.env.MCP_NATIVE_CANARIES
    process.env.MCP_NATIVE_MODE = 'native-browser'
    await control.browser.writeNativeCompletion(runtime, value, new Set(canaries))
    const target = join(runtime.path, 'completion.json')
    const before = fs.readFileSync(target)
    const stat = fs.lstatSync(target)
    assert.equal(stat.mode & 0o777, 0o600)
    assert.equal(stat.nlink, 1)
    assert.ok(stat.size <= 32768)
    assert.deepEqual(await control.browser.readNativeCompletion(runtime), value)
    await assert.rejects(() => control.browser.writeNativeCompletion(runtime, value, new Set(canaries)),
      error => error.code === 'EEXIST')
    assert.deepEqual(fs.readFileSync(target), before)
    assert.equal(runtime.owner.deadline, control.runtime.owner.deadline)
    assert.deepEqual(control.browser.nativePrivacySourceGates, { credential_isolate: false, browser_artifact_observability: false })
    assert.equal(control.browser.nativeExecutionLease.native_browser, false)
    assert.equal(control.observed.vendorAttempts, 0)
    assert.equal(control.observed.contentReads, 0)
  } finally { control.restore() }
})

test('a held neutral writer requires permission after validating its owner, without writing a candidate', async t => {
  const { control, runtime, value } = await admittedWriter(t, true)
  try {
    await assert.rejects(() => control.browser.writeNativeCompletion(runtime, value, new Set()),
      failure('native-privacy-execution-held'))
    assert.equal(fs.existsSync(join(runtime.path, 'completion.json')), false)
    const owner = { ...runtime.owner }
    let selectionReads = 0
    Object.defineProperty(owner, 'selection', {
      enumerable: true, get() { selectionReads++; throw new Error('PUBLIC_UNIT_UNVALIDATED_MODE_READ') },
    })
    await assert.rejects(() => control.browser.writeNativeCompletion({ ...runtime, owner }, value, new Set()),
      failure('native-runner-owner-mismatch'))
    assert.equal(selectionReads, 0)
    assert.equal(fs.existsSync(join(runtime.path, 'completion.json')), false)
  } finally { control.restore() }
})

test('native publication still requires artifact qualification despite a neutral receipt or ambient neutral mode', async t => {
  const control = await controlledEntry(t, 'native-browser')
  try {
    await control.run()
    const runtime = control.bootstrap.readVerifiedPrivateCaptureRuntime()
    process.env.MCP_NATIVE_MODE = 'privacy-guard'
    for (const value of [publicCompletion(runtime.owner.selection), publicNeutralCompletion()]) {
      await assert.rejects(() => control.browser.writeNativeCompletion(runtime, value, new Set()),
        failure('native-browser-artifact-observability-unqualified'))
    }
    assert.equal(fs.existsSync(join(runtime.path, 'completion.json')), false)
    assert.equal(control.observed.fixtureAttempts, 1)
    assert.equal(control.observed.vendorAttempts, 0)
    assert.equal(control.observed.contentReads, 0)
  } finally { control.restore() }
})

for (const mutation of ['missing-owner', 'malformed-owner', 'selection-mismatch', 'unknown-mode', 'selection-accessor']) {
  test(`neutral writer validates ${mutation} before selecting permission or writing evidence`, async t => {
    const { control, runtime, value } = await admittedWriter(t)
    try {
      let input = runtime, selectionReads = 0
      if (mutation === 'missing-owner') fs.unlinkSync(join(runtime.path, 'owner'))
      if (mutation === 'malformed-owner') fs.writeFileSync(join(runtime.path, 'owner'), '{')
      if (mutation === 'selection-mismatch' || mutation === 'unknown-mode') {
        const selection = mutation === 'unknown-mode' ? { mode: 'unknown' }
          : parseNativeBrowserArguments(['--native-browser', `--qualified-wiring=${'a'.repeat(40)}`,
            '--case=approval-denied'], { FORMY_MCP_NATIVE_INGRESS_E2E: '1' })
        input = { ...runtime, owner: { ...runtime.owner, selection } }
      }
      if (mutation === 'selection-accessor') {
        const owner = { ...runtime.owner }
        Object.defineProperty(owner, 'selection', {
          enumerable: true, get() { selectionReads++; throw new Error('PUBLIC_UNIT_UNVALIDATED_MODE_READ') },
        })
        input = { ...runtime, owner }
      }
      await assert.rejects(() => control.browser.writeNativeCompletion(input, value, new Set()), NativeHarnessFailure)
      assert.equal(selectionReads, 0)
      assert.equal(fs.existsSync(join(runtime.path, 'completion.json')), false)
      assert.equal(control.observed.vendorAttempts, 0)
    } finally { control.restore() }
  })
}

for (const [label, mutate] of [
  ['old-v2', value => { value.kind = 'mcp-native-library-completion-v2' }],
  ['missing-profile', value => { delete value.capture_profile }],
  ['wrong-profile', value => { value.capture_profile.manifest_sha256 = 'a'.repeat(64) }],
  ['extra-profile', value => { value.capture_profile.engine_sha256 = 'b'.repeat(64) }],
  ['extra-field', value => { value.observability_proven = true }],
  ['native-case', value => { value.case_ids = ['approval-denied'] }],
  ['native-wiring', value => { value.source.qualified_wiring_sha = 'a'.repeat(40) }],
  ['native-ingress', value => { value.source.ingress_sha256 = nativeSourcePins.ingress_sha256 }],
  ['native-build', value => { value.source.frontend_build = {} }],
  ['not-stopped', value => { value.writers_stopped = false }],
  ['not-scanned', value => { value.private_scan_complete = false }],
  ['ordinary-pass', value => { value.report.status = 'passed' }],
  ['missing-intentional-failure', value => { value.report.cases[0].expected_failure = false }],
]) {
  test(`neutral writer rejects ${label} without producing a candidate`, async t => {
    const { control, runtime, value } = await admittedWriter(t)
    try {
      mutate(value)
      await assert.rejects(() => control.browser.writeNativeCompletion(runtime, value, new Set()), NativeHarnessFailure)
      assert.equal(fs.existsSync(join(runtime.path, 'completion.json')), false)
      assert.equal(control.observed.vendorAttempts, 0)
    } finally { control.restore() }
  })
}

test('neutral publication rejects a native receipt and the pure reader shape rejects the reverse swap', async t => {
  const { control, runtime, value } = await admittedWriter(t)
  try {
    const native = parseNativeBrowserArguments(['--native-browser', `--qualified-wiring=${'a'.repeat(40)}`,
      '--case=approval-denied'], { FORMY_MCP_NATIVE_INGRESS_E2E: '1' })
    await assert.rejects(() => control.browser.writeNativeCompletion(runtime, publicCompletion(native), new Set()),
      failure('invalid-native-completion'))
    assert.throws(() => validateNativeCompletion(value, native), failure('invalid-native-completion'))
    assert.equal(fs.existsSync(join(runtime.path, 'completion.json')), false)
  } finally { control.restore() }
})

for (const bytes of [32768, 32769]) {
  test(`the actual neutral writer enforces the original envelope at${bytes} bytes`, async t => {
    const { control, runtime, value } = await admittedWriter(t)
    try {
      value.source.node += '0'.repeat(bytes - Buffer.byteLength(JSON.stringify(value)))
      assert.equal(Buffer.byteLength(JSON.stringify(value)), bytes)
      assert.equal(validateNativeCompletion(value, runtime.owner.selection), value)
      if (bytes === 32768) {
        await control.browser.claimNativeIsolate(runtime)
        await control.browser.writeNativeCompletion(runtime, value, new Set())
        assert.equal(fs.lstatSync(join(runtime.path, 'completion.json')).size, bytes)
        assert.deepEqual(await control.browser.readNativeCompletion(runtime), value)
      } else {
        await assert.rejects(() => control.browser.writeNativeCompletion(runtime, value, new Set()),
          failure('native-completion-private-output'))
        assert.equal(fs.existsSync(join(runtime.path, 'completion.json')), false)
      }
    } finally { control.restore() }
  })
}

test('a shape-valid neutral candidate containing a registered six-character private value is not written', async t => {
  const { control, runtime, value } = await admittedWriter(t)
  try {
    value.source.node = `22.${canaries[0]}.2`
    assert.equal(validateNativeCompletion(value, runtime.owner.selection), value)
    await assert.rejects(() => control.browser.writeNativeCompletion(runtime, value, new Set(canaries)),
      failure('native-completion-private-output'))
    assert.equal(fs.existsSync(join(runtime.path, 'completion.json')), false)
  } finally { control.restore() }
})

for (const stream of ['stdout', 'stderr']) {
  for (const mutation of ['output', 'replacement']) {
    test(`neutral writer rejects ${stream} ${mutation} without reading its contents or publishing`, async t => {
      const { control, runtime, value } = await admittedWriter(t)
      try {
        const path = join(runtime.path, `tmp/isolate.${stream}`)
        if (mutation === 'replacement') {
          fs.renameSync(path, `${path}.public-unit-original`)
          fs.writeFileSync(path, '', { flag: 'wx', mode: 0o600 })
        } else fs.writeFileSync(path, 'public-unit-output')
        await assert.rejects(() => control.browser.writeNativeCompletion(runtime, value, new Set()), NativeHarnessFailure)
        assert.equal(fs.existsSync(join(runtime.path, 'completion.json')), false)
        assert.equal(control.observed.contentReads, 0)
      } finally { control.restore() }
    })
  }
}

for (const boundary of ['writer', 'reader']) {
  test(`neutral ${boundary} independently refuses controlled input drift after admission`, async t => {
    const { control, runtime, value } = await admittedWriter(t)
    const originalRead = fs.readFileSync, originalOpen = fs.openSync
    const manifestDescriptors = new Set()
    let changedReads = 0
    try {
      await control.browser.claimNativeIsolate(runtime)
      if (boundary === 'reader') await control.browser.writeNativeCompletion(runtime, value, new Set())
      fs.openSync = (path, ...args) => {
        const fd = originalOpen(path, ...args)
        if (path === join(repo, 'scripts/mcp-native/capture-source-manifest.json')) manifestDescriptors.add(fd)
        return fd
      }
      fs.readFileSync = (fd, ...args) => {
        const bytes = originalRead(fd, ...args)
        if (!manifestDescriptors.has(fd)) return bytes
        changedReads++
        const changed = Buffer.from(bytes)
        changed[0] ^= 1
        return changed
      }
      syncBuiltinESMExports()
      await assert.rejects(() => boundary === 'writer'
        ? control.browser.writeNativeCompletion(runtime, value, new Set())
        : control.browser.readNativeCompletion(runtime),
      error => error instanceof control.bootstrap.NativeCaptureFailure && error.code === 'native-capture-input-changed')
      assert.equal(changedReads, 1)
      assert.equal(fs.existsSync(join(runtime.path, 'completion.json')), boundary === 'reader')
    } finally {
      fs.readFileSync = originalRead
      fs.openSync = originalOpen
      syncBuiltinESMExports()
      control.restore()
    }
  })
}

test('a synthetic neutral file without the exact isolate claim is not an accepted completion', async t => {
  const { control, runtime, value } = await admittedWriter(t)
  try {
    await control.browser.writeNativeCompletion(runtime, value, new Set())
    assert.equal(fs.existsSync(join(runtime.path, 'completion.json')), true)
    await assert.rejects(() => control.browser.readNativeCompletion(runtime), failure('native-completion-unavailable'))
    assert.deepEqual(control.browser.nativePrivacySourceGates, { credential_isolate: false, browser_artifact_observability: false })
    assert.equal(control.observed.vendorAttempts, 0)
  } finally { control.restore() }
})

test('pure publication schemas reject arbitrary fields, payload-derived strings, forged completion and peak claims', () => {
  const selection = parseNativeBrowserArguments(['--native-browser', `--qualified-wiring=${'a'.repeat(40)}`,
    '--case=approval-denied'], { FORMY_MCP_NATIVE_INGRESS_E2E: '1' })
  const valid = publicCompletion(selection)
  assert.deepEqual(validateNativeCompletion(valid, selection), valid)
  for (const canary of canaries) {
    for (const mutate of [
      value => { value.error = canary },
      value => { value.source.password = canary },
      value => { value.source.frontend_build.config_sha256 = canary },
      value => { value.report.cases[0].evidence.answers = canary },
      value => { value.report.cases[0].id = canary },
      value => { value.runner_boundary.token = canary },
      value => { value.backend_boundary.true_peak = canary },
      value => { value.private_scan_complete = false },
      value => { value.writers_stopped = false },
      value => { value.ok = false },
      value => { value.kind = 'mcp-native-library-completion-v2' },
      value => { delete value.capture_profile },
      value => { value.capture_profile = null },
      value => { value.capture_profile.manifest_sha256 = 'a'.repeat(64) },
      value => { value.capture_profile.package_content_sha256 = 'b'.repeat(64) },
      value => { value.capture_profile.profile_id = 'unreviewed-profile' },
      value => { value.capture_profile.engine_sha256 = 'c'.repeat(64) },
      value => { value.source.capture_sha256 = nativeSourcePins.capture_sha256 },
    ]) {
      const value = structuredClone(valid)
      mutate(value)
      assert.throws(() => validateNativeCompletion(value, selection), NativeHarnessFailure)
    }
  }
})

test('every closed v3 batch and the neutral receipt fit the original32KiB envelope without payload data', () => {
  for (const batch of Object.keys(nativeCaseBatches)) {
    const selection = parseNativeBrowserArguments(['--native-browser', `--qualified-wiring=${'a'.repeat(40)}`,
      `--batch=${batch}`], { FORMY_MCP_NATIVE_INGRESS_E2E: '1' })
    const value = publicCompletion(selection)
    value.report.cases = selection.caseIds.map(id => {
      const plan = nativeCasePlan(id)
      return {
        id, status: 'passed', expected_failure: false, guard_armed: false, attachments: 0, retries: 0,
        evidence: {
          id, outcome: plan.outcome, worker_invocations: plan.worker_invocations, source_mutations: plan.source_mutations,
          artifact_format: plan.artifact_format, artifact_bytes: plan.artifact_format ? 65536 : 0,
          timing_mode: plan.timing_mode, native_session_seconds: plan.native_session_seconds,
          privacy_observed: true, physical_authority_cleanup: 'not_claimed',
        },
      }
    })
    assert.equal(validateNativeCompletion(value, selection), value)
    assert.ok(Buffer.byteLength(JSON.stringify(value)) <= 32768)
  }
  const value = publicNeutralCompletion()
  assert.equal(validateNativeCompletion(value, { mode: 'privacy-guard' }), value)
  assert.ok(Buffer.byteLength(JSON.stringify(value)) <= 32768)
})

test('nineteen source plans require distinct actual outcomes rather than successful placeholder receipts', () => {
  for (const requirement of nativeRequirements) {
    const plan = nativeCasePlan(requirement.id)
    const value = {
      id: plan.id, outcome: plan.outcome, worker_invocations: plan.worker_invocations, source_mutations: plan.source_mutations,
      artifact_format: plan.artifact_format, artifact_bytes: plan.artifact_format ? 1024 : 0, timing_mode: plan.timing_mode,
      native_session_seconds: plan.native_session_seconds, privacy_observed: true, physical_authority_cleanup: 'not_claimed',
    }
    assert.deepEqual(validateNativeCaseEvidence(value, requirement.id), value)
    for (const altered of [
      { ...value, outcome: 'passed' }, { ...value, worker_invocations: 99 },
      { ...value, native_session_seconds: 1 }, { ...value, physical_authority_cleanup: 'proven_by_http_200' },
      { ...value, private_token: 'not-allowed' },
    ]) assert.throws(() => validateNativeCaseEvidence(altered, requirement.id), NativeHarnessFailure)
  }
})

test('owned runner census counts profile/cache/tmp directories and files without invoking any browser', async t => {
  const runtime = await runnerFixture(t)
  await writeFile(join(runtime.path, 'profile/Preferences'), '{"public":true}')
  await mkdir(join(runtime.path, 'tmp/playwright-artifacts-Public'))
  const census = await scanBrowserOutputs(runtime, new Set(canaries))
  assert.equal(census.files, 2)
  assert.equal(census.entries, 11)
  assert.equal(census.transient_directories, 1)
  assert.equal(census.private_scan, true)
  assert.equal(census.limit_bytes, 134217728)
  assert.equal(census.limit_entries, 20000)
})

test('runner privacy checks filenames and every short-value representation, retaining sticky failure', async t => {
  const runtime = await runnerFixture(t)
  const path = join(runtime.path, 'cache', canaries[1])
  await writeFile(path, 'public bytes')
  await assert.rejects(() => scanBrowserOutputs(runtime, new Set(canaries)), failure('native-runner-private-output'))
  await rm(path)
  await assert.rejects(() => scanBrowserOutputs(runtime, new Set()), failure('native-runner-private-output'))
})

for (const encoded of ['%36%31%35%30%39%33', '\\u0047\\u0037\\u0061\\u0063\\u0033\\u0032\\u0039\\u0064']) {
  test(`runner scanner rejects an encoded public canary across its stream block boundary (${encoded.length})`, async t => {
    const runtime = await runnerFixture(t)
    await writeFile(join(runtime.path, 'cache/fixture.data'), 'p'.repeat(65530) + encoded)
    await assert.rejects(() => scanBrowserOutputs(runtime, new Set(canaries)), failure('native-runner-private-output'))
  })
}

test('stock transient artifact content remains an unqualified writer even with no matching canary', async t => {
  const runtime = await runnerFixture(t)
  await mkdir(join(runtime.path, 'tmp/playwright-artifacts-Public'))
  await writeFile(join(runtime.path, 'tmp/playwright-artifacts-Public/unobserved'), '')
  await assert.rejects(() => scanBrowserOutputs(runtime, new Set(canaries)),
    failure('native-transient-artifact-writer-unqualified'))
})

test('runner refuses links and capture artifacts without exempting stock profile output', async t => {
  for (const kind of ['symlink', 'hardlink', 'capture']) {
    const runtime = await runnerFixture(t)
    await writeFile(join(runtime.path, 'cache/source.data'), 'public owned data')
    if (kind === 'symlink') await symlink(join(runtime.path, 'cache/source.data'), join(runtime.path, 'profile/SingletonLock'))
    if (kind === 'hardlink') await link(join(runtime.path, 'cache/source.data'), join(runtime.path, 'profile/linked'))
    if (kind === 'capture') await writeFile(join(runtime.path, 'output/error-context.md'), 'public fixture')
    await assert.rejects(() => scanBrowserOutputs(runtime, new Set()), NativeHarnessFailure)
  }
})

test('runner byte ceiling includes every owned file and rejects cap-plus-one before cleanup', async t => {
  const runtime = await runnerFixture(t)
  const path = join(runtime.path, 'cache/bounded-sparse-unit.data')
  await writeFile(path, '')
  await truncate(path, nativeRunnerLimits.bytes - Buffer.byteLength(runtime.ownerBytes))
  assert.equal((await scanBrowserOutputs(runtime)).bytes, nativeRunnerLimits.bytes)
  await truncate(path, nativeRunnerLimits.bytes - Buffer.byteLength(runtime.ownerBytes) + 1)
  await assert.rejects(() => scanBrowserOutputs(runtime), failure('native-runner-byte-budget'))
})

for (const value of canaries) {
  test(`scans every literal and encoded variant without a short-value exemption (${value.length} characters)`, () => {
    for (const variant of secretVariants(value)) assert.equal(containsPrivateValue(`prefix ${variant} suffix`, [value]), true)
    assert.equal(containsPrivateValue('unrelated public bytes', [value]), false)
  })
}

test('canonical JSON-string private registrations still match raw or encoded six/eight-character values', () => {
  for (const value of canaries) {
    for (const representation of secretVariants(value)) {
      assert.equal(containsPrivateValue(representation, new Set([JSON.stringify(value)])), true)
    }
  }
  assert.equal(containsPrivateValue('\\ud83d\\ude00', ['\u{1f600}']), true)
})

test('only the real intentional failed test receipt qualifies, never an ordinary pass or error', () => {
  assert.deepEqual(validateNeutralReport(Buffer.from(JSON.stringify(report()))), report())
  for (const mutate of [
    value => { value.status = 'passed' },
    value => { value.cases[0].expected_failure = false },
    value => { value.cases[0].guard_armed = false },
    value => { value.cases[0].attachments = 1 },
    value => { value.cases[0].retries = 1 },
    value => { value.cases[0].status = 'timedOut' },
    value => { value.unexpected_output = true },
    value => { value.error = 'unexpected private content' },
  ]) {
    const value = report()
    mutate(value)
    assert.throws(() => validateNeutralReport(Buffer.from(JSON.stringify(value))), NativeHarnessFailure)
  }
})

test('scans only owned, known outputs and removes a verified neutral runtime', async t => {
  const runtime = await fixture(t)
  await writeFile(join(runtime.path, 'output/.last-run.json'), JSON.stringify({ status: 'failed', failedTests: ['a'.repeat(40)] }))
  await writeFile(join(runtime.path, 'cache/public.js'), 'public transformed source')
  const result = await scanNeutralOutputs(runtime, canaries)
  assert.equal(result.files_scanned, 3)
  assert.equal(result.canary_matches, 0)
  await removeNeutralRuntime(runtime)
})

for (const [path, contents, expected] of [
  ['output/error-context.md', 'snapshot', 'neutral-capture-artifact'],
  ['output/test.png', 'image', 'neutral-capture-artifact'],
  ['output/trace.zip', 'trace', 'neutral-capture-artifact'],
  ['output/storageState.json', '{}', 'neutral-capture-artifact'],
  ['output/unknown.bin', 'unknown', 'unknown-neutral-output'],
  ['cache/compiled.js', canaries[0], 'neutral-canary-persisted'],
  ['cache/compiled.map', secretVariants(canaries[1]).at(-1), 'neutral-canary-persisted'],
]) {
  test(`refuses ${path} as ${expected}`, async t => {
    const runtime = await fixture(t)
    await writeFile(join(runtime.path, path), contents)
    await assert.rejects(() => scanNeutralOutputs(runtime, canaries), failure(expected))
  })
}

test('refuses symlinks and mismatched runtime owners before scanning or deleting', async t => {
  const runtime = await fixture(t)
  await symlink(join(runtime.path, 'owner'), join(runtime.path, 'output/link'))
  await assert.rejects(() => scanNeutralOutputs(runtime, canaries), failure('neutral-output-symlink'))
  await writeFile(join(runtime.path, 'owner'), '{}')
  await assert.rejects(() => removeNeutralRuntime(runtime), failure('neutral-runtime-owner-mismatch'))
})
