import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import https from 'node:https'
import { join, resolve } from 'node:path'
import test from 'node:test'
import {
  assertRuntime, closeServer, createRuntime, currentTotp, listenLoopback, LiveFailure, localCertificate,
  privateJson, privateRequest, privateStep, processEnvironment, removeRuntime, runPrivate,
} from './support.mjs'

test('safe failures discard raw messages, values, causes and newline-shaped codes', async () => {
  const privateValue = randomBytes(32).toString('hex')
  await assert.rejects(privateStep('browser-action-failed', () => { throw new Error(privateValue) }), error =>
    error.message === 'browser-action-failed' && !error.cause && !error.stack.includes(privateValue))
  assert.equal(new LiveFailure('valid-code\n').message, 'invalid-failure-code')
  assert.equal(new LiveFailure({}).message, 'invalid-failure-code')
})

test('child environment includes only reviewed base and explicit runtime settings', () => {
  const env = processEnvironment({ APP_ENV: 'local' })
  assert.deepEqual(Object.keys(env).sort(), ['APP_ENV', 'HOME', 'LANG', 'PATH', 'TZ'])
})

test('current MFA helper matches the published SHA1 TOTP vectors at canonical six digits', () => {
  const totp = { secret: 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ', digits: 6, seconds: 30, algorithm: 'sha1' }
  for (const [seconds, code] of [[59, '287082'], [1111111109, '081804'], [1111111111, '050471'], [1234567890, '005924'], [2000000000, '279037'], [20000000000, '353130']]) {
    assert.equal(currentTotp(totp, seconds * 1000), code)
  }
  for (const invalid of [{ ...totp, algorithm: 'unknown' }, { ...totp, secret: 'not-base32' }, { ...totp, digits: 0 }, { ...totp, seconds: 0 }]) {
    assert.throws(() => currentTotp(invalid), error => error.message === 'invalid-current-totp-configuration')
  }
})

test('private process input and output remain captured rather than inherited', async () => {
  const privateValue = randomBytes(32).toString('hex')
  const output = await runPrivate(process.execPath, ['-e', 'process.stdin.pipe(process.stdout)'], {
    input: privateValue, capture: true, timeout: 5000,
  }, 'private-child-failed')
  assert.equal(output.toString() === privateValue, true)
})

test('private child errors and malformed JSON do not expose credential values', async () => {
  const privateValue = randomBytes(32).toString('hex')
  await assert.rejects(runPrivate(process.execPath, ['-e', 'process.stdin.on("data", data => { process.stderr.write(data); process.exit(3) })'], {
    input: privateValue, timeout: 5000,
  }, 'private-child-failed'), error => error.message === 'private-child-failed' && !error.stack.includes(privateValue))
  assert.throws(() => privateJson(Buffer.from(`{"credential":"${privateValue}`)), error => error.message === 'invalid-private-json')
})

test('private process capture is bounded and timeouts terminate owned children', async () => {
  await assert.rejects(runPrivate(process.execPath, ['-e', 'process.stdout.write("x".repeat(2 * 1024 * 1024))'], {
    capture: true, timeout: 5000,
  }, 'private-child-failed'), error => error.message === 'private-child-failed')
  await assert.rejects(runPrivate(process.execPath, ['-e', 'process.on("SIGTERM", () => {}); setInterval(() => {}, 100)'], {
    timeout: 200,
  }, 'private-child-timeout'), error => error.message === 'private-child-timeout')
})

async function testRoot(action) {
  const parent = resolve('.e2e')
  await mkdir(parent, { recursive: true, mode: 0o700 })
  const root = await mkdtemp(join(parent, 'mcp-live-support-test-'))
  try {
    await writeFile(join(root, '.git'), 'gitdir: isolated-helper-test\n')
    await action(root)
  } finally {
    assert.equal(root.startsWith(join(parent, 'mcp-live-support-test-')), true)
    await rm(root, { recursive: true })
  }
}

test('runtime ownership pins root, exact random directory and marker before cleanup', async () => {
  await testRoot(async root => {
    const runtime = await createRuntime(root)
    await assertRuntime(runtime)
    await assert.rejects(assertRuntime({ ...runtime, path: root }), error => error.message === 'invalid-runtime-path')
    await assert.rejects(assertRuntime({ ...runtime, id: '../..' }), error => error.message === 'invalid-runtime-id')
    await writeFile(join(runtime.path, 'owner'), JSON.stringify({ root: '/', id: runtime.id }))
    await assert.rejects(removeRuntime(runtime), error => error.message === 'runtime-owner-mismatch')
    await writeFile(join(runtime.path, 'owner'), JSON.stringify({ root, id: runtime.id }))
    await removeRuntime(runtime)
  })
})

test('runtime preparation refuses a symlinked parent before creating run files', async () => {
  await testRoot(async root => {
    await symlink(root, join(root, '.e2e'))
    await assert.rejects(createRuntime(root), error => error.message === 'unsafe-runtime-parent')
  })
})

test('loopback TLS uses an in-memory key and explicit test CA, never a global TLS bypass', async () => {
  const tls = await localCertificate(processEnvironment())
  const server = https.createServer(tls, (_request, response) => response.end('{"ok":true}'))
  await listenLoopback(server)
  const origin = `https://localhost:${server.address().port}`
  try {
    const response = await privateRequest(origin, '/', { ca: tls.cert })
    assert.equal(response.status, 200)
    assert.equal(privateJson(response.bytes).ok, true)
    await assert.rejects(privateRequest(origin, '/', {}), error => error.message === 'private-request-failed')
    await assert.rejects(privateRequest(origin, 'https://external.example.test/'), error => error.message === 'private-request-origin-mismatch')
  } finally {
    await closeServer(server)
  }
})
