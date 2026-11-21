import { createHash, randomBytes, randomInt, X509Certificate } from 'node:crypto'
import { constants, existsSync } from 'node:fs'
import { lstat, mkdir, open, readFile, readdir, realpath, rm, writeFile } from 'node:fs/promises'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  assertCaptureQuarantine, assertCaptureRuntime, captureQuarantineIdentity as quarantineIdentity,
  NativeCaptureFailure, nativeCaptureProfile, nativeCaseBatches, nativeRequirements, nativeRunnerLimits, nativeRuntimeKind,
  parseCaptureBrowserArguments, protocolVersions, readCaptureChromiumInstallation, readCaptureRunnerFile,
  readVerifiedPrivateCaptureRuntime, validateNativeCaptureProfile, verifyCaptureSourceInputs,
} from './capture-bootstrap.mjs'
import {
  closedEnvironment, containsPrivateValue, NativeHarnessFailure, requireNative, secretVariants, startObservedProcess,
} from './frontend.mjs'

export { containsPrivateValue, nativeCaptureProfile, nativeCaseBatches, nativeRequirements, nativeRunnerLimits, protocolVersions, secretVariants }

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const runnerFailures = new Map()
const quarantineFiles = new WeakMap()
export const guardCaseId = 'neutral-privacy-intentional-failure'
export const guardFailureMarker = 'MCP_NATIVE_GUARD_INTENTIONAL_FAILURE:'
export const nativeExecutionLease = Object.freeze({ privacy_guard: true, native_browser: false })
export const nativePrivacySourceGates = Object.freeze({ credential_isolate: false, browser_artifact_observability: false })
export const nativeSourcePins = Object.freeze({
  ingress: '361530f15ca7e40364ea2324fc8e7950a093a6c9',
  ingress_sha256: '7a54d23dbc2915decfa7fe82a381d00484cb233bd4d509709f5af0baebc5072e',
  narrowing: 'cfde00b450411ab8d4f4ee2c22cf9a491559d40d',
  capture_sha256: '674b6f22b0a2be1dc726ce98026f1cb7bbb2fa1848a2577b02d09ea0c3b6d177',
})
export const nativeCaptureSources = Object.freeze({
  'playwright/lib/index.js': '674b6f22b0a2be1dc726ce98026f1cb7bbb2fa1848a2577b02d09ea0c3b6d177',
  'playwright-core/lib/server/browserType.js': '08266f672f1ba9dedd77fb30008c7590e6400dcf9bf497fe3fe61ce0e74bcbf0',
  'playwright-core/lib/server/utils/processLauncher.js': 'da9cb41cc1605fca1e26c6a6212f01ef0af0125a9e97eecb70671bb3a8f1fd07',
  'playwright-core/lib/server/dispatchers/browserDispatcher.js': 'cdb74c1daea7c06a6c1e89ebadf26055b2a9912e5efd0a69216d78781603010c',
  'playwright-core/lib/server/dispatchers/browserContextDispatcher.js': '44f83a2f6ae9333337ebe9d23ee27f666c94e0bc62713b466106f0f6bcb42d83',
  'playwright-core/lib/server/browserContext.js': '2e3cc0b77b6fc4c47a7abbb142f2c037baaf7c7ba003840d0aadc210a9ba81ff',
  'playwright-core/lib/server/har/harRecorder.js': 'eec7d85e5566cad437488c8cf98efea014997bedd8f815abb84a7ea1f04152a1',
  'playwright-core/lib/server/chromium/crBrowser.js': 'f614dfd5875ea41bcd98d1f16b789c41e24c50298d32d63aa06731cbc580736e',
  'playwright-core/lib/client/elementHandle.js': '36d76c1d1be976189b7b9619b19e3651fd040dd576c0d0fe22d80ad0ccb15033',
  'playwright-core/lib/client/browserContext.js': '6ea97975a148f6c5b8706d9525bf2a665494091558dc1497e96373c16537613b',
  'playwright-core/lib/client/browserType.js': '930673dc3ee55d6fc136b43968af36e4e702323d370bd1f961267cdabc133471',
  'playwright-core/lib/server/dispatchers/browserTypeDispatcher.js': 'e6765d006d98b873ea33ca91dac5f19db81ceb81a306d159d04c0be4cc2265cb',
  'playwright-core/lib/server/trace/recorder/tracing.js': '5c960b763611230f08a5bc4b008d5bd80c2b4a5832db79ed089abbe3eea74ea6',
})
function checkedCapture(action, fallback) {
  try { return action() } catch (error) {
    throw new NativeHarnessFailure(error instanceof NativeCaptureFailure ? error.code : fallback)
  }
}

export function nativeRuntimeDeadline(wallDeadline, monotonicBeforeWall, wallSample) {
  const remaining = wallDeadline - wallSample
  requireNative(Number.isFinite(monotonicBeforeWall) && monotonicBeforeWall >= 0
    && Number.isSafeInteger(wallDeadline) && Number.isSafeInteger(wallSample)
    && remaining > 0 && remaining <= nativeRunnerLimits.processMs, 'native-runtime-deadline-invalid')
  return monotonicBeforeWall + remaining
}

export function observeNativeProcessExit(pending, until) {
  return new Promise((resolveExit, rejectExit) => {
    let timer
    const now = performance.now()
    const valid = typeof until === 'number' && Number.isFinite(until) && until > now
      && until <= now + nativeRunnerLimits.processMs
    pending.then(result => {
      clearTimeout(timer)
      if (!valid || performance.now() >= until) rejectExit(new NativeHarnessFailure('native-isolate-process-deadline'))
      else resolveExit(result)
    }, () => {
      clearTimeout(timer)
      rejectExit(new NativeHarnessFailure('native-isolate-process-failed'))
    })
    if (!valid) {
      rejectExit(new NativeHarnessFailure('native-isolate-process-deadline'))
    } else {
      const arm = () => {
        const remaining = until - performance.now()
        if (remaining <= 0) rejectExit(new NativeHarnessFailure('native-isolate-process-deadline'))
        else timer = setTimeout(arm, Math.max(1, Math.ceil(remaining)))
      }
      arm()
    }
  })
}

export const nativeCaptureBoundary = Object.freeze({
  profile: 'fixed-owned-persistent-default-unused',
  product_contexts: 'separate-nonpersistent-browser-new-context',
  transient_artifacts: 'stock-auto-removed-empty-directory-with-no-enabled-reviewed-writer',
  transient_history: 'not-inferred-from-post-close-absence',
  observation_window: 'unqualified-between-preclose-sample-and-stock-auto-deletion',
  failure_retention: 'partial-stock-auto-deleted-unknown-temporary-bytes-may-be-lost',
  unknown_nodes_or_writers: 'qualification-failure',
  captures: 'disabled', downloads: 'disabled', vendor_hooks: false,
  source_prevention: 'reviewed-fixed-playwright-managed-capture-call-sites-and-inputs',
  native_engine_and_os: 'not_attested',
})
export const cancellationWireRequirement = Object.freeze({
  tool: 'formy_cancel_operation', operation: 'operations.cancel',
  sdk_required_keys: Object.freeze(['operation', 'operation_id', 'idempotency_key']),
  native_required_keys: Object.freeze(['operation_id', 'idempotency_key']),
  requires_pinned_discovery: true, two_key_wire_fallback: false,
})
export function parseNativeBrowserArguments(args, environment) {
  return checkedCapture(() => parseCaptureBrowserArguments(args, environment), 'invalid-native-browser-selection')
}

export function requireNativeExecution(id) {
  requireNative(nativeRequirements.some(item => item.id === id), 'unknown-native-requirement')
  requireNative(nativeExecutionLease.native_browser, 'native-execution-gates-unresolved')
  requireNative(nativePrivacySourceGates.credential_isolate, 'native-credential-ipc-unqualified')
  requireNativeArtifactObservation()
}

export function requireNativeArtifactObservation() {
  requireNative(nativePrivacySourceGates.browser_artifact_observability, 'native-browser-artifact-observability-unqualified')
}

export function requireNativePrivacyExecution() {
  requireNative(nativeExecutionLease.privacy_guard, 'native-privacy-execution-held')
}

export function installedNativeChromium() {
  return checkedCapture(() => {
    verifyCaptureSourceInputs()
    return readCaptureChromiumInstallation()
  }, 'native-browser-version-unqualified')
}

export function nativeBrowserSpki(certificate) {
  requireNative(typeof certificate === 'string' && certificate.startsWith('-----BEGIN CERTIFICATE-----')
    && Buffer.byteLength(certificate) <= 65536 && !certificate.includes('PRIVATE KEY'), 'invalid-native-browser-ca')
  let parsed
  try { parsed = new X509Certificate(certificate) } catch { throw new NativeHarnessFailure('invalid-native-browser-ca') }
  requireNative(parsed.checkHost('localhost') === 'localhost'
    && Date.parse(parsed.validFrom) <= Date.now() && Date.parse(parsed.validTo) > Date.now(),
  'invalid-native-browser-ca')
  return createHash('sha256').update(parsed.publicKey.export({ type: 'spki', format: 'der' })).digest('base64')
}

export const nativeNeutralSpki = 'BuP9j9opu2CrWVV95h7bCuzbIxE0vjDnW0Vfjht5L6k='

export function nativeCaptureContextOptions(mobile) {
  requireNative(arguments.length === 1 && typeof mobile === 'boolean', 'native-capture-context-unqualified')
  return Object.freeze({
    locale: 'he-IL', viewport: Object.freeze(mobile ? { width: 390, height: 844 } : { width: 1280, height: 900 }),
    reducedMotion: 'reduce', serviceWorkers: 'block', acceptDownloads: false, ignoreHTTPSErrors: false,
  })
}

export function nativeCaptureLaunchOptions(runtime, workUntil, trust) {
  requireNative(arguments.length === 3, 'native-capture-launch-unqualified')
  const admitted = checkedCapture(readVerifiedPrivateCaptureRuntime, 'native-capture-launch-unqualified')
  requireNative(runtime === admitted, 'native-capture-launch-unqualified')
  const installed = admitted.browser
  const selection = runtime.owner.selection
  validateNativeCaptureProfile(runtime.browser.capture_profile)
  const remaining = workUntil - performance.now()
  requireNative(Number.isFinite(remaining) && remaining > 0 && remaining <= nativeRunnerLimits.processMs,
    'native-capture-launch-deadline')
  requireNative(trust && typeof trust === 'object' && !Array.isArray(trust)
    && Object.getPrototypeOf(trust) === Object.prototype
    && Reflect.ownKeys(trust).every(key => typeof key === 'string')
    && Object.values(Object.getOwnPropertyDescriptors(trust)).every(value => Object.hasOwn(value, 'value'))
    && (selection.mode === 'privacy-guard'
      ? Object.keys(trust).join(',') === 'kind' && trust.kind === 'neutral'
      : selection.mode === 'native-browser' && Object.keys(trust).sort().join(',') === 'certificate,kind'
        && trust.kind === 'native-ca'), 'native-capture-trust-unqualified')
  const spki = trust.kind === 'neutral' ? nativeNeutralSpki : nativeBrowserSpki(trust.certificate)
  const options = {
    ...nativeCaptureContextOptions(false),
    executablePath: installed.executable, headless: true, timeout: Math.min(30000, remaining),
    env: Object.freeze({ ...closedEnvironment(runtime.path), PLAYWRIGHT_NO_COPY_PROMPT: '1' }),
    downloadsPath: join(runtime.path, 'downloads'), tracesDir: join(runtime.path, 'traces'),
    handleSIGINT: false, handleSIGTERM: false, handleSIGHUP: false,
    args: [`--ignore-certificate-errors-spki-list=${spki}`],
  }
  Object.freeze(options.args)
  return Object.freeze(options)
}

export function nativeCasePlan(id) {
  const requirement = nativeRequirements.find(item => item.id === id)
  requireNative(requirement, 'unknown-native-requirement')
  const artifact = id.startsWith('native-export-') || ['approval-fresh-password-and-mfa', 'cancel-pending-source-became-committed'].includes(id)
  const outcomes = {
    'sdk-consent-denied': 'consent_denied_without_provider',
    'approval-fresh-password-and-mfa': 'fresh_reauthentication_then_exact_artifact',
    'approval-wrong-native-actor': 'wrong_actor_concealed_404',
    'approval-denied': 'approval_denied_zero_effects',
    'approval-real-decision-deadline': 'source_default_decision_deadline_without_late_post',
    'approval-form-revision-stale': 'real_source_cas_then_stale_409',
    'approval-row-revision-stale': 'real_source_cas_then_stale_409',
    'approval-connection-revoked': 'consumed_review_and_old_authority_401',
    'approval-authority-narrowed': 'consumed_review_and_old_authority_401',
    'cancel-pending-export': 'pending_target_cancelled_zero_effect_command',
    'cancel-pending-export-denied': 'control_denied_source_still_pending',
    'cancel-pending-source-became-committed': 'pending_control_stale_original_source_completed',
    'approval-same-document-native-session-rotation': 'real_half_life_same_document_session_changed',
  }
  return Object.freeze({
    id, outcome: id.startsWith('native-export-') ? 'exact_artifact' : outcomes[id],
    maxMs: id === 'approval-real-decision-deadline' ? 390000 : 210000,
    minimumMs: id === 'approval-real-decision-deadline' ? 360000
      : id === 'approval-same-document-native-session-rotation' ? 180000 : 90000,
    worker_invocations: artifact ? 1 : 0,
    source_mutations: ['approval-form-revision-stale', 'approval-row-revision-stale'].includes(id) ? 1 : 0,
    artifact_format: artifact ? (requirement.format || 'json') : null,
    timing_mode: requirement.timingMode,
    native_session_seconds: requirement.timingMode === 'short-session' ? 240 : 604800,
  })
}

export function validateNativeCaseEvidence(value, id) {
  const plan = nativeCasePlan(id)
  requireNative(value && typeof value === 'object' && !Array.isArray(value)
    && Object.keys(value).sort().join(',') === 'artifact_bytes,artifact_format,id,native_session_seconds,outcome,physical_authority_cleanup,privacy_observed,source_mutations,timing_mode,worker_invocations',
  'invalid-native-case-evidence')
  for (const key of ['id', 'outcome', 'worker_invocations', 'source_mutations', 'artifact_format', 'timing_mode', 'native_session_seconds']) {
    requireNative(value[key] === plan[key], 'invalid-native-case-evidence')
  }
  requireNative(value.privacy_observed === true && value.physical_authority_cleanup === 'not_claimed'
    && Number.isSafeInteger(value.artifact_bytes)
    && (plan.artifact_format === null ? value.artifact_bytes === 0 : value.artifact_bytes > 0 && value.artifact_bytes <= 262144),
  'invalid-native-case-evidence')
  return Object.freeze({ ...value })
}

function runtimeKind(selection) {
  return checkedCapture(() => nativeRuntimeKind(selection), 'invalid-native-browser-selection')
}

export async function createBrowserRuntime(selection) {
  requireNative(selection?.mode === 'privacy-guard' || selection?.mode === 'native-browser', 'invalid-native-browser-selection')
  requireNative((await lstat(join(root, '.git'))).isFile(), 'isolated-worktree-required')
  await mkdir(join(root, '.e2e'), { mode: 0o700 }).catch(error => {
    if (error.code !== 'EEXIST') throw new NativeHarnessFailure('native-runner-parent-failed')
  })
  const parent = await lstat(join(root, '.e2e'))
  requireNative(parent.isDirectory() && !parent.isSymbolicLink() && parent.uid === process.getuid()
    && await realpath(join(root, '.e2e')) === join(root, '.e2e'), 'native-runner-owner-mismatch')
  const kind = runtimeKind(selection)
  await privateDirectory(join(root, '.e2e', kind.directory))
  const id = randomBytes(10).toString('hex')
  const path = join(root, '.e2e', kind.directory, id)
  await mkdir(path, { mode: 0o700 })
  const stat = await lstat(path)
  const started = Date.now()
  const owner = Object.freeze({
    kind: kind.kind, version: 2, root, id, selection, started,
    deadline: started + (selection.mode === 'privacy-guard' ? 90000 : nativeRunnerLimits.processMs),
    device: stat.dev, inode: stat.ino, uid: stat.uid,
  })
  const ownerBytes = JSON.stringify(owner)
  await writeFile(join(path, 'owner'), ownerBytes, { flag: 'wx', mode: 0o600 })
  for (const name of ['output', 'cache', 'home', 'tmp', 'profile', 'downloads', 'traces']) await mkdir(join(path, name), { mode: 0o700 })
  return Object.freeze({ path, owner, ownerBytes })
}

export async function assertBrowserRuntime(runtime) {
  checkedCapture(() => assertCaptureRuntime(runtime), 'native-runner-owner-mismatch')
}

function readRunnerFile(path, name) {
  return checkedCapture(() => readCaptureRunnerFile(path, name), 'native-runner-file-invalid')
}

export async function openNativeQuarantine(runtime) {
  await assertBrowserRuntime(runtime)
  requireNative(!quarantineFiles.has(runtime), 'native-isolate-streams-already-open')
  const files = {}
  try {
    const identities = { version: 1 }
    for (const name of ['stdout', 'stderr']) {
      files[name] = await open(join(runtime.path, `tmp/isolate.${name}`),
        constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o600)
      identities[name] = quarantineIdentity(await files[name].stat())
    }
    await writeFile(join(runtime.path, 'quarantine.owner'), JSON.stringify(identities), { flag: 'wx', mode: 0o600 })
    quarantineFiles.set(runtime, files)
    assertNativeQuarantine(runtime, 'parent')
    return Object.freeze({ stdout: files.stdout, stderr: files.stderr })
  } catch (error) {
    runnerFailures.set(runtime.path, 'native-isolate-stream-ownership-failed')
    for (const file of Object.values(files)) await file.close()
    throw error instanceof NativeHarnessFailure ? error : new NativeHarnessFailure('native-isolate-stream-ownership-failed')
  }
}

export function assertNativeQuarantine(runtime, side) {
  requireNative(!runnerFailures.has(runtime.path), runnerFailures.get(runtime.path) || 'native-runner-unavailable')
  try {
    requireNative(['parent', 'isolate'].includes(side), 'native-isolate-stream-side-invalid')
    const files = side === 'parent' ? quarantineFiles.get(runtime) : undefined
    requireNative(side === 'isolate' || files, 'native-isolate-stream-ownership-failed')
    if (side === 'isolate') assertCaptureQuarantine(runtime, 1, 2)
    else assertCaptureQuarantine(runtime, files.stdout.fd, files.stderr.fd)
  } catch (error) {
    const code = error instanceof NativeHarnessFailure || error instanceof NativeCaptureFailure
      ? error.code : 'native-isolate-stream-ownership-failed'
    runnerFailures.set(runtime.path, code)
    throw new NativeHarnessFailure(code)
  }
}

export async function closeNativeQuarantine(runtime) {
  const files = quarantineFiles.get(runtime)
  requireNative(files, 'native-isolate-stream-ownership-failed')
  try { await files.stdout.close() } finally { await files.stderr.close(); quarantineFiles.delete(runtime) }
}

export function readBrowserRuntime(environment = process.env) {
  const runtime = checkedCapture(readVerifiedPrivateCaptureRuntime, 'invalid-native-runner-environment')
  requireNative(environment && typeof environment === 'object' && !Array.isArray(environment)
    && Object.keys(environment).sort().join(',') === Object.keys(process.env).sort().join(',')
    && Object.keys(process.env).every(key => environment[key] === process.env[key]), 'invalid-native-runner-environment')
  const { selection } = runtime
  if (selection.mode === 'privacy-guard') requireNativePrivacyExecution()
  else for (const id of selection.caseIds) requireNativeExecution(id)
  return runtime
}

export async function scanBrowserOutputs(runtime, privateValues) {
  requireNative(!runnerFailures.has(runtime.path), runnerFailures.get(runtime.path) || 'native-runner-unavailable')
  try { return await inspectBrowserOutputs(runtime, privateValues) } catch (error) {
    const failure = error instanceof NativeHarnessFailure ? error.code : 'native-runner-inspection-failed'
    runnerFailures.set(runtime.path, failure)
    throw new NativeHarnessFailure(failure)
  }
}

async function inspectBrowserOutputs(runtime, privateValues) {
  await assertBrowserRuntime(runtime)
  const privateScan = privateValues !== undefined
  requireNative(!privateScan || privateValues instanceof Set, 'invalid-frontend-private-values')
  let entries = 0, bytes = 0, files = 0, transientDirectories = 0
  const same = (left, right) => left.dev === right.dev && left.ino === right.ino && left.uid === right.uid
    && left.size === right.size && left.mtimeMs === right.mtimeMs && left.nlink === right.nlink
  const checkName = name => {
    requireNative(!/(?:error-context|storage-?state|screenshot|attachment|\.har$|\.crtrace$)|\.(?:png|jpe?g|webp|svg|zip|webm|mp4|html|md)$/i.test(name),
      'native-runner-capture-artifact')
    requireNative(!name.startsWith('downloads/') && !name.startsWith('traces/'), 'native-runner-capture-artifact')
    requireNative(['owner', 'isolate.claim', 'quarantine.owner', 'completion.json'].includes(name)
      || ['output/', 'cache/', 'home/', 'tmp/', 'profile/'].some(prefix => name.startsWith(prefix)),
    'native-runner-unknown-output')
  }
  async function walk(path, depth) {
    if (privateScan) requireNative(!containsPrivateValue(relative(runtime.path, path), privateValues), 'native-runner-private-output')
    const before = await lstat(path)
    requireNative(++entries <= nativeRunnerLimits.entries && depth <= nativeRunnerLimits.depth
      && before.uid === process.getuid() && !before.isSymbolicLink(), 'native-runner-entry-invalid')
    if (before.isDirectory()) {
      const children = (await readdir(path)).sort()
      if (/^playwright-artifacts-[A-Za-z0-9]+$/.test(path.slice(path.lastIndexOf('/') + 1))) {
        transientDirectories++
        requireNative(path.startsWith(`${runtime.path}/tmp/`) && children.length === 0,
          'native-transient-artifact-writer-unqualified')
      }
      for (const child of children) await walk(join(path, child), depth + 1)
      requireNative(same(before, await lstat(path))
        && JSON.stringify(children) === JSON.stringify((await readdir(path)).sort()), 'native-runner-snapshot-changed')
      return
    }
    requireNative(before.isFile() && before.nlink === 1 && Number.isSafeInteger(before.size),
      'native-runner-entry-invalid')
    checkName(relative(runtime.path, path))
    bytes += before.size
    files++
    requireNative(bytes <= nativeRunnerLimits.bytes, 'native-runner-byte-budget')
    if (!privateScan) {
      requireNative(same(before, await lstat(path)), 'native-runner-snapshot-changed')
      return
    }
    const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW)
    try {
      requireNative(same(before, await handle.stat()), 'native-runner-snapshot-changed')
      let offset = 0, tail = Buffer.alloc(0)
      const block = Buffer.alloc(65536)
      while (offset < before.size) {
        const read = await handle.read(block, 0, Math.min(block.length, before.size - offset), offset)
        requireNative(read.bytesRead > 0, 'native-runner-snapshot-changed')
        const current = Buffer.concat([tail, block.subarray(0, read.bytesRead)])
        if (privateScan) requireNative(!containsPrivateValue(current, privateValues), 'native-runner-private-output')
        tail = current.subarray(Math.max(0, current.length - (16384 * 6 - 1)))
        offset += read.bytesRead
      }
      requireNative(same(before, await handle.stat()) && same(before, await lstat(path)), 'native-runner-snapshot-changed')
    } finally { await handle.close() }
  }
  await walk(runtime.path, 0)
  await assertBrowserRuntime(runtime)
  return Object.freeze({
    entries, files, bytes, transient_directories: transientDirectories, private_scan: privateScan,
    forbidden_artifacts: 0, limit_bytes: nativeRunnerLimits.bytes, limit_entries: nativeRunnerLimits.entries,
  })
}

export async function removeBrowserRuntime(runtime) {
  requireNative(!runnerFailures.has(runtime.path), runnerFailures.get(runtime.path) || 'native-runner-cleanup-unobservable')
  await assertBrowserRuntime(runtime)
  await rm(runtime.path, { recursive: true })
  requireNative(!existsSync(runtime.path), 'native-runner-cleanup-incomplete')
}

export async function claimNativeIsolate(runtime, ...unsupported) {
  await assertBrowserRuntime(runtime)
  requireNative(unsupported.length === 0, 'native-isolate-input-invalid')
  const content = JSON.stringify({ version: 1, runtime_id: runtime.owner.id, execution: 'standalone-playwright-library' })
  try { await writeFile(join(runtime.path, 'isolate.claim'), content, { flag: 'wx', mode: 0o600 }) } catch {
    throw new NativeHarnessFailure('native-isolate-already-claimed')
  }
}

export async function writeNativeCompletion(runtime, value, privateValues) {
  await assertBrowserRuntime(runtime)
  if (runtime.owner.selection.mode === 'privacy-guard') requireNativePrivacyExecution()
  else requireNativeArtifactObservation()
  assertNativeQuarantine(runtime, 'isolate')
  verifyCaptureSourceInputs()
  validateNativeCompletion(value, runtime.owner.selection)
  const bytes = Buffer.from(JSON.stringify(value))
  requireNative(bytes.length <= 32768 && !containsPrivateValue(bytes, privateValues), 'native-completion-private-output')
  await writeFile(join(runtime.path, 'completion.json'), bytes, { flag: 'wx', mode: 0o600 })
  await scanBrowserOutputs(runtime, privateValues)
}

export function validateNativeCompletion(value, selection) {
  requireNative(value && typeof value === 'object' && !Array.isArray(value)
    && Object.keys(value).sort().join(',') === 'audit_boundary,backend_boundary,capture_profile,case_ids,kind,ok,private_scan_complete,report,runner_boundary,source,transient_artifact_boundary,writers_stopped'
    && value.kind === 'mcp-native-library-completion-v3'
    && value.ok === true && value.writers_stopped === true && value.private_scan_complete === true
    && JSON.stringify(value.case_ids) === JSON.stringify(selection.mode === 'native-browser' ? selection.caseIds : [guardCaseId])
    && value.transient_artifact_boundary === nativeCaptureBoundary.transient_artifacts,
  'invalid-native-completion')
  try { validateNativeCaptureProfile(value.capture_profile) } catch { throw new NativeHarnessFailure('invalid-native-completion') }
  requireNative(value.audit_boundary === 'frontend-first-party-defaults-backend-audit-disabled', 'invalid-native-completion')
  validateNativeReport(Buffer.from(JSON.stringify(value.report)), selection)
  const source = value.source
  requireNative(source && Object.keys(source).sort().join(',') === 'client_lock_sha256,client_tree,execution,frontend_build,harness_sha,ingress_sha256,node,qualified_wiring_sha,sdk_lock_sha256'
    && source.execution === 'standalone-playwright-library'
    && /^[a-f0-9]{40}$/.test(source.harness_sha) && /^[a-f0-9]{40}$/.test(source.client_tree)
    && /^[a-f0-9]{64}$/.test(source.client_lock_sha256) && /^[a-f0-9]{64}$/.test(source.sdk_lock_sha256)
    && /^22\.\d+\.\d+$/.test(source.node),
  'invalid-native-completion')
  if (selection.mode === 'privacy-guard') {
    requireNative(source.qualified_wiring_sha === null && source.ingress_sha256 === null && source.frontend_build === null,
      'invalid-native-completion')
  } else {
    const build = source.frontend_build
    requireNative(source.qualified_wiring_sha === selection.qualifiedWiringSha
      && source.ingress_sha256 === nativeSourcePins.ingress_sha256
      && build && Object.keys(build).sort().join(',') === 'completed_stages,config_sha256,fresh,nuxt_version,playwright_version'
      && build.fresh === true && JSON.stringify(build.completed_stages) === '["vue","nitro"]'
      && /^[a-f0-9]{64}$/.test(build.config_sha256) && /^3\.\d+\.\d+$/.test(build.nuxt_version)
      && build.playwright_version === '1.58.2', 'invalid-native-completion')
  }
  const boundary = value.runner_boundary
  requireNative(boundary && typeof boundary === 'object' && !Array.isArray(boundary)
    && Object.keys(boundary).sort().join(',') === 'bytes,entries,limit_bytes,limit_entries,measurement'
    && boundary.measurement === 'quiescent-private-census-before-publication'
    && boundary.limit_bytes === nativeRunnerLimits.bytes && boundary.limit_entries === nativeRunnerLimits.entries
    && Number.isSafeInteger(boundary.bytes) && boundary.bytes >= 0 && boundary.bytes <= nativeRunnerLimits.bytes
    && Number.isSafeInteger(boundary.entries) && boundary.entries > 0 && boundary.entries <= nativeRunnerLimits.entries,
  'invalid-native-completion')
  if (selection.mode === 'privacy-guard') requireNative(value.backend_boundary === null, 'invalid-native-completion')
  else {
    const backend = value.backend_boundary
    const high = backend?.observed_successful_high_water
    requireNative(backend && Object.keys(backend).sort().join(',') === 'authority,combined_runner_fit,limit_bytes,limit_entries,observed_successful_high_water,observed_successful_samples,true_peak'
      && backend.limit_bytes === 268435456 && backend.limit_entries === 12000
      && backend.authority === 'native-owner-plus-four-frontend-roots' && backend.combined_runner_fit === 'not_claimed'
      && backend.true_peak === 'not_claimed'
      && Number.isSafeInteger(backend.observed_successful_samples) && backend.observed_successful_samples > 0
      && backend.observed_successful_samples <= 64
      && high && Object.keys(high).sort().join(',') === 'bytes,entries'
      && Number.isSafeInteger(high.bytes) && high.bytes >= 0 && high.bytes <= backend.limit_bytes
      && Number.isSafeInteger(high.entries) && high.entries > 0 && high.entries <= backend.limit_entries,
    'invalid-native-completion')
  }
  return value
}

export async function readNativeCompletion(runtime) {
  await assertBrowserRuntime(runtime)
  let value
  try {
    requireNative(readRunnerFile(runtime.path, 'isolate.claim').toString('utf8') === JSON.stringify({
      version: 1, runtime_id: runtime.owner.id, execution: 'standalone-playwright-library',
    }), 'native-isolate-claim-invalid')
    value = JSON.parse(readRunnerFile(runtime.path, 'completion.json'))
  } catch {
    throw new NativeHarnessFailure('native-completion-unavailable')
  }
  verifyCaptureSourceInputs()
  return validateNativeCompletion(value, runtime.owner.selection)
}

async function privateDirectory(path) {
  await mkdir(path, { mode: 0o700 }).catch(error => {
    if (error.code !== 'EEXIST') throw new NativeHarnessFailure('neutral-directory-failed')
  })
  const stat = await lstat(path)
  requireNative(stat.isDirectory() && !stat.isSymbolicLink() && (stat.mode & 0o077) === 0,
    'neutral-directory-unsafe')
}

export async function createNeutralRuntime(worktree = root) {
  worktree = await realpath(worktree)
  requireNative((await lstat(join(worktree, '.git'))).isFile(), 'isolated-worktree-required')
  await mkdir(join(worktree, '.e2e'), { mode: 0o700 }).catch(error => {
    if (error.code !== 'EEXIST') throw new NativeHarnessFailure('neutral-parent-failed')
  })
  requireNative(await realpath(join(worktree, '.e2e')) === join(worktree, '.e2e'), 'neutral-parent-unsafe')
  await privateDirectory(join(worktree, '.e2e/mcp-native-privacy'))
  const id = randomBytes(10).toString('hex')
  const path = join(worktree, '.e2e/mcp-native-privacy', id)
  await privateDirectory(path)
  const owner = { kind: 'mcp-native-neutral-owner', version: 1, root: worktree, id }
  await writeFile(join(path, 'owner'), JSON.stringify(owner), { mode: 0o600, flag: 'wx' })
  for (const name of ['output', 'cache', 'home', 'tmp']) await privateDirectory(join(path, name))
  return { path, owner }
}

export async function assertNeutralRuntime(runtime) {
  const { path, owner } = runtime
  requireNative(/^[a-f0-9]{20}$/.test(owner.id)
    && path === join(owner.root, '.e2e/mcp-native-privacy', owner.id)
    && await realpath(path) === path, 'neutral-runtime-owner-mismatch')
  const actual = JSON.parse(await readFile(join(path, 'owner'), 'utf8'))
  requireNative(JSON.stringify(actual) === JSON.stringify(owner), 'neutral-runtime-owner-mismatch')
}

export async function scanNeutralOutputs(runtime, canaries) {
  await assertNeutralRuntime(runtime)
  requireNative(canaries.length === 2 && /^\d{6}$/.test(canaries[0])
    && /^[A-Za-z0-9]{8}$/.test(canaries[1]), 'invalid-neutral-canaries')
  let files = 0
  let bytes = 0
  async function scan(directory) {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      requireNative(!entry.isSymbolicLink(), 'neutral-output-symlink')
      const path = join(directory, entry.name)
      if (entry.isDirectory()) { await scan(path); continue }
      requireNative(entry.isFile(), 'unknown-neutral-output')
      const name = relative(runtime.path, path)
      requireNative(!/(?:error-context|storage-?state|trace|screenshot|attachment|\.har$)|\.(?:png|jpe?g|webp|svg|zip|webm|mp4|html|md)$/i.test(name),
        'neutral-capture-artifact')
      requireNative(name === 'owner' || name === 'output/.last-run.json'
        || /^cache\/[a-zA-Z0-9_./-]+\.(?:js|map|data|json)$/.test(name), 'unknown-neutral-output')
      const stat = await lstat(path)
      bytes += stat.size
      requireNative(++files <= 20000 && bytes <= 128 * 1024 * 1024, 'neutral-output-budget')
      const content = await readFile(path)
      requireNative(!containsPrivateValue(content, canaries), 'neutral-canary-persisted')
      if (name === 'output/.last-run.json') {
        const last = JSON.parse(content)
        requireNative(Object.keys(last).sort().join(',') === 'failedTests,status'
          && last.status === 'failed' && Array.isArray(last.failedTests) && last.failedTests.length === 1
          && typeof last.failedTests[0] === 'string' && /^[a-f0-9-]{1,100}$/.test(last.failedTests[0]),
        'invalid-neutral-last-run')
      }
    }
  }
  await scan(runtime.path)
  return { files_scanned: files, bytes_scanned: bytes, forbidden_artifacts: 0, canary_matches: 0 }
}

export function validateNeutralReport(bytes) {
  let report
  try { report = JSON.parse(bytes.toString('utf8')) } catch { throw new NativeHarnessFailure('invalid-neutral-report') }
  requireNative(report?.kind === 'formy-mcp-native-private-report' && report.status === 'failed'
    && report.unexpected_output === false && report.fatal === false && Array.isArray(report.cases)
    && report.cases.length === 1, 'invalid-neutral-report')
  const item = report.cases[0]
  requireNative(item.id === guardCaseId && item.status === 'failed' && item.expected_failure === true
    && item.attachments === 0 && item.retries === 0 && item.guard_armed === true,
  'neutral-intentional-failure-missing')
  requireNative(Object.keys(report).sort().join(',') === 'cases,fatal,kind,status,unexpected_output'
    && Object.keys(item).sort().join(',') === 'attachments,expected_failure,guard_armed,id,retries,status',
  'unexpected-neutral-report-fields')
  return report
}

export async function removeNeutralRuntime(runtime) {
  await assertNeutralRuntime(runtime)
  await rm(runtime.path, { recursive: true })
  requireNative(!existsSync(runtime.path), 'neutral-cleanup-incomplete')
}

export function validateNativeReport(bytes, selection) {
  if (selection.mode === 'privacy-guard') return validateNeutralReport(bytes)
  let value
  try { value = JSON.parse(bytes.toString('utf8')) } catch { throw new NativeHarnessFailure('invalid-native-report') }
  requireNative(value && Object.keys(value).sort().join(',') === 'cases,fatal,kind,status,unexpected_output'
    && value.kind === 'formy-mcp-native-private-report' && value.status === 'passed'
    && value.fatal === false && value.unexpected_output === false && Array.isArray(value.cases)
    && JSON.stringify(value.cases.map(item => item.id)) === JSON.stringify(selection.caseIds), 'invalid-native-report')
  for (const item of value.cases) {
    requireNative(Object.keys(item).sort().join(',') === 'attachments,evidence,expected_failure,guard_armed,id,retries,status'
      && item.status === 'passed' && item.expected_failure === false && item.guard_armed === false
      && item.attachments === 0 && item.retries === 0, 'invalid-native-report')
    validateNativeCaseEvidence(item.evidence, item.id)
  }
  return value
}

export function browserRunnerEnvironment(runtime, browser, canaries = []) {
  const selection = runtime.owner.selection
  const installed = checkedCapture(readCaptureChromiumInstallation, 'native-browser-version-unqualified')
  requireNative(browser.engine === 'chromium' && browser.registry === installed.registry
    && browser.executable === installed.executable, 'native-browser-version-unqualified')
  validateNativeCaptureProfile(browser.capture_profile)
  requireNative(selection.mode === 'privacy-guard'
    ? canaries.length === 2 && /^\d{6}$/.test(canaries[0]) && /^[A-Za-z0-9]{8}$/.test(canaries[1])
    : canaries.length === 0, 'invalid-neutral-canaries')
  return Object.freeze({
    ...closedEnvironment(runtime.path),
    PLAYWRIGHT_NO_COPY_PROMPT: '1', PLAYWRIGHT_BROWSERS_PATH: browser.registry,
    PWTEST_CACHE_DIR: join(runtime.path, 'cache'), FORMY_MCP_NATIVE_INGRESS_E2E: '1',
    MCP_NATIVE_MODE: selection.mode, MCP_NATIVE_RUNTIME: runtime.path, MCP_NATIVE_OUTPUT: join(runtime.path, 'output'),
    ...(selection.mode === 'privacy-guard' ? { MCP_NATIVE_CANARIES: JSON.stringify(canaries) } : {
      MCP_NATIVE_QUALIFIED_WIRING: selection.qualifiedWiringSha,
      MCP_NATIVE_SELECTION_KIND: selection.selector.kind, MCP_NATIVE_SELECTION_VALUE: selection.selector.value,
    }),
  })
}

export async function qualifyNativeIsolateExit(runtime, result) {
  try {
    requireNative(result?.quiesced === true && result.finished === true && !result.failed
      && result.output_mode === 'owned-files' && result.stdout === null && result.stderr === null
      && result.stdout_bytes === 0 && result.stderr_bytes === 0
      && result.code === (runtime.owner.selection.mode === 'privacy-guard' ? 1 : 0), 'native-isolate-process-failed')
    assertNativeQuarantine(runtime, 'parent')
    return await readNativeCompletion(runtime)
  } catch (error) {
    const code = error instanceof NativeHarnessFailure ? error.code : 'native-isolate-not-qualified'
    runnerFailures.set(runtime.path, code)
    throw new NativeHarnessFailure(code)
  }
}

export async function runNativeBrowserSelection(selection) {
  if (selection.mode === 'privacy-guard') requireNativePrivacyExecution()
  else for (const id of selection.caseIds) requireNativeExecution(id)
  requireNative(process.versions.node.split('.')[0] === '22', 'unsupported-node-runtime')
  const browser = installedNativeChromium()
  const canaries = selection.mode === 'privacy-guard'
    ? [String(randomInt(100000, 1000000)), `G${randomBytes(4).toString('hex').slice(0, 7)}`] : []
  let runtime, processHandle, quarantine, completion, measured, failure, cleanupFailure, controllerUntil
  let removed = false
  try {
    runtime = await createBrowserRuntime(selection)
    controllerUntil = nativeRuntimeDeadline(runtime.owner.deadline, performance.now(), Date.now())
    const env = browserRunnerEnvironment(runtime, browser, canaries)
    quarantine = await openNativeQuarantine(runtime)
    assertNativeQuarantine(runtime, 'parent')
    processHandle = startObservedProcess(process.execPath,
      [join(root, 'client/test/e2e', selection.mode === 'privacy-guard'
        ? 'mcp-native-privacy-guard.spec.ts' : 'mcp-native-operations.spec.ts')], {
        cwd: root, env, timeoutMs: Math.min(nativeRunnerLimits.processMs, Math.floor(controllerUntil - performance.now())),
        maxBytes: 0, privateOutputFiles: quarantine, stopUntil: controllerUntil,
      })
    const result = await observeNativeProcessExit(processHandle.done, controllerUntil)
    await processHandle.close()
    completion = await qualifyNativeIsolateExit(runtime, result)
  } catch (error) {
    failure = error instanceof NativeHarnessFailure ? error.code : 'native-browser-run-failed'
  } finally {
    if (processHandle) {
      try { await processHandle.close() } catch { cleanupFailure = 'native-isolate-process-cleanup-failed' }
    }
    if (runtime && quarantine) {
      try {
        assertNativeQuarantine(runtime, 'parent')
      } catch { cleanupFailure ||= 'native-isolate-streams-not-qualified' }
      try { await closeNativeQuarantine(runtime) } catch { cleanupFailure ||= 'native-isolate-stream-close-failed' }
    }
    if (runtime && completion && !failure && !cleanupFailure) {
      try {
        measured = await scanBrowserOutputs(runtime)
        await removeBrowserRuntime(runtime)
        removed = true
      } catch (error) {
        cleanupFailure = error instanceof NativeHarnessFailure ? error.code : 'native-runner-cleanup-failed'
      }
    }
    if (controllerUntil !== undefined && performance.now() >= controllerUntil) cleanupFailure ||= 'native-controller-deadline'
  }
  return {
    kind: selection.mode === 'privacy-guard' ? 'formy-mcp-native-neutral-privacy' : 'formy-mcp-native-browser-batch',
    status: failure || cleanupFailure ? 'failed' : 'passed',
    ...(failure ? { failure } : {}), ...(cleanupFailure ? { cleanup_failure: cleanupFailure } : {}),
    engine: { name: browser.engine, version: browser.version, playwright: browser.playwright },
    capture_profile: browser.capture_profile,
    capture_boundary: nativeCaptureBoundary, owned_runtime_removed: removed,
    unresolved_source_gates: Object.keys(nativePrivacySourceGates).filter(name => !nativePrivacySourceGates[name]),
    ...(completion ? { cases: completion.report.cases, library_completion: completion } : {}),
    ...(measured ? { runner_final_structural_census: measured } : {}),
    native_application_executed: selection.mode === 'native-browser' ? (completion ? true : 'unqualified') : false,
    required_real_cases: nativeRequirements.length,
  }
}

export async function runNeutralPrivacyGuard() {
  return runNativeBrowserSelection(Object.freeze({ mode: 'privacy-guard' }))
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  let evidence
  try {
    evidence = await runNativeBrowserSelection(parseNativeBrowserArguments(process.argv.slice(2), process.env))
  } catch (error) {
    evidence = { kind: 'formy-mcp-native-browser-runner', status: 'failed',
      failure: error instanceof NativeHarnessFailure ? error.code : 'native-runner-failed' }
  }
  process.stdout.write(`${JSON.stringify(evidence)}\n`)
  if (evidence.status !== 'passed') process.exitCode = 1
}
