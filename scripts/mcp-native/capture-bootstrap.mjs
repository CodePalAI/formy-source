import { createHash } from 'node:crypto'
import { closeSync, constants, fstatSync, lstatSync, openSync, readFileSync, readdirSync, realpathSync } from 'node:fs'
import { cpus, homedir, release, userInfo } from 'node:os'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const manifestPath = 'scripts/mcp-native/capture-source-manifest.json'
const manifestBytes = 1916914
const manifestSha256 = 'b10cede05ead36368fcd711a8df77e99882d556d7e4c75e89e0dbf628ef1b100'
const packageContentSha256 = '6bbd37558309f77cc455130d13bce3b76b732de62b3d2cb79caa765764477225'
const profileId = 'formy-mcp-stock-capture-disabled-v1'
const digest = bytes => createHash('sha256').update(bytes).digest('hex')
const sha256 = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value) && value.length === 64

export const nativeCaptureProfile = Object.freeze({
  profile_id: profileId,
  manifest_sha256: manifestSha256,
  package_content_sha256: packageContentSha256,
})

export class NativeCaptureFailure extends Error {
  constructor(code) {
    super('Native MCP capture source check failed.')
    this.code = code
  }
}

function requireCapture(condition, code) {
  if (!condition) throw new NativeCaptureFailure(code)
}

function record(value, keys, code = 'native-capture-shape-unqualified') {
  requireCapture(value !== null && typeof value === 'object' && !Array.isArray(value)
    && [Object.prototype, null].includes(Object.getPrototypeOf(value))
    && Reflect.ownKeys(value).every(key => typeof key === 'string')
    && Object.keys(value).sort().join(',') === [...keys].sort().join(',')
    && Object.values(Object.getOwnPropertyDescriptors(value)).every(value => Object.hasOwn(value, 'value')),
  code)
}

export const protocolVersions = Object.freeze(['2026-07-28', '2025-11-25', '2025-06-18'])
export const nativeRunnerLimits = Object.freeze({
  bytes: 128 * 1024 * 1024, entries: 20000, depth: 64, processMs: 900000, cleanupMs: 90000,
})
export const nativeRequirements = Object.freeze([
  ...protocolVersions.flatMap(revision => ['json', 'csv'].map(format => ({
    id: `native-export-${revision}-${format}`, revision, format,
    profile: 'submission-export', timingMode: 'source-default',
    requirement: 'Real UI consent, fresh MFA approval, fresh worker, SDK status/result and complete native artifact.',
    gates: ['native-backend', 'browser-ingress', 'export-worker-and-discovery'],
  }))),
  ...[
    ['sdk-consent-denied', 'Real denial and actual queryless callback landing finish; no provider publication.'],
    ['approval-fresh-password-and-mfa', 'One real wrong-password refusal, input cleanup and explicit fresh password/TOTP re-entry.'],
    ['approval-wrong-native-actor', 'Independently UI-authenticated secondary actor cannot bind the primary approval.'],
    ['approval-denied', 'Actual UI denial omits password/MFA and does not commit the source.'],
    ['approval-real-decision-deadline', 'Wait for the real returned source-default minimum deadline; no clock override or late request fiction.'],
    ['approval-form-revision-stale', 'Real owner form CAS mutation after review and actual stale refusal.'],
    ['approval-row-revision-stale', 'Real owner row/form CAS mutation after review and actual stale refusal.'],
    ['approval-connection-revoked', 'Native management revokes the observed connection; pending review and old authority fail.'],
    ['approval-authority-narrowed', 'Native reduction preserves exact authority semantics and invalidates old authority/review.'],
  ].map(([id, requirement]) => ({
    id, requirement, profile: 'submission-export', timingMode: 'source-default',
    gates: ['native-backend', 'browser-ingress', 'native-error-contract',
      ...(/revision-stale$/.test(id) ? ['source-action'] : [])],
  })),
  ...[
    ['cancel-pending-export', 'Same-provider source and control; real approval commits only the zero-effect command, target cancelled total0.'],
    ['cancel-pending-export-denied', 'Real control denial leaves its pending source unchanged.'],
    ['cancel-pending-source-became-committed', 'Second genuine UI approval commits source; stale pending control refuses mode promotion; worker handles original queued export.'],
  ].map(([id, requirement]) => ({
    id, requirement, profile: 'submission-export-cancel', timingMode: 'source-default',
    gates: ['native-backend', 'browser-ingress', 'qualified-cancellation-discovery'],
  })),
  {
    id: 'approval-same-document-native-session-rotation', profile: 'submission-export', timingMode: 'short-session',
    requirement: 'Real4-minute native-session half-life and actual visibility refresh invalidate the same-document review; never7-day elapsed proof.',
    gates: ['native-backend', 'browser-ingress', 'ordinary-preboot-short-session'],
  },
].map(value => Object.freeze({ ...value, gates: Object.freeze(value.gates) })))

export const nativeCaseBatches = Object.freeze({
  exports: Object.freeze(nativeRequirements.slice(0, 6).map(value => value.id)),
  'approval-errors': Object.freeze([
    'sdk-consent-denied', 'approval-fresh-password-and-mfa', 'approval-wrong-native-actor', 'approval-denied',
  ]),
  'decision-expiry': Object.freeze(['approval-real-decision-deadline']),
  'authority-conflicts': Object.freeze([
    'approval-connection-revoked', 'approval-authority-narrowed', 'approval-row-revision-stale', 'approval-form-revision-stale',
  ]),
  'pending-cancellation': Object.freeze([
    'cancel-pending-export', 'cancel-pending-export-denied', 'cancel-pending-source-became-committed',
  ]),
  'native-session-half-life': Object.freeze(['approval-same-document-native-session-rotation']),
})

export function parseCaptureBrowserArguments(args, environment) {
  requireCapture(Array.isArray(args) && args.every(value => typeof value === 'string')
    && environment?.FORMY_MCP_NATIVE_INGRESS_E2E === '1', 'native-browser-opt-in-required')
  if (args.length === 1 && args[0] === '--privacy-guard') return Object.freeze({ mode: 'privacy-guard' })
  requireCapture(args.length === 3 && args[0] === '--native-browser', 'invalid-native-browser-selection')
  const wiring = args.filter(value => /^--qualified-wiring=[a-f0-9]{40}$/.test(value))
  const selection = args.filter(value => /^--(?:case|batch)=[a-z0-9-]+$/.test(value))
  requireCapture(wiring.length === 1 && selection.length === 1, 'invalid-native-browser-selection')
  const [kind, value] = selection[0].slice(2).split('=')
  let ids
  if (kind === 'case') {
    requireCapture(nativeRequirements.some(item => item.id === value), 'unknown-native-requirement')
    ids = [value]
  } else {
    requireCapture(Object.hasOwn(nativeCaseBatches, value), 'unknown-native-batch')
    ids = nativeCaseBatches[value]
  }
  const selected = ids.map(id => nativeRequirements.find(item => item.id === id))
  requireCapture(selected.every(Boolean) && new Set(selected.map(item => item.timingMode)).size === 1,
    'invalid-native-browser-selection')
  return Object.freeze({
    mode: 'native-browser', qualifiedWiringSha: wiring[0].slice('--qualified-wiring='.length),
    selector: Object.freeze({ kind, value }), caseIds: Object.freeze([...ids]), timingMode: selected[0].timingMode,
  })
}

export function nativeRuntimeKind(selection) {
  requireCapture(['privacy-guard', 'native-browser'].includes(selection?.mode), 'invalid-native-browser-selection')
  return selection.mode === 'privacy-guard'
    ? { directory: 'mcp-native-privacy', kind: 'mcp-native-neutral-owner' }
    : { directory: 'mcp-native-browser', kind: 'mcp-native-browser-owner' }
}

function canonicalSelection(value) {
  const code = 'invalid-native-browser-selection'
  if (value?.mode === 'privacy-guard') {
    record(value, ['mode'], code)
    return parseCaptureBrowserArguments(['--privacy-guard'], { FORMY_MCP_NATIVE_INGRESS_E2E: '1' })
  }
  record(value, ['mode', 'qualifiedWiringSha', 'selector', 'caseIds', 'timingMode'], code)
  record(value.selector, ['kind', 'value'], code)
  const selection = parseCaptureBrowserArguments(['--native-browser', `--qualified-wiring=${value.qualifiedWiringSha}`,
    `--${value.selector.kind}=${value.selector.value}`], { FORMY_MCP_NATIVE_INGRESS_E2E: '1' })
  requireCapture(JSON.stringify(value) === JSON.stringify(selection), code)
  return selection
}

function runnerFileIdentity(stat) {
  return JSON.stringify([stat.dev, stat.ino, stat.uid, stat.gid, stat.mode, stat.nlink, stat.size, stat.mtimeMs, stat.ctimeMs])
}

function readRunnerRecord(path, name) {
  requireCapture(['owner', 'isolate.claim', 'quarantine.owner', 'completion.json'].includes(name), 'native-runner-file-invalid')
  const target = join(path, name)
  const before = lstatSync(target)
  requireCapture(before.isFile() && !before.isSymbolicLink() && before.nlink === 1
    && before.uid === process.getuid() && before.size <= 32768
    && (!['owner', 'quarantine.owner'].includes(name) || (before.mode & 0o777) === 0o600),
  'native-runner-file-invalid')
  const identity = runnerFileIdentity(before)
  const same = stat => stat.isFile() && !stat.isSymbolicLink() && runnerFileIdentity(stat) === identity
  const fd = openSync(target, constants.O_RDONLY | constants.O_NOFOLLOW)
  try {
    requireCapture(same(fstatSync(fd)), 'native-runner-file-changed')
    const bytes = readFileSync(fd)
    requireCapture(bytes.length === before.size && same(fstatSync(fd)) && same(lstatSync(target)),
      'native-runner-file-changed')
    return { bytes, identity }
  } finally { closeSync(fd) }
}

export function readCaptureRunnerFile(path, name) {
  return readRunnerRecord(path, name).bytes
}

export function assertCaptureRuntime(runtime) {
  const code = 'native-runner-owner-mismatch'
  const { path, owner, ownerBytes } = runtime
  record(owner, ['deadline', 'device', 'id', 'inode', 'kind', 'root', 'selection', 'started', 'uid', 'version'], code)
  const selection = canonicalSelection(owner.selection)
  const kind = nativeRuntimeKind(selection)
  requireCapture(owner.version === 2 && owner.kind === kind.kind && owner.root === root
    && typeof owner.id === 'string' && /^[a-f0-9]{20}$/.test(owner.id)
    && path === join(root, '.e2e', kind.directory, owner.id) && realpathSync(path) === path, code)
  const info = lstatSync(path)
  requireCapture(info.isDirectory() && !info.isSymbolicLink() && info.uid === process.getuid()
    && info.dev === owner.device && info.ino === owner.inode && info.uid === owner.uid
    && (info.mode & 0o777) === 0o700 && JSON.stringify(owner) === ownerBytes
    && Number.isSafeInteger(owner.started) && Number.isSafeInteger(owner.deadline)
    && owner.deadline === owner.started + (selection.mode === 'privacy-guard' ? 90000 : nativeRunnerLimits.processMs), code)
  const receipt = readRunnerRecord(path, 'owner')
  requireCapture(receipt.bytes.toString('utf8') === ownerBytes, code)
  return receipt.identity
}

export function captureQuarantineIdentity(stat) {
  return { device: stat.dev, inode: stat.ino, uid: stat.uid, mode: stat.mode & 0o777,
    modified: stat.mtimeMs, changed: stat.ctimeMs }
}

export function assertCaptureQuarantine(runtime, stdoutFd, stderrFd) {
  const code = 'native-isolate-stream-ownership-failed'
  requireCapture(arguments.length === 3 && Number.isSafeInteger(stdoutFd) && stdoutFd >= 0
    && Number.isSafeInteger(stderrFd) && stderrFd >= 0, code)
  const receipt = readRunnerRecord(runtime.path, 'quarantine.owner')
  let owner
  try { owner = JSON.parse(receipt.bytes) } catch { throw new NativeCaptureFailure(code) }
  record(owner, ['stderr', 'stdout', 'version'], code)
  requireCapture(owner.version === 1, code)
  const seen = new Set()
  for (const [name, fd] of [['stdout', stdoutFd], ['stderr', stderrFd]]) {
    const expected = owner[name]
    record(expected, ['changed', 'device', 'inode', 'mode', 'modified', 'uid'], code)
    const pathStat = lstatSync(join(runtime.path, `tmp/isolate.${name}`))
    const fdStat = fstatSync(fd)
    for (const stat of [pathStat, fdStat]) {
      requireCapture(stat.isFile() && !stat.isSymbolicLink() && stat.nlink === 1 && stat.uid === process.getuid()
        && (stat.mode & 0o777) === 0o600
        && JSON.stringify(captureQuarantineIdentity(stat)) === JSON.stringify(expected), code)
      requireCapture(stat.size === 0, 'native-isolate-unexpected-output')
    }
    seen.add(`${fdStat.dev}:${fdStat.ino}`)
  }
  requireCapture(seen.size === 2, code)
  return JSON.stringify([receipt.identity, receipt.bytes.toString('utf8')])
}

function inputPath(path) {
  requireCapture(typeof path === 'string' && path.length > 0 && !path.includes('\\') && !path.includes('\0')
    && !isAbsolute(path) && path.split('/').every(part => part && part !== '.' && part !== '..'),
  'native-capture-path-unqualified')
  const absolute = join(root, path)
  requireCapture(absolute.startsWith(`${root}/`) && realpathSync(absolute) === absolute,
    'native-capture-topology-unqualified')
  return absolute
}

function stamp(stat) {
  return [stat.dev, stat.ino, stat.uid, stat.gid, stat.mode, stat.nlink, stat.size, stat.mtimeNs, stat.ctimeNs]
    .map(value => String(value)).join(':')
}

function pinnedFile(path, expected) {
  const absolute = inputPath(path)
  const before = lstatSync(absolute, { bigint: true })
  requireCapture(before.isFile() && before.nlink === 1n && Number(before.size) === expected.bytes
    && Number.isSafeInteger(expected.bytes) && expected.bytes >= 0 && sha256(expected.sha256),
  'native-capture-input-unqualified')
  const fd = openSync(absolute, constants.O_RDONLY | constants.O_NOFOLLOW)
  try {
    requireCapture(stamp(fstatSync(fd, { bigint: true })) === stamp(before), 'native-capture-input-changed')
    const bytes = readFileSync(fd)
    requireCapture(bytes.length === expected.bytes && digest(bytes) === expected.sha256
      && stamp(fstatSync(fd, { bigint: true })) === stamp(before)
      && stamp(lstatSync(absolute, { bigint: true })) === stamp(before), 'native-capture-input-changed')
    return bytes
  } finally { closeSync(fd) }
}

function packageDigest(packages) {
  const records = packages.map(({ root, name, version, content_sha256 }) => ({ root, name, version, content_sha256 }))
    .sort((left, right) => left.root < right.root ? -1 : left.root > right.root ? 1 : 0)
  return digest(`formy-mcp-package-content-v1\n${JSON.stringify(records)}`)
}

export function validateNativeCaptureProfile(value) {
  record(value, ['profile_id', 'manifest_sha256', 'package_content_sha256'])
  requireCapture(sha256(manifestSha256) && sha256(packageContentSha256)
    && value.profile_id === profileId && value.manifest_sha256 === manifestSha256
    && value.package_content_sha256 === packageContentSha256, 'native-capture-profile-unqualified')
  return value
}

export function validateCaptureManifestBytes(bytes) {
  requireCapture(Buffer.isBuffer(bytes) && bytes.length === manifestBytes && sha256(manifestSha256)
    && digest(bytes) === manifestSha256, 'native-capture-manifest-unqualified')
  const manifest = JSON.parse(bytes.toString('utf8'))
  record(manifest, ['schema_version', 'profile_id', 'bootstrap', 'entrypoints', 'modules', 'data', 'packages',
    'resolutions', 'absent_package_scopes', 'package_content_sha256', 'resolver'])
  requireCapture(manifest.schema_version === 1 && manifest.profile_id === profileId
    && manifest.bootstrap === 'scripts/mcp-native/capture-bootstrap.mjs'
    && Array.isArray(manifest.modules) && manifest.modules.length === 29
    && Array.isArray(manifest.data) && Array.isArray(manifest.packages) && manifest.packages.length > 0
    && Array.isArray(manifest.resolutions) && Array.isArray(manifest.absent_package_scopes)
    && manifest.package_content_sha256 === packageContentSha256
    && packageDigest(manifest.packages) === packageContentSha256, 'native-capture-manifest-unqualified')
  return manifest
}

function readManifest() {
  requireCapture(sha256(manifestSha256) && sha256(packageContentSha256) && manifestBytes > 0,
    'native-capture-manifest-unqualified')
  return validateCaptureManifestBytes(pinnedFile(manifestPath, { bytes: manifestBytes, sha256: manifestSha256 }))
}

function verifyPackage(value) {
  record(value, ['root', 'name', 'version', 'content_sha256', 'nodes'])
  requireCapture(Array.isArray(value.nodes) && value.nodes.length > 0
    && sha256(value.content_sha256) && digest(JSON.stringify(value.nodes)) === value.content_sha256,
  'native-capture-package-unqualified')
  const packagePath = inputPath(value.root)
  const byPath = new Map(value.nodes.map(node => [node.path, node]))
  requireCapture(byPath.size === value.nodes.length && byPath.get('.')?.kind === 'directory',
    'native-capture-package-unqualified')
  let count = 0
  const visit = name => {
    const node = byPath.get(name)
    requireCapture(node && ++count <= value.nodes.length, 'native-capture-namespace-changed')
    const path = name === '.' ? packagePath : inputPath(`${value.root}/${name}`)
    const before = lstatSync(path, { bigint: true })
    if (node.kind === 'file') {
      record(node, ['path', 'kind', 'bytes', 'sha256'])
      pinnedFile(`${value.root}/${name}`, node)
    } else {
      record(node, ['path', 'kind'])
      requireCapture(node.kind === 'directory' && before.isDirectory(), 'native-capture-topology-unqualified')
      const prefix = name === '.' ? '' : `${name}/`
      const expected = value.nodes.filter(item => item.path !== '.'
        && item.path.startsWith(prefix) && !item.path.slice(prefix.length).includes('/'))
        .map(item => item.path.slice(prefix.length)).sort()
      const children = readdirSync(path).sort()
      requireCapture(JSON.stringify(children) === JSON.stringify(expected), 'native-capture-namespace-changed')
      for (const child of children) visit(prefix + child)
    }
    requireCapture(stamp(lstatSync(path, { bigint: true })) === stamp(before), 'native-capture-input-changed')
  }
  visit('.')
  requireCapture(count === value.nodes.length, 'native-capture-package-unqualified')
  const metadata = JSON.parse(pinnedFile(`${value.root}/package.json`, byPath.get('package.json')).toString('utf8'))
  requireCapture(metadata.name === value.name && metadata.version === value.version, 'native-capture-package-unqualified')
}

function existingDirectory(path) {
  try {
    const stat = lstatSync(path)
    requireCapture(stat.isDirectory() && !stat.isSymbolicLink() && realpathSync(path) === path,
      'native-capture-topology-unqualified')
    return true
  } catch (error) {
    if (error.code === 'ENOENT') return false
    throw error
  }
}

function verifyResolution(value, packages) {
  record(value, ['from', 'specifier', 'package_root', 'target', 'kind'])
  requireCapture(['import', 'require', 'self-import', 'dependency'].includes(value.kind)
    && typeof value.specifier === 'string' && value.specifier.length > 0,
  'native-capture-resolution-unqualified')
  const name = value.specifier.startsWith('@') ? value.specifier.split('/').slice(0, 2).join('/')
    : value.specifier.split('/')[0]
  const selected = packages.find(item => item.root === value.package_root && item.name === name)
  requireCapture(selected, 'native-capture-resolution-unqualified')
  if (value.kind === 'self-import') {
    requireCapture(value.from.startsWith(`${selected.root}/`), 'native-capture-resolution-unqualified')
  } else {
    let directory = dirname(inputPath(value.from)), actual
    for (;;) {
      const modules = join(directory, 'node_modules')
      if (existingDirectory(modules)) {
        const candidate = join(modules, name)
        if (existingDirectory(candidate)) { actual = relative(root, candidate); break }
      }
      if (directory === root) break
      directory = dirname(directory)
      requireCapture(directory === root || directory.startsWith(`${root}/`), 'native-capture-resolution-unqualified')
    }
    requireCapture(actual === value.package_root, 'native-capture-resolution-changed')
  }
  if (value.target !== null) {
    requireCapture(typeof value.target === 'string' && selected.nodes.some(node => node.path === value.target
      && node.kind === 'file'), 'native-capture-resolution-unqualified')
  }
}

export function verifyCaptureSourceInputs() {
  requireCapture(arguments.length === 0, 'native-capture-input-unqualified')
  const manifest = readManifest()
  for (const path of manifest.absent_package_scopes) {
    requireCapture(typeof path === 'string' && /(?:^|\/)package\.json$/.test(path)
      && !isAbsolute(path) && !path.includes('\\') && path.split('/').every(part => part && part !== '.' && part !== '..'),
    'native-capture-path-unqualified')
    try {
      lstatSync(join(root, path))
      requireCapture(false, 'native-capture-scope-changed')
    } catch (error) {
      if (error.code !== 'ENOENT') throw error
    }
  }
  const paths = new Set()
  for (const value of [...manifest.modules, ...manifest.data]) {
    record(value, Object.hasOwn(value, 'imports') ? ['path', 'bytes', 'sha256', 'imports'] : ['path', 'bytes', 'sha256'])
    requireCapture(!paths.has(value.path) && value.path !== manifest.bootstrap && value.path !== manifestPath,
      'native-capture-source-unqualified')
    paths.add(value.path)
    pinnedFile(value.path, value)
  }
  const roots = manifest.packages.map(value => value.root)
  requireCapture(new Set(roots).size === roots.length, 'native-capture-package-unqualified')
  for (const value of manifest.packages) verifyPackage(value)
  for (const value of manifest.resolutions) verifyResolution(value, manifest.packages)
  for (const module of manifest.modules) {
    requireCapture(Array.isArray(module.imports), 'native-capture-import-unqualified')
    for (const edge of module.imports) {
      record(edge, ['specifier', 'kind', 'target'])
      requireCapture(typeof edge.specifier === 'string', 'native-capture-import-unqualified')
      if (['builtin', 'deferred-builtin'].includes(edge.kind)) {
        requireCapture(edge.specifier.startsWith('node:') && edge.target === null, 'native-capture-import-unqualified')
      } else if (['local', 'deferred-local'].includes(edge.kind)) {
        requireCapture(paths.has(edge.target) || edge.target === manifest.bootstrap, 'native-capture-import-unqualified')
      } else {
        requireCapture(['package', 'deferred-package', 'type-only'].includes(edge.kind)
          && manifest.resolutions.some(value => value.specifier === edge.specifier
            && (value.from === module.path || (edge.kind === 'deferred-package' && value.from === 'client/package.json'))
            && join(value.package_root, value.target) === edge.target), 'native-capture-import-unqualified')
      }
    }
  }
  return nativeCaptureProfile
}

export function nativeChromiumRelativeExecutable(platform, darwinRelease, models) {
  requireCapture(arguments.length === 3 && platform === 'darwin'
    && typeof darwinRelease === 'string' && /^\d+\.\d+\.\d+$/.test(darwinRelease)
    && Number(darwinRelease.split('.')[0]) >= 20 && Array.isArray(models)
    && models.length > 0 && models.every(value => typeof value === 'string')
    && models.some(value => value.includes('Apple')), 'native-capture-platform-unqualified')
  return 'chromium-1208/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing'
}

function nativeAccountHome() {
  const home = userInfo().homedir
  requireCapture(isAbsolute(home) && realpathSync(home) === home, 'native-capture-home-unqualified')
  return home
}

function requireNoBrowserAliases() {
  for (const key of ['PLAYWRIGHT_HOST_PLATFORM_OVERRIDE', 'npm_config_playwright_host_platform_override',
    'npm_package_config_playwright_host_platform_override', 'npm_config_playwright_browsers_path',
    'npm_package_config_playwright_browsers_path']) {
    requireCapture(!Object.hasOwn(process.env, key), 'native-capture-environment-unqualified')
  }
}

function readPinnedChromiumInstallation() {
  const manifest = readManifest()
  const resolver = manifest.resolver
  record(resolver, ['platform', 'engine', 'playwright', 'revision', 'version', 'relative_executable', 'source_pins'])
  requireCapture(resolver.platform === 'mac-arm64' && resolver.engine === 'chromium'
    && resolver.playwright === '1.58.2' && resolver.revision === '1208'
    && resolver.version === '145.0.7632.6', 'native-capture-resolver-unqualified')
  let browsers
  for (const value of resolver.source_pins) {
    const bytes = pinnedFile(value.path, value)
    if (value.path === 'client/node_modules/playwright-core/browsers.json') browsers = JSON.parse(bytes.toString('utf8'))
  }
  requireCapture(browsers && Array.isArray(browsers.browsers), 'native-capture-resolver-unqualified')
  const chromium = browsers.browsers.filter(value => value.name === 'chromium')
  requireCapture(chromium.length === 1 && chromium[0].revision === resolver.revision
    && chromium[0].browserVersion === resolver.version && chromium[0].revisionOverrides === undefined,
  'native-capture-resolver-unqualified')
  const target = nativeChromiumRelativeExecutable(process.platform, release(), cpus().map(value => value.model))
  requireCapture(target === resolver.relative_executable, 'native-capture-resolver-unqualified')
  const registry = join(nativeAccountHome(), 'Library/Caches/ms-playwright')
  const executable = join(registry, target)
  const stat = lstatSync(executable)
  requireCapture(stat.isFile() && !stat.isSymbolicLink() && realpathSync(executable) === executable,
    'native-capture-executable-unavailable')
  return Object.freeze({
    engine: resolver.engine, playwright: resolver.playwright, revision: resolver.revision,
    version: resolver.version, executable, registry, capture_profile: nativeCaptureProfile,
  })
}

export function readCaptureChromiumInstallation() {
  requireCapture(arguments.length === 0, 'native-capture-input-unqualified')
  requireNoBrowserAliases()
  requireCapture(homedir() === nativeAccountHome() && !Object.hasOwn(process.env, 'PLAYWRIGHT_BROWSERS_PATH'),
    'native-capture-environment-unqualified')
  return readPinnedChromiumInstallation()
}

let privateAdmission
let privateAdmissionFailed = false

function requirePrivateEntryProcess(mode) {
  requireCapture(['privacy-guard', 'native-browser'].includes(mode)
    && process.versions.node === '22.23.2' && process.execArgv.length === 0 && process.argv.length === 2
    && process.send === undefined && process.channel === undefined, 'native-capture-entry-unqualified')
  const entry = mode === 'privacy-guard' ? 'mcp-native-privacy-guard.spec.ts' : 'mcp-native-operations.spec.ts'
  requireCapture(resolve(process.argv[1]) === join(root, 'client/test/e2e', entry), 'native-capture-entry-unqualified')
}

function readPrivateOwnedRuntime(mode) {
  requireCapture(process.env.MCP_NATIVE_MODE === mode && process.env.PLAYWRIGHT_NO_COPY_PROMPT === '1',
    'invalid-native-runner-environment')
  const args = mode === 'privacy-guard' ? ['--privacy-guard'] : [
    '--native-browser', `--qualified-wiring=${process.env.MCP_NATIVE_QUALIFIED_WIRING}`,
    `--${process.env.MCP_NATIVE_SELECTION_KIND}=${process.env.MCP_NATIVE_SELECTION_VALUE}`,
  ]
  const selection = parseCaptureBrowserArguments(args, process.env)
  const path = process.env.MCP_NATIVE_RUNTIME
  const prefix = join(root, '.e2e', nativeRuntimeKind(selection).directory)
  requireCapture(typeof path === 'string' && path.startsWith(`${prefix}/`)
    && /^[a-f0-9]{20}$/.test(path.slice(prefix.length + 1)) && realpathSync(path) === path,
  'native-runner-owner-mismatch')
  const ownerBytes = readCaptureRunnerFile(path, 'owner').toString('utf8')
  let owner
  try { owner = JSON.parse(ownerBytes) } catch { throw new NativeCaptureFailure('native-runner-owner-mismatch') }
  requireCapture(owner && JSON.stringify(owner.selection) === JSON.stringify(selection), 'native-runner-owner-mismatch')
  return Object.freeze({ path, owner: Object.freeze({ ...owner, selection }), ownerBytes, selection })
}

function requirePrivateLifetime(runtime) {
  const now = Date.now()
  requireCapture(runtime.owner.started <= now && runtime.owner.deadline > now, 'native-runner-owner-mismatch')
}

function requireUnclaimedRuntime(runtime) {
  try {
    lstatSync(join(runtime.path, 'isolate.claim'))
  } catch (error) {
    if (error.code === 'ENOENT') return
    throw error
  }
  throw new NativeCaptureFailure('native-isolate-already-claimed')
}

function requirePrivateEnvironment(runtime) {
  requireNoBrowserAliases()
  const mode = runtime.selection.mode
  const expected = {
    PATH: `${dirname(process.execPath)}:/usr/bin:/bin:/usr/sbin:/sbin`,
    HOME: join(runtime.path, 'home'), TMPDIR: join(runtime.path, 'tmp'), LANG: 'en_US.UTF-8', TZ: 'UTC', CI: '1',
    PLAYWRIGHT_NO_COPY_PROMPT: '1', PLAYWRIGHT_BROWSERS_PATH: runtime.browser.registry,
    PWTEST_CACHE_DIR: join(runtime.path, 'cache'), FORMY_MCP_NATIVE_INGRESS_E2E: '1',
    MCP_NATIVE_MODE: mode, MCP_NATIVE_RUNTIME: runtime.path, MCP_NATIVE_OUTPUT: join(runtime.path, 'output'),
  }
  const modeKeys = mode === 'privacy-guard' ? ['MCP_NATIVE_CANARIES']
    : ['MCP_NATIVE_QUALIFIED_WIRING', 'MCP_NATIVE_SELECTION_KIND', 'MCP_NATIVE_SELECTION_VALUE']
  requireCapture(Object.keys(process.env).sort().join(',') === [...Object.keys(expected), ...modeKeys].sort().join(',')
    && Object.entries(expected).every(([key, value]) => process.env[key] === value),
  'native-capture-environment-unqualified')
  if (mode === 'privacy-guard') {
    const canaries = JSON.parse(process.env.MCP_NATIVE_CANARIES)
    requireCapture(Array.isArray(canaries) && canaries.length === 2 && /^\d{6}$/.test(canaries[0])
      && /^[A-Za-z0-9]{8}$/.test(canaries[1]) && canaries.every(value => typeof value === 'string')
      && JSON.stringify(canaries) === process.env.MCP_NATIVE_CANARIES, 'native-capture-entry-unqualified')
  } else {
    requireCapture(process.env.MCP_NATIVE_QUALIFIED_WIRING === runtime.selection.qualifiedWiringSha
      && process.env.MCP_NATIVE_SELECTION_KIND === runtime.selection.selector.kind
      && process.env.MCP_NATIVE_SELECTION_VALUE === runtime.selection.selector.value, 'native-capture-entry-unqualified')
  }
}

function environmentIdentity() {
  return JSON.stringify(Object.keys(process.env).sort().map(key => [key, process.env[key]]))
}

function recheckPrivateAdmission(admission, beforeImport) {
  const { runtime } = admission
  requirePrivateEntryProcess(runtime.selection.mode)
  requireCapture(assertCaptureRuntime(runtime) === admission.ownerIdentity, 'native-runner-owner-mismatch')
  requireCapture(assertCaptureQuarantine(runtime, 1, 2) === admission.quarantineIdentity,
    'native-isolate-stream-ownership-failed')
  if (beforeImport) requireUnclaimedRuntime(runtime)
  requirePrivateEnvironment(runtime)
  requireCapture(environmentIdentity() === admission.environmentIdentity, 'native-capture-environment-unqualified')
  requirePrivateLifetime(runtime)
}

function refusePrivateAdmission(error) {
  privateAdmissionFailed = true
  throw error instanceof NativeCaptureFailure ? error : new NativeCaptureFailure('native-capture-entry-unqualified')
}

export function verifyPrivateCaptureEntry(mode) {
  try {
    requireCapture(arguments.length === 1 && !privateAdmissionFailed, 'native-capture-entry-unqualified')
    requirePrivateEntryProcess(mode)
    if (privateAdmission) {
      requireCapture(privateAdmission.runtime.selection.mode === mode, 'native-capture-entry-unqualified')
      recheckPrivateAdmission(privateAdmission, true)
      return nativeCaptureProfile
    }
    const owned = readPrivateOwnedRuntime(mode)
    const ownerIdentity = assertCaptureRuntime(owned)
    requirePrivateLifetime(owned)
    const quarantineIdentity = assertCaptureQuarantine(owned, 1, 2)
    requireUnclaimedRuntime(owned)
    const runtime = Object.freeze({ ...owned, browser: readPinnedChromiumInstallation() })
    requirePrivateEnvironment(runtime)
    const admission = Object.freeze({ runtime, ownerIdentity, quarantineIdentity, environmentIdentity: environmentIdentity() })
    verifyCaptureSourceInputs()
    recheckPrivateAdmission(admission, true)
    privateAdmission = admission
    return nativeCaptureProfile
  } catch (error) { return refusePrivateAdmission(error) }
}

export function readVerifiedPrivateCaptureRuntime() {
  try {
    requireCapture(arguments.length === 0 && privateAdmission && !privateAdmissionFailed, 'native-capture-entry-unqualified')
    recheckPrivateAdmission(privateAdmission, false)
    return privateAdmission.runtime
  } catch (error) { return refusePrivateAdmission(error) }
}
