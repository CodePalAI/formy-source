import { describe, expect, it, vi } from 'vitest'
import { execFileSync } from 'node:child_process'
import { readFileSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { tmpdir } from 'node:os'

// Several cases shell out to bash and sed on scratch files. On a loaded machine
// those outlast the unit default of 5 s: preflight's UTC pass timed three out
// on 2026-11-01.
vi.setConfig({ testTimeout: 30_000 })

/**
 * Upstream ledger guard.
 *
 * Formy tracks OpnForm through two numbers: the commit the tree was imported
 * from, and the commit a human has actually read up to. Only the second one is
 * actionable. Lag from the pin counts everything the last migration absorbed
 * plus everything triaged since, so it only ever grows — at the time of writing
 * it reads 38 while nothing at all is outstanding. A reviewer who trusts that
 * number either re-audits commits with a recorded verdict or, far worse, learns
 * to ignore the report.
 *
 * Three things had gone wrong before this guard existed:
 *
 *   - `README.md` still advertised the `v1.13.1` pin months after the tree moved
 *     to `8a78231f`, so the two documents disagreed about what Formy is a fork
 *     of, and `PATCHES.md` described the CI allowlist against the wrong baseline.
 *   - `UPSTREAM.md` claimed "nothing outstanding, upstream/main is at c91db0f7"
 *     while upstream had moved nine commits past it — prose that reads as
 *     reassurance and is simply false.
 *   - The review point lived only in a prose heading, so no script could read
 *     it and nothing could notice it had gone stale.
 *
 * These tests are static: they read the committed documents and the scripts.
 * The reachability checks (is the marker really on upstream/main, is it really
 * ahead of the pin) need the network and belong to `check-upstream-pin.sh`,
 * which CI runs; what is asserted here is that those checks still exist and
 * that the documents cannot contradict each other.
 */

const repoRoot = resolve(__dirname, '../../..')
const readRepoFile = (relative: string) => readFileSync(join(repoRoot, relative), 'utf8')

const upstreamDoc = readRepoFile('UPSTREAM.md')
const readmeDoc = readRepoFile('README.md')
const patchesDoc = readRepoFile('PATCHES.md')
const pinScript = readRepoFile('scripts/check-upstream-pin.sh')
const driftScript = readRepoFile('scripts/report-upstream-drift.sh')
const driftWorkflow = readRepoFile('.github/workflows/upstream-drift.yml')

/** The exact expression both shell scripts use, so the test and CI cannot disagree. */
const parseMarker = (doc: string, label: string): string | null => {
  const match = doc.match(new RegExp(`^- ${label}: \`([0-9a-f]{40})\``, 'm'))

  return match ? match[1] : null
}

describe('UPSTREAM.md declares both commits machine-readably', () => {
  it('records a pinned commit', () => {
    expect(parseMarker(upstreamDoc, 'Pinned commit')).toMatch(/^[0-9a-f]{40}$/)
  })

  it('records the commit review has reached', () => {
    // Without this line the drift report has nothing to measure from and
    // silently falls back to the pin, which is the useless number.
    expect(parseMarker(upstreamDoc, 'Reviewed through')).toMatch(/^[0-9a-f]{40}$/)
  })

  it('spells both out in full rather than abbreviated', () => {
    // A short SHA is ambiguous in principle and, more practically, cannot be
    // fed to `git merge-base --is-ancestor` without resolving it first.
    const abbreviated = upstreamDoc.match(/^- (?:Pinned commit|Reviewed through): `([0-9a-f]{1,39})`$/m)

    expect(abbreviated, `abbreviated SHA on a marker line: ${abbreviated?.[0]}`).toBeNull()
  })

  it('has a review section explaining what the marker means', () => {
    expect(upstreamDoc).toMatch(/## Review status/)
  })
})

describe('the documents agree with each other', () => {
  const pin = parseMarker(upstreamDoc, 'Pinned commit')!
  const reviewed = parseMarker(upstreamDoc, 'Reviewed through')!

  it('README quotes the same pin as UPSTREAM.md', () => {
    // README used to advertise `c79a8e547…` (v1.13.1) long after the tree had
    // moved on, so a newcomer diffing against it found phantom changes.
    const shas = [...readmeDoc.matchAll(/`([0-9a-f]{40})`/g)].map(m => m[1])

    for (const sha of shas) {
      expect(sha, `README references ${sha}, which is not the pin`).toBe(pin)
    }
  })

  it('README does not name a stale upstream release', () => {
    // The pin is a rolling SHA against main; naming a tag implies a stability
    // guarantee that does not exist and goes stale on the next bump.
    expect(readmeDoc).not.toMatch(/OpnForm `v\d+\.\d+\.\d+`/)
  })

  it('README quotes a real prefix of the reviewed-through commit', () => {
    const shortMatch = readmeDoc.match(/Reviewed through upstream `([0-9a-f]{7,40})`/)

    expect(shortMatch, 'README should state how far review has reached').not.toBeNull()
    expect(reviewed.startsWith(shortMatch![1])).toBe(true)
  })

  it('PATCHES.md describes the allowlist baseline as the pin, not a fixed tag', () => {
    // `check-patches.sh` reads the pin out of UPSTREAM.md, so naming a version
    // here documents a rule CI does not enforce.
    expect(patchesDoc).not.toMatch(/files that existed in upstream `?v\d+\.\d+\.\d+`?/)
  })

  it('does not claim upstream sits at a commit older than the review marker', () => {
    // The "Not yet reviewed" prose named a specific upstream head, which went
    // stale the moment upstream moved and then read as false reassurance.
    const claimed = [...upstreamDoc.matchAll(/`upstream\/main` is at `([0-9a-f]{7,40})`/g)].map(m => m[1])

    for (const sha of claimed) {
      expect(reviewed.startsWith(sha), `prose claims upstream/main is at ${sha}`).toBe(true)
    }
  })
})

describe('the scripts actually read the marker', () => {
  it('check-upstream-pin.sh parses it', () => {
    expect(pinScript).toMatch(/Reviewed through: /)
  })

  describe('the tracking issue follows actionable drift', () => {
    it('uses un-triaged lag rather than cumulative pin lag', () => {
      expect(driftWorkflow).toContain(
        'UNTRIAGED_LAG: ${{ steps.report.outputs.untriaged_lag }}',
      )
      expect(driftWorkflow).not.toMatch(/COMMIT_LAG:\s*\$\{\{\s*steps\.report\.outputs\.commit_lag/)
    })

    it('closes the issue at zero and opens one only for outstanding commits', () => {
      expect(driftWorkflow).toMatch(/if \(lag === 0\)[\s\S]*state: 'closed'/)
      expect(driftWorkflow).toMatch(/if \(existing\)[\s\S]*issues\.update[\s\S]*else \{[\s\S]*issues\.create/)
    })
  })

  it('check-upstream-pin.sh fails when the marker is missing', () => {
    // Optional-and-warned would not fix anything: the failure being guarded
    // against is the ledger quietly going stale.
    expect(pinScript).toMatch(/could not parse a 40-char 'Reviewed through:'/)
  })

  it('check-upstream-pin.sh rejects a marker that sits behind the pin', () => {
    // Claiming less was reviewed than was imported is the one inversion that
    // would let unreviewed upstream code look accounted for.
    expect(pinScript).toMatch(/reviewed-through is behind the pin/)
  })

  it('check-upstream-pin.sh rejects a marker upstream cannot reach', () => {
    expect(pinScript).toMatch(/reviewed-through commit is not reachable from upstream\/main/)
  })

  it('report-upstream-drift.sh reports un-triaged commits, not just lag', () => {
    expect(driftScript).toMatch(/Un-triaged commits: /)
    expect(driftScript).toMatch(/UNTRIAGED_LAG/)
  })

  it('report-upstream-drift.sh still reports lag from the pin as context', () => {
    // The migration-sized number is not useless, it is just not the headline.
    expect(driftScript).toMatch(/Commits behind pin: /)
  })

  it('report-upstream-drift.sh scopes hot paths to the un-triaged range', () => {
    expect(driftScript).toMatch(/git diff --name-only "\$UNTRIAGED_FROM" "\$MAIN_COMMIT"/)
  })

  it('report-upstream-drift.sh degrades to the pin when no marker exists', () => {
    // An older checkout, or a bad edit, must produce a worse report rather than
    // a crashed workflow.
    expect(driftScript).toMatch(/UNTRIAGED_LAG="\$COMMIT_LAG"/)
  })

  it('both scripts are syntactically valid shell', () => {
    for (const script of ['scripts/check-upstream-pin.sh', 'scripts/report-upstream-drift.sh']) {
      expect(() => execFileSync('bash', ['-n', join(repoRoot, script)])).not.toThrow()
    }
  })
})

describe('the marker expression is strict', () => {
  const sed = (doc: string, label: string): string => {
    const dir = mkdtempSync(join(tmpdir(), 'formy-ledger-'))
    const file = join(dir, 'UPSTREAM.md')

    try {
      writeFileSync(file, doc)

      return execFileSync('sed', [
        '-nE',
        `s/^- ${label}: \`([0-9a-f]{40})\`/\\1/p`,
        file,
      ]).toString().trim()
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }

  const validSha = 'a'.repeat(40)

  it('extracts a well-formed marker', () => {
    expect(sed(`- Reviewed through: \`${validSha}\`\n`, 'Reviewed through')).toBe(validSha)
  })

  it('ignores an abbreviated SHA', () => {
    expect(sed('- Reviewed through: `aee613da0`\n', 'Reviewed through')).toBe('')
  })

  it('ignores an uppercase SHA', () => {
    // Git prints lowercase; uppercase means someone typed it by hand, and the
    // downstream `git rev-parse` would be doing the real validation blind.
    expect(sed(`- Reviewed through: \`${'A'.repeat(40)}\`\n`, 'Reviewed through')).toBe('')
  })

  it('ignores a SHA that is not in backticks', () => {
    expect(sed(`- Reviewed through: ${validSha}\n`, 'Reviewed through')).toBe('')
  })

  it('ignores the marker when it is not a top-level list item', () => {
    // Indented, it is an example inside a code block or a nested bullet, not a
    // declaration.
    expect(sed(`  - Reviewed through: \`${validSha}\`\n`, 'Reviewed through')).toBe('')
  })

  it('takes the first marker when a document somehow carries two', () => {
    const second = 'b'.repeat(40)
    const doc = `- Reviewed through: \`${validSha}\`\n- Reviewed through: \`${second}\`\n`

    // Both scripts pipe through `head -n1`; this asserts the document order the
    // scripts will honour is the one a reader sees first.
    expect(sed(doc, 'Reviewed through').split('\n')[0]).toBe(validSha)
  })
})
