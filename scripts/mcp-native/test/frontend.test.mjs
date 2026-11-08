import assert from 'node:assert/strict'
import childProcesses, { spawn } from 'node:child_process'
import { EventEmitter } from 'node:events'
import fs, { link, lstat, mkdir, mkdtemp, open, readFile, readlink, rename, rm, symlink, writeFile } from 'node:fs/promises'
import { registerHooks, syncBuiltinESMExports } from 'node:module'
import { join, resolve } from 'node:path'
import { PassThrough } from 'node:stream'
import { test } from 'node:test'
import { createRuntime } from '../../mcp-live/support.mjs'
import { MCP_HANDOFF_SCRIPT } from '../../../client/lib/mcp/handoff.js'

const moduleUrl = new URL('../frontend.mjs', import.meta.url)
const hook = registerHooks({
  load(url, context, next) {
    const loaded = next(url, context)
    if (url === moduleUrl.href) return {
      ...loaded,
      source: `${loaded.source}\nexport { outputBudget, combinedOutputBudget, inspectOutputRoots, inspectGeneratedOutputs, outputTransition, checkedOutputInspection, readEmittedConfig, createOwnedFrontendStart, closeFrontendOwner, claimFrontendOutputLease, startFrontendProcess, commandOutput, collectedCommandOutput, gitIdentityPython, startGitIdentityRead, assertFrontendStarting, assertStoppedFrontendProcesses, createGeneratedParent, generatedParentWitness, frontendOutputConfiguration, readOutputFile, cleanupClock, processSnapshot, recordOwnedSnapshot, processExecutionBudget };`,
    }
    return loaded
  },
})
const native = await import(moduleUrl.href)
hook.deregister()
const {
  claimFrontendOutputs, closedEnvironment, closeOwnedNativeFrontend, frontendBuildEnvironment, getFrontendOutputRevision,
  inspectFrontendOutputs, NativeHarnessFailure, readFrontendDocument, scanFrontendOutputs,
  retainedNativeFrontendCleanupUntil, secretVariants, startObservedProcess, startOwnedNativeFrontend, stopOwnedNativeFrontend,
} = native

const repo = resolve(new URL('../../..', import.meta.url).pathname)
const nativeFailure = code => error => error instanceof NativeHarnessFailure && error.code === code
// A root that exits before a process snapshot has seen it alive was never
// witnessed, and closing it is an ownership refusal by design (see "genuine
// fast git reads report ownership refusals"). A bare `node -e` can exit in
// about the time one snapshot takes, so a test that needs a clean close keeps
// its root alive past the first few snapshots.
const OUTLIVE_FIRST_SNAPSHOT = 'setTimeout(()=>{},500)'

async function fixture(t) {
  await mkdir(join(repo, '.e2e'), { recursive: true })
  const root = await mkdtemp(join(repo, '.e2e/mcp-native-output-test-'))
  t.after(async () => {
    assert.ok(root.startsWith(join(repo, '.e2e/mcp-native-output-test-')))
    await rm(root, { recursive: true })
  })
  await mkdir(join(root, 'client/data/seo'), { recursive: true })
  await writeFile(join(root, '.git'), 'public isolated filesystem test marker')
  const runtime = await createRuntime(root)
  return { root, runtime }
}

async function controlledGitIdentity(t, { ordinary = false, spawnElapsed = 0, endFailure } = {}) {
  const reads = [], frames = [], callbacks = [], monitorHandle = {}, deadlineHandle = {}
  let clock = performance.now(), owner, handle, monitorTick, executionTimer, timerDelay
  let closeCalls = 0, endCalls = 0, deadlineArms = 0, signals = 0, automatic = false, spawnOptions
  const child = Object.assign(new EventEmitter(), {
    pid: 42001, exitCode: null, signalCode: null, stdout: new PassThrough(), stderr: new PassThrough(),
  })
  const row = `42001 ${process.pid} public-original-generation\n`
  const finish = (code = 0) => {
    if (child.exitCode !== null) return
    child.exitCode = code
    child.emit('exit', code)
    child.emit('close', code)
  }
  child.stdin = Object.assign(new EventEmitter(), {
    destroyed: false, writableEnded: false,
    end(frame, callback) {
      endCalls++
      frames.push(Buffer.from(frame))
      if (endFailure === 'throw') throw new Error('public controlled EPIPE')
      this.writableEnded = true
      callbacks.push(callback)
      if (endFailure === 'callback') queueMicrotask(() => callback(new Error('public controlled EPIPE')))
      return this
    },
    destroy() {
      if (!this.destroyed) {
        this.destroyed = true
        finish(1)
      }
      return this
    },
  })
  const answer = (read, rows = child.exitCode === null ? row : '', error = null) => {
    assert.equal(read.answered, false)
    read.answered = true
    read.callback(error, rows)
  }
  const originalTimeout = globalThis.setTimeout
  const originalClearTimeout = globalThis.clearTimeout
  const mocks = [
    t.mock.method(performance, 'now', () => clock),
    t.mock.method(globalThis, 'setTimeout', (callback, delay, ...args) => {
      if (callback.name !== 'terminate') return originalTimeout(callback, delay, ...args)
      deadlineArms++
      executionTimer = callback
      timerDelay = delay
      return deadlineHandle
    }),
    t.mock.method(globalThis, 'clearTimeout', value => {
      if (value !== deadlineHandle) originalClearTimeout(value)
    }),
    t.mock.method(globalThis, 'setInterval', (callback, delay) => {
      assert.equal(callback.name, 'remember')
      assert.equal(delay, 100)
      monitorTick = callback
      return monitorHandle
    }),
    t.mock.method(globalThis, 'clearInterval', value => assert.strictEqual(value, monitorHandle)),
    t.mock.method(childProcesses, 'spawn', (command, args, options) => {
      clock += spawnElapsed
      spawnOptions = options
      assert.equal(options.cwd, repo)
      assert.deepEqual(options.env, closedEnvironment(repo))
      assert.equal(options.detached, false)
      assert.deepEqual(options.stdio, [ordinary ? 'ignore' : 'pipe', 'pipe', 'pipe'])
      if (!ordinary) {
        assert.equal(command, native.gitIdentityPython())
        assert.deepEqual(args, ['-I', '-S', '-B', join(repo, 'scripts/mcp-native/git-identity-bootstrap.py'), 'head'])
      }
      return child
    }),
    t.mock.method(childProcesses, 'execFile', (command, args, options, callback) => {
      assert.equal(command, '/bin/ps')
      assert.deepEqual(args, ['-axo', 'pid=,ppid=,lstart='])
      assert.ok(options.timeout > 0 && options.timeout <= 5000)
      assert.equal(options.maxBuffer, 4 * 1024 * 1024)
      assert.ok(executionTimer && monitorTick)
      if (!ordinary && reads.length === 0) assert.equal(owner.processes.size, 1)
      const read = { callback, answered: false }
      reads.push(read)
      if (automatic) queueMicrotask(() => answer(read))
    }),
    t.mock.method(process, 'kill', () => {
      signals++
      assert.fail('Controlled PID fixtures must not attempt any signal.')
    }),
  ]
  syncBuiltinESMExports()
  const starting = native.createOwnedFrontendStart(value => {
    owner = value
    handle = ordinary ? startObservedProcess('/public/never-executed', [], {
      cwd: repo, env: closedEnvironment(repo), timeoutMs: 10000,
    }, { owner }) : native.startGitIdentityRead('head', undefined, owner)
    if (ordinary) owner.processes.add(handle)
    const close = handle.close
    mocks.push(t.mock.method(handle, 'close', (...args) => { closeCalls++; return close(...args) }))
    return { kind: 'controlled-git-owner' }
  })
  t.after(async () => {
    automatic = true
    finish()
    for (const read of reads.filter(value => !value.answered)) answer(read)
    if (handle) await Promise.allSettled([handle.close(clock + 1000)])
    for (const mock of mocks.reverse()) mock.mock.restore()
    syncBuiltinESMExports()
    child.stdout.destroy()
    child.stderr.destroy()
    assert.equal(signals, 0)
  })
  await starting
  return {
    child, owner, handle, starting, reads, frames, callbacks, row, finish, spawnOptions,
    get now() { return clock },
    get endCalls() { return endCalls },
    get closeCalls() { return closeCalls },
    get timerDelay() { return timerDelay },
    get deadlineArms() { return deadlineArms },
    advance(ms) { clock += ms },
    timeout() { executionTimer() },
    tick() { return monitorTick() },
    automatic() { automatic = true },
    async answer(rows, error) {
      answer(reads.find(value => !value.answered), rows, error)
      await new Promise(resolveTurn => setImmediate(resolveTurn))
    },
  }
}

test('fixed Python bootstrap mocked in-memory contract never invokes a real exec syscall', async t => {
  const directories = [join(repo, 'scripts/mcp-native'), join(repo, 'scripts/mcp-native/test')]
  const artifacts = () => Promise.all(directories.map(async path => (await fs.readdir(path))
    .filter(name => name === '__pycache__' || name.endsWith('.pyc')).sort()))
  const before = await artifacts()
  const result = await new Promise((resolveResult, reject) => childProcesses.execFile(native.gitIdentityPython(),
    ['-I', '-S', '-B', join(repo, 'scripts/mcp-native/test/git-identity-bootstrap.test.py')], {
      cwd: repo, env: closedEnvironment(repo), timeout: 10000, maxBuffer: 16 * 1024,
    }, (error, stdout, stderr) => error ? reject(error) : resolveResult({ stdout, stderr })))
  assert.equal(result.stderr, '')
  assert.equal(result.stdout, 'mocked-python-bootstrap: 94 cases; real_exec=0; bytecode=0\n')
  assert.deepEqual(await artifacts(), before)
  t.diagnostic(result.stdout.trim())
})

test('Git bootstrap source has one closed command catalogue and no Node exec or child clock', async () => {
  const source = await readFile(moduleUrl, 'utf8')
  const python = await readFile(join(repo, 'scripts/mcp-native/git-identity-bootstrap.py'), 'utf8')
  const identity = source.slice(source.indexOf('async function readFrontendIdentity('), source.indexOf('function pinnedResource('))
  assert.equal(source.includes('process.execve'), false)
  assert.equal(source.includes("commandOutput('/usr/bin/git'"), false)
  assert.equal(identity.includes("git(["), false)
  assert.deepEqual([...python.matchAll(/^import (\w+)$/gm)].map(match => match[1]), ['os', 'sys'])
  assert.equal(/\b(?:subprocess|fork|execvp|system|spawn|sleep|alarm)\s*\(/.test(python), false)
  assert.equal(python.includes('os.close('), false)
  assert.equal(python.includes('os.set_inheritable('), false)
})

test('Git bootstrap admission fixes runtime paths, flags, verbs, SHA arity and source worktree', async t => {
  const platform = Object.getOwnPropertyDescriptor(process, 'platform')
  const spawning = t.mock.method(childProcesses, 'spawn', () => assert.fail('Invalid admission must not spawn.'))
  syncBuiltinESMExports()
  try {
    for (const [name, path] of [['darwin', '/opt/homebrew/bin/python3'], ['linux', '/usr/bin/python3']]) {
      Object.defineProperty(process, 'platform', { ...platform, value: name })
      assert.equal(native.gitIdentityPython(), path)
    }
    for (const name of ['win32', 'freebsd', 'toString', 'linux-other']) {
      Object.defineProperty(process, 'platform', { ...platform, value: name })
      assert.throws(() => native.gitIdentityPython(), nativeFailure('frontend-git-runtime-unsupported'))
    }
    Object.defineProperty(process, 'platform', platform)
    assert.throws(() => native.gitIdentityPython('/public/alternative-python'), nativeFailure('invalid-frontend-git-profile'))
    for (const args of [
      ['HEAD'], [''], ['unknown'], ['head', 'extra'], ['wiring-clean'], ['wiring-ancestor', 'a'.repeat(39)],
      ['wiring-ancestor', 'a'.repeat(40) + '\n'], ['wiring-clean', 'A'.repeat(40)],
      ['wiring-clean', 'a'.repeat(39) + '\0'], ['head', undefined, undefined, '/public/alternative-executable'],
    ]) assert.throws(() => native.startGitIdentityRead(...args), nativeFailure('invalid-frontend-git-command'))
    assert.throws(() => native.startGitIdentityRead('head'), nativeFailure('frontend-start-owner-mismatch'))
    await assert.rejects(native.frontendIdentity({ worktree: '/public/unrelated-root', qualifiedWiringSha: 'a'.repeat(40) }),
      nativeFailure('frontend-identity-worktree-mismatch'))
    await assert.rejects(native.frontendIdentity({ worktree: repo, qualifiedWiringSha: 'a'.repeat(40) + '\n' }),
      nativeFailure('invalid-qualified-source'))
  } finally {
    Object.defineProperty(process, 'platform', platform)
    spawning.mock.restore()
    syncBuiltinESMExports()
  }
})

test('Git release waits for the existing current-generation witness and writes one byte plus EOF only once', async t => {
  const control = await controlledGitIdentity(t)
  assert.equal(control.reads.length, 1)
  assert.equal(control.owner.processes.has(control.handle), true)
  assert.equal(control.endCalls, 0)
  await control.answer('')
  assert.equal(control.endCalls, 0)
  const observation = control.tick()
  await new Promise(resolveTurn => setImmediate(resolveTurn))
  await control.answer(control.row)
  await observation
  assert.equal(control.endCalls, 1)
  assert.deepEqual(control.frames, [Buffer.from([1])])
  assert.equal(control.child.stdin.writableEnded, true)
  control.callbacks[0](null)
  assert.equal(control.handle.state.finished, false)
  assert.equal(control.handle.state.quiesced, false)
  control.automatic()
  await control.tick()
  assert.equal(control.endCalls, 1)
  let delivered = false
  const result = native.collectedCommandOutput(control.handle, control.owner).then(value => { delivered = true; return value })
  await new Promise(resolveTurn => setImmediate(resolveTurn))
  assert.equal(delivered, false)
  control.child.stdout.write('public fixed git result')
  control.finish()
  assert.equal((await result).toString(), 'public fixed git result')
  assert.equal(control.handle.state.quiesced, true)
  assert.equal(control.handle.state.failed, false)
})

test('Git release observes the original post-spawn timeout origin without renewing at acknowledgement', async t => {
  const control = await controlledGitIdentity(t, { spawnElapsed: 6000 })
  assert.equal(control.timerDelay, 10000)
  control.advance(7000)
  await control.answer(control.row)
  assert.equal(control.endCalls, 1, 'The original post-spawn deadline has not expired.')
  assert.equal(control.deadlineArms, 1)
  control.automatic()
  control.advance(3000)
  control.timeout()
  assert.equal(control.handle.state.failed, true)
  control.finish()
  await assert.rejects(native.collectedCommandOutput(control.handle, control.owner), nativeFailure('frontend-command-failed'))
  assert.equal(control.handle.state.quiesced, true)
  assert.equal(control.deadlineArms, 1)
  assert.equal(control.endCalls, 1)
})

test('Git input completion does not turn a nonzero child result into successful identity data', async t => {
  const control = await controlledGitIdentity(t)
  await control.answer(control.row)
  control.callbacks[0](null)
  control.child.stderr.write('public captured startup failure')
  control.automatic()
  control.finish(1)
  await assert.rejects(native.collectedCommandOutput(control.handle, control.owner), nativeFailure('frontend-command-failed'))
  assert.equal(control.handle.state.quiesced, true)
  assert.equal(control.handle.state.code, 1)
  assert.equal(control.handle.state.stderr.toString(), 'public captured startup failure')
})

test('ordinary process API has no pending-exec capability or caller-selectable gate', async t => {
  const control = await controlledGitIdentity(t, { ordinary: true })
  assert.deepEqual(Object.keys(control.handle).sort(), ['close', 'done', 'healthy', 'state'])
  assert.equal(control.spawnOptions.stdio[0], 'ignore')
  await control.answer(control.row)
  assert.equal(control.endCalls, 0)
  control.automatic()
  control.finish()
  await control.handle.close(control.now + 1000)
  assert.equal(control.handle.state.quiesced, true)
})

for (const scenario of [
  'cancelled-owner', 'retained-owner', 'closed-owner', 'unregistered-owner',
  'owner-deadline', 'nitro-deadline', 'execution-deadline', 'ps-error', 'in-flight-exit',
  'foreign-parent', 'stdin-error', 'child-error', 'output-budget', 'timeout',
  'process-stop', 'invalid-process-stop', 'owner-close', 'owner-retain', 'invalid-owner-retain',
]) {
  test(`Git release refuses ${scenario} without a fake-PID signal or second allowance`, async t => {
    const control = await controlledGitIdentity(t)
    const { owner, handle, child } = control
    let disposed = 0
    owner.lease = { async close() { disposed++ } }
    owner.finalScan = async () => {}
    child.stdout.write('public retained stdout')
    child.stderr.write('public retained stderr')
    let action
    if (scenario === 'cancelled-owner') owner.cancelled = true
    if (scenario === 'retained-owner') owner.retained = true
    if (scenario === 'closed-owner') owner.closed = true
    if (scenario === 'unregistered-owner') owner.processes.delete(handle)
    if (scenario === 'owner-deadline') owner.cleanupClock.tighten(control.now - 1)
    if (scenario === 'nitro-deadline') owner.nitroDeadline = control.now - 1
    if (scenario === 'execution-deadline') control.advance(10000)
    if (scenario === 'in-flight-exit') control.finish()
    if (scenario === 'stdin-error') child.stdin.emit('error', new Error('public controlled EPIPE'))
    if (scenario === 'child-error') child.emit('error', new Error('public controlled spawn failure'))
    if (scenario === 'output-budget') child.stdout.write(Buffer.alloc(4 * 1024 * 1024 + 1, 0x41))
    if (scenario === 'timeout') control.timeout()
    if (scenario === 'process-stop') action = handle.close(control.now + 1000)
    if (scenario === 'invalid-process-stop') action = handle.close(NaN)
    if (scenario === 'owner-close') action = closeOwnedNativeFrontend(control.starting)
    if (scenario === 'owner-retain') action = stopOwnedNativeFrontend(control.starting, control.now + 1000)
    if (scenario === 'invalid-owner-retain') action = stopOwnedNativeFrontend(control.starting, NaN)
    action?.catch(() => {})
    if (['owner-close', 'owner-retain', 'invalid-owner-retain'].includes(scenario)) {
      assert.equal(child.stdin.destroyed, true)
      assert.equal(control.closeCalls, 0, 'Input closes before deferred process cleanup begins.')
    }
    if (['process-stop', 'invalid-process-stop', 'timeout', 'stdin-error', 'child-error', 'output-budget',
      'in-flight-exit'].includes(scenario)) assert.equal(child.stdin.destroyed, true)
    control.automatic()
    await control.answer(scenario === 'foreign-parent' ? '42001 1 public-foreign-generation\n' : control.row,
      scenario === 'ps-error' ? new Error('public controlled ps failure') : null)
    assert.equal(control.endCalls, 0)
    assert.equal(child.stdin.destroyed, true)
    assert.equal(handle.state.finished, true)
    const first = handle.close(control.now + 1000)
    const [outcome] = await Promise.allSettled([first, ...(action ? [action] : [])])
    assert.equal(outcome.status, 'rejected')
    assert.ok(outcome.reason instanceof NativeHarnessFailure)
    assert.strictEqual(handle.close(control.now + 1000), first)
    assert.equal(handle.state.quiesced, false)
    assert.equal(handle.state.stdout.toString(), 'public retained stdout')
    assert.equal(handle.state.stderr.toString(), 'public retained stderr')
    assert.equal(disposed, 0)
    if (['owner-deadline', 'nitro-deadline'].includes(scenario)) {
      assert.ok(nativeFailure('owned-process-cleanup-deadline')(outcome.reason))
    }
  })
}

for (const endFailure of ['throw', 'callback']) {
  test(`Git release ${endFailure} failure closes input, preserves capture and never retries`, async t => {
    const control = await controlledGitIdentity(t, { endFailure })
    control.child.stderr.write('public preserved stderr')
    control.automatic()
    await control.answer(control.row)
    assert.equal(control.endCalls, 1)
    assert.deepEqual(control.frames, [Buffer.from([1])])
    assert.equal(control.child.stdin.destroyed, true)
    const closing = control.handle.close(control.now + 1000)
    await assert.rejects(closing, nativeFailure('frontend-git-release-failed'))
    assert.strictEqual(control.handle.close(control.now + 1000), closing)
    assert.equal(control.handle.state.quiesced, false)
    assert.equal(control.handle.state.stderr.toString(), 'public preserved stderr')
  })
}

test('Git release cannot authorize a replacement generation or its foreign child after the original exits', async t => {
  const control = await controlledGitIdentity(t)
  await control.answer(control.row)
  assert.equal(control.endCalls, 1)
  control.finish()
  const observation = control.tick()
  await new Promise(resolveTurn => setImmediate(resolveTurn))
  control.automatic()
  await control.answer(`42001 ${process.pid} public-replacement\n42002 42001 public-foreign-child\n`)
  await observation
  await assert.rejects(control.handle.close(control.now + 1000), nativeFailure('owned-process-identity-changed'))
  assert.equal(control.endCalls, 1)
  assert.equal(control.handle.state.quiesced, false)
})

test('fresh build uses only the closed public environment and suppresses CLI uploads, not product tracking', () => {
  const before = process.env.SENTRY_AUTH_TOKEN
  process.env.SENTRY_AUTH_TOKEN = 'public-untrusted-parent-setting'
  try {
    const env = frontendBuildEnvironment({ origin: 'https://localhost:9443', runtimePath: '/owned/runtime' })
    assert.equal(env.NUXT_TELEMETRY_DISABLED, '1')
    assert.equal(env.NODE_ENV, 'production')
    assert.equal(env.NUXT_PUBLIC_MCP_APPROVALS_ENABLED, 'true')
    assert.equal(env.NUXT_PUBLIC_API_BASE, 'https://localhost:9443/api')
    assert.equal(env.NUXT_PRIVATE_API_BASE, 'https://localhost:9443/api')
    for (const key of ['SENTRY_AUTH_TOKEN', 'NUXT_API_SECRET', 'VITEST', 'NODE_OPTIONS',
      'NODE_TLS_REJECT_UNAUTHORIZED', 'NUXT_PUBLIC_AUDIT_TRACKING', 'NUXT_PUBLIC_JOURNEY_ENABLED']) {
      assert.equal(Object.hasOwn(env, key), false)
    }
  } finally {
    if (before === undefined) delete process.env.SENTRY_AUTH_TOKEN
    else process.env.SENTRY_AUTH_TOKEN = before
  }
})

for (const origin of ['http://localhost:9443', 'https://example.test', 'https://localhost/api', 'https://name@localhost', 'malformed-origin']) {
  test(`rejects noncanonical frontend origin ${origin}`, () => {
    assert.throws(() => frontendBuildEnvironment({ origin, runtimePath: '/owned/runtime' }),
      nativeFailure('invalid-frontend-origin'))
  })
}

test('output ownership is exclusive and restores directories and generated sitemap byte-for-byte', async t => {
  const { root, runtime } = await fixture(t)
  for (const name of ['.nuxt', '.output']) {
    await mkdir(join(root, 'client', name))
    await writeFile(join(root, 'client', name, 'before'), `previous ${name}`)
  }
  const generated = join(root, 'client/data/seo/lastmod.generated.json')
  await writeFile(generated, '{"prior":true}\n')
  const lease = await claimFrontendOutputs(root, runtime.path)
  await assert.rejects(() => claimFrontendOutputs(root, runtime.path), nativeFailure('frontend-output-lock-held'))
  await writeFile(join(root, 'client/.nuxt/new'), 'new generated data')
  await writeFile(generated, '{"new":true}\n')
  await lease.close()
  await lease.close()
  assert.equal(await readFile(join(root, 'client/.nuxt/before'), 'utf8'), 'previous .nuxt')
  assert.equal(await readFile(join(root, 'client/.output/before'), 'utf8'), 'previous .output')
  assert.equal(await readFile(generated, 'utf8'), '{"prior":true}\n')
})

test('unknown replacement prevents deletion and restoration instead of overwriting concurrent output', async t => {
  const { root, runtime } = await fixture(t)
  const path = join(root, 'client/.output')
  const lease = await claimFrontendOutputs(root, runtime.path)
  await rename(path, join(root, 'owned-displaced-output'))
  await mkdir(path)
  await writeFile(join(path, 'unrelated'), 'must survive')
  await assert.rejects(() => lease.close(), nativeFailure('frontend-output-replaced'))
  assert.equal(await readFile(join(path, 'unrelated'), 'utf8'), 'must survive')
  await rm(path, { recursive: true })
  await rename(join(root, 'owned-displaced-output'), path)
  await lease.close()
})

test('rejects a pre-existing symlink without modifying its target', async t => {
  const { root, runtime } = await fixture(t)
  const target = join(root, 'unrelated')
  await mkdir(target)
  await writeFile(join(target, 'keep'), 'unchanged')
  await symlink(target, join(root, 'client/.nuxt'))
  await assert.rejects(() => claimFrontendOutputs(root, runtime.path), nativeFailure('unsafe-frontend-output'))
  assert.equal(await readFile(join(target, 'keep'), 'utf8'), 'unchanged')
})

test('does not overwrite an unknown backup from an interrupted owner', async t => {
  const { root, runtime } = await fixture(t)
  await mkdir(join(runtime.path, 'frontend-outputs'), { mode: 0o700 })
  await writeFile(join(runtime.path, 'frontend-outputs/0'), 'unknown backup')
  await assert.rejects(() => claimFrontendOutputs(root, runtime.path), nativeFailure('frontend-backup-not-empty'))
  assert.equal(await readFile(join(runtime.path, 'frontend-outputs/0'), 'utf8'), 'unknown backup')
})

test('refuses a modified backup even when its directory inode is unchanged', async t => {
  const { root, runtime } = await fixture(t)
  await mkdir(join(root, 'client/.nuxt'))
  await writeFile(join(root, 'client/.nuxt/keep'), 'original bytes')
  const lease = await claimFrontendOutputs(root, runtime.path)
  const saved = join(runtime.path, 'frontend-outputs/0/keep')
  await writeFile(saved, 'concurrent bytes')
  await assert.rejects(() => lease.close(), nativeFailure('frontend-backup-replaced'))
  assert.equal(await readFile(saved, 'utf8'), 'concurrent bytes')
  await writeFile(saved, 'original bytes')
  await lease.close()
  assert.equal(await readFile(join(root, 'client/.nuxt/keep'), 'utf8'), 'original bytes')
})

test('process capture observes nonzero exit without echoing raw stdout or stderr', async () => {
  const child = startObservedProcess(process.execPath, ['-e',
    `process.stdout.write("private-output"); process.stderr.write("private-error"); process.exitCode=3;${OUTLIVE_FIRST_SNAPSHOT}`], {
    cwd: repo, env: closedEnvironment(repo), timeoutMs: 5000,
  })
  const result = await child.done
  await child.close()
  assert.equal(result.code, 3)
  assert.equal(result.stdout.toString(), 'private-output')
  assert.equal(result.stderr.toString(), 'private-error')
})

for (const exited of [false, true]) {
  test(`controlled PID snapshots never replace root stampA with stampB or adopt its foreign child (root exited=${exited})`, () => {
    const owned = new Map([[101, 'public-stamp-A']])
    const rows = new Map([
      [101, { parent: 1, started: 'public-stamp-B' }],
      [102, { parent: 101, started: 'public-foreign-child' }],
    ])
    assert.throws(() => native.recordOwnedSnapshot(owned, rows, 101, exited),
      nativeFailure('owned-process-identity-changed'))
    assert.deepEqual([...owned], [[101, 'public-stamp-A']])
    assert.equal(owned.has(102), false)
  })
}

test('controlled snapshot parent reuse cannot authorize a foreign descendant while the original root is alive', () => {
  const owned = new Map([[101, 'public-root'], [102, 'public-original-parent']])
  const rows = new Map([
    [101, { parent: 1, started: 'public-root' }],
    [102, { parent: 101, started: 'public-reused-parent' }],
    [103, { parent: 102, started: 'public-foreign-child' }],
  ])
  assert.throws(() => native.recordOwnedSnapshot(owned, rows, 101, false),
    nativeFailure('owned-process-identity-changed'))
  assert.equal(owned.get(102), 'public-original-parent')
  assert.equal(owned.has(103), false)
})

test('controlled snapshots require a current exact parent and never recruit children of an exited root', () => {
  for (const rootExited of [false, true]) {
    const owned = new Map([[101, 'public-root'], [102, 'public-parent']])
    const rows = rootExited ? new Map([
      [101, { parent: 1, started: 'public-root' }],
      [103, { parent: 101, started: 'public-unseen-child' }],
    ]) : new Map([
      [101, { parent: 1, started: 'public-root' }],
      [103, { parent: 102, started: 'public-unseen-child' }],
    ])
    assert.throws(() => native.recordOwnedSnapshot(owned, rows, 101, rootExited),
      nativeFailure('owned-process-parent-unobservable'))
    assert.equal(owned.has(103), false)
  }
})

test('controlled ordinary descendants retain immutable identities and may extend a still-live genuine child', () => {
  const owned = new Map()
  const live = new Map([
    [103, { parent: 102, started: 'public-grandchild' }],
    [102, { parent: 101, started: 'public-child' }],
    [101, { parent: 1, started: 'public-root' }],
  ])
  native.recordOwnedSnapshot(owned, live, 101, false)
  native.recordOwnedSnapshot(owned, live, 101, false)
  assert.deepEqual([...owned], [[101, 'public-root'], [102, 'public-child'], [103, 'public-grandchild']])
  const afterExit = new Map([
    [102, { parent: 1, started: 'public-child' }],
    [103, { parent: 102, started: 'public-grandchild' }],
    [104, { parent: 102, started: 'public-new-owned-descendant' }],
  ])
  native.recordOwnedSnapshot(owned, afterExit, 101, true)
  assert.equal(owned.get(104), 'public-new-owned-descendant')
  assert.equal(owned.get(101), 'public-root')
})

test('an exited root without a prior snapshot never blesses a new occupant of its former PID', () => {
  const owned = new Map()
  native.recordOwnedSnapshot(owned, new Map([
    [101, { parent: 1, started: 'public-new-root-occupant' }],
    [102, { parent: 101, started: 'public-foreign-child' }],
  ]), 101, true)
  assert.equal(owned.size, 0)
})

for (const scenario of ['missing', 'in-flight', 'replacement', 'previously-witnessed', 'failed-spawn']) {
  for (const files of [false, true]) {
    test(`initial root witness ${scenario} with ${files ? 'regular files' : 'captured pipes'}`, async t => {
      const { root } = await fixture(t)
      const stdout = files ? await open(join(root, 'initial.stdout'), 'wx', 0o600) : null
      const stderr = files ? await open(join(root, 'initial.stderr'), 'wx', 0o600) : null
      const failedSpawn = scenario === 'failed-spawn'
      const witnessed = scenario === 'previously-witnessed'
      const child = Object.assign(new EventEmitter(), {
        pid: failedSpawn ? undefined : 42001, exitCode: null, signalCode: null,
        stdout: new PassThrough(), stderr: new PassThrough(),
      })
      const finish = () => {
        child.exitCode = failedSpawn ? -2 : 0
        if (failedSpawn) child.emit('error', Object.assign(new Error('public controlled spawn failure'), { code: 'ENOENT' }))
        else child.emit('exit', 0)
        child.emit('close', child.exitCode)
      }
      let snapshots = 0, signals = 0
      const spawning = t.mock.method(childProcesses, 'spawn', (_command, _args, options) => {
        assert.deepEqual(options.stdio, files ? ['ignore', stdout.fd, stderr.fd] : ['ignore', 'pipe', 'pipe'])
        return child
      })
      const observing = t.mock.method(childProcesses, 'execFile', (command, args, _options, callback) => {
        assert.equal(command, '/bin/ps')
        assert.deepEqual(args, ['-axo', 'pid=,ppid=,lstart='])
        const first = ++snapshots === 1
        let rows = ''
        if (scenario === 'missing') rows = '42002 1 public-reparented-child\n'
        if (scenario === 'replacement') rows = '42001 1 public-replacement-root\n42002 42001 public-foreign-child\n'
        if (witnessed && child.exitCode === null || scenario === 'in-flight' && first) {
          rows = '42001 1 public-original-root\n'
        }
        queueMicrotask(() => {
          if (scenario === 'in-flight' && first) {
            assert.equal(child.exitCode, null)
            finish()
          }
          callback(null, rows)
        })
      })
      const signalling = t.mock.method(process, 'kill', () => {
        signals++
        assert.fail('No controlled live process has an authorized signal target.')
      })
      syncBuiltinESMExports()
      try {
        const owned = startObservedProcess(process.execPath, ['-e', 'public controlled root, never executed'], {
          cwd: root, env: closedEnvironment(root), timeoutMs: 5000, maxBytes: files ? 0 : 1024,
          ...(files ? { privateOutputFiles: { stdout, stderr } } : {}),
        })
        if (!files && !failedSpawn) {
          child.stdout.write('public controlled stdout')
          child.stderr.write('public controlled stderr')
        }
        if (witnessed) {
          await new Promise(resolveTurn => setImmediate(resolveTurn))
          assert.ok(snapshots > 0)
          finish()
        } else if (scenario !== 'in-flight') finish()
        await owned.done
        const cleanupUntil = performance.now() + 2000
        const stopping = owned.close(cleanupUntil)
        const [outcome] = await Promise.allSettled([stopping])
        assert.strictEqual(owned.close(cleanupUntil), stopping)
        assert.ok(snapshots > 0)
        assert.equal(signals, 0)
        if (witnessed || failedSpawn) assert.equal(outcome.status, 'fulfilled')
        else {
          assert.equal(outcome.status, 'rejected', 'An unwitnessed positive root must remain ownership-unknown.')
          assert.ok(nativeFailure('process-ownership-unobservable')(outcome.reason))
          await assert.rejects(stopping, error => error === outcome.reason)
        }
        assert.equal(owned.state.finished, true)
        assert.equal(owned.state.code, failedSpawn ? -2 : 0)
        assert.equal(owned.state.quiesced, witnessed || failedSpawn)
        assert.equal(owned.state.failed, !witnessed)
        if (files) {
          assert.equal(owned.state.stdout, null)
          assert.equal(owned.state.stderr, null)
          assert.equal((await stdout.stat()).size, 0)
          assert.equal((await stderr.stat()).size, 0)
        } else {
          assert.equal(owned.state.stdout.toString(), failedSpawn ? '' : 'public controlled stdout')
          assert.equal(owned.state.stderr.toString(), failedSpawn ? '' : 'public controlled stderr')
        }
      } finally {
        spawning.mock.restore()
        observing.mock.restore()
        signalling.mock.restore()
        syncBuiltinESMExports()
        child.stdout.destroy()
        child.stderr.destroy()
        await stdout?.close()
        await stderr?.close()
      }
    })
  }
}

test('initial full observation starts after setup before return and later reads serialize', async t => {
  const child = Object.assign(new EventEmitter(), {
    pid: 42001, exitCode: null, signalCode: null, stdout: new PassThrough(), stderr: new PassThrough(),
  })
  const reads = [], monitorHandle = {}
  let owned, returned = false, deadlineReady = false, monitorTick, monitorCleared = false
  let automatic = false, activeReads = 0, maximumReads = 0, signals = 0
  const finish = () => {
    if (child.exitCode !== null) return
    child.exitCode = 0
    child.emit('exit', 0)
    child.emit('close', 0)
  }
  const answer = read => {
    assert.equal(read.answered, false)
    read.answered = true
    activeReads--
    read.callback(null, child.exitCode === null ? '42001 1 public-original-root\n' : '')
  }
  const originalTimeout = globalThis.setTimeout
  const timeout = t.mock.method(globalThis, 'setTimeout', (callback, ...args) => {
    if (callback.name === 'terminate') deadlineReady = true
    return originalTimeout(callback, ...args)
  })
  const interval = t.mock.method(globalThis, 'setInterval', (callback, delay) => {
    assert.equal(callback.name, 'remember')
    assert.equal(delay, 100)
    monitorTick = callback
    return monitorHandle
  })
  const clearing = t.mock.method(globalThis, 'clearInterval', handle => {
    assert.strictEqual(handle, monitorHandle)
    monitorCleared = true
  })
  const spawning = t.mock.method(childProcesses, 'spawn', () => child)
  const observing = t.mock.method(childProcesses, 'execFile', (command, args, options, callback) => {
    assert.equal(command, '/bin/ps')
    assert.deepEqual(args, ['-axo', 'pid=,ppid=,lstart='])
    assert.ok(options.timeout > 0 && options.timeout <= 5000)
    const read = {
      callback, answered: false, beforeReturn: !returned,
      setupComplete: deadlineReady && typeof monitorTick === 'function'
        && ['error', 'exit', 'close'].every(event => child.listenerCount(event) === 1)
        && child.stdout.listenerCount('data') === 1 && child.stderr.listenerCount('data') === 1,
    }
    reads.push(read)
    maximumReads = Math.max(maximumReads, ++activeReads)
    if (automatic) queueMicrotask(() => answer(read))
  })
  const signalling = t.mock.method(process, 'kill', () => {
    signals++
    assert.fail('The controlled root exits before shutdown; no signal is authorized.')
  })
  syncBuiltinESMExports()
  try {
    owned = startObservedProcess(process.execPath, ['-e', 'public controlled root, never executed'], {
      cwd: repo, env: closedEnvironment(repo), timeoutMs: 5000, maxBytes: 0,
    })
    const initialReads = reads.length
    returned = true
    await new Promise(resolveTurn => setImmediate(resolveTurn))
    assert.equal(reads.length, 1)
    const second = monitorTick()
    const third = monitorTick()
    await new Promise(resolveTurn => setImmediate(resolveTurn))
    assert.equal(reads.length, 1)
    answer(reads[0])
    await new Promise(resolveTurn => setImmediate(resolveTurn))
    assert.equal(reads.length, 2)
    answer(reads[1])
    await new Promise(resolveTurn => setImmediate(resolveTurn))
    assert.equal(reads.length, 3)
    answer(reads[2])
    await Promise.all([second, third])
    automatic = true
    finish()
    await owned.done
    const cleanupUntil = performance.now() + 2000
    const stopping = owned.close(cleanupUntil)
    await stopping
    assert.strictEqual(owned.close(cleanupUntil), stopping)
    assert.equal(owned.state.quiesced, true)
    assert.equal(owned.state.failed, false)
    assert.equal(monitorCleared, true)
    assert.equal(signals, 0)
    assert.equal(maximumReads, 1)
    assert.equal(reads[0].setupComplete, true)
    assert.ok(reads.slice(1).every(read => !read.beforeReturn))
    t.diagnostic(JSON.stringify({
      kind: 'initial-full-observation-scheduling', initial_reads_before_return: initialReads,
      first_read_before_return: reads[0].beforeReturn, first_read_setup_complete: reads[0].setupComplete,
      maximum_concurrent_full_reads: maximumReads, signals,
    }))
    assert.equal(initialReads, 1, 'The first existing full observation must start before returning its owner.')
    assert.equal(reads[0].beforeReturn, true)
  } finally {
    automatic = true
    finish()
    for (const read of reads.filter(read => !read.answered)) answer(read)
    if (owned && !owned.state.quiesced) await Promise.allSettled([owned.close()])
    spawning.mock.restore()
    observing.mock.restore()
    signalling.mock.restore()
    timeout.mock.restore()
    interval.mock.restore()
    clearing.mock.restore()
    syncBuiltinESMExports()
    child.stdout.destroy()
    child.stderr.destroy()
  }
})

test('genuine fast git reads report ownership refusals without a command exemption', async t => {
  const outcomes = []
  for (const sample of [1, 2, 3]) {
    const owned = startObservedProcess('/usr/bin/git', ['rev-parse', 'HEAD'], {
      cwd: repo, env: closedEnvironment(repo), timeoutMs: 5000,
    })
    await owned.done
    const [closed] = await Promise.allSettled([owned.close()])
    assert.equal(owned.state.code, 0)
    assert.match(owned.state.stdout.toString(), /^[a-f0-9]{40}\n$/)
    assert.equal(owned.state.stderr.length, 0)
    if (closed.status === 'rejected') {
      assert.ok(nativeFailure('process-ownership-unobservable')(closed.reason))
      assert.equal(owned.state.failed, true)
      assert.equal(owned.state.quiesced, false)
    } else {
      assert.equal(owned.state.failed, false)
      assert.equal(owned.state.quiesced, true)
    }
    outcomes.push({
      sample, command_exit: owned.state.code,
      ownership: closed.status === 'fulfilled' ? 'witnessed-quiescence' : 'unobservable-refusal',
    })
  }
  t.diagnostic(JSON.stringify({ kind: 'genuine-quick-git-compatibility', outcomes,
    fixed_samples_all_witnessed: outcomes.every(outcome => outcome.ownership === 'witnessed-quiescence') }))
})

test('a genuine exited dummy root is distinguished from pipe close and its known descendant still stops', async () => {
  const script = [
    'const{spawn}=require("node:child_process");',
    'spawn(process.execPath,["-e",\'process.stdout.write("unit-held-pipe-ready");setInterval(()=>{},1000)\'],{stdio:["ignore",1,2]});',
    'setTimeout(()=>process.exit(0),500);',
  ].join('')
  const owned = startObservedProcess(process.execPath, ['-e', script], {
    cwd: repo, env: closedEnvironment(repo), timeoutMs: 5000,
  })
  await until(() => owned.state.stdout.includes(Buffer.from('unit-held-pipe-ready')))
  await until(() => owned.state.exited)
  assert.equal(owned.state.finished, false)
  await owned.close()
  assert.equal(owned.state.finished, true)
  assert.equal(owned.state.quiesced, true)
  assert.equal(owned.state.failed, false)
})

for (const noisy of [false, true]) {
  test(`standalone isolate files never become parent stream buffers (${noisy ? 'public canary refusal' : 'silent'})`, async t => {
    const { root } = await fixture(t)
    const stdoutPath = join(root, 'unit.stdout')
    const stderrPath = join(root, 'unit.stderr')
    const stdout = await open(stdoutPath, 'wx', 0o600)
    const stderr = await open(stderrPath, 'wx', 0o600)
    t.after(async () => { await stdout.close(); await stderr.close() })
    const child = startObservedProcess(process.execPath, ['-e', noisy
      ? 'process.stdout.write("314159");process.stderr.write("Recover8");setInterval(()=>{},1000)'
      : `process.exitCode=0;${OUTLIVE_FIRST_SNAPSHOT}`], {
      cwd: root, env: closedEnvironment(root), timeoutMs: 5000, maxBytes: 0,
      privateOutputFiles: { stdout, stderr },
    })
    const result = await child.done
    await child.close()
    assert.equal(result.output_mode, 'owned-files')
    assert.equal(result.stdout, null)
    assert.equal(result.stderr, null)
    assert.equal(result.failed, noisy)
    assert.equal(result.stdout_bytes, noisy ? 6 : 0)
    assert.equal(result.stderr_bytes, noisy ? 8 : 0)
    assert.equal((await readFile(stdoutPath)).length, result.stdout_bytes)
    assert.equal((await readFile(stderrPath)).length, result.stderr_bytes)
  })
}

test('bounded output overflow and deadline are failures with bounded owned cleanup', async () => {
  for (const [code, timeoutMs, maxBytes] of [
    ['process.stdout.write("x".repeat(10000)); setInterval(()=>{},1000)', 5000, 128],
    ['setInterval(()=>{},1000)', 30, 128],
  ]) {
    const child = startObservedProcess(process.execPath, ['-e', code], {
      cwd: repo, env: closedEnvironment(repo), timeoutMs, maxBytes,
    })
    await child.done
    await child.close()
    assert.equal(child.state.failed, true)
    assert.equal(child.state.finished, true)
    assert.ok(child.state.stdout.length <= maxBytes)
  }
})

test('the optional controller lifetime reserves the existing10 seconds inside a fixed ceiling', () => {
  assert.deepEqual(native.processExecutionBudget(900000, 901000, 1000), { executionUntil: 891000, stopUntil: 901000 })
  assert.deepEqual(native.processExecutionBudget(900000, 91000, 1000), { executionUntil: 81000, stopUntil: 91000 })
  assert.deepEqual(native.processExecutionBudget(3000, 91000, 1000), { executionUntil: 4000, stopUntil: 91000 })
  assert.deepEqual(native.processExecutionBudget(5000, undefined, 1000), { executionUntil: 6000, stopUntil: Infinity })
  for (const until of [1000, 10999, 11000, 11000.5]) {
    assert.throws(() => native.processExecutionBudget(5000, until, 1000), nativeFailure('process-stop-reserve-unavailable'))
  }
  for (const until of [null, NaN, Infinity, -1, Date.now() + 900000, 901001]) {
    assert.throws(() => native.processExecutionBudget(5000, until, 1000), nativeFailure('invalid-process-lifetime-deadline'))
  }
})

test('insufficient controller reserve refuses spawn instead of minting more stop time', t => {
  const spawning = t.mock.method(childProcesses, 'spawn', () => assert.fail('An expired reserve must not spawn.'))
  syncBuiltinESMExports()
  try {
    for (const stopUntil of [performance.now() - 1, performance.now() + 9000]) {
      assert.throws(() => startObservedProcess(process.execPath, ['-e', ''], {
        cwd: repo, env: closedEnvironment(repo), timeoutMs: 5000, stopUntil,
      }), nativeFailure('process-stop-reserve-unavailable'))
    }
    assert.equal(spawning.mock.callCount(), 0)
  } finally { spawning.mock.restore(); syncBuiltinESMExports() }
})

for (const [trigger, lateNow, stopUntil] of [
  ['timeout', 15000, 16000], ['timeout', 17000, 16000], ['output', 17000, 16000], ['timeout', 17000, undefined],
]) {
  test(`controlled ${trigger} preserves ${stopUntil ?? 'ordinary'} process timing at${lateNow}`, async t => {
    let now = 1000, deadlineCallback, live = true
    const reads = [], signals = []
    const child = Object.assign(new EventEmitter(), {
      pid: 42001, exitCode: null, signalCode: null, stdout: new PassThrough(), stderr: new PassThrough(),
    })
    const finish = () => {
      live = false
      child.exitCode = 0
      child.emit('exit', 0)
      child.emit('close', 0)
    }
    t.mock.method(performance, 'now', () => now)
    t.mock.method(globalThis, 'setTimeout', (callback, delay) => {
      if (callback.name === 'terminate') { assert.equal(delay, stopUntil === undefined ? 5000 : 4970); deadlineCallback = callback }
      return { unref() {} }
    })
    t.mock.method(globalThis, 'clearTimeout', () => {})
    t.mock.method(globalThis, 'setInterval', () => ({}))
    t.mock.method(globalThis, 'clearInterval', () => {})
    t.mock.method(childProcesses, 'spawn', () => { now += 30; return child })
    t.mock.method(childProcesses, 'execFile', (command, args, options, callback) => {
      assert.equal(command, '/bin/ps')
      reads.push({ now, timeout: options.timeout })
      callback(null, live ? '42001 1 public-controlled-owner-stamp\n' : '')
    })
    t.mock.method(process, 'kill', (pid, signal) => {
      assert.equal(pid, child.pid)
      signals.push(signal)
      finish()
      return true
    })
    syncBuiltinESMExports()
    try {
      const owned = startObservedProcess(process.execPath, ['-e', 'public controlled process, never executed'], {
        cwd: repo, env: closedEnvironment(repo), timeoutMs: stopUntil === undefined ? 5000 : 900000, stopUntil, maxBytes: 0,
      })
      await new Promise(resolveTurn => setImmediate(resolveTurn))
      assert.equal(typeof deadlineCallback, 'function')
      now = lateNow
      if (trigger === 'timeout') deadlineCallback()
      else child.stdout.write('public-overflow')
      if (stopUntil === undefined || lateNow < stopUntil) {
        await owned.close()
        assert.equal(owned.state.quiesced, true)
        assert.deepEqual(signals, ['SIGTERM'])
        assert.ok(reads.some(read => read.now === lateNow))
        assert.ok(reads.filter(read => read.now === lateNow)
          .every(read => read.timeout <= (stopUntil === undefined ? 10000 : stopUntil - lateNow)))
      } else {
        await assert.rejects(() => owned.close(), nativeFailure('owned-process-cleanup-deadline'))
        assert.equal(owned.state.quiesced, false)
        assert.deepEqual(signals, [])
        assert.ok(reads.every(read => read.now < lateNow))
      }
      assert.equal(owned.state.failed, true)
    } finally {
      finish()
      child.stdout.destroy()
      child.stderr.destroy()
      t.mock.restoreAll()
      syncBuiltinESMExports()
    }
  })
}

test('owned termination never kills an unrelated sibling process', async () => {
  const spectator = spawn(process.execPath, ['-e', 'setInterval(()=>{},1000)'], { stdio: 'ignore' })
  const stopped = new Promise(resolve => spectator.once('close', resolve))
  try {
    const child = startObservedProcess(process.execPath, ['-e', 'setInterval(()=>{},1000)'], {
      cwd: repo, env: closedEnvironment(repo), timeoutMs: 1000,
    })
    await child.close()
    assert.equal(spectator.exitCode, null)
    assert.equal(spectator.signalCode, null)
    assert.doesNotThrow(() => process.kill(spectator.pid, 0))
  } finally {
    spectator.kill('SIGTERM')
    await stopped
  }
})

test('frontend rejects unsupported caller overrides before any build or process launch', async () => {
  await assert.rejects(() => startOwnedNativeFrontend({
    origin: 'https://localhost', runtimePath: '/not-an-owned-runtime',
    publicCaPath: '/none', frontSecret: 'p'.repeat(32), qualifiedWiringSha: 'a'.repeat(40),
    onPhase() {}, command: 'unapproved',
  }), nativeFailure('invalid-frontend-input'))
})

test('fixed-root accounting rejects path selectors without inspecting caller-controlled roots', async () => {
  assert.throws(() => getFrontendOutputRevision('/other'), nativeFailure('invalid-frontend-inventory-input'))
  assert.throws(() => inspectFrontendOutputs('/other'), nativeFailure('invalid-frontend-inventory-input'))
  await assert.rejects(() => scanFrontendOutputs([], '/other'), nativeFailure('invalid-frontend-private-values'))
})

test('the existing individual frontend budgets accept exact limits and reject each one-over limit', () => {
  assert.doesNotThrow(() => native.outputBudget(100000, 2147483648, 64))
  for (const vector of [[100001, 0, 0], [1, 2147483649, 0], [1, 0, 65],
    [-1, 0, 0], [1, -1, 0], [1, 0, -1], [1.5, 0, 0], [1, Infinity, 0]]) {
    assert.throws(() => native.outputBudget(...vector), nativeFailure('frontend-backup-budget'))
  }
})

test('combined outside-root budget refuses cap-plus-one without raising the individual guards', () => {
  assert.doesNotThrow(() => native.combinedOutputBudget(12000, 268435456))
  for (const vector of [[12001, 0], [1, 268435457], [-1, 0], [1, -1], [1.5, 0], [1, Infinity]]) {
    assert.throws(() => native.combinedOutputBudget(...vector), nativeFailure('frontend-output-budget'))
  }
})

test('inventory distinguishes absent outputs from empty files and directories', async t => {
  const { root } = await fixture(t)
  const before = await native.inspectOutputRoots(root)
  assert.equal(before.entries, 0)
  assert.equal(before.bytes, 0)
  assert.deepEqual(before.outputs.map(value => value.present), [false, false, false, false])
  assert.equal(before.schema_version, 2)
  assert.equal(before.runtime, null)
  assert.equal(before.dist_alias, null)
  await mkdir(join(root, 'client/.nuxt'))
  await writeFile(join(root, 'client/data/seo/lastmod.generated.json'), '')
  const after = await native.inspectOutputRoots(root)
  assert.deepEqual(after.outputs.map(value => [value.present, value.entries, value.bytes]),
    [[true, 1, 0], [false, 0, 0], [true, 1, 0], [false, 0, 0]])
  assert.equal(Object.isFrozen(after), true)
  assert.equal(Object.isFrozen(after.outputs), true)
  assert.equal(after.outputs.every(Object.isFrozen), true)
})

test('outside inventory counts each fixed root once, including exact link bytes but not moved backups', async t => {
  const { root, runtime } = await fixture(t)
  await mkdir(join(root, 'client/.nuxt'))
  await mkdir(join(root, 'client/.output'))
  await writeFile(join(root, 'client/.nuxt/old'), 'abc')
  await writeFile(join(root, 'client/.output/old'), 'defgh')
  await writeFile(join(root, 'client/data/seo/lastmod.generated.json'), 'ij')
  const before = await native.inspectOutputRoots(root)
  assert.equal(before.bytes, 10)
  assert.equal(before.entries, 5)
  const lease = await claimFrontendOutputs(root, runtime.path)
  await writeFile(join(root, 'client/.nuxt/new'), 'k')
  await writeFile(join(root, 'client/.output/new'), 'lm')
  const during = await native.inspectOutputRoots(root)
  assert.equal(during.bytes, 3 + Buffer.byteLength(await readlink(join(root, 'client/dist'))))
  assert.equal(during.entries, 6)
  assert.equal(during.dist_alias.owned, true)
  assert.equal(during.runtime.id, runtime.id)
  assert.equal(during.runtime.dist_backup, null)
  assert.ok(during.revision > before.revision)
  assert.equal(during.transitioning, false)
  assert.equal(await readFile(join(runtime.path, 'frontend-outputs/0/old'), 'utf8'), 'abc')
  await lease.close()
  const after = await native.inspectOutputRoots(root)
  assert.equal(after.bytes, 10)
  assert.equal(after.entries, 5)
  assert.ok(after.revision > during.revision)
})

test('an ownership transition is explicit and cannot be reported as zero inventory', async t => {
  const { root } = await fixture(t)
  const before = getFrontendOutputRevision()
  let release
  const changing = native.outputTransition(() => new Promise(resolve => { release = resolve }))
  try {
    assert.equal(getFrontendOutputRevision().transitioning, true)
    await assert.rejects(() => native.inspectOutputRoots(root), nativeFailure('frontend-output-transition'))
  } finally { release(); await changing }
  const after = await native.inspectOutputRoots(root)
  assert.equal(after.transitioning, false)
  assert.equal(after.revision, before.revision + 2)
})

test('partial claim failure restores already-moved outputs without touching the invalid root', async t => {
  const { root, runtime } = await fixture(t)
  await mkdir(join(root, 'client/.nuxt'))
  await writeFile(join(root, 'client/.nuxt/prior'), 'retained original')
  await writeFile(join(root, 'client/.output'), 'not a directory')
  const before = getFrontendOutputRevision().revision
  await assert.rejects(() => claimFrontendOutputs(root, runtime.path), nativeFailure('unsafe-frontend-output'))
  assert.equal(await readFile(join(root, 'client/.nuxt/prior'), 'utf8'), 'retained original')
  assert.equal(await readFile(join(root, 'client/.output'), 'utf8'), 'not a directory')
  assert.equal(getFrontendOutputRevision().transitioning, false)
  assert.ok(getFrontendOutputRevision().revision > before)
})

test('inspection rejects a nested link and an unknown claimed-root replacement', async t => {
  const { root, runtime } = await fixture(t)
  const lease = await claimFrontendOutputs(root, runtime.path)
  await writeFile(join(root, 'untouched'), 'keep')
  await symlink(join(root, 'untouched'), join(root, 'client/.nuxt/link'))
  await assert.rejects(() => native.inspectOutputRoots(root), nativeFailure('unsafe-frontend-output'))
  await rm(join(root, 'client/.nuxt/link'))
  const output = join(root, 'client/.output')
  await rename(output, join(root, 'known-owned-output'))
  await mkdir(output)
  await assert.rejects(() => native.inspectOutputRoots(root), nativeFailure('frontend-output-replaced'))
  await rm(output, { recursive: true })
  await rename(join(root, 'known-owned-output'), output)
  await lease.close()
  assert.equal(await readFile(join(root, 'untouched'), 'utf8'), 'keep')
})

test('private generated-output comparisons cover short raw and encoded values across stream boundaries', async t => {
  const { root } = await fixture(t)
  await mkdir(join(root, 'client/.nuxt'))
  const path = join(root, 'client/.nuxt/generated')
  for (const value of ['314159', 'Recover8']) {
    const needles = secretVariants(value).map(variant => Buffer.from(variant))
    for (const variant of secretVariants(value)) {
      await writeFile(path, `${'x'.repeat(65534)}${variant}tail`)
      await assert.rejects(() => native.inspectOutputRoots(root, needles), nativeFailure('frontend-private-output'))
    }
  }
  await writeFile(path, 'public generated bytes')
  const clean = await native.inspectOutputRoots(root, [Buffer.from('314159')])
  assert.equal(clean.bytes, 22)
})

test('private generated-output scans include file names, not only file contents', async t => {
  const { root } = await fixture(t)
  await mkdir(join(root, 'client/.nuxt'))
  await writeFile(join(root, 'client/.nuxt/314159.js'), 'public content')
  await assert.rejects(() => native.inspectOutputRoots(root, [Buffer.from('314159')]),
    nativeFailure('frontend-private-output'))
})

const origin = 'https://localhost:9443'
const publicConfig = () => ({
  public: {
    mcp: { enabled: true, approvalsEnabled: true, issuer: origin, resource: `${origin}/mcp` },
    apiBase: `${origin}/api`, appUrl: origin, env: 'local',
    audit: { tracking: true }, journey: { enabled: true, replay: false },
    localActorMode: 'false', defaultLocale: 'he', defaultDirection: 'rtl',
  },
  app: { buildAssetsDir: '/_nuxt/', cdnURL: '' },
})
const document = (config = publicConfig(), handoff = MCP_HANDOFF_SCRIPT) =>
  `<html><head><script>${handoff}</script><link rel="stylesheet" href="/_nuxt/app.css"><link rel="modulepreload" href="/_nuxt/app.js"><script type="module" src="/_nuxt/app.js"></script></head><body><script>window.__NUXT__={};window.__NUXT__.config=${JSON.stringify(config)};</script></body></html>`

test('reads actual static Nuxt public config and emitted assets without evaluating JavaScript', () => {
  const result = readFrontendDocument(document(), origin)
  assert.deepEqual(result.assets, [
    { path: '/_nuxt/app.css', type: 'css' }, { path: '/_nuxt/app.js', type: 'javascript' },
  ])
  assert.equal(result.public_config, true)
  assert.equal(result.private_head, true)
  assert.equal(Object.isFrozen(result.assets), true)
  assert.doesNotThrow(() => readFrontendDocument(document(publicConfig(), MCP_HANDOFF_SCRIPT.replaceAll('\n', '\n  ')), origin))
  const parsed = native.readEmittedConfig('window.__NUXT__={};window.__NUXT__.config={public:{optional:void 0,number:-2,values:[true,null,"x"]},app:{}}')
  assert.equal(parsed.public.optional, undefined)
  assert.equal(parsed.public.number, -2)
})

test('rejects executable, accessor, prototype, duplicate, sparse and extra emitted config', () => {
  for (const source of ['(()=>{throw 1})()', '{get value(){return 1}}', '{__proto__:{}}',
    '{["value"]:1}', '{value:1,value:2}', '{items:[,]}', '{value:/x/}', '{value:NaN}', '{};doNotRun()']) {
    assert.throws(() => native.readEmittedConfig(`window.__NUXT__={};window.__NUXT__.config=${source}`),
      nativeFailure('frontend-config-shape-invalid'))
  }
})

test('effective public flags retain product audit, journey, Hebrew and exact MCP versus API routing', () => {
  for (const mutate of [
    value => { value.public.mcp.enabled = false },
    value => { value.public.mcp.approvalsEnabled = false },
    value => { value.public.mcp.resource = `${origin}/api/mcp` },
    value => { value.public.apiBase = origin },
    value => { value.public.audit.tracking = false },
    value => { value.public.journey.enabled = false },
    value => { value.public.journey.replay = true },
    value => { value.public.localActorMode = 'true' },
    value => { value.public.defaultDirection = 'ltr' },
    value => { value.apiSecret = 'must not become public' },
  ]) {
    const config = publicConfig()
    mutate(config)
    assert.throws(() => readFrontendDocument(document(config), origin), nativeFailure('frontend-public-config-invalid'))
  }
})

test('rejects changed or late handoff and foreign assets without trusting an arbitrary HTML URL', () => {
  assert.throws(() => readFrontendDocument(document(publicConfig(), MCP_HANDOFF_SCRIPT.replace('capturedAt = Date.now()', 'capturedAt = 0')), origin),
    nativeFailure('frontend-handoff-source-invalid'))
  assert.throws(() => readFrontendDocument(document().replace('<head>', '<head><script>doNotRun()</script>'), origin),
    nativeFailure('frontend-handoff-order-invalid'))
  assert.throws(() => readFrontendDocument(document().replaceAll('/_nuxt/app.js', 'https://elsewhere.test/app.js'), origin),
    nativeFailure('frontend-asset-route-invalid'))
})

test('individual inspection budget failure remains failed after the file shrinks', async t => {
  const { root } = await fixture(t)
  await mkdir(join(root, 'client/.nuxt'))
  const path = join(root, 'client/.nuxt/file')
  await writeFile(path, 'small')
  const original = fs.lstat
  const mock = t.mock.method(fs, 'lstat', async target => {
    const actual = await original(target)
    if (target === path) Object.defineProperty(actual, 'size', { value: 2147483649 })
    return actual
  })
  syncBuiltinESMExports()
  try {
    await assert.rejects(() => native.checkedOutputInspection(root), nativeFailure('frontend-backup-budget'))
  } finally { mock.mock.restore(); syncBuiltinESMExports() }
  await assert.rejects(() => native.checkedOutputInspection(root), nativeFailure('frontend-backup-budget'))
})

const pause = () => {
  let release
  const promise = new Promise(resolve => { release = resolve })
  return { promise, release }
}
async function until(predicate) {
  const deadline = Date.now() + 5000
  while (!predicate() && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 10))
  assert.equal(predicate(), true)
}
async function ownedUnitOutputs(root, runtime, owner) {
  owner.finalScan = async () => {
    await native.inspectOutputRoots(root)
    await native.inspectGeneratedOutputs(owner, [])
  }
  owner.lease = await native.claimFrontendOutputLease(root, runtime.path, owner)
}
const unitProcess = owner => native.startFrontendProcess(owner, process.execPath,
  ['-e', 'process.stdout.write("unit-ready");setInterval(()=>{},1000)'],
  { cwd: repo, env: closedEnvironment(repo), timeoutMs: 5000 })

test('exact start Promise is owned synchronously and cancellation before first await runs no initializer', async () => {
  let calls = 0
  const starting = native.createOwnedFrontendStart(() => { calls++; return { kind: 'unit-only-handle' } })
  const closing = closeOwnedNativeFrontend(starting)
  assert.strictEqual(closeOwnedNativeFrontend(starting), closing)
  await closing
  await assert.rejects(starting, nativeFailure('frontend-start-cancelled'))
  assert.equal(calls, 0)
  const wrapped = starting.catch(() => undefined)
  for (const input of [wrapped, Promise.resolve(), {}, null, undefined]) {
    await assert.rejects(() => closeOwnedNativeFrontend(input), nativeFailure('frontend-start-owner-mismatch'))
  }
  await assert.rejects(() => closeOwnedNativeFrontend(starting, {}), nativeFailure('frontend-start-owner-mismatch'))
})

for (const action of ['close', 'retain', 'invalid-retain']) {
  test(`pending Git input cancels synchronously before ${action} cleanup`, async () => {
    let cancelled = false, closeCalls = 0
    const state = { finished: false, quiesced: false }
    const starting = native.createOwnedFrontendStart(owner => {
      owner.processes.add({
        state,
        cancelPendingExec() { cancelled = true },
        close() {
          closeCalls++
          state.finished = true
          state.quiesced = true
          return Promise.resolve()
        },
      })
      return { kind: 'controlled-pending-git-owner' }
    })
    await starting
    const closing = action === 'close' ? closeOwnedNativeFrontend(starting)
      : stopOwnedNativeFrontend(starting, action === 'retain' ? performance.now() + 1000 : NaN)
    const immediate = { cancelled, closeCalls }
    const [outcome] = await Promise.allSettled([closing])
    assert.deepEqual(immediate, { cancelled: true, closeCalls: 0 })
    assert.equal(outcome.status, action === 'invalid-retain' ? 'rejected' : 'fulfilled')
    if (action === 'invalid-retain') {
      assert.ok(nativeFailure('invalid-frontend-cleanup-deadline')(outcome.reason))
      assert.equal(closeCalls, 0)
    }
  })
}

test('cancellation during an actual partial output claim waits for ownership bookkeeping and restores once', async t => {
  const { root, runtime } = await fixture(t)
  await mkdir(join(root, 'client/.nuxt'))
  await writeFile(join(root, 'client/.nuxt/original'), 'prior public fixture')
  const originalRename = fs.rename
  let starting
  let closing
  const mock = t.mock.method(fs, 'rename', async (from, to) => {
    await originalRename(from, to)
    if (from === join(root, 'client/.nuxt')) closing = closeOwnedNativeFrontend(starting)
  })
  syncBuiltinESMExports()
  try {
    starting = native.createOwnedFrontendStart(async owner => {
      await ownedUnitOutputs(root, runtime, owner)
      assert.fail('A cancelled partial claim must not publish.')
    })
    await assert.rejects(starting, nativeFailure('frontend-start-cancelled'))
    await closing
    assert.equal(await readFile(join(root, 'client/.nuxt/original'), 'utf8'), 'prior public fixture')
    assert.equal(getFrontendOutputRevision().transitioning, false)
  } finally { mock.mock.restore(); syncBuiltinESMExports() }
})

test('pending build cancellation stops its owned dummy writer before quiescence and restoration', async t => {
  const { root, runtime } = await fixture(t)
  await mkdir(join(root, 'client/.nuxt'))
  await writeFile(join(root, 'client/.nuxt/original'), 'before unit writer')
  let owner
  let afterBuild = 0
  const starting = native.createOwnedFrontendStart(async current => {
    owner = current
    await ownedUnitOutputs(root, runtime, owner)
    await native.commandOutput(process.execPath,
      ['-e', 'process.stdout.write("unit-ready");setInterval(()=>{},1000)'],
      { cwd: repo, env: closedEnvironment(repo), timeoutMs: 5000 }, owner)
    afterBuild++
    return { kind: 'unit-only-handle' }
  })
  await until(() => owner?.processes.size === 1
    && [...owner.processes][0].state.stdout.includes(Buffer.from('unit-ready')))
  await closeOwnedNativeFrontend(starting)
  await assert.rejects(starting, nativeFailure('frontend-start-cancelled'))
  assert.equal(afterBuild, 0)
  assert.equal([...owner.processes].every(process => process.state.finished), true)
  assert.equal(await readFile(join(root, 'client/.nuxt/original'), 'utf8'), 'before unit writer')
})

test('the Vue-to-Nitro boundary is fenced and cannot spawn after a pending close', async () => {
  const boundary = pause()
  let owner
  let reached = false
  const starting = native.createOwnedFrontendStart(async current => {
    owner = current
    await native.commandOutput(process.execPath, ['-e', `process.stdout.write("unit-stage-complete");${OUTLIVE_FIRST_SNAPSHOT}`],
      { cwd: repo, env: closedEnvironment(repo), timeoutMs: 5000 }, owner)
    reached = true
    await boundary.promise
    unitProcess(owner)
    assert.fail('No late process can start after cancellation.')
  })
  await until(() => reached)
  const closing = closeOwnedNativeFrontend(starting)
  boundary.release()
  await closing
  await assert.rejects(starting, nativeFailure('frontend-start-cancelled'))
  assert.equal(owner.processes.size, 1)
})

test('resolved handle and pending-start close share one closure and wait for the owned process tree', async t => {
  const { root, runtime } = await fixture(t)
  let owner
  let finalScans = 0
  const starting = native.createOwnedFrontendStart(async current => {
    owner = current
    await ownedUnitOutputs(root, runtime, owner)
    const process = unitProcess(owner)
    await until(() => process.state.stdout.includes(Buffer.from('unit-ready')))
    owner.finalScan = async () => {
      assert.equal(process.state.finished, true)
      finalScans++
      await native.inspectOutputRoots(root)
    }
    return { kind: 'unit-only-handle', close: () => native.closeFrontendOwner(owner) }
  })
  const handle = await starting
  const closing = handle.close()
  assert.strictEqual(closeOwnedNativeFrontend(starting), closing)
  await closing
  await handle.close()
  assert.equal(finalScans, 1)
  assert.equal(owner.closed, true)
  assert.equal([...owner.processes][0].state.finished, true)
})

test('late startup completion after cancellation never publishes an already-closing handle', async () => {
  const late = pause()
  let entered = false
  const starting = native.createOwnedFrontendStart(async () => {
    entered = true
    await late.promise
    return { kind: 'must-never-publish' }
  })
  await until(() => entered)
  const closing = closeOwnedNativeFrontend(starting)
  late.release()
  await closing
  await assert.rejects(starting, nativeFailure('frontend-start-cancelled'))
})

test('preserves startup failure and reports independent cleanup failure without replacing either', async () => {
  const original = new NativeHarnessFailure('unit-original-start-failure')
  const cleanup = new NativeHarnessFailure('unit-cleanup-failure')
  let closed = 0
  const starting = native.createOwnedFrontendStart(async owner => {
    owner.lease = { close: async () => { closed++; throw cleanup } }
    owner.finalScan = async () => undefined
    throw original
  })
  await assert.rejects(starting, error => error === original && error.cleanupCode === cleanup.code)
  await assert.rejects(() => closeOwnedNativeFrontend(starting), error => error === cleanup)
  assert.equal(closed, 1)
})

test('retain-stop rejects foreign handles without adopting them or disturbing the genuine owner', async () => {
  let owner
  const starting = native.createOwnedFrontendStart(current => { owner = current; return { kind: 'unit-only-handle' } })
  await starting
  for (const handle of [Promise.resolve(), starting.then(value => value), {}, null, undefined]) {
    await assert.rejects(() => stopOwnedNativeFrontend(handle, performance.now() + 1000),
      nativeFailure('frontend-start-owner-mismatch'))
  }
  assert.equal(owner.retained, false)
  assert.equal(owner.cancelled, false)
  await closeOwnedNativeFrontend(starting)
  await assert.rejects(() => stopOwnedNativeFrontend(starting, performance.now() + 1000),
    nativeFailure('frontend-already-disposed'))
})

test('a known owner latches retention before invalid deadline rejection and cannot fall through normal close', async () => {
  for (const deadline of [undefined, NaN, Infinity, -1, 0, '1000', Date.now(), performance.now() + 900000]) {
    let owner, released = 0
    const starting = native.createOwnedFrontendStart(current => {
      owner = current
      owner.afterClose = () => { released++ }
      return { kind: 'unit-only-handle' }
    })
    await starting
    const stopping = stopOwnedNativeFrontend(starting, deadline)
    assert.equal(owner.retained, true)
    assert.equal(owner.cancelled, true)
    await assert.rejects(stopping, nativeFailure('invalid-frontend-cleanup-deadline'))
    await assert.rejects(() => closeOwnedNativeFrontend(starting), nativeFailure('invalid-frontend-cleanup-deadline'))
    assert.strictEqual(stopOwnedNativeFrontend(starting, performance.now() + 1000), stopping)
    assert.equal(released, 0)
    assert.equal(owner.closed, false)
  }
})

test('retain-stop before initialization fences startup and makes normal close explicitly retained', async () => {
  let initialized = 0
  const starting = native.createOwnedFrontendStart(() => { initialized++; return { kind: 'forbidden-unit-handle' } })
  const until = performance.now() + 2000
  const stopping = stopOwnedNativeFrontend(starting, until)
  assert.strictEqual(stopOwnedNativeFrontend(starting, until), stopping)
  await stopping
  await assert.rejects(starting, nativeFailure('frontend-start-cancelled'))
  await assert.rejects(() => stopOwnedNativeFrontend(starting, Infinity), nativeFailure('invalid-frontend-cleanup-deadline'))
  await assert.rejects(() => closeOwnedNativeFrontend(starting), nativeFailure('frontend-retained'))
  assert.equal(initialized, 0)
})

test('retain-stop stops the real owned dummy writer but never scans, restores, unlocks or releases registrations', async t => {
  const { root, runtime } = await fixture(t)
  await mkdir(join(root, 'client/.nuxt'))
  await writeFile(join(root, 'client/.nuxt/original'), 'public original retained bytes')
  let owner, writer, scans = 0, released = 0
  const registered = new Set(['public-retained-comparison-value'])
  const starting = native.createOwnedFrontendStart(async current => {
    owner = current
    await ownedUnitOutputs(root, runtime, owner)
    owner.finalScan = async () => { scans++ }
    owner.afterClose = () => { released++; registered.clear() }
    writer = unitProcess(owner)
    await until(() => writer.state.stdout.includes(Buffer.from('unit-ready')))
    return { kind: 'unit-only-handle' }
  })
  await starting
  const deadline = performance.now() + 2000
  const stopping = stopOwnedNativeFrontend(starting, deadline)
  await stopping
  assert.equal(writer.state.finished, true)
  assert.equal(writer.state.quiesced, true)
  assert.equal(owner.retained, true)
  assert.equal(owner.closed, false)
  assert.equal(scans, 0)
  assert.equal(released, 0)
  assert.equal(registered.size, 1)
  assert.equal(await readFile(join(runtime.path, 'frontend-outputs/0/original'), 'utf8'), 'public original retained bytes')
  assert.equal((await lstat(join(root, '.e2e/mcp-native-frontend.lock'))).isFile(), true)
  await assert.rejects(() => owner.lease.close(), nativeFailure('frontend-retained'))
  await assert.rejects(() => closeOwnedNativeFrontend(starting), nativeFailure('frontend-retained'))
  await assert.rejects(() => claimFrontendOutputs(root, runtime.path), nativeFailure('frontend-output-lock-held'))
  assert.strictEqual(stopOwnedNativeFrontend(starting, deadline), stopping)
})

test('retained pending startup waits for genuine quiescence and rejects late spawn without restoration', async t => {
  const { root, runtime } = await fixture(t)
  const deferred = pause()
  let owner, writer, settled = false, released = 0
  const starting = native.createOwnedFrontendStart(async current => {
    owner = current
    await ownedUnitOutputs(root, runtime, owner)
    owner.afterClose = () => { released++ }
    writer = unitProcess(owner)
    await deferred.promise
    unitProcess(owner)
    assert.fail('No process may start after retained cancellation.')
  })
  await until(() => writer?.state.stdout.includes(Buffer.from('unit-ready')))
  const stopping = stopOwnedNativeFrontend(starting, performance.now() + 2000)
  stopping.then(() => { settled = true })
  await until(() => writer.state.finished)
  assert.equal(settled, false)
  deferred.release()
  await stopping
  await assert.rejects(starting, nativeFailure('frontend-start-cancelled'))
  assert.equal(owner.processes.size, 1)
  assert.equal(released, 0)
  assert.equal(owner.closed, false)
})

test('retain-stop racing a prior normal close prevents its later restoration and registration release', async t => {
  const { root, runtime } = await fixture(t)
  const scan = pause()
  let owner, scanning = false, released = 0
  const starting = native.createOwnedFrontendStart(async current => {
    owner = current
    await ownedUnitOutputs(root, runtime, owner)
    owner.finalScan = async () => { scanning = true; await scan.promise }
    owner.afterClose = () => { released++ }
    return { kind: 'unit-only-handle' }
  })
  await starting
  const closing = closeOwnedNativeFrontend(starting)
  await until(() => scanning)
  const stopping = stopOwnedNativeFrontend(starting, performance.now() + 2000)
  scan.release()
  await assert.rejects(closing, nativeFailure('frontend-retained'))
  await stopping
  assert.equal(released, 0)
  assert.equal(owner.closed, false)
  assert.equal((await lstat(join(root, '.e2e/mcp-native-frontend.lock'))).isFile(), true)
})

test('retain-stop during a genuine partial output claim keeps the original in its owned backup', async t => {
  const { root, runtime } = await fixture(t)
  await mkdir(join(root, 'client/.nuxt'))
  await writeFile(join(root, 'client/.nuxt/original'), 'public partial-claim original')
  const originalRename = fs.rename
  let starting, stopping
  const mock = t.mock.method(fs, 'rename', async (from, to) => {
    await originalRename(from, to)
    if (from === join(root, 'client/.nuxt')) stopping = stopOwnedNativeFrontend(starting, performance.now() + 2000)
  })
  syncBuiltinESMExports()
  try {
    starting = native.createOwnedFrontendStart(async owner => {
      await ownedUnitOutputs(root, runtime, owner)
      assert.fail('A retained partial initializer cannot publish.')
    })
    await assert.rejects(starting, nativeFailure('frontend-start-cancelled'))
    await stopping
    await assert.rejects(() => lstat(join(root, 'client/.nuxt')), { code: 'ENOENT' })
    assert.equal(await readFile(join(runtime.path, 'frontend-outputs/0/original'), 'utf8'), 'public partial-claim original')
    assert.equal((await lstat(join(root, '.e2e/mcp-native-frontend.lock'))).isFile(), true)
    assert.equal(getFrontendOutputRevision().transitioning, false)
  } finally { mock.mock.restore(); syncBuiltinESMExports() }
})

test('retention arriving after disposal began reports partial uncertainty and preserves remaining originals', async t => {
  const { root, runtime } = await fixture(t)
  await mkdir(join(root, 'client/.nuxt'))
  await writeFile(join(root, 'client/.nuxt/original'), 'public original after disposal race')
  const deletion = pause()
  const originalUnlink = fs.unlink
  let owner, entered = false, released = 0
  const mock = t.mock.method(fs, 'unlink', async path => {
    if (path === join(root, 'client/dist')) { entered = true; await deletion.promise }
    return originalUnlink(path)
  })
  syncBuiltinESMExports()
  try {
    const starting = native.createOwnedFrontendStart(async current => {
      owner = current
      await ownedUnitOutputs(root, runtime, owner)
      owner.afterClose = () => { released++ }
      return { kind: 'unit-only-handle' }
    })
    await starting
    const closing = closeOwnedNativeFrontend(starting)
    await until(() => entered)
    const stopping = stopOwnedNativeFrontend(starting, performance.now() + 2000)
    deletion.release()
    await assert.rejects(closing, nativeFailure('frontend-retained'))
    await assert.rejects(stopping, nativeFailure('frontend-retained-after-disposal'))
    assert.equal(owner.retained, true)
    assert.equal(released, 0)
    assert.equal(await readFile(join(runtime.path, 'frontend-outputs/0/original'), 'utf8'), 'public original after disposal race')
    assert.equal((await lstat(join(root, '.e2e/mcp-native-frontend.lock'))).isFile(), true)
  } finally { mock.mock.restore(); syncBuiltinESMExports() }
})

test('a rejected owned stop still attempts every other tracked writer and cannot fall back to normal close', async t => {
  const { root, runtime } = await fixture(t)
  const original = new NativeHarnessFailure('unit-first-stop-failure')
  let owner, writer, attempts = 0, restored = 0, released = 0
  const starting = native.createOwnedFrontendStart(async current => {
    owner = current
    await ownedUnitOutputs(root, runtime, owner)
    owner.lease = { close: async () => { restored++ } }
    owner.afterClose = () => { released++ }
    owner.processes.add({ state: { finished: false, quiesced: false }, close: async () => { attempts++; throw original } })
    writer = unitProcess(owner)
    await until(() => writer.state.stdout.includes(Buffer.from('unit-ready')))
    return { kind: 'unit-only-handle' }
  })
  await starting
  await assert.rejects(() => stopOwnedNativeFrontend(starting, performance.now() + 2000), error => error === original)
  assert.equal(attempts, 1)
  assert.equal(writer.state.finished, true)
  assert.equal(writer.state.quiesced, true)
  assert.equal(restored, 0)
  assert.equal(released, 0)
  await assert.rejects(() => closeOwnedNativeFrontend(starting), error => error === original)
  assert.equal(owner.retained, true)
})

test('never-quiescent startup expires retained; later resolution cannot restore or publish', async () => {
  const deferred = pause()
  let owner, entered = false, disposed = 0
  const starting = native.createOwnedFrontendStart(async current => {
    owner = current
    owner.lease = { close: async () => { disposed++ } }
    owner.finalScan = async () => { disposed++ }
    owner.afterClose = () => { disposed++ }
    entered = true
    await deferred.promise
    return { kind: 'forbidden-unit-handle' }
  })
  await until(() => entered)
  await assert.rejects(() => stopOwnedNativeFrontend(starting, performance.now() + 25),
    nativeFailure('frontend-cleanup-deadline'))
  assert.equal(disposed, 0)
  deferred.release()
  await assert.rejects(starting, nativeFailure('frontend-start-cancelled'))
  await assert.rejects(() => closeOwnedNativeFrontend(starting), nativeFailure('frontend-cleanup-deadline'))
  assert.equal(owner.closed, false)
  assert.equal(disposed, 0)
})

test('repeated retained stops can tighten but never restart the same absolute cleanup clock', async () => {
  const deferred = pause()
  let owner, entered = false
  const starting = native.createOwnedFrontendStart(async current => { owner = current; entered = true; await deferred.promise })
  await until(() => entered)
  const stopping = stopOwnedNativeFrontend(starting, performance.now() + 2000)
  const tighter = performance.now() + 25
  assert.strictEqual(stopOwnedNativeFrontend(starting, tighter), stopping)
  assert.strictEqual(stopOwnedNativeFrontend(starting, performance.now() + 4000), stopping)
  assert.equal(owner.cleanupClock.until, tighter)
  await assert.rejects(stopping, nativeFailure('frontend-cleanup-deadline'))
  deferred.release()
  await assert.rejects(starting, nativeFailure('frontend-start-cancelled'))
  assert.equal(owner.retained, true)
})

test('retain-stop intersects an already-established Nitro deadline without a fresh allowance', async () => {
  const deferred = pause()
  let owner, entered = false
  const starting = native.createOwnedFrontendStart(async current => {
    owner = current
    owner.nitroDeadline = performance.now() + 40
    entered = true
    await deferred.promise
  })
  await until(() => entered)
  const stopping = stopOwnedNativeFrontend(starting, performance.now() + 2000)
  assert.equal(owner.cleanupClock.until, owner.nitroDeadline)
  await assert.rejects(stopping, nativeFailure('frontend-cleanup-deadline'))
  deferred.release()
  await assert.rejects(starting, nativeFailure('frontend-start-cancelled'))
})

test('retained clock observation requires the exact issued Promise, one argument and a retained owner', async () => {
  let owner, getterReads = 0
  const starting = native.createOwnedFrontendStart(current => { owner = current; return { kind: 'public-unit-handle' } })
  const handle = await starting
  const copied = starting.then(value => value)
  const counterfeit = { get then() { getterReads++; throw new Error('must not inspect a fake Promise') } }
  for (const value of [undefined, null, {}, counterfeit, Promise.resolve(), copied, handle, starting]) {
    assert.throws(() => retainedNativeFrontendCleanupUntil(value), nativeFailure('frontend-retained-cleanup-clock-unavailable'))
  }
  assert.equal(getterReads, 0)
  assert.equal(owner.cleanupClock.until, Infinity)
  assert.equal(owner.retained, false)
  await closeOwnedNativeFrontend(starting)
  assert.equal(owner.closed, true)
  assert.throws(() => retainedNativeFrontendCleanupUntil(starting), nativeFailure('frontend-retained-cleanup-clock-unavailable'))
})

test('a retained latch from invalid input cannot initialize a clock through the observer', async () => {
  let owner
  const starting = native.createOwnedFrontendStart(current => { owner = current; return { kind: 'public-unit-handle' } })
  await starting
  await assert.rejects(() => stopOwnedNativeFrontend(starting, NaN), nativeFailure('invalid-frontend-cleanup-deadline'))
  const failure = owner.retainedFailure
  assert.equal(owner.retained, true)
  assert.throws(() => retainedNativeFrontendCleanupUntil(starting), nativeFailure('frontend-retained-cleanup-clock-unavailable'))
  assert.equal(owner.cleanupClock.until, Infinity)
  assert.equal(owner.retainedFailure, failure)
})

test('the actual owned dummy stop exposes its earlier Nitro horizon after later cached successful stops', async () => {
  let owner, writer
  const starting = native.createOwnedFrontendStart(async current => {
    owner = current
    writer = unitProcess(owner)
    await until(() => writer.state.stdout.includes(Buffer.from('unit-ready')))
    owner.nitroDeadline = performance.now() + 2000
    return { kind: 'public-unit-handle' }
  })
  await starting
  const frontendUntil = owner.nitroDeadline
  const laterBackendUntil = frontendUntil + 137
  const stopping = stopOwnedNativeFrontend(starting, laterBackendUntil)
  assert.equal(retainedNativeFrontendCleanupUntil(starting), frontendUntil)
  await stopping
  assert.equal(writer.state.finished, true)
  assert.equal(writer.state.quiesced, true)
  assert.strictEqual(stopOwnedNativeFrontend(starting, laterBackendUntil + 1000), stopping)
  assert.equal(retainedNativeFrontendCleanupUntil(starting), frontendUntil)
  assert.equal(owner.cleanupClock.until, frontendUntil)
  assert.equal(owner.closing, null)
  assert.equal(owner.closed, false)
})

test('retained clock reads are pure and keep a stricter cached-stop horizon rather than the later caller clock', async t => {
  let owner
  const starting = native.createOwnedFrontendStart(current => { owner = current; return { kind: 'public-unit-handle' } })
  await starting
  const stopping = stopOwnedNativeFrontend(starting, performance.now() + 4000)
  await stopping
  const tighter = performance.now() + 2000
  assert.strictEqual(stopOwnedNativeFrontend(starting, tighter), stopping)
  assert.equal(owner.cleanupClock.until, tighter)
  const before = { stoppedAt: owner.retainedStoppedAt, failure: owner.retainedFailure, closing: owner.closing }
  const tighten = t.mock.method(owner.cleanupClock, 'tighten', () => assert.fail('An observer must not tighten.'))
  const check = t.mock.method(owner.cleanupClock, 'remaining', () => assert.fail('An observer must not check expiry.'))
  const timing = t.mock.method(performance, 'now', () => assert.fail('An observer must not sample a new clock.'))
  const timer = t.mock.method(globalThis, 'setTimeout', () => assert.fail('An observer must not arm a timer.'))
  try {
    assert.equal(retainedNativeFrontendCleanupUntil(starting), tighter)
    assert.equal(retainedNativeFrontendCleanupUntil(starting), tighter)
    assert.throws(() => retainedNativeFrontendCleanupUntil(), nativeFailure('frontend-retained-cleanup-clock-unavailable'))
    assert.throws(() => retainedNativeFrontendCleanupUntil(starting, tighter), nativeFailure('frontend-retained-cleanup-clock-unavailable'))
    assert.equal(owner.cleanupClock.until, tighter)
    assert.equal(owner.retainedStoppedAt, before.stoppedAt)
    assert.equal(owner.retainedFailure, before.failure)
    assert.equal(owner.closing, before.closing)
  } finally { tighten.mock.restore(); check.mock.restore(); timing.mock.restore(); timer.mock.restore() }
})

test('a spent finite retained horizon is returned unchanged without mutating failure state or renewing time', async () => {
  let owner
  const starting = native.createOwnedFrontendStart(current => { owner = current; return { kind: 'public-unit-handle' } })
  await starting
  const deadline = performance.now() + 25
  await stopOwnedNativeFrontend(starting, deadline)
  await new Promise(resolveWait => setTimeout(resolveWait, 35))
  assert.ok(performance.now() > deadline)
  assert.equal(retainedNativeFrontendCleanupUntil(starting), deadline)
  assert.equal(owner.retainedFailure, null)
  assert.equal(owner.cleanupClock.until, deadline)
})

test('a nonfinite retained owner clock is rejected rather than repaired by observation', async () => {
  let owner
  const starting = native.createOwnedFrontendStart(current => { owner = current; return { kind: 'public-unit-handle' } })
  await starting
  await stopOwnedNativeFrontend(starting, performance.now() + 2000)
  owner.cleanupClock.tighten(NaN)
  assert.throws(() => retainedNativeFrontendCleanupUntil(starting), nativeFailure('frontend-retained-cleanup-clock-unavailable'))
  assert.equal(Number.isNaN(owner.cleanupClock.until), true)
  assert.equal(owner.retainedFailure, null)
})

test('an expired finite monotonic retain request latches uncertainty rather than invoking ordinary disposal', async () => {
  let owner, disposed = 0
  const starting = native.createOwnedFrontendStart(current => {
    owner = current
    owner.lease = { close: async () => { disposed++ } }
    owner.finalScan = async () => { disposed++ }
    owner.afterClose = () => { disposed++ }
    return { kind: 'unit-only-handle' }
  })
  await starting
  await assert.rejects(() => stopOwnedNativeFrontend(starting, 1), nativeFailure('frontend-cleanup-deadline'))
  assert.equal(owner.retained, true)
  assert.equal(owner.closed, false)
  assert.equal(disposed, 0)
  await assert.rejects(() => closeOwnedNativeFrontend(starting), nativeFailure('frontend-cleanup-deadline'))
})

test('retained late initialization keeps the original startup failure without a normal-close fallback', async () => {
  const deferred = pause()
  const primary = new NativeHarnessFailure('unit-retained-primary-start-failure')
  let entered = false, disposed = 0
  const starting = native.createOwnedFrontendStart(async owner => {
    owner.lease = { close: async () => { disposed++ } }
    owner.finalScan = async () => { disposed++ }
    owner.afterClose = () => { disposed++ }
    entered = true
    await deferred.promise
    throw primary
  })
  await until(() => entered)
  const stopping = stopOwnedNativeFrontend(starting, performance.now() + 2000)
  deferred.release()
  await stopping
  await assert.rejects(starting, error => error === primary && error.cleanupCode === 'frontend-retained')
  assert.equal(disposed, 0)
})

test('startup rejection after successful cleanup carries only the actual earlier owner deadline', async () => {
  const primary = new NativeHarnessFailure('unit-startup-clock-primary')
  primary.cleanupUntil = Date.now() + 90000
  let owner
  const earlier = performance.now() + 2000
  const starting = native.createOwnedFrontendStart(current => {
    owner = current
    owner.cleanupClock.tighten(earlier)
    throw primary
  })
  await assert.rejects(starting, error => error === primary && error.cleanupUntil === earlier)
  assert.equal(owner.closed, true)
  assert.equal(Object.getOwnPropertyDescriptor(primary, 'cleanupUntil').enumerable, false)
  assert.equal(JSON.stringify(primary).includes('cleanupUntil'), false)
  assert.equal(Object.hasOwn(primary, 'cause'), false)
})

test('elapsed automatic startup cleanup propagates its spent deadline instead of buying another allowance', async () => {
  const deferred = pause()
  const primary = new NativeHarnessFailure('unit-spent-startup-primary')
  let owner, disposed = 0
  const earlier = performance.now() + 30
  const starting = native.createOwnedFrontendStart(current => {
    owner = current
    owner.cleanupClock.tighten(earlier)
    owner.lease = { close: async () => { disposed++ } }
    owner.finalScan = () => deferred.promise
    owner.afterClose = () => { disposed++ }
    throw primary
  })
  await assert.rejects(starting, error => error === primary
    && error.cleanupCode === 'frontend-cleanup-deadline' && error.cleanupUntil === earlier)
  assert.ok(performance.now() >= earlier)
  await assert.rejects(() => stopOwnedNativeFrontend(starting, primary.cleanupUntil),
    error => error.cleanupUntil === earlier && error.code === 'frontend-cleanup-deadline')
  assert.equal(owner.cleanupClock.until, earlier)
  deferred.release()
  await Promise.resolve()
  assert.equal(disposed, 0)
  assert.equal(owner.retained, true)
})

test('a normal-close rejection exposes its established deadline without serializing it', async () => {
  const deferred = pause()
  let owner, disposed = 0
  const starting = native.createOwnedFrontendStart(current => {
    owner = current
    owner.finalScan = () => deferred.promise
    owner.lease = { close: async () => { disposed++ } }
    return { kind: 'unit-only-handle' }
  })
  await starting
  const earlier = performance.now() + 25
  owner.cleanupClock.tighten(earlier)
  await assert.rejects(() => closeOwnedNativeFrontend(starting), error =>
    error.code === 'frontend-cleanup-deadline' && error.cleanupUntil === earlier && !JSON.stringify(error).includes('cleanupUntil'))
  deferred.release()
  await Promise.resolve()
  assert.equal(disposed, 0)
})

test('invalid retained input with no established owner clock never fabricates error timing', async () => {
  const starting = native.createOwnedFrontendStart(() => { assert.fail('Retained initialization is fenced.') })
  await assert.rejects(() => stopOwnedNativeFrontend(starting, NaN), error =>
    error.code === 'invalid-frontend-cleanup-deadline' && !Object.hasOwn(error, 'cleanupUntil'))
  await assert.rejects(starting, error => error.code === 'frontend-start-cancelled'
    && error.cleanupCode === 'invalid-frontend-cleanup-deadline' && !Object.hasOwn(error, 'cleanupUntil'))
})

test('an immutable or accessor-supplied incoming timing field is sanitized, never trusted or evaluated', async () => {
  let getterCalls = 0
  const primary = new NativeHarnessFailure('unit-incoming-clock')
  Object.defineProperty(primary, 'cleanupUntil', {
    get() { getterCalls++; return Date.now() + 90000 }, configurable: false,
  })
  Object.freeze(primary)
  const earlier = performance.now() + 2000
  const starting = native.createOwnedFrontendStart(owner => {
    owner.cleanupClock.tighten(earlier)
    throw primary
  })
  await assert.rejects(starting, error => error !== primary && error.code === 'frontend-start-failed'
    && error.cleanupUntil === earlier && !Object.hasOwn(error, 'cause') && !JSON.stringify(error).includes('cleanupUntil'))
  assert.equal(getterCalls, 0)
})

test('the actual dummy signal-stop path preserves the same deadline and retained-close failure metadata', async () => {
  let writer, owner
  const starting = native.createOwnedFrontendStart(async current => {
    owner = current
    writer = native.startFrontendProcess(owner, process.execPath, ['-e',
      'process.on("SIGTERM",()=>{process.stdout.write("unit-term-observed");process.exit(0)});process.stdout.write("unit-ready");setInterval(()=>{},1000)'], {
      cwd: repo, env: closedEnvironment(repo), timeoutMs: 5000,
    })
    await until(() => writer.state.stdout.includes(Buffer.from('unit-ready')))
    return { kind: 'unit-only-handle' }
  })
  await starting
  const deadline = performance.now() + 2000
  await stopOwnedNativeFrontend(starting, deadline)
  assert.equal(writer.state.stdout.includes(Buffer.from('unit-term-observed')), true)
  assert.equal(writer.state.quiesced, true)
  assert.equal(owner.cleanupClock.until, deadline)
  await assert.rejects(() => closeOwnedNativeFrontend(starting), error =>
    error.code === 'frontend-retained' && error.cleanupUntil === deadline && !JSON.stringify(error).includes('cleanupUntil'))
})

test('an in-flight ps query is bounded and aborted when the shared absolute stop clock tightens', async t => {
  let aborted = false, observed
  const mock = t.mock.method(childProcesses, 'execFile', (command, args, options, callback) => {
    assert.equal(command, '/bin/ps')
    assert.deepEqual(args, ['-axo', 'pid=,ppid=,lstart='])
    observed = options.timeout
    options.signal.addEventListener('abort', () => { aborted = true; callback(new Error('public unit aborted query'), '') }, { once: true })
  })
  syncBuiltinESMExports()
  try {
    const clock = native.cleanupClock('unit-absolute-ps-deadline')
    clock.tighten(performance.now() + 2000)
    const reading = native.processSnapshot(clock)
    assert.ok(observed > 0 && observed <= 2000)
    clock.tighten(performance.now() + 25)
    await assert.rejects(reading, nativeFailure('unit-absolute-ps-deadline'))
    assert.equal(aborted, true)
  } finally { mock.mock.restore(); syncBuiltinESMExports() }
})

test('shared cleanup clocks preserve rejection even when its reason is falsey', async () => {
  for (const reason of [null, undefined, false, 0, '']) {
    const clock = native.cleanupClock('unit-cleanup-deadline')
    clock.tighten(performance.now() + 1000)
    let fulfilled = false
    await clock.wait(Promise.reject(reason)).then(() => { fulfilled = true }, actual => { assert.strictEqual(actual, reason) })
    assert.equal(fulfilled, false)
  }
})

test('an owned command deadline stays a startup failure even after successful output restoration', async t => {
  const { root, runtime } = await fixture(t)
  let owner
  const starting = native.createOwnedFrontendStart(async current => {
    owner = current
    await ownedUnitOutputs(root, runtime, owner)
    await native.commandOutput(process.execPath, ['-e', 'setInterval(()=>{},1000)'],
      { cwd: repo, env: closedEnvironment(repo), timeoutMs: 30 }, owner)
    assert.fail('A timed-out unit process cannot publish.')
  })
  await assert.rejects(starting, nativeFailure('frontend-command-failed'))
  await closeOwnedNativeFrontend(starting)
  assert.equal(owner.closed, true)
  assert.equal([...owner.processes][0].state.failed, true)
})

test('uncertain replacement after resolved startup stops writers but retains originals and foreign output', async t => {
  const { root, runtime } = await fixture(t)
  await mkdir(join(root, 'client/.nuxt'))
  await writeFile(join(root, 'client/.nuxt/original'), 'prior bytes')
  let process
  const starting = native.createOwnedFrontendStart(async owner => {
    await ownedUnitOutputs(root, runtime, owner)
    process = unitProcess(owner)
    await until(() => process.state.stdout.includes(Buffer.from('unit-ready')))
    return { kind: 'unit-only-handle' }
  })
  await starting
  const output = join(root, 'client/.output')
  await rename(output, join(root, 'displaced-owned-output'))
  await mkdir(output)
  await writeFile(join(output, 'foreign'), 'do not overwrite')
  await assert.rejects(() => closeOwnedNativeFrontend(starting), nativeFailure('frontend-output-replaced'))
  assert.equal(process.state.finished, true)
  assert.equal(await readFile(join(output, 'foreign'), 'utf8'), 'do not overwrite')
  assert.equal(await readFile(join(runtime.path, 'frontend-outputs/0/original'), 'utf8'), 'prior bytes')
  await assert.rejects(() => closeOwnedNativeFrontend(starting), nativeFailure('frontend-output-replaced'))
})

test('final writer observation includes late short values and fails on nonprivate runtime errors too', async () => {
  const child = startObservedProcess(process.execPath,
    ['-e', `process.stdout.write("314159");process.stderr.write("Recover8");${OUTLIVE_FIRST_SNAPSHOT}`],
    { cwd: repo, env: closedEnvironment(repo), timeoutMs: 5000 })
  await child.done
  await child.close()
  const owner = { processes: new Set([child]) }
  for (const value of ['314159', 'Recover8']) {
    assert.throws(() => native.assertStoppedFrontendProcesses(owner, new Set([value])),
      nativeFailure('frontend-runtime-private-output'))
  }
  assert.throws(() => native.assertStoppedFrontendProcesses(owner, new Set(), child),
    nativeFailure('frontend-final-runtime-errors'))
})

async function isolatedPrivateFrontend(label, worktree = repo) {
  assert.ok(worktree === repo || worktree.startsWith(join(repo, '.e2e/mcp-native-output-test-')))
  const url = `${moduleUrl.href}?comparison-${label}`
  const privateHook = registerHooks({
    load(address, context, next) {
      const loaded = next(address, context)
      if (address !== url) return loaded
      const original = String(loaded.source)
      const binding = "const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')"
      assert.equal(original.split(binding).length, 2)
      const source = original.replace(binding, `const root = ${JSON.stringify(worktree)}`)
      return {
        ...loaded,
        source: `${source}\nexport { createOwnedFrontendStart, startFrontendProcess, closeFrontendOwner, assertStoppedFrontendProcesses, registeredPrivateValues, registeredPrivateSets, frontendStarts };`,
      }
    },
  })
  try { return await import(url) } finally { privateHook.deregister() }
}

test('retained-stop preserves the actual comparison registry including late short values', async t => {
  const { root } = await fixture(t)
  const isolated = await isolatedPrivateFrontend('retained-comparison-lifetime', root)
  const ownedValues = new Set(['public-retained-owner-value'])
  const callerValues = new Set(['public-retained-caller-value'])
  isolated.registeredPrivateSets.add(ownedValues)
  await isolated.scanFrontendOutputs(callerValues)
  const starting = isolated.createOwnedFrontendStart(owner => {
    owner.afterClose = () => isolated.registeredPrivateSets.delete(ownedValues)
    return { kind: 'unit-only-handle' }
  })
  await starting
  await isolated.stopOwnedNativeFrontend(starting, performance.now() + 2000)
  await assert.rejects(() => isolated.closeOwnedNativeFrontend(starting), { code: 'frontend-retained' })
  ownedValues.add('314159')
  callerValues.add('Recover8')
  for (const value of ['314159', 'Recover8']) {
    for (const variant of isolated.secretVariants(value)) assert.equal(isolated.containsPrivateValue(variant, new Set()), true)
  }
  assert.equal(isolated.registeredPrivateSets.has(ownedValues), true)
  assert.equal(isolated.registeredPrivateSets.has(callerValues), true)
})

for (const abandoned of [false, true]) {
  test(`${abandoned ? 'abandoned' : 'failed'} second startup cannot erase an active owner privacy registry`, async t => {
    const { root } = await fixture(t)
    await mkdir(join(root, 'client/.nuxt'))
    await writeFile(join(root, 'client/.nuxt/owned-public-output'), 'public registry unit output')
    const isolated = await isolatedPrivateFrontend(`owner-${abandoned}`, root)
    const inspected = new Set()
    const originalLstat = fs.lstat
    const readGuard = t.mock.method(fs, 'lstat', async (path, ...args) => {
      if (typeof path === 'string' && path.startsWith(join(repo, 'client') + '/')) {
        assert.fail('A pure registry test must never inspect host checkout outputs.')
      }
      inspected.add(path)
      return originalLstat(path, ...args)
    })
    syncBuiltinESMExports()
    t.after(() => { readGuard.mock.restore(); syncBuiltinESMExports() })
    const privateValues = new Set(['public-backend-only-comparison-key'])
    await isolated.scanFrontendOutputs(privateValues)
    let child
    let finalValues
    let finalScans = 0
    const first = isolated.createOwnedFrontendStart(async owner => {
      child = isolated.startFrontendProcess(owner, process.execPath, ['-e',
        'process.stdout.write("unit-registry-ready 314159 Recover8");setInterval(()=>{},1000)'], {
        cwd: root, env: closedEnvironment(root), timeoutMs: 5000,
      })
      t.after(async () => { await child.close(); assert.equal(child.state.finished, true) })
      owner.finalScan = async () => {
        finalScans++
        finalValues = isolated.registeredPrivateValues()
        isolated.assertStoppedFrontendProcesses(owner, finalValues)
      }
      await until(() => child.state.stdout.includes(Buffer.from('unit-registry-ready')))
      return { kind: 'unit-only-active-owner', close: () => isolated.closeFrontendOwner(owner) }
    })
    const active = await first
    const secondSecret = 'public-second-frontend-key'.padEnd(32, '-')
    const second = isolated.startOwnedNativeFrontend({
      origin: 'https://localhost:9443', runtimePath: '/not-an-owned-runtime',
      publicCaPath: '/not-an-owned-runtime/public-ca.pem', frontSecret: secondSecret,
      qualifiedWiringSha: 'a'.repeat(40), onPhase() { assert.fail('No application phase is authorized in this pure test.') },
    })
    if (abandoned) await until(() => isolated.frontendStarts.get(second)?.closed)
    await assert.rejects(second, { code: 'frontend-start-failed' })
    await isolated.closeOwnedNativeFrontend(second)
    assert.equal(isolated.registeredPrivateValues().has(secondSecret), false)
    assert.equal(isolated.containsPrivateValue('public-backend-only-comparison-key', new Set()), true)
    assert.equal(isolated.containsPrivateValue('unrelated public bytes', new Set()), false)
    assert.equal(child.state.finished, false)
    privateValues.add('314159')
    privateValues.add('Recover8')
    for (const value of ['314159', 'Recover8']) {
      for (const encoded of isolated.secretVariants(value)) {
        assert.equal(isolated.containsPrivateValue(encoded, new Set()), true)
      }
    }
    await assert.rejects(() => active.close(), { code: 'frontend-runtime-private-output' })
    assert.equal(finalScans, 1)
    assert.equal(finalValues.has('314159'), true)
    assert.equal(finalValues.has('Recover8'), true)
    assert.equal(isolated.registeredPrivateValues().has('314159'), true)
    assert.equal(isolated.registeredPrivateValues().has('Recover8'), true)
    await assert.rejects(() => isolated.closeOwnedNativeFrontend(first), { code: 'frontend-runtime-private-output' })
    assert.equal(finalScans, 1)
    for (const path of ['client/.nuxt', 'client/.output', 'client/data/seo/lastmod.generated.json', 'client/dist']) {
      assert.equal(inspected.has(join(root, path)), true)
    }
    assert.equal([...inspected].some(path => typeof path === 'string' && path.startsWith(join(repo, 'client') + '/')), false)
  })
}

test('opaque comparisons validate every supplied and retained value before a match', async () => {
  const isolated = await isolatedPrivateFrontend('whole-union')
  isolated.registeredPrivateSets.add(new Set(['public-backend-only-key']))
  assert.equal(isolated.containsPrivateValue('public-backend-only-key', new Set(['public-ui-only-key'])), true)
  assert.equal(isolated.containsPrivateValue('public-ui-only-key', ['public-ui-only-key']), true)
  assert.equal(isolated.containsPrivateValue('unrelated', new Set()), false)
  assert.throws(() => isolated.containsPrivateValue('public-backend-only-key', new Set([''])),
    { code: 'invalid-private-comparison' })
  assert.throws(() => isolated.containsPrivateValue('unrelated', { [Symbol.iterator]: () => [][Symbol.iterator]() }),
    { code: 'invalid-frontend-private-values' })
})

test('the opaque union shares the exact 4096-value ceiling with retained caller registrations', async () => {
  const isolated = await isolatedPrivateFrontend('value-budget')
  const retained = new Set(Array.from({ length: 4096 }, (_, index) => `public-value-${index}`))
  isolated.registeredPrivateSets.add(retained)
  assert.equal(isolated.containsPrivateValue('unrelated', new Set(retained)), false)
  assert.throws(() => isolated.containsPrivateValue('public-value-0', new Set(['one-more-distinct-value'])),
    { code: 'frontend-private-comparison-budget' })
})

test('the opaque union shares the exact 1MiB raw-value ceiling before variant matching', async () => {
  const isolated = await isolatedPrivateFrontend('byte-budget')
  const retained = new Set(Array.from({ length: 64 }, (_, index) => String(index).padStart(2, '0').padEnd(16384, 'p')))
  isolated.registeredPrivateSets.add(retained)
  assert.equal(isolated.containsPrivateValue('unrelated', new Set()), false)
  assert.throws(() => isolated.containsPrivateValue('unrelated', new Set(['x'])),
    { code: 'frontend-private-comparison-budget' })
})

test('the opaque comparison path never bypasses the retained 32-Set ceiling', async () => {
  const isolated = await isolatedPrivateFrontend('registration-budget')
  for (let index = 0; index < 32; index++) isolated.registeredPrivateSets.add(new Set())
  assert.equal(isolated.containsPrivateValue('unrelated', new Set()), false)
  isolated.registeredPrivateSets.add(new Set())
  assert.throws(() => isolated.containsPrivateValue('unrelated', new Set()),
    { code: 'frontend-private-comparison-budget' })
})

for (const absolute of [false, true]) {
  test(`fixed ${absolute ? 'absolute' : 'relative'} stock dist alias retains inode and raw bytes through backup/restore`, async t => {
    const { root, runtime } = await fixture(t)
    const path = join(root, 'client/dist')
    const target = absolute ? join(root, 'client/.output/public') : '.output/public'
    await symlink(target, path)
    const original = await lstat(path)
    const before = await native.inspectOutputRoots(root)
    assert.equal(before.dist_alias.owned, false)
    assert.equal(before.bytes, Buffer.byteLength(target))
    const lease = await claimFrontendOutputs(root, runtime.path)
    const during = await native.inspectOutputRoots(root)
    const backup = during.runtime.dist_backup
    assert.deepEqual(Object.keys(backup).sort(), ['bytes', 'device', 'inode', 'nlink', 'path', 'target', 'uid'])
    assert.equal(backup.path, 'frontend-outputs/3')
    assert.equal(backup.inode, original.ino)
    assert.equal(backup.device, original.dev)
    assert.equal(backup.uid, process.getuid())
    assert.equal(backup.nlink, 1)
    assert.equal(backup.target, target)
    assert.equal(backup.bytes, Buffer.byteLength(target))
    assert.equal(during.dist_alias.target, join(runtime.path, 'frontend-generated/output/public'))
    assert.equal(during.dist_alias.bytes, Buffer.byteLength(during.dist_alias.target))
    assert.equal(during.outputs[3].entries, 1)
    assert.equal(during.outputs[3].bytes, during.dist_alias.bytes)
    assert.equal(during.bytes + backup.bytes, Buffer.byteLength(during.dist_alias.target) + Buffer.byteLength(target))
    await assert.rejects(() => symlink(during.dist_alias.target, path), { code: 'EEXIST' })
    assert.equal((await lstat(path)).ino, during.dist_alias.inode)
    await lease.close()
    const restored = await lstat(path)
    assert.equal(restored.ino, original.ino)
    assert.equal(restored.dev, original.dev)
    assert.equal(await readlink(path), target)
    const after = await native.inspectOutputRoots(root)
    assert.equal(after.runtime, null)
    assert.equal(after.dist_alias.owned, false)
    assert.equal(after.bytes, before.bytes)
  })
}

for (const target of ['elsewhere', './.output/public', '.output//public', 'nested/../.output/public']) {
  test(`does not normalize or adopt the unapproved original alias spelling ${target}`, async t => {
    const { root, runtime } = await fixture(t)
    const path = join(root, 'client/dist')
    await symlink(target, path)
    const before = await lstat(path)
    await assert.rejects(() => claimFrontendOutputs(root, runtime.path), nativeFailure('frontend-alias-replaced'))
    assert.equal((await lstat(path)).ino, before.ino)
    assert.equal(await readlink(path), target)
  })
}

test('v2 DTO validates only fixed aliases and refuses changed or foreign-owner link witnesses', async t => {
  const { root, runtime } = await fixture(t)
  await symlink('.output/public', join(root, 'client/dist'))
  const lease = await claimFrontendOutputs(root, runtime.path)
  const backup = join(runtime.path, 'frontend-outputs/3')
  const saved = join(runtime.path, 'original-alias')
  await rename(backup, saved)
  await symlink('.output/public', backup)
  await assert.rejects(() => native.inspectOutputRoots(root), nativeFailure('frontend-alias-replaced'))
  await rm(backup)
  await rename(saved, backup)
  const original = fs.lstat
  const mock = t.mock.method(fs, 'lstat', async path => {
    const stat = await original(path)
    if (path === backup) Object.defineProperty(stat, 'uid', { value: process.getuid() + 1 })
    return stat
  })
  syncBuiltinESMExports()
  try {
    await assert.rejects(() => native.inspectOutputRoots(root), nativeFailure('frontend-filesystem-owner-invalid'))
  } finally { mock.mock.restore(); syncBuiltinESMExports() }
  await lease.close()
})

test('private parent survives two unit-model prepare recreations without adopting worktree roots', async t => {
  const { root, runtime } = await fixture(t)
  let owner
  const starting = native.createOwnedFrontendStart(async current => {
    owner = current
    await ownedUnitOutputs(root, runtime, owner)
    await native.createGeneratedParent(owner)
    return { kind: 'unit-filesystem-model-only' }
  })
  await starting
  const first = await native.inspectOutputRoots(root)
  assert.deepEqual(Object.keys(first.runtime.generated_parent).sort(), ['device', 'inode', 'mode', 'path', 'uid'])
  assert.equal(first.runtime.generated_parent.path, 'frontend-generated')
  assert.equal(first.runtime.generated_parent.mode, 448)
  assert.equal(first.runtime.generated_parent.uid, process.getuid())
  const parent = join(runtime.path, 'frontend-generated')
  for (const phase of ['unit-vue', 'unit-nitro']) {
    await mkdir(join(parent, 'output'), { recursive: true })
    await writeFile(join(parent, 'output/old'), 'unit-only output')
    await rm(join(parent, 'output'), { recursive: true })
    await mkdir(join(parent, 'output/public'), { recursive: true })
    await writeFile(join(parent, 'output/public/generated'), phase)
    const next = await native.inspectOutputRoots(root)
    assert.deepEqual(next.runtime.generated_parent, first.runtime.generated_parent)
    assert.equal(next.revision, first.revision)
    assert.equal(next.bytes, first.bytes)
    const generated = await native.inspectGeneratedOutputs(owner, [])
    assert.equal(generated.entries, 4)
    assert.equal(generated.bytes, Buffer.byteLength(phase))
  }
  await closeOwnedNativeFrontend(starting)
  await assert.rejects(() => lstat(parent), { code: 'ENOENT' })
  await assert.rejects(() => lstat(join(root, 'client/dist')), { code: 'ENOENT' })
  assert.equal((await native.inspectOutputRoots(root)).runtime, null)
})

test('unknown generated-parent substitution remains a failed close with every unknown node retained', async t => {
  const { root, runtime } = await fixture(t)
  let owner
  const starting = native.createOwnedFrontendStart(async current => {
    owner = current
    await ownedUnitOutputs(root, runtime, owner)
    await native.createGeneratedParent(owner)
    return { kind: 'unit-only-handle' }
  })
  await starting
  const path = join(runtime.path, 'frontend-generated')
  await rename(path, join(runtime.path, 'displaced-owned-generated'))
  await mkdir(path, { mode: 0o700 })
  await writeFile(join(path, 'foreign'), 'must not erase')
  await assert.rejects(() => closeOwnedNativeFrontend(starting), nativeFailure('frontend-generated-parent-replaced'))
  assert.equal(await readFile(join(path, 'foreign'), 'utf8'), 'must not erase')
  assert.equal(owner.closed, false)
})

test('private generated scan rejects conditional package links and all regular-file hardlinks', async t => {
  const { root, runtime } = await fixture(t)
  let owner
  const starting = native.createOwnedFrontendStart(async current => {
    owner = current
    await ownedUnitOutputs(root, runtime, owner)
    await native.createGeneratedParent(owner)
    return { kind: 'unit-only-handle' }
  })
  await starting
  const file = join(runtime.path, 'frontend-generated/data')
  const alias = join(runtime.path, 'frontend-generated/package-alias')
  await writeFile(file, 'public package fixture')
  await symlink('data', alias)
  await assert.rejects(() => native.inspectGeneratedOutputs(owner, []), nativeFailure('unsafe-frontend-generated-output'))
  await rm(alias)
  await link(file, alias)
  await assert.rejects(() => native.inspectGeneratedOutputs(owner, []), nativeFailure('unsafe-frontend-generated-output'))
  await rm(alias)
  await writeFile(file, 'public prefix \\u0036\\u0031\\u0035\\u0030\\u0039\\u0033')
  await assert.rejects(() => native.inspectGeneratedOutputs(owner, secretVariants('615093').map(value => Buffer.from(value))),
    nativeFailure('frontend-private-output'))
  await writeFile(file, 'public data')
  await closeOwnedNativeFrontend(starting)
})

test('generated output configuration has only two closed stock options and the normal extends argument', () => {
  const output = native.frontendOutputConfiguration('/owned/runtime')
  const layer = JSON.parse(output.source.slice('export default '.length))
  assert.deepEqual(layer, {
    buildDir: '/owned/runtime/frontend-generated/nuxt',
    nitro: { output: { dir: '/owned/runtime/frontend-generated/output' } },
  })
  assert.deepEqual(output.args, ['run', 'build', '--', '--dotenv', '/owned/runtime/frontend/public.env',
    '--extends', '/owned/runtime/frontend/output-layer'])
  assert.equal(output.entry, '/owned/runtime/frontend-generated/output/server/index.mjs')
  assert.equal(output.public, '/owned/runtime/frontend-generated/output/public')
  assert.equal(Object.isFrozen(output.layer.nitro.output), true)
  assert.equal(Object.isFrozen(output.args), true)
  assert.doesNotMatch(output.source, /hooks|srcDir|rootDir|apiSecret|audit|journey|mcp|JWT|auth/)
})

test('no-follow file inspection refuses a link introduced after the census without reading its target', async t => {
  const { root } = await fixture(t)
  const path = join(root, 'generated')
  const unrelated = join(root, 'unrelated')
  await writeFile(path, 'public inspected content')
  await writeFile(unrelated, 'must not read through a link')
  const before = await lstat(path)
  const original = fs.open
  let observed = false
  const mock = t.mock.method(fs, 'open', async (target, flags) => {
    if (target === path) {
      await rename(path, join(root, 'displaced'))
      await symlink(unrelated, path)
    }
    return original(target, flags)
  })
  syncBuiltinESMExports()
  try {
    await assert.rejects(() => native.readOutputFile(path, before, () => { observed = true }), { code: 'ELOOP' })
    assert.equal(observed, false)
  } finally { mock.mock.restore(); syncBuiltinESMExports() }
})
