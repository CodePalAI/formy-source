import { execFileSync, spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir, userInfo } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { workflowJob, workflowStepCommand } from '../utils/workflow'

// Almost every test here builds a scratch git repository and runs bash or
// git in it. On a loaded machine those subprocesses outrun the unit default
// of 5 s: preflight's TZ=Asia/Jerusalem pass timed out nine of them on
// 2026-10-20 while the isolated Postgres suites ran beside it.
vi.setConfig({ testTimeout: 30_000 })

// scripts/preflight.sh runs formy-ci.yml's suite locally and marks the pushed
// commit so deploy-prod.yml skips its cloud `ci` job. These contracts keep the
// three ends of that handshake in agreement, and keep the local suite from
// silently falling behind formy-ci.yml.

const root = resolve(__dirname, '../../..')
const read = (path: string) => readFileSync(join(root, path), 'utf8')
const ci = read('.github/workflows/formy-ci.yml')
const deploy = read('.github/workflows/deploy-prod.yml')
const preflight = read('scripts/preflight.sh')
const decideCommand = workflowStepCommand(workflowJob(deploy, 'changes'), 'Decide whether this push can affect the deployed artifact')
const fixtures: string[] = []

afterEach(() => {
  for (const fixture of fixtures.splice(0)) rmSync(fixture, { recursive: true, force: true })
})

function temporaryDirectory() {
  const dir = mkdtempSync(join(tmpdir(), 'formy-preflight-contract-'))
  fixtures.push(dir)
  return dir
}

// Ambient repository and Formy switches must not leak into a fixture, nor
// this machine's release policy (scripts/preflight.sh, "Orchestrated
// machines"): a test that wants one passes its own.
function fixtureEnv(extra: Record<string, string> = {}) {
  const env: Record<string, string | undefined> = { ...process.env }
  for (const name of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_COMMON_DIR', 'GIT_OBJECT_DIRECTORY', 'GIT_PREFIX', 'FORMY_CLOUD_CI', 'FORMY_SKIP_PATCH_HOOK']) {
    delete env[name]
  }
  return { ...env, FORMY_RELEASE_POLICY_FILE: '/nonexistent/formy-release-policy', ...extra }
}

function repository(files: Record<string, string> = {}) {
  const dir = temporaryDirectory()
  const git = (...args: string[]) => execFileSync('git', [
    '-c', 'user.name=Preflight fixture', '-c', 'user.email=preflight-fixture@example.test',
    '-c', `core.hooksPath=${join(dir, 'no-hooks')}`, '-c', 'commit.gpgsign=false', ...args,
  ], { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env: fixtureEnv() }).trim()
  const write = (path: string, content: string) => {
    mkdirSync(dirname(join(dir, path)), { recursive: true })
    writeFileSync(join(dir, path), content)
  }
  // `attest`: true adds a trailer naming this commit's own tree; a string
  // adds a trailer with that value.
  const commit = (subject: string, attest: boolean | string = false) => {
    git('add', '-A')
    const trailer = attest === true ? git('write-tree') : attest
    git('commit', '-q', '--allow-empty', '-m', subject, ...(trailer ? ['-m', `Formy-Preflight: ${trailer}`] : []))
    return git('rev-parse', 'HEAD')
  }
  git('init', '-q', '-b', 'main')
  git('remote', 'add', 'origin', dir)
  write('api/app.php', '<?php\n')
  write('docs/guide.md', '# Guide\n')
  for (const [path, content] of Object.entries(files)) write(path, content)
  const base = commit('base')
  return { dir, git, write, commit, base }
}

type Repository = ReturnType<typeof repository>

// What scripts/preflight.sh writes when this machine cannot run the suite.
// An empty boot matches any boot.
function recordBlocked(repo: Repository, fields: Record<string, string> = {}) {
  const dir = join(repo.dir, '.git/formy-preflight')
  mkdirSync(dir, { recursive: true })
  const record = {
    kind: 'chromium', reason: 'Chromium cannot launch (fixture)', since: '2026-01-01T00:00:00Z',
    epoch: String(Math.floor(Date.now() / 1000)), boot: '', ...fields,
  }
  writeFileSync(join(dir, 'environment-blocked'), Object.entries(record).map(([key, value]) => `${key}=${value}\n`).join(''))
}

// A release policy that makes this machine orchestrated, in a directory of
// its own, and the release orchestrator's GO beside it (expires: epoch
// seconds; an hour from now unless given).
function releasePolicy(fields: Record<string, string> = {}) {
  const dir = temporaryDirectory()
  const policy = join(dir, 'release-policy')
  const goFile = join(dir, 'release-go')
  writeFileSync(policy, Object.entries({ mode: 'orchestrated', handoff: 'session fixture-orchestrator', ...fields })
    .map(([key, value]) => `${key}=${value}\n`).join(''))
  const go = (tree: string, expires = Math.floor(Date.now() / 1000) + 3600) =>
    writeFileSync(goFile, `tree=${tree}\nexpires=${expires}\nnote=fixture GO\n`)
  return { dir, policy, goFile, go, env: { FORMY_RELEASE_POLICY_FILE: policy } }
}

// Tests that spawn git or preflight dozens of times. Run beside preflight's
// other lanes on a busy machine, they can outlast the 5 s default.
const SPAWN_HEAVY = 30_000

// deploy-prod's `changes` step, run as Actions runs it, for a push of `sha`
// while production runs `deployed`.
function decide(repo: Pick<Repository, 'dir'>, sha: string, deployed: string, event = 'push', forceCloudCi = false, env: Record<string, string> = {}) {
  const out = temporaryDirectory()
  writeFileSync(join(out, 'output'), '')
  writeFileSync(join(out, 'summary'), '')
  const result = spawnSync('bash', ['--noprofile', '--norc', '-eo', 'pipefail', '-c', decideCommand], {
    cwd: repo.dir,
    encoding: 'utf8',
    env: fixtureEnv({
      GITHUB_OUTPUT: join(out, 'output'), GITHUB_STEP_SUMMARY: join(out, 'summary'),
      GITHUB_SHA: sha, DEPLOYED: deployed, DEPLOYED_RUN: '', EVENT_NAME: event,
      FORCE_CLOUD_CI: String(forceCloudCi), ...env,
    }),
  })
  expect(result.status, result.stderr).toBe(0)
  return Object.fromEntries(readFileSync(join(out, 'output'), 'utf8').trim().split('\n').map(line => line.split('=', 2)))
}

describe('deploy-prod skips cloud CI only for a preflight attestation of the pushed tree', () => {
  function changed(attest: boolean | string = false) {
    const repo = repository()
    repo.write('api/app.php', '<?php // changed\n')
    return { repo, tip: repo.commit('change', attest) }
  }

  it('skips cloud CI for a tip whose trailer names its own tree', () => {
    const { repo, tip } = changed(true)
    expect(decide(repo, tip, repo.base)).toEqual({ deploy: 'true', cloud_ci: 'false' })
  })

  it.each(['', 'not-a-tree', 'parent'])('runs cloud CI for a trailer of %j', (value) => {
    const repo = repository()
    repo.write('api/app.php', '<?php // changed\n')
    const tip = repo.commit('change', value === 'parent' ? repo.git('rev-parse', `${repo.base}^{tree}`) : value)
    expect(decide(repo, tip, repo.base)).toEqual({ deploy: 'true', cloud_ci: 'true' })
  })

  it('ignores a trailer-shaped line outside the trailer block', () => {
    const repo = repository()
    repo.write('api/app.php', '<?php // changed\n')
    repo.git('add', '-A')
    const tree = repo.git('write-tree')
    repo.git('commit', '-q', '-m', 'change', '-m', `Formy-Preflight: ${tree}`, '-m', 'A closing paragraph.')
    expect(decide(repo, repo.git('rev-parse', 'HEAD'), repo.base).cloud_ci).toBe('true')
  })

  // preflight runs only the guardrails for a docs-only commit and pushes it
  // without a trailer. When earlier attested code is still undeployed, its
  // deploy ships that code, which already passed the full suite locally.
  it('lets documentation-only commits inherit the attested commit behind them', () => {
    const { repo } = changed(true)
    repo.write('docs/guide.md', '# Guide, revised\n')
    repo.commit('docs')
    repo.write('docs/guide.md', '# Guide, revised again\n')
    const docs = repo.commit('more docs')
    expect(decide(repo, docs, repo.base)).toEqual({ deploy: 'true', cloud_ci: 'false' })
  })

  it('does not inherit an attestation across unattested code', () => {
    const { repo } = changed(true)
    repo.write('api/app.php', '<?php // unverified\n')
    const code = repo.commit('code')
    expect(decide(repo, code, repo.base)).toEqual({ deploy: 'true', cloud_ci: 'true' })
    repo.write('docs/guide.md', '# Guide, revised\n')
    const docs = repo.commit('docs')
    expect(decide(repo, docs, repo.base)).toEqual({ deploy: 'true', cloud_ci: 'true' })
  })

  it('stops looking for an attestation after 50 documentation-only commits', () => {
    const { repo } = changed(true)
    let docs = ''
    for (let n = 1; n <= 50; n++) {
      repo.write('docs/guide.md', `# Guide, revision ${n}\n`)
      docs = repo.commit(`docs ${n}`)
    }
    expect(decide(repo, docs, repo.base).cloud_ci).toBe('true')
    expect(decide(repo, repo.git('rev-parse', 'HEAD~1'), repo.base).cloud_ci).toBe('false')
  }, SPAWN_HEAVY)

  // The pre-push hook guards main, so only a trailer on main is trusted.
  it('reads the attestation for a manual deploy of a commit on main', () => {
    const { repo, tip } = changed(true)
    expect(decide(repo, tip, '', 'workflow_dispatch')).toEqual({ deploy: 'true', cloud_ci: 'false' })
    expect(decide(repo, tip, repo.base, 'workflow_dispatch')).toEqual({ deploy: 'true', cloud_ci: 'false' })
  })

  it('runs cloud CI for a manual deploy when asked to', () => {
    const { repo, tip } = changed(true)
    expect(decide(repo, tip, '', 'workflow_dispatch', true)).toEqual({ deploy: 'true', cloud_ci: 'true' })
  })

  it('runs cloud CI for a manual deploy of an unattested commit', () => {
    const { repo, tip } = changed()
    expect(decide(repo, tip, '', 'workflow_dispatch')).toEqual({ deploy: 'true', cloud_ci: 'true' })
  })

  it('runs cloud CI for a manual deploy of an attested commit that is not on main', () => {
    const repo = repository()
    repo.git('checkout', '-q', '-b', 'side')
    repo.write('api/app.php', '<?php // changed\n')
    const tip = repo.commit('change', true)
    expect(decide(repo, tip, '', 'workflow_dispatch')).toEqual({ deploy: 'true', cloud_ci: 'true' })
  })

  it('reports cloud_ci on every exit path', () => {
    const { repo, tip } = changed(true)
    expect(decide(repo, tip, '')).toEqual({ deploy: 'true', cloud_ci: 'false' })
    expect(decide(repo, tip, tip)).toEqual({ deploy: 'true', cloud_ci: 'false' })
    repo.write('docs/guide.md', '# Guide, revised\n')
    const docs = repo.commit('docs', true)
    expect(decide(repo, docs, tip)).toEqual({ deploy: 'false', cloud_ci: 'false' })
    repo.write('api/app.php', '<?php // newer\n')
    repo.commit('newer')
    expect(decide(repo, docs, tip)).toEqual({ deploy: 'false', cloud_ci: 'false' })
  })

  // A file moved out of the code leaves the artifact, so moving it into docs/
  // deploys, and is not documentation that an attestation reaches across.
  it('counts a file moved into docs/ at its old path too', () => {
    const repo = repository()
    repo.git('mv', 'api/app.php', 'docs/app.php')
    const moved = repo.commit('move')
    expect(decide(repo, moved, repo.base)).toEqual({ deploy: 'true', cloud_ci: 'true' })
    const attested = changed(true)
    attested.repo.git('mv', 'api/app.php', 'docs/app.php')
    const after = attested.repo.commit('move')
    expect(decide(attested.repo, after, attested.repo.base)).toEqual({ deploy: 'true', cloud_ci: 'true' })
  })

  // The job checks out a blobless partial clone (filter: blob:none), which
  // fetches a file's contents only when something reads them. Rename
  // detection would; with lazy fetching off, any such read fails the step.
  it('decides from a blobless clone without reading a file', () => {
    const lines = Array.from({ length: 40 }, (_, n) => `// line ${n}\n`).join('')
    const repo = repository({ 'api/module.php': `<?php\n${lines}` })
    repo.git('mv', 'api/module.php', 'docs/module.php')
    repo.write('docs/module.php', `<?php\n${lines}// moved\n`)
    const moved = repo.commit('move', true)
    repo.git('config', 'uploadpack.allowFilter', 'true')
    const clone = temporaryDirectory()
    execFileSync('git', ['clone', '-q', '--filter=blob:none', '--no-checkout', `file://${repo.dir}`, clone], {
      encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env: fixtureEnv(),
    })
    const full = decide(repo, moved, repo.base)
    expect(full).toEqual({ deploy: 'true', cloud_ci: 'false' })
    expect(decide({ dir: clone }, moved, repo.base, 'push', false, { GIT_NO_LAZY_FETCH: '1' })).toEqual(full)
  })

  it('checks out every commit and tree, but only the files it runs', () => {
    const job = workflowJob(deploy, 'changes')
    expect(job).toMatch(/uses: actions\/checkout@[0-9a-f]{40} # v7\.\d+\.\d+\n {8}with:\n {10}fetch-depth: 0\n {10}filter: blob:none\n {10}sparse-checkout: scripts\n/)
    expect(job.match(/run: bash \S+/g)).toEqual(['run: bash scripts/reseal-window.sh'])
    const diffs = decideCommand.match(/git diff\b[^"]*/g) ?? []
    expect(diffs).toHaveLength(2)
    for (const diff of diffs) expect(diff).toMatch(/^git diff --no-renames --name-only /)
  })

  it('accepts the trailer exactly as scripts/preflight.sh writes it, replacing a stale one', () => {
    expect(preflight).toContain('TRAILER_KEY="Formy-Preflight"')
    expect(preflight).toContain('git -c "trailer.$TRAILER_KEY.ifexists=replace" commit --quiet --amend --only --no-edit --no-verify')
    expect(preflight).toContain('--allow-empty --trailer "$TRAILER_KEY: $TREE"')
    const { repo } = changed('0000000000000000000000000000000000000000')
    const tree = repo.git('rev-parse', 'HEAD^{tree}')
    repo.git('-c', 'trailer.Formy-Preflight.ifexists=replace', 'commit', '--quiet', '--amend', '--only',
      '--no-edit', '--no-verify', '--allow-empty', '--trailer', `Formy-Preflight: ${tree}`)
    expect(repo.git('log', '-1', '--format=%(trailers:key=Formy-Preflight,valueonly)')).toBe(tree)
    expect(decide(repo, repo.git('rev-parse', 'HEAD'), repo.base).cloud_ci).toBe('false')
  })
})

describe('preflight\'s scope follows deploy-prod\'s documentation rule', () => {
  const definition = (name: string) => {
    const body = preflight.match(new RegExp(`^${name}\\(\\) \\{\\n[\\s\\S]*?\\n\\}$`, 'm'))?.[0]
    expect(body, `${name} in scripts/preflight.sh`).toBeDefined()
    return body!
  }
  const scope = (repo: Repository, commit: string) => execFileSync('bash', ['-c',
    `${definition('is_docs_path')}\n${definition('decide_scope')}\nonly=; full=0; base=${repo.base}; COMMIT=${commit}; JOBS_ALL=all\ndecide_scope\necho "$scope"`,
  ], { cwd: repo.dir, encoding: 'utf8', env: fixtureEnv() }).trim()

  it('runs only the guardrails for documentation, and everything for code moved into docs/', () => {
    const repo = repository()
    repo.write('docs/guide.md', '# Guide, revised\n')
    expect(scope(repo, repo.commit('docs'))).toBe('docs')
    repo.git('mv', 'api/app.php', 'docs/app.php')
    expect(scope(repo, repo.commit('move'))).toBe('full')
  })
})

describe('the pre-push hook refuses unverified pushes to main', () => {
  function hookRepository() {
    const repo = repository({
      'scripts/preflight.sh': preflight,
      'scripts/hooks/pre-push': read('scripts/hooks/pre-push'),
    })
    repo.write('api/app.php', '<?php // changed\n')
    return repo
  }

  function stamp(repo: Repository, sha: string) {
    const tree = repo.git('rev-parse', `${sha}^{tree}`)
    const stamps = join(repo.dir, '.git/formy-preflight/stamps')
    mkdirSync(stamps, { recursive: true })
    writeFileSync(join(stamps, tree), `result=pass\nscope=full\ntree=${tree}\nfinished_at=2026-01-01T00:00:00Z\n`)
  }

  // The patch guard needs the upstream pin and allowlist tooling, which this
  // fixture leaves out, so only the main gate decides these pushes.
  function push(repo: Repository, sha: string, extra: Record<string, string> = {}, remoteRef = 'refs/heads/main') {
    return spawnSync('bash', ['scripts/hooks/pre-push', 'origin', repo.dir], {
      cwd: repo.dir,
      encoding: 'utf8',
      input: `refs/heads/work ${sha} ${remoteRef} ${repo.base}\n`,
      env: fixtureEnv(extra),
    })
  }

  it('blocks a commit without a trailer and says how to ship it', () => {
    const repo = hookRepository()
    const result = push(repo, repo.commit('change'))
    expect(result.status).toBe(1)
    expect(result.stdout).toContain('BLOCKED')
    expect(result.stdout).toContain('no Formy-Preflight trailer')
    expect(result.stdout).toContain('scripts/preflight.sh --push')
    expect(result.stdout).toContain('records why and pushes for')
  })

  it('blocks a trailer this machine holds no pass stamp for', () => {
    const repo = hookRepository()
    const result = push(repo, repo.commit('change', true))
    expect(result.status).toBe(1)
    expect(result.stdout).toContain('no preflight pass stamp')
  })

  it('blocks a trailer that names a different tree', () => {
    const repo = hookRepository()
    const tip = repo.commit('change', repo.git('rev-parse', `${repo.base}^{tree}`))
    stamp(repo, repo.base)
    const result = push(repo, tip)
    expect(result.status).toBe(1)
    expect(result.stdout).toContain('changed after preflight')
  })

  it('allows an attested commit with a pass stamp', () => {
    const repo = hookRepository()
    const tip = repo.commit('change', true)
    stamp(repo, tip)
    const result = push(repo, tip)
    expect(result.status, result.stdout).toBe(0)
  })

  it.each<[string, Record<string, string>, string]>([
    ['FORMY_CLOUD_CI=user', { FORMY_CLOUD_CI: 'user' }, 'refs/heads/main'],
    ['another branch', {}, 'refs/heads/feature'],
  ])('lets %s through without an attestation', (_, extra, remoteRef) => {
    const repo = hookRepository()
    const result = push(repo, repo.commit('change'), extra, remoteRef)
    expect(result.status, result.stdout).toBe(0)
  })

  it('refuses FORMY_CLOUD_CI=1 until preflight records that this machine cannot run the suite', () => {
    const repo = hookRepository()
    const result = push(repo, repo.commit('change'), { FORMY_CLOUD_CI: '1' })
    expect(result.status).toBe(1)
    expect(result.stdout).toContain('has not recorded that this one cannot')
    expect(result.stdout).toContain('scripts/preflight.sh --push')
    expect(result.stdout).toContain('FORMY_CLOUD_CI=user git push')
  })

  it('accepts FORMY_CLOUD_CI=1 while a current record stands', () => {
    const repo = hookRepository()
    recordBlocked(repo)
    const result = push(repo, repo.commit('change'), { FORMY_CLOUD_CI: '1' })
    expect(result.status, result.stdout).toBe(0)
    expect(result.stdout).toContain('Chromium cannot launch (fixture)')
  })

  // FORMY_CLOUD_CI=release is the release orchestrator's own choice of cloud
  // CI: without an orchestrated release policy there is no orchestrator.
  it('refuses FORMY_CLOUD_CI=release where releases are not orchestrated', () => {
    const repo = hookRepository()
    const result = push(repo, repo.commit('change'), { FORMY_CLOUD_CI: 'release' })
    expect(result.status).toBe(1)
    expect(result.stdout).toContain('with FORMY_CLOUD_CI=release: that is for the')
    expect(result.stdout).toContain('scripts/preflight.sh --push')
    expect(result.stdout).toContain('FORMY_CLOUD_CI=user git push')
  })

  it.each<[string, Record<string, string>]>([
    ['has lapsed', { epoch: String(Math.floor(Date.now() / 1000) - 3 * 3600 - 1) }],
    ['predates a reboot', { boot: 'an-earlier-boot' }],
    ['is malformed', { epoch: 'yesterday' }],
  ])('refuses FORMY_CLOUD_CI=1 on a record that %s', (_, fields) => {
    const repo = hookRepository()
    recordBlocked(repo, fields)
    expect(push(repo, repo.commit('change'), { FORMY_CLOUD_CI: '1' }).status).toBe(1)
  })

  it('lets a documentation-only push through, as deploy-prod neither tests nor deploys it', () => {
    const repo = repository({
      'scripts/preflight.sh': preflight,
      'scripts/hooks/pre-push': read('scripts/hooks/pre-push'),
    })
    repo.write('docs/guide.md', '# Guide, revised\n')
    const docs = repo.commit('docs')
    expect(push(repo, docs).status).toBe(0)
    // Even under FORMY_CLOUD_CI=1 with no record: there is no cloud CI to ask for.
    const result = push(repo, docs, { FORMY_CLOUD_CI: '1' })
    expect(result.status, result.stdout).toBe(0)
  })

  it('does not count moving code into docs/ as documentation, as deploy-prod deploys it', () => {
    const repo = repository({
      'scripts/preflight.sh': preflight,
      'scripts/hooks/pre-push': read('scripts/hooks/pre-push'),
    })
    repo.git('mv', 'api/app.php', 'docs/app.php')
    const moved = repo.commit('move')
    expect(decide(repo, moved, repo.base)).toEqual({ deploy: 'true', cloud_ci: 'true' })
    const result = push(repo, moved)
    expect(result.status).toBe(1)
    expect(result.stdout).toContain('no Formy-Preflight trailer')
  })

  // deploy-prod's cloud_ci rule reads trailers and nothing else, so a
  // cloud-CI push of a trailer this machine never verified would deploy
  // untested code.
  it.each(['user', '1'])('refuses FORMY_CLOUD_CI=%s where deploy-prod would skip cloud CI for a commit this machine never verified', (mode) => {
    const repo = hookRepository()
    if (mode === '1') recordBlocked(repo)
    const code = repo.commit('change', true)
    repo.write('docs/guide.md', '# Guide, revised\n')
    const docs = repo.commit('docs')
    for (const tip of [code, docs]) {
      expect(decide(repo, tip, repo.base).cloud_ci).toBe('false')
      const result = push(repo, tip, { FORMY_CLOUD_CI: mode })
      expect(result.status, result.stdout).toBe(1)
      expect(result.stdout).toContain('deploy-prod.yml would skip cloud CI for this push')
      expect(result.stdout).toContain('no preflight pass stamp')
    }
    stamp(repo, code)
    for (const tip of [code, docs]) {
      const result = push(repo, tip, { FORMY_CLOUD_CI: mode })
      expect(result.status, result.stdout).toBe(0)
      expect(result.stdout).toContain('already passed preflight on this machine')
    }
  }, SPAWN_HEAVY)

  it('lets FORMY_CLOUD_CI=user through once code follows a trailer, as deploy-prod then runs cloud CI', () => {
    const repo = hookRepository()
    repo.commit('change', true)
    repo.write('api/app.php', '<?php // changed again\n')
    const tip = repo.commit('more')
    expect(decide(repo, tip, repo.base).cloud_ci).toBe('true')
    const result = push(repo, tip, { FORMY_CLOUD_CI: 'user' })
    expect(result.status, result.stdout).toBe(0)
    expect(result.stdout).toContain('will run the whole CI suite on GitHub Actions')
  }, SPAWN_HEAVY)

  describe('on a machine whose releases are orchestrated', () => {
    it.each<[string, (repo: Repository) => string, Record<string, string>]>([
      ['an attested commit with a pass stamp', (repo) => {
        repo.write('api/app.php', '<?php // changed\n')
        const tip = repo.commit('change', true)
        stamp(repo, tip)
        return tip
      }, {}],
      ['a documentation-only push', (repo) => {
        repo.write('docs/guide.md', '# Guide, revised\n')
        return repo.commit('docs')
      }, {}],
      ['FORMY_CLOUD_CI=user', (repo) => {
        repo.write('api/app.php', '<?php // changed\n')
        return repo.commit('change')
      }, { FORMY_CLOUD_CI: 'user' }],
      ['FORMY_CLOUD_CI=release', (repo) => {
        repo.write('api/app.php', '<?php // changed\n')
        return repo.commit('change')
      }, { FORMY_CLOUD_CI: 'release' }],
    ])('blocks %s to main without the release orchestrator\'s GO for its tree, and lets it through with one', (_, tipOf, extra) => {
      const repo = repository({
        'scripts/preflight.sh': preflight,
        'scripts/hooks/pre-push': read('scripts/hooks/pre-push'),
      })
      const tip = tipOf(repo)
      const release = releasePolicy()
      const blocked = push(repo, tip, { ...extra, ...release.env })
      expect(blocked.status, blocked.stdout).toBe(1)
      expect(blocked.stdout).toContain('BLOCKED: not pushing')
      expect(blocked.stdout).toContain('no GO from the release orchestrator is live')
      expect(blocked.stdout).toContain('Message the release orchestrator (session fixture-orchestrator)')
      expect(blocked.stdout).toContain('origin/main..<your SHA>')
      release.go(repo.git('rev-parse', `${repo.base}^{tree}`))
      const another = push(repo, tip, { ...extra, ...release.env })
      expect(another.status, another.stdout).toBe(1)
      expect(another.stdout).toContain('GO names tree')
      release.go(repo.git('rev-parse', `${tip}^{tree}`))
      const approved = push(repo, tip, { ...extra, ...release.env })
      expect(approved.status, approved.stdout).toBe(0)
    }, SPAWN_HEAVY)

    it('lets the release driver send an approved release to cloud CI with FORMY_CLOUD_CI=release, never past a trailer this machine never verified', () => {
      const repo = hookRepository()
      const release = releasePolicy()
      const tip = repo.commit('change')
      release.go(repo.git('rev-parse', `${tip}^{tree}`))
      const sent = push(repo, tip, { ...release.env, FORMY_CLOUD_CI: 'release' })
      expect(sent.status, sent.stdout).toBe(0)
      expect(sent.stdout).toContain('FORMY_CLOUD_CI=release: the release orchestrator sent this release to cloud CI')
      expect(sent.stdout).toContain('will run the whole CI suite on GitHub Actions')
      // Same tree, so the GO still names it, but a trailer deploy-prod would
      // trust: cloud CI would never run.
      const forged = repo.commit('forged', true)
      expect(decide(repo, forged, repo.base).cloud_ci).toBe('false')
      const refused = push(repo, forged, { ...release.env, FORMY_CLOUD_CI: 'release' })
      expect(refused.status, refused.stdout).toBe(1)
      expect(refused.stdout).toContain('deploy-prod.yml would skip cloud CI for this push')
      expect(refused.stdout).toContain('no preflight pass stamp')
    }, SPAWN_HEAVY)

    it('leaves pushes to other branches alone, and never deletes main', () => {
      const repo = hookRepository()
      const release = releasePolicy()
      const feature = push(repo, repo.commit('change'), release.env, 'refs/heads/feature')
      expect(feature.status, feature.stdout).toBe(0)
      const deletion = push(repo, '0'.repeat(40), release.env)
      expect(deletion.status, deletion.stdout).toBe(1)
      expect(deletion.stdout).toContain('main is never deleted from this machine')
      // Without a policy the hook leaves a deletion to the rest of the
      // paved path, as it always did.
      expect(push(repo, '0'.repeat(40)).status).toBe(0)
    })

    it('does not take a GO that has lapsed or claims more than a day', () => {
      const repo = hookRepository()
      const tip = repo.commit('change', true)
      stamp(repo, tip)
      const release = releasePolicy()
      const tree = repo.git('rev-parse', `${tip}^{tree}`)
      const now = Math.floor(Date.now() / 1000)
      for (const expires of [now - 1, now + 13 * 3600]) {
        release.go(tree, expires)
        expect(push(repo, tip, release.env).status).toBe(1)
      }
    })

    // The auto-fix commits a PATCHES.md seam on HEAD and pushes again past
    // this hook: on a push to main that would ship a tree no GO named.
    it('refuses the PATCHES.md auto-fix on a push to main, and leaves it as it was without a policy', () => {
      const repo = repository({
        'scripts/preflight.sh': preflight,
        'scripts/hooks/pre-push': read('scripts/hooks/pre-push'),
        'scripts/check-patches.sh': '#!/usr/bin/env bash\nprintf \'check-patches: FAIL\\n  - api/upstream.php\\n\'\nexit 1\n',
        'scripts/allowlist-patch.sh': '#!/usr/bin/env bash\nexit 0\n',
        'scripts/auto-allowlist-patches.sh': 'touch auto-allowlist-ran\n',
      })
      for (const script of ['scripts/check-patches.sh', 'scripts/allowlist-patch.sh']) chmodSync(join(repo.dir, script), 0o755)
      repo.write('api/app.php', '<?php // changed\n')
      const tip = repo.commit('change')
      const release = releasePolicy()
      release.go(repo.git('rev-parse', `${tip}^{tree}`))
      // FORMY_CLOUD_CI=user gets an unattested push past the main gate to the patches guard.
      const refused = push(repo, tip, { ...release.env, FORMY_CLOUD_CI: 'user' })
      expect(refused.status, refused.stdout).toBe(1)
      expect(refused.stdout).toContain('not auto-allowlisting a push to main')
      expect(refused.stdout).toContain('hand the new SHA to the')
      expect(existsSync(join(repo.dir, 'auto-allowlist-ran'))).toBe(false)
      expect(repo.git('rev-parse', 'HEAD')).toBe(tip)
      const unmanaged = push(repo, tip, { FORMY_CLOUD_CI: 'user' })
      expect(unmanaged.status, unmanaged.stdout).toBe(0)
      expect(existsSync(join(repo.dir, 'auto-allowlist-ran'))).toBe(true)
    })
  })
})

describe('scripts/preflight.sh --push ships through a moving main', () => {
  // A clone of a bare origin with the real pre-push hook installed. The
  // patches allowlist is stubbed out, and FORMY_PREFLIGHT_HOME keeps run logs
  // and the lock out of the developer's cache.
  function shipping(env: Record<string, string> = {}) {
    const origin = temporaryDirectory()
    execFileSync('git', ['init', '-q', '--bare', '-b', 'main', origin], { env: fixtureEnv() })
    const repo = repository({
      'scripts/preflight.sh': preflight,
      'scripts/hooks/pre-push': read('scripts/hooks/pre-push'),
      'scripts/auto-allowlist-patches.sh': 'exit 0\n',
    })
    chmodSync(join(repo.dir, 'scripts/hooks/pre-push'), 0o755)
    repo.git('remote', 'set-url', 'origin', origin)
    repo.git('push', '-q', 'origin', 'main')
    for (const [key, value] of [
      ['core.hooksPath', 'scripts/hooks'], ['user.name', 'Preflight fixture'],
      ['user.email', 'preflight-fixture@example.test'], ['commit.gpgsign', 'false'],
    ]) repo.git('config', key, value)
    const home = temporaryDirectory()
    const run = (...args: string[]) => {
      const result = spawnSync('bash', ['scripts/preflight.sh', ...args], {
        cwd: repo.dir, encoding: 'utf8', env: fixtureEnv({ FORMY_PREFLIGHT_HOME: home, ...env }),
      })
      return { ...result, output: `${result.stdout}${result.stderr}` }
    }
    const remoteMain = () => repo.git('ls-remote', 'origin', 'refs/heads/main').split('\t')[0]
    // Another agent's push, which this worktree has not fetched.
    const landOnMain = (path: string, content: string) => {
      repo.git('checkout', '-q', '--detach', remoteMain())
      repo.write(path, content)
      const sha = repo.commit(`elsewhere: ${path}`)
      repo.git('push', '-q', 'origin', `${sha}:refs/heads/main`)
      repo.git('checkout', '-q', 'main')
      return sha
    }
    return { repo, run, remoteMain, landOnMain, home }
  }

  it('rebases onto a moved main and ships for cloud CI while Chromium is recorded as unable to launch', () => {
    const { repo, run, remoteMain, landOnMain } = shipping()
    const other = landOnMain('api/other.php', '<?php // another agent\n')
    repo.write('api/app.php', '<?php // this agent\n')
    repo.commit('change')
    recordBlocked(repo)
    const result = run('--push')
    expect(result.status, result.output).toBe(0)
    expect(result.output).toContain('rebasing HEAD onto it')
    expect(result.output).toContain('falling back to cloud CI')
    expect(result.output).toContain('[formy/pre-push] FORMY_CLOUD_CI=1: this machine cannot run the suite: Chromium cannot launch (fixture)')
    expect(remoteMain()).toBe(repo.git('rev-parse', 'HEAD'))
    expect(repo.git('rev-parse', 'HEAD^')).toBe(other)
    expect(repo.git('log', '-1', '--format=%(trailers:key=Formy-Preflight,valueonly)')).toBe('')
  }, SPAWN_HEAVY)

  it('drops a trailer this machine never verified before shipping for cloud CI', () => {
    const { repo, run, remoteMain } = shipping()
    repo.write('api/app.php', '<?php // this agent\n')
    repo.commit('change', true)
    recordBlocked(repo)
    const result = run('--push')
    expect(result.status, result.output).toBe(0)
    expect(result.output).toContain("removed HEAD's unverified Formy-Preflight trailer")
    expect(remoteMain()).toBe(repo.git('rev-parse', 'HEAD'))
    expect(repo.git('log', '-1', '--format=%(trailers:key=Formy-Preflight,valueonly)')).toBe('')
    expect(repo.git('log', '-1', '--format=%s')).toBe('change')
    expect(decide(repo, remoteMain(), repo.base).cloud_ci).toBe('true')
  }, SPAWN_HEAVY)

  it('stops on a conflict with the moved main, pushing nothing and leaving no rebase behind', () => {
    const { repo, run, remoteMain, landOnMain } = shipping()
    const other = landOnMain('api/app.php', '<?php // another agent\n')
    repo.write('api/app.php', '<?php // this agent\n')
    const mine = repo.commit('change')
    const result = run('--push')
    expect(result.status).toBe(1)
    expect(result.output).toContain('does not rebase cleanly onto origin/main')
    expect(remoteMain()).toBe(other)
    expect(repo.git('rev-parse', 'HEAD')).toBe(mine)
    expect(existsSync(join(repo.dir, '.git/rebase-merge'))).toBe(false)
  }, SPAWN_HEAVY)

  it('will not rebase over uncommitted changes', () => {
    const { repo, run, landOnMain } = shipping()
    landOnMain('api/other.php', '<?php // another agent\n')
    repo.write('api/app.php', '<?php // this agent\n')
    repo.commit('change')
    repo.write('api/app.php', '<?php // not committed\n')
    const result = run('--push')
    expect(result.status).toBe(1)
    expect(result.output).toContain('uncommitted changes keep this worktree from being rebased')
  }, SPAWN_HEAVY)

  it('reports only a current record through --env-blocked', () => {
    const { repo, run } = shipping()
    expect(run('--env-blocked').status).toBe(1)
    recordBlocked(repo)
    const current = run('--env-blocked')
    expect(current.status, current.output).toBe(0)
    expect(current.stdout).toContain('this machine cannot run the suite: Chromium cannot launch (fixture)')
    recordBlocked(repo, { boot: 'an-earlier-boot' })
    expect(run('--env-blocked').status).toBe(1)
  }, SPAWN_HEAVY)

  describe('on a machine whose releases are orchestrated', () => {
    const stampTree = (repo: Repository, tree: string) => {
      const stamps = join(repo.dir, '.git/formy-preflight/stamps')
      mkdirSync(stamps, { recursive: true })
      writeFileSync(join(stamps, tree), `result=pass\nscope=full\ntree=${tree}\nfinished_at=2026-01-01T00:00:00Z\n`)
    }

    it('says so through --policy, and approves only the GO\'s tree through --approved', () => {
      const unmanaged = shipping()
      expect(unmanaged.run('--policy').status).toBe(1)
      expect(unmanaged.run('--approved', 'HEAD').status).toBe(0)

      const release = releasePolicy({ heavy_dir: '~/.cache/formy-heavy' })
      const { repo, run } = shipping(release.env)
      const policy = run('--policy')
      expect(policy.status, policy.output).toBe(0)
      expect(policy.stdout).toContain('releases from this machine are orchestrated')
      expect(policy.stdout).toContain('Message the release orchestrator (session fixture-orchestrator)')
      expect(policy.stdout).toContain(`heavy jobs: ${userInfo().homedir}/.cache/formy-heavy/heavy-run.sh`)
      expect(policy.stdout).toContain('no GO from the release orchestrator is live')
      expect(run('--approved', 'HEAD').status).toBe(1)
      release.go(repo.git('rev-parse', 'HEAD^{tree}'))
      expect(run('--approved', 'HEAD').status).toBe(0)
      expect(run('--policy').stdout).toContain('GO is live for tree')
    }, SPAWN_HEAVY)

    it('refuses --push without a live GO before it rebases, commits or runs anything', () => {
      const release = releasePolicy()
      const { repo, run, remoteMain, landOnMain, home } = shipping(release.env)
      const other = landOnMain('api/other.php', '<?php // another agent\n')
      repo.write('api/app.php', '<?php // this agent\n')
      const mine = repo.commit('change')
      const result = run('--push')
      expect(result.status).toBe(1)
      expect(result.output).toContain('no GO from the release orchestrator is live, so nothing was pushed')
      expect(result.output).toContain('Commit your work on your branch')
      expect(result.output).not.toContain('rebasing')
      expect(repo.git('rev-parse', 'HEAD')).toBe(mine)
      expect(remoteMain()).toBe(other)
      expect(existsSync(join(home, 'runs'))).toBe(false)
    }, SPAWN_HEAVY)

    it('refuses --push for a tree other than the GO\'s', () => {
      const release = releasePolicy()
      const { repo, run, remoteMain } = shipping(release.env)
      repo.write('api/app.php', '<?php // this agent\n')
      repo.commit('change')
      release.go(repo.git('rev-parse', `${repo.base}^{tree}`))
      const result = run('--push')
      expect(result.status).toBe(1)
      expect(result.output).toContain('GO names tree')
      expect(result.output).toContain("not HEAD's tree")
      expect(remoteMain()).toBe(repo.base)
    }, SPAWN_HEAVY)

    it('refuses before verifying when main moved after the GO, as the rebased tree is another', () => {
      const release = releasePolicy()
      const { repo, run, remoteMain, landOnMain } = shipping(release.env)
      repo.write('api/app.php', '<?php // this agent\n')
      repo.commit('change')
      const approved = repo.git('rev-parse', 'HEAD^{tree}')
      stampTree(repo, approved)
      release.go(approved)
      const other = landOnMain('api/other.php', '<?php // another agent\n')
      const result = run('--push')
      expect(result.status).toBe(1)
      expect(result.output).toContain('rebasing HEAD onto it')
      expect(result.output).toContain('the tree to push is now')
      expect(result.output).toContain('needs a new verify and a new GO')
      expect(result.output).not.toContain('verifying')
      expect(remoteMain()).toBe(other)
      expect(existsSync(release.goFile)).toBe(true)
    }, SPAWN_HEAVY)

    it('ships the approved tree it holds a stamp for, through the pre-push hook, and uses the GO up', () => {
      const release = releasePolicy()
      const { repo, run, remoteMain } = shipping(release.env)
      repo.write('api/app.php', '<?php // this agent\n')
      repo.commit('change')
      const approved = repo.git('rev-parse', 'HEAD^{tree}')
      stampTree(repo, approved)
      release.go(approved)
      const result = run('--push')
      expect(result.status, result.output).toBe(0)
      expect(result.output).toContain('already passed preflight')
      expect(result.output).toContain('pushed: origin/main is')
      expect(remoteMain()).toBe(repo.git('rev-parse', 'HEAD'))
      expect(repo.git('log', '-1', '--format=%(trailers:key=Formy-Preflight,valueonly)')).toBe(approved)
      expect(existsSync(release.goFile)).toBe(false)
    }, SPAWN_HEAVY)

    it('refuses to start the suite outside heavy-run.sh\'s slot, naming the line that queues it', () => {
      const heavy = temporaryDirectory()
      const release = releasePolicy({ heavy_dir: heavy })
      const { repo, run, home } = shipping(release.env)
      repo.write('api/app.php', '<?php // this agent\n')
      repo.commit('change')
      const result = run('--fail-fast')
      expect(result.status).toBe(1)
      expect(result.output).toContain(`${heavy}/heavy-run.sh "<team: what>" -- scripts/preflight.sh --fail-fast`)
      expect(result.output).not.toContain('verifying')
      expect(existsSync(join(home, 'lock'))).toBe(false)
    }, SPAWN_HEAVY)
  })
})

// HOME is the command's to set, so the release policy is found from the user
// database instead: HOME=... can neither hide this machine's policy from
// preflight and the pre-push hook nor swap in another. A policy that cannot be
// read still stands.
describe('scripts/preflight.sh finds the release policy in the account\'s own home', () => {
  const definition = (name: string) => {
    const body = preflight.match(new RegExp(`^${name}\\(\\) \\{\\n[\\s\\S]*?\\n\\}$`, 'm'))?.[0]
    expect(body, `${name} in scripts/preflight.sh`).toBeDefined()
    return body!
  }
  const accountHome = userInfo().homedir
  // A HOME holding an orchestrated policy of its own, which must never be read.
  const overriddenHome = () => {
    const home = temporaryDirectory()
    mkdirSync(join(home, '.config/formy'), { recursive: true })
    writeFileSync(join(home, '.config/formy/release-policy'), 'mode=orchestrated\nhandoff=from-the-HOME-override\n')
    return home
  }

  it('reads the account\'s home from the user database, whatever HOME says', () => {
    const home = execFileSync('bash', ['-c', `${definition('account_home')}\naccount_home`], {
      encoding: 'utf8', env: { ...process.env, HOME: '/nonexistent/home' },
    }).trim()
    expect(home).toBe(accountHome)
  })

  it('--policy names the policy in the account\'s home, not the one under HOME', () => {
    const home = overriddenHome()
    const repo = repository({ 'scripts/preflight.sh': preflight })
    const result = spawnSync('bash', ['scripts/preflight.sh', '--policy'], {
      cwd: repo.dir, encoding: 'utf8', env: fixtureEnv({ HOME: home, FORMY_RELEASE_POLICY_FILE: '' }),
    })
    const output = `${result.stdout}${result.stderr}`
    expect(output).toContain(`${accountHome}/.config/formy/release-policy`)
    expect(output).not.toContain(home)
    expect(output).not.toContain('from-the-HOME-override')
  })

  it('the pre-push hook reads the same policy under a HOME= push', () => {
    const home = overriddenHome()
    const repo = repository({
      'scripts/preflight.sh': preflight,
      'scripts/hooks/pre-push': read('scripts/hooks/pre-push'),
    })
    repo.write('docs/guide.md', '# Guide, revised\n')
    const docs = repo.commit('docs')
    const result = spawnSync('bash', ['scripts/hooks/pre-push', 'origin', repo.dir], {
      cwd: repo.dir, encoding: 'utf8', input: `refs/heads/work ${docs} refs/heads/main ${repo.base}\n`,
      env: fixtureEnv({ HOME: home, FORMY_RELEASE_POLICY_FILE: '' }),
    })
    expect(`${result.stdout}${result.stderr}`).not.toContain('from-the-HOME-override')
  })

  it('keeps the guard on when the policy cannot be read, or its directory cannot be searched', () => {
    if (process.getuid?.() === 0) return // root reads through both
    const release = releasePolicy()
    const repo = repository({ 'scripts/preflight.sh': preflight })
    const policy = () => spawnSync('bash', ['scripts/preflight.sh', '--policy'], {
      cwd: repo.dir, encoding: 'utf8', env: fixtureEnv(release.env),
    })
    try {
      chmodSync(release.policy, 0o000)
      const unreadable = policy()
      expect(unreadable.status, `${unreadable.stdout}${unreadable.stderr}`).toBe(0)
      expect(unreadable.stdout).toContain('releases from this machine are orchestrated')
      chmodSync(release.policy, 0o600)
      chmodSync(release.dir, 0o000)
      const hidden = policy()
      expect(hidden.status, `${hidden.stdout}${hidden.stderr}`).toBe(0)
      expect(hidden.stdout).toContain('releases from this machine are orchestrated')
    } finally {
      chmodSync(release.dir, 0o755)
      chmodSync(release.policy, 0o600)
    }
  })
})

// On an orchestrated machine a run beyond guardrails waits for the heavy slot,
// the Mac-wide lock and the host, in that order, and is refused without the
// first. The slot is judged from the process tree: heavy-run.sh's process
// must be an ancestor of the run.
describe('scripts/preflight.sh runs heavy jobs only in the heavy slot of an orchestrated machine', () => {
  const definition = (name: string) => {
    const body = preflight.match(new RegExp(`^${name}\\(\\) \\{\\n[\\s\\S]*?\\n\\}$`, 'm'))?.[0]
    expect(body, `${name} in scripts/preflight.sh`).toBeDefined()
    return body!
  }

  // Runs require_heavy_slot for `jobs` under `policy` (null: no policy file).
  // `owner` names the heavy slot's holder: 'parent' (the shell that starts
  // the run), 'stranger' (a process beside it), or none.
  const slot = (jobs: string, policy: Record<string, string> | null, owner: 'parent' | 'stranger' | null = null, setup = '') => {
    const home = temporaryDirectory()
    const heavy = join(home, 'heavy')
    mkdirSync(join(heavy, 'lock'), { recursive: true })
    const policyFile = join(home, 'release-policy')
    if (policy) {
      writeFileSync(policyFile, Object.entries({ mode: 'orchestrated', heavy_dir: heavy, ...policy })
        .map(([key, value]) => `${key}=${value}\n`).join(''))
    }
    const inner = [
      'set -uo pipefail',
      'say() { echo "said: $*"; }',
      'die() { echo "refused: $*" >&2; exit 1; }',
      definition('policy_value'),
      definition('policy_path'),
      definition('policy_number'),
      definition('policy_unreadable'),
      definition('orchestrated'),
      definition('runs_under'),
      definition('host_not_ready'),
      definition('refuse_run'),
      definition('require_heavy_slot'),
      `RELEASE_POLICY='${policyFile}'`,
      `PREFLIGHT_HOME='${home}'`,
      `RUN_DIR='${join(home, 'run')}'`,
      'mkdir -p "$RUN_DIR"',
      `selected_jobs=' ${jobs}'`,
      `PREFLIGHT_ARGS=' --only ${jobs.replace(/ /g, ',')}'`,
      'HEAVY_SLOT_HELD=0',
      setup,
      'require_heavy_slot && echo "slot held"',
    ].join('\n')
    const outer = [
      owner === 'parent' ? `echo "pid=$$" > '${heavy}/lock/owner'` : '',
      owner === 'stranger' ? `sleep 30 & stranger=$!; echo "pid=$stranger" > '${heavy}/lock/owner'` : '',
      'bash -c "$0"; rc=$?',
      owner === 'stranger' ? 'kill "$stranger" 2>/dev/null' : '',
      'exit $rc',
    ].join('\n')
    const result = spawnSync('bash', ['-c', outer, inner], { encoding: 'utf8' })
    return { ...result, output: `${result.stdout}${result.stderr}`, runDir: join(home, 'run') }
  }

  it('changes nothing without a release policy', () => {
    expect(slot('backend', null).stdout).toContain('slot held')
  })

  it('needs no slot for guardrails alone', () => {
    expect(slot('guardrails', {}).stdout).toContain('slot held')
  })

  it.each<[string, 'stranger' | null]>([['no holder', null], ['a holder that is not an ancestor', 'stranger']])(
    'refuses a run beyond guardrails with %s, leaving no run directory', (_, owner) => {
      const result = slot('backend migrations', {}, owner)
      expect(result.status).toBe(1)
      expect(result.output).toContain('heavy-run.sh "<team: what>" -- scripts/preflight.sh --only backend,migrations')
      expect(result.output).not.toContain('slot held')
      expect(existsSync(result.runDir)).toBe(false)
    })

  it('runs under the holder of the slot', () => {
    expect(slot('backend', {}, 'parent').stdout).toContain('slot held')
  })

  it('refuses a heavy run when the policy cannot be read, as its slot and gates are then unknown', () => {
    if (process.getuid?.() === 0) return // root reads it regardless
    const result = slot('backend', {}, 'parent', 'chmod 000 "$RELEASE_POLICY"')
    expect(result.status, result.output).toBe(1)
    expect(result.output).toContain('cannot be read, so no heavy job starts here')
    expect(slot('guardrails', {}, null, 'chmod 000 "$RELEASE_POLICY"').stdout).toContain('slot held')
  })

  it('then waits for the Mac-wide lock to be the bridge\'s, and gives up when it never is', () => {
    const lock = temporaryDirectory()
    mkdirSync(join(lock, 'mac'))
    const held = slot('backend', { mac_lock: join(lock, 'mac') }, 'parent', `echo "bridge_pid=$$" > '${join(lock, 'mac/owner')}'`)
    expect(held.stdout).toContain('slot held')
    const other = slot('backend', { mac_lock: join(lock, 'mac'), mac_lock_wait_min: '0' }, 'parent', `echo "session=another" > '${join(lock, 'mac/owner')}'`)
    expect(other.status).toBe(1)
    expect(other.output).toContain('did not come to the Formy bridge')
    expect(other.output).toContain('held by: session=another')
  })

  it.each<[string, Record<string, string>, string, string]>([
    ['too little disk', { min_free_gb: '99999999' }, '', 'GB needed'],
    ['too little disk under a preflight home not made yet', { min_free_gb: '99999999' }, 'PREFLIGHT_HOME="$PREFLIGHT_HOME/not/made/yet"', 'GB needed'],
    ['a health file that is not ok', { health_file: '$H/health' }, 'echo "12:00 state=critical free_mem=9%" > "$H/health"', 'says state=critical'],
    ['a health file that is missing', { health_file: '$H/missing' }, '', 'is missing or cannot be read'],
    ['a health file with no state', { health_file: '$H/health' }, 'echo "12:00 free_mem=46%" > "$H/health"', 'says state=(none)'],
    ['a critical marker', { critical_file: '$H/critical' }, 'touch "$H/critical"', 'critical exists'],
  ])('and for the host: refuses on %s', (_, fields, setup, message) => {
    const host = temporaryDirectory()
    const policy = Object.fromEntries(Object.entries({ ...fields, host_wait_min: '0' }).map(([key, value]) => [key, value.replace('$H', host)]))
    const result = slot('backend', policy, 'parent', setup.replace(/\$H/g, host))
    expect(result.status, result.output).toBe(1)
    expect(result.output).toContain('not ready for a heavy job')
    expect(result.output).toContain(message)
  })

  it('and starts on a host that says ok, with the disk it needs', () => {
    const host = temporaryDirectory()
    writeFileSync(join(host, 'health'), '12:00 state=ok free_mem=46%\n')
    const result = slot('backend', { health_file: join(host, 'health'), min_free_gb: '1', critical_file: join(host, 'critical'), host_wait_min: '0' }, 'parent')
    expect(result.stdout, result.output).toContain('slot held')
  })
})

type Step = { name: string, text: string, run: string, single: boolean }

function jobSteps(job: string): Step[] {
  const steps = job.split('\n    steps:\n')[1]
  if (!steps) throw new Error('job has no steps')
  return steps.split(/^ {6}- /m).slice(1).map((chunk) => {
    const text = `        ${chunk}`
    const name = text.match(/^ {8}name: (.+)$/m)?.[1] ?? text.match(/^ {8}uses: ([^@\s]+)/m)?.[1] ?? ''
    const single = text.match(/^ {8}run: (?![|>])(.+)$/m)?.[1]
    const block = text.match(/^ {8}run: [|>]\n((?: {10}.*\n|\n)+)/m)?.[1]?.replace(/^ {10}/gm, '')
    return { name, text, run: single ?? block ?? '', single: single !== undefined }
  })
}

function stepEnv(step: Step) {
  const block = step.text.match(/^ {8}env:\n((?: {10}.+\n)+)/m)?.[1] ?? ''
  return Object.fromEntries([...block.matchAll(/^ {10}([A-Z][A-Z0-9_]*): (.*)$/gm)]
    .map(([, key, value]) => [key, value.replace(/^"(.*)"$/, '$1')]))
}

describe('scripts/preflight.sh runs every check formy-ci.yml runs', () => {
  // Steps preflight.sh reads out of formy-ci.yml at run time, by the same
  // rules it applies. Anything these rules do not pick up has to be listed
  // in `covered` below.
  const readAtRunTime: Record<string, (step: Step) => boolean> = {
    'guardrails': step => step.single,
    'frontend-checks': step => step.single && !/^(npm ci|npx playwright install)( |$)/.test(step.run),
    'migrations': step => step.run.includes('php -d memory_limit=-1 ../scripts/test-mcp-oauth-postgres.php'),
    'mcp-harness': step => step.single && step.run.startsWith('node --test '),
  }

  // `setup`: checkout, toolchains, dependencies and CI plumbing that
  // preflight's own clean checkout and install replace. Otherwise the step
  // is copied into preflight.sh: `ci` pins the command in formy-ci.yml and
  // `local` its counterpart in preflight.sh, so changing either end fails
  // here until the other is changed to match.
  type Copied = { ci: string[], local: string[] }
  const setup = 'setup' as const
  // Every job's checkout: the first attempt, the step that clears it when it
  // fails, and the retry (ci-setup-steps.test.ts).
  const checkout = { 'Checkout': setup, 'Clear the failed checkout': setup, 'Checkout (retry)': setup }
  const covered: Record<string, Record<string, typeof setup | Copied>> = {
    'guardrails': {
      ...checkout,
      'Set up Node': setup,
      'Add upstream remote and fetch main': { ci: ['git fetch upstream main --no-tags'], local: ['git fetch --quiet upstream main --no-tags'] },
      'Shell scripts parse (each under its own shebang)': {
        ci: ['for f in docker/* scripts/*.sh; do', '"$checker" -n "$f"', 'test "$found" -gt 0'],
        local: ['for f in docker/* scripts/*.sh; do', '"$checker" -n "$f"', 'test "$found" -gt 0'],
      },
    },
    'backend': {
      ...checkout,
      'Setup PHP': setup,
      'Composer install': setup,
      'Prepare environment': setup,
      'Directory permissions': setup,
      'Set up Node': setup,
      'Build evidence verifier': {
        ci: ['npm ci', 'npm run build'],
        local: [
          'cd "$CHECKOUT/services/evidence-plane" || return 1\n  step backend "npm ci (evidence plane)" 900 run_clean npm ci',
          'step backend "build evidence verifier" 300 run_clean npm run build',
        ],
      },
      // CI runs a share of the suite per runner; preflight runs all of it at once.
      'Choose this shard\'s tests': setup,
      'Run API tests': {
        ci: ['php -d memory_limit=-1 ./vendor/bin/pest --parallel --passthru-php="-d memory_limit=-1"', '--configuration=phpunit.shard.xml'],
        local: ['php -d memory_limit=-1 ./vendor/bin/pest --parallel "--passthru-php=-d memory_limit=-1"'],
      },
    },
    'evidence-plane': {
      ...checkout,
      'Set up Node': setup,
      'Install and test evidence service': {
        ci: ['npm ci', 'npm run format:check', 'npm run typecheck', 'npm test', 'npm run vectors:check', 'npm run build'],
        local: [
          'cd "$CHECKOUT/services/evidence-plane" || return 1\n  step evidence-plane "npm ci" 900 run_clean npm ci',
          'run_clean npm run format:check',
          'run_clean npm run typecheck',
          'run_clean npm test',
          'run_clean npm run vectors:check',
          'step evidence-plane "build" 300 run_clean npm run build',
        ],
      },
      'Set up Terraform': setup,
      'Terraform fmt': {
        ci: ['terraform fmt -check -recursive infra/evidence-plane'],
        local: ['run_clean terraform fmt -check -recursive infra/evidence-plane'],
      },
      'Validate production plane': { ci: ['terraform init -backend=false && terraform validate'], local: ['plane_validate envs/production ||'] },
      'Validate staging plane': { ci: ['terraform init -backend=false && terraform validate'], local: ['plane_validate envs/staging ||'] },
      'Validate bootstrap': { ci: ['terraform init -backend=false && terraform validate'], local: ['plane_validate bootstrap ||'] },
      'Validate organization guardrails': { ci: ['terraform init -backend=false && terraform validate'], local: ['plane_validate org ||'] },
    },
    'mcp-harness': {
      ...checkout,
      'Setup Node': setup,
      'Resolve owned harness worktree path': setup,
      'Create owned harness worktree': {
        ci: ['git worktree add --detach "$MCP_HARNESS_WORKTREE" HEAD'],
        local: ['git -C "$CHECKOUT" worktree add --detach "$HARNESS" HEAD'],
      },
      'Restore locked MCP harness dependencies': {
        ci: ['npm ci --ignore-scripts --no-audit --no-fund --prefix scripts/mcp-consumer'],
        local: ['cd "$HARNESS" &&\n    step mcp-harness "npm ci (harness scripts/mcp-consumer)" 600 \\\n      run_clean npm ci --ignore-scripts --no-audit --no-fund --prefix scripts/mcp-consumer'],
      },
      'Restore locked client dependencies': {
        ci: ['npm ci --ignore-scripts --no-audit --no-fund'],
        local: ['cd "$HARNESS/client" &&\n    step mcp-harness "npm ci (harness client)" 1800 run_clean npm ci --ignore-scripts --no-audit --no-fund'],
      },
      'Remove owned harness worktree': { ci: ['git worktree remove "$MCP_HARNESS_WORKTREE"'], local: ['worktree remove --force "$HARNESS"'] },
    },
    'mcp-ingress': {
      ...checkout,
      'Set up Terraform': setup,
      'Validate API routing without credentials or state access': {
        ci: [
          'terraform fmt -check infra/terraform/alb.tf',
          'terraform -chdir=infra/terraform init -backend=false -input=false -lockfile=readonly',
          'terraform -chdir=infra/terraform validate',
        ],
        local: [
          'terraform fmt -check infra/terraform/alb.tf',
          'terraform -chdir=infra/terraform init \\\n    -backend=false -input=false -lockfile=readonly',
          'terraform -chdir=infra/terraform validate',
        ],
      },
      // CI pulls the images from whichever registry serves them; a local run
      // uses the ones this machine has, or Docker's default pull.
      'Pull the ingress test images': setup,
      'Exercise production MCP ingress against isolated PHP-FPM': { ci: ['python3 scripts/test-mcp-ingress.py'], local: ['python3 scripts/test-mcp-ingress.py'] },
    },
    'migrations': {
      ...checkout,
      'Setup PHP': setup,
      'Composer install': setup,
      'Prepare environment': setup,
      'Directory permissions': setup,
      // Preflight starts its own Postgres on a free port (start_postgres).
      'Start Postgres for the schema checks': setup,
      'Pull the Postgres image for the isolated suites': setup,
      'Setup Node for MCP partition metadata': setup,
      'Generate application key': { ci: ['php artisan key:generate --force --no-interaction'], local: ['php artisan key:generate --force --no-interaction'] },
      'Run migrations': { ci: ['php -d memory_limit=-1 artisan migrate --force --no-interaction'], local: ['php -d memory_limit=-1 artisan migrate --force --no-interaction'] },
      'Assert no migrations left pending': {
        ci: ['status="$(php artisan migrate:status)"', 'grep -cE \'Pending[[:space:]]*$\'', 'if [ "$pending" -ne 0 ]; then'],
        local: ['status="$(php artisan migrate:status)"', 'grep -cE "Pending[[:space:]]*$"', 'if [ "$pending" -ne 0 ]; then'],
      },
      'Smoke-test email startup and reporting on Postgres': {
        ci: ['php -d memory_limit=-1 vendor/bin/phpunit --no-configuration --bootstrap vendor/autoload.php --fail-on-warning --fail-on-risky tests/Postgres/EmailStartupTest.php'],
        local: ['php -d memory_limit=-1 vendor/bin/phpunit --no-configuration --bootstrap vendor/autoload.php \\\n          --fail-on-warning --fail-on-risky tests/Postgres/EmailStartupTest.php'],
      },
      'AI usage log cannot abort a caller transaction (Postgres)': {
        ci: ['php -d memory_limit=-1 vendor/bin/phpunit --no-configuration --bootstrap vendor/autoload.php --fail-on-warning --fail-on-risky tests/Postgres/AiUsageTransactionIsolationTest.php'],
        local: ['php -d memory_limit=-1 vendor/bin/phpunit --no-configuration --bootstrap vendor/autoload.php \\\n          --fail-on-warning --fail-on-risky tests/Postgres/AiUsageTransactionIsolationTest.php'],
      },
      'Enterprise statistics triggers and rollback (Postgres)': {
        ci: ['php -d memory_limit=-1 vendor/bin/phpunit --no-configuration --bootstrap vendor/autoload.php --fail-on-warning --fail-on-risky tests/Postgres/EnterpriseStatisticsTriggersTest.php'],
        local: ['php -d memory_limit=-1 vendor/bin/phpunit --no-configuration --bootstrap vendor/autoload.php \\\n          --fail-on-warning --fail-on-risky tests/Postgres/EnterpriseStatisticsTriggersTest.php'],
      },
      'Email runtime (Postgres)': { ci: ['bash ../scripts/test-email-postgres.sh'], local: ['bash ../scripts/test-email-postgres.sh'] },
      'Verify complete MCP PostgreSQL partitions': { ci: ['node ../scripts/check-mcp-postgres-partitions.mjs'], local: ['node ../scripts/check-mcp-postgres-partitions.mjs'] },
    },
    'frontend-checks': {
      ...checkout,
      'Setup Node': setup,
      'Install': setup,
      'Install Chromium for the browser tests': setup,
    },
    'frontend-tests': {
      ...checkout,
      'Setup Node': setup,
      'Install': setup,
      'Install MCP consumer deps': setup,
      'Test (TZ=UTC, TZ=Asia/Jerusalem)': {
        ci: ['for tz in UTC Asia/Jerusalem; do', 'test_command=(npm run test -- '],
        local: ['sed -nE \'s/^ *for tz in (.+); do$/\\1/p\'', 'TZ="$tz" npm run test'],
      },
    },
  }

  // Jobs preflight.sh deliberately leaves to GitHub Actions.
  const notRun: Record<string, string> = {
    'frontend-plan': 'only shards frontend-tests across hosted runners',
    'frontend-build': 'skipped whenever deploy-prod calls CI; its build-client job builds the same client',
    'frontend': 'status roll-up of the other frontend jobs',
    'backend-gate': 'status roll-up of the backend shards, which preflight runs as one suite',
    'migrations-gate': 'status roll-up of the Postgres groups, which preflight runs as one job',
    'benchmark-client-build': 'manual benchmark, never part of a deploy',
    'notify': 'disabled',
  }

  const ciJobs = [...ci.split('\njobs:\n')[1].matchAll(/^ {2}([a-z][a-z0-9-]*):$/gm)].map(([, name]) => name)

  it('accounts for every formy-ci.yml job', () => {
    expect([...ciJobs].sort()).toEqual([...Object.keys(covered), ...Object.keys(notRun)].sort())
    expect(preflight.match(/^JOBS_ALL="(.+)"$/m)?.[1].split(' ').sort()).toEqual(Object.keys(covered).sort())
    const lanes = [...preflight.matchAll(/^ {2}\(lane ([a-z -]+)\) &$/gm)].flatMap(([, jobs]) => jobs.split(' '))
    expect(lanes.sort()).toEqual(Object.keys(covered).sort())
    for (const job of Object.keys(covered)) expect(preflight).toContain(`job_${job.replace(/-/g, '_')}() {`)
  })

  it('only leaves frontend-build out because deploy-prod never runs it', () => {
    expect(workflowJob(ci, 'frontend-build')).toMatch(/^ {4}if: inputs\.caller_builds_client != true && /m)
    expect(workflowJob(deploy, 'ci')).toMatch(/^ {6}caller_builds_client: true$/m)
  })

  it.each(Object.keys(covered))('covers every step of %s', (job) => {
    const steps = jobSteps(workflowJob(ci, job))
    const names = steps.map(step => step.name)
    expect(new Set(names).size, 'duplicate step names').toBe(names.length)
    for (const listed of Object.keys(covered[job])) expect(names, `stale entry: ${listed}`).toContain(listed)
    for (const step of steps) {
      const entry = covered[job][step.name]
      if (readAtRunTime[job]?.(step)) {
        expect(entry, `${step.name} is read at run time, so it must not also be listed`).toBeUndefined()
        // Run-time steps run bare from the job's default directory, except
        // the harness command, which both run from the owned worktree.
        expect(step.text, step.name).not.toMatch(/^ {8}env:/m)
        expect(step.text.match(/^ {8}working-directory: (.+)$/m)?.[1], step.name)
          .toBe(job === 'mcp-harness' ? '${{ env.MCP_HARNESS_WORKTREE }}' : undefined)
        continue
      }
      expect(entry, `formy-ci.yml's ${job} › ${step.name} does not run in scripts/preflight.sh`).toBeDefined()
      if (entry === setup) continue
      for (const command of entry.ci) expect(step.run, `${job} › ${step.name}`).toContain(command)
      for (const command of entry.local) expect(preflight, `${job} › ${step.name}`).toContain(command)
      for (const [key, value] of Object.entries(stepEnv(step))) {
        // Preflight's Postgres listens on a free port instead of 5432.
        expect(preflight, `${job} › ${step.name}: ${key}`).toMatch(key === 'DB_PORT'
          ? /DB_PORT=\$PG_PORT/
          : new RegExp(`${key}=${value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`))
      }
    }
  })

  // The copied Validate steps differ only in working-directory, which the
  // step check above does not read.
  it('validates the same infra/evidence-plane root modules as formy-ci.yml', () => {
    const dirs = jobSteps(workflowJob(ci, 'evidence-plane'))
      .map(step => step.text.match(/^ {8}working-directory: infra\/evidence-plane\/(.+)$/m)?.[1])
      .filter((dir): dir is string => dir !== undefined)
    const local = [...preflight.matchAll(/^ {2}plane_validate (\S+) \|\| failed=1$/gm)].map(([, dir]) => dir)
    expect(dirs.length).toBeGreaterThan(0)
    expect(local).toEqual(dirs)
  })
})

// deploy-prod's prepare-source job scans the public source archive with
// gitleaks before anything deploys, and no formy-ci job runs that scan, so an
// attested push met it only in its deploy: 13a8bb66b passed preflight on
// 2026-10-20 and stopped every deploy from main until a fix landed. The
// guardrails job runs scripts/scan-public-source.sh to the deploy's rules.
describe('scripts/preflight.sh scans the public source archive as deploy-prod does', () => {
  const scanScript = read('scripts/scan-public-source.sh')
  const prepare = jobSteps(workflowJob(deploy, 'prepare-source'))
  const step = (name: string) => {
    const found = prepare.find(candidate => candidate.name === name)
    expect(found, `deploy-prod.yml › prepare-source › ${name}`).toBeDefined()
    return found!
  }
  const images = [...new Set(deploy.match(/zricethezav\/gitleaks:v\d+(?:\.\d+)*/g) ?? [])]
  const pinned = images[0]?.split(':v')[1]
  const local = spawnSync('gitleaks', ['version'], { encoding: 'utf8' })
  const gitleaksAtPin = local.status === 0 && local.stdout.trim().replace(/^v/, '') === pinned

  it('builds the archive with the deploy\'s script and scans it with the deploy\'s gitleaks and config', () => {
    // scan-public-source.sh takes the version from deploy-prod.yml, so there is exactly one.
    expect(images).toHaveLength(1)
    expect(step('Build public source archive').run).toContain('bash scripts/build-public-source-archive.sh')
    expect(step('Gitleaks source archive scan').run)
      .toContain(`zricethezav/gitleaks:v${pinned} dir /scan --redact --config /config/.gitleaks.toml`)
    expect(scanScript).toContain('bash scripts/build-public-source-archive.sh "$WORK/archive" "$COMMIT"')
    expect(scanScript).toContain('cp .gitleaks.toml "$WORK/gitleaks.toml"')
    expect(scanScript).toContain('--redact')
  })

  it('runs first in the guardrails job, which runs on every push, documentation-only ones included', () => {
    const body = preflight.match(/^job_guardrails\(\) \{\n[\s\S]*?\n\}$/m)?.[0] ?? ''
    expect(body.match(/^ {2}step guardrails .*$/m)?.[0]).toBe('  step guardrails "public source archive scan (gitleaks)" 900 \\')
    expect(body).toContain('run_clean bash scripts/scan-public-source.sh "$RUN_DIR" || failed=1')
  })

  // Real gitleaks over a scratch repository's archive, where this machine has
  // the pinned version: preflight's clean PATH reaches Homebrew's, hosted
  // runners have none.
  it.skipIf(!gitleaksAtPin)('fails on a credential-shaped value and passes once the value is plainly fake', () => {
    const repo = repository({
      'scripts/scan-public-source.sh': scanScript,
      'scripts/build-public-source-archive.sh': read('scripts/build-public-source-archive.sh'),
      '.gitleaks.toml': read('.gitleaks.toml'),
      '.github/workflows/deploy-prod.yml': deploy,
    })
    const scan = () => {
      const result = spawnSync('bash', ['scripts/scan-public-source.sh', temporaryDirectory()], {
        cwd: repo.dir, encoding: 'utf8', env: fixtureEnv(),
      })
      return { status: result.status, output: `${result.stdout}${result.stderr}` }
    }
    // Made at run time: as a literal it would trip the scan of this very file.
    const value = randomBytes(24).toString('base64url')
    repo.write('client/settings.js', `export const API_KEY = '${value}'\n`)
    repo.commit('a credential-shaped value')
    const leaked = scan()
    expect(leaked.status, leaked.output).toBe(1)
    expect(leaked.output).toContain('client/settings.js')
    expect(leaked.output).not.toContain(value)

    repo.write('client/settings.js', `export const API_KEY = 'key_${'1'.repeat(24)}'\n`)
    repo.commit('a plainly fake value')
    const clean = scan()
    expect(clean.status, clean.output).toBe(0)
  }, SPAWN_HEAVY)
})

// A full run starts frontend-tests while the backend lane's `pest --parallel`
// holds a process on every core. Vitest's default fork per core on top of it
// starved Vitest's own main process, and passing runs failed on its RPC
// timeout ("Timeout calling onTaskUpdate").
describe('scripts/preflight.sh sizes Vitest for the run it is part of', () => {
  const definition = (name: string) => {
    const body = preflight.match(new RegExp(`^${name}\\(\\) \\{\\n[\\s\\S]*?\\n\\}$`, 'm'))?.[0]
    expect(body, `${name} in scripts/preflight.sh`).toBeDefined()
    return body!
  }
  const workers = (selected: string, override = '') => execFileSync('bash', ['-c', [
    'set -uo pipefail',
    definition('job_selected'),
    definition('vitest_workers'),
    'fake_node() { echo 14; }',
    'NODE_BIN=fake_node',
    `selected_jobs=' ${selected}'`,
    `VITEST_WORKERS='${override}'`,
    'vitest_workers',
  ].join('\n')], { encoding: 'utf8' }).trim()

  it('takes half the cores while the backend lane runs beside it', () => {
    expect(workers('backend frontend-tests')).toBe('7')
  })

  it('keeps Vitest\'s own default when it has the machine to itself', () => {
    expect(workers('frontend-tests')).toBe('13')
  })

  it.each([['4', '4'], ['0', '7'], ['many', '7']])('honours FORMY_PREFLIGHT_VITEST_WORKERS=%s only as a positive count', (override, expected) => {
    expect(workers('backend frontend-tests', override)).toBe(expected)
  })

  it('passes the count to every timezone\'s run', () => {
    expect(definition('job_frontend_tests')).toContain('npm run test -- \\\n      "--maxWorkers=$workers" "--minWorkers=$workers"')
  })
})

// `pest --parallel` takes a ParaTest process per core, as on formy-ci's
// runners. On a machine other work shares, FORMY_PREFLIGHT_PEST_PROCESSES caps
// it; without a positive count Pest keeps its own default.
describe('scripts/preflight.sh caps Pest only when asked', () => {
  const definition = (name: string) => {
    const body = preflight.match(new RegExp(`^${name}\\(\\) \\{\\n[\\s\\S]*?\\n\\}$`, 'm'))?.[0]
    expect(body, `${name} in scripts/preflight.sh`).toBeDefined()
    return body!
  }
  const pestArgs = (override: string) => execFileSync('bash', ['-c', [
    'set -uo pipefail',
    definition('pest_processes'),
    `PEST_PROCESSES='${override}'`,
    'processes="$(pest_processes)"',
    'printf "<%s>" ./vendor/bin/pest --parallel ${processes:+"--processes=$processes"}',
  ].join('\n')], { encoding: 'utf8' })

  it.each([['', ''], ['6', '<--processes=6>'], ['0', ''], ['many', ''], ['-2', '']])('reads FORMY_PREFLIGHT_PEST_PROCESSES=%j only as a positive count', (override, extra) => {
    expect(pestArgs(override)).toBe(`<./vendor/bin/pest><--parallel>${extra}`)
  })

  it('reads the override from the environment and passes it to the backend lane\'s Pest', () => {
    expect(preflight).toContain('PEST_PROCESSES="${FORMY_PREFLIGHT_PEST_PROCESSES:-}"')
    expect(definition('job_backend')).toContain('./vendor/bin/pest --parallel "--passthru-php=-d memory_limit=-1" \\\n    ${processes:+"--processes=$processes"}')
  })
})

// A queued run judges the lock by its holder's owner record. The holder used
// to write that record a line at a time after taking the lock, running `ps`
// for its start time between the first two lines. A waiter that read it then
// found a live pid with no start time, took the holder for a dead one,
// removed its lock and ran beside it in the one shared checkout.
describe('scripts/preflight.sh lets one run hold the lock at a time', () => {
  const definition = (name: string) => {
    const body = preflight.match(new RegExp(`^${name}\\(\\) \\{\\n[\\s\\S]*?\\n\\}$`, 'm'))?.[0]
    expect(body, `${name} in scripts/preflight.sh`).toBeDefined()
    return body!
  }

  // Runs acquire_lock in a fixture home after `setup`. `poll` runs in place of
  // each five-second sleep and may change the lock; the wait gives up after
  // 12 polls. `record <pid>` prints a whole owner record for <pid>, and
  // `age <seconds>` dates the lock directory that far back.
  const acquire = (setup: string, poll = ':') => {
    const home = temporaryDirectory()
    const result = spawnSync('bash', ['-c', [
      'set -uo pipefail',
      'say() { :; }',
      'warn() { echo "warned: $*"; }',
      definition('lock_owner_recorded'),
      definition('lock_owner_alive'),
      definition('lock_age'),
      definition('acquire_lock'),
      `PREFLIGHT_HOME='${home}'`,
      'LOCK="$PREFLIGHT_HOME/lock"',
      'LOCK_HELD=0',
      'WORKTREE=/queued/worktree',
      'COMMIT=queued-commit',
      'record() { printf "pid=%s\\nstarted=%s\\nworktree=/holding/worktree\\ncommit=holding-commit\\nsince=2026-10-10T12:00:00Z\\n" "$1" "$(ps -o lstart= -p "$1")"; }',
      'age() { perl -e \'utime(time - $ARGV[0], time - $ARGV[0], $ARGV[1]) or exit 1\' "$1" "$LOCK"; }',
      'polls=0',
      `sleep() { polls=$((polls + 1)); ${poll}; [ "$polls" -lt 12 ] || { echo "still waiting after $polls polls"; exit 0; }; }`,
      setup,
      'acquire_lock',
      'echo "acquired after $polls polls"',
      'unset -f ps date',
      'lock_owner_recorded && lock_owner_alive && echo "recorded as the holder"',
    ].join('\n')], { encoding: 'utf8' })
    const owner = join(home, 'lock/owner')
    return { stdout: result.stdout, stderr: result.stderr, owner: existsSync(owner) ? readFileSync(owner, 'utf8') : '' }
  }
  const held = /^pid=\d+\nstarted=.+\nworktree=\/queued\/worktree\ncommit=queued-commit\nsince=\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ\n$/

  it('records its owner whole, with nothing run between taking the lock and writing it', () => {
    // Anything the holder forks after `mkdir` is time in which waiters see a
    // lock without a whole record: `ps` used to leave a pid with no start
    // time there, and `date` a pid with no `since=`.
    const result = acquire([
      'unrecorded() { echo "$1 ran while $LOCK had no whole owner record" >&2; }',
      'ps() { [ ! -d "$LOCK" ] || unrecorded ps; command ps "$@"; }',
      'date() { [ ! -d "$LOCK" ] || unrecorded date; command date "$@"; }',
    ].join('\n'))

    expect(result.stderr).toBe('')
    expect(result.stdout).toBe('acquired after 0 polls\nrecorded as the holder\n')
    expect(result.owner).toMatch(held)
  })

  it('waits for a run still writing its owner record', () => {
    const result = acquire(
      'mkdir -p "$LOCK"; printf "pid=%s\\n" "$$" >"$LOCK/owner"',
      '[ "$polls" != 1 ] || record $$ >"$LOCK/owner"',
    )

    expect(result.stdout).toBe('still waiting after 12 polls\n')
    expect(result.owner).toContain('worktree=/holding/worktree\n')
  })

  it('does not take a lock another run has only just taken', () => {
    // Seven polls in, the holder hands over to a run that has taken the lock
    // but not yet recorded itself, and has by the next poll.
    const result = acquire(
      'mkdir -p "$LOCK"; record $$ >"$LOCK/owner"',
      'case $polls in 7) rm "$LOCK/owner" ;; 8) record $$ >"$LOCK/owner" ;; esac',
    )

    expect(result.stdout).toBe('still waiting after 12 polls\n')
    expect(result.owner).toContain('worktree=/holding/worktree\n')
  })

  it.each([
    ['before writing a record', 'mkdir -p "$LOCK"'],
    ['partway through its record', 'mkdir -p "$LOCK"; true & gone=$!; wait "$gone"; printf "pid=%s\\n" "$gone" >"$LOCK/owner"'],
  ])('takes over from a run that died %s once the lock is 30 seconds old', (_when, setup) => {
    expect(acquire(`${setup}; age 20`).stdout).toBe('still waiting after 12 polls\n')

    const result = acquire(`${setup}; age 31`)
    expect(result.stdout).toBe('acquired after 0 polls\nrecorded as the holder\n')
    expect(result.owner).toMatch(held)
  })

  // GNU stat reads BSD's `-f` as "report on the file system" and `%m` as one
  // more file: it prints a file-system report for the lock and exits 1.
  // lock_age used to try the BSD form first, the report reached its
  // arithmetic, and on Linux a dead run's lock was never taken over while on
  // macOS it was. Each stat is emulated here, so either machine checks both.
  it.each([
    ['GNU stat', 'stat() { if [ "$1" = -c ]; then mtime "$3"; else printf \'  File: "%s"\\n    ID: 0 Namelen: 255 Type: ext2/ext3\\n\' "$3"; return 1; fi; }', /^(3[1-9]|[45]\d)$/],
    ['BSD stat', 'stat() { if [ "$1" = -f ]; then mtime "$3"; else echo "stat: illegal option -- ${1#-}" >&2; return 1; fi; }', /^(3[1-9]|[45]\d)$/],
    ['a stat that answers with no number', 'stat() { echo "?"; }', /^0$/],
  ])('reads the lock\'s age with %s', (_stat, stat, expected) => {
    const home = temporaryDirectory()
    const result = spawnSync('bash', ['-c', [
      'set -uo pipefail',
      definition('lock_age'),
      `LOCK='${join(home, 'lock')}'`,
      'mtime() { perl -e \'@s = stat $ARGV[0] or exit 1; print "$s[9]\\n"\' "$1"; }',
      stat,
      'mkdir "$LOCK"',
      'perl -e \'utime(time - 31, time - 31, $ARGV[0]) or exit 1\' "$LOCK"',
      'lock_age',
      'rmdir "$LOCK"',
      'lock_age',
    ].join('\n')], { encoding: 'utf8' })
    const [aged, gone, rest] = result.stdout.split('\n')

    expect(result.stderr).toBe('')
    expect(aged).toMatch(expected)
    expect(gone).toBe('0')
    expect(rest).toBe('')
  })

  it('removes the lock of a run that is gone', () => {
    const result = acquire('mkdir -p "$LOCK"; true & gone=$!; wait "$gone"; record "$gone" >"$LOCK/owner"')

    expect(result.stdout).toMatch(/^warned: removing a stale lock: pid=\d+ started= worktree=\/holding\/worktree /)
    expect(result.stdout).toContain('\nacquired after 0 polls\nrecorded as the holder\n')
    expect(result.owner).toMatch(held)
  })

  // On 10 Oct runs kept holding the lock in pairs and sharing the checkout
  // ("vitest: command not found", "patch-package: command not found"): when
  // one of a pair stopped, its cleanup removed the lock the other held, so
  // the next queued run started beside that one.
  // The isolated suites' clusters live in the shared checkout, like the
  // harness, so only the lock's holder removes them. The migrations job's
  // cluster is in this run's own directory, and goes either way.
  it.each([
    ['its own', '$$', 1, true],
    ['another run\'s', '"$other"', 1, false],
    ['another run\'s, and never was its own', '"$other"', 0, false],
  ])('releases the lock, the harness and the isolated suites\' clusters on exit only when the lock is %s', (_whose, pid, held, released) => {
    const home = temporaryDirectory()
    const result = spawnSync('bash', ['-c', [
      'set -uo pipefail',
      definition('lock_is_ours'),
      definition('cleanup'),
      'remove_harness() { echo "removed the harness"; }',
      'remove_mcp_clusters() { echo "removed the isolated suites\' clusters"; }',
      'release_postgres() { echo "released $1"; }',
      `PREFLIGHT_HOME='${home}'`,
      'RUN_DIR="$PREFLIGHT_HOME/runs/this-run"',
      'LOCK="$PREFLIGHT_HOME/lock"',
      `LOCK_HELD=${held}`,
      'LANE_PIDS=""',
      'sleep 30 & other=$!',
      'mkdir -p "$LOCK"',
      `printf "pid=%s\\nsince=2026-10-10T12:00:00Z\\n" ${pid} >"$LOCK/owner"`,
      'kill "$other"',
      'cleanup',
    ].join('\n')], { encoding: 'utf8' })

    expect(result.stdout).toBe([
      // Postgres runs only under the lock: a run that never held it has none.
      ...(held ? [`released ${home}/runs/this-run/postgres`] : []),
      ...(released ? ['removed the harness', 'removed the isolated suites\' clusters'] : []),
      '',
    ].join('\n'))
    expect(existsSync(join(home, 'lock'))).toBe(!released)
  })
})

// The migrations job's throwaway cluster is about 120 MB. The job used to stop
// its server and leave the cluster in the run's directory for the week the
// logs stay there: some 38 runs a day kept ~35 GB under runs/. A killed
// isolated suite leaves its own cluster in the checkout the same way, its
// server still shutting down.
describe('scripts/preflight.sh leaves no Postgres cluster behind', () => {
  const definition = (name: string) => {
    const body = preflight.match(new RegExp(`^${name}\\(\\) \\{\\n[\\s\\S]*?\\n\\}$`, 'm'))?.[0]
    expect(body, `${name} in scripts/preflight.sh`).toBeDefined()
    return body!
  }

  // Stands in for a postmaster: `postgres -D <data>` on its command line and
  // its pid in <data>/postmaster.pid. A fast (SIGINT) or immediate (SIGQUIT)
  // shutdown removes that file and exits, first noting in the server.log
  // beside <data> whether the data was still there. FAKE_PG_STUBBORN ignores
  // SIGINT. It gives up by itself after a minute, so a broken cleanup cannot
  // leave it behind. Its handlers go in before postmaster.pid says it is up: a
  // background job of a non-interactive shell starts with SIGINT ignored, so a
  // fast shutdown sent in between would be lost and stop_postgres would wait
  // out that minute.
  const postgres = [
    '#!/usr/bin/env perl',
    'my $data = $ARGV[1];',
    'sub shut_down {',
    '  open(my $log, ">>", "$data/../server.log");',
    '  print $log "$_[0] shutdown, data still there: " . (-d $data ? "yes" : "no") . "\\n";',
    '  close $log;',
    '  unlink "$data/postmaster.pid";',
    '  exit 0;',
    '}',
    '$SIG{INT} = $ENV{FAKE_PG_STUBBORN} ? "IGNORE" : sub { shut_down("fast") };',
    '$SIG{QUIT} = sub { shut_down("immediate") };',
    'open(my $file, ">", "$data/postmaster.pid") or die "$data/postmaster.pid: $!\\n";',
    'print $file "$$\\n";',
    'close $file;',
    'my $until = time + 60;',
    'sleep 1 while time < $until;',
  ].join('\n')

  // Runs `script` in a fixture home after preflight.sh's Postgres helpers.
  // `cluster <root>` lays out what start_postgres leaves in <root>.
  // `serve <data>` starts a stand-in on <data> as this shell's child, its pid
  // in PG_PID as start_postgres keeps it; `serve <data> detached` starts one
  // the way a killed run leaves it, belonging to no one. `serving <path>`
  // succeeds while one runs on <path> or under it. It matches in the shell, not
  // with `ps | grep`: Linux's ps lists that grep, whose own arguments match.
  const run = (script: string[], { keep = '', stubborn = '' } = {}) => {
    const home = temporaryDirectory()
    mkdirSync(join(home, 'bin'))
    writeFileSync(join(home, 'bin/postgres'), postgres)
    chmodSync(join(home, 'bin/postgres'), 0o755)
    const result = spawnSync('bash', ['-c', [
      'set -uo pipefail',
      'warn() { echo "warned: $*"; }',
      ...['stop_postgres', 'release_postgres', 'discard_postgres', 'halt_postgres', 'postmaster_of',
        'remove_mcp_clusters', 'sweep_runs', 'lock_is_ours', 'cleanup'].map(definition),
      'remove_harness() { :; }',
      `PREFLIGHT_HOME='${home}'`,
      'CHECKOUT="$PREFLIGHT_HOME/checkout"',
      'LOCK="$PREFLIGHT_HOME/lock"',
      `KEEP_PG='${keep}'`,
      'PG_PID=""',
      'PG_ROOT=""',
      'LOCK_HELD=0',
      'LANE_PIDS=""',
      'cluster() { mkdir -p "$1/data" && echo 16 >"$1/data/PG_VERSION" && echo postgres >"$1/pwfile" && echo started >"$1/server.log"; }',
      'serve() {',
      '  if [ -n "${2:-}" ]; then',
      '    ("$PREFLIGHT_HOME/bin/postgres" -D "$1" -p 5432 </dev/null >/dev/null 2>&1 &)',
      '  else',
      '    "$PREFLIGHT_HOME/bin/postgres" -D "$1" -p 5432 </dev/null >/dev/null 2>&1 &',
      '    PG_PID=$!',
      '  fi',
      '  for _ in $(seq 1 200); do [ ! -f "$1/postmaster.pid" ] || return 0; command sleep 0.05; done',
      '  echo "no stand-in on $1"',
      '}',
      'serving() { local line; while IFS= read -r line; do case "$line" in *"-D $1"*) return 0 ;; esac; done < <(ps -A -o command=); return 1; }',
      ...script,
    ].join('\n')], { encoding: 'utf8', env: fixtureEnv({ FAKE_PG_STUBBORN: stubborn }) })
    return { home, stdout: result.stdout, stderr: result.stderr }
  }
  const log = (path: string) => readFileSync(path, 'utf8')

  it('stops the job\'s server once the job is done, then deletes its cluster and keeps its log', () => {
    const { home, stdout, stderr } = run([
      'PG_ROOT="$PREFLIGHT_HOME/runs/this-run/postgres"',
      'cluster "$PG_ROOT"',
      'serve "$PG_ROOT/data"',
      'stop_postgres',
      'serving "$PG_ROOT/data" && echo "still serving"',
      'echo "PG_PID=[$PG_PID]"',
    ])
    const root = join(home, 'runs/this-run/postgres')

    expect(stderr).toBe('')
    expect(stdout).toBe('PG_PID=[]\n')
    expect(log(join(root, 'server.log'))).toBe('started\nfast shutdown, data still there: yes\n')
    expect(existsSync(join(root, 'data'))).toBe(false)
    expect(existsSync(join(root, 'pwfile'))).toBe(false)
  })

  it('deletes the cluster when the server never started (initdb failed)', () => {
    const { home, stdout } = run([
      'PG_ROOT="$PREFLIGHT_HOME/runs/this-run/postgres"',
      'cluster "$PG_ROOT"',
      'stop_postgres',
    ])

    expect(stdout).toBe('')
    expect(existsSync(join(home, 'runs/this-run/postgres/data'))).toBe(false)
    expect(existsSync(join(home, 'runs/this-run/postgres/pwfile'))).toBe(false)
    expect(existsSync(join(home, 'runs/this-run/postgres/server.log'))).toBe(true)
  })

  it('keeps the cluster with FORMY_PREFLIGHT_KEEP_PG=1, but never the server', () => {
    const { home, stdout } = run([
      'PG_ROOT="$PREFLIGHT_HOME/runs/this-run/postgres"',
      'cluster "$PG_ROOT"',
      'serve "$PG_ROOT/data"',
      'stop_postgres',
      'serving "$PG_ROOT/data" && echo "still serving"',
    ], { keep: '1' })

    expect(stdout).toBe('')
    expect(existsSync(join(home, 'runs/this-run/postgres/data/PG_VERSION'))).toBe(true)
    expect(existsSync(join(home, 'runs/this-run/postgres/data/postmaster.pid'))).toBe(false)
  })

  // A run cut short kills its lanes, so the job never reaches stop_postgres
  // and the isolated suites never reach their finally blocks.
  it.each([
    ['deletes', '', false],
    ['with FORMY_PREFLIGHT_KEEP_PG=1 keeps', '1', true],
  ])('on an interrupted run, stops every server the killed lanes left, then %s the job\'s cluster', (_what, keep, kept) => {
    const { home, stdout } = run([
      'RUN_DIR="$PREFLIGHT_HOME/runs/this-run"',
      'cluster "$RUN_DIR/postgres"',
      'serve "$RUN_DIR/postgres/data" detached',
      'for suite in 0123456789abcdef0123 456789abcdef01234567; do',
      '  cluster "$CHECKOUT/.e2e/mcp-postgres/$suite"',
      '  serve "$CHECKOUT/.e2e/mcp-postgres/$suite/data" detached',
      'done',
      'mkdir -p "$LOCK"',
      'printf "pid=%s\\nsince=2026-10-10T12:00:00Z\\n" $$ >"$LOCK/owner"',
      'LOCK_HELD=1',
      '(cleanup)',
      'serving "$PREFLIGHT_HOME" && echo "still serving"',
      'ls -A "$CHECKOUT/.e2e/mcp-postgres"',
    ], { keep })
    const root = join(home, 'runs/this-run/postgres')

    expect(stdout).toBe('')
    expect(log(join(root, 'server.log'))).toBe('started\nfast shutdown, data still there: yes\n')
    expect(existsSync(join(root, 'data/PG_VERSION'))).toBe(kept)
    expect(existsSync(join(root, 'pwfile'))).toBe(kept)
    expect(existsSync(join(home, 'lock'))).toBe(false)
  })

  it('moves on to an immediate shutdown when a fast one does not come', () => {
    const { home, stdout, stderr } = run([
      'sleep() { command sleep 0.01; }',
      'cluster "$PREFLIGHT_HOME/runs/this-run/postgres"',
      'serve "$PREFLIGHT_HOME/runs/this-run/postgres/data" detached',
      'release_postgres "$PREFLIGHT_HOME/runs/this-run/postgres"',
    ], { stubborn: '1' })

    expect(stderr).toBe('')
    expect(stdout).toBe('')
    expect(log(join(home, 'runs/this-run/postgres/server.log'))).toBe('started\nimmediate shutdown, data still there: yes\n')
    expect(existsSync(join(home, 'runs/this-run/postgres/data'))).toBe(false)
  })

  it('never signals the process a stale postmaster.pid names', () => {
    // A server killed outright leaves its pid file, and the pid moves on.
    const { home, stdout } = run([
      'cluster "$PREFLIGHT_HOME/runs/this-run/postgres"',
      'sleep 30 & bystander=$!',
      'echo "$bystander" >"$PREFLIGHT_HOME/runs/this-run/postgres/data/postmaster.pid"',
      'discard_postgres "$PREFLIGHT_HOME/runs/this-run/postgres"',
      'kill -0 "$bystander" && echo "bystander untouched"',
      'kill "$bystander"',
    ])

    expect(stdout).toBe('bystander untouched\n')
    expect(existsSync(join(home, 'runs/this-run/postgres/data'))).toBe(false)
  })

  it('sweeps a cluster a day after its run, its server stopped first, and the rest of a run after a week', () => {
    const { home, stdout } = run([
      'age() { perl -e \'$t = time - shift; utime($t, $t, @ARGV) or exit 1\' "$@"; }',
      'for run in killed recent old; do',
      '  cluster "$PREFLIGHT_HOME/runs/$run/postgres"',
      '  mkdir -p "$PREFLIGHT_HOME/runs/$run/backend"',
      '  echo log >"$PREFLIGHT_HOME/runs/$run/backend/01-pest.log"',
      '  echo "pass 60" >"$PREFLIGHT_HOME/runs/$run/backend.result"',
      'done',
      // A run killed outright: its server is still up a day on.
      'serve "$PREFLIGHT_HOME/runs/killed/postgres/data" detached',
      'age $((25 * 3600)) "$PREFLIGHT_HOME/runs/killed/postgres/data"',
      'age 3600 "$PREFLIGHT_HOME/runs/recent/postgres/data"',
      'age $((9 * 86400)) "$PREFLIGHT_HOME/runs/old" "$PREFLIGHT_HOME/runs/old/postgres/data"',
      'sweep_runs',
      'serving "$PREFLIGHT_HOME" && echo "still serving"',
    ])
    const runs = join(home, 'runs')

    expect(stdout).toBe('')
    expect(log(join(runs, 'killed/postgres/server.log'))).toBe('started\nfast shutdown, data still there: yes\n')
    expect(existsSync(join(runs, 'killed/postgres/data'))).toBe(false)
    expect(existsSync(join(runs, 'killed/postgres/pwfile'))).toBe(false)
    expect(existsSync(join(runs, 'killed/backend/01-pest.log'))).toBe(true)
    expect(existsSync(join(runs, 'killed/backend.result'))).toBe(true)
    expect(existsSync(join(runs, 'recent/postgres/data/PG_VERSION'))).toBe(true)
    expect(existsSync(join(runs, 'recent/postgres/pwfile'))).toBe(true)
    expect(existsSync(join(runs, 'old'))).toBe(false)
  })

  it('stops a dead run\'s isolated suites\' servers before anything cleans the checkout under them', () => {
    expect(definition('prepare_checkout')).toMatch(/\n {2}remove_mcp_clusters\n {2}for attempt in 1 2; do\n/)
  })
})

// The checkout used to keep every root module's .terraform between runs: four
// full copies of the AWS provider, about 3 GB. terraform init now links them
// from one cache in FORMY_PREFLIGHT_HOME, so the clean can take .terraform.
describe('scripts/preflight.sh keeps one copy of each Terraform provider', () => {
  const definition = (name: string) => {
    const body = preflight.match(new RegExp(`^${name}\\(\\) \\{\\n[\\s\\S]*?\\n\\}$`, 'm'))?.[0]
    expect(body, `${name} in scripts/preflight.sh`).toBeDefined()
    return body!
  }
  const lockFile = (providers: Record<string, string>) => Object.entries(providers).map(([source, version]) => [
    `provider "registry.terraform.io/hashicorp/${source}" {`,
    `  version     = "${version}"`,
    `  constraints = "${version}"`,
    '}',
  ].join('\n')).join('\n\n') + '\n'
  const provider = (cache: string, entry: string) => {
    const binary = join(cache, 'registry.terraform.io/hashicorp', entry, 'darwin_arm64/terraform-provider')
    mkdirSync(dirname(binary), { recursive: true })
    writeFileSync(binary, entry)
    return dirname(binary)
  }
  const run = (checkout: string, cache: string, script: string) => spawnSync('bash', ['-c', [
    'set -uo pipefail',
    'die() { echo "died: $*"; exit 1; }',
    definition('prepare_terraform_cache'),
    `CHECKOUT='${checkout}'`,
    `TF_PLUGIN_CACHE='${cache}'`,
    script,
  ].join('\n')], { encoding: 'utf8', env: fixtureEnv() })
  const cached = (cache: string) => execFileSync('find', [cache, '-mindepth', '4', '-maxdepth', '4'], { encoding: 'utf8' })
    .trim().split('\n').filter(Boolean).map(path => path.slice(cache.length + 1)).sort()

  it('points every step at the cache, and never lets the cache change a lock file', () => {
    const cleanEnv = preflight.match(/\n {2}CLEAN_ENV=\(\n([\s\S]*?)\n {2}\)\n/)?.[1]
    expect(cleanEnv).toContain('\n    "TF_PLUGIN_CACHE_DIR=$TF_PLUGIN_CACHE"')
    expect(preflight).toContain('\nTF_PLUGIN_CACHE="$PREFLIGHT_HOME/terraform-plugin-cache"\n')
    expect(preflight).not.toContain('TF_PLUGIN_CACHE_MAY_BREAK_DEPENDENCY_LOCK_FILE')
    expect(definition('prepare_checkout')).toContain('\n  ! any_selected mcp-ingress evidence-plane || prepare_terraform_cache\n')
  })

  it('cleans the checkout\'s .terraform directories away, without following their links into the cache', () => {
    const repo = repository({ 'infra/terraform/main.tf': '', 'infra/evidence-plane/envs/production/main.tf': '' })
    const cache = temporaryDirectory()
    const aws = provider(cache, 'aws/6.66.0')
    const linked = join(repo.dir, 'infra/terraform/.terraform/providers/registry.terraform.io/hashicorp/aws/6.66.0')
    mkdirSync(linked, { recursive: true })
    symlinkSync(aws, join(linked, 'darwin_arm64'))
    repo.write('infra/evidence-plane/envs/production/.terraform/modules/modules.json', '{}\n')
    repo.write('api/vendor/autoload.php', '<?php\n')
    const clean = definition('prepare_checkout').match(/ {2}git -C "\$CHECKOUT" clean [\s\S]*?\|\| die "could not clean \$CHECKOUT"/)?.[0]
    expect(clean).toBeDefined()

    const result = spawnSync('bash', ['-c', ['set -uo pipefail', 'die() { echo "died: $*"; exit 1; }', `CHECKOUT='${repo.dir}'`, clean!].join('\n')],
      { encoding: 'utf8', env: fixtureEnv() })

    expect(result.stdout + result.stderr).toBe('')
    expect(existsSync(join(repo.dir, 'infra/terraform/.terraform'))).toBe(false)
    expect(existsSync(join(repo.dir, 'infra/evidence-plane/envs/production/.terraform'))).toBe(false)
    expect(existsSync(join(repo.dir, 'api/vendor/autoload.php'))).toBe(true)
    expect(readFileSync(join(aws, 'terraform-provider'), 'utf8')).toBe('aws/6.66.0')
  })

  it('keeps exactly the provider versions the commit\'s lock files pin', () => {
    const repo = repository({
      'infra/terraform/.terraform.lock.hcl': lockFile({ aws: '5.100.0', random: '3.8.1', tls: '4.4.1' }),
      'infra/evidence-plane/bootstrap/.terraform.lock.hcl': lockFile({ aws: '6.66.0', tls: '4.4.1' }),
    })
    // A lock file terraform init wrote for a root module without one belongs
    // to no commit.
    repo.write('infra/evidence-plane/org/.terraform.lock.hcl', lockFile({ google: '7.0.0' }))
    const cache = temporaryDirectory()
    for (const entry of ['aws/5.100.0', 'aws/6.66.0', 'aws/6.0.0', 'random/3.8.1', 'tls/4.4.1', 'tls/4.0.0', 'google/7.0.0']) {
      provider(cache, entry)
    }

    const result = run(repo.dir, cache, 'prepare_terraform_cache')

    expect(result.stdout + result.stderr).toBe('')
    expect(cached(cache)).toEqual([
      'registry.terraform.io/hashicorp/aws/5.100.0',
      'registry.terraform.io/hashicorp/aws/6.66.0',
      'registry.terraform.io/hashicorp/random/3.8.1',
      'registry.terraform.io/hashicorp/tls/4.4.1',
    ])
    expect(repo.git('status', '--porcelain', '--untracked-files=no')).toBe('')
  })

  it('creates the cache on a first run', () => {
    const repo = repository({ 'infra/terraform/.terraform.lock.hcl': lockFile({ aws: '5.100.0' }) })
    const cache = join(temporaryDirectory(), 'terraform-plugin-cache')

    const result = run(repo.dir, cache, 'prepare_terraform_cache')

    expect(result.stdout + result.stderr).toBe('')
    expect(existsSync(cache)).toBe(true)
    expect(cached(cache)).toEqual([])
  })
})

// formy-ci's checkout fetches every branch, so a check that compares the
// commit with its merge base with origin/main (the page images check,
// client/scripts/seo/page-images/branch-stale.mjs) finds the main it ships
// onto. Preflight's checkout is cloned once and never fetches.
describe('scripts/preflight.sh gives its checkout the origin/main it judges scope by', () => {
  const definition = (name: string) => {
    const body = preflight.match(new RegExp(`^${name}\\(\\) \\{\\n[\\s\\S]*?\\n\\}$`, 'm'))?.[0]
    expect(body, `${name} in scripts/preflight.sh`).toBeDefined()
    return body!
  }
  // prepare_checkout as run_suite calls it, then the checkout's origin/main
  // and the merge base a check there would compare with.
  const prepare = (repo: Repository, home: string, commit: string, base: string) => spawnSync('bash', ['-c', [
    'set -uo pipefail',
    'die() { echo "died: $*"; exit 1; }',
    'say() { :; }',
    'remove_mcp_clusters() { :; }',
    'any_selected() { return 1; }',
    definition('short'),
    definition('prepare_checkout'),
    `COMMON_DIR='${join(repo.dir, '.git')}'`,
    `CHECKOUT='${join(home, 'checkout')}'`,
    `RUN_DIR='${home}'`,
    `COMMIT='${commit}'`,
    `base='${base}'`,
    'prepare_checkout',
    'git -C "$CHECKOUT" rev-parse refs/remotes/origin/main',
    'git -C "$CHECKOUT" merge-base HEAD origin/main',
  ].join('\n')], { encoding: 'utf8', env: fixtureEnv() })

  it('points it at this run\'s main, though main was older when the checkout was cloned', () => {
    const repo = repository({ 'api/.env.example': 'APP_ENV=testing\n' })
    const home = temporaryDirectory()
    const first = prepare(repo, home, repo.base, repo.base)
    expect(first.stderr).toBe('')
    expect(first.stdout).toBe(`${repo.base}\n${repo.base}\n`)

    const main = repo.commit('main moves on')
    repo.git('checkout', '-q', '-b', 'branch')
    const tip = repo.commit('the branch')
    const second = prepare(repo, home, tip, main)
    expect(second.stderr).toBe('')
    expect(second.stdout).toBe(`${main}\n${main}\n`)
  })

  it('leaves it as it was when the run has no main to judge by', () => {
    const repo = repository({ 'api/.env.example': 'APP_ENV=testing\n' })
    const home = temporaryDirectory()
    const result = prepare(repo, home, repo.base, '')
    expect(result.stderr).toBe('')
    expect(result.stdout).toBe(`${repo.base}\n${repo.base}\n`)
  })
})

describe('formy-ci.yml triggers', () => {
  it('runs when deploy-prod calls it, someone dispatches it, or the weekly safety net fires', () => {
    const triggers = [...ci.split('\non:\n')[1].split(/\n[a-z]/)[0].matchAll(/^ {2}([a-z_]+):/gm)].map(([, name]) => name)
    // A pull_request trigger cost ~14% of the Actions bill without gating
    // anything: this repository ships by pushing to main (AGENTS.md).
    expect(triggers).toEqual(['workflow_dispatch', 'workflow_call', 'schedule'])
    // Most pushes skip cloud CI, so a clean runner checks main once a week.
    expect(ci).toMatch(/^ {2}schedule:\n {4}- cron: "\d{1,2} \d{1,2} \* \* [0-6]"$/m)
  })

  it('gives the weekly run a concurrency group of its own, so a deploy never queues behind it', () => {
    expect(ci).toContain("group: formy-ci-${{ github.ref }}${{ github.event_name == 'schedule' && '-weekly' || '' }}")
  })

  // The two halves of a runner comparison run side by side. A deploy started
  // by hand calls the workflow under event_name workflow_dispatch with no
  // `runner` input, which Actions compares equal to '', so it keeps the
  // ref's group.
  it('gives a manual run that names its runners a group per runner', () => {
    expect(ci).toContain("${{ github.event_name == 'workflow_dispatch' && inputs.runner != '' && inputs.runner != 'default' && format('-{0}', inputs.runner) || '' }}\n  cancel-in-progress: false\n")
  })
})
