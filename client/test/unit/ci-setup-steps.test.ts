import { type ChildProcess, spawn, spawnSync } from 'node:child_process'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { workflowJob, workflowStep, workflowStepCommand } from '../utils/workflow'

// A download that stalled in a setup step used to hold its job, and the
// release waiting on it, until the job's own limit: a checkout for 45 minutes,
// Composer installs for 11 to 12. A later checkout went silent where git's
// low-speed limit does not look, so every checkout now gets a short first
// attempt and a retry. See "Setup steps" in .github/workflows/formy-ci.yml.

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
const jobs = [...ci.split('\njobs:\n')[1].matchAll(/^ {2}([a-z][a-z0-9-]*):$/gm)].map(([, name]) => name)
const stepsOf = (job: string) => workflowJob(ci, job).split('\n    steps:\n')[1]?.split(/^ {6}- /m).slice(1) ?? []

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
    let bounded = 0
    for (const name of jobs) {
      for (const step of stepsOf(name)) {
        const text = `        ${step}`
        const setup = /^ {8}uses: (?:actions\/checkout|actions\/setup-node|shivammathur\/setup-php|hashicorp\/setup-terraform)@/m.test(text)
          || /^ {8}run: (?:npm ci|npx playwright install|bash \.\.\/scripts\/ci\/composer-install\.sh)\b/m.test(text)
          || /^ {8}run: [|>]\n {10}npm ci\b/m.test(text)
        if (!setup) continue
        // A checkout's first attempt has 3 minutes; its retry has the full 10.
        const budget = /^ {8}id: checkout$/m.test(text) ? 3 : 10
        expect(text, `${name} › ${step.split('\n')[0]}`).toMatch(new RegExp(`^ {8}timeout-minutes: ${budget}$`, 'm'))
        bounded++
      }
    }
    // Every job with steps checks out the code, and most set up more.
    expect(bounded).toBeGreaterThan(ci.match(/uses: actions\/checkout@/g)!.length)
  })
})

// The first attempt has 3 minutes, more than the slowest healthy checkout on
// record. Only if it fails, the next step stops the git processes it left in
// the workspace, and the retry checks out again with the full 10 minutes.
describe('formy-ci.yml checkouts', () => {
  const checkoutJobs = jobs.filter(job => workflowJob(ci, job).includes('uses: actions/checkout@'))
  const first = /^name: Checkout\n {8}id: checkout\n {8}continue-on-error: true\n {8}timeout-minutes: 3\n( {8}uses: actions\/checkout@[0-9a-f]{40} # v\d+\.\d+\.\d+\n(?: {8}with:\n(?: {10}.+\n)+)?)(?:\n| {6}#.*\n)*$/
  const clear = /^name: Clear the failed checkout\n {8}if: steps\.checkout\.outcome == 'failure'\n {8}timeout-minutes: 1\n {8}working-directory: \$\{\{ github\.workspace \}\}\n {8}run: \|\n(?: {10}.*\n)+(?:\n| {6}#.*\n)*$/
  const retry = /^name: Checkout \(retry\)\n {8}if: steps\.checkout\.outcome == 'failure'\n {8}timeout-minutes: 10\n( {8}uses: .+\n(?: {8}with:\n(?: {10}.+\n)+)?)(?:\n| {6}#.*\n)*$/
  const script = workflowStepCommand(workflowJob(ci, 'backend'), 'Clear the failed checkout')

  it('finds every checkout in the workflow', () => {
    expect(checkoutJobs).toEqual(expect.arrayContaining(['guardrails', 'backend', 'migrations', 'frontend-tests']))
    expect(ci.match(/uses: actions\/checkout@/g)).toHaveLength(2 * checkoutJobs.length)
  })

  it.each(checkoutJobs)('%s checks out first, then clears and retries only a failed attempt', (job) => {
    const [attempt, clearing, again, ...rest] = stepsOf(job)
    expect(attempt).toMatch(first)
    expect(clearing).toMatch(clear)
    expect(again).toMatch(retry)
    // The retry checks out exactly what the first attempt did.
    expect(again.match(retry)![1]).toBe(attempt.match(first)![1])
    expect(workflowStepCommand(workflowJob(ci, job), 'Clear the failed checkout')).toBe(script)
    // Nothing else checks out, reads the first attempt's outcome or may fail.
    for (const step of rest) expect(step).not.toMatch(/actions\/checkout@|steps\.checkout\.|continue-on-error/)
  })

  it('lets nothing but a first attempt fail without failing its job', () => {
    expect(ci.match(/continue-on-error:/g)).toHaveLength(checkoutJobs.length)
  })

  // Runners are Linux; the script finds git's processes through /proc.
  it.runIf(process.platform === 'linux')('stops the git processes left in the workspace, and no others', async () => {
    const root = mkdtempSync(join(tmpdir(), 'formy-ci-checkout-'))
    const [workspace, elsewhere, bin] = ['workspace', 'elsewhere', 'bin'].map(name => join(root, name))
    for (const dir of [workspace, elsewhere, bin]) mkdirSync(dir)
    // sleep under the names of a hung fetch and its HTTPS helper: Linux names
    // a process after the file it runs. Node can't stand in, since it renames
    // its main thread, and argv0 keeps a multi-call coreutils running sleep.
    const sleep = spawnSync('bash', ['-c', 'command -v sleep'], { encoding: 'utf8' }).stdout.trim()
    for (const name of ['git', 'git-remote-https']) symlinkSync(sleep, join(bin, name))
    const start = (name: string, cwd: string) => spawn(join(bin, name), ['600'], { argv0: 'sleep', cwd, stdio: 'ignore' })
    const ended = (child: ChildProcess) => new Promise<NodeJS.Signals | null>(done =>
      child.exitCode !== null || child.signalCode !== null ? done(child.signalCode) : child.once('exit', (_, signal) => done(signal)))
    const stuck = [start('git', workspace), start('git-remote-https', workspace)]
    const bystander = start('git', elsewhere)
    try {
      // The shell Actions runs a step's script with.
      const result = spawnSync('bash', ['--noprofile', '--norc', '-eo', 'pipefail', '-c', script], {
        cwd: workspace, encoding: 'utf8', env: { ...process.env, GITHUB_WORKSPACE: workspace },
      })
      expect(result.status, result.stderr).toBe(0)
      for (const child of stuck) expect(await ended(child)).toBe('SIGKILL')
      expect(result.stdout).toContain(`Stopping ${stuck[0].pid}: `)
      // Time for an exit the script should not have caused to show.
      await new Promise(done => setTimeout(done, 200))
      expect(bystander.exitCode).toBeNull()
      expect(bystander.signalCode).toBeNull()
    } finally {
      for (const child of [...stuck, bystander]) child.kill('SIGKILL')
      rmSync(root, { recursive: true, force: true })
    }
  })
})
