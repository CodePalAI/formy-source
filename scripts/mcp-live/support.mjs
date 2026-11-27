import { spawn } from 'node:child_process'
import { createHmac, generateKeyPairSync, randomBytes, X509Certificate } from 'node:crypto'
import { lstat, mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile } from 'node:fs/promises'
import http from 'node:http'
import https from 'node:https'
import net from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const activeProcesses = new Set()

export class LiveFailure extends Error {
  constructor(code) {
    super(typeof code === 'string' && code.match(/^[a-z][a-z0-9-]{2,79}$/)?.[0] === code ? code : 'invalid-failure-code')
    this.name = 'LiveFailure'
  }
}

export function requireLive(condition, code) {
  if (!condition) throw new LiveFailure(code)
}

export async function privateStep(code, action) {
  try {
    return await action()
  } catch (error) {
    throw error instanceof LiveFailure ? error : new LiveFailure(code)
  }
}

export function processEnvironment(values = {}) {
  return {
    PATH: process.env.PATH || '',
    HOME: process.env.HOME || '',
    LANG: 'en_US.UTF-8',
    TZ: 'UTC',
    ...values,
  }
}

export function startPrivate(command, args, { cwd, env, input, capture = false, timeout = 0, extraInput } = {}) {
  const child = spawn(command, args, {
    cwd,
    env: env || processEnvironment(),
    stdio: ['pipe', capture ? 'pipe' : 'ignore', 'ignore', ...(extraInput === undefined ? [] : ['pipe'])],
    detached: false,
  })
  const state = { child, finished: false, code: null, failed: false, output: Buffer.alloc(0) }
  activeProcesses.add(state)
  let escalation
  const terminate = () => {
    state.failed = true
    child.kill('SIGTERM')
    escalation ||= setTimeout(() => { if (!state.finished) child.kill('SIGKILL') }, 2000)
  }
  state.terminate = terminate
  const done = new Promise(resolve => {
    child.once('error', () => { state.failed = true })
    child.once('close', code => {
      state.finished = true
      state.code = code
      resolve(state)
    })
  })
  if (capture) child.stdout.on('data', chunk => {
    if (state.output.length + chunk.length > 1024 * 1024) {
      terminate()
      return
    }
    state.output = Buffer.concat([state.output, chunk])
  })
  // EPIPE can contain a credential-bearing input or command. Keep only failure state.
  child.stdin.on('error', () => { state.failed = true })
  child.stdin.end(input)
  if (extraInput !== undefined) {
    child.stdio[3].on('error', () => { state.failed = true })
    child.stdio[3].end(extraInput)
  }
  const timer = timeout ? setTimeout(terminate, timeout) : null
  state.done = done.finally(() => {
    activeProcesses.delete(state)
    if (timer) clearTimeout(timer)
    if (escalation) clearTimeout(escalation)
  })
  return state
}

export function terminatePrivateProcesses() {
  for (const state of activeProcesses) state.terminate()
}

export async function runPrivate(command, args, options, code) {
  const state = startPrivate(command, args, options)
  await state.done
  requireLive(!state.failed && state.code === 0, code)
  return state.output
}

export async function stopOwned(state, signal = 'SIGTERM') {
  if (state.finished) return
  state.child.kill(signal)
  if (!await Promise.race([state.done.then(() => true), sleep(5000).then(() => false)])) {
    state.child.kill('SIGKILL')
    requireLive(await Promise.race([state.done.then(() => true), sleep(5000).then(() => false)]), 'owned-process-still-running')
  }
}

export const sleep = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds))

export function privateJson(bytes) {
  try {
    return JSON.parse(bytes.toString('utf8'))
  } catch {
    throw new LiveFailure('invalid-private-json')
  }
}

/**
 * @param {{secret: string, digits: number, seconds: number, algorithm: string}} totp
 * @param {number} [milliseconds]
 */
export function currentTotp(totp, milliseconds = Date.now()) {
  requireLive(typeof totp?.secret === 'string' && totp.secret.match(/^[A-Z2-7]{16,128}={0,6}$/)?.[0] === totp.secret
    && totp.digits === 6 && totp.seconds === 30 && totp.algorithm === 'sha1'
    && Number.isSafeInteger(milliseconds) && milliseconds >= 0, 'invalid-current-totp-configuration')
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
  let bits = 0
  let value = 0
  const decoded = []
  for (const character of totp.secret.replace(/=+$/, '')) {
    value = (value << 5) | alphabet.indexOf(character)
    bits += 5
    if (bits >= 8) {
      bits -= 8
      decoded.push((value >>> bits) & 255)
      value &= (1 << bits) - 1
    }
  }
  const counter = Buffer.alloc(8)
  counter.writeBigUInt64BE(BigInt(Math.floor(milliseconds / (totp.seconds * 1000))))
  const digest = createHmac(totp.algorithm, Buffer.from(decoded)).update(counter).digest()
  const offset = digest[digest.length - 1] & 15
  return String((digest.readUInt32BE(offset) & 0x7fffffff) % (10 ** totp.digits)).padStart(totp.digits, '0')
}

export async function scanPrivateFiles(directory, values) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    requireLive(!entry.isSymbolicLink(), 'unexpected-runtime-symlink')
    const path = join(directory, entry.name)
    if (entry.isDirectory()) await scanPrivateFiles(path, values)
    else if (entry.isFile()) {
      const bytes = await readFile(path)
      requireLive(!values.some(value => value && bytes.includes(Buffer.from(value))), 'plaintext-private-value-persisted')
    }
  }
}

export async function createRuntime(root) {
  root = await realpath(root)
  requireLive((await lstat(join(root, '.git'))).isFile(), 'isolated-worktree-required')
  for (const directory of [join(root, '.e2e'), join(root, '.e2e/mcp-live')]) {
    await mkdir(directory, { mode: 0o700 }).catch(error => {
      if (error.code !== 'EEXIST') throw new LiveFailure('runtime-directory-failed')
    })
    const stat = await lstat(directory)
    requireLive(stat.isDirectory() && !stat.isSymbolicLink(), 'unsafe-runtime-parent')
  }
  const id = randomBytes(10).toString('hex')
  const path = join(root, '.e2e/mcp-live', id)
  await mkdir(path, { mode: 0o700 })
  await writeFile(join(path, 'owner'), JSON.stringify({ root, id }), { mode: 0o600, flag: 'wx' })
  for (const directory of ['storage/framework/cache/data', 'storage/framework/sessions', 'storage/framework/views', 'storage/logs', 'tmp']) {
    await mkdir(join(path, directory), { mode: 0o700, recursive: true })
  }
  return { root, path, id }
}

export async function assertRuntime(runtime) {
  requireLive(/^[a-f0-9]{20}$/.test(runtime.id) && runtime.id.length === 20, 'invalid-runtime-id')
  requireLive(runtime.path === join(runtime.root, '.e2e/mcp-live', runtime.id), 'invalid-runtime-path')
  for (const directory of [runtime.root, join(runtime.root, '.e2e'), join(runtime.root, '.e2e/mcp-live'), runtime.path]) {
    const stat = await lstat(directory)
    requireLive(stat.isDirectory() && !stat.isSymbolicLink(), 'unsafe-runtime-directory')
  }
  const owner = privateJson(await readFile(join(runtime.path, 'owner')))
  requireLive(owner.root === runtime.root && owner.id === runtime.id, 'runtime-owner-mismatch')
}

export async function removeRuntime(runtime) {
  await assertRuntime(runtime)
  await rm(runtime.path, { recursive: true })
}

export async function reservePort() {
  const server = net.createServer()
  await listenLoopback(server)
  const port = server.address().port
  await closeServer(server)
  return port
}

export function listenLoopback(server, port = 0) {
  return new Promise((resolve, reject) => {
    const error = () => reject(new LiveFailure('loopback-listener-failed'))
    server.once('error', error)
    server.listen(port, '127.0.0.1', () => {
      server.off('error', error)
      server.on('error', () => { server.liveFailure = 'loopback-listener-failed' })
      resolve(server)
    })
  })
}

export function closeServer(server) {
  if (!server.listening) return Promise.resolve()
  server.closeAllConnections?.()
  return new Promise((resolve, reject) => server.close(error => error
    ? reject(new LiveFailure('loopback-close-failed')) : resolve()))
}

export function rsaPair() {
  return generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  })
}

export async function localCertificate(environment) {
  const { privateKey } = rsaPair()
  // The key is handed over as a real file rather than /dev/stdin: the meaning of
  // that path depends on how the platform wires a piped descriptor, which made
  // certificate generation fail on Linux while succeeding on macOS.
  const directory = await mkdtemp(join(tmpdir(), 'formy-mcp-tls-'))
  const keyPath = join(directory, 'key.pem')
  let certificate
  try {
    await writeFile(keyPath, privateKey, { mode: 0o600 })
    certificate = await runPrivate('openssl', [
      'req', '-new', '-x509', '-sha256', '-days', '1', '-key', keyPath,
      '-subj', '/CN=localhost', '-addext', 'subjectAltName=DNS:localhost',
    ], { env: environment, capture: true, timeout: 15000 }, 'test-certificate-failed')
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
  requireLive(new X509Certificate(certificate).checkHost('localhost') === 'localhost', 'test-certificate-host-mismatch')
  return { key: privateKey, cert: certificate }
}

/**
 * @param {string} origin
 * @param {string} path
 * @param {{method?: string, headers?: import('node:http').OutgoingHttpHeaders, body?: string | Buffer, ca?: string | Buffer, timeout?: number}} [options]
 * @returns {Promise<{status: number, headers: import('node:http').IncomingHttpHeaders, bytes: Buffer}>}
 */
export function privateRequest(origin, path, { method = 'GET', headers = {}, body, ca, timeout = 15000 } = {}) {
  return privateStep('private-request-failed', () => new Promise((resolve, reject) => {
    const url = new URL(path, origin)
    requireLive(url.origin === origin && !url.username && !url.password, 'private-request-origin-mismatch')
    requireLive(url.hostname === 'localhost' && url.protocol === 'https:', 'private-request-origin-unsafe')
    const request = https.request(url, { method, headers, ca, family: 4 }, response => {
      if (typeof response.statusCode !== 'number') {
        response.destroy()
        reject(new LiveFailure('private-response-status-missing'))
        return
      }
      let bytes = Buffer.alloc(0)
      response.on('data', chunk => {
        if (bytes.length + chunk.length > 1024 * 1024) {
          response.destroy()
          reject(new LiveFailure('private-response-too-large'))
        } else bytes = Buffer.concat([bytes, chunk])
      })
      response.on('end', () => resolve({ status: response.statusCode, headers: response.headers, bytes }))
      response.on('error', () => reject(new LiveFailure('private-response-failed')))
    })
    request.setTimeout(timeout, () => request.destroy())
    request.on('error', () => reject(new LiveFailure('private-request-failed')))
    request.end(body)
  }))
}

export async function startProxy(tls, targets) {
  const server = https.createServer(tls, (request, response) => {
    if (request.headers.host !== `localhost:${server.address().port}`) {
      response.writeHead(400, { 'Cache-Control': 'no-store' }).end()
      return
    }
    let incoming
    try {
      incoming = new URL(request.url, 'https://localhost')
    } catch {
      response.writeHead(400, { 'Cache-Control': 'no-store' }).end()
      return
    }
    const isApi = /^\/(?:mcp(?:\/|$)|\.well-known\/|api(?:\/|$))/.test(incoming.pathname)
      && !incoming.pathname.startsWith('/api/_nuxt_icon/')
    const target = isApi ? targets.api : targets.client
    if (!target) {
      response.writeHead(503, { 'Cache-Control': 'no-store' }).end()
      return
    }
    const path = isApi ? request.url.replace(/^\/api(?=\/|$)/, '') || '/' : request.url
    const forwarded = http.request({
      host: '127.0.0.1', port: target, path, method: request.method,
      headers: {
        ...request.headers,
        host: request.headers.host,
        'x-forwarded-host': request.headers.host,
        'x-forwarded-proto': 'https',
        'x-forwarded-port': String(server.address().port),
        'x-forwarded-for': '127.0.0.1',
      },
    }, upstream => {
      response.writeHead(upstream.statusCode, upstream.headers)
      upstream.on('error', () => response.destroy())
      upstream.pipe(response)
    })
    forwarded.on('error', () => {
      if (!response.headersSent) response.writeHead(502, { 'Cache-Control': 'no-store' })
      response.end()
    })
    request.on('aborted', () => forwarded.destroy())
    request.on('error', () => forwarded.destroy())
    response.on('close', () => { if (!response.writableFinished) forwarded.destroy() })
    request.pipe(forwarded)
  })
  await listenLoopback(server)
  return { server, origin: `https://localhost:${server.address().port}` }
}
