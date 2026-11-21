import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { workflowJob, workflowStep } from '../utils/workflow'

const repoRoot = resolve(__dirname, '../../..')
const script = join(repoRoot, 'scripts/ci/wait-ecs-services.sh')
const deployment = readFileSync(join(repoRoot, '.github/workflows/deploy-prod.yml'), 'utf8')
const fixtures: string[] = []

// Each case runs bash, and on a loaded machine (a preflight's parallel pass)
// that can outlast vitest's 5-second default, as in frontend-ci-contract.
vi.setConfig({ testTimeout: 60_000 })

afterEach(() => {
  for (const fixture of fixtures.splice(0)) rmSync(fixture, { recursive: true, force: true })
})

const API = 'arn:aws:ecs:us-east-1:1:task-definition/formy-api:42'
const OLD_API = 'arn:aws:ecs:us-east-1:1:task-definition/formy-api:41'
const CLIENT = 'arn:aws:ecs:us-east-1:1:task-definition/formy-client:17'

type Row = [service: string, taskDefinition: string, desired: number, running: number, deployments: number, rollout: string]

// describe-services as `--output text` prints it: one row per service. Each
// poll reads the next snapshot; the last one repeats.
function wait(snapshots: Row[][], args = [`formy-api=${API}`, `formy-client=${CLIENT}`], env: Record<string, string> = {}) {
  const fixture = mkdtempSync(join(tmpdir(), 'formy-wait-ecs-'))
  fixtures.push(fixture)
  snapshots.forEach((rows, index) =>
    writeFileSync(join(fixture, `snapshot-${index}`), rows.map(row => row.join('\t')).join('\n') + '\n'))
  writeFileSync(join(fixture, 'aws'), `#!/usr/bin/env bash
set -euo pipefail
[ "$1 $2" = "ecs describe-services" ] || { echo "unexpected aws $*" >&2; exit 2; }
echo "$*" >> "${fixture}/calls"
case "$*" in
  *"--output json"*) echo '[{"name":"state"}]' ;;
  *)
    count=$(cat "${fixture}/count" 2>/dev/null || echo 0)
    echo $((count + 1)) > "${fixture}/count"
    last=$(( $(ls "${fixture}" | grep -c '^snapshot-') - 1 ))
    [ "$count" -le "$last" ] || count=$last
    cat "${fixture}/snapshot-$count"
    ;;
esac
`, { mode: 0o755 })
  const result = spawnSync('bash', [script, ...args], {
    encoding: 'utf8',
    timeout: 30_000,
    env: { ...process.env, PATH: `${fixture}:${process.env.PATH}`, CLUSTER: 'formy-prod', WAIT_POLL_SECONDS: '0', ...env },
  })
  const calls = existsSync(join(fixture, 'calls')) ? readFileSync(join(fixture, 'calls'), 'utf8').trim().split('\n') : []
  return { status: result.status, output: result.stdout + result.stderr, calls }
}

const stable: Row[] = [
  ['formy-api', API, 2, 2, 1, 'COMPLETED'],
  ['formy-client', CLIENT, 2, 2, 1, 'COMPLETED'],
]

describe('wait-ecs-services.sh', () => {
  it('waits until every service runs its task definition with one completed deployment', () => {
    const run = wait([
      [['formy-api', API, 2, 1, 2, 'IN_PROGRESS'], ['formy-client', CLIENT, 2, 2, 1, 'COMPLETED']],
      [['formy-api', API, 2, 2, 2, 'IN_PROGRESS'], ['formy-client', CLIENT, 2, 2, 1, 'COMPLETED']],
      // Completed, but a task is still missing.
      [['formy-api', API, 2, 1, 1, 'COMPLETED'], ['formy-client', CLIENT, 2, 2, 1, 'COMPLETED']],
      stable,
    ])
    expect(run.status, run.output).toBe(0)
    expect(run.output).toContain('Waiting for: formy-api(rollout=IN_PROGRESS,running=1/2,deployments=2)')
    expect(run.output).toContain('Waiting for: formy-api(rollout=COMPLETED,running=1/2,deployments=1)')
    expect(run.output).toContain('Stable on the expected task definitions: formy-api formy-client.')
    expect(run.calls).toHaveLength(4)
    // One call per poll, for every service at once, in the given cluster.
    for (const call of run.calls) expect(call).toContain('--cluster formy-prod --services formy-api formy-client --query')
  })

  it('fails at once on a failed rollout, with the services\' state', () => {
    const run = wait([[['formy-api', API, 2, 0, 2, 'FAILED'], stable[1]]])
    expect(run.status).toBe(1)
    expect(run.output).toContain(`::error::formy-api deployment rollout FAILED (expected ${API}). Recent service state follows.`)
    expect(run.output).toContain('"name":"state"')
  })

  it('fails when a service settled on another task definition', () => {
    const run = wait([[['formy-api', OLD_API, 2, 2, 1, 'COMPLETED'], stable[1]]])
    expect(run.status).toBe(1)
    expect(run.output).toContain(`::error::formy-api stabilized on ${OLD_API} instead of ${API}; ECS most likely rolled the deployment back.`)
  })

  it('fails when describe-services does not return a service', () => {
    const run = wait([[stable[0]]])
    expect(run.status).toBe(1)
    expect(run.output).toContain('::error::formy-client was not returned by describe-services.')
  })

  it('gives up at the deadline', () => {
    const run = wait([[['formy-api', API, 2, 1, 2, 'IN_PROGRESS'], stable[1]]], undefined, { WAIT_TIMEOUT_SECONDS: '0' })
    expect(run.status).toBe(1)
    expect(run.output).toContain('::error::Timed out after 0 minutes waiting for: formy-api(rollout=IN_PROGRESS,running=1/2,deployments=2).')
  })

  it.each([
    { name: 'no services', args: [] },
    { name: 'an empty task definition', args: ['formy-api='] },
    { name: 'a service without a task definition', args: ['formy-api'] },
    { name: 'a task definition without a service', args: [`=${API}`] },
  ])('refuses $name', ({ args }) => {
    const run = wait([stable], args)
    expect(run.status).toBe(2)
    expect(run.calls).toEqual([])
  })

  it('needs a cluster', () => {
    const run = wait([stable], undefined, { CLUSTER: '' })
    expect(run.status).not.toBe(0)
    expect(run.output).toContain('CLUSTER is required')
  })
})

describe('deploy-prod.yml service waits', () => {
  const step = (job: string) => workflowStep(workflowJob(deployment, job), 'services-stable')

  it('waits for all four services between the two jobs, on the task definitions terraform applied', () => {
    const web = step('wait-web')
    const workers = step('wait-workers')
    expect(web).toContain('"formy-api=$API_TASK_DEFINITION"')
    expect(web).toContain('"formy-client=$CLIENT_TASK_DEFINITION"')
    expect(web).toContain('API_TASK_DEFINITION: ${{ needs.terraform.outputs.api_task_definition }}')
    expect(web).toContain('CLIENT_TASK_DEFINITION: ${{ needs.terraform.outputs.client_task_definition }}')
    expect(workers).toContain('"formy-queue=$QUEUE_TASK_DEFINITION"')
    expect(workers).toContain('"formy-scheduler=$SCHEDULER_TASK_DEFINITION"')
    expect(workers).toContain('QUEUE_TASK_DEFINITION: ${{ needs.terraform.outputs.queue_task_definition }}')
    expect(workers).toContain('SCHEDULER_TASK_DEFINITION: ${{ needs.terraform.outputs.scheduler_task_definition }}')
    for (const body of [web, workers]) {
      expect(body).toContain('CLUSTER: ${{ needs.terraform.outputs.cluster }}')
      expect(body).toContain('bash scripts/ci/wait-ecs-services.sh')
    }
    for (const job of ['wait-web', 'wait-workers']) {
      expect(workflowJob(deployment, job)).toContain('          sparse-checkout: scripts/ci\n')
    }
  })

  it('lets what visitors see and the MCP activation wait only for the web services, and IndexNow for every service', () => {
    const needs = (job: string) => workflowJob(deployment, job).match(/^    needs: (.+)$/m)?.[1]
    expect(needs('smoke')).toBe('[terraform, wait-web]')
    expect(needs('publish-build-manifest')).toBe('[changes, build-client, wait-web]')
    expect(needs('activate-mcp')).toBe('[terraform, wait-web]')
    expect(workflowJob(deployment, 'activate-mcp')).not.toContain('wait-workers')
    expect(needs('smoke-mcp')).toBe('activate-mcp')
    // A failed worker roll still fails the run, and nothing is announced.
    expect(needs('indexnow')).toBe('[indexnow-baseline, wait-web, wait-workers, smoke, smoke-mcp]')
    expect(workflowJob(deployment, 'indexnow')).toContain("needs.wait-web.result == 'success' && needs.wait-workers.result == 'success'")
    expect(needs('notify')).toContain('wait-web, wait-workers')
    expect(deployment).not.toContain('wait-stable')
  })
})
