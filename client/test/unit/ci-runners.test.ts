import { readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { workflowJob } from '../utils/workflow'

// The repository variable FORMY_CI_RUNNER=ubicloud, or a manual run's
// `runner` input, moves formy-ci.yml's CPU-bound jobs to Ubicloud's x64
// runners ("Runners" in the workflow). With neither, every job runs exactly
// where it ran before the variable existed, and no other workflow, deploys
// above all, ever reads it.
const workflows = resolve(__dirname, '../../../.github/workflows')
const ci = readFileSync(resolve(workflows, 'formy-ci.yml'), 'utf8')
const jobs = [...ci.split('\njobs:\n')[1].matchAll(/^ {2}([a-z][a-z0-9-]*):$/gm)].map(([, name]) => name)
const onUbicloud = "(inputs.runner == 'ubicloud' || (inputs.runner != 'github' && vars.FORMY_CI_RUNNER == 'ubicloud'))"

type Context = { event: string, inputs?: Record<string, string>, vars?: Record<string, string> }

// The subset of Actions expressions that runs-on and the shard matrix use. A
// value that is not set reads as '', which Actions' loose comparisons match.
function evaluate(expression: string, { event, inputs = {}, vars = {} }: Context): unknown {
  const source = expression.match(/^\$\{\{ (.+) \}\}$/)?.[1]
  if (!source) return expression
  const scopes: Record<string, Record<string, string>> = { github: { event_name: event }, inputs, vars }
  const resolved = source.replace(/\b(github|inputs|vars)\.([\w-]+)/g, (_, scope: string, key: string) =>
    JSON.stringify(scopes[scope][key] ?? ''))
  return new Function('fromJSON', `return (${resolved})`)(JSON.parse)
}

function runsOn(job: string, context: Context) {
  const expression = workflowJob(ci, job).match(/^ {4}runs-on: (.+)$/m)?.[1]
  if (!expression) throw new Error(`No runs-on for ${job}`)
  return evaluate(expression, context)
}

const slim = { github: 'ubuntu-slim', custom: 'custom', ubicloud: 'ubuntu-slim' }
// `custom` is what FORMY_ACTIONS_RUNNER=custom gives; three jobs never read it.
const expected: Record<string, typeof slim> = {
  'guardrails': slim,
  'backend': { github: 'ubuntu-24.04', custom: 'custom', ubicloud: 'ubicloud-standard-8-ubuntu-2404' },
  'backend-gate': slim,
  'mcp-harness': { github: 'ubuntu-24.04', custom: 'ubuntu-24.04', ubicloud: 'ubicloud-standard-2-ubuntu-2404' },
  'mcp-ingress': { github: 'ubuntu-24.04', custom: 'ubuntu-24.04', ubicloud: 'ubicloud-standard-2-ubuntu-2404' },
  'migrations': { github: 'ubuntu-24.04', custom: 'ubuntu-24.04', ubicloud: 'ubicloud-standard-2-ubuntu-2404' },
  'migrations-gate': slim,
  'frontend-plan': slim,
  'frontend-checks': { github: 'ubuntu-24.04', custom: 'custom', ubicloud: 'ubicloud-standard-2-ubuntu-2404' },
  'frontend-tests': { github: 'ubuntu-24.04', custom: 'custom', ubicloud: 'ubicloud-standard-8-ubuntu-2404' },
  'frontend-build': { github: 'ubuntu-24.04', custom: 'custom', ubicloud: 'ubicloud-standard-2-ubuntu-2404' },
  'frontend': slim,
  'benchmark-client-build': { github: 'ubuntu-24.04', custom: 'custom', ubicloud: 'ubuntu-24.04' },
  'evidence-plane': { github: 'ubuntu-24.04', custom: 'custom', ubicloud: 'ubicloud-standard-2-ubuntu-2404' },
  'notify': { github: 'ubuntu-24.04', custom: 'ubuntu-24.04', ubicloud: 'ubuntu-24.04' },
}

const onGitHub: [string, Context][] = [
  ['a deploy\'s CI with no variable set', { event: 'push', inputs: { caller_builds_client: 'true' } }],
  ['a deploy started by hand, with no variable set', { event: 'workflow_dispatch', inputs: { caller_builds_client: 'true' } }],
  ['the weekly run', { event: 'schedule' }],
  ['a manual run left on default', { event: 'workflow_dispatch', inputs: { runner: 'default' } }],
  ['a manual run that asks for GitHub over the variable', { event: 'workflow_dispatch', inputs: { runner: 'github' }, vars: { FORMY_CI_RUNNER: 'ubicloud' } }],
  ['a variable naming anything else', { event: 'push', vars: { FORMY_CI_RUNNER: 'github' } }],
]
const onUbicloudRuns: [string, Context][] = [
  ['a deploy\'s CI', { event: 'push', inputs: { caller_builds_client: 'true' }, vars: { FORMY_CI_RUNNER: 'ubicloud' } }],
  ['a deploy started by hand', { event: 'workflow_dispatch', inputs: { caller_builds_client: 'true' }, vars: { FORMY_CI_RUNNER: 'ubicloud' } }],
  ['the weekly run', { event: 'schedule', vars: { FORMY_CI_RUNNER: 'ubicloud' } }],
  ['a manual run left on default', { event: 'workflow_dispatch', inputs: { runner: 'default' }, vars: { FORMY_CI_RUNNER: 'ubicloud' } }],
  ['a manual run that asks for Ubicloud with no variable set', { event: 'workflow_dispatch', inputs: { runner: 'ubicloud' } }],
]

describe('formy-ci.yml runners', () => {
  it('names the runner of every job', () => {
    expect(Object.keys(expected).sort()).toEqual([...jobs].sort())
  })

  it.each(onGitHub)('keeps every job where it always ran for %s', (_, context) => {
    for (const job of jobs) expect(runsOn(job, context), job).toBe(expected[job].github)
  })

  it('still lets FORMY_ACTIONS_RUNNER move the jobs that followed it', () => {
    for (const job of jobs) expect(runsOn(job, { event: 'push', vars: { FORMY_ACTIONS_RUNNER: 'custom' } }), job).toBe(expected[job].custom)
    const github = { event: 'workflow_dispatch', inputs: { runner: 'github' }, vars: { FORMY_ACTIONS_RUNNER: 'custom', FORMY_CI_RUNNER: 'ubicloud' } }
    for (const job of jobs) expect(runsOn(job, github), job).toBe(expected[job].custom)
  })

  it.each(onUbicloudRuns)('moves only the CPU-bound jobs to Ubicloud for %s', (_, context) => {
    for (const job of jobs) expect(runsOn(job, context), job).toBe(expected[job].ubicloud)
    // FORMY_CI_RUNNER wins for the jobs it moves; the rest still follow FORMY_ACTIONS_RUNNER.
    const both = { ...context, vars: { ...context.vars, FORMY_CI_RUNNER: 'ubicloud', FORMY_ACTIONS_RUNNER: 'custom' } }
    for (const job of jobs) {
      expect(runsOn(job, both), job).toBe(expected[job].ubicloud.startsWith('ubicloud-') ? expected[job].ubicloud : expected[job].custom)
    }
  })

  it('splits the backend suite three ways on GitHub and two ways on eight vCPUs', () => {
    const shards = workflowJob(ci, 'backend').match(/^ {8}shard: (.+)$/m)![1]
    for (const [, context] of onGitHub) expect(evaluate(shards, context)).toEqual([1, 2, 3])
    for (const [, context] of onUbicloudRuns) expect(evaluate(shards, context)).toEqual([1, 2])
  })

  // Ubicloud's arm64 runners took 1.4x GitHub's time per test for Glim, and
  // Glim fills their quota; 24.04 for the pin's reasons in the workflow.
  it('asks Ubicloud only for x64 runners on Ubuntu 24.04, by one condition', () => {
    for (const label of ci.match(/ubicloud-[\w-]+/g)!) expect(label).toMatch(/^ubicloud-standard-(?:2|8)-ubuntu-2404$/)
    const conditions = ci.match(/\([^()\n]*inputs\.runner[^\n]*?vars\.FORMY_CI_RUNNER == 'ubicloud'\)\)/g)!
    expect(conditions.length).toBe(ci.match(/vars\.FORMY_CI_RUNNER/g)!.length)
    expect(new Set(conditions)).toEqual(new Set([onUbicloud]))
  })

  it('offers the runner choice to manual runs only', () => {
    const dispatch = ci.split('  workflow_dispatch:\n')[1].split('  workflow_call:\n')[0]
    const call = ci.split('  workflow_call:\n')[1].split('\n  schedule:\n')[0]
    expect(dispatch).toContain('      runner:\n')
    expect(dispatch.split('      runner:\n')[1].split(/\n {6}[a-z_]+:\n/)[0]).toMatch(
      /^ {8}type: choice\n {8}default: "default"\n {8}options:\n {10}- "default"\n {10}- "github"\n {10}- "ubicloud"$/m,
    )
    expect(call.match(/^ {6}([a-z_]+):$/gm)).toEqual(['      caller_builds_client:'])
  })

  // Ubicloud's machines are not GitHub's: nothing that runs there may read a
  // secret or mint a token (FORMY-SEC-3 keeps the whole workflow read-only).
  it('runs nothing on Ubicloud that reads a secret or asks for a token', () => {
    for (const job of jobs.filter(job => expected[job].ubicloud.startsWith('ubicloud-'))) {
      const body = workflowJob(ci, job)
      expect(body, job).not.toMatch(/secrets\.|id-token/)
      expect(body.replace(/^ {4}permissions:\n {6}contents: read\n/m, ''), job).not.toContain('permissions:')
    }
    expect(ci).toMatch(/^permissions:\n {2}contents: read\n\n/m)
  })

  it('leaves every other workflow, deploys included, on its own runners', () => {
    for (const file of readdirSync(workflows).filter(file => /\.ya?ml$/.test(file) && file !== 'formy-ci.yml')) {
      expect(readFileSync(resolve(workflows, file), 'utf8'), file).not.toMatch(/ubicloud|FORMY_CI_RUNNER|inputs\.runner\b/i)
    }
  })
})
