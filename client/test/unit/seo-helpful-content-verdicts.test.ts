import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { renderVerdictsMarkdown, verdictsJsonPath, verdictsMdPath } from '../../scripts/seo/helpful-content-verdicts-md.mjs'

// docs/seo/audits/2026-11-helpful-content/verdicts.md is the readable twin of
// verdicts.json (README, "The record"). The weekly review edits the JSON and
// regenerates the table, so the two never disagree.

const VERDICTS = new Set(['keep', 'improve', 'merge', 'noindex', 'retire'])
const STATUSES = new Set(['open', 'done'])

const audit = JSON.parse(readFileSync(verdictsJsonPath, 'utf8'))

describe('helpful content audit records', () => {
  it('verdicts.md is generated from verdicts.json', () => {
    expect(readFileSync(verdictsMdPath, 'utf8')).toBe(renderVerdictsMarkdown(audit))
  })

  it('holds one complete record per URL', () => {
    const paths = audit.pages.map(page => page.path)
    expect(new Set(paths).size).toBe(paths.length)
    for (const page of audit.pages) {
      expect(page.path, page.path).toMatch(/^\//)
      expect(VERDICTS.has(page.verdict), `${page.path}: verdict ${page.verdict}`).toBe(true)
      expect(STATUSES.has(page.status), `${page.path}: status ${page.status}`).toBe(true)
      expect(page.ratedOn, page.path).toMatch(/^\d{4}-\d{2}-\d{2}$/)
      expect(String(page.why || '').trim(), `${page.path}: why`).not.toBe('')
      if (page.verdict === 'merge') expect(page.mergeInto, `${page.path}: mergeInto`).toMatch(/^\//)
      if (page.verdict === 'retire') expect(page.retireTo, `${page.path}: retireTo`).toMatch(/^(410|\/)/)
      if (page.status === 'done' && page.verdict !== 'keep') {
        expect(page.doneOn, `${page.path}: doneOn`).toMatch(/^\d{4}-\d{2}-\d{2}$/)
      }
    }
  })

  it('never redirects a page to one that is itself redirected or gone', () => {
    // A noindex target is fine: it stays live for the readers the 301 sends it.
    const gone = new Set(audit.pages.filter(page => ['merge', 'retire'].includes(page.verdict)).map(page => page.path))
    for (const page of audit.pages) {
      const target = page.verdict === 'merge' ? page.mergeInto : page.verdict === 'retire' && page.retireTo !== '410' ? page.retireTo : null
      if (target) expect(gone.has(target.split('#')[0]), `${page.path} -> ${target}`).toBe(false)
    }
  })
})
