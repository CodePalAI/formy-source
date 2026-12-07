import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { workflowJob } from '../utils/workflow'

const clientRoot = resolve(__dirname, '../..')
const { scripts }: { scripts: Record<string, string> } = JSON.parse(readFileSync(join(clientRoot, 'package.json'), 'utf8'))
const testScripts = ['test', 'test:ui', 'test:seo:indexability']
const callerOptions = '--max-old-space-size=6144 --stack-trace-limit=37 --import="./caller preload.mjs"'
let fixture: string

const probeBody = `
console.log(JSON.stringify({
  options: process.env.NODE_OPTIONS,
  heapMiB: getHeapStatistics().heap_size_limit / 1024 / 1024,
  stackTraceLimit: Error.stackTraceLimit,
  callerLoaded: globalThis.callerLoaded === true,
  storage: typeof Object.getOwnPropertyDescriptor(globalThis, 'localStorage')?.value?.getItem,
}))
`
const probe = `import { getHeapStatistics } from 'node:v8'\n${probeBody}`

beforeAll(() => {
  fixture = mkdtempSync(join(tmpdir(), 'formy-node-options-'))
  mkdirSync(join(fixture, 'scripts'))
  mkdirSync(join(fixture, 'bin'))
  mkdirSync(join(fixture, 'node_modules/nuxt/bin'), { recursive: true })
  mkdirSync(join(fixture, 'node_modules/@nuxt/cli'), { recursive: true })
  writeFileSync(join(fixture, 'package.json'), '{"type":"module"}')
  writeFileSync(join(fixture, 'caller preload.mjs'), 'globalThis.callerLoaded = true\n')
  writeFileSync(join(fixture, 'scripts/node-localstorage-polyfill.mjs'),
    readFileSync(join(clientRoot, 'scripts/node-localstorage-polyfill.mjs')))
  writeFileSync(join(fixture, 'node_modules/nuxt/bin/nuxt.mjs'), probe)
  for (const name of ['build.mjs', 'build-stage.mjs', 'build-identity.mjs', 'build-report.mjs', 'sentry-sourcemaps.mjs', 'verify-public-assets.mjs']) {
    writeFileSync(join(fixture, 'scripts', name), readFileSync(join(clientRoot, 'scripts', name)))
  }
  // The real sentry-cli (debug id injection) and Nitro's etag (the public
  // asset check that ends every build), as the build resolves them.
  for (const pkg of ['nitropack', '@sentry/cli']) {
    mkdirSync(dirname(join(fixture, 'node_modules', pkg)), { recursive: true })
    symlinkSync(realpathSync(join(clientRoot, 'node_modules', pkg)), join(fixture, 'node_modules', pkg), 'dir')
  }
  // build-stage.mjs coarsens the copies of magic-string Nuxt's build loads.
  mkdirSync(join(fixture, 'node_modules/unimport'), { recursive: true })
  mkdirSync(join(fixture, 'node_modules/magic-string'), { recursive: true })
  writeFileSync(join(fixture, 'node_modules/nuxt/package.json'), '{"name":"nuxt"}')
  writeFileSync(join(fixture, 'node_modules/unimport/package.json'), '{"name":"unimport"}')
  writeFileSync(join(fixture, 'node_modules/magic-string/package.json'), '{"name":"magic-string","main":"index.cjs"}')
  writeFileSync(join(fixture, 'node_modules/magic-string/index.cjs'),
    'module.exports = class MagicString { generateDecodedMap(options) { return options } }\n')
  writeFileSync(join(fixture, 'node_modules/@nuxt/cli/package.json'),
    '{"type":"module","exports":"./index.mjs"}')
  writeFileSync(join(fixture, 'node_modules/@nuxt/cli/index.mjs'), `
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { getHeapStatistics } from 'node:v8'
export async function runCommand(name, args, { overrides }) {
  const rootDir = process.cwd()
  const buildDir = join(rootDir, '.nuxt')
  const nuxt = { options: {
    rootDir, buildDir, buildId: 'fixture-build',
    runtimeConfig: { public: { appVersion: 'fixture-revision' } },
  } }
  const nitro = {
    options: { output: { publicDir: join(rootDir, '.output/public') }, prerender: { routes: [], crawlLinks: false } },
    hooks: { hook() {} },
  }
  overrides.hooks['nitro:init'](nitro)
  overrides.hooks.ready(nuxt)
  if (process.argv[2] === 'vue') {
    overrides.hooks['build:before']()
    for (const kind of ['client', 'server']) {
      const directory = join(buildDir, 'dist', kind)
      mkdirSync(directory, { recursive: true })
      writeFileSync(join(directory, 'entry.mjs'), 'export default {}')
      writeFileSync(join(directory, 'entry.mjs.map'), '{"version":3,"mappings":"AAAA"}')
    }
  }
  overrides.hooks['nitro:build:before'](nitro)
  if (process.argv[2] === 'nitro') {
    // What Nitro leaves: a server bundle with its (here empty) public asset table.
    mkdirSync(join(rootDir, '.output/server'), { recursive: true })
    writeFileSync(join(rootDir, '.output/server/index.mjs'), 'const assets = {};\\n')
  }
  ${probeBody}
}
`)
  writeFileSync(join(fixture, 'bin/vitest'), `#!/usr/bin/env node\n${probe}`, { mode: 0o755 })
})

afterAll(() => {
  if (fixture) rmSync(fixture, { recursive: true, force: true })
})

function scriptEnvironment(nodeOptions?: string) {
  const env = { ...process.env }
  delete env.NODE_OPTIONS
  // Node options are the subject here, not whether Sentry injection is required.
  delete env.CI
  delete env.FORMY_SENTRY_INJECT_REQUIRED
  delete env.SENTRY_AUTH_TOKEN
  if (nodeOptions !== undefined) env.NODE_OPTIONS = nodeOptions
  env.PATH = `${dirname(process.execPath)}:${join(fixture, 'bin')}:${process.env.PATH}`
  return env
}

function runScript(name: string, nodeOptions?: string) {
  // Execute the actual package command with only Nuxt/Vitest replaced by probes.
  const output = execFileSync('/bin/sh', ['-c', scripts[name]], {
    cwd: fixture,
    env: scriptEnvironment(nodeOptions),
    encoding: 'utf8',
    timeout: 5000,
  })
  const results = output.split('\n').filter((line) => line.startsWith('{')).map((line) => JSON.parse(line))
  expect(results).toHaveLength(name === 'build' ? 2 : 1)
  for (const result of results) expect(result).toEqual(results[0])
  return results[0]
}

function expectHeap(actual: number, oldSpace: number) {
  // Total heap includes young space, whose default varies by Node/platform.
  const expected = execFileSync(process.execPath, [
    `--max-old-space-size=${oldSpace}`,
    '-p', 'require("node:v8").getHeapStatistics().heap_size_limit / 1024 / 1024',
  ], { env: scriptEnvironment(), encoding: 'utf8', timeout: 5000 })
  expect(actual).toBe(Number(expected))
}

describe('package commands preserve caller Node options', () => {
  it('honors a caller heap above the default instead of replacing it', () => {
    expectHeap(runScript('build', '--max-old-space-size=10240').heapMiB, 10240)
  })

  it.each(['build', ...testScripts])('%s preserves caller heap, flags and quoted preload paths', (name) => {
    const result = runScript(name, callerOptions)
    expectHeap(result.heapMiB, 6144)
    expect(result.stackTraceLimit).toBe(37)
    expect(result.callerLoaded).toBe(true)
    expect(result.options).toContain(callerOptions)
    if (testScripts.includes(name)) expect(result.storage).toBe('function')
  })

  it.each([undefined, '', '--stack-trace-limit=37'])('build retains its default heap without a caller heap (%s)', (options) => {
    expectHeap(runScript('build', options).heapMiB, 5632)
  })

  it.each(testScripts)('%s still preloads working localStorage without caller options', (name) => {
    const result = runScript(name)
    expect(result.storage).toBe('function')
    expect(result.options).toContain('--import=./scripts/node-localstorage-polyfill.mjs')
  })

  it('does not silently discard invalid caller options', () => {
    const result = spawnSync('/bin/sh', ['-c', scripts.build], {
      cwd: fixture,
      env: scriptEnvironment('--formy-invalid-node-option'),
      encoding: 'utf8',
      timeout: 5000,
    })
    expect(result.status).not.toBe(0)
    expect(result.stderr).toContain('--formy-invalid-node-option')
  })
})

describe('Docker build and runtime heaps have separate budgets', () => {
  it('keeps the standalone CI build on the same budget with explicit caller coverage', () => {
    const workflow = readFileSync(resolve(clientRoot, '../.github/workflows/formy-ci.yml'), 'utf8')
    const buildJob = workflowJob(workflow, 'frontend-build')
    const buildStep = buildJob.match(/      - name: Build[^\n]*\n[\s\S]*?        run: npm run build/)?.[0]
    expect(buildStep).toContain('NODE_OPTIONS: --max-old-space-size=5632')
    expect(buildJob).toContain('if: inputs.caller_builds_client != true')
  })

  it('uses the build budget without leaking it into the unprivileged runtime', () => {
    const stages = readFileSync(resolve(clientRoot, '../docker/Dockerfile.client'), 'utf8').split(/^FROM /m)
    // stages[1] installs the dependencies; stages[2] builds; stages[3] runs.
    expect(stages).toHaveLength(4)
    expect(stages[1]).not.toContain('NODE_OPTIONS')
    stages.splice(1, 1)
    expect(stages[1]).toContain('ARG CLIENT_BUILD_HEAP_MB=5632')
    // One build budget: package.json's default is the Docker build's.
    expect(scripts.build).toContain('--max-old-space-size=5632 ')
    expect(stages[1]).toContain('ENV NODE_OPTIONS="--max-old-space-size=${CLIENT_BUILD_HEAP_MB}"')
    expect(stages[1]).toContain('ARG CLIENT_BUILD_INTERMEDIATE_PUBLIC=false')
    expect(stages[1]).toContain('ENV CLIENT_BUILD_INTERMEDIATE_PUBLIC=$CLIENT_BUILD_INTERMEDIATE_PUBLIC')
    expect(stages[2]).toContain('ENV NODE_OPTIONS="--max-old-space-size=1536"')
    expect(stages[2]).not.toContain('CLIENT_BUILD_HEAP_MB')
    expect(stages[2]).not.toContain('CLIENT_BUILD_INTERMEDIATE_PUBLIC')
    expect(stages[2]).not.toContain('--max-old-space-size=5632')
    expect(stages[2]).toMatch(/^USER node$/m)
    expect(stages[2]).toContain('"--import", "/app/nitro-keepalive.mjs"')
  })
})

describe('client image diagnostics stay bounded and separate from the build', () => {
  const deployment = readFileSync(resolve(clientRoot, '../.github/workflows/deploy-prod.yml'), 'utf8')
  const clientJob = deployment.split('  build-client:\n')[1].split('\n  publish-assets:')[0]
  const helperPath = resolve(clientRoot, '../scripts/ci/client-build-diagnostics.sh')

  it('persists preflight evidence before starting the sampler or either build attempt', () => {
    const preflight = clientJob.indexOf('name: Capture client build preflight')
    const upload = clientJob.indexOf('name: Preserve client build preflight')
    const sampler = clientJob.indexOf('name: Start client build sampler')
    const build = clientJob.indexOf('name: Build & push formy-client')
    expect(preflight).toBeGreaterThan(0)
    expect(upload).toBeGreaterThan(preflight)
    expect(sampler).toBeGreaterThan(upload)
    expect(build).toBeGreaterThan(sampler)
    expect(clientJob.slice(upload, sampler)).toContain('if-no-files-found: error')
    expect(clientJob.slice(upload, sampler)).toContain("if: always() && steps.client_preflight.outcome != 'skipped'")
    expect(clientJob).toContain("timeout-minutes: ${{ contains(vars.FORMY_IMAGE_PLATFORMS || 'linux/arm64', 'linux/arm64') && 75 || 45 }}")
    expect(clientJob).toContain("runs-on: ${{ vars.FORMY_CLIENT_BUILD_RUNNER || vars.FORMY_ACTIONS_RUNNER || vars.FORMY_ARM64_RUNNER || 'ubuntu-24.04-arm' }}")
  })

  it('lets a variable move the build to a larger runner and heap, defaulting to the Dockerfile budget', () => {
    const dockerfileHeap = readFileSync(resolve(clientRoot, '../docker/Dockerfile.client'), 'utf8')
      .match(/^ARG CLIENT_BUILD_HEAP_MB=(\d+)$/m)?.[1]
    expect(dockerfileHeap).toBe('5632')
    const heapArgs = clientJob.match(/^ {12}CLIENT_BUILD_HEAP_MB=.*$/gm) ?? []
    expect(heapArgs).toHaveLength(2)
    for (const arg of heapArgs) {
      expect(arg.trim()).toBe(`CLIENT_BUILD_HEAP_MB=\${{ vars.FORMY_CLIENT_BUILD_HEAP_MB || '${dockerfileHeap}' }}`)
    }
  })

  it('keeps both existing build inputs and retry semantics unchanged', () => {
    const all = [...clientJob.matchAll(/uses: docker\/build-push-action@[0-9a-f]{40} # v7\.\d+\.\d+\n        with:\n([\s\S]*?platforms: \$\{\{ env\.IMAGE_PLATFORMS \}\})/g)]
    expect(all).toHaveLength(3)
    const [warm, ...builds] = all
    // Only the dependency stage is cached; the image builds read it and write nothing.
    expect(warm[1]).toContain('target: javascript-deps')
    expect(warm[1]).toContain('outputs: type=cacheonly')
    expect(warm[1]).toContain('cache-from: type=gha,scope=formy-client-deps')
    expect(warm[1]).toContain('cache-to: type=gha,mode=max,scope=formy-client-deps')
    const withoutComments = (value: string) => value.replace(/^\s*#[^\n]*\n/gm, '')
    expect(withoutComments(builds[0][1])).toBe(withoutComments(builds[1][1]))
    expect(clientJob).toContain("if: steps.push_client.outcome == 'failure'")
    expect(clientJob).toContain('continue-on-error: true')
    expect(builds[0][1]).toContain('sentry_auth_token=${{ secrets.SENTRY_AUTH_TOKEN }}')
    expect(builds[0][1]).toContain('cache-from: type=gha,scope=formy-client-deps')
    expect(builds[0][1]).not.toContain('cache-to:')
    expect(builds[0][1]).toContain('push: true')
  })

  it('runs owned sampler cleanup even after failure or cancellation', () => {
    const cleanup = clientJob.slice(clientJob.indexOf('name: Stop client build sampler'))
    expect(cleanup).toContain('if: always()')
    expect(cleanup).toContain('timeout-minutes: 1')
    expect(cleanup).toContain('client-build-diagnostics.sh stop')
    const helper = readFileSync(helperPath, 'utf8')
    expect(helper).not.toMatch(/\b(?:nohup|disown|setsid|pkill|killall)\b/)
    expect(helper).not.toMatch(/(?:unset|export)\s+RUNNER_TRACKING_ID/)
    expect(helper).not.toContain('/environ')
    expect(helper).not.toContain('/cmdline')
    expect(helper).not.toMatch(/\b(?:printenv|set -x)\b/)
    expect(helper).toContain('sample <= 90')
    expect(helper).toContain('sleep 30')
    expect(helper).toContain('timeout --kill-after=2s 43m')
  })

  it('uploads only named diagnostic files with short retention, never an entire directory', () => {
    const uploads = [...clientJob.matchAll(/uses: actions\/upload-artifact@[0-9a-f]{40} # v7\.\d+\.\d+\n        with:\n([\s\S]*?)(?=\n      - |$)/g)]
      .map(match => match[1])
    const diagnostics = uploads.filter(upload => upload.includes('name: client-build-'))
    expect(diagnostics).toHaveLength(2)
    // The one other upload is the public asset tree; see ecr-egress-contract.test.ts.
    expect(uploads.filter(upload => !diagnostics.includes(upload)).map(upload => upload.match(/^ +path: (.*)$/m)?.[1]))
      .toEqual(['${{ runner.temp }}/formy-client-public/'])
    for (const upload of diagnostics) {
      expect(upload).toContain('retention-days: 7')
      expect(upload).not.toMatch(/path:\s*[^\n]*\*/)
      for (const line of upload.split('\n').filter(line => line.includes('${{ runner.temp }}'))) {
        expect(line.trim()).toMatch(/\/(?:preflight|samples|failure|cleanup)\.txt$/)
      }
    }
  })
})

describe('client diagnostic helper with system-command fixtures', () => {
  const helper = resolve(clientRoot, '../scripts/ci/client-build-diagnostics.sh')
  const commandStub = `#!/usr/bin/env node
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
const command = path.basename(process.argv[1])
const args = process.argv.slice(2)
fs.appendFileSync(process.env.FIXTURE_TRACE, JSON.stringify({ command, args }) + '\\n')
const run = (executable, arguments_) => {
  const child = spawnSync(executable, arguments_, { stdio: 'inherit' })
  process.exit(child.status ?? 1)
}
if (command === 'timeout') {
  if (!/^--kill-after=[12]s$/.test(args[0]) || !/^(2s|5s|43m)$/.test(args[1])) process.exit(90)
  if (args[1] === '43m') {
    fs.writeFileSync(process.env.FIXTURE_TRACKING, String(process.env.RUNNER_TRACKING_ID === 'fixture-tracking'))
    if (process.env.FIXTURE_IGNORE_TERM) process.on('SIGTERM', () => {})
    // A cleanup regression must not leave the test double running indefinitely.
    setTimeout(() => process.exit(0), 15000)
    setInterval(() => {}, 100)
  } else if (process.env.FIXTURE_TIMEOUT === args[2]) {
    console.error(process.env.FIXTURE_SECRET)
    process.exit(124)
  } else {
    run(args[2], args.slice(3))
  }
} else if (command === 'cat') {
  const stat = args[0].match(/^\\/proc\\/(\\d+)\\/stat$/)
  if (stat) {
    const status = spawnSync('/bin/ps', ['-p', stat[1], '-o', 'stat='], { encoding: 'utf8' })
    if (status.status !== 0 || !status.stdout.trim()) process.exit(1)
    const fields = [status.stdout.trim()[0], ...Array(18).fill('0'), process.env.FIXTURE_START_TICK || '777']
    console.log(stat[1] + ' (fixture supervisor) ' + fields.join(' '))
  } else if (args[0].startsWith('/proc/') || args[0].startsWith('/sys/fs/cgroup/')) {
    console.log('fixture_numeric_value=0')
  } else {
    run('/bin/cat', args)
  }
} else if (command === 'awk' && args.at(-1).startsWith('/proc/')) {
  console.log(args.at(-1) === '/proc/self/cgroup' ? '/fixture-group' : 'fixture_numeric_value=0')
} else if (command === 'awk') {
  run('/usr/bin/awk', args)
} else if (command === 'docker') {
  if (process.env.FIXTURE_LARGE_OUTPUT) {
    console.error(process.env.FIXTURE_SECRET)
    process.stdout.write('7'.repeat(20000))
  } else if (args.includes('--format') || (args[0] === 'buildx' && args[1] === 'version') ||
    (args[0] === 'exec' && ['cat', 'buildkitd'].includes(args[2]))) {
    console.log('fixture_docker_value=1')
  } else {
    console.log(process.env.FIXTURE_SECRET)
    process.exit(91)
  }
} else if (command === 'journalctl') {
  console.log('Out of memory: Killed process 123 (node) total-vm:999kB secret=' + process.env.FIXTURE_SECRET)
  console.log('Out of memory: Killed process 456 (' + process.env.FIXTURE_SECRET + ') total-vm:999kB')
} else if (command === 'df' || command === 'uname') {
  console.log('fixture_capacity_value=1')
} else {
  process.exit(92)
}
`

  function diagnosticFixture() {
    const root = mkdtempSync(join(fixture, 'diagnostics-'))
    const bin = join(root, 'bin')
    const output = join(root, 'formy-client-diagnostics')
    mkdirSync(bin)
    mkdirSync(output)
    for (const name of ['timeout', 'cat', 'awk', 'docker', 'journalctl', 'df', 'uname']) {
      writeFileSync(join(bin, name), commandStub, { mode: 0o755 })
    }
    const env = {
      ...scriptEnvironment(),
      PATH: `${bin}:${dirname(process.execPath)}:${process.env.PATH}`,
      RUNNER_TEMP: root,
      RUNNER_TRACKING_ID: 'fixture-tracking',
      FIXTURE_TRACE: join(root, 'trace.jsonl'),
      FIXTURE_TRACKING: join(root, 'tracking'),
      FIXTURE_SECRET: 'private-fixture-value-never-retain',
    }
    const run = (mode: string, overrides = {}) => spawnSync('/bin/bash', [helper, mode, output, 'fixture-builder'], {
      cwd: clientRoot,
      env: { ...env, ...overrides },
      encoding: 'utf8',
      timeout: 20000,
    })
    return { output, env, run }
  }

  it('captures allowlisted preflight data and only sanitized kernel evidence', () => {
    const { output, env, run } = diagnosticFixture()
    expect(run('preflight').status).toBe(0)
    expect(run('failure').status).toBe(0)
    const preflight = readFileSync(join(output, 'preflight.txt'), 'utf8')
    const failure = readFileSync(join(output, 'failure.txt'), 'utf8')
    expect(preflight).toContain('runner-memory.max')
    expect(preflight).toContain('buildkit-version')
    expect(failure).toContain('kernel_oom_event=Killed process 123 (node)')
    expect(failure).toContain('kernel_oom_messages=2')
    expect(preflight + failure).not.toContain(env.FIXTURE_SECRET)
    const commands = readFileSync(env.FIXTURE_TRACE, 'utf8')
    expect(commands).not.toContain('"logs"')
    expect(commands).not.toContain('/environ')
    expect(commands).not.toContain('/cmdline')
  }, 30000)

  it('bounds oversized stdout and suppresses arbitrary diagnostic stderr', () => {
    const { output, env, run } = diagnosticFixture()
    expect(run('preflight', { FIXTURE_LARGE_OUTPUT: '1' }).status).toBe(0)
    const preflight = readFileSync(join(output, 'preflight.txt'), 'utf8')
    expect(preflight).not.toContain('7'.repeat(2049))
    expect(preflight.length).toBeLessThan(50 * 1024)
    expect(preflight).not.toContain(env.FIXTURE_SECRET)
    expect(preflight).toContain('output_cap_bytes=2048')
  }, 30000)

  it('reports probe timeouts rather than fabricating successful capacity observations', () => {
    const { output, env, run } = diagnosticFixture()
    expect(run('preflight', { FIXTURE_TIMEOUT: 'docker' }).status).toBe(0)
    const preflight = readFileSync(join(output, 'preflight.txt'), 'utf8')
    expect(preflight).toContain('probe_exit=124')
    expect(preflight).not.toContain('fixture_docker_value=1')
    expect(preflight).not.toContain(env.FIXTURE_SECRET)
  }, 30000)

  it('preserves job tracking and terminates only a matching sampler start identity', () => {
    const { output, env, run } = diagnosticFixture()
    expect(run('start').status).toBe(0)
    try {
      expect(readFileSync(env.FIXTURE_TRACKING, 'utf8')).toBe('true')
      const identity = readFileSync(join(output, 'sampler.pid'), 'utf8')
      expect(identity).toMatch(/^[1-9][0-9]* 777\n$/)
      const reused = run('stop', { FIXTURE_START_TICK: '888' })
      expect(reused.status).toBe(1)
      expect(readFileSync(join(output, 'cleanup.txt'), 'utf8')).toContain('PID was reused')
      expect(run('start').status).toBe(1)
    } finally {
      expect(run('stop').status).toBe(0)
    }
    expect(readFileSync(env.FIXTURE_TRACE, 'utf8')).toContain('"43m"')
  }, 30000)

  it.each(['0 777', '1 777', '99999999999999 777', '123 invalid'])('rejects unsafe cleanup identity %s', (identity) => {
    const { output, run } = diagnosticFixture()
    writeFileSync(join(output, 'sampler.pid'), identity + '\n')
    expect(run('stop').status).toBe(1)
    expect(readFileSync(join(output, 'cleanup.txt'), 'utf8')).toContain('Invalid sampler identity')
  })

  it('bounds cleanup when the owned sampler ignores TERM', () => {
    const { output, run } = diagnosticFixture()
    expect(run('start', { FIXTURE_IGNORE_TERM: '1' }).status).toBe(0)
    try {
      expect(run('stop').status).toBe(0)
      expect(readFileSync(join(output, 'cleanup.txt'), 'utf8')).toContain('forced termination')
    } finally {
      expect(run('stop').status).toBe(0)
    }
  }, 30000)

  it('handles a skipped sampler and rejects undeclared command modes', () => {
    const { output, run } = diagnosticFixture()
    expect(run('stop').status).toBe(0)
    expect(readFileSync(join(output, 'cleanup.txt'), 'utf8')).toContain('not started')
    expect(run('exec').status).toBe(2)
  })

  it('does not pretend an unrecorded startup was a skipped sampler', () => {
    const { output, run } = diagnosticFixture()
    writeFileSync(join(output, 'sampler-starting'), '123\n')
    expect(run('stop').status).toBe(1)
    expect(readFileSync(join(output, 'cleanup.txt'), 'utf8')).toContain('refusing unverified termination')
  })
})
