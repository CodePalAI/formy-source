import { execFileSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { entryDigests, historyReplay, loadVersionEntries } from '../../scripts/seo/lastmod-git-history.mjs'

const TRAILER = 'Lastmod-Neutral: true'
const roots: string[] = []

afterAll(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true })
})

afterEach(() => {
  vi.unstubAllEnvs()
})

function temporary(prefix: string) {
  const root = mkdtempSync(join(tmpdir(), prefix))
  roots.push(root)
  return root
}

// A history with what both `git log` replays have to get right: merges
// TREESAME to either parent, to both and to neither, commits on two branches
// with equal dates, a second root merged in, a deletion and re-add, a
// mode-only change, a neutral commit, and a blob bigger than one pipe read.
function historyRepository() {
  const root = temporary('formy-lastmod-replay-')
  const git = (args: string[], date?: string) => execFileSync('git', [
    '-c', 'user.name=Replay fixture', '-c', 'user.email=replay-fixture@example.test',
    '-c', `core.hooksPath=${join(root, 'no-hooks')}`, '-c', 'commit.gpgsign=false', ...args,
  ], {
    cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, ...(date ? { GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date } : {}) },
  }).trim()
  const write = (path: string, text: string) => {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), text)
  }
  const catalog = (entries: Record<string, number>, spacing?: number) =>
    write('client/data/catalog.json', `${JSON.stringify(Object.fromEntries(
      Object.entries(entries).map(([key, version]) => [key, { title: `${key} ${version}` }]),
    ), null, spacing)}\n`)
  const commit = (message: string, day: number) => {
    git(['add', '-A'])
    git(['commit', '-q', '--allow-empty', '-m', message], `2024-02-${String(day).padStart(2, '0')}T09:00:00Z`)
    return git(['rev-parse', 'HEAD'])
  }
  const merge = (branch: string, day: number, resolved: () => void, extra: string[] = []) => {
    try {
      git(['merge', '-q', '--no-ff', '--no-commit', ...extra, branch])
    } catch {
      // A conflict: the resolution below finishes the merge.
    }
    resolved()
    return commit(`merge ${branch}`, day)
  }

  git(['init', '-q', '-b', 'main'])
  catalog({ alpha: 1, beta: 1 })
  write('client/pages/home.vue', '<template>home</template>\n')
  write('client/data/script.sh', 'echo one\n')
  write('docs/readme.md', 'readme\n')
  commit('root', 1)
  catalog({ alpha: 2, beta: 1 })
  commit('alpha 2', 2)

  git(['checkout', '-q', '-b', 'side'])
  write('client/pages/home.vue', '<template>home side</template>\n')
  commit('side: home', 3)
  catalog({ alpha: 2, beta: 7 })
  commit('side: beta 7', 4)

  git(['checkout', '-q', 'main'])
  write('client/data/notes.txt', 'notes\n')
  commit('main: notes', 3)
  catalog({ alpha: 3, beta: 1 })
  commit('main: alpha 3', 4)
  // catalog.json differs from both parents; home.vue matches side, notes.txt main.
  merge('side', 5, () => catalog({ alpha: 3, beta: 7 }))

  catalog({ alpha: 3, beta: 7 }, 2)
  commit(`reformat\n\n${TRAILER}`, 6)
  rmSync(join(root, 'client/data/notes.txt'))
  commit('drop notes', 7)
  write('client/data/notes.txt', 'notes again\n')
  commit('notes again', 8)
  chmodSync(join(root, 'client/data/script.sh'), 0o755)
  git(['update-index', '--chmod=+x', 'client/data/script.sh'])
  commit('script: executable', 9)
  // Multi-byte text across many pipe reads.
  write('client/data/big.json', `${JSON.stringify(Object.fromEntries(
    Array.from({ length: 4000 }, (_, index) => [`entry-${index}`, { title: `רשומה ${index} ${'א'.repeat(index % 23)}` }]),
  ), null, 2)}\n`)
  commit('big catalog', 9)

  git(['checkout', '-q', '--orphan', 'other'])
  git(['rm', '-rfq', '.'])
  catalog({ gamma: 1 })
  write('client/other.txt', 'other root\n')
  commit('other root', 4)
  git(['checkout', '-q', 'main'])
  merge('other', 10, () => catalog({ alpha: 3, beta: 7, gamma: 1 }, 2), ['--allow-unrelated-histories'])
  write('docs/readme.md', 'readme 2\n')
  commit('docs', 11)

  // `git show` output as the generator reads it, untrimmed; null where it fails.
  const show = (sha: string, path: string) => {
    try {
      return execFileSync('git', ['show', `${sha}:${path}`], { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] })
    } catch {
      return null
    }
  }

  return { root, git, show }
}

const gitLog = (git: (args: string[]) => string, path: string) => git([
  'log', '--format=%H %cI', '--invert-grep', '--fixed-strings', `--grep=${TRAILER}`, '--', path,
]).split('\n').filter(Boolean).map((line) => {
  const [sha, iso] = line.split(' ')
  return { sha, iso }
})

// `git log --full-history --parents --topo-order --reverse`, read as the
// generator reads it, with `grep` for the trailer.
const gitVersions = (git: (args: string[]) => string, path: string, config: string[] = []) => {
  const fields = git([
    ...config, 'log', '--format=%H%x00%P%x00%cI%x00%B%x00', '--full-history', '--parents', '--topo-order', '--reverse', '--', path,
  ]).split('\0')
  const versions = []
  for (let index = 0; index + 3 < fields.length; index += 4) {
    versions.push({
      sha: fields[index].trim(),
      parents: fields[index + 1].trim().split(' ').filter(Boolean),
      iso: fields[index + 2].trim(),
      grep: fields[index + 3].includes(TRAILER),
    })
  }
  return versions
}

const gitEntries = (show: (sha: string, path: string) => string | null, sha: string, path: string, parserName: string) => {
  const source = show(sha, path)
  return source === null ? null : entryDigests(parserName, source)
}

const pairs = (entries: Map<string, string> | null | undefined) => (entries ? [...entries] : entries)

// Every case drives real git subprocesses: about 30 to build the history, then
// whole-history reads. On a loaded machine each spawn can take seconds, and the
// unit project's 5 s default failed half the preflight passes on 2026-10-15.
describe('sitemap lastmod git history replay', { timeout: 60_000 }, () => {
  let repository: ReturnType<typeof historyRepository>
  beforeAll(() => {
    repository = historyRepository()
  }, 60_000)

  const paths = [
    'client/data/catalog.json', 'client/pages/home.vue', 'client/data/script.sh', 'client/data/notes.txt',
    'client/data/big.json', 'client/other.txt', 'docs/readme.md',
    'client', 'client/data', 'client/pages', 'docs',
    'client/missing.txt', 'client/dat', 'missing',
  ]

  it('lists exactly what `git log -- <path>` lists, in the same order, for files and directories', () => {
    const { root, git } = repository
    const { log } = historyReplay({ repoRoot: root, trailer: TRAILER })
    const ties = paths.some(path => gitLog(git, path).some((entry, index, log) => index && log[index - 1].iso === entry.iso))
    expect(ties, 'the fixture has commits with equal dates in one log').toBe(true)

    for (const path of paths) {
      expect(log(path), path).toEqual(gitLog(git, path))
    }
    expect(gitLog(git, 'client/data/catalog.json').length).toBeGreaterThan(4)
  })

  it('lists exactly the versions `git log --full-history --parents --topo-order --reverse` lists, in the same order', () => {
    const { root, git } = repository
    const { versions } = historyReplay({ repoRoot: root, trailer: TRAILER })
    const expectGitParity = (config: string[]) => {
      for (const path of paths) {
        expect(versions(path), `${config.join(' ')} -- ${path}`).toEqual(gitVersions(git, path, config))
      }
    }

    // git walks differently with a commit-graph file (generation numbers) and
    // without one (CI's fresh checkouts); both list the same.
    expectGitParity(['-c', 'core.commitGraph=false'])
    git(['commit-graph', 'write', '--reachable'])
    try {
      expectGitParity([])
    } finally {
      rmSync(join(root, '.git/objects/info/commit-graph'), { force: true })
    }

    // Merges whose parents were rewritten: past TREESAME commits to one
    // listed ancestor, and past the second root, which lacks the file.
    const parentsOf = (sha: string) => git(['rev-list', '--parents', '-n', '1', sha]).split(' ').slice(1)
    const rewritten = gitVersions(git, 'docs/readme.md').filter(({ sha, parents }) => parentsOf(sha).length === 2 && parents.length === 1)
    expect(rewritten.length, 'merges of docs/readme.md with one rewritten parent').toBe(2)
    expect(gitVersions(git, 'client/data/catalog.json').some(({ grep }) => grep), 'a neutral version').toBe(true)
  })

  it('leaves wildcard, magic and non-literal paths to git', () => {
    const { log, versions } = historyReplay({ repoRoot: repository.root, trailer: TRAILER })

    for (const path of ['client/data/*.json', 'client/pages/[slug].vue', ':(glob)client/**', '.', 'client/./data', 'client/', '']) {
      expect(log(path), path).toBeNull()
      expect(versions(path), path).toBeNull()
    }
  })

  it('leaves everything to git when git cannot run', () => {
    vi.stubEnv('PATH', '')
    const { log, versions } = historyReplay({ repoRoot: repository.root, trailer: TRAILER })

    expect(log('client/data/catalog.json')).toBeNull()
    expect(versions('client/data/catalog.json')).toBeNull()
  })

  describe('version entries', () => {
    const versionsOf = (git: (args: string[]) => string, path: string) =>
      git(['log', '--full-history', '--format=%H', '--', path]).split('\n').filter(Boolean)

    // keyedCatalog keeps each entry's text as written, whitespace and all.
    const sourcesOf = (git: (args: string[]) => string) => [
      { path: 'client/data/catalog.json', parserName: 'json' },
      { path: 'client/data/catalog.json', parserName: 'keyedCatalog' },
      { path: 'client/data/big.json', parserName: 'json' },
      { path: 'client/data/big.json', parserName: 'keyedCatalog' },
      // Not JSON at all, and deleted in between: no entries.
      { path: 'client/data/notes.txt', parserName: 'json' },
    ].map(source => ({
      ...source,
      versions: [...versionsOf(git, source.path), ...versionsOf(git, 'docs')].map(sha => ({ sha })),
    }))

    const expectGitParity = (lookup: Awaited<ReturnType<typeof loadVersionEntries>>) => {
      const { git, show } = repository
      let compared = 0
      for (const { path, parserName, versions } of sourcesOf(git)) {
        for (const { sha } of versions) {
          expect(pairs(lookup(sha, path, parserName)), `${sha}:${path}`).toEqual(pairs(gitEntries(show, sha, path, parserName)))
          compared++
        }
      }
      return compared
    }

    it('reads every version through one batch, exactly as `git show` and the parser would', async () => {
      const { root, git } = repository
      vi.stubEnv('FORMY_SITEMAP_LASTMOD_CACHE', 'off')

      const lookup = await loadVersionEntries({ repoRoot: root, sources: sourcesOf(git) })

      expect(expectGitParity(lookup)).toBeGreaterThan(20)
      const big = git(['rev-parse', 'HEAD'])
      expect(lookup(big, 'client/data/big.json', 'json')?.size).toBe(4000)
      expect(lookup(big, 'client/data/big.json', 'keyedCatalog')?.size).toBe(4000)
      expect(lookup(big, 'client/data/notes.txt', 'json')).toBeNull()
      expect(lookup(big, 'client/data/catalog.json', 'slugArray'), 'a parser that was not requested').toBeUndefined()
    })

    it('caches each blob’s entries by blob id, reads them back, and ignores a damaged file', async () => {
      const { root, git } = repository
      const cache = temporary('formy-lastmod-replay-cache-')
      vi.stubEnv('FORMY_SITEMAP_LASTMOD_CACHE', cache)

      expectGitParity(await loadVersionEntries({ repoRoot: root, sources: sourcesOf(git) }))
      const [dir] = readdirSync(cache)
      const head = git(['rev-parse', 'HEAD'])
      const blob = git(['rev-parse', `${head}:client/data/catalog.json`])
      const file = join(cache, dir, `json-${blob}.json`)
      expect(existsSync(file)).toBe(true)

      writeFileSync(file, JSON.stringify([['planted', 'digest']]))
      const planted = await loadVersionEntries({ repoRoot: root, sources: sourcesOf(git) })
      expect(pairs(planted(head, 'client/data/catalog.json', 'json'))).toEqual([['planted', 'digest']])

      writeFileSync(file, '{"not": "pairs"')
      expectGitParity(await loadVersionEntries({ repoRoot: root, sources: sourcesOf(git) }))
    })

    it('writes no cache when it is off', async () => {
      const { root, git } = repository
      const parent = temporary('formy-lastmod-replay-nocache-')
      vi.stubEnv('XDG_CACHE_HOME', parent)
      vi.stubEnv('FORMY_SITEMAP_LASTMOD_CACHE', 'off')

      await loadVersionEntries({ repoRoot: root, sources: sourcesOf(git) })

      expect(readdirSync(parent)).toEqual([])
    })

    it('answers nothing when git cannot run, so every version is read the old way', async () => {
      const { root, git } = repository
      const sources = sourcesOf(git)
      vi.stubEnv('FORMY_SITEMAP_LASTMOD_CACHE', 'off')
      vi.stubEnv('PATH', '')

      const lookup = await loadVersionEntries({ repoRoot: root, sources })

      expect(lookup(sources[0].versions[0].sha, sources[0].path, 'json')).toBeUndefined()
    })
  })
})
