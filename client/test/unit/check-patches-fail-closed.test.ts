import { execFileSync, spawnSync } from 'node:child_process'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

// Each case builds scratch git repositories and runs bash and git in them.
vi.setConfig({ testTimeout: 30_000 })

// scripts/check-patches.sh compares HEAD with the upstream commit UPSTREAM.md
// pins. In a fresh clone of CodePalAI/formy that commit is not there (none of
// upstream's objects are), and the guard used to pass anyway: `git rev-parse`
// accepts any 40-hex string, and the diff that then failed ran in a process
// substitution, leaving an empty list and "check-patches: OK". It must refuse
// instead, and so must the pre-push hook that runs it.

const root = resolve(__dirname, '../../..')
const read = (path: string) => readFileSync(join(root, path), 'utf8')
const fixtures: string[] = []

afterEach(() => {
  for (const fixture of fixtures.splice(0)) rmSync(fixture, { recursive: true, force: true })
})

function temporaryDirectory() {
  const dir = mkdtempSync(join(tmpdir(), 'formy-check-patches-'))
  fixtures.push(dir)
  return dir
}

function fixtureEnv(extra: Record<string, string> = {}) {
  const env: Record<string, string | undefined> = { ...process.env }
  for (const name of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_COMMON_DIR', 'GIT_OBJECT_DIRECTORY', 'UPSTREAM_TAG', 'FORMY_SKIP_PATCH_HOOK', 'FORMY_CLOUD_CI']) {
    delete env[name]
  }
  return { ...env, FORMY_RELEASE_POLICY_FILE: '/nonexistent/formy-release-policy', ...extra }
}

function git(dir: string, ...args: string[]) {
  return execFileSync('git', [
    '-c', 'user.name=Check patches fixture', '-c', 'user.email=check-patches-fixture@example.test',
    '-c', `core.hooksPath=${join(dir, 'no-hooks')}`, '-c', 'commit.gpgsign=false', ...args,
  ], { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env: fixtureEnv() }).trim()
}

function write(dir: string, path: string, content: string) {
  mkdirSync(dirname(join(dir, path)), { recursive: true })
  writeFileSync(join(dir, path), content)
}

const UPSTREAM_FILES = { 'api/app.php': '<?php // upstream\n', 'client/app.vue': '<template><div /></template>\n' }

// A Formy repository whose UPSTREAM.md pins an upstream commit. With `fetched`
// it holds that commit, as after `git fetch upstream`; without, it has the
// same files but not the commit, as a fresh clone of CodePalAI/formy.
function formy(fetched: boolean) {
  const upstream = temporaryDirectory()
  git(upstream, 'init', '-q', '-b', 'main')
  for (const [path, content] of Object.entries(UPSTREAM_FILES)) write(upstream, path, content)
  git(upstream, 'add', '-A')
  git(upstream, 'commit', '-q', '-m', 'upstream')
  const pin = git(upstream, 'rev-parse', 'HEAD')

  const dir = temporaryDirectory()
  git(dir, 'init', '-q', '-b', 'main')
  if (fetched) {
    git(dir, 'fetch', '-q', upstream, 'main')
    git(dir, 'reset', '-q', '--hard', 'FETCH_HEAD')
  } else {
    for (const [path, content] of Object.entries(UPSTREAM_FILES)) write(dir, path, content)
  }
  write(dir, 'UPSTREAM.md', `# Upstream\n\n- Pinned commit: \`${pin}\`\n`)
  write(dir, 'PATCHES.md', '# Patches\n')
  write(dir, 'scripts/check-patches.sh', read('scripts/check-patches.sh'))
  chmodSync(join(dir, 'scripts/check-patches.sh'), 0o755)
  git(dir, 'add', '-A')
  git(dir, 'commit', '-q', '-m', 'formy')
  const commit = (subject: string) => {
    git(dir, 'add', '-A')
    git(dir, 'commit', '-q', '--allow-empty', '-m', subject)
    return git(dir, 'rev-parse', 'HEAD')
  }
  return { dir, pin, commit }
}

function checkPatches(dir: string, extra: Record<string, string> = {}) {
  const result = spawnSync('bash', ['scripts/check-patches.sh'], { cwd: dir, encoding: 'utf8', env: fixtureEnv(extra) })
  return { ...result, output: `${result.stdout}${result.stderr}` }
}

describe('scripts/check-patches.sh compares with the pinned upstream commit, or fails', () => {
  it('passes a tree that keeps upstream files as they are', () => {
    const { dir } = formy(true)
    const result = checkPatches(dir)
    expect(result.status, result.output).toBe(0)
    expect(result.stdout).toContain('check-patches: OK')
  })

  it('names an upstream file changed outside the allowlist', () => {
    const { dir, commit } = formy(true)
    write(dir, 'api/app.php', '<?php // changed by Formy\n')
    commit('change an upstream file')
    const result = checkPatches(dir)
    expect(result.status, result.output).toBe(1)
    expect(result.stderr).toContain('  - api/app.php')
  })

  it('fails, never "OK", when the pinned commit is not in the repository', () => {
    const { dir, pin, commit } = formy(false)
    write(dir, 'api/app.php', '<?php // changed by Formy\n')
    commit('change an upstream file')
    const result = checkPatches(dir)
    expect(result.status, result.output).toBe(2)
    expect(result.output).not.toContain('check-patches: OK')
    expect(result.stderr).toContain(`the upstream pin ${pin} is not a commit in this repository`)
    expect(result.stderr).toContain('git fetch upstream')
  })

  it('fails, never "OK", when the diff against the pin fails', () => {
    const { dir } = formy(true)
    const realGit = execFileSync('bash', ['-c', 'command -v git'], { encoding: 'utf8' }).trim()
    const bin = temporaryDirectory()
    write(bin, 'git', `#!/usr/bin/env bash\n[ "$1" = diff ] && { echo "fatal: simulated diff failure" >&2; exit 128; }\nexec '${realGit}' "$@"\n`)
    chmodSync(join(bin, 'git'), 0o755)
    const result = checkPatches(dir, { PATH: `${bin}:${process.env.PATH}` })
    expect(result.status, result.output).toBe(2)
    expect(result.output).not.toContain('check-patches: OK')
    expect(result.stderr).toContain('git diff against the upstream pin')
  })

  it('fails, never "OK", when filtering against the allowlist fails', () => {
    const { dir, commit } = formy(true)
    write(dir, 'api/app.php', '<?php // changed by Formy\n')
    commit('change an upstream file')
    const realGrep = execFileSync('bash', ['-c', 'command -v grep'], { encoding: 'utf8' }).trim()
    const bin = temporaryDirectory()
    // Only the allowlist filter reads its patterns from a file (-f).
    write(bin, 'grep', `#!/usr/bin/env bash\nfor a in "$@"; do case "$a" in -*f*) echo "grep: simulated failure" >&2; exit 2 ;; esac; done\nexec '${realGrep}' "$@"\n`)
    chmodSync(join(bin, 'grep'), 0o755)
    const result = checkPatches(dir, { PATH: `${bin}:${process.env.PATH}` })
    expect(result.status, result.output).toBe(2)
    expect(result.output).not.toContain('check-patches: OK')
    expect(result.stderr).toContain('filtering the changed upstream files against the allowlist failed')
  })

  // Read as lines, "README.md\n.gitattributes" would be two allowlisted paths.
  it('fails, never "OK", on a changed upstream path with a newline in its name', () => {
    const odd = 'README.md\n.gitattributes'
    const upstream = temporaryDirectory()
    git(upstream, 'init', '-q', '-b', 'main')
    write(upstream, odd, 'upstream\n')
    git(upstream, 'add', '-A')
    git(upstream, 'commit', '-q', '-m', 'upstream')
    const pin = git(upstream, 'rev-parse', 'HEAD')
    const dir = temporaryDirectory()
    git(dir, 'init', '-q', '-b', 'main')
    git(dir, 'fetch', '-q', upstream, 'main')
    git(dir, 'reset', '-q', '--hard', 'FETCH_HEAD')
    write(dir, odd, 'changed by Formy\n')
    write(dir, 'UPSTREAM.md', `- Pinned commit: \`${pin}\`\n`)
    write(dir, 'PATCHES.md', '# Patches\n')
    write(dir, 'scripts/check-patches.sh', read('scripts/check-patches.sh'))
    git(dir, 'add', '-A')
    git(dir, 'commit', '-q', '-m', 'formy')
    const result = checkPatches(dir)
    expect(result.status, result.output).toBe(2)
    expect(result.output).not.toContain('check-patches: OK')
    expect(result.stderr).toContain('has a newline in its name')
  })
})

describe('the pre-push hook refuses a push the patches guard cannot check', () => {
  function hookRepository(fetched: boolean) {
    const repo = formy(fetched)
    write(repo.dir, 'scripts/hooks/pre-push', read('scripts/hooks/pre-push'))
    write(repo.dir, 'scripts/allowlist-patch.sh', '#!/usr/bin/env bash\nexit 0\n')
    write(repo.dir, 'scripts/auto-allowlist-patches.sh', 'exit 0\n')
    for (const script of ['scripts/hooks/pre-push', 'scripts/allowlist-patch.sh']) chmodSync(join(repo.dir, script), 0o755)
    const tip = repo.commit('hook tooling')
    return { ...repo, tip }
  }

  // A branch push skips the main gate and goes straight to the patches guard.
  const push = (dir: string, sha: string) => spawnSync('bash', ['scripts/hooks/pre-push', 'origin', dir], {
    cwd: dir, encoding: 'utf8', input: `refs/heads/work ${sha} refs/heads/feature ${'0'.repeat(40)}\n`, env: fixtureEnv(),
  })

  it('lets a branch through when the guard can compare and finds nothing', () => {
    const { dir, tip } = hookRepository(true)
    const result = push(dir, tip)
    expect(result.status, `${result.stdout}${result.stderr}`).toBe(0)
  })

  it('blocks it when the pinned commit is missing, and says how to fetch it', () => {
    const { dir, tip } = hookRepository(false)
    const result = push(dir, tip)
    expect(result.status, `${result.stdout}${result.stderr}`).not.toBe(0)
    expect(result.stderr).toContain('is not a commit in this repository')
    expect(result.stderr).toContain('git fetch upstream')
  })
})

describe('scripts/allowlist-patch.sh does not call a guard that cannot compare "clean"', () => {
  function allowlistRepository(fetched: boolean) {
    const repo = formy(fetched)
    write(repo.dir, 'scripts/allowlist-patch.sh', read('scripts/allowlist-patch.sh'))
    chmodSync(join(repo.dir, 'scripts/allowlist-patch.sh'), 0o755)
    repo.commit('allowlist tooling')
    return repo
  }
  const allowlist = (dir: string) => spawnSync('bash', ['scripts/allowlist-patch.sh', 'Fixture seam', 'Because'], {
    cwd: dir, encoding: 'utf8', env: fixtureEnv(),
  })

  it('reports a clean tree as clean', () => {
    const { dir } = allowlistRepository(true)
    const result = allowlist(dir)
    expect(result.status, `${result.stdout}${result.stderr}`).toBe(0)
    expect(result.stdout).toContain('nothing to do')
  })

  it('fails with the guard\'s reason when the pinned commit is missing', () => {
    const { dir } = allowlistRepository(false)
    const result = allowlist(dir)
    expect(result.status, `${result.stdout}${result.stderr}`).toBe(2)
    expect(result.stdout).not.toContain('nothing to do')
    expect(result.stderr).toContain('git fetch upstream')
  })
})
