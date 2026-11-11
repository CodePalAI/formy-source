import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

// scripts/check-workflow-permissions.mjs (FORMY-SEC-3): only the jobs that
// assume the AWS deploy role may mint an OIDC token, and every action is
// pinned to a commit.
const repoRoot = resolve(__dirname, '../../..')
const script = join(repoRoot, 'scripts/check-workflow-permissions.mjs')
const fixtures: string[] = []
const SHA = 'a'.repeat(40)

afterEach(() => {
  for (const fixture of fixtures.splice(0)) rmSync(fixture, { recursive: true, force: true })
})

function check(files: Record<string, string>) {
  const root = mkdtempSync(join(tmpdir(), 'formy-workflow-permissions-'))
  fixtures.push(root)
  for (const [path, body] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), body)
  }
  const result = spawnSync(process.execPath, [script, root], { encoding: 'utf8' })
  return { status: result.status, output: `${result.stdout}${result.stderr}` }
}

const aws = `      - uses: aws-actions/configure-aws-credentials@${SHA} # v6.3.0
        with:
          role-to-assume: arn:aws:iam::000000000000:role/example
`
const checkout = `      - uses: actions/checkout@${SHA} # v7.0.1
`

function workflow({ top = 'permissions:\n  contents: read\n', jobs }: { top?: string, jobs: string }) {
  return `name: Example\non:\n  workflow_dispatch:\n\n${top}\njobs:\n${jobs}`
}

function job(name: string, { permissions = '', steps = checkout } = {}) {
  return `  ${name}:\n    runs-on: ubuntu-24.04\n${permissions}    steps:\n${steps}`
}

const deployPermissions = '    permissions:\n      contents: read\n      id-token: write\n'

describe('check-workflow-permissions.mjs', () => {
  it('passes on this repository', () => {
    const result = spawnSync(process.execPath, [script], { encoding: 'utf8' })
    expect(result.status, result.stderr).toBe(0)
    expect(result.stdout).toContain('check-workflow-permissions: OK')
  })

  it('runs in the guardrails job, which preflight mirrors', () => {
    const ci = readFileSync(join(repoRoot, '.github/workflows/formy-ci.yml'), 'utf8')
    const guardrails = ci.split('\n  guardrails:\n')[1].split(/\n {2}[a-z][a-z0-9-]*:\n/)[0]
    expect(guardrails).toContain('        run: node scripts/check-workflow-permissions.mjs\n')
  })

  it('passes when only the AWS job asks for id-token', () => {
    const result = check({
      '.github/workflows/deploy.yml': workflow({
        jobs: job('build') + job('deploy', { permissions: deployPermissions, steps: checkout + aws }),
      }),
    })
    expect(result.status, result.output).toBe(0)
  })

  it('refuses id-token at the top level, where every job inherits it', () => {
    const result = check({
      '.github/workflows/deploy.yml': workflow({
        top: 'permissions:\n  id-token: write   # for AWS OIDC\n  contents: read\n',
        jobs: job('build') + job('deploy', { permissions: deployPermissions, steps: checkout + aws }),
      }),
    })
    expect(result.status).toBe(1)
    expect(result.output).toContain('grants id-token at the top level')
    expect(result.output).toContain('job build can request id-token but never calls configure-aws-credentials')
  })

  it('refuses id-token on a job that never assumes an AWS role, including through write-all', () => {
    for (const permissions of ['    permissions:\n      contents: read\n      id-token: write\n', '    permissions: write-all\n', '    permissions: { id-token: write }\n']) {
      const result = check({ '.github/workflows/ci.yml': workflow({ jobs: job('test', { permissions }) }) })
      expect(result.status, permissions).toBe(1)
      expect(result.output).toContain('job test can request id-token')
    }
  })

  it('accepts read-all, which grants no id-token', () => {
    const result = check({ '.github/workflows/ci.yml': workflow({ jobs: job('test', { permissions: '    permissions: read-all\n' }) }) })
    expect(result.status, result.output).toBe(0)
  })

  it('refuses an AWS job without its own id-token: write', () => {
    const result = check({ '.github/workflows/deploy.yml': workflow({ jobs: job('deploy', { steps: checkout + aws }) }) })
    expect(result.status).toBe(1)
    expect(result.output).toContain('job deploy calls configure-aws-credentials without its own "id-token: write"')
  })

  it('refuses a workflow without top-level permissions', () => {
    const result = check({ '.github/workflows/ci.yml': workflow({ top: '', jobs: job('test') }) })
    expect(result.status).toBe(1)
    expect(result.output).toContain('no top-level permissions')
  })

  it('refuses an action pinned to a tag or a branch, or a SHA with no version comment', () => {
    for (const [use, message] of [
      ['actions/checkout@v7', 'is not pinned to a full commit SHA'],
      ['actions/checkout@main', 'is not pinned to a full commit SHA'],
      [`actions/checkout@${SHA.slice(0, 12)} # v7.0.1`, 'is not pinned to a full commit SHA'],
      [`actions/checkout@${SHA}`, 'needs a "# <version>" comment'],
    ]) {
      const result = check({ '.github/workflows/ci.yml': workflow({ jobs: job('test', { steps: `      - uses: ${use}\n` }) }) })
      expect(result.status, use).toBe(1)
      expect(result.output).toContain(message)
    }
  })

  it('checks the actions a composite action uses, and leaves local actions alone', () => {
    const composite = `runs:\n  using: composite\n  steps:\n    - uses: actions/setup-node@v7\n`
    const result = check({
      '.github/actions/smoke/action.yml': composite,
      '.github/workflows/ci.yml': workflow({ jobs: job('test', { steps: `${checkout}      - uses: ./.github/actions/smoke\n` }) }),
    })
    expect(result.status).toBe(1)
    expect(result.output).toContain('.github/actions/smoke/action.yml: line 4: actions/setup-node@v7 is not pinned')
    expect(result.output).not.toContain('./.github/actions/smoke')
  })

  it('ignores uses: and permissions: written inside a script', () => {
    const steps = `${checkout}      - run: |\n          echo "uses: actions/checkout@v7"\n          echo "    permissions: write-all"\n`
    const result = check({ '.github/workflows/ci.yml': workflow({ jobs: job('test', { steps }) }) })
    expect(result.status, result.output).toBe(0)
  })

  it('refuses a reusable workflow call that grants less than the called jobs ask for, or grants id-token', () => {
    const called = workflow({
      jobs: job('test') + job('bench', { permissions: '    permissions:\n      contents: read\n      actions: read\n' }),
    }).replace('  workflow_dispatch:\n', '  workflow_call:\n')
    const caller = (permissions: string) => workflow({
      jobs: `  ci:\n${permissions}    uses: ./.github/workflows/called.yml\n    secrets: inherit\n`,
    })

    const narrow = check({
      '.github/workflows/called.yml': called,
      '.github/workflows/deploy.yml': caller('    permissions:\n      contents: read\n'),
    })
    expect(narrow.status).toBe(1)
    expect(narrow.output).toContain('job ci grants actions: none, but ./.github/workflows/called.yml asks for actions: read')

    const token = check({
      '.github/workflows/called.yml': called,
      '.github/workflows/deploy.yml': caller('    permissions:\n      contents: read\n      actions: read\n      id-token: write\n'),
    })
    expect(token.status).toBe(1)
    expect(token.output).toContain('job ci can request id-token but never calls configure-aws-credentials')

    const exact = check({
      '.github/workflows/called.yml': called,
      '.github/workflows/deploy.yml': caller('    permissions:\n      contents: read\n      actions: read\n'),
    })
    expect(exact.status, exact.output).toBe(0)
  })
})
