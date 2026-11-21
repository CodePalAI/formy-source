import { execFileSync, spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

// Each case runs the real script over a scratch repository: git archive, tar
// and gzip twice. That outlasts the unit default on a loaded machine.
vi.setConfig({ testTimeout: 60_000 })

const SCRIPT = readFileSync(resolve(__dirname, '../../../scripts/build-public-source-archive.sh'), 'utf8')
const VERSION = 'fixture'
const BASENAME = `formy-source-${VERSION}`
const scratch: string[] = []

afterEach(() => {
  for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function temporaryDirectory() {
  const dir = mkdtempSync(join(tmpdir(), 'formy-public-source-'))
  scratch.push(dir)
  return dir
}

function cleanEnv(extra: Record<string, string> = {}) {
  const env: Record<string, string | undefined> = { ...process.env }
  for (const name of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_COMMON_DIR', 'GIT_OBJECT_DIRECTORY', 'GIT_PREFIX']) {
    delete env[name]
  }
  return { ...env, ...extra }
}

const PRIVATE = [
  'ops/signing-service/owner-guide.md',
  'ops/signing-service/runbooks/break-glass.md',
  'ops/signing-service/compliance/record.md',
  'ops/signing-service/legal-drafts/terms.md',
  'docs/growth/partner-program.md',
  'docs/seo/brief.md',
  'infra/terraform/main.tf',
  '.github/workflows/deploy-prod.yml',
  'plan-roadmap.prompt.md',
]

const PUBLIC = [
  'LICENSE',
  'api/app/Http/Kernel.php',
  'client/app.vue',
  'services/docs-engine/app/main.py',
  'scripts/build-public-source-archive.sh',
  'docs/guide.md',
  'docs/security/information-security-policy.md',
  'docs/compliance/form-101-2028/README.md',
]

function repository() {
  const dir = temporaryDirectory()
  const write = (path: string, content: string) => {
    mkdirSync(dirname(join(dir, path)), { recursive: true })
    writeFileSync(join(dir, path), content)
  }
  for (const path of [...PRIVATE, ...PUBLIC]) write(path, `${path}\n`)
  write('scripts/build-public-source-archive.sh', SCRIPT)
  const git = (...args: string[]) => execFileSync('git', [
    '-c', 'user.name=Source fixture', '-c', 'user.email=source-fixture@example.test',
    '-c', `core.hooksPath=${join(dir, 'no-hooks')}`, '-c', 'commit.gpgsign=false', ...args,
  ], { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env: cleanEnv() })
  git('init', '-q', '-b', 'main')
  git('add', '-A')
  git('commit', '-q', '-m', 'fixture')
  return dir
}

function build(dir: string, env: Record<string, string> = {}) {
  const out = join(dir, 'dist/source')
  const result = spawnSync('bash', ['scripts/build-public-source-archive.sh', out, VERSION], {
    cwd: dir, encoding: 'utf8', env: cleanEnv(env), timeout: 30_000,
  })
  const archive = join(out, `${BASENAME}.tar.gz`)
  const entries = existsSync(archive)
    ? execFileSync('tar', ['-tzf', archive], { encoding: 'utf8' }).split('\n')
      .filter(Boolean).map(entry => entry.replace(`${BASENAME}/`, '').replace(/\/$/, ''))
    : []
  return { status: result.status, output: `${result.stdout}${result.stderr}`, archive, entries }
}

describe('scripts/build-public-source-archive.sh', () => {
  it('keeps operational-security and growth documents out of the public archive', () => {
    const { status, output, entries } = build(repository())
    expect(status, output).toBe(0)
    for (const path of PRIVATE) expect(entries, path).not.toContain(path)
    for (const top of ['ops', 'docs/growth', 'infra', '.github']) {
      expect(entries.filter(entry => entry === top || entry.startsWith(`${top}/`)), top).toEqual([])
    }
    for (const path of [...PUBLIC, 'SOURCE-RELEASE.txt']) expect(entries, path).toContain(path)
  })

  it('refuses to publish, and leaves no archive, when an excluded path survives into it', () => {
    // An rm that silently keeps ops/ stands in for any step that lets an
    // excluded path through: the check reads the finished archive.
    const dir = repository()
    const bin = join(dir, 'fake-bin')
    mkdirSync(bin)
    writeFileSync(join(bin, 'rm'), '#!/bin/bash\nfor arg in "$@"; do case "$arg" in */ops) exit 0 ;; esac; done\nexec /bin/rm "$@"\n')
    chmodSync(join(bin, 'rm'), 0o755)
    const { status, output, archive } = build(dir, { PATH: `${bin}:${process.env.PATH}` })
    expect(status, output).toBe(1)
    expect(output).toContain('Refusing to publish: the source archive contains excluded paths:')
    expect(output).toContain('ops/signing-service/owner-guide.md')
    expect(existsSync(archive)).toBe(false)
  })

  it('never excludes what builds or runs the program', () => {
    const list = SCRIPT.match(/^EXCLUDED_PATHS=\(\n([\s\S]*?)\n\)$/m)?.[1] ?? ''
    const paths = list.split('\n').map(line => line.trim()).filter(line => line && !line.startsWith('#'))
    expect(paths).toEqual(expect.arrayContaining(['ops', 'docs/growth', 'infra', '.github']))
    for (const path of paths) {
      expect(['api', 'client', 'services', 'scripts', 'docker', 'integrations'].some(code => path === code || path.startsWith(`${code}/`)), path)
        .toBe(path === 'client/node_modules')
    }
  })
})
