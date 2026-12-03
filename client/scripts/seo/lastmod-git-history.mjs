// Batched git reads for generate-sitemap-lastmod.mjs.
//
// The generator used to spawn one `git log -- <path>` per dated file (about
// 330), one `git log --full-history` per data file (about 10) and one
// `git show <sha>:<path>` per historical version of every data file (about
// 840). Each spawn maps the pack afresh, and under load, at
// background QoS, that costs seconds: a run took 30-45 minutes. The same
// answers come from a handful of processes here:
// - historyReplay: for any number of paths, from one `git log` of the commit
//   graph and one `git diff-tree --stdin` per top-level directory,
//   - log(path): `git log --format='%H %cI' --invert-grep --fixed-strings
//     --grep=<trailer> -- <path>`;
//   - versions(path): `git log --full-history --parents --topo-order --reverse
//     -- <path>`;
// - loadVersionEntries: every historical version a replayed data file needs,
//   through one `git cat-file --batch-check` and one streaming
//   `git cat-file --batch`, parsed once per blob and cached by blob id.
import { execFileSync, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

import { ENTRY_PARSERS } from './lastmod-entry-parsers.mjs'

const GIT_OUTPUT = { encoding: 'utf8', maxBuffer: 1024 * 1024 * 1024 }

// Entries are compared by text only, so a digest stands in for each entry's text.
const digest = text => createHash('sha256').update(text).digest('base64')

// One entry key → text digest map per version, or null when the source does not
// parse. The generator treats null and an empty map alike: no entries.
export function entryDigests(parserName, source) {
  try {
    const entries = ENTRY_PARSERS[parserName](source)
    return new Map([...entries].map(([key, text]) => [key, digest(text)]))
  } catch {
    return null
  }
}

// Answers, for any literal path, what the two `git log` calls below would, or
// null when the path needs git itself (pathspec magic, no usable git): the
// caller asks git then. `head` is the commit the walk starts from (HEAD unless
// a dry run dates another commit, as the squash manifest's do).
export function historyReplay({ repoRoot, trailer, head: headRev = 'HEAD' }) {
  let graph
  const changedByRoot = new Map()

  const git = (args, input) => execFileSync('git', args, {
    cwd: repoRoot,
    ...GIT_OUTPUT,
    input,
    stdio: [input === undefined ? 'ignore' : 'pipe', 'pipe', 'ignore'],
  })

  function loadGraph() {
    if (graph !== undefined) return graph
    graph = null
    try {
      const fields = git(['log', '--format=%H%x00%P%x00%ct%x00%cI%x00%B%x00', headRev]).split('\0')
      const commits = new Map()
      let head = null
      for (let index = 0; index + 4 < fields.length; index += 5) {
        const sha = fields[index].trim()
        const date = Number(fields[index + 2])
        const iso = fields[index + 3].trim()
        if (!sha || !iso || !Number.isFinite(date)) return graph
        head ??= sha
        commits.set(sha, {
          parents: fields[index + 1].trim().split(' ').filter(Boolean),
          date,
          iso,
          grep: fields[index + 4].includes(trailer),
        })
      }
      for (const { parents } of commits.values()) {
        if (parents.some(parent => !commits.has(parent))) return graph
      }
      if (head) graph = { head, commits }
    } catch {
      // No git, no HEAD: the caller asks git per path, as before.
    }
    return graph
  }

  // For every commit, per parent (or against nothing for a root commit), the
  // changed files under `root` and each of their directories.
  function loadChanged(root) {
    if (changedByRoot.has(root)) return changedByRoot.get(root)
    changedByRoot.set(root, null)
    const pairs = []
    const heads = []
    for (const [sha, { parents }] of graph.commits) {
      if (!parents.length) pairs.push(sha)
      for (const parent of parents) pairs.push(`${sha} ${parent}`)
      for (let count = Math.max(parents.length, 1); count > 0; count -= 1) heads.push(sha)
    }
    let tokens
    try {
      // --always prints every pair's commit id, also over an empty diff, so the
      // n-th header belongs to the n-th pair.
      tokens = git(
        ['diff-tree', '--stdin', '--always', '--root', '-r', '-z', '--name-only', '--no-renames', '--', root],
        `${pairs.join('\n')}\n`,
      ).split('\0')
    } catch {
      return null
    }
    const changed = new Map()
    let pair = -1
    let current = null
    for (const token of tokens) {
      if (token === heads[pair + 1]) {
        pair += 1
        current = new Set()
        if (!changed.has(token)) changed.set(token, [])
        changed.get(token).push(current)
        continue
      }
      if (!token) continue
      if (!current) return null
      current.add(token)
      for (let slash = token.indexOf('/'); slash !== -1; slash = token.indexOf('/', slash + 1)) {
        current.add(token.slice(0, slash))
      }
    }
    if (pair !== pairs.length - 1) return null
    changedByRoot.set(root, changed)
    return changed
  }

  function changesOf(relativePath) {
    // Wildcards, pathspec magic and paths git would normalize match more than
    // the literal path.
    if (!relativePath || /[*?[\]\\]/.test(relativePath) || relativePath.startsWith(':')
      || relativePath.split('/').some(segment => !segment || segment === '.' || segment === '..')) return null
    if (!loadGraph()) return null
    return loadChanged(relativePath.split('/')[0])
  }

  /**
   * `git log --format='%H %cI' --invert-grep --fixed-strings --grep=<trailer>
   * -- <path>` from HEAD, which lists what the path's history simplification
   * keeps:
   * - a commit is TREESAME when the path is unchanged against a parent (a root
   *   commit when it lacks the path). The walk then follows only the first such
   *   parent, and the commit is not listed;
   * - every other commit is listed, unless its message contains the trailer,
   *   and the walk follows all its parents;
   * - commits come out newest committer date first, in insertion order among
   *   equal dates.
   * The result is `[{ sha, iso }]` in git's order.
   */
  function log(relativePath) {
    const changed = changesOf(relativePath)
    if (!changed) return null

    const { head, commits } = graph
    const listed = []
    const queue = [{ sha: head, date: commits.get(head).date }]
    const seen = new Set([head])
    while (queue.length) {
      const { sha } = queue.shift()
      const commit = commits.get(sha)
      const diffs = changed.get(sha)
      let follow = commit.parents
      let treesame = !commit.parents.length && !diffs[0].has(relativePath)
      for (let index = 0; index < commit.parents.length; index += 1) {
        if (!diffs[index].has(relativePath)) {
          follow = [commit.parents[index]]
          treesame = true
          break
        }
      }
      for (const parent of follow) {
        if (seen.has(parent)) continue
        seen.add(parent)
        const date = commits.get(parent).date
        let at = queue.findIndex(entry => entry.date < date)
        if (at === -1) at = queue.length
        queue.splice(at, 0, { sha: parent, date })
      }
      if (!treesame && !commit.grep) listed.push({ sha, iso: commit.iso })
    }
    return listed
  }

  // git's --topo-order in graph order: from HEAD, a commit comes out once all
  // its children have, the most recently released one first.
  let topoOrder
  function topologicalOrder() {
    if (topoOrder) return topoOrder
    const { head, commits } = graph
    const children = new Map()
    for (const { parents } of commits.values()) {
      for (const parent of parents) children.set(parent, (children.get(parent) || 0) + 1)
    }
    topoOrder = []
    const stack = [head]
    while (stack.length) {
      const sha = stack.pop()
      for (const parent of commits.get(sha).parents) {
        const remaining = children.get(parent) - 1
        children.set(parent, remaining)
        if (remaining === 0) stack.push(parent)
      }
      topoOrder.push(sha)
    }
    return topoOrder
  }

  /**
   * `git log --full-history --parents --topo-order --reverse -- <path>`:
   * - a commit is TREESAME when the path is unchanged against every parent (a
   *   root commit when it lacks the path);
   * - every merge is listed, and every other commit that is not TREESAME;
   * - each parent is rewritten to its nearest listed commit: a TREESAME
   *   commit with one parent passes to that parent, and a TREESAME root commit
   *   drops out. Repeats are removed;
   * - parents come before their children, in git's order.
   * The result is `[{ sha, parents, iso, grep }]`, where grep says whether the
   * message contains the trailer.
   */
  function versions(relativePath) {
    const changed = changesOf(relativePath)
    if (!changed) return null

    const { commits } = graph
    const treesame = sha => changed.get(sha).every(diff => !diff.has(relativePath))
    const nearest = new Map()
    const rewrite = (start) => {
      const chain = []
      let sha = start
      let found = null
      while (sha) {
        if (nearest.has(sha)) {
          found = nearest.get(sha)
          break
        }
        chain.push(sha)
        const { parents } = commits.get(sha)
        if (parents.length > 1 || !treesame(sha)) {
          found = sha
          break
        }
        sha = parents[0]
      }
      for (const link of chain) nearest.set(link, found)
      return found
    }

    const listed = []
    const order = topologicalOrder()
    for (let index = order.length - 1; index >= 0; index -= 1) {
      const sha = order[index]
      const commit = commits.get(sha)
      if (commit.parents.length < 2 && treesame(sha)) continue
      listed.push({
        sha,
        parents: [...new Set(commit.parents.map(rewrite).filter(Boolean))],
        iso: commit.iso,
        grep: commit.grep,
      })
    }
    return listed
  }

  return { log, versions }
}

function cacheRoot() {
  const configured = process.env.FORMY_SITEMAP_LASTMOD_CACHE
  if (configured === 'off') return null
  if (configured) return configured
  return join(process.env.XDG_CACHE_HOME || join(homedir(), '.cache'), 'formy-sitemap-lastmod')
}

// A blob's parsed entries depend on nothing but the blob and the parser code,
// so they are kept per blob id, in a directory named for the parsers' source:
// shared by every worktree of the repository, never stale.
function entryCache() {
  const root = cacheRoot()
  if (!root) return { read: () => undefined, write: () => {} }
  const parsers = readFileSync(new URL('./lastmod-entry-parsers.mjs', import.meta.url))
  const dir = join(root, `entries-v1-${createHash('sha256').update(parsers).digest('hex').slice(0, 16)}`)
  let writable = true
  return {
    read(parserName, oid) {
      try {
        const pairs = JSON.parse(readFileSync(join(dir, `${parserName}-${oid}.json`), 'utf8'))
        if (pairs === null) return null
        if (Array.isArray(pairs) && pairs.every(pair => Array.isArray(pair) && pair.length === 2
          && typeof pair[0] === 'string' && typeof pair[1] === 'string')) return new Map(pairs)
      } catch {
        // Not cached yet, or unreadable: parse the blob again.
      }
      return undefined
    },
    write(parserName, oid, entries) {
      if (!writable) return
      const file = join(dir, `${parserName}-${oid}.json`)
      const temporary = `${file}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`
      try {
        mkdirSync(dir, { recursive: true })
        writeFileSync(temporary, JSON.stringify(entries && [...entries]))
        renameSync(temporary, file)
      } catch {
        writable = false
      }
    },
  }
}

// `<oid> blob <size>` per `<rev>:<path>` from one process; null for a path
// missing at that revision.
function blobIds(repoRoot, specs) {
  const out = execFileSync('git', ['cat-file', '--batch-check'], {
    cwd: repoRoot,
    ...GIT_OUTPUT,
    input: `${specs.join('\n')}\n`,
    stdio: ['pipe', 'pipe', 'ignore'],
  }).split('\n')
  const ids = new Map()
  specs.forEach((spec, index) => {
    const [oid, type] = (out[index] || '').split(' ')
    if (type === 'missing' || (type && type !== 'blob')) ids.set(spec, null)
    else if (type === 'blob' && /^[0-9a-f]{40,64}$/.test(oid)) ids.set(spec, oid)
    else throw new Error(`unexpected git cat-file output for ${spec}`)
  })
  return ids
}

// Streams every blob through one `git cat-file --batch`, one blob in memory at
// a time.
function streamBlobs(repoRoot, oids, onBlob) {
  return new Promise((resolve, reject) => {
    const child = spawn('git', ['cat-file', '--batch'], { cwd: repoRoot, stdio: ['pipe', 'pipe', 'ignore'] })
    let header = Buffer.alloc(0)
    let pending = null
    let parts = []
    let length = 0
    let failure = null
    child.on('error', reject)
    child.stdin.on('error', () => {})
    child.stdout.on('data', (data) => {
      let chunk = data
      try {
        while (chunk.length) {
          if (!pending) {
            header = header.length ? Buffer.concat([header, chunk]) : chunk
            chunk = Buffer.alloc(0)
            const newline = header.indexOf(10)
            if (newline === -1) break
            const [oid, type, size] = header.toString('utf8', 0, newline).split(' ')
            chunk = header.subarray(newline + 1)
            header = Buffer.alloc(0)
            if (type !== 'blob') throw new Error(`git cat-file --batch: ${oid} ${type}`)
            pending = { oid, size: Number(size) + 1 }
            parts = []
            length = 0
            continue
          }
          const take = Math.min(pending.size - length, chunk.length)
          parts.push(chunk.subarray(0, take))
          length += take
          chunk = chunk.subarray(take)
          if (length === pending.size) {
            const { oid } = pending
            pending = null
            onBlob(oid, Buffer.concat(parts, length).subarray(0, length - 1))
            parts = []
          }
        }
      } catch (error) {
        failure = error
        child.kill()
      }
    })
    child.on('close', (code) => {
      if (failure) reject(failure)
      else if (code !== 0 || pending || header.length) reject(new Error(`git cat-file --batch exited ${code}`))
      else resolve()
    })
    child.stdin.end(`${oids.join('\n')}\n`)
  })
}

/**
 * The parsed entries of every listed version: `sources` is
 * `[{ path, parserName, versions: [{ sha }] }]`. Resolves to a lookup
 * `(sha, path, parserName) => Map | null | undefined`, where undefined means
 * "not loaded here: read it the old way". Never rejects.
 */
export async function loadVersionEntries({ repoRoot, sources }) {
  const loaded = new Map()
  const lookup = (sha, path, parserName) => {
    const oid = loaded.get(`${sha}:${path}`)
    if (oid === undefined) return undefined
    if (oid === null) return null
    return loaded.get(`${parserName}:${oid}`)
  }
  try {
    const specs = [...new Set(sources.flatMap(({ path, versions }) => versions.map(({ sha }) => `${sha}:${path}`)))]
    if (!specs.length) return lookup
    const ids = blobIds(repoRoot, specs)
    const cache = entryCache()
    const wanted = new Map()
    for (const { path, parserName, versions } of sources) {
      for (const { sha } of versions) {
        const oid = ids.get(`${sha}:${path}`)
        if (!oid || loaded.has(`${parserName}:${oid}`)) continue
        const cached = cache.read(parserName, oid)
        if (cached !== undefined) {
          loaded.set(`${parserName}:${oid}`, cached)
          continue
        }
        if (!wanted.has(oid)) wanted.set(oid, new Set())
        wanted.get(oid).add(parserName)
      }
    }
    if (wanted.size) {
      await streamBlobs(repoRoot, [...wanted.keys()], (oid, blob) => {
        const source = blob.toString('utf8')
        for (const parserName of wanted.get(oid) || []) {
          const entries = entryDigests(parserName, source)
          loaded.set(`${parserName}:${oid}`, entries)
          cache.write(parserName, oid, entries)
        }
      })
    }
    for (const [spec, oid] of ids) loaded.set(spec, oid)
  } catch {
    // Every version not loaded here is read the old way, one `git show` each.
  }
  return lookup
}
