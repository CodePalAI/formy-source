import { execFile, spawn } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { constants, fstatSync } from 'node:fs'
import { lstat, mkdir, open, readFile, readdir, readlink, realpath, rename, rm, symlink, unlink, writeFile } from 'node:fs/promises'
import https from 'node:https'
import net from 'node:net'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { assertRuntime, reservePort } from '../mcp-live/support.mjs'
import { MCP_HANDOFF_SCRIPT } from '../../client/lib/mcp/handoff.js'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const outputNames = ['client/.nuxt', 'client/.output', 'client/data/seo/lastmod.generated.json', 'client/dist']
const sleep = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds))
const digest = bytes => createHash('sha256').update(bytes).digest('hex')
const outputLimits = Object.freeze({ bytes: 2 * 1024 * 1024 * 1024, entries: 100000, depth: 64 })
const combinedOutputLimits = Object.freeze({ bytes: 256 * 1024 * 1024, entries: 12000 })
const outputLeases = new Map()
const frontendStarts = new WeakMap()
const registeredPrivateSets = new Set()
let outputRevision = 0
let outputTransitioning = false
let outputFailure

export class NativeHarnessFailure extends Error {
  constructor(code) {
    super('Native MCP harness failed.')
    this.code = /^[a-z][a-z0-9-]{2,79}$/.test(code) ? code : 'unclassified-failure'
  }
}

export function requireNative(condition, code) {
  if (!condition) throw new NativeHarnessFailure(code)
}

export function secretVariants(value) {
  requireNative(typeof value === 'string' && value.length > 0 && Buffer.byteLength(value) <= 16384,
    'invalid-private-comparison')
  const values = [value]
  // The maintained consumer also registers canonical JSON-string comparisons.
  if (value.startsWith('"') && value.endsWith('"')) {
    try {
      const decoded = JSON.parse(value)
      if (typeof decoded === 'string' && decoded.length && JSON.stringify(decoded) === value) values.push(decoded)
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw new NativeHarnessFailure('invalid-private-comparison')
    }
  }
  return [...new Set(values.flatMap(text => {
    const percent = [...Buffer.from(text)].map(byte => `%${byte.toString(16).padStart(2, '0')}`).join('')
    const unicode = text.split('').map(character => `\\u${character.charCodeAt(0).toString(16).padStart(4, '0')}`).join('')
    return [text, JSON.stringify(text).slice(1, -1), encodeURIComponent(text),
      percent, percent.toUpperCase(), unicode, unicode.toUpperCase().replaceAll('\\U', '\\u')]
  }))]
}

export function containsPrivateValue(value, privateValues) {
  const bytes = Buffer.isBuffer(value) ? value : Buffer.from(value)
  const comparisons = registeredPrivateValues(privateValues)
  return [...comparisons].some(secret => secretVariants(secret).some(variant => bytes.includes(Buffer.from(variant))))
}

export function getFrontendOutputRevision() {
  requireNative(arguments.length === 0, 'invalid-frontend-inventory-input')
  return Object.freeze({ revision: outputRevision, transitioning: outputTransitioning })
}

async function outputTransition(action) {
  requireNative(!outputTransitioning && Number.isSafeInteger(outputRevision + 2), 'frontend-output-transition')
  outputTransitioning = true
  outputRevision++
  try { return await action() } finally { outputRevision++; outputTransitioning = false }
}

function stableOutputRevision(revision) {
  requireNative(!outputTransitioning && outputRevision === revision, 'frontend-output-transition')
}

function outputBudget(entries, bytes, depth) {
  requireNative(Number.isSafeInteger(entries) && entries >= 0 && entries <= outputLimits.entries
    && Number.isSafeInteger(bytes) && bytes >= 0 && bytes <= outputLimits.bytes
    && Number.isSafeInteger(depth) && depth >= 0 && depth <= outputLimits.depth, 'frontend-backup-budget')
}

function combinedOutputBudget(entries, bytes) {
  requireNative(Number.isSafeInteger(entries) && entries >= 0 && entries <= combinedOutputLimits.entries
    && Number.isSafeInteger(bytes) && bytes >= 0 && bytes <= combinedOutputLimits.bytes, 'frontend-output-budget')
}

function ownedUid() {
  const uid = process.getuid?.()
  requireNative(Number.isSafeInteger(uid) && uid >= 0, 'frontend-owner-unobservable')
  return uid
}

function filesystemIdentity(stat) {
  requireNative([stat.dev, stat.ino, stat.uid].every(value => Number.isSafeInteger(value) && value >= 0)
    && stat.uid === ownedUid(), 'frontend-filesystem-owner-invalid')
  return { device: stat.dev, inode: stat.ino, uid: stat.uid }
}

function defaultDistTargets(worktree) {
  return ['.output/public', join(worktree, 'client/.output/public')]
}

function unchangedOutputFile(before, after) {
  return sameFile(before, after) && after.isFile() && after.nlink === 1 && after.uid === before.uid
    && after.size === before.size && after.mtimeMs === before.mtimeMs && after.ctimeMs === before.ctimeMs
}

async function readOutputFile(path, before, onChunk, owner) {
  requireNative(before.isFile() && before.nlink === 1 && !before.isSymbolicLink(), 'unsafe-frontend-output')
  filesystemIdentity(before)
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW)
  try {
    requireNative(unchangedOutputFile(before, await file.stat()), 'frontend-output-file-changed')
    const buffer = Buffer.alloc(65536)
    let total = 0
    for (;;) {
      assertFrontendStarting(owner)
      const { bytesRead } = await file.read(buffer, 0, buffer.length, null)
      if (!bytesRead) break
      total += bytesRead
      requireNative(total <= before.size, 'frontend-output-file-changed')
      onChunk(buffer.subarray(0, bytesRead))
    }
    requireNative(total === before.size && unchangedOutputFile(before, await file.stat())
      && unchangedOutputFile(before, await lstat(path)), 'frontend-output-file-changed')
  } finally { await file.close() }
}

async function aliasWitness(path, relativePath, targets, expected) {
  const revision = outputRevision
  stableOutputRevision(revision)
  const before = await lstat(path)
  stableOutputRevision(revision)
  requireNative(before.isSymbolicLink() && before.nlink === 1
    && (!expected || sameFile(expected, before)), 'frontend-alias-replaced')
  const target = await readlink(path)
  const after = await lstat(path)
  stableOutputRevision(revision)
  const bytes = Buffer.byteLength(target)
  requireNative(targets.includes(target) && sameFile(before, after) && after.isSymbolicLink()
    && after.nlink === 1 && after.uid === before.uid && before.size === bytes && after.size === bytes,
  'frontend-alias-replaced')
  return Object.freeze({ path: relativePath, ...filesystemIdentity(after), nlink: 1, target, bytes })
}

async function generatedParentWitness(owner) {
  if (!owner?.generatedParent) return null
  const revision = outputRevision
  stableOutputRevision(revision)
  const { path, stat } = owner.generatedParent
  const actual = await lstat(path)
  stableOutputRevision(revision)
  requireNative(actual.isDirectory() && !actual.isSymbolicLink() && sameFile(stat, actual)
    && actual.uid === stat.uid && (actual.mode & 0o777) === 0o700
    && await realpath(path) === path, 'frontend-generated-parent-replaced')
  const after = await lstat(path)
  stableOutputRevision(revision)
  requireNative(sameFile(actual, after) && after.uid === actual.uid && (after.mode & 0o777) === 0o700,
    'frontend-generated-parent-replaced')
  return Object.freeze({ path: 'frontend-generated', ...filesystemIdentity(actual), mode: 448 })
}

async function inspectOutputRoots(worktree, needles = []) {
  const revision = outputRevision
  stableOutputRevision(revision)
  const lease = outputLeases.get(worktree)
  if (lease) await lease.assertOwned()
  const outputs = []
  let totalEntries = 0
  let totalBytes = 0
  let distAlias = null
  const overlap = Math.max(0, ...needles.map(value => value.length - 1))
  for (const [index, name] of outputNames.entries()) {
    const target = join(worktree, name)
    requireNative(await realpath(dirname(target)) === dirname(target), 'frontend-output-parent-symlink')
    const first = await optionalStat(target)
    stableOutputRevision(revision)
    const alias = index === 3
    if (alias && first) {
      const owned = lease?.ownsDist() === true
      distAlias = Object.freeze({
        ...await aliasWitness(target, 'client/dist', owned ? [lease.distTarget] : defaultDistTargets(worktree)),
        owned,
      })
    } else requireNative(!first || (!first.isSymbolicLink()
      && (index < 2 ? first.isDirectory() : first.isFile() && first.nlink === 1)), 'unsafe-frontend-output')
    let entries = 0
    let bytes = 0
    async function visit(path, depth) {
      const relativeName = Buffer.from(path.slice(worktree.length + 1))
      requireNative(!needles.some(needle => relativeName.includes(needle)), 'frontend-private-output')
      const stat = await lstat(path)
      entries++
      if (stat.isFile()) bytes += stat.size
      outputBudget(entries, bytes, depth)
      totalEntries++
      if (stat.isFile()) totalBytes += stat.size
      combinedOutputBudget(totalEntries, totalBytes)
      stableOutputRevision(revision)
      requireNative(!stat.isSymbolicLink() && (stat.isDirectory() || stat.isFile()), 'unsafe-frontend-output')
      requireNative(!stat.isFile() || stat.nlink === 1, 'unsafe-frontend-output')
      filesystemIdentity(stat)
      if (stat.isDirectory()) {
        for (const name of (await readdir(path)).sort()) await visit(join(path, name), depth + 1)
      } else if (needles.length) {
        let tail = Buffer.alloc(0)
        await readOutputFile(path, stat, chunk => {
          const current = Buffer.concat([tail, chunk])
          requireNative(!needles.some(needle => current.includes(needle)), 'frontend-private-output')
          tail = overlap ? current.subarray(Math.max(0, current.length - overlap)) : Buffer.alloc(0)
        })
      }
    }
    if (distAlias && alias) {
      requireNative(!needles.some(needle => Buffer.from(distAlias.target).includes(needle)), 'frontend-private-output')
      entries = 1
      bytes = distAlias.bytes
      combinedOutputBudget(++totalEntries, totalBytes += bytes)
    } else if (first) await visit(target, 0)
    outputs.push(Object.freeze({ path: name, present: first !== null, entries, bytes }))
  }
  if (lease) await lease.assertOwned()
  const runtime = lease ? await lease.runtimeWitness() : null
  stableOutputRevision(revision)
  return Object.freeze({
    schema_version: 2, revision, transitioning: false, entries: totalEntries, bytes: totalBytes,
    outputs: Object.freeze(outputs), dist_alias: distAlias, runtime,
  })
}

async function inspectGeneratedOutputs(owner, needles) {
  if (!owner?.generatedParent) return { entries: 0, bytes: 0 }
  await generatedParentWitness(owner)
  let entries = 0
  let bytes = 0
  const overlap = Math.max(0, ...needles.map(value => value.length - 1))
  async function visit(path, depth) {
    const stat = await lstat(path)
    requireNative(!stat.isSymbolicLink() && (stat.isDirectory() || (stat.isFile() && stat.nlink === 1)),
      'unsafe-frontend-generated-output')
    filesystemIdentity(stat)
    entries++
    if (stat.isFile()) bytes += stat.size
    outputBudget(entries, bytes, depth)
    combinedOutputBudget(entries, bytes)
    requireNative(!needles.some(value => Buffer.from(path.slice(owner.runtimePath.length + 1)).includes(value)),
      'frontend-private-output')
    if (stat.isDirectory()) {
      for (const name of (await readdir(path)).sort()) await visit(join(path, name), depth + 1)
    } else if (needles.length) {
      let tail = Buffer.alloc(0)
      await readOutputFile(path, stat, chunk => {
        const current = Buffer.concat([tail, chunk])
        requireNative(!needles.some(value => current.includes(value)), 'frontend-private-output')
        tail = overlap ? current.subarray(Math.max(0, current.length - overlap)) : Buffer.alloc(0)
      })
    }
  }
  await visit(owner.generatedParent.path, 0)
  await generatedParentWitness(owner)
  return { entries, bytes }
}

async function checkedOutputInspection(worktree, needles = []) {
  requireNative(!outputFailure, outputFailure || 'frontend-output-inspection-failed')
  const revision = outputRevision
  try { return await inspectOutputRoots(worktree, needles) } catch (error) {
    if (error instanceof NativeHarnessFailure && error.code === 'frontend-output-transition') throw error
    if (error?.code === 'ENOENT' && (outputTransitioning || revision !== outputRevision)) {
      throw new NativeHarnessFailure('frontend-output-transition')
    }
    outputFailure = error instanceof NativeHarnessFailure ? error.code : 'frontend-output-inspection-failed'
    throw new NativeHarnessFailure(outputFailure)
  }
}

export function inspectFrontendOutputs() {
  requireNative(arguments.length === 0, 'invalid-frontend-inventory-input')
  return checkedOutputInspection(root)
}

function registeredPrivateValues(additional) {
  requireNative(registeredPrivateSets.size <= 32, 'frontend-private-comparison-budget')
  requireNative(additional === undefined || (additional instanceof Set && Object.getPrototypeOf(additional) === Set.prototype)
    || (Array.isArray(additional) && Object.getPrototypeOf(additional) === Array.prototype),
  'invalid-frontend-private-values')
  const values = new Set()
  let bytes = 0
  const sources = [...registeredPrivateSets, ...(additional === undefined ? [] : [additional])]
  for (const source of sources) {
    for (const value of source) {
      secretVariants(value)
      if (!values.has(value)) { values.add(value); bytes += Buffer.byteLength(value) }
      requireNative(values.size <= 4096 && bytes <= 1024 * 1024, 'frontend-private-comparison-budget')
    }
  }
  return values
}

export async function scanFrontendOutputs(privateValues) {
  requireNative(arguments.length === 1 && privateValues instanceof Set
    && Object.getPrototypeOf(privateValues) === Set.prototype, 'invalid-frontend-private-values')
  registeredPrivateSets.add(privateValues)
  let values
  try {
    requireNative(registeredPrivateSets.size <= 32, 'frontend-private-comparison-budget')
    values = registeredPrivateValues()
  } catch (error) {
    outputFailure = error instanceof NativeHarnessFailure ? error.code : 'frontend-private-comparison-budget'
    throw new NativeHarnessFailure(outputFailure)
  }
  const needles = [...values].flatMap(value => secretVariants(value).map(variant => Buffer.from(variant)))
  const inventory = await checkedOutputInspection(root, needles)
  try {
    const generated = await inspectGeneratedOutputs(outputLeases.get(root)?.owner, needles)
    combinedOutputBudget(inventory.entries + generated.entries, inventory.bytes + generated.bytes)
    stableOutputRevision(inventory.revision)
  } catch (error) {
    if (error instanceof NativeHarnessFailure && error.code === 'frontend-output-transition') throw error
    if (error?.code === 'ENOENT' && (outputTransitioning || inventory.revision !== outputRevision)) {
      throw new NativeHarnessFailure('frontend-output-transition')
    }
    outputFailure = error instanceof NativeHarnessFailure ? error.code : 'frontend-private-inspection-failed'
    throw new NativeHarnessFailure(outputFailure)
  }
  return Object.freeze({ ...inventory, private_matches: 0 })
}

export function closedEnvironment(runtimePath) {
  return {
    PATH: `${dirname(process.execPath)}:/usr/bin:/bin:/usr/sbin:/sbin`,
    HOME: join(runtimePath, 'home'), TMPDIR: join(runtimePath, 'tmp'),
    LANG: 'en_US.UTF-8', TZ: 'UTC', CI: '1',
  }
}

export function frontendBuildEnvironment({ origin, runtimePath }) {
  let url
  try { url = new URL(origin) } catch { throw new NativeHarnessFailure('invalid-frontend-origin') }
  requireNative(url.origin === origin && url.protocol === 'https:' && url.hostname === 'localhost'
    && !url.username && !url.password, 'invalid-frontend-origin')
  return {
    ...closedEnvironment(runtimePath),
    NODE_ENV: 'production', NUXT_TELEMETRY_DISABLED: '1',
    NPM_CONFIG_UPDATE_NOTIFIER: 'false', NPM_CONFIG_AUDIT: 'false', NPM_CONFIG_FUND: 'false',
    NPM_CONFIG_CACHE: join(runtimePath, 'frontend', 'npm'),
    NUXT_PUBLIC_ENV: 'local', NUXT_PUBLIC_CODEX_AUTO_LOGIN: 'false',
    NUXT_PUBLIC_MCP_ENABLED: 'true', NUXT_PUBLIC_MCP_APPROVALS_ENABLED: 'true',
    NUXT_PUBLIC_MCP_ISSUER: origin, NUXT_PUBLIC_MCP_RESOURCE: `${origin}/mcp`,
    NUXT_PUBLIC_APP_URL: origin, NUXT_PUBLIC_API_BASE: `${origin}/api`,
    NUXT_PRIVATE_API_BASE: `${origin}/api`,
  }
}

async function optionalStat(path) {
  return lstat(path).catch(error => {
    if (error.code === 'ENOENT') return null
    throw new NativeHarnessFailure('filesystem-inspection-failed')
  })
}

function sameFile(left, right) {
  return left && right && left.dev === right.dev && left.ino === right.ino
}

async function privateDirectory(path) {
  await mkdir(path, { mode: 0o700 }).catch(error => {
    if (error.code !== 'EEXIST') throw new NativeHarnessFailure('private-directory-failed')
  })
  const stat = await lstat(path)
  requireNative(stat.isDirectory() && !stat.isSymbolicLink() && (stat.mode & 0o077) === 0,
    'unsafe-private-directory')
}

function assertFrontendStarting(owner) {
  requireNative(!owner?.cancelled, 'frontend-start-cancelled')
}

function validCleanupDeadline(until) {
  return typeof until === 'number' && Number.isFinite(until) && until > 0 && until <= performance.now() + 90000
}

function cleanupClock(code) {
  let until = Infinity
  const pending = new Set()
  return {
    get until() { return until },
    tighten(value) {
      until = Math.min(until, value)
      for (const arm of [...pending]) arm()
      return until
    },
    remaining(maximum) {
      requireNative(performance.now() < until, code)
      return Math.max(1, Math.ceil(Math.min(maximum, until - performance.now())))
    },
    wait(work) {
      return new Promise((resolveWork, rejectWork) => {
        let settled = false, timer
        const finish = (failed, value) => {
          if (settled) return
          settled = true
          clearTimeout(timer)
          pending.delete(arm)
          if (failed) rejectWork(value)
          else if (performance.now() >= until) rejectWork(new NativeHarnessFailure(code))
          else resolveWork(value)
        }
        const arm = () => {
          clearTimeout(timer)
          if (!Number.isFinite(until)) return
          const remaining = until - performance.now()
          if (remaining <= 0) finish(true, new NativeHarnessFailure(code))
          // Timers run on the loop clock, which can fire marginally ahead of
          // performance.now(). Re-arm rather than reject so the deadline is
          // only ever spent against the clock the deadline is measured on.
          else timer = setTimeout(arm, Math.ceil(remaining))
        }
        pending.add(arm)
        Promise.resolve(work).then(value => finish(false, value), error => finish(true, error))
        arm()
      })
    },
  }
}

function assertFrontendDisposable(owner) {
  requireNative(!owner?.retained, 'frontend-retained')
  if (owner?.cleanupClock) owner.cleanupClock.remaining(Infinity)
}

async function disposeFrontendOutput(owner, action) {
  assertFrontendDisposable(owner)
  if (owner) owner.disposalStarted = true
  const result = await action()
  assertFrontendDisposable(owner)
  return result
}

async function outputFingerprint(path, owner) {
  const hash = createHash('sha256')
  let entries = 0
  let bytes = 0
  async function visit(current, depth) {
    assertFrontendStarting(owner)
    const stat = await lstat(current)
    outputBudget(++entries, bytes, depth)
    hash.update(JSON.stringify({ mode: stat.mode, size: stat.isFile() ? stat.size : null }))
    requireNative(!stat.isSymbolicLink(), 'unsafe-frontend-output')
    filesystemIdentity(stat)
    if (stat.isDirectory()) {
      for (const name of (await readdir(current)).sort()) {
        hash.update(JSON.stringify(name))
        await visit(join(current, name), depth + 1)
      }
    } else {
      requireNative(stat.isFile() && stat.nlink === 1, 'unsafe-frontend-output')
      bytes += stat.size
      outputBudget(entries, bytes, depth)
      await readOutputFile(current, stat, chunk => hash.update(chunk), owner)
    }
  }
  await visit(path, 0)
  return hash.digest('hex')
}

export function claimFrontendOutputs(worktree, runtimePath) {
  return claimFrontendOutputLease(worktree, runtimePath)
}

async function claimFrontendOutputLease(worktree, runtimePath, owner) {
  assertFrontendStarting(owner)
  worktree = await realpath(worktree)
  const id = runtimePath.slice(join(worktree, '.e2e/mcp-live/').length)
  await assertRuntime({ root: worktree, path: runtimePath, id })
  assertFrontendStarting(owner)
  requireNative((await lstat(join(worktree, '.git'))).isFile(), 'isolated-worktree-required')
  const lock = join(worktree, '.e2e/mcp-native-frontend.lock')
  const token = randomBytes(24).toString('hex')
  const marker = JSON.stringify({ root: worktree, runtimePath, pid: process.pid, token })
  assertFrontendStarting(owner)
  const lockFile = await open(lock, 'wx', 0o600).catch(() => {
    throw new NativeHarnessFailure('frontend-output-lock-held')
  })
  await lockFile.writeFile(marker)
  const lockStat = await lockFile.stat()
  await lockFile.close()
  const backup = join(runtimePath, 'frontend-outputs')
  const distTarget = join(runtimePath, 'frontend-generated/output/public')
  const entries = []
  let closed = false
  async function verifyLock() {
    requireNative(sameFile(lockStat, await optionalStat(lock))
      && await readFile(lock, 'utf8') === marker, 'frontend-output-owner-changed')
  }
  async function verifyOutputs() {
    const revision = outputRevision
    stableOutputRevision(revision)
    await verifyLock()
    stableOutputRevision(revision)
    for (const entry of entries) {
      if (entry.restored) continue
      const actual = await optionalStat(entry.path)
      stableOutputRevision(revision)
      requireNative(entry.owned ? sameFile(entry.owned, actual) : !actual, 'frontend-output-replaced')
      if (entry.alias && actual) await aliasWitness(entry.path, 'client/dist', [distTarget], entry.owned)
    }
    if (owner) await generatedParentWitness(owner)
  }
  async function restore() {
    if (closed) return
    assertFrontendDisposable(owner)
    await verifyLock()
    assertFrontendDisposable(owner)
    for (const entry of entries) {
      if (entry.restored) continue
      requireNative(entry.owned ? sameFile(entry.owned, await optionalStat(entry.path))
        : !await optionalStat(entry.path), 'frontend-output-replaced')
      if (entry.alias && entry.owned) await aliasWitness(entry.path, 'client/dist', [distTarget], entry.owned)
      if (entry.previous) {
        if (entry.alias) await aliasWitness(entry.backup, 'frontend-outputs/3', [entry.previousTarget], entry.previous)
        else requireNative(sameFile(entry.previous, await optionalStat(entry.backup))
          && await outputFingerprint(entry.backup) === entry.fingerprint, 'frontend-backup-replaced')
      }
    }
    for (const entry of [...entries].reverse()) {
      if (entry.restored) continue
      await outputTransition(async () => {
        assertFrontendDisposable(owner)
        if (entry.owned) {
          if (entry.alias) await disposeFrontendOutput(owner, () => unlink(entry.path))
          else await disposeFrontendOutput(owner, () => rm(entry.path, { recursive: entry.directory }))
        }
        if (entry.previous) await disposeFrontendOutput(owner, () => rename(entry.backup, entry.path))
        entry.restored = true
      })
    }
    if (owner?.generatedParent) await removeGeneratedParent(owner)
    await verifyLock()
    await outputTransition(async () => {
      await disposeFrontendOutput(owner, () => unlink(lock))
      outputLeases.delete(worktree)
      closed = true
    })
  }
  const lease = { close: restore, assertOwned: verifyOutputs }
  if (owner) {
    owner.lease = lease
    owner.worktree = worktree
    owner.runtimePath = runtimePath
  }
  try {
    assertFrontendStarting(owner)
    await privateDirectory(backup)
    requireNative((await readdir(backup)).length === 0, 'frontend-backup-not-empty')
    await outputTransition(() => outputLeases.set(worktree, {
      owner, assertOwned: verifyOutputs, distTarget,
      ownsDist: () => entries.some(entry => entry.alias && entry.owned && !entry.restored),
      async runtimeWitness() {
        const alias = entries.find(entry => entry.alias && entry.previous && !entry.restored)
        return Object.freeze({
          id, generated_parent: await generatedParentWitness(owner),
          dist_backup: alias
            ? await aliasWitness(alias.backup, 'frontend-outputs/3', [alias.previousTarget], alias.previous) : null,
        })
      },
    }))
    for (const [index, name] of outputNames.entries()) {
      assertFrontendStarting(owner)
      const path = join(worktree, name)
      requireNative(await realpath(dirname(path)) === dirname(path), 'frontend-output-parent-symlink')
      const previous = await optionalStat(path)
      const directory = index < 2
      const alias = index === 3
      let previousTarget = null
      if (alias && previous) {
        previousTarget = (await aliasWitness(path, 'client/dist', defaultDistTargets(worktree))).target
      } else requireNative(!previous || (!previous.isSymbolicLink()
        && (directory ? previous.isDirectory() : previous.isFile() && previous.nlink === 1)), 'unsafe-frontend-output')
      const entry = { path, backup: join(backup, String(index)), directory, alias, previous, previousTarget,
        fingerprint: previous && !alias ? await outputFingerprint(path, owner) : null, owned: null, restored: false }
      assertFrontendStarting(owner)
      await outputTransition(async () => {
        assertFrontendStarting(owner)
        if (previous) await rename(path, entry.backup)
        entries.push(entry)
        assertFrontendStarting(owner)
        if (alias) await symlink(distTarget, path)
        else if (directory) await mkdir(path, { mode: 0o700 })
        else await writeFile(path, '', { mode: 0o600, flag: 'wx' })
        entry.owned = await lstat(path)
      })
    }
    assertFrontendStarting(owner)
    return lease
  } catch (error) {
    if (!owner) await restore()
    throw error instanceof NativeHarnessFailure ? error : new NativeHarnessFailure('frontend-output-claim-failed')
  }
}

async function createGeneratedParent(owner) {
  assertFrontendStarting(owner)
  requireNative(owner.lease && outputLeases.get(owner.worktree)?.owner === owner
    && !owner.generatedParent, 'frontend-generated-parent-unowned')
  const path = join(owner.runtimePath, 'frontend-generated')
  await outputTransition(async () => {
    assertFrontendStarting(owner)
    try {
      await mkdir(path, { mode: 0o700 })
    } catch (error) {
      owner.generatedFailure = new NativeHarnessFailure(
        error.code === 'EEXIST' ? 'frontend-generated-parent-exists' : 'frontend-generated-parent-create-failed',
      )
      throw owner.generatedFailure
    }
    const stat = await lstat(path)
    owner.generatedParent = { path, stat }
  })
  await generatedParentWitness(owner)
  assertFrontendStarting(owner)
}

async function removeGeneratedParent(owner) {
  assertFrontendDisposable(owner)
  requireNative(!owner.generatedFailure, owner.generatedFailure?.code || 'frontend-generated-parent-unowned')
  await generatedParentWitness(owner)
  await outputTransition(async () => {
    await disposeFrontendOutput(owner, () => rm(owner.generatedParent.path, { recursive: true }))
    owner.generatedParent = null
  })
}

function frontendOutputConfiguration(runtimePath) {
  const parent = join(runtimePath, 'frontend-generated')
  const layerPath = join(runtimePath, 'frontend/output-layer')
  const layer = Object.freeze({
    buildDir: join(parent, 'nuxt'),
    nitro: Object.freeze({ output: Object.freeze({ dir: join(parent, 'output') }) }),
  })
  const source = `export default ${JSON.stringify(layer)}\n`
  return Object.freeze({
    layerPath, layer, source,
    args: Object.freeze(['run', 'build', '--', '--dotenv', join(runtimePath, 'frontend/public.env'), '--extends', layerPath]),
    entry: join(parent, 'output/server/index.mjs'), public: join(parent, 'output/public'),
  })
}

async function processSnapshot(clock = cleanupClock('process-ownership-unobservable')) {
  const controller = new AbortController()
  let settled = false
  const reading = new Promise((resolve, reject) => {
    execFile('/bin/ps', ['-axo', 'pid=,ppid=,lstart='], {
      maxBuffer: 4 * 1024 * 1024, timeout: clock.remaining(5000), signal: controller.signal,
    }, (error, stdout) => {
      settled = true
      if (error) return reject(new NativeHarnessFailure('process-ownership-unobservable'))
      const rows = new Map()
      for (const line of stdout.split('\n')) {
        const match = line.match(/^\s*(\d+)\s+(\d+)\s+(.+?)\s*$/)
        if (match) rows.set(Number(match[1]), { parent: Number(match[2]), started: match[3] })
      }
      resolve(rows)
    })
  })
  try { return await clock.wait(reading) } finally { if (!settled) controller.abort() }
}

function recordOwnedSnapshot(owned, rows, rootPid, rootExited) {
  for (const [pid, started] of owned) {
    requireNative(!rows.has(pid) || rows.get(pid).started === started, 'owned-process-identity-changed')
  }
  if (!rootExited && rows.has(rootPid) && !owned.has(rootPid)) owned.set(rootPid, rows.get(rootPid).started)
  let changed = true
  while (changed) {
    changed = false
    for (const [pid, row] of rows) {
      if (pid === rootPid || owned.has(pid) || !owned.has(row.parent)) continue
      requireNative(rows.get(row.parent)?.started === owned.get(row.parent)
        && !(rootExited && row.parent === rootPid), 'owned-process-parent-unobservable')
      owned.set(pid, row.started)
      changed = true
    }
  }
}

function processExecutionBudget(timeoutMs, stopUntil, now = performance.now()) {
  requireNative(Number.isSafeInteger(timeoutMs) && timeoutMs > 0 && timeoutMs <= 900000,
    'invalid-process-deadline')
  requireNative(Number.isFinite(now) && now >= 0 && (stopUntil === undefined
    || typeof stopUntil === 'number' && Number.isFinite(stopUntil) && stopUntil > 0 && stopUntil <= now + 900000),
  'invalid-process-lifetime-deadline')
  const executionMs = Math.min(timeoutMs, stopUntil === undefined ? Infinity : Math.floor(stopUntil - now - 10000))
  requireNative(executionMs >= 1, 'process-stop-reserve-unavailable')
  return Object.freeze({ executionUntil: now + executionMs, stopUntil: stopUntil ?? Infinity })
}

export function startObservedProcess(command, args, { cwd, env, timeoutMs, maxBytes = 4 * 1024 * 1024, privateOutputFiles, stopUntil }) {
  return observeProcess(command, args, { cwd, env, timeoutMs, maxBytes, privateOutputFiles, stopUntil })
}

function observeProcess(command, args, { cwd, env, timeoutMs, maxBytes = 4 * 1024 * 1024, privateOutputFiles, stopUntil }, gitIdentity) {
  requireNative(Number.isSafeInteger(maxBytes) && maxBytes >= 0 && maxBytes <= 4 * 1024 * 1024, 'invalid-process-output-budget')
  const fileIdentities = new Map()
  if (privateOutputFiles !== undefined) {
    requireNative(privateOutputFiles && Object.keys(privateOutputFiles).sort().join(',') === 'stderr,stdout'
      && privateOutputFiles.stdout !== privateOutputFiles.stderr, 'invalid-process-private-output')
    for (const name of ['stdout', 'stderr']) {
      const file = privateOutputFiles[name]
      requireNative(Number.isSafeInteger(file?.fd) && file.fd > 2, 'invalid-process-private-output')
      const stat = fstatSync(file.fd)
      requireNative(stat.isFile() && stat.nlink === 1 && stat.uid === process.getuid()
        && stat.size === 0 && (stat.mode & 0o777) === 0o600, 'invalid-process-private-output')
      fileIdentities.set(name, stat)
    }
    requireNative(new Set([...fileIdentities.values()].map(stat => `${stat.dev}:${stat.ino}`)).size === 2,
      'invalid-process-private-output')
  }
  const budget = processExecutionBudget(timeoutMs, stopUntil)
  const stopClock = cleanupClock('owned-process-cleanup-deadline')
  stopClock.tighten(budget.stopUntil)
  const child = spawn(command, args, { cwd, env, detached: false,
    stdio: [gitIdentity ? 'pipe' : 'ignore',
      ...(privateOutputFiles ? [privateOutputFiles.stdout.fd, privateOutputFiles.stderr.fd] : ['pipe', 'pipe'])] })
  const state = {
    code: null, exited: false, finished: false, failed: false, quiesced: false, output_mode: privateOutputFiles ? 'owned-files' : 'captured-pipes',
    stdout: privateOutputFiles ? null : Buffer.alloc(0), stderr: privateOutputFiles ? null : Buffer.alloc(0),
    stdout_bytes: 0, stderr_bytes: 0,
  }
  const owned = new Map()
  let stopping
  let snapshot
  let ownershipFailure, stoppedAt
  let termUntil = Infinity
  let bytes = 0
  let execState = gitIdentity ? 'pending' : null
  const rootExited = () => state.exited || state.finished || child.exitCode !== null || child.signalCode !== null
  const closeExecInput = () => {
    try { child.stdin?.destroy() } catch (error) {
      ownershipFailure ||= safeFrontendFailure(error, 'frontend-git-input-close-failed')
      state.failed = true
    }
  }
  const cancelPendingExec = () => {
    if (execState !== 'pending') return
    execState = 'cancelled'
    closeExecInput()
  }
  const observeFiles = () => {
    if (!privateOutputFiles) return
    let total = 0
    const observed = new Map(['stdout', 'stderr'].map(name => [name, fstatSync(privateOutputFiles[name].fd)]))
    for (const [name, stat] of observed) state[`${name}_bytes`] = stat.size
    for (const name of ['stdout', 'stderr']) {
      const before = fileIdentities.get(name)
      const current = observed.get(name)
      requireNative(current.isFile() && current.nlink === 1 && current.uid === before.uid
        && current.dev === before.dev && current.ino === before.ino && (current.mode & 0o777) === 0o600
        && current.mtimeMs === before.mtimeMs && current.ctimeMs === before.ctimeMs,
      'process-private-output-replaced')
      total += current.size
    }
    requireNative(total <= maxBytes, 'process-private-output-budget')
  }
  const noteFailure = () => {
    const failed = state.failed
    cancelPendingExec()
    if (!failed) { state.failed = true; queueMicrotask(terminate) }
  }
  const failGitRelease = () => {
    ownershipFailure ||= new NativeHarnessFailure('frontend-git-release-failed')
    closeExecInput()
    noteFailure()
  }
  const recordRows = rows => {
    if (gitIdentity && !owned.has(child.pid) && rows.has(child.pid)) {
      requireNative(rows.get(child.pid).parent === process.pid, 'owned-process-parent-unobservable')
    }
    recordOwnedSnapshot(owned, rows, child.pid, rootExited())
  }
  const releaseGit = rows => {
    if (execState !== 'pending') return
    const owner = gitIdentity.owner
    requireNative(!state.failed && !rootExited() && !ownershipFailure && !stopping,
      'frontend-git-release-unavailable')
    requireNative(!owner.cancelled && !owner.retained && !owner.closed
      && owner.processes.has(handle), 'frontend-start-cancelled')
    const now = performance.now()
    requireNative(now < executionUntil && now < owner.cleanupClock.until
      && now < owner.nitroDeadline, 'frontend-git-execution-deadline')
    stopClock.remaining(Infinity)
    const row = rows.get(child.pid)
    if (!row) return
    requireNative(Number.isSafeInteger(child.pid) && child.pid > 0
      && owned.has(child.pid) && owned.get(child.pid) === row.started && row.parent === process.pid,
    'process-ownership-unobservable')
    requireNative(child.stdin && !child.stdin.destroyed && !child.stdin.writableEnded,
      'frontend-git-release-unavailable')
    execState = 'released'
    try {
      child.stdin.end(Buffer.from([1]), error => { if (error) failGitRelease() })
    } catch {
      failGitRelease()
    }
  }
  const observe = async () => {
    try { observeFiles() } catch { noteFailure() }
    const rows = await processSnapshot(stopClock)
    recordRows(rows)
    releaseGit(rows)
  }
  const remember = () => {
    snapshot = (snapshot ? snapshot.then(observe) : observe()).catch(error => {
      ownershipFailure ||= safeFrontendFailure(error, 'process-ownership-unobservable')
      noteFailure()
    })
    return snapshot
  }
  const done = new Promise(resolveDone => {
    child.once('error', () => { state.failed = true; cancelPendingExec() })
    // Pipe close can lag root exit while a genuine descendant retains stdio.
    child.once('exit', () => { state.exited = true; cancelPendingExec() })
    child.once('close', code => {
      state.code = code
      state.finished = true
      cancelPendingExec()
      if (gitIdentity && execState !== 'released') state.failed = true
      clearTimeout(deadline)
      try { observeFiles() } catch { state.failed = true }
      resolveDone(state)
    })
  })
  async function livingOwned() {
    await stopClock.wait(remember())
    const rows = await processSnapshot(stopClock)
    try { recordRows(rows) } catch (error) {
      ownershipFailure ||= safeFrontendFailure(error, 'process-ownership-unobservable')
      noteFailure()
    }
    return [...owned].filter(([pid, started]) => rows.get(pid)?.started === started
      && (pid !== child.pid || !rootExited())).map(([pid]) => pid)
  }
  function stop(cleanupUntil) {
    cancelPendingExec()
    if (arguments.length > 1 || cleanupUntil !== undefined && !validCleanupDeadline(cleanupUntil)) {
      return Promise.reject(new NativeHarnessFailure('invalid-process-cleanup-deadline'))
    }
    if (stoppedAt !== undefined && cleanupUntil !== undefined && stoppedAt > cleanupUntil) {
      return Promise.reject(new NativeHarnessFailure('owned-process-cleanup-deadline'))
    }
    const now = performance.now()
    stopClock.tighten(Math.min(now + 10000, cleanupUntil ?? Infinity))
    termUntil = Math.min(termUntil, now + Math.min(5000, Math.max(0, stopClock.until - now) / 2))
    stopping ||= (async () => {
      let failure
      const observedLiving = async () => {
        try { return await livingOwned() } catch (error) {
          failure ||= safeFrontendFailure(error, 'process-ownership-unobservable')
          return null
        }
      }
      await stopClock.wait(remember())
      for (const signal of ['SIGTERM', 'SIGKILL']) {
        stopClock.remaining(Infinity)
        const live = await observedLiving()
        for (const pid of (live || []).reverse()) {
          stopClock.remaining(Infinity)
          try { process.kill(pid, signal) } catch (error) {
            if (error.code !== 'ESRCH') failure ||= new NativeHarnessFailure('owned-process-cleanup-failed')
          }
        }
        const phaseUntil = () => signal === 'SIGTERM' ? Math.min(termUntil, stopClock.until) : stopClock.until
        while (performance.now() < phaseUntil()) {
          const remaining = await observedLiving()
          if (state.finished && remaining?.length === 0) break
          await stopClock.wait(sleep(Math.max(1, Math.min(50, phaseUntil() - performance.now()))))
        }
        if (state.finished && (await observedLiving())?.length === 0) break
      }
      const remaining = await observedLiving()
      if (failure || ownershipFailure) throw failure || ownershipFailure
      requireNative(state.finished && remaining?.length === 0, 'owned-process-still-running')
      if (Number.isSafeInteger(child.pid) && child.pid > 0) {
        requireNative(owned.has(child.pid), 'process-ownership-unobservable')
      }
      stopClock.remaining(Infinity)
      stoppedAt = performance.now()
      state.quiesced = true
    })().catch(error => {
      state.failed = true
      throw safeFrontendFailure(error, 'owned-process-cleanup-failed')
    }).finally(() => { clearInterval(monitor); clearTimeout(deadline) })
    return stopping
  }
  const terminate = () => {
    if (gitIdentity) stopClock.tighten(Math.min(
      gitIdentity.owner.cleanupClock.until, gitIdentity.owner.nitroDeadline))
    state.failed = true
    stop().catch(() => { state.failed = true })
  }
  for (const channel of privateOutputFiles ? [] : ['stdout', 'stderr']) {
    child[channel].on('data', chunk => {
      bytes += chunk.length
      state[`${channel}_bytes`] += chunk.length
      if (bytes > maxBytes) return terminate()
      state[channel] = Buffer.concat([state[channel], chunk])
    })
  }
  if (gitIdentity) child.stdin?.on('error', failGitRelease)
  const executionUntil = gitIdentity && stopUntil === undefined ? performance.now() + timeoutMs : budget.executionUntil
  const deadline = setTimeout(terminate, stopUntil === undefined ? timeoutMs
    : Math.max(1, Math.floor(budget.executionUntil - performance.now())))
  const monitor = setInterval(remember, 100)
  const handle = {
    state, done, close: stop,
    healthy() { requireNative(!state.failed && !state.finished && execState !== 'cancelled', 'owned-process-unhealthy') },
  }
  if (gitIdentity) {
    handle.cancelPendingExec = cancelPendingExec
    gitIdentity.owner.processes.add(handle)
  }
  remember()
  return handle
}

function startFrontendProcess(owner, command, args, options) {
  assertFrontendStarting(owner)
  const process = startObservedProcess(command, args, options)
  if (owner) owner.processes.add(process)
  return process
}

async function commandOutput(command, args, options, owner) {
  return collectedCommandOutput(startFrontendProcess(owner, command, args, options), owner)
}

async function collectedCommandOutput(process, owner) {
  try {
    const result = await process.done
    const values = registeredPrivateValues()
    requireNative(!containsPrivateValue(result.stdout, values) && !containsPrivateValue(result.stderr, values),
      'frontend-command-private-output')
    if (owner?.cancelled && result.code === null && !result.failed) assertFrontendStarting(owner)
    requireNative(!result.failed && result.code === 0, 'frontend-command-failed')
    assertFrontendStarting(owner)
    return result.stdout
  } finally {
    await process.close()
  }
}

function gitIdentityPython() {
  requireNative(arguments.length === 0, 'invalid-frontend-git-profile')
  const executable = process.platform === 'darwin' ? '/opt/homebrew/bin/python3'
    : process.platform === 'linux' ? '/usr/bin/python3' : null
  requireNative(executable, 'frontend-git-runtime-unsupported')
  return executable
}

function startGitIdentityRead(verb, qualifiedWiringSha, owner) {
  const shaRequired = ['wiring-ancestor', 'wiring-clean'].includes(verb)
  requireNative(arguments.length <= 3
    && ['wiring-ancestor', 'wiring-clean', 'client-clean', 'untracked-client', 'head', 'client-tree'].includes(verb)
    && (shaRequired ? typeof qualifiedWiringSha === 'string' && qualifiedWiringSha.length === 40
      && /^[a-f0-9]{40}$/.test(qualifiedWiringSha)
      : qualifiedWiringSha === undefined), 'invalid-frontend-git-command')
  requireNative(owner && owner.processes instanceof Set, 'frontend-start-owner-mismatch')
  assertFrontendStarting(owner)
  requireNative(!owner.retained && !owner.closed, 'frontend-start-cancelled')
  return observeProcess(gitIdentityPython(), ['-I', '-S', '-B',
    join(root, 'scripts/mcp-native/git-identity-bootstrap.py'), verb, ...(shaRequired ? [qualifiedWiringSha] : [])], {
    cwd: root, env: closedEnvironment(root), timeoutMs: 10000,
  }, { owner })
}

export async function frontendIdentity({ worktree, qualifiedWiringSha, env }) {
  const starting = createOwnedFrontendStart(owner => readFrontendIdentity({ worktree, qualifiedWiringSha, env }, owner))
  try { return await starting } finally { await closeOwnedNativeFrontend(starting) }
}

async function readFrontendIdentity({ worktree, qualifiedWiringSha, env }, owner) {
  requireNative(worktree === root, 'frontend-identity-worktree-mismatch')
  requireNative(typeof qualifiedWiringSha === 'string' && qualifiedWiringSha.length === 40
    && /^[a-f0-9]{40}$/.test(qualifiedWiringSha), 'invalid-qualified-source')
  const git = (verb, sha) => collectedCommandOutput(startGitIdentityRead(verb, sha, owner), owner)
  await git('wiring-ancestor', qualifiedWiringSha)
  await git('wiring-clean', qualifiedWiringSha)
  await git('client-clean')
  requireNative((await git('untracked-client')).length === 0, 'frontend-uncommitted-source')
  const packageVersion = async name => JSON.parse(await readFile(join(worktree, 'client/node_modules', name, 'package.json'), 'utf8')).version
  return {
    schema_version: 1, kind: 'native-browser-production-build', qualified_wiring_sha: qualifiedWiringSha,
    harness_sha: (await git('head')).toString().trim(),
    client_tree: (await git('client-tree')).toString().trim(),
    lock_sha256: digest(await readFile(join(worktree, 'client/package-lock.json'))),
    config_sha256: digest(JSON.stringify(env)), node_version: process.version,
    nuxt_version: await packageVersion('nuxt'), playwright_version: await packageVersion('playwright'),
  }
}

function pinnedResource(origin, path, ca, accept = 'text/html') {
  return new Promise((resolveRequest, reject) => {
    let size = 0
    const chunks = []
    const fail = () => reject(new NativeHarnessFailure('frontend-ingress-probe-failed'))
    const request = https.get(new URL(path, origin), {
      ca, rejectUnauthorized: true, servername: 'localhost', agent: false, timeout: 5000,
      lookup: (_host, _options, callback) => callback(null, '127.0.0.1', 4),
      headers: { Accept: accept, 'Accept-Encoding': 'identity', 'Cache-Control': 'no-store' },
    }, response => {
      response.on('data', chunk => {
        size += chunk.length
        if (size > 1024 * 1024) request.destroy()
        else chunks.push(chunk)
      })
      response.once('error', fail)
      response.once('end', () => resolveRequest({
        status: response.statusCode, headers: response.headers, bytes: Buffer.concat(chunks),
      }))
    })
    request.once('timeout', () => request.destroy())
    request.once('error', fail)
  })
}

function parseEmittedExpression(source) {
  const { parseExpressionAt } = createRequire(join(root, 'client/package.json'))('acorn')
  let parsed
  try { parsed = parseExpressionAt(source, 0, { ecmaVersion: 2022 }) } catch {
    throw new NativeHarnessFailure('frontend-config-shape-invalid')
  }
  requireNative(['', ';'].includes(source.slice(parsed.end).trim()), 'frontend-config-shape-invalid')
  return parsed
}

function readEmittedConfig(source) {
  const prefix = 'window.__NUXT__={};window.__NUXT__.config='
  requireNative(source.startsWith(prefix), 'frontend-config-shape-invalid')
  const expression = source.slice(prefix.length)
  const parsed = parseEmittedExpression(expression)
  let nodes = 0
  function data(node, depth = 0) {
    requireNative(++nodes <= 10000 && depth <= 32, 'frontend-config-budget')
    requireNative(node && typeof node.type === 'string', 'frontend-config-shape-invalid')
    if (node.type === 'Literal') {
      requireNative(!node.regex && (node.value === null || ['string', 'boolean'].includes(typeof node.value)
        || (typeof node.value === 'number' && Number.isFinite(node.value))), 'frontend-config-shape-invalid')
      return node.value
    }
    if (node.type === 'ArrayExpression') {
      requireNative(node.elements.length <= 1000, 'frontend-config-budget')
      return node.elements.map(value => data(value, depth + 1))
    }
    if (node.type === 'UnaryExpression') {
      if (node.operator === 'void' && node.argument.type === 'Literal' && node.argument.value === 0) return undefined
      const value = data(node.argument, depth + 1)
      requireNative(node.operator === '-' && typeof value === 'number', 'frontend-config-shape-invalid')
      return -value
    }
    requireNative(node.type === 'ObjectExpression' && node.properties.length <= 1000, 'frontend-config-shape-invalid')
    const value = Object.create(null)
    for (const property of node.properties) {
      requireNative(property.type === 'Property' && property.kind === 'init' && !property.computed
        && !property.method && !property.shorthand, 'frontend-config-shape-invalid')
      const key = property.key.type === 'Identifier' ? property.key.name : property.key.value
      requireNative(typeof key === 'string' && !['__proto__', 'constructor', 'prototype'].includes(key)
        && !Object.hasOwn(value, key), 'frontend-config-shape-invalid')
      value[key] = data(property.value, depth + 1)
    }
    return value
  }
  return data(parsed)
}

export function readFrontendDocument(html, origin) {
  requireNative(typeof html === 'string' && Buffer.byteLength(html) <= 1024 * 1024, 'frontend-document-budget')
  const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)]
  const handoffs = scripts.filter(value => value[2].includes('__formyMcpHandoff'))
  const handoff = handoffs[0]
  const configs = scripts.filter(value => value[2].trim().startsWith('window.__NUXT__={};window.__NUXT__.config='))
  requireNative(handoffs.length === 1 && configs.length === 1, 'frontend-private-document-invalid')
  const syntax = source => JSON.stringify(parseEmittedExpression(source),
    (key, value) => ['start', 'end', 'raw'].includes(key) ? undefined : value)
  requireNative(syntax(handoff[2].trim()) === syntax(MCP_HANDOFF_SCRIPT), 'frontend-handoff-source-invalid')
  requireNative(handoff.index < html.search(/<\/head\s*>/i)
    && scripts.every(value => value.index >= handoff.index
      || /\btype=["']application\/(?:ld\+)?json["']/i.test(value[1])), 'frontend-handoff-order-invalid')
  const config = readEmittedConfig(configs[0][2].trim())
  const value = config.public
  requireNative(Object.keys(config).sort().join(',') === 'app,public'
    && value?.mcp?.enabled === true && value.mcp.approvalsEnabled === true
    && value.mcp.issuer === origin && value.mcp.resource === `${origin}/mcp`
    && value.apiBase === `${origin}/api` && value.appUrl === origin && value.env === 'local'
    && value.audit?.tracking === true && value.journey?.enabled === true && value.journey.replay === false
    && value.localActorMode === 'false' && value.defaultLocale === 'he' && value.defaultDirection === 'rtl'
    && config.app?.buildAssetsDir === '/_nuxt/' && !config.app.cdnURL, 'frontend-public-config-invalid')
  const assets = new Map()
  for (const tag of html.matchAll(/<(script|link)\b([^>]*)>/gi)) {
    const attributes = Object.fromEntries([...tag[2].matchAll(/([a-z][a-z0-9_-]*)\s*=\s*["']([^"']*)["']/gi)]
      .map(value => [value[1].toLowerCase(), value[2]]))
    const script = tag[1].toLowerCase() === 'script'
    if (!script && !['stylesheet', 'modulepreload'].includes(attributes.rel)) continue
    const address = script ? attributes.src : attributes.href
    if (!address) continue
    let url
    try { url = new URL(address, origin) } catch { throw new NativeHarnessFailure('frontend-asset-route-invalid') }
    requireNative(url.origin === origin && !url.search && !url.hash && !url.username && !url.password
      && /^\/_nuxt\/[A-Za-z0-9_./-]+\.(?:js|mjs|css)$/.test(url.pathname)
      && !url.pathname.split('/').includes('..'), 'frontend-asset-route-invalid')
    if (script) requireNative(tag.index > handoff.index, 'frontend-handoff-order-invalid')
    const type = url.pathname.endsWith('.css') ? 'css' : 'javascript'
    assets.set(url.pathname, Object.freeze({ path: url.pathname, type }))
  }
  requireNative(assets.size > 0 && assets.size <= 32
    && [...assets.values()].some(value => value.type === 'javascript'), 'frontend-assets-missing')
  return Object.freeze({ assets: Object.freeze([...assets.values()]), private_head: true, public_config: true })
}

function privateDocumentHeaders(response) {
  requireNative(response.status === 200 && response.headers['content-type']?.includes('text/html')
    && response.headers['cache-control']?.includes('no-store')
    && response.headers['referrer-policy'] === 'no-referrer'
    && response.headers['x-frame-options']?.toUpperCase() === 'DENY', 'frontend-ingress-document-invalid')
}

function safeFrontendFailure(error, fallback) {
  return error instanceof NativeHarnessFailure ? error : new NativeHarnessFailure(fallback)
}

function ownedFrontendFailure(owner, error, fallback) {
  let failure = safeFrontendFailure(error, fallback)
  const descriptor = Object.getOwnPropertyDescriptor(failure, 'cleanupUntil')
  if ((descriptor && !descriptor.configurable) || (!descriptor && !Object.isExtensible(failure))) {
    failure = new NativeHarnessFailure(fallback)
  }
  const until = owner.cleanupClock.until
  if (Number.isFinite(until)) {
    Object.defineProperty(failure, 'cleanupUntil', { value: until, configurable: true, enumerable: false })
  } else if (Object.hasOwn(failure, 'cleanupUntil')) {
    delete failure.cleanupUntil
  }
  return failure
}

function assertStoppedFrontendProcesses(owner, privateValues, nitro) {
  for (const process of owner.processes) {
    requireNative(process.state.finished, 'frontend-writer-still-running')
    requireNative(!containsPrivateValue(process.state.stdout, privateValues)
      && !containsPrivateValue(process.state.stderr, privateValues), 'frontend-runtime-private-output')
  }
  requireNative(!nitro || (nitro.state.stderr.length === 0 && !nitro.state.failed
    && [null, 0].includes(nitro.state.code)), 'frontend-final-runtime-errors')
}

function closeFrontendOwner(owner) {
  owner.cancelled = true
  cancelPendingFrontendCommands(owner)
  if (owner.retained) {
    if (owner.closing) return owner.closing
    owner.retainedClose ||= owner.retainedStop.then(() => {
      throw ownedFrontendFailure(owner, new NativeHarnessFailure('frontend-retained'), 'frontend-retained')
    })
    return owner.retainedClose
  }
  owner.cleanupClock.tighten(Math.min(performance.now() + 90000, owner.nitroDeadline))
  owner.closing ||= (async () => {
    assertFrontendDisposable(owner)
    const stopped = await owner.cleanupClock.wait(Promise.allSettled([...owner.processes]
      .map(process => Promise.resolve().then(() => process.close(owner.cleanupClock.until)))))
    const failure = stopped.find(result => result.status === 'rejected')
    if (failure) throw safeFrontendFailure(failure.reason, 'frontend-writer-cleanup-failed')
    await owner.cleanupClock.wait(owner.quiescence)
    assertFrontendDisposable(owner)
    requireNative([...owner.processes].every(process => process.state.finished), 'frontend-writer-still-running')
    if (owner.lease) requireNative(typeof owner.finalScan === 'function', 'frontend-cleanup-unobservable')
    if (owner.finalScan) await owner.cleanupClock.wait(owner.finalScan())
    assertFrontendDisposable(owner)
    if (owner.lease) await owner.cleanupClock.wait(owner.lease.close())
    assertFrontendDisposable(owner)
    if (owner.afterClose) owner.afterClose()
    owner.closed = true
  })().catch(error => {
    owner.cleanupFailure = ownedFrontendFailure(owner, error, 'frontend-cleanup-failed')
    throw owner.cleanupFailure
  })
  return owner.closing
}

function retainFrontendOwner(owner) {
  owner.cancelled = true
  owner.retained = true
  cancelPendingFrontendCommands(owner)
  owner.retentionPartial ||= owner.disposalStarted
}

function cancelPendingFrontendCommands(owner) {
  for (const process of owner.processes) process.cancelPendingExec?.()
}

function stopFrontendOwner(owner, cleanupUntil) {
  if (owner.closed) return Promise.reject(ownedFrontendFailure(owner,
    new NativeHarnessFailure('frontend-already-disposed'), 'frontend-already-disposed'))
  if (owner.retainedStoppedAt !== null && owner.retainedStoppedAt > cleanupUntil) {
    return Promise.reject(ownedFrontendFailure(owner,
      new NativeHarnessFailure('frontend-retained-stop-deadline'), 'frontend-retained-stop-deadline'))
  }
  const priorClose = owner.closing
  retainFrontendOwner(owner)
  owner.cleanupClock.tighten(Math.min(cleanupUntil, owner.nitroDeadline))
  const stoppingProcesses = [...owner.processes].map(process =>
    Promise.resolve().then(() => process.close(owner.cleanupClock.until)))
  if (owner.retainedStop) {
    for (const pending of stoppingProcesses) pending.catch(error => {
      owner.retainedFailure = ownedFrontendFailure(owner, owner.retainedFailure || error, 'frontend-retained-stop-unknown')
    })
    return owner.retainedStop
  }
  const priorDisposal = priorClose?.catch(error => {
    if (!(error instanceof NativeHarnessFailure && error.code === 'frontend-retained')) throw error
  })
  owner.retainedStop = (async () => {
    const stopped = await owner.cleanupClock.wait(Promise.allSettled([
      ...stoppingProcesses, owner.quiescence, ...(priorDisposal ? [priorDisposal] : []),
    ]))
    const failure = stopped.find(result => result.status === 'rejected')
    if (failure) throw safeFrontendFailure(failure.reason, 'frontend-retained-stop-unknown')
    if (owner.retainedFailure) throw owner.retainedFailure
    requireNative([...owner.processes].every(process => process.state.finished && process.state.quiesced),
      'frontend-retained-writer-unknown')
    requireNative(!owner.retentionPartial, 'frontend-retained-after-disposal')
    owner.cleanupClock.remaining(Infinity)
    owner.retainedStoppedAt = performance.now()
  })().catch(error => {
    owner.retainedFailure = ownedFrontendFailure(owner, owner.retainedFailure || error, 'frontend-retained-stop-unknown')
    throw owner.retainedFailure
  })
  owner.retainedStop.catch(() => {})
  return owner.retainedStop
}

function createOwnedFrontendStart(start) {
  let quiesced
  const owner = {
    cancelled: false, closed: false, processes: new Set(), lease: null,
    quiescence: new Promise(resolve => { quiesced = resolve }),
    closing: null, startupFailure: null, cleanupFailure: null, finalScan: null, afterClose: null,
    generatedParent: null, generatedFailure: null, worktree: null, runtimePath: null,
    retained: false, retainedStop: null, retainedClose: null, retainedFailure: null, retainedStoppedAt: null,
    cleanupClock: cleanupClock('frontend-cleanup-deadline'), nitroDeadline: Infinity,
    disposalStarted: false, retentionPartial: false,
  }
  let publish
  let reject
  const promise = new Promise((resolve, rejectStart) => { publish = resolve; reject = rejectStart })
  frontendStarts.set(promise, owner)
  // Observe abandoned starts without replacing the caller's original rejection.
  promise.catch(error => { owner.startupFailure = safeFrontendFailure(error, 'frontend-start-failed') })
  const fail = error => {
    owner.startupFailure = ownedFrontendFailure(owner, error, 'frontend-start-failed')
    const rejectStartup = () => {
      owner.startupFailure = ownedFrontendFailure(owner, owner.startupFailure, 'frontend-start-failed')
      reject(owner.startupFailure)
    }
    closeFrontendOwner(owner).then(rejectStartup, cleanup => {
      const descriptor = Object.getOwnPropertyDescriptor(owner.startupFailure, 'cleanupCode')
      if ((descriptor && !descriptor.configurable) || (!descriptor && !Object.isExtensible(owner.startupFailure))) {
        owner.startupFailure = new NativeHarnessFailure('frontend-start-failed')
      }
      Object.defineProperty(owner.startupFailure, 'cleanupCode', {
        value: cleanup.code, enumerable: true, configurable: true, writable: true,
      })
      rejectStartup()
    })
  }
  Promise.resolve().then(() => {
    assertFrontendStarting(owner)
    return start(owner)
  }).then(handle => {
    quiesced()
    if (owner.cancelled) fail(new NativeHarnessFailure('frontend-start-cancelled'))
    else publish(handle)
  }, error => {
    quiesced()
    fail(error)
  })
  return promise
}

export function closeOwnedNativeFrontend(startPromise) {
  const owner = frontendStarts.get(startPromise)
  if (arguments.length !== 1 || !owner) return Promise.reject(new NativeHarnessFailure('frontend-start-owner-mismatch'))
  return closeFrontendOwner(owner)
}

export function stopOwnedNativeFrontend(startPromise, cleanupUntil) {
  const owner = frontendStarts.get(startPromise)
  if (!owner) return Promise.reject(new NativeHarnessFailure('frontend-start-owner-mismatch'))
  if (owner.closed) return Promise.reject(ownedFrontendFailure(owner,
    new NativeHarnessFailure('frontend-already-disposed'), 'frontend-already-disposed'))
  if (arguments.length !== 2 || !validCleanupDeadline(cleanupUntil)) {
    retainFrontendOwner(owner)
    if (owner.retainedStoppedAt !== null) return Promise.reject(ownedFrontendFailure(owner,
      new NativeHarnessFailure('invalid-frontend-cleanup-deadline'), 'invalid-frontend-cleanup-deadline'))
    owner.retainedFailure ||= ownedFrontendFailure(owner,
      new NativeHarnessFailure('invalid-frontend-cleanup-deadline'), 'invalid-frontend-cleanup-deadline')
    owner.retainedStop ||= Promise.reject(owner.retainedFailure)
    owner.retainedStop.catch(() => {})
    return owner.retainedStop
  }
  return stopFrontendOwner(owner, cleanupUntil)
}

export function retainedNativeFrontendCleanupUntil(startPromise) {
  const owner = frontendStarts.get(startPromise)
  const until = owner?.cleanupClock.until
  requireNative(arguments.length === 1 && owner?.retained === true && owner.closed === false
    && typeof until === 'number' && Number.isFinite(until) && until > 0,
  'frontend-retained-cleanup-clock-unavailable')
  return until
}

export function startOwnedNativeFrontend(input) {
  return createOwnedFrontendStart(owner => initializeNativeFrontend(input, owner))
}

async function initializeNativeFrontend({
  origin, runtimePath, publicCaPath, frontSecret, qualifiedWiringSha, onPhase, ...unsupported
}, owner) {
  requireNative(Object.keys(unsupported).length === 0 && Number(process.versions.node.split('.')[0]) >= 22
    && typeof origin === 'string' && typeof runtimePath === 'string' && typeof publicCaPath === 'string'
    && typeof qualifiedWiringSha === 'string'
    && typeof onPhase === 'function' && typeof frontSecret === 'string'
    && Buffer.byteLength(frontSecret) >= 32 && Buffer.byteLength(frontSecret) <= 512, 'invalid-frontend-input')
  const runtimePrivateValues = new Set([frontSecret])
  registeredPrivateSets.add(runtimePrivateValues)
  let nitro
  owner.finalScan = async () => {
    requireNative(!owner.generatedFailure, owner.generatedFailure?.code || 'frontend-generated-parent-unowned')
    assertStoppedFrontendProcesses(owner, registeredPrivateValues(), nitro)
    await scanFrontendOutputs(runtimePrivateValues)
  }
  // Caller-owned comparisons outlive this producer through backend/browser cleanup.
  owner.afterClose = () => registeredPrivateSets.delete(runtimePrivateValues)
  const id = runtimePath.slice(join(root, '.e2e/mcp-live/').length)
  await assertRuntime({ root, path: runtimePath, id })
  requireNative(publicCaPath.startsWith(`${runtimePath}/`)
    && await realpath(publicCaPath) === publicCaPath, 'invalid-public-ca')
  const caStat = await lstat(publicCaPath)
  requireNative(caStat.isFile() && caStat.size > 0 && caStat.size <= 65536, 'invalid-public-ca')
  const ca = await readFile(publicCaPath, 'utf8')
  requireNative(ca.startsWith('-----BEGIN CERTIFICATE-----') && !ca.includes('PRIVATE KEY'), 'invalid-public-ca')
  for (const name of ['home', 'tmp', 'frontend']) {
    assertFrontendStarting(owner)
    await privateDirectory(join(runtimePath, name))
  }
  const env = frontendBuildEnvironment({ origin, runtimePath })
  requireNative(!JSON.stringify(env).includes(frontSecret), 'secret-in-build-environment')
  const identity = await readFrontendIdentity({ worktree: root, qualifiedWiringSha, env }, owner)
  await inspectFrontendOutputs()
  assertFrontendStarting(owner)
  const lease = await claimFrontendOutputLease(root, runtimePath, owner)
  await createGeneratedParent(owner)
  const output = frontendOutputConfiguration(runtimePath)
  requireNative(!containsPrivateValue(output.source, registeredPrivateValues()), 'secret-in-build-configuration')
  const phase = name => {
    assertFrontendStarting(owner)
    if (name === 'frontend-nitro') {
      requireNative(owner.nitroDeadline === Infinity, 'frontend-nitro-clock-restarted')
      owner.nitroDeadline = performance.now() + 900000
    }
    const result = onPhase(name)
    requireNative(!result || typeof result.then !== 'function', 'frontend-async-phase-unsupported')
    assertFrontendStarting(owner)
  }
  {
    assertFrontendStarting(owner)
    const dotenv = join(runtimePath, 'frontend/public.env')
    await writeFile(dotenv, Object.entries(env).filter(([name]) => name.startsWith('NUXT_'))
      .map(([name, value]) => `${name}=${JSON.stringify(value)}`).join('\n'), { flag: 'wx', mode: 0o600 })
    assertFrontendStarting(owner)
    await mkdir(output.layerPath, { mode: 0o700 })
    assertFrontendStarting(owner)
    const layerFile = join(output.layerPath, 'nuxt.config.mjs')
    await writeFile(layerFile, output.source, { flag: 'wx', mode: 0o600 })
    phase('frontend-build')
    const built = await commandOutput(join(dirname(process.execPath), 'npm'), output.args, {
      cwd: join(root, 'client'), env, timeoutMs: 600000,
    }, owner)
    phase('frontend-nitro')
    requireNative(built.includes(Buffer.from('[build] Starting isolated vue phase'))
      && built.includes(Buffer.from('[build] Starting isolated nitro phase')), 'frontend-build-stage-missing')
    requireNative((await readdir(output.layerPath)).join(',') === 'nuxt.config.mjs'
      && await readFile(layerFile, 'utf8') === output.source, 'frontend-output-layer-changed')
    await generatedParentWitness(owner)
    await lease.assertOwned()
    const entryStat = await lstat(output.entry)
    requireNative(entryStat.isFile() && entryStat.nlink === 1 && await realpath(output.entry) === output.entry,
      'frontend-entry-missing')
    assertFrontendStarting(owner)
    const port = await reservePort()
    nitro = startFrontendProcess(owner, process.execPath, [output.entry], {
      cwd: join(root, 'client'), timeoutMs: 900000,
      env: { ...env, NUXT_API_SECRET: frontSecret, NODE_EXTRA_CA_CERTS: publicCaPath,
        NITRO_HOST: '127.0.0.1', NITRO_PORT: String(port) },
    })
    const healthy = () => {
      assertFrontendStarting(owner)
      nitro.healthy()
      requireNative(nitro.state.stderr.length === 0
        && !containsPrivateValue(nitro.state.stdout, registeredPrivateValues()), 'frontend-runtime-error-output')
    }
    const until = Date.now() + 30000
    let listening = false
    while (!listening && Date.now() < until) {
      healthy()
      const connected = await new Promise(resolveProbe => {
        const socket = net.connect({ host: '127.0.0.1', port })
        socket.setTimeout(1000)
        socket.once('connect', () => { socket.destroy(); resolveProbe(true) })
        socket.once('error', () => resolveProbe(false))
        socket.once('timeout', () => { socket.destroy(); resolveProbe(false) })
      })
      listening = connected && nitro.state.stdout.toString('utf8').split(/\r?\n/)
        .includes(`Listening on http://127.0.0.1:${port}`)
      if (!listening) await sleep(100)
    }
    requireNative(listening, 'frontend-loopback-unresponsive')
    healthy()
    return {
      ingress: Object.freeze({ host: '127.0.0.1', port }),
      buildReceipt: Object.freeze({
        ...identity, config_sha256: digest(JSON.stringify({ environment: env, output_layer: output.layer, arguments: output.args })),
        fresh: true, completed_stages: Object.freeze(['vue', 'nitro']),
      }),
      healthy, close: () => closeFrontendOwner(owner),
      async verifyThroughIngress() {
        healthy()
        phase('frontend-ingress')
        const assets = new Map()
        for (const path of ['/settings/mcp/consent', '/settings/mcp']) {
          const page = await pinnedResource(origin, path, ca)
          privateDocumentHeaders(page)
          requireNative(!containsPrivateValue(page.bytes, registeredPrivateValues()), 'frontend-private-document-output')
          const document = readFrontendDocument(page.bytes.toString('utf8'), origin)
          for (const asset of document.assets) assets.set(asset.path, asset)
        }
        requireNative(assets.size <= 32, 'frontend-asset-budget')
        let total = 0
        for (const asset of assets.values()) {
          const path = join(output.public, asset.path)
          requireNative(await realpath(path) === path, 'frontend-asset-ownership-invalid')
          const stat = await lstat(path)
          requireNative(stat.isFile() && stat.size > 0 && stat.size <= 1024 * 1024
            && (total += stat.size) <= 4 * 1024 * 1024, 'frontend-asset-budget')
          const response = await pinnedResource(origin, asset.path, ca, asset.type === 'css' ? 'text/css' : 'application/javascript')
          requireNative(response.status === 200
            && (asset.type === 'css' ? response.headers['content-type']?.includes('text/css')
              : /(?:application|text)\/javascript/.test(response.headers['content-type'] || ''))
            && response.bytes.equals(await readFile(path)), 'frontend-emitted-asset-mismatch')
        }
        healthy()
        await lease.assertOwned()
        await scanFrontendOutputs(runtimePrivateValues)
        return Object.freeze({ documents: 2, assets: assets.size, bytes: total, private_headers: true, public_config: true })
      },
    }
  }
}
