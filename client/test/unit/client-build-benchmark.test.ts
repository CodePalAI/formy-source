import { spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { brotliCompressSync, gzipSync } from 'node:zlib'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { withoutCheckoutAttempt } from '../utils/workflow'

const repoRoot = resolve(__dirname, '../../..')
const verifier = join(repoRoot, 'scripts/ci/verify-client-build.mjs')
const workflow = readFileSync(join(repoRoot, '.github/workflows/formy-ci.yml'), 'utf8')
const benchmark = workflow.split('\n  benchmark-client-build:\n')[1].split('\n  notify:\n')[0]
let fixture: string

function benchmarkCommand(name: string) {
  const step = benchmark.split(`      - name: ${name}\n`)[1]?.split(/\n      - /)[0]
  const command = step?.match(/        run: \|\n((?:          .*\n|\n)+)/)?.[1].replace(/^          /gm, '')
  if (!command) throw new Error(`Missing benchmark shell command: ${name}`)
  return command
}

beforeEach(() => {
  fixture = mkdtempSync(join(tmpdir(), 'formy-client-output-'))
  for (const directory of ['public/_nuxt', 'public/fonts', 'server/chunks']) {
    mkdirSync(join(fixture, directory), { recursive: true })
  }
  const script = 'export default { ready: true }'
  writeFileSync(join(fixture, 'server/index.mjs'), script)
  writeFileSync(join(fixture, 'server/chunks/server.mjs'), script)
  writeFileSync(join(fixture, 'server/chunks/server.mjs.map'), JSON.stringify({
    version: 3, sources: ['original.js'], names: [], mappings: 'AAAA',
  }))
  writeFileSync(join(fixture, 'public/_nuxt/app.js'), script)
  writeFileSync(join(fixture, 'public/_nuxt/app.js.gz'), gzipSync(script))
  writeFileSync(join(fixture, 'public/_nuxt/app.js.br'), brotliCompressSync(script))
  writeFileSync(join(fixture, 'public/_nuxt/app.css'), '@font-face { src: url("../fonts/site.woff2"); }')
  writeFileSync(join(fixture, 'public/fonts/site.woff2'), 'fixture-font')
})

afterEach(() => rmSync(fixture, { recursive: true, force: true }))

function runVerifier(overrides: Record<string, string> = {}, stdin = false) {
  return spawnSync(process.execPath, stdin
    ? ['--input-type=module', '-', fixture, 'release-fixture']
    : [verifier, fixture, 'release-fixture'], {
    encoding: 'utf8',
    input: stdin ? readFileSync(verifier, 'utf8') : undefined,
    timeout: 5000,
    env: {
      ...process.env,
      NODE_OPTIONS: '--max-old-space-size=1536',
      APP_VERSION: 'release-fixture',
      NUXT_APP_VERSION: 'release-fixture',
      NUXT_PUBLIC_SOURCE_CODE_URL: 'https://github.com/CodePalAI/formy-source/archive/refs/tags/source-release-fixture.tar.gz',
      ...overrides,
    },
  })
}

function runComparison(overrides: Record<string, string>, heap = '6144', publicOutput = 'true') {
  mkdirSync(join(fixture, 'docker'), { recursive: true })
  writeFileSync(join(fixture, 'docker/Dockerfile.client'),
    `ARG CLIENT_BUILD_HEAP_MB=${heap}\nARG CLIENT_BUILD_INTERMEDIATE_PUBLIC=${publicOutput}\n`)
  const output = join(fixture, 'comparison-output')
  writeFileSync(output, '')
  const result = spawnSync('bash', ['-c', benchmarkCommand('Require explicit benchmark mode')], {
    cwd: fixture,
    encoding: 'utf8',
    timeout: 5000,
    env: {
      ...process.env,
      FRONTEND_BENCHMARK: 'true',
      REQUESTED_HEAP: 'disabled',
      PUBLIC_OUTPUT: 'disabled',
      ...overrides,
      GITHUB_OUTPUT: output,
    },
  })
  return { result, output: readFileSync(output, 'utf8') }
}

describe('built client artifact verification', () => {
  it.each([false, true])('verifies final compression, fonts and maps (stdin=%s)', (stdin) => {
    const result = runVerifier({}, stdin)
    expect(result.status, result.stderr).toBe(0)
    expect(JSON.parse(result.stdout)).toMatchObject({
      version: 'release-fixture', compressed: { gzip: 1, brotli: 1 }, fontReferences: 1, sourceMaps: 1,
    })
  })

  it.each(['APP_VERSION', 'NUXT_APP_VERSION', 'NODE_OPTIONS', 'NUXT_PUBLIC_SOURCE_CODE_URL'])('rejects changed runtime %s', (key) => {
    const result = runVerifier({ [key]: key === 'NODE_OPTIONS' ? '--max-old-space-size=6144' : 'wrong-value' })
    expect(result.status).not.toBe(0)
  })

  it('rejects compressed bytes that do not match the deployed original', () => {
    writeFileSync(join(fixture, 'public/_nuxt/app.js.br'), brotliCompressSync('different bytes'))
    const result = runVerifier()
    expect(result.status).not.toBe(0)
    expect(result.stderr).toContain('Compression changed')
  })

  it('rejects missing packaged fonts', () => {
    rmSync(join(fixture, 'public/fonts/site.woff2'))
    const result = runVerifier()
    expect(result.status).not.toBe(0)
    expect(result.stderr).toContain('Missing font')
  })

  it('rejects undownloaded font placeholders', () => {
    writeFileSync(join(fixture, 'public/fonts/site.woff2'), '')
    const result = runVerifier()
    expect(result.status).not.toBe(0)
    expect(result.stderr).toContain('Empty font')
  })

  it('rejects a build with no final source maps', () => {
    rmSync(join(fixture, 'server/chunks/server.mjs.map'))
    const result = runVerifier()
    expect(result.status).not.toBe(0)
    expect(result.stderr).toContain('Final source maps are missing')
  })

  it('rejects missing final compression and broken source maps', () => {
    rmSync(join(fixture, 'public/_nuxt/app.js.gz'))
    expect(runVerifier().status).not.toBe(0)
    writeFileSync(join(fixture, 'public/_nuxt/app.js.gz'), gzipSync('export default { ready: true }'))
    writeFileSync(join(fixture, 'server/chunks/server.mjs.map'), '{"version":2}')
    expect(runVerifier().status).not.toBe(0)
  })
})

describe('client build benchmarking cannot publish or replace normal CI', () => {
  it('is manual, disabled by default, and requires the separate frontend benchmark mode', () => {
    expect(workflow).toContain('benchmark_client_heap:')
    expect(workflow).toContain('benchmark_client_public_output:')
    expect(workflow).toMatch(/benchmark_client_heap:\n(?: {8}.*\n)* {8}default: "disabled"/)
    expect(workflow).toMatch(/benchmark_client_public_output:\n(?: {8}.*\n)* {8}default: "disabled"/)
    expect(benchmark).toContain("if: github.event_name == 'workflow_dispatch' && ((inputs.benchmark_client_heap != '' && inputs.benchmark_client_heap != 'disabled') || inputs.benchmark_client_public_output == 'final-only')")
    expect(benchmark).toContain('[ "$FRONTEND_BENCHMARK" != "true" ]')
    expect(benchmark).toContain('disabled:6144|disabled:5632|disabled:5120)')
    expect(benchmark).toContain("runs-on: ${{ vars.FORMY_ACTIONS_RUNNER || 'ubuntu-24.04' }}")
    expect(benchmark).toContain('timeout-minutes: 45')
  })

  it('uses identical source, version and architecture without pushing, exporting caches or uploading maps', () => {
    expect(benchmark.match(/uses: docker\/build-push-action@[0-9a-f]{40} # v7\./g)).toHaveLength(2)
    for (const field of ['context: .', 'file: docker/Dockerfile.client', 'push: false', 'load: true', 'platforms: linux/amd64']) {
      expect(benchmark.split(field)).toHaveLength(3)
    }
    expect(benchmark).not.toContain('push: true')
    expect(benchmark).not.toContain('cache-to:')
    expect(benchmark).not.toContain('secrets:')
    expect(benchmark).not.toContain('aws-actions/')
    expect(benchmark).not.toContain('id-token: write')
    expect(withoutCheckoutAttempt(benchmark)).not.toContain('continue-on-error:')
    for (const profile of ['baseline', 'candidate']) {
      expect(benchmark).toContain(`CLIENT_BUILD_HEAP_MB=\${{ steps.build_comparison.outputs.${profile}_heap }}`)
      expect(benchmark).toContain(`CLIENT_BUILD_INTERMEDIATE_PUBLIC=\${{ steps.build_comparison.outputs.${profile}_public }}`)
    }
  })

  it('bounds retained evidence, cleans up and verifies artifacts without starting the app', () => {
    expect(benchmark).toContain('retention-days: 1')
    expect(benchmark.match(/if: always\(\) && steps\.(?:baseline|candidate)_sampler\.outcome != 'skipped'/g)).toHaveLength(3)
    expect(benchmark.match(/--read-only --network none --cpus=1 --memory=512m/g)).toHaveLength(2)
    expect(benchmark.match(/scripts\/ci\/verify-client-build\.mjs/g)).toHaveLength(2)
    expect(benchmark).toContain('docker image rm --no-prune "$image"')
    expect(benchmark).toContain("assert.deepEqual(read('candidate'), read('baseline')")
    expect(benchmark).not.toMatch(/\b(?:system|builder) prune\b/)
  })

  it('gives each sampler its own directory without overriding a reserved Actions environment key', () => {
    expect(benchmark).not.toMatch(/^\s+RUNNER_TEMP:/m)
    expect(benchmark.match(/DIAGNOSTIC_TEMP: \$\{\{ runner.temp \}\}\/formy-heap-baseline/g)).toHaveLength(2)
    expect(benchmark.match(/DIAGNOSTIC_TEMP: \$\{\{ runner.temp \}\}\/formy-heap-candidate/g)).toHaveLength(2)
    expect(benchmark.match(/export RUNNER_TEMP="\$DIAGNOSTIC_TEMP"/g)).toHaveLength(4)
  })

  it.each(['baseline', 'candidate'])('runs the %s sampler in its isolated profile directory', (profile) => {
    mkdirSync(join(fixture, 'scripts/ci'), { recursive: true })
    writeFileSync(join(fixture, 'scripts/ci/client-build-diagnostics.sh'),
      'printf "%s|%s|%s\\n" "$RUNNER_TEMP" "$1" "$2"\n')
    const profileDir = join(fixture, `runner-temp/formy-heap-${profile}`)
    for (const operation of ['Start', 'Stop']) {
      const result = spawnSync('bash', ['-c', benchmarkCommand(`${operation} ${profile} diagnostics`)], {
        cwd: fixture,
        encoding: 'utf8',
        timeout: 5000,
        env: {
          ...process.env,
          RUNNER_TEMP: join(fixture, 'runner-temp'),
          DIAGNOSTIC_TEMP: profileDir,
          BUILDER: 'fixture-builder',
        },
      })
      expect(result.status, result.stderr).toBe(0)
      expect(result.stdout.trim().split('\n')).toEqual(
        (operation === 'Start' ? ['preflight', 'start'] : ['stop'])
          .map(mode => `${profileDir}|${mode}|${profileDir}/formy-client-diagnostics`),
      )
    }
  })
})

describe('client build comparisons change only one input', () => {
  it.each([
    { heap: '6144', publicOutput: 'true' },
    { heap: '5632', publicOutput: 'false' },
    { heap: '5120', publicOutput: 'false' },
  ])('keeps public output identical when comparing the $heap MiB heap', ({ heap, publicOutput }) => {
    const { result, output } = runComparison({ REQUESTED_HEAP: heap }, '6144', publicOutput)
    expect(result.status, result.stderr).toBe(0)
    expect(output).toBe(`baseline_heap=10240\ncandidate_heap=${heap}\nbaseline_public=${publicOutput}\ncandidate_public=${publicOutput}\n`)
  })

  it.each(['10240', '6144', '5632', '5120'])('keeps both asset profiles on the current %s MiB build heap', (heap) => {
    const { result, output } = runComparison({ PUBLIC_OUTPUT: 'final-only' }, heap)
    expect(result.status, result.stderr).toBe(0)
    expect(output).toBe(`baseline_heap=${heap}\ncandidate_heap=${heap}\nbaseline_public=true\ncandidate_public=false\n`)
  })

  const invalidComparisons: Record<string, string>[] = [
    {},
    { REQUESTED_HEAP: '6144', PUBLIC_OUTPUT: 'final-only' },
    { REQUESTED_HEAP: '12288' },
    { PUBLIC_OUTPUT: 'always' },
    { FRONTEND_BENCHMARK: 'false', REQUESTED_HEAP: '6144' },
  ]
  it.each(invalidComparisons)('rejects ambiguous, unbounded or unrequested comparisons (%j)', (overrides) => {
    const { result, output } = runComparison(overrides)
    expect(result.status).not.toBe(0)
    expect(output).toBe('')
  })

  it('rejects unrecognized Docker build defaults', () => {
    for (const [heap, publicOutput] of [['32768', 'true'], ['6144', 'unknown']]) {
      const { result, output } = runComparison({ PUBLIC_OUTPUT: 'final-only' }, heap, publicOutput)
      expect(result.status).not.toBe(0)
      expect(output).toBe('')
    }
  })
})
