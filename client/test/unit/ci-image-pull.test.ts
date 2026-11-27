import { spawnSync } from 'node:child_process'
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { workflowJob, workflowStep } from '../utils/workflow'

// CI pulls Docker official images through scripts/ci/pull-image.sh, which
// tries every registry that serves them, so a runner outside GitHub's fleet
// (FORMY_CI_RUNNER) does not depend on Docker Hub alone. See "Runners" in
// .github/workflows/formy-ci.yml.

const repoRoot = resolve(__dirname, '../../..')
const pullScript = join(repoRoot, 'scripts/ci/pull-image.sh')
const postgresScript = join(repoRoot, 'scripts/ci/start-postgres.sh')
const ci = readFileSync(join(repoRoot, '.github/workflows/formy-ci.yml'), 'utf8')

let sandbox: string

beforeEach(() => {
  sandbox = mkdtempSync(join(tmpdir(), 'formy-ci-pull-'))
  // Fake docker: logs every call, and fails a pull whose reference starts with
  // one of the space-separated prefixes in FAKE_DOCKER_FAIL.
  writeFileSync(join(sandbox, 'docker'), `#!/usr/bin/env bash
printf '%s\\n' "$*" >> "$FAKE_DOCKER_LOG"
if [ "$1" = pull ]; then
  for prefix in $FAKE_DOCKER_FAIL; do
    case "$3" in "$prefix"*) echo "toomanyrequests" >&2; exit 1 ;; esac
  done
  echo "$3"
fi
exit 0
`)
  chmodSync(join(sandbox, 'docker'), 0o755)
})

afterEach(() => rmSync(sandbox, { recursive: true, force: true }))

function run(script: string, args: string[], env: Record<string, string> = {}) {
  const log = join(sandbox, 'docker.log')
  writeFileSync(log, '')
  const result = spawnSync('bash', [script, ...args], {
    encoding: 'utf8',
    timeout: 20000,
    env: {
      ...process.env,
      PATH: `${sandbox}:${process.env.PATH}`,
      FAKE_DOCKER_LOG: log,
      FAKE_DOCKER_FAIL: '',
      FORMY_PULL_RETRY_PAUSE: '0',
      ...env,
    },
  })
  const calls = readFileSync(log, 'utf8').split('\n').filter(Boolean)
  return { status: result.status, stdout: result.stdout, stderr: result.stderr, calls }
}

describe('scripts/ci/pull-image.sh', () => {
  it('pulls from Docker Hub first, under the plain name', () => {
    const result = run(pullScript, ['postgres:16-alpine'])
    expect(result.status).toBe(0)
    expect(result.calls).toEqual(['pull -q docker.io/library/postgres:16-alpine'])
    expect(result.stdout).toContain('Pulled postgres:16-alpine from docker.io/library')
  })

  it('falls back to ECR Public and tags the image under its plain name', () => {
    const result = run(pullScript, ['postgres:16-alpine'], { FAKE_DOCKER_FAIL: 'docker.io/' })
    expect(result.status).toBe(0)
    expect(result.calls).toEqual([
      'pull -q docker.io/library/postgres:16-alpine',
      'pull -q public.ecr.aws/docker/library/postgres:16-alpine',
      'tag public.ecr.aws/docker/library/postgres:16-alpine postgres:16-alpine',
    ])
    expect(result.stderr).toContain('::warning::docker pull docker.io/library/postgres:16-alpine failed (round 1 of 3)')
  })

  it('falls back to the Google mirror when Docker Hub and ECR Public both refuse', () => {
    const result = run(pullScript, ['nginx:1.28-alpine'], { FAKE_DOCKER_FAIL: 'docker.io/ public.ecr.aws/' })
    expect(result.status).toBe(0)
    expect(result.calls.slice(-2)).toEqual([
      'pull -q mirror.gcr.io/library/nginx:1.28-alpine',
      'tag mirror.gcr.io/library/nginx:1.28-alpine nginx:1.28-alpine',
    ])
  })

  it('tries every registry in three rounds, then fails', () => {
    const result = run(pullScript, ['postgres:16'], { FAKE_DOCKER_FAIL: 'docker.io/ public.ecr.aws/ mirror.gcr.io/' })
    expect(result.status).toBe(1)
    expect(result.calls).toHaveLength(9)
    expect(result.calls.every(call => call.startsWith('pull -q '))).toBe(true)
    expect(result.stderr).toContain('(round 3 of 3)')
    expect(result.stderr).toContain('::error::Could not pull postgres:16 from any registry')
  })

  it('pulls each image it is given and stops at the first that no registry serves', () => {
    const both = run(pullScript, ['nginx:1.28-alpine', 'php:8.3-fpm-alpine'])
    expect(both.status).toBe(0)
    expect(both.calls).toEqual(['pull -q docker.io/library/nginx:1.28-alpine', 'pull -q docker.io/library/php:8.3-fpm-alpine'])

    const first = run(pullScript, ['nginx:1.28-alpine', 'php:8.3-fpm-alpine'], {
      FAKE_DOCKER_FAIL: 'docker.io/library/nginx public.ecr.aws/docker/library/nginx mirror.gcr.io/library/nginx',
    })
    expect(first.status).toBe(1)
    expect(first.calls.some(call => call.includes('php:'))).toBe(false)
  })

  it.each([
    [[]],
    [['postgres']],
    [['library/postgres:16']],
    [['ghcr.io/owner/image:1']],
    [['Postgres:16']],
    [['postgres:16;id']],
    [['postgres:16', 'nginx']],
    [['postgres:']],
  ])('refuses %j before calling docker', (args) => {
    const result = run(pullScript, args)
    expect(result.status).toBe(2)
    expect(result.calls).toEqual([])
  })

  it.each(['x', '-1', '1.5'])('refuses a retry pause of %j', (pause) => {
    const result = run(pullScript, ['postgres:16'], { FORMY_PULL_RETRY_PAUSE: pause })
    expect(result.status).toBe(2)
    expect(result.calls).toEqual([])
  })
})

describe('scripts/ci/start-postgres.sh', () => {
  it('pulls postgres:16 through the registry fallback and publishes it on loopback only', () => {
    const result = run(postgresScript, [], { FAKE_DOCKER_FAIL: 'docker.io/' })
    expect(result.status).toBe(0)
    expect(result.calls).toEqual([
      'pull -q docker.io/library/postgres:16',
      'pull -q public.ecr.aws/docker/library/postgres:16',
      'tag public.ecr.aws/docker/library/postgres:16 postgres:16',
      'run -d --pull never --name formy-ci-postgres -p 127.0.0.1:5432:5432 -e POSTGRES_DB=formy_email_test -e POSTGRES_USER=postgres -e POSTGRES_PASSWORD=postgres postgres:16',
      'exec formy-ci-postgres pg_isready -q -h 127.0.0.1 -U postgres -d formy_email_test',
    ])
    expect(result.stdout).toContain('Postgres is up on 127.0.0.1:5432')
  })

  it('does not start a container when no registry serves the image', () => {
    const result = run(postgresScript, [], { FAKE_DOCKER_FAIL: 'docker.io/ public.ecr.aws/ mirror.gcr.io/' })
    expect(result.status).toBe(1)
    expect(result.calls.some(call => call.startsWith('run '))).toBe(false)
  })
})

describe('formy-ci.yml image pulls', () => {
  it('starts the schema checks\' Postgres as a step, matching their connection settings', () => {
    const job = workflowJob(ci, 'migrations')
    expect(job).not.toMatch(/^ {4}services:/m)
    const start = workflowStep(job, 'Start Postgres for the schema checks')
    expect(start).toContain("        if: matrix.group == 'schema'\n")
    expect(start).toContain('        run: bash ../scripts/ci/start-postgres.sh\n')
    expect(job.indexOf('- name: Start Postgres for the schema checks')).toBeLessThan(job.indexOf('- name: Run migrations'))
    const migrate = workflowStep(job, 'Run migrations')
    for (const setting of ['DB_HOST: 127.0.0.1', 'DB_PORT: 5432', 'DB_DATABASE: formy_email_test', 'DB_USERNAME: postgres', 'DB_PASSWORD: postgres']) {
      expect(migrate).toContain(setting)
    }
  })

  it('pulls the isolated suites\' image, which they refuse to pull themselves, in every group before any suite', () => {
    const job = workflowJob(ci, 'migrations')
    const pull = workflowStep(job, 'Pull the Postgres image for the isolated suites')
    expect(pull).not.toMatch(/^ {8}if:/m)
    expect(pull).toContain('        run: bash ../scripts/ci/pull-image.sh postgres:16-alpine\n')
    expect(job.indexOf('- name: Pull the Postgres image for the isolated suites')).toBeLessThan(job.indexOf('php -d memory_limit=-1 ../scripts/test-mcp-oauth-postgres.php'))
    const runner = readFileSync(join(repoRoot, 'scripts/test-mcp-oauth-postgres.php'), 'utf8')
    expect(runner).toContain("'--pull', 'never'")
    expect(runner).toContain("'postgres:16-alpine'")
    expect(ci).not.toMatch(/docker pull/)
  })

  it('pulls the ingress test\'s images before it runs them', () => {
    const job = workflowJob(ci, 'mcp-ingress')
    const pull = workflowStep(job, 'Pull the ingress test images')
    expect(pull).toContain('        run: bash scripts/ci/pull-image.sh nginx:1.28-alpine php:8.3-fpm-alpine\n')
    expect(job.indexOf('- name: Pull the ingress test images')).toBeLessThan(job.indexOf('run: python3 scripts/test-mcp-ingress.py'))
    const ingress = readFileSync(join(repoRoot, 'scripts/test-mcp-ingress.py'), 'utf8')
    const images = [...ingress.matchAll(/^ {12}"([a-z0-9.-]+:[A-Za-z0-9_.-]+)",$/gm)].map(match => match[1])
    expect(images).toEqual(['nginx:1.28-alpine', 'php:8.3-fpm-alpine'])
  })
})
