import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { workflowJob, workflowStep, workflowStepCommand } from '../utils/workflow'

// deploy-prod.yml's seal-gate job runs terraform's native entitlement seal
// check ahead of it, while the client image builds. terraform takes its
// answer only for a pass on exactly the gate definition terraform's own plan
// produces, and checks again otherwise.
const deployment = readFileSync(resolve(__dirname, '../../../.github/workflows/deploy-prod.yml'), 'utf8')
const gate = workflowJob(deployment, 'seal-gate')
const terraform = workflowJob(deployment, 'terraform')
const gateCommand = workflowStepCommand(gate, 'check the planned queue task definition against the seal')
const sealCommand = workflowStepCommand(terraform, 'verify the release keeps the native entitlement seal')
const fixtures: string[] = []

// Each case runs bash, and on a loaded machine (a preflight's parallel pass)
// that can outlast vitest's 5-second default, as in frontend-ci-contract.
vi.setConfig({ testTimeout: 60_000 })

afterEach(() => {
  for (const fixture of fixtures.splice(0)) rmSync(fixture, { recursive: true, force: true })
})

function scalar(body: string, key: string) {
  return body.match(new RegExp(`^    ${key}: (.+)$`, 'm'))?.[1]
}

// From "terraform init" to the end of "terraform plan": every step that can
// change what the plan holds.
function planSteps(body: string) {
  const start = body.indexOf('      - name: terraform init\n')
  const marker = '            -var "image_tag_client=${{ github.sha }}"\n'
  const end = body.indexOf(marker)
  expect(start).toBeGreaterThan(0)
  expect(end).toBeGreaterThan(start)
  return body.slice(start, end + marker.length)
}

const gateDefinition = JSON.stringify({
  family: 'formy-native-entitlement-gate',
  cpu: '512',
  memory: '1024',
  containerDefinitions: [{ name: 'gate', image: '570560310884.dkr.ecr.us-east-1.amazonaws.com/formy-api:abc123', environment: [{ name: 'B', value: '2' }, { name: 'A', value: '1' }] }],
})

type Run = { status: number | null, output: Record<string, string>, checks: number, stdout: string, stderr: string }

// Runs a step's bash in infra/terraform of a scratch tree, with a terraform
// that answers the outputs the steps read and a seal script that prints
// FAKE_GATE for gate-definition and records each check.
function runStep(command: string, env: Record<string, string>): Run {
  const fixture = mkdtempSync(join(tmpdir(), 'formy-seal-gate-'))
  fixtures.push(fixture)
  for (const dir of ['bin', 'scripts', 'infra/terraform', 'tmp']) mkdirSync(join(fixture, dir), { recursive: true })
  writeFileSync(join(fixture, 'bin/terraform'), `#!/usr/bin/env bash
case "$1 $2 $3" in
  "output -raw ecs_cluster_name") echo formy-prod ;;
  "output -raw service_security_group_id") echo sg-0123 ;;
  "output -json private_subnets") echo '["subnet-a","subnet-b"]' ;;
  "show -json tfplan") echo '{}' ;;
  *) echo "unexpected terraform $*" >&2; exit 2 ;;
esac
`, { mode: 0o755 })
  writeFileSync(join(fixture, 'scripts/native-entitlement-seal.sh'), `#!/usr/bin/env bash
case "$1" in
  gate-definition) printf '%s\\n' "$FAKE_GATE" ;;
  check)
    [ "$CLUSTER" = formy-prod ] && [ "$SECURITY_GROUP" = sg-0123 ] || exit 98
    echo check >> "$FAKE_CALLS"
    exit "\${FAKE_CHECK_EXIT:-0}"
    ;;
  *) exit 99 ;;
esac
`)
  const output = join(fixture, 'output')
  const calls = join(fixture, 'calls')
  const result = spawnSync('bash', ['-e', '-c', command], {
    cwd: join(fixture, 'infra/terraform'),
    encoding: 'utf8',
    timeout: 30_000,
    env: {
      ...process.env,
      PATH: `${join(fixture, 'bin')}:${process.env.PATH}`,
      RUNNER_TEMP: join(fixture, 'tmp'),
      GITHUB_OUTPUT: output,
      GITHUB_STEP_SUMMARY: join(fixture, 'summary'),
      FAKE_CALLS: calls,
      FAKE_GATE: gateDefinition,
      RESEAL: 'false',
      ...env,
    },
  })
  const pairs = existsSync(output) ? readFileSync(output, 'utf8').trim().split('\n').filter(Boolean) : []
  return {
    status: result.status,
    output: Object.fromEntries(pairs.map(line => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1)])),
    checks: existsSync(calls) ? readFileSync(calls, 'utf8').trim().split('\n').filter(Boolean).length : 0,
    stdout: result.stdout,
    stderr: result.stderr,
  }
}

describe('seal-gate', () => {
  it('plans exactly the way terraform does, on the same runner', () => {
    expect(planSteps(gate)).toBe(planSteps(terraform))
    expect(scalar(gate, 'runs-on')).toBe(scalar(terraform, 'runs-on'))
    // Without the state lock, so a lost runner cannot leave one for terraform.
    expect(gate).toContain('    env:\n')
    expect(gate).toMatch(/^ {6}TF_CLI_ARGS_plan: -lock=false$/m)
    expect(terraform).not.toContain('TF_CLI_ARGS')
    for (const body of [gate, terraform]) {
      expect(body).toContain('    defaults:\n      run:\n        working-directory: infra/terraform\n')
      expect(body).toContain('      - uses: hashicorp/setup-terraform@dfe3c3f87815947d99a8997f908cb6525fc44e9e # v4.0.1\n        with:\n          terraform_version: 1.10.5\n          terraform_wrapper: false\n')
      expect(body).toContain('      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1\n')
    }
  })

  it('waits for CI and the api image, never runs for a re-seal, and cannot fail the deploy', () => {
    expect(scalar(gate, 'needs')).toBe('[changes, ci, build-api, build-docs]')
    const condition = scalar(gate, 'if')
    expect(condition).toContain("needs.build-api.result == 'success'")
    expect(condition).toContain("needs.build-docs.result == 'success'")
    expect(condition).toContain("needs.changes.outputs.deploy == 'true'")
    expect(condition).toContain("(needs.ci.result == 'success' || (needs.ci.result == 'skipped' && needs.changes.outputs.cloud_ci == 'false'))")
    expect(condition).toContain("!(github.event_name == 'workflow_dispatch' && inputs.reseal)")
    expect(scalar(gate, 'continue-on-error')).toBe('true')
    // terraform waits for it but never on its result.
    expect(scalar(terraform, 'needs')).toContain('seal-gate')
    expect(scalar(terraform, 'if')).not.toContain('seal-gate')
    expect(workflowStep(terraform, 'verify the release keeps the native entitlement seal'))
      .toContain('EARLY_SEAL_RESULT: ${{ needs.seal-gate.outputs.result }}\n          EARLY_SEAL_DIGEST: ${{ needs.seal-gate.outputs.digest }}')
  })

  it('reports its answer with the digest of the definition it checked', () => {
    const run = runStep(gateCommand, { FAKE_CHECK_EXIT: '0' })
    expect(run.status, run.stderr).toBe(0)
    expect(run.checks).toBe(1)
    expect(run.output.result).toBe('0')
    expect(run.output.digest).toMatch(/^[0-9a-f]{64}$/)

    const stale = runStep(gateCommand, { FAKE_CHECK_EXIT: '3' })
    expect(stale.status, stale.stderr).toBe(0)
    expect(stale.output.result).toBe('3')
  })

  it('lets terraform take a pass for the same definition instead of checking again', () => {
    const early = runStep(gateCommand, { FAKE_CHECK_EXIT: '0' })
    const run = runStep(sealCommand, { EARLY_SEAL_RESULT: early.output.result, EARLY_SEAL_DIGEST: early.output.digest, FAKE_CHECK_EXIT: '3' })
    expect(run.status, run.stderr).toBe(0)
    expect(run.checks).toBe(0)
    expect(run.stdout).toContain('seal-gate checked this exact gate definition')
  })

  it('accepts the same definition however its keys are ordered', () => {
    const early = runStep(gateCommand, { FAKE_CHECK_EXIT: '0' })
    const reordered = JSON.stringify(Object.fromEntries(Object.entries(JSON.parse(gateDefinition)).reverse()))
    const run = runStep(sealCommand, { EARLY_SEAL_RESULT: '0', EARLY_SEAL_DIGEST: early.output.digest, FAKE_GATE: reordered, FAKE_CHECK_EXIT: '3' })
    expect(run.status, run.stderr).toBe(0)
    expect(run.checks).toBe(0)
  })

  it.each([
    { name: 'no early answer', early: {} },
    { name: 'an early stale answer', early: { EARLY_SEAL_RESULT: '3' } },
    { name: 'an early generation answer', early: { EARLY_SEAL_RESULT: '5' } },
    { name: 'an early failure', early: { EARLY_SEAL_RESULT: '1' } },
    { name: 'a pass for another definition', early: { EARLY_SEAL_RESULT: '0', EARLY_SEAL_DIGEST: '0'.repeat(64) } },
    { name: 'a pass without a digest', early: { EARLY_SEAL_RESULT: '0', EARLY_SEAL_DIGEST: '' } },
  ])('checks again itself after $name, and stops a stale release', ({ early }) => {
    const passed = runStep(gateCommand, { FAKE_CHECK_EXIT: '0' })
    const digest = 'EARLY_SEAL_DIGEST' in early ? early.EARLY_SEAL_DIGEST : passed.output.digest
    const environment = { ...early, EARLY_SEAL_DIGEST: digest ?? '' }

    const fresh = runStep(sealCommand, { ...environment, FAKE_CHECK_EXIT: '0' })
    expect(fresh.status, fresh.stderr).toBe(0)
    expect(fresh.checks).toBe(1)

    const stale = runStep(sealCommand, { ...environment, FAKE_CHECK_EXIT: '3' })
    expect(stale.status).toBe(1)
    expect(stale.checks).toBe(1)
    expect(stale.stdout).toContain('This release changes the native entitlement configuration')
  })

  it('never takes the early pass for a re-seal', () => {
    const early = runStep(gateCommand, { FAKE_CHECK_EXIT: '0' })
    const run = runStep(sealCommand, { RESEAL: 'true', EARLY_SEAL_RESULT: '0', EARLY_SEAL_DIGEST: early.output.digest, FAKE_CHECK_EXIT: '0' })
    expect(run.checks).toBe(1)
    // A re-seal of a configuration that already matches stops: nothing to re-seal.
    expect(run.status).toBe(1)
    expect(run.stdout).toContain('there is nothing to re-seal')
  })
})
