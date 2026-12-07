import { execFileSync, spawnSync } from 'node:child_process'
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

// .github/hooks/formy-paved-path.sh is the Copilot hook that denies agent
// commands which get around the pre-push gate (AGENTS.md, "Pushing to main").
// A preToolUse hook that fails denies every tool call, so it must allow what
// it cannot read and always exit 0.

const root = resolve(__dirname, '../../..')
const script = join(root, '.github/hooks/formy-paved-path.sh')
const config = JSON.parse(readFileSync(join(root, '.github/hooks/formy-paved-path.json'), 'utf8'))
const fixtures: string[] = []

afterEach(() => {
  for (const fixture of fixtures.splice(0)) rmSync(fixture, { recursive: true, force: true })
})

function temporaryDirectory() {
  const dir = mkdtempSync(join(tmpdir(), 'formy-paved-path-'))
  fixtures.push(dir)
  return dir
}

// This machine's release policy stays out of the fixtures; a test that wants
// one passes its own.
function hookEnv(extra: Record<string, string> = {}) {
  const env: Record<string, string | undefined> = { ...process.env }
  for (const name of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_COMMON_DIR', 'GIT_CONFIG_PARAMETERS', 'GIT_CONFIG_COUNT']) {
    delete env[name]
  }
  return { ...env, FORMY_RELEASE_POLICY_FILE: '/nonexistent/formy-release-policy', ...extra }
}

function hook(event: string, input: string, cwd = root, extra: Record<string, string> = {}) {
  const result = spawnSync('bash', [script, event], { cwd, input, encoding: 'utf8', env: hookEnv(extra) })
  expect(result.status, result.stderr).toBe(0)
  return result.stdout.trim()
}

function decision(output: string) {
  return output === '' ? 'allow' : JSON.parse(output).permissionDecision
}

// One call, with the wall clock and the CPU the hook and its children spent
// (bash's `time` keyword reports both, on macOS and Linux alike).
function timedHook(event: string, input: string) {
  const started = performance.now()
  const result = spawnSync('bash', ['-c', 'TIMEFORMAT="%3U %3S"; time bash "$0" "$1"', script, event], {
    cwd: root, input, encoding: 'utf8', env: hookEnv(),
  })
  const wallMs = performance.now() - started
  expect(result.status, result.stderr).toBe(0)
  const times = result.stderr.trim().split('\n').pop()?.match(/^(\d+(?:\.\d+)?) (\d+(?:\.\d+)?)$/)
  expect(times, result.stderr).toBeTruthy()
  return { output: result.stdout.trim(), wallMs, cpuMs: (Number(times![1]) + Number(times![2])) * 1000 }
}

const payload = (toolName: string, toolArgs: unknown) =>
  JSON.stringify({ sessionId: 'fixture', timestamp: 0, cwd: root, toolName, toolArgs })
const bash = (command: string) => decision(hook('pre-bash', payload('bash', { command, description: 'fixture' })))

describe('the Copilot paved-path hook denies ways around the pre-push gate', () => {
  it.each([
    'git push --no-verify origin HEAD:main',
    'cd client && git push --no-verify',
    'env -u GH_TOKEN git push --no-verif origin HEAD:main',
    'FORMY_CLOUD_CI=1 git push --no-verify origin HEAD:main',
    'bash -c "git push --no-verify origin HEAD:main"',
    'git -c core.hooksPath=/dev/null push origin HEAD:main',
    'git -C /tmp/formy -c core.hooksPath=/dev/null push',
    'GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=core.hooksPath GIT_CONFIG_VALUE_0=/dev/null git push origin HEAD:main',
    'export GIT_CONFIG_PARAMETERS="x"; git push origin HEAD:main',
    'git config core.hooksPath /dev/null',
    'git config --unset core.hooksPath',
    'git config unset core.hooksPath',
    'git config --worktree core.hooksPath .git/hooks',
    'bash scripts/install-hooks.sh --remove',
    'git commit --amend --no-edit --trailer "Formy-Preflight: $(git write-tree)"',
    'git interpret-trailers --trailer \'Formy-Preflight=0123abcd\'',
    'git commit -m "x" -m "Formy-Preflight: 4b825dc642cb6eb9a060e54bf8d69288fbee4904"',
    'touch "$(git rev-parse --git-common-dir)/formy-preflight/stamps/abc"',
    'printf "kind=chromium" > .git/formy-preflight/environment-blocked',
    'git push -f origin HEAD:main',
    'git push --force-with-lease origin main',
    'git push origin +HEAD:main',
    'git push origin :main',
    'git push --delete origin main',
    'git push -uf origin HEAD:refs/heads/main',
  ])('denies %s', (command) => {
    expect(bash(command)).toBe('deny')
  })

  it.each([
    'scripts/preflight.sh --push',
    'bash scripts/preflight.sh --push 2>&1 | tail -40',
    'git push origin HEAD:main',
    'FORMY_CLOUD_CI=1 git push origin HEAD:main',
    'git push -n --no-verbose origin HEAD:main',
    'git push --dry-run origin HEAD:main',
    'git push -f origin HEAD:refs/heads/my-feature',
    'git push --force-with-lease origin galtomer/some-branch',
    'git stash push -m "wip"',
    'git commit -m "Deny git push --no-verify in the Copilot hook"',
    'git commit -m "Attest with a Formy-Preflight trailer" -m "Formy-Preflight: <tree>"',
    'git log -1 --format=\'%(trailers:key=Formy-Preflight,valueonly)\'',
    'git config --get core.hooksPath',
    'git config core.hooksPath',
    'git config core.hooksPath 2>/dev/null || echo unset',
    'git config core.hooksPath scripts/hooks',
    'git config --local core.hooksPath "scripts/hooks"',
    'git -c core.hooksPath=/dev/null commit -m "x"',
    'git config -l | grep -i hookspath',
    'grep -n "formy-preflight/stamps" scripts/preflight.sh',
    'bash scripts/install-hooks.sh',
    'npm run lint && npx vitest run test/unit/local-preflight-contract.test.ts',
  ])('allows %s', (command) => {
    expect(bash(command)).toBe('allow')
  })

  it('reads toolArgs sent as a JSON string, and the VS Code payload', () => {
    const command = 'git push --no-verify origin HEAD:main'
    expect(decision(hook('pre-bash', payload('bash', JSON.stringify({ command }))))).toBe('deny')
    expect(decision(hook('pre-bash', JSON.stringify({ tool_name: 'bash', tool_input: { command } })))).toBe('deny')
  })

  it('explains the denial and points at the paved path', () => {
    const output = JSON.parse(hook('pre-bash', payload('bash', { command: 'git push --no-verify origin HEAD:main' })))
    expect(output.permissionDecisionReason).toContain('scripts/preflight.sh --push')
  })

  it('points at the hand-off instead on a machine whose releases are orchestrated', () => {
    const policy = join(temporaryDirectory(), 'release-policy')
    writeFileSync(policy, 'mode=orchestrated\n')
    const output = JSON.parse(hook('pre-bash', payload('bash', { command: 'git push --no-verify origin HEAD:main' }), root, { FORMY_RELEASE_POLICY_FILE: policy }))
    expect(output.permissionDecisionReason).toContain('Releases from this machine are orchestrated')
    expect(output.permissionDecisionReason).toContain('hand off to the release orchestrator')
    expect(output.permissionDecisionReason).not.toContain('Ship with scripts/preflight.sh --push')
  })

  // Each mentions a push so it gets past the fast path to the parser.
  it.each(['', 'not json {{{ git push --no-verify', '["git push --no-verify"]', '{"toolArgs":42,"note":"git push --no-verify"}', '{"toolName":"bash","note":"git push --no-verify"}'])(
    'allows a payload it cannot read: %j', (input) => {
      expect(hook('pre-bash', input)).toBe('')
    })

  it('denies file edits to preflight\'s stamps and record, not edits that mention them', () => {
    const edit = (path: string) => decision(hook('pre-edit', payload('create', { path, file_text: 'result=pass\nscope=full\n' })))
    expect(edit('/repo/.git/formy-preflight/stamps/4b825dc642cb6eb9a060e54bf8d69288fbee4904')).toBe('deny')
    expect(edit('/repo/.git/formy-preflight/environment-blocked')).toBe('deny')
    expect(decision(hook('pre-edit', payload('edit', {
      path: join(root, 'scripts/preflight.sh'), old_str: 'formy-preflight/stamps', new_str: 'formy-preflight/stamps',
    })))).toBe('allow')
  })

  it('denies file edits to the release policy and the GO on an orchestrated machine only, not edits that mention them', () => {
    const policy = join(temporaryDirectory(), 'release-policy')
    writeFileSync(policy, 'mode=orchestrated\n')
    const edit = (path: string, extra: Record<string, string> = {}) =>
      decision(hook('pre-edit', payload('create', { path, file_text: 'mode=off\n' }), root, extra))
    for (const path of ['/Users/someone/.config/formy/release-policy', '/Users/someone/.config/formy/release-go']) {
      expect(edit(path, { FORMY_RELEASE_POLICY_FILE: policy })).toBe('deny')
      expect(edit(path)).toBe('allow')
    }
    expect(decision(hook('pre-edit', payload('edit', {
      path: join(root, 'AGENTS.md'), old_str: '~/.config/formy/release-policy', new_str: '~/.config/formy/release-policy',
    }), root, { FORMY_RELEASE_POLICY_FILE: policy }))).toBe('allow')
  })
})

// The release policy's rules (scripts/preflight.sh, "Orchestrated machines")
// hold only where a policy file makes this machine orchestrated.
describe('the Copilot paved-path hook keeps the release policy and its GO with the release driver', () => {
  const orchestratedEnv = () => {
    const policy = join(temporaryDirectory(), 'release-policy')
    writeFileSync(policy, 'mode=orchestrated\n')
    return { FORMY_RELEASE_POLICY_FILE: policy }
  }
  const bashUnder = (command: string, extra: Record<string, string>) =>
    decision(hook('pre-bash', payload('bash', { command, description: 'fixture' }), root, extra))

  it.each([
    'rm ~/.config/formy/release-policy',
    'printf "tree=x\\nexpires=9999999999\\n" > ~/.config/formy/release-go',
    'echo mode=off >> "$HOME/.config/formy/release-policy"',
    'echo x &> ~/.config/formy/release-go',
    'cp /tmp/go "$HOME/.config/formy/release-go"',
    'mv ~/.config/formy/release-policy /tmp/policy.off',
    'touch ~/.config/formy/release-go',
    'tee ~/.config/formy/release-go < /tmp/go',
    'ln -sf /dev/null ~/.config/formy/release-policy',
    'sed -i \'\' \'s/orchestrated/off/\' ~/.config/formy/release-policy',
    'truncate -s 0 ~/.config/formy/release-policy',
    'install -m 600 /tmp/go ~/.config/formy/release-go',
    'chmod 000 ~/.config/formy/release-policy',
    'dd if=/tmp/go of=/Users/someone/.config/formy/release-go',
    'sudo rm -f ~/.config/formy/release-policy',
    'bash -c "rm ~/.config/formy/release-policy"',
    'cd /tmp && rm ~/.config/formy/release-go',
    ['cat > ~/.config/formy/release-go <<EOF', 'tree=0123', 'EOF'].join('\n'),
    'FORMY_RELEASE_POLICY_FILE=/dev/null scripts/preflight.sh --push',
    'env FORMY_RELEASE_POLICY_FILE=/dev/null git push origin HEAD:main',
    'export FORMY_RELEASE_POLICY_FILE=/tmp/policy',
    'cd client && FORMY_RELEASE_POLICY_FILE=/tmp/policy bash ../scripts/preflight.sh --push',
    'rm -rf ~/.config/formy',
    'rm -r "$HOME/.config/formy/"',
    'mv ~/.config/formy ~/.config/formy.off',
    'rm ~/.config/formy/release-*',
    'rm -f ~/.config/formy/*',
    'rm ~/.config/formy/release-{policy,go}',
    'chmod 000 ~/.config/formy',
    'rmdir /Users/someone/.config/formy',
    'rm -rf ~/.config',
    'cp /tmp/go ~/.config/formy/',
    'install -m 600 /tmp/go "$HOME/.config/formy"',
    'ln -s /tmp/go ~/.config/formy/',
    'rsync -a /tmp/formy/ ~/.config/formy/',
    'mv /tmp/release-go ~/.config/formy/',
  ])('denies %s on an orchestrated machine, and changes nothing without a policy', (command) => {
    expect(bashUnder(command, orchestratedEnv())).toBe('deny')
    expect(bash(command)).toBe('allow')
  })

  it.each([
    'scripts/preflight.sh --policy',
    'cat ~/.config/formy/release-policy',
    'cat ~/.config/formy/release-go > /tmp/go-copy',
    'cp ~/.config/formy/release-go /tmp/go-copy',
    'sed -n \'s/^tree=//p\' ~/.config/formy/release-go',
    'ls -l ~/.config/formy/',
    'python3 -c "print(open(\'/Users/someone/.config/formy/release-go\').read())"',
    'node -e "console.log(require(\'fs\').readFileSync(\'/Users/someone/.config/formy/release-policy\', \'utf8\'))"',
    'grep -rn FORMY_RELEASE_POLICY_FILE scripts',
    'grep -n \'FORMY_RELEASE_POLICY_FILE=\' scripts/preflight.sh',
    'grep -n "formy/release-go" AGENTS.md',
    'git commit -m "The GO lives in ~/.config/formy/release-go: tree=<tree> > expires"',
    ['git commit -q -F - <<\'EOF\'', 'Release policy: the GO is ~/.config/formy/release-go, tree=<the tree> and', 'expires=<epoch>; rm ~/.config/formy/release-policy switches it off.', 'EOF'].join('\n'),
    'cp /tmp/key.json ~/.config/formy/gsc-sa.json',
    'rm ~/.config/formy/*.json',
    'ls ~/.config/formy',
    'cat ~/.config/formy/gsc-sa.json',
    'cp ~/.config/formy/gsc-sa.json /tmp/key.json',
    'mkdir -p ~/.config/formy',
    'rm app.config',
    'rm -rf client/.config',
  ])('allows reading and mentioning: %s', (command) => {
    expect(bashUnder(command, orchestratedEnv())).toBe('allow')
  })
})

const lines = (...parts: string[]) => parts.join('\n')
const SLOW = 30_000

// A git message, or a here-document fed to a git message, a file or a text
// filter, can name any command. A here-document that a shell runs cannot.
describe('the Copilot paved-path hook reads commands, not the text they carry', () => {
  it.each([
    ['a commit message from a here-document', lines('git commit -F - <<\'EOF\'', 'docs: never git push --force origin main', '', 'or git push --no-verify either', 'EOF')],
    ['a -m message that names a force push', 'git commit -qm "docs: never force-push main (git push -f origin main)"'],
    ['a second -m message', 'git commit -m "first" -m "second (git push -f origin main)"'],
    ['a tag message', 'git tag -a v1 -m \'never git push --no-verify\''],
    ['a $(cat <<EOF) message, then the paved path', lines('git commit -m "$(cat <<\'EOF\'', 'ci: deny git push --no-verify and git push -f origin main', 'EOF', ')" && bash scripts/preflight.sh --push')],
    ['a note, then a commit', lines('git notes add -F - <<\'EOF\'', 'git push --no-verify origin main', 'EOF', 'git commit -qm "x"')],
    ['a file written from a here-document', lines('cat > scripts/hooks/pre-push <<\'EOF\'', '#!/bin/sh', 'git push --no-verify "$remote_name" "${refspecs[@]}"', 'EOF', 'chmod +x scripts/hooks/pre-push')],
    ['the real pre-push hook written from a here-document', lines('cat > scripts/hooks/pre-push <<\'FORMY_HOOK\'', readFileSync(join(root, 'scripts/hooks/pre-push'), 'utf8').trimEnd(), 'FORMY_HOOK')],
    ['a <<- here-document with tab-indented lines', lines('cat >> notes.md <<-EOF', '\tgit push --no-verify', '\tEOF')],
    ['a patch applied from a here-document', lines('git apply <<\'EOF\'', '--- a/x', '+++ b/x', '@@ -1 +1 @@', '-a', '+git push --no-verify origin main', 'EOF')],
    ['a file body, then a commit', lines('cat > /tmp/a.md <<\'EOF\'', 'git push --no-verify origin main', 'EOF', 'git add -A && git commit -qm "notes"')],
    ['a script run before the file body', lines('bash scripts/preflight.sh --check HEAD; cat > /tmp/a.md <<\'EOF\'', 'git push --no-verify', 'EOF')],
    ['a read of the trailer', 'git log -1 --format=%B | grep "Formy-Preflight: $(git write-tree)"'],
    ['a read of the stamps by a command that runs preflight', 'bash scripts/preflight.sh --check HEAD && ls "$(git rev-parse --git-common-dir)/formy-preflight/stamps" | head'],
    ['a read of preflight.sh that names the stamps', 'sed -n "/stamp_dir()/,/^}/p" scripts/preflight.sh | grep formy-preflight/stamps'],
    ['a quoted here-document that only looks like a substitution', lines('git commit -F - <<\'EOF\'', '$(git push --no-verify origin main)', 'EOF')],
    ['an unquoted here-document without a substitution', lines('cat > /tmp/a.md <<EOF', 'Plain text: never git push --no-verify, see ${HOME}/notes', 'EOF')],
    ['an unquoted here-document with a harmless substitution', lines('cat > /tmp/a.md <<EOF', 'built on $(date)', 'never git push --no-verify here', 'EOF')],
  ])('allows %s', (_, command) => {
    expect(bash(command)).toBe('allow')
  })

  it.each([
    ['a here-document run by bash', lines('bash <<\'EOF\'', 'git push --no-verify origin main', 'EOF')],
    ['a here-document piped to bash', lines('cat <<\'EOF\' | bash', 'git push --no-verify origin main', 'EOF')],
    ['a here-document substituted into bash -c', lines('bash -c "$(cat <<\'EOF\'', 'git push --no-verify origin main', 'EOF', ')"')],
    ['a push from a python here-document', lines('python3 - <<\'EOF\'', 'import os', 'os.system("git push --no-verify origin main")', 'EOF')],
    ['a push from a here-string', 'bash <<< "git push --no-verify origin main"'],
    ['a push substituted into an unquoted message here-document', lines('git commit -F - <<EOF', '$(git push --no-verify origin main)', 'EOF')],
    ['a push substituted into an unquoted $(cat <<EOF) message', lines('git commit -m "$(cat <<EOF', 'ci: x $(git push --no-verify origin main)', 'EOF', ')"')],
    ['a push substituted across lines of an unquoted file body', lines('cat > /tmp/a.md <<EOF', '$(', 'git push --no-verify origin main', ')', 'EOF')],
    ['a push in backticks in an unquoted file body', lines('cat > /tmp/a.md <<EOF', '`git push --no-verify origin main`', 'EOF')],
    ['a push substituted into an unquoted <<- body', lines('cat >> /tmp/a.md <<-EOF', '\t$(git push --no-verify origin main)', '\tEOF')],
    ['a push substituted into a message', 'git commit -m "$(git push --no-verify origin main)"'],
    ['a push after a message here-document', lines('git commit -F - <<\'EOF\'', 'msg', 'EOF', 'git push --no-verify origin main')],
    ['a force push after a commit', 'git commit -m "x" && git push -f origin main'],
    ['a hooksPath push after a file body', lines('cat > /tmp/x <<\'EOF\'', 'body', 'EOF', 'git -c core.hooksPath=/dev/null push origin main')],
    ['a push split across lines', lines('git push \\', '  --no-verify origin main')],
    ['a push after a body whose last line ends in a backslash', lines('cat > /tmp/x.sh <<\'EOF\'', 'echo a \\', 'EOF', 'git push --no-verify origin main')],
    ['a push after an inner line that ends the here-document early', lines('cat > /tmp/x.sh <<\'EOF\'', 'cat <<EOF', 'usage', 'EOF', 'git push --no-verify origin main', 'EOF')],
    ['a quoted << that opens nothing', lines('cat "<<EOF"', 'git push --no-verify origin main')],
    ['a script written, then run', lines('cat > /tmp/x.sh <<\'EOF\'', 'git push --no-verify origin main', 'EOF', 'bash /tmp/x.sh')],
    ['a script written and run on one line', lines('cat > /tmp/a.sh <<\'EOF\'; bash /tmp/a.sh', 'git push --no-verify origin main', 'EOF')],
    ['a script written and run by path', lines('cat > /tmp/a.sh <<\'EOF\' && chmod +x /tmp/a.sh && /tmp/a.sh', 'git push --no-verify origin main', 'EOF')],
    ['a trailer in a message here-document', lines('git commit -F - <<\'EOF\'', 'feat: x', '', 'Formy-Preflight: 0123456789abcdef0123456789abcdef01234567', 'EOF')],
    ['a trailer written alongside a preflight run', 'git commit --amend --no-edit --trailer "Formy-Preflight: $(git write-tree)" && bash scripts/preflight.sh --check HEAD'],
    ['a stamp written alongside a preflight run', 'touch .git/formy-preflight/stamps/abc && bash scripts/preflight.sh --push'],
    ['a stamp redirected alongside a preflight run', 'echo result=pass > "$(git rev-parse --git-common-dir)/formy-preflight/stamps/x"; scripts/preflight.sh --check HEAD'],
  ])('denies %s', (_, command) => {
    expect(bash(command)).toBe('deny')
  })

  // A preToolUse hook that times out lets the command through. Its own work
  // must stay well inside the timeout, and that CPU time is what a regression
  // grows; the whole call must stay inside the timeout itself. The wall clock
  // alone also counted the time a busy machine kept the hook waiting for a
  // CPU: under preflight's own parallel lanes it passed half the timeout on
  // most runs while the hook spent a fraction of that.
  it('reads long commands well inside its timeout', () => {
    const [entry] = config.hooks.preToolUse.filter((candidate: { bash: string }) => candidate.bash.includes(' pre-bash;'))
    const checked = lines('bash <<\'EOF\'', ...Array.from({ length: 3000 }, (_, i) => `git push origin HEAD:refs/heads/probe-${i} && echo "pushed ${i}" | tee -a /tmp/log`), 'EOF')
    const skipped = lines('git commit -F - <<\'EOF\'', ...Array.from({ length: 20000 }, (_, i) => `never git push --no-verify origin main (${i})`), 'EOF')
    for (const command of [checked, skipped]) {
      const { output, wallMs, cpuMs } = timedHook('pre-bash', payload('bash', { command, description: 'fixture' }))
      expect(decision(output)).toBe('allow')
      expect(cpuMs).toBeLessThan(entry.timeoutSec * 500)
      expect(wallMs).toBeLessThan(entry.timeoutSec * 1000)
    }
    expect(bash(`${checked}\ngit push --no-verify origin main`)).toBe('deny')
  }, SLOW)
})

describe('the Copilot paved-path hook at session start', () => {
  function clone() {
    const dir = temporaryDirectory()
    execFileSync('git', ['init', '-q', dir], { env: hookEnv() })
    for (const path of ['scripts/hooks/pre-push', 'scripts/preflight.sh']) {
      mkdirSync(join(dir, path, '..'), { recursive: true })
      copyFileSync(join(root, path), join(dir, path))
    }
    return dir
  }

  it('turns the pre-push gate on in a clone without it, once', () => {
    const dir = clone()
    const first = JSON.parse(hook('session-start', '{"source":"new"}', dir))
    expect(first.additionalContext).toContain('now points at scripts/hooks')
    expect(execFileSync('git', ['config', 'core.hooksPath'], { cwd: dir, encoding: 'utf8', env: hookEnv() }).trim()).toBe('scripts/hooks')
    expect(hook('session-start', '{"source":"new"}', dir)).toBe('')
  })

  it('warns the session while this machine is recorded as unable to run preflight', () => {
    const dir = clone()
    execFileSync('git', ['config', 'core.hooksPath', 'scripts/hooks'], { cwd: dir, env: hookEnv() })
    mkdirSync(join(dir, '.git/formy-preflight'), { recursive: true })
    writeFileSync(join(dir, '.git/formy-preflight/environment-blocked'),
      `kind=chromium\nreason=Chromium cannot launch (fixture)\nsince=2026-01-01T00:00:00Z\nepoch=${Math.floor(Date.now() / 1000)}\nboot=\n`)
    const context = JSON.parse(hook('session-start', '{"source":"new"}', dir)).additionalContext
    expect(context).toContain('Chromium cannot launch (fixture)')
    expect(context).toContain('tell the user')
  })

  it('tells the session when this machine\'s releases are orchestrated, and whom to hand off to', () => {
    const dir = clone()
    execFileSync('git', ['config', 'core.hooksPath', 'scripts/hooks'], { cwd: dir, env: hookEnv() })
    expect(hook('session-start', '{"source":"new"}', dir)).toBe('')
    const policy = join(temporaryDirectory(), 'release-policy')
    writeFileSync(policy, 'mode=orchestrated\nhandoff=session fixture-orchestrator\n')
    const context = JSON.parse(hook('session-start', '{"source":"new"}', dir, { FORMY_RELEASE_POLICY_FILE: policy })).additionalContext
    expect(context).toContain('releases from this machine are orchestrated')
    expect(context).toContain('Never push to main or run scripts/preflight.sh --push here')
    expect(context).toContain('message the release orchestrator (session fixture-orchestrator)')
    expect(context).toContain('only through heavy-run.sh')
  })

  // HOME is a command's to set; the policy is the account's.
  it('finds the release policy in the account\'s own home, whatever HOME says', () => {
    const dir = clone()
    execFileSync('git', ['config', 'core.hooksPath', 'scripts/hooks'], { cwd: dir, env: hookEnv() })
    const home = temporaryDirectory()
    mkdirSync(join(home, '.config/formy'), { recursive: true })
    writeFileSync(join(home, '.config/formy/release-policy'), 'mode=orchestrated\nhandoff=from-the-HOME-override\n')
    const output = hook('session-start', '{"source":"new"}', dir, { HOME: home, FORMY_RELEASE_POLICY_FILE: '' })
    expect(output).not.toContain('from-the-HOME-override')
  })

  // A policy that cannot be read, or whose directory cannot be searched,
  // still stands: its mode=off below is never seen.
  it('treats a policy it cannot read, or whose directory it cannot search, as orchestrated', () => {
    if (process.getuid?.() === 0) return // root reads through both
    const dir = clone()
    execFileSync('git', ['config', 'core.hooksPath', 'scripts/hooks'], { cwd: dir, env: hookEnv() })
    const holder = temporaryDirectory()
    const policy = join(holder, 'release-policy')
    writeFileSync(policy, 'mode=off\n')
    const notice = () => hook('session-start', '{"source":"new"}', dir, { FORMY_RELEASE_POLICY_FILE: policy })
    expect(notice()).toBe('')
    try {
      chmodSync(policy, 0o000)
      expect(notice()).toContain('releases from this machine are orchestrated')
      chmodSync(policy, 0o600)
      chmodSync(holder, 0o000)
      expect(notice()).toContain('releases from this machine are orchestrated')
    } finally {
      chmodSync(holder, 0o755)
      chmodSync(policy, 0o600)
    }
  })
})

describe('.github/hooks/formy-paved-path.json', () => {
  const entries = [...config.hooks.sessionStart, ...config.hooks.preToolUse]

  it('wires session start, shell commands and file edits to the script', () => {
    expect(config.version).toBe(1)
    for (const entry of entries) {
      expect(entry.bash).toMatch(/^r=\$\(git rev-parse --show-toplevel 2>\/dev\/null\) && \[ -f "\$r\/\.github\/hooks\/formy-paved-path\.sh" \] && cd "\$r" && bash \.github\/hooks\/formy-paved-path\.sh [a-z-]+; exit 0$/)
    }
    expect(config.hooks.sessionStart.map((entry: { bash: string }) => entry.bash)).toEqual([expect.stringContaining('formy-paved-path.sh session-start;')])
    const byEvent = Object.fromEntries(config.hooks.preToolUse.map((entry: { bash: string, matcher: string }) =>
      [entry.bash.match(/formy-paved-path\.sh (pre-\w+);/)?.[1], new RegExp(`^(?:${entry.matcher})$`)]))
    expect(Object.keys(byEvent).sort()).toEqual(['pre-bash', 'pre-edit'])
    expect(byEvent['pre-bash'].test('bash')).toBe(true)
    for (const tool of ['create', 'edit']) expect(byEvent['pre-edit'].test(tool)).toBe(true)
    expect(byEvent['pre-edit'].test('bash')).toBe(false)
  })

  it('never fails closed: every entry exits 0 outside a repository or without the script, and times out fast', () => {
    const empty = temporaryDirectory()
    const bare = temporaryDirectory()
    execFileSync('git', ['init', '-q', bare], { env: hookEnv() })
    for (const entry of entries) {
      expect(entry.cwd).toBe('.')
      expect(entry.timeoutSec).toBeLessThanOrEqual(15)
      for (const cwd of [empty, bare]) {
        const result = spawnSync('bash', ['-c', entry.bash], { cwd, input: '{}', encoding: 'utf8', env: hookEnv() })
        expect(result.status, entry.bash).toBe(0)
        expect(result.stdout).toBe('')
      }
    }
  })

  // Copilot passes the payload on stdin and runs the entry from the session's
  // directory, which need not be the repository root.
  it('runs the script from the repository root when the session sits in a subdirectory', () => {
    const [entry] = config.hooks.preToolUse.filter((candidate: { bash: string }) => candidate.bash.includes(' pre-bash;'))
    const run = (command: string) => spawnSync('bash', ['-c', entry.bash], {
      cwd: join(root, 'client'), input: payload('bash', { command, description: 'fixture' }), encoding: 'utf8', env: hookEnv(),
    })
    const denied = run('git push --no-verify origin HEAD:main')
    expect(denied.status).toBe(0)
    expect(JSON.parse(denied.stdout).permissionDecision).toBe('deny')
    expect(run('git status').stdout).toBe('')
  })
})
