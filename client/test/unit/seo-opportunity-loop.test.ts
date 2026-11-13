import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

const clientRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const scriptPath = resolve(clientRoot, 'scripts/seo-opportunity-loop.mjs')

function runLoop(gscDir: string, extraArgs: string[] = []) {
  const out = execFileSync(
    process.execPath,
    [scriptPath, '--json', '--gsc-dir', gscDir, ...extraArgs],
    { cwd: clientRoot, encoding: 'utf8' },
  )
  return JSON.parse(out)
}

describe('GSC striking-distance opportunity loop', () => {
  let tempDir: string

  beforeEach(() => {
    tempDir = mkdtempSync(join(tmpdir(), 'formy-loop-'))

    // Previous window (Δ baseline).
    const prev = join(tempDir, '2026-01-01')
    mkdirSync(prev, { recursive: true })
    writeFileSync(join(prev, 'Queries.csv'), [
      'Top queries,Clicks,Impressions,CTR,Position',
      'טופס 101 להדפסה,0,37,0%,17',
    ].join('\n'), 'utf8')

    // Latest window — folder name sorts newest, includes a wider window suffix.
    const latest = join(tempDir, '2026-01-08-28d')
    mkdirSync(latest, { recursive: true })
    writeFileSync(join(latest, 'Queries.csv'), [
      'Top queries,Clicks,Impressions,CTR,Position',
      'טופס 101 להדפסה,0,75,0%,16.2',   // kept: Hebrew, in-band, <1% CTR, mapped
      '101 להדפסה,0,44,0%,18.2',         // kept: bare-101 still maps to form-101
      'google forms alternative,0,80,0%,12', // dropped: not Hebrew
      'טופס משוב לקוחות,5,40,12.5%,11',   // dropped: CTR >= 1%
      'טופס 161 פיצויים,0,40,0%,42',      // dropped: position out of band (>25)
      'טופס 250 ביטוח לאומי,0,5,0%,12',   // dropped: impressions < 20
      'חתימה דיגיטלית,0,40,0%,4',          // dropped: position < 8 (already ranks well)
    ].join('\n'), 'utf8')
    writeFileSync(join(latest, 'Pages.csv'), [
      'Top pages,Clicks,Impressions,CTR,Position',
      'https://formy.co.il/templates/form-101,0,30,0%,9.2',          // kept: CTR far below expected
      'https://formy.co.il/templates/onboarding-form-template,8,30,26%,9', // dropped: CTR above expected
    ].join('\n'), 'utf8')
  })

  afterEach(() => {
    rmSync(tempDir, { recursive: true, force: true })
  })

  it('flags only striking-distance Hebrew queries and routes them to canonical pages', () => {
    const result = runLoop(tempDir)

    expect(result.ok).toBe(true)
    expect(result.meta.latest).toBe('2026-01-08-28d')
    expect(result.meta.prev).toBe('2026-01-01')

    const terms = result.queries.map((q: { term: string }) => q.term)
    expect(terms).toContain('טופס 101 להדפסה')
    expect(terms).toContain('101 להדפסה')

    // Excluded rows.
    expect(terms).not.toContain('google forms alternative') // not Hebrew
    expect(terms).not.toContain('טופס משוב לקוחות')          // CTR >= 1%
    expect(terms).not.toContain('טופס 161 פיצויים')          // position out of band
    expect(terms).not.toContain('טופס 250 ביטוח לאומי')      // impressions < 20
    expect(terms).not.toContain('חתימה דיגיטלית')             // position < 8

    // Canonical routing + Δimpressions baseline.
    const print101 = result.queries.find((q: { term: string }) => q.term === 'טופס 101 להדפסה')
    expect(print101.canonical).toBe('/templates/form-101')
    expect(print101.deltaImpressions).toBe(38)

    const bare101 = result.queries.find((q: { term: string }) => q.term === '101 להדפסה')
    expect(bare101.canonical).toBe('/templates/form-101')
  })

  it('surfaces page CTR under-performers and excludes pages that already over-earn', () => {
    const result = runLoop(tempDir)
    const pages = result.pages.map((p: { page: string }) => p.page)
    expect(pages).toContain('/templates/form-101')
    expect(pages).not.toContain('/templates/onboarding-form-template')
  })

  it('returns a friendly no-dumps result instead of throwing when the dir is empty', () => {
    const emptyDir = mkdtempSync(join(tmpdir(), 'formy-loop-empty-'))
    try {
      const result = runLoop(emptyDir)
      expect(result.ok).toBe(false)
      expect(result.reason).toBe('no-dumps')
    } finally {
      rmSync(emptyDir, { recursive: true, force: true })
    }
  })
})
