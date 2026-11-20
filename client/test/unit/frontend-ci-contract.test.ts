import { spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { withoutCheckoutAttempt, workflowJob, workflowStep, workflowStepCommand } from '../utils/workflow'

// Most of these contracts run a workflow step's bash against stub node and npm
// binaries. On a loaded machine one run can outlast 5 s: preflight's UTC pass
// lost three of them to the spawn limit on 2026-11-02. A child that really
// hangs still stops at SPAWN_TIMEOUT_MS, well inside the test's own limit.
vi.setConfig({ testTimeout: 60_000 })
const SPAWN_TIMEOUT_MS = 30_000

const workflow = readFileSync(resolve(__dirname, '../../../.github/workflows/formy-ci.yml'), 'utf8')
const deployment = readFileSync(resolve(__dirname, '../../../.github/workflows/deploy-prod.yml'), 'utf8')
const plan = workflowJob(workflow, 'frontend-plan')
const checks = workflowJob(workflow, 'frontend-checks')
const tests = workflowJob(workflow, 'frontend-tests')
const build = workflowJob(workflow, 'frontend-build')
const frontend = workflowJob(workflow, 'frontend')
const deployCi = workflowJob(deployment, 'ci')
const clientImage = workflowJob(deployment, 'build-client')
const terraform = workflowJob(deployment, 'terraform')
const frontendJobs = ['frontend-plan', 'frontend-checks', 'frontend-tests', 'frontend-build']
const timezoneCommand = workflowStepCommand(tests, 'Test (TZ=UTC, TZ=Asia/Jerusalem)')
const planCommand = workflowStepCommand(plan, 'Plan frontend shards')
const gateCommand = workflowStepCommand(frontend, 'Require every frontend check')
const parseCommand = workflowStepCommand(build, 'Server bundle parses')
const deployInputs = { caller_builds_client: JSON.parse(workflowScalar(deployCi, 'caller_builds_client', 6)) }
// Needs a job waits for but whose result it ignores (deploy-seal-gate.test.ts).
const advisory = ['seal-gate']
const fixtures: string[] = []

type WorkflowContext = {
  github: { event_name: string, ref: string }
  inputs: Record<string, string | boolean>
  vars?: Record<string, string>
  needs: Record<string, { result: string, outputs?: Record<string, string> }>
  env: Record<string, string>
}

afterEach(() => {
  for (const fixture of fixtures.splice(0)) rmSync(fixture, { recursive: true, force: true })
})

function workflowScalar(body: string, key: string, indentation = 4) {
  const value = body.match(new RegExp(`^${' '.repeat(indentation)}${key}: (.+)$`, 'm'))?.[1]
  if (value === undefined) throw new Error(`Missing workflow value: ${key}`)
  return value
}

function expressionValue(expression: string, context: WorkflowContext, success = true) {
  // Execute the boolean/string subset used here, with Actions' missing-property default.
  const resolved = expression.replace(/^\$\{\{\s*|\s*\}\}$/g, '')
    .replace(/\b(?:github|inputs|vars|needs|env)(?:\.[\w-]+)+/g, (path) => {
      const value = path.split('.').reduce<unknown>((value, key) =>
        value && typeof value === 'object' ? (value as Record<string, unknown>)[key] : undefined, context)
      return JSON.stringify(value ?? '')
    })
  const format = (template: string, ...values: unknown[]) =>
    template.replace(/\{(\d+)\}/g, (_, index) => String(values[Number(index)]))
  return new Function('format', 'always', 'success', 'cancelled', `return (${resolved})`)(format, () => true, () => success, () => false)
}

function jobNeeds(body: string) {
  const value = body.match(/^    needs: (.+)$/m)?.[1]
  return value ? value.replace(/^\[|\]$/g, '').split(',').map(name => name.trim()) : []
}

// A job-level `success()` fails when any job further up the chain did not
// succeed, not only a direct need, so implicit gates are checked against
// every ancestor when a caller supplies them.
function jobScheduled(body: string, context: WorkflowContext, ancestors = jobNeeds(body)) {
  const condition = body.match(/^    if: (.+)$/m)?.[1] ?? 'success()'
  const success = ancestors.every(name => context.needs[name]?.result === 'success')
  return (/\b(?:always|success|cancelled)\(/.test(condition) || success)
    && Boolean(expressionValue(condition, context, success))
}

function jobAncestors(source: string, name: string): string[] {
  return [...new Set(jobNeeds(workflowJob(source, name)).flatMap(need => [need, ...jobAncestors(source, need)]))]
}

function workflowContext(eventName = 'workflow_dispatch', inputs: WorkflowContext['inputs'] = {}, results: Record<string, string> = {}): WorkflowContext {
  return {
    github: { event_name: eventName, ref: 'refs/heads/main' },
    inputs,
    needs: Object.fromEntries(frontendJobs.map(name => [name, { result: results[name] ?? 'success' }])),
    env: {},
  }
}

function expressionEnvironment(body: string, indentation: number, context: WorkflowContext) {
  return Object.fromEntries([...body.matchAll(new RegExp(`^${' '.repeat(indentation)}([A-Z_]+): (.+)$`, 'gm'))]
    .map(([, name, value]) => [name, String(expressionValue(value, context))]))
}

function runGate(context: WorkflowContext) {
  context.env = expressionEnvironment(workflow, 2, context)
  const bindings = expressionEnvironment(workflowStep(frontend, 'Require every frontend check'), 10, context)
  expect(jobScheduled(frontend, context)).toBe(true)
  return runStep(gateCommand, { ...context.env, ...bindings })
}

function runStep(command: string, overrides: Record<string, string> = {}, cpus = 2, files: Record<string, string> = {}) {
  const fixture = mkdtempSync(join(tmpdir(), 'formy-frontend-ci-'))
  fixtures.push(fixture)
  mkdirSync(join(fixture, 'bin'))
  for (const [name, content] of Object.entries(files)) {
    mkdirSync(dirname(join(fixture, name)), { recursive: true })
    writeFileSync(join(fixture, name), content)
  }
  writeFileSync(join(fixture, 'package.json'), '{"type":"module"}')
  writeFileSync(join(fixture, 'cpu-count.cjs'),
    'require("node:os").availableParallelism = () => Number(process.env.FIXTURE_CPUS)\n')
  writeFileSync(join(fixture, 'bin/node'), `#!${process.execPath}
import { spawnSync } from 'node:child_process'
import { appendFileSync } from 'node:fs'
if (process.argv[2] === '--check') {
  appendFileSync(process.env.FIXTURE_TRACE, JSON.stringify({ args: process.argv.slice(2) }) + '\\n')
}
const child = spawnSync(process.execPath, [
  '--require', process.env.FIXTURE_CPU_PRELOAD, ...process.argv.slice(2),
], { stdio: 'inherit' })
process.exit(child.status ?? 1)
`, { mode: 0o755 })
  writeFileSync(join(fixture, 'bin/npm'), `#!${process.execPath}
import { appendFileSync } from 'node:fs'
appendFileSync(process.env.FIXTURE_TRACE, JSON.stringify({
  timezone: process.env.TZ, args: process.argv.slice(2),
}) + '\\n')
process.exit(process.env.FAILING_TIMEZONE === process.env.TZ ? 1 : 0)
`, { mode: 0o755 })
  const trace = join(fixture, 'trace.jsonl')
  const summary = join(fixture, 'summary.md')
  const output = join(fixture, 'output')
  writeFileSync(trace, '')
  writeFileSync(summary, '')
  writeFileSync(output, '')
  const env = { ...process.env }
  delete env.NODE_OPTIONS
  const result = spawnSync('bash', ['-c', command], {
    cwd: fixture,
    env: {
      ...env,
      PATH: `${join(fixture, 'bin')}:${process.env.PATH}`,
      FRONTEND_TEST_WORKERS: '2',
      FRONTEND_TEST_SHARD: '1',
      FRONTEND_TEST_SHARDS: '2',
      FRONTEND_BENCHMARK: 'false',
      FIXTURE_CPUS: String(cpus),
      FIXTURE_CPU_PRELOAD: join(fixture, 'cpu-count.cjs'),
      FIXTURE_TRACE: trace,
      FAILING_TIMEZONE: '',
      GITHUB_STEP_SUMMARY: summary,
      GITHUB_OUTPUT: output,
      ...overrides,
    },
    encoding: 'utf8',
    timeout: SPAWN_TIMEOUT_MS,
  })
  return {
    ...result,
    calls: readFileSync(trace, 'utf8').trim().split('\n').filter(Boolean).map(line => JSON.parse(line)),
    summary: readFileSync(summary, 'utf8'),
    output: readFileSync(output, 'utf8'),
  }
}

function runTimezoneStep(workers: string, cpus: number, failingTimezone = '', shard = '1', shards = '2') {
  return runStep(timezoneCommand, {
    FRONTEND_TEST_WORKERS: workers,
    FRONTEND_TEST_SHARD: shard,
    FRONTEND_TEST_SHARDS: shards,
    FAILING_TIMEZONE: failingTimezone,
  }, cpus)
}

describe('frontend CI runs both timezones on bounded workers and shards', () => {
  // `auto`, the default: every CPU up to two, then Vitest's own CPUs minus one.
  it.each<[string, number, number]>([
    ['auto', 1, 1],
    ['auto', 2, 2],
    ['auto', 4, 3],
    ['auto', 8, 7],
    ['2', 8, 2],
    ['2', 2, 2],
    ['2', 1, 1],
    ['1', 2, 1],
    ['4', 8, 4],
    ['8', 4, 4],
  ])('runs %s requested workers on %i CPUs as %i', (requested, cpus, expected) => {
    const result = runTimezoneStep(requested, cpus)
    expect(result.status, result.stderr).toBe(0)
    expect(result.calls).toEqual(['UTC', 'Asia/Jerusalem'].map(timezone => ({
      timezone,
      args: ['run', 'test', '--', `--maxWorkers=${expected}`, `--minWorkers=${expected}`, '--shard=1/2'],
    })))
    expect(result.summary).toContain(`| UTC | 1/2 | ${expected} |`)
    expect(result.summary).toContain(`| Asia/Jerusalem | 1/2 | ${expected} |`)
  })

  it.each([['1', '1'], ['1', '2'], ['2', '2'], ['1', '3'], ['3', '3'], ['1', '4'], ['4', '4']])('runs both complete timezone legs for shard %s/%s', (shard, shards) => {
    const result = runTimezoneStep('2', 2, '', shard, shards)
    expect(result.status, result.stderr).toBe(0)
    expect(result.calls).toEqual(['UTC', 'Asia/Jerusalem'].map(timezone => ({
      timezone,
      args: ['run', 'test', '--', '--maxWorkers=2', '--minWorkers=2', `--shard=${shard}/${shards}`],
    })))
  })

  it.each(['UTC', 'Asia/Jerusalem'])('reports both timezones when %s fails', (timezone) => {
    const result = runTimezoneStep('2', 2, timezone)
    expect(result.status).toBe(1)
    expect(result.calls.map(call => call.timezone)).toEqual(['UTC', 'Asia/Jerusalem'])
    expect(result.stdout).toContain(`::error::Frontend suite failed under timezone(s): ${timezone}`)
    expect(result.summary).toMatch(new RegExp(`\\| ${timezone} \\| 1/2 \\| 2 \\| \\d+ \\| FAIL \\|`))
  })

  it.each(['', '0', '02', '-1', '1.5', '100', 'AUTO', 'default', '$(touch unsafe)'])('rejects invalid worker cap %j before running tests', (workers) => {
    const result = runTimezoneStep(workers, 2)
    expect(result.status).toBe(1)
    expect(result.stdout).toContain('::error::Frontend worker cap must be auto or a whole number from 1 to 99')
    expect(result.calls).toEqual([])
  })

  it.each([['0', '2'], ['3', '2'], ['2', '1'], ['4', '3'], ['5', '4'], ['1', '5'], ['1', ''], ['x', '2']])('rejects invalid shard %s/%s without running tests', (shard, shards) => {
    const result = runTimezoneStep('2', 2, '', shard, shards)
    expect(result.status).toBe(1)
    expect(result.stdout).toContain('::error::Invalid frontend shard index/count')
    expect(result.calls).toEqual([])
  })
})

describe('frontend shard planning and parallel scheduling', () => {
  it.each([['1', [1]], ['2', [1, 2]], ['3', [1, 2, 3]], ['4', [1, 2, 3, 4]]])('plans exactly %s shards without a timezone matrix', (shards, expected) => {
    const result = runStep(planCommand, { FRONTEND_TEST_SHARDS: shards })
    expect(result.status, result.stderr).toBe(0)
    expect(JSON.parse(result.output.trim().replace(/^matrix=/, ''))).toEqual({ shard: expected })
  })

  it.each(['', '0', '01', '5', '-1'])('rejects invalid shard count %j without a matrix', (shards) => {
    const result = runStep(planCommand, { FRONTEND_TEST_SHARDS: shards })
    expect(result.status).toBe(1)
    expect(result.stdout).toContain('::error::Frontend shard count must be 1 to 4')
    expect(result.output).toBe('')
  })

  // Every count the plan accepts is a matrix the timezone step accepts, and
  // the benchmark offers no other.
  it('offers only shard counts that the plan and the test step both accept', () => {
    const offered = workflow.split('      benchmark_frontend_shards:\n')[1].split(/\n {6}[a-z_]+:\n/)[0]
      .match(/^ {10}- "(\d+)"$/gm)!.map(line => line.match(/"(\d+)"/)![1])
    expect(offered).toEqual(['1', '2', '3', '4'])
    for (const shards of offered) {
      for (let shard = 1; shard <= Number(shards); shard++) {
        expect(runTimezoneStep('1', 1, '', String(shard), shards).status).toBe(0)
      }
    }
  })

  it('starts compilation, checks and shard planning independently', () => {
    expect(plan).toContain('matrix: ${{ steps.test-plan.outputs.matrix }}')
    expect(plan).toContain("runs-on: ${{ vars.FORMY_ACTIONS_RUNNER || 'ubuntu-slim' }}")
    expect(plan).toContain('timeout-minutes: 10')
    for (const body of [plan, checks, build]) expect(jobNeeds(body)).toEqual([])
    expect(plan).not.toContain('actions/checkout')
    expect(plan).not.toContain('npm ci')
    expect(checks).not.toContain('outputs:')
    expect(jobNeeds(tests)).toEqual(['frontend-plan'])
    expect(tests).toContain("if: needs.frontend-plan.result == 'success'")
    expect(tests).toContain('matrix: ${{ fromJSON(needs.frontend-plan.outputs.matrix) }}')

    const context = workflowContext('workflow_dispatch', {}, { 'frontend-checks': 'failure', 'frontend-tests': 'failure' })
    for (const body of [plan, checks, tests, build]) expect(jobScheduled(body, context)).toBe(true)
    context.needs['frontend-plan'].result = 'failure'
    expect(jobScheduled(tests, context)).toBe(false)
    expect(jobScheduled(build, context)).toBe(true)
  })

  it('waits for every prerequisite with a status-only gate, including after failures', () => {
    expect(tests).toContain('fail-fast: false')
    expect(jobNeeds(frontend)).toEqual(frontendJobs)
    expect(frontend).toContain('if: always()')
    expect(frontend).toContain("runs-on: ${{ vars.FORMY_ACTIONS_RUNNER || 'ubuntu-slim' }}")
    expect(frontend).toContain('timeout-minutes: 10')
    expect(frontend.match(/^      - /gm)).toHaveLength(1)
    expect(frontend).not.toMatch(/actions\/(?:checkout|setup-node)|npm |working-directory:/)
    for (const body of [plan, checks, tests, build, frontend]) expect(withoutCheckoutAttempt(body)).not.toContain('continue-on-error:')
  })
})

describe('frontend build routing uses explicit caller coverage', () => {
  it('defaults reusable calls to a full build without exposing the opt-out to standalone dispatch', () => {
    const dispatch = workflow.split('  workflow_dispatch:')[1].split('  workflow_call:')[0]
    const callerInput = workflow.split('  workflow_call:')[1].split('      caller_builds_client:\n')[1]
    expect(workflowScalar(callerInput, 'type', 8)).toBe('boolean')
    expect(workflowScalar(callerInput, 'default', 8)).toBe('false')
    expect(dispatch).not.toContain('caller_builds_client')
    expect(dispatch).toContain('default: "disabled"')
    expect(deployInputs).toEqual({ caller_builds_client: true })
  })

  it.each<{ name: string, event: string, inputs: WorkflowContext['inputs'], shouldBuild: boolean, check: string }>([
    { name: 'main push deployment', event: 'push', inputs: deployInputs, shouldBuild: false, check: 'Frontend (Node)' },
    { name: 'main manual deployment', event: 'workflow_dispatch', inputs: deployInputs, shouldBuild: false, check: 'Frontend (Node)' },
    { name: 'standalone manual CI', event: 'workflow_dispatch', inputs: {}, shouldBuild: true, check: 'Frontend (Node)' },
    { name: 'disabled manual benchmark', event: 'workflow_dispatch', inputs: { benchmark_frontend_workers: 'disabled', benchmark_frontend_shards: '1' }, shouldBuild: true, check: 'Frontend (Node)' },
    { name: 'one-worker benchmark', event: 'workflow_dispatch', inputs: { benchmark_frontend_workers: '1' }, shouldBuild: false, check: 'Frontend benchmark (workers=1, shards=2)' },
    { name: 'two-worker, one-shard benchmark', event: 'workflow_dispatch', inputs: { benchmark_frontend_workers: '2', benchmark_frontend_shards: '1' }, shouldBuild: false, check: 'Frontend benchmark (workers=2, shards=1)' },
    { name: 'shard selection alone', event: 'workflow_dispatch', inputs: { benchmark_frontend_shards: '1' }, shouldBuild: true, check: 'Frontend (Node)' },
    { name: 'heap benchmark selection alone', event: 'workflow_dispatch', inputs: { benchmark_client_heap: '6144' }, shouldBuild: true, check: 'Frontend (Node)' },
    { name: 'public-output benchmark selection alone', event: 'workflow_dispatch', inputs: { benchmark_client_public_output: 'final-only' }, shouldBuild: true, check: 'Frontend (Node)' },
    { name: 'benchmark inputs outside manual dispatch', event: 'push', inputs: { benchmark_frontend_workers: '2' }, shouldBuild: true, check: 'Frontend (Node)' },
    { name: 'push caller without coverage', event: 'push', inputs: {}, shouldBuild: true, check: 'Frontend (Node)' },
    { name: 'manual caller explicitly declining coverage', event: 'workflow_dispatch', inputs: { caller_builds_client: false }, shouldBuild: true, check: 'Frontend (Node)' },
  ])('routes $name without inferring workflow_call from the event', ({ event, inputs, shouldBuild, check }) => {
    const context = workflowContext(event, inputs, { 'frontend-build': shouldBuild ? 'success' : 'skipped' })
    expect(jobScheduled(build, context)).toBe(shouldBuild)
    for (const body of [plan, checks, tests]) expect(jobScheduled(body, context)).toBe(true)
    expect(expressionValue(workflowScalar(frontend, 'name'), context)).toBe(check)
    const result = runGate(context)
    expect(result.status, result.stderr).toBe(0)
    expect(context.env.FRONTEND_TEST_WORKERS).toBe(check.startsWith('Frontend benchmark') ? inputs.benchmark_frontend_workers : 'auto')
    expect(context.env.FRONTEND_TEST_SHARDS).toBe(check.startsWith('Frontend benchmark') ? inputs.benchmark_frontend_shards || '2' : '2')
  })

  // Three shards on Ubicloud's runners keep each near 5 minutes; GitHub's
  // keep two (ci-runners.test.ts). A benchmark's own count wins on either.
  it.each<[string, string, WorkflowContext['inputs'], Record<string, string>, number[]]>([
    ['a deploy\'s CI on Ubicloud', 'push', deployInputs, { FORMY_CI_RUNNER: 'ubicloud' }, [1, 2, 3]],
    ['a manual run that asks for Ubicloud', 'workflow_dispatch', { runner: 'ubicloud' }, {}, [1, 2, 3]],
    ['a manual run that asks for GitHub over the variable', 'workflow_dispatch', { runner: 'github' }, { FORMY_CI_RUNNER: 'ubicloud' }, [1, 2]],
    ['a one-shard benchmark on Ubicloud', 'workflow_dispatch', { runner: 'ubicloud', benchmark_frontend_workers: '2', benchmark_frontend_shards: '1' }, {}, [1]],
  ])('plans the shards of %s', (_, event, inputs, vars, expected) => {
    const context = { ...workflowContext(event, inputs), vars }
    context.env = expressionEnvironment(workflow, 2, context)
    expect(context.env.FRONTEND_TEST_SHARDS).toBe(String(expected.length))
    const result = runStep(planCommand, { FRONTEND_TEST_SHARDS: context.env.FRONTEND_TEST_SHARDS })
    expect(result.status, result.stderr).toBe(0)
    expect(JSON.parse(result.output.trim().replace(/^matrix=/, ''))).toEqual({ shard: expected })
    for (const shard of expected) expect(runTimezoneStep('1', 1, '', String(shard), String(expected.length)).status).toBe(0)
  })

  it.each(['push', 'workflow_dispatch'])('keeps CI and the same-revision client image mandatory for %s deployments', (event) => {
    const context = workflowContext(event, deployInputs)
    context.needs.changes = { result: 'success', outputs: { deploy: 'true', cloud_ci: 'true' } }
    expect(jobScheduled(deployCi, context)).toBe(true)
    expect(jobScheduled(clientImage, context)).toBe(true)
    expect(jobNeeds(deployCi)).toEqual(['changes'])
    expect(jobNeeds(clientImage)).toEqual(['changes'])
    expect(deployCi).toContain('uses: ./.github/workflows/formy-ci.yml')
    expect(clientImage).not.toMatch(/^\s+ref:/m)
    expect(clientImage).toContain('APP_VERSION=${{ github.sha }}')
    expect(clientImage).toContain('/formy-client:${{ github.sha }}')
    expect(jobNeeds(terraform)).toEqual(['changes', 'ci', 'publish-source', 'build-api', 'build-client', 'build-docs', 'publish-assets', 'seal-gate'])
    const ancestors = jobAncestors(deployment, 'terraform')
    for (const name of ancestors) context.needs[name] ??= { result: 'success' }
    expect(jobScheduled(terraform, context, ancestors)).toBe(true)
    for (const name of jobNeeds(terraform)) {
      for (const result of ['failure', 'cancelled', 'skipped']) {
        context.needs[name].result = result
        // seal-gate only spares terraform a seal check it then runs itself.
        expect(jobScheduled(terraform, context, ancestors), `${name}=${result}`).toBe(advisory.includes(name))
      }
      context.needs[name].result = 'success'
    }
    context.needs.changes.outputs!.deploy = 'false'
    expect(jobScheduled(deployCi, context)).toBe(false)
    expect(jobScheduled(clientImage, context)).toBe(false)
  })

  describe('a push attested by scripts/preflight.sh', () => {
    const released = ['publish-source', 'seal-gate', 'terraform', 'wait-web', 'wait-workers', 'activate-mcp', 'publish-build-manifest', 'smoke', 'smoke-mcp', 'indexnow', 'docs-verify']
    // Only a manual `reseal: true` run can schedule it; it is not part of the release chain.
    const manualRecovery = ['reseal-recover']
    const gated = ['ci', 'claims-guard', ...released]
    const scheduled = (name: string, context: WorkflowContext) =>
      jobScheduled(workflowJob(deployment, name), context, jobAncestors(deployment, name))
    // Settles the release chain in dependency order the way Actions does: a
    // job whose gate passes is taken to succeed and any other is skipped, so a
    // skip propagates downstream. Results in `fixed` are taken as given.
    const pushed = (ci: string, cloudCi = 'false', deploy = 'true', fixed: Record<string, string> = {}) => {
      const context = workflowContext('push', deployInputs)
      for (const name of gated.flatMap(name => jobAncestors(deployment, name))) context.needs[name] = { result: 'success' }
      context.needs.changes = { result: 'success', outputs: { deploy, cloud_ci: cloudCi } }
      context.needs.ci = { result: ci }
      for (const [name, result] of Object.entries(fixed)) context.needs[name] = { result }
      for (const name of released.filter(name => !(name in fixed))) {
        context.needs[name] = { result: scheduled(name, context) ? 'success' : 'skipped' }
      }
      return context
    }
    const settled = (context: WorkflowContext) => Object.fromEntries(released.map(name => [name, context.needs[name].result]))
    const all = (result: string) => Object.fromEntries(released.map(name => [name, result]))

    it('settles every live job downstream of CI, in dependency order', () => {
      const jobs = [...deployment.split('\njobs:\n')[1].matchAll(/^ {2}([a-z][a-z0-9-]*):$/gm)].map(([, name]) => name)
      const downstream = jobs.filter(name => jobAncestors(deployment, name).includes('ci')
        && !manualRecovery.includes(name)
        && workflowJob(deployment, name).match(/^    if: (.+)$/m)?.[1] !== 'false')
      expect([...downstream].sort()).toEqual([...released].sort())
      for (const [index, name] of released.entries()) {
        for (const need of jobAncestors(deployment, name).filter(need => released.includes(need))) {
          expect(released.indexOf(need), `${name} needs ${need}`).toBeLessThan(index)
        }
      }
    })

    it.each(['success', 'failure', 'cancelled'])('never runs the manual re-seal recovery on a push (terraform=%s)', (result) => {
      for (const name of manualRecovery) {
        expect(scheduled(name, pushed('skipped', 'false', 'true', { terraform: result }))).toBe(false)
      }
    })

    it.each([['failure', true], ['cancelled', true], ['success', false], ['skipped', false]])('runs the re-seal recovery on a manual re-seal when terraform=%s: %s', (result, expected) => {
      const dispatched = workflowContext('workflow_dispatch', { ...deployInputs, reseal: true })
      dispatched.needs.terraform = { result }
      expect(jobScheduled(workflowJob(deployment, 'reseal-recover'), dispatched, ['terraform'])).toBe(expected)
    })

    it('skips cloud CI and still deploys through every downstream job', () => {
      expect(scheduled('ci', pushed('skipped'))).toBe(false)
      expect(settled(pushed('skipped'))).toEqual(all('success'))
    })

    it.each(['true', '', 'unexpected'])('does not treat a skipped CI as a pass when cloud_ci=%j', (cloudCi) => {
      expect(settled(pushed('skipped', cloudCi))).toEqual(all('skipped'))
    })

    it.each(['failure', 'cancelled'])('still stops at CI=%s', (result) => {
      expect(settled(pushed(result))).toEqual(all('skipped'))
    })

    // Settles the whole release chain once per (job, need, result), so it is
    // CPU-bound: it takes about 3s alone but runs past the 5s default when
    // scripts/preflight.sh runs Pest alongside it.
    it('still requires every other prerequisite to succeed', () => {
      for (const name of released) {
        for (const need of jobNeeds(workflowJob(deployment, name)).filter(need => !['changes', 'ci', ...advisory].includes(need))) {
          for (const result of ['failure', 'cancelled', 'skipped']) {
            const context = pushed('skipped', 'false', 'true', { [need]: result })
            expect(context.needs[name].result, `${name}: ${need}=${result}`).toBe('skipped')
          }
        }
      }
    }, 30000)

    it.each([['true', 'true'], ['true', 'false'], ['false', 'true'], ['false', 'false']])(
      'runs the claim guards exactly once for deploy=%s, cloud_ci=%s', (deploy, cloudCi) => {
        const context = pushed(cloudCi === 'true' && deploy === 'true' ? 'success' : 'skipped', cloudCi, deploy)
        expect(Number(scheduled('ci', context)) + Number(scheduled('claims-guard', context))).toBe(1)
      },
    )
  })
})

describe.each([
  { mode: 'standalone CI', event: 'workflow_dispatch', inputs: {}, skipAllowed: false },
  { mode: 'deployment coverage', event: 'workflow_dispatch', inputs: deployInputs, skipAllowed: true },
  { mode: 'distinct benchmark', event: 'workflow_dispatch', inputs: { benchmark_frontend_workers: '2' }, skipAllowed: true },
])('frontend status gate under $mode', ({ event, inputs, skipAllowed }) => {
  it('accepts successful prerequisites', () => {
    const result = runGate(workflowContext(event, inputs))
    expect(result.status, result.stderr).toBe(0)
  })

  it.each(frontendJobs.flatMap(job => ['failure', 'cancelled', 'skipped', '', 'unexpected'].map(result => ({ job, result }))))(
    'fails closed for $job=$result unless the build was deliberately skipped', ({ job, result }) => {
      const execution = runGate(workflowContext(event, inputs, { [job]: result }))
      const expectedStatus = job === 'frontend-build' && result === 'skipped' && skipAllowed ? 0 : 1
      expect(execution.status, execution.stderr).toBe(expectedStatus)
      if (expectedStatus !== 0) expect(execution.stdout).toContain('::error::Frontend ')
    },
  )
})

describe('frontend verification coverage is unchanged', () => {
  it('keeps the runners, timeouts, package setup and non-timezone checks unchanged', () => {
    for (const body of [checks, tests, build]) {
      // Ubicloud only when asked (ci-runners.test.ts); otherwise where they always ran.
      expect(body).toMatch(/^ {4}runs-on: \$\{\{ .+ \|\| vars\.FORMY_ACTIONS_RUNNER \|\| 'ubuntu-24\.04' \}\}$/m)
      // The test shards run their suite twice, so they get 60 minutes against a slow runner.
      expect(body).toContain(body === tests ? 'timeout-minutes: 60' : 'timeout-minutes: 40')
      expect(body).toContain('fetch-depth: 0')
      expect(body).toContain('node-version-file: client/.nvmrc')
      expect(body.match(/run: npm ci(?:\n|$)/g)).toHaveLength(1)
    }
    // On Ubicloud the browser tests run in two halves (ci-runners.test.ts);
    // the same command runs them all where BROWSER_TEST_SHARD is empty.
    for (const check of ['npm run lint --if-present', 'npm run capabilities:check', 'npm run contrast:check', 'npm run test:browser -- ${BROWSER_TEST_SHARD:+--shard=$BROWSER_TEST_SHARD}']) {
      const expression = new RegExp(`run: ${check.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:\\n|$)`, 'g')
      expect(checks.match(expression)).toHaveLength(1)
      expect(workflow.match(expression)).toHaveLength(1)
    }
    expect(timezoneCommand).not.toMatch(/--(?:no-isolate|isolate|passWithNoTests|testTimeout|project)\b/)
    expect(workflowStepCommand(tests, 'Test (TZ=UTC, TZ=Asia/Jerusalem)')).toBeTruthy()
    expect(tests.split('      - name: Test (TZ=UTC, TZ=Asia/Jerusalem)')[1]).not.toContain('if:')
  })

  it('never conditionally drops compilation or the per-file parse guard inside a scheduled build', () => {
    // Only the two steps that recover a failed first checkout are conditional (ci-setup-steps.test.ts).
    expect(build.match(/^        if: .*$/gm)).toEqual(Array(2).fill("        if: steps.checkout.outcome == 'failure'"))
    expect(build).toContain('run: npm run build')
    expect(build).toContain('NODE_OPTIONS: --max-old-space-size=5632')
    expect(parseCommand).toContain('xargs -0 -r -n 1 -P 4 node --check')
  })

  const serverFiles = {
    '.output/server/index.mjs': 'export default {}\n',
    '.output/server/chunks/first.mjs': 'export const first = 1\n',
    '.output/server/chunks/nested/middle module.mjs': 'export const middle = 2\n',
    '.output/server/chunks/last.mjs': 'export const last = 3\n',
  }

  it('builds and checks every generated server module separately, including paths with spaces', () => {
    const command = `${workflowScalar(workflowStep(build, 'Build (Nuxt + Nitro)'), 'run', 8)}\n${parseCommand}`
    const result = runStep(command, {}, 2, serverFiles)
    expect(result.status, result.stderr).toBe(0)
    expect(result.calls[0].args).toEqual(['run', 'build'])
    expect(result.calls.slice(1).map(call => call.args).sort())
      .toEqual(Object.keys(serverFiles).map(name => ['--check', name]).sort())
  })

  it.each(Object.keys(serverFiles))('fails when %s is malformed even if the other files parse', (name) => {
    const result = runStep(parseCommand, {}, 2, { ...serverFiles, [name]: 'export const invalid = ;\n' })
    expect(result.status).not.toBe(0)
    expect(result.stderr).toContain('SyntaxError')
    expect(result.calls.map(call => call.args).sort())
      .toEqual(Object.keys(serverFiles).map(path => ['--check', path]).sort())
  })
})
