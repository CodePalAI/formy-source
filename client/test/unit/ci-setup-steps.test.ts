import { spawnSync } from 'node:child_process'
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { workflowJob, workflowStep } from '../utils/workflow'

// A download that stalled in a setup step used to hold its job, and the
// release waiting on it, until the job's own limit: a checkout for 45 minutes,
// Composer installs for 11 to 12. See "Setup steps" in
// .github/workflows/formy-ci.yml.

const repoRoot = resolve(__dirname, '../../..')
const script = join(repoRoot, 'scripts/ci/composer-install.sh')
const ci = readFileSync(join(repoRoot, '.github/workflows/formy-ci.yml'), 'utf8')
// Runners have GNU timeout; a Mac may not, and the script then runs unbounded.
const hasTimeout = spawnSync('bash', ['-c', 'command -v timeout'], { encoding: 'utf8' }).status === 0

let sandbox: string

beforeEach(() => {
  sandbox = mkdtempSync(join(tmpdir(), 'formy-ci-composer-'))
  // Fake composer: logs every call, then does what the call's word in
  // FAKE_COMPOSER_PLAN says: ok, fail or stall.
  writeFileSync(join(sandbox, 'composer'), `#!/usr/bin/env bash
printf '%s\\n' "$*" >> "$FAKE_COMPOSER_LOG"
calls=$(wc -l < "$FAKE_COMPOSER_LOG")
plan=($FAKE_COMPOSER_PLAN)
case "\${plan[$((calls - 1))]:-ok}" in
  fail) echo "Your lock file does not contain a compatible set of packages." >&2; exit 2 ;;
  stall) exec sleep 30 ;;
esac
exit 0
`)
  chmodSync(join(sandbox, 'composer'), 0o755)
})

afterEach(() => rmSync(sandbox, { recursive: true, force: true }))

function run(env: Record<string, string> = {}, args: string[] = []) {
  const log = join(sandbox, 'composer.log')
  writeFileSync(log, '')
  const result = spawnSync('bash', [script, ...args], {
    encoding: 'utf8',
    timeout: 20000,
    env: {
      ...process.env,
      PATH: `${sandbox}:${process.env.PATH}`,
      FAKE_COMPOSER_LOG: log,
      FAKE_COMPOSER_PLAN: 'ok',
      FORMY_COMPOSER_RETRY_PAUSE: '0',
      ...env,
    },
  })
  const calls = readFileSync(log, 'utf8').split('\n').filter(Boolean)
  return { status: result.status, stderr: result.stderr, calls }
}

const install = 'install --no-interaction --no-progress --prefer-dist'

describe('scripts/ci/composer-install.sh', () => {
  it('installs once when Composer succeeds', () => {
    const result = run()
    expect(result.status).toBe(0)
    expect(result.calls).toEqual([install])
    expect(result.stderr).toBe('')
  })

  it('tries again after a failed attempt', () => {
    const result = run({ FAKE_COMPOSER_PLAN: 'fail ok' })
    expect(result.status).toBe(0)
    expect(result.calls).toEqual([install, install])
    expect(result.stderr).toContain('::warning::composer install failed with exit code 2 (attempt 1 of 3)')
  })

  it.skipIf(!hasTimeout)('stops an attempt that runs past its limit and starts over', () => {
    const result = run({ FAKE_COMPOSER_PLAN: 'stall ok', FORMY_COMPOSER_ATTEMPT_SECONDS: '1' })
    expect(result.status).toBe(0)
    expect(result.calls).toEqual([install, install])
    expect(result.stderr).toContain('::warning::composer install did not finish within 1 seconds (attempt 1 of 3)')
  })

  it('gives up after three attempts', () => {
    const result = run({ FAKE_COMPOSER_PLAN: 'fail fail fail ok' })
    expect(result.status).toBe(1)
    expect(result.calls).toEqual([install, install, install])
    expect(result.stderr).toContain('(attempt 3 of 3)')
    expect(result.stderr).toContain('::error::composer install did not succeed in 3 attempts')
  })

  it('takes no arguments', () => {
    const result = run({}, ['--no-dev'])
    expect(result.status).toBe(2)
    expect(result.calls).toEqual([])
  })

  it.each(['x', '0', '00', '-1', '1.5'])('refuses an attempt limit of %j', (limit) => {
    const result = run({ FORMY_COMPOSER_ATTEMPT_SECONDS: limit })
    expect(result.status).toBe(2)
    expect(result.calls).toEqual([])
  })

  it.each(['x', '-1', '1.5'])('refuses a retry pause of %j', (pause) => {
    const result = run({ FORMY_COMPOSER_RETRY_PAUSE: pause })
    expect(result.status).toBe(2)
    expect(result.calls).toEqual([])
  })
})

describe('formy-ci.yml setup steps', () => {
  it('installs the API\'s Composer packages through the script in both PHP jobs', () => {
    for (const name of ['backend', 'migrations']) {
      const job = workflowJob(ci, name)
      expect(job).toMatch(/^ {4}defaults:\n {6}run:\n {8}working-directory: api$/m)
      expect(workflowStep(job, 'Composer install')).toContain('        run: bash ../scripts/ci/composer-install.sh\n')
    }
    expect(ci).not.toMatch(/^\s+(?:run: )?composer /m)
  })

  it('lets git drop a stalled fetch, which actions/checkout retries', () => {
    const env = ci.split('\nenv:\n')[1].split(/\n(?! )/)[0]
    expect(env).toMatch(/^ {2}GIT_HTTP_LOW_SPEED_LIMIT: "10000"$/m)
    expect(env).toMatch(/^ {2}GIT_HTTP_LOW_SPEED_TIME: "60"$/m)
  })

  it('gives every step that checks out, sets up a toolchain or installs packages a budget of its own', () => {
    const jobs = [...ci.split('\njobs:\n')[1].matchAll(/^ {2}([a-z][a-z0-9-]*):$/gm)].map(([, name]) => name)
    let bounded = 0
    for (const name of jobs) {
      const steps = workflowJob(ci, name).split('\n    steps:\n')[1]?.split(/^ {6}- /m).slice(1) ?? []
      for (const step of steps) {
        const text = `        ${step}`
        const setup = /^ {8}uses: (?:actions\/checkout|actions\/setup-node|shivammathur\/setup-php|hashicorp\/setup-terraform)@/m.test(text)
          || /^ {8}run: (?:npm ci|npx playwright install|bash \.\.\/scripts\/ci\/composer-install\.sh)\b/m.test(text)
          || /^ {8}run: [|>]\n {10}npm ci\b/m.test(text)
        if (!setup) continue
        expect(text, `${name} › ${step.split('\n')[0]}`).toMatch(/^ {8}timeout-minutes: 10$/m)
        bounded++
      }
    }
    // Every job with steps checks out the code, and most set up more.
    expect(bounded).toBeGreaterThan(ci.match(/uses: actions\/checkout@/g)!.length)
  })
})
