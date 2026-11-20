// The reading verdict each compare page carries for its rival's website
// (hostVerdict), and what a verdict-2 page says about its dates: its facts were
// not read again since they were read, some of them on a later date
// (rereadOn: the helpful content audit's reads of 4 Nov 2026, verdicts.json).
// A verdict-1 page is a switching page (comparisonSwitchPages) since
// 2026-11-18: compare-switch-pages.test.ts holds it.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { comparisonPages, comparisonSwitchPages } from '../../data/seo/comparison-pages.js'

const VERDICT_1 = ['typeform', 'microsoft-forms', 'surveymonkey', 'wix', 'fillout', 'docusign', 'docusign-alternatives-israel', 'easydo', 'iforms', 'isign', '2sign']
const VERDICT_2 = ['jotform', 'tally', 'gravity-forms', 'powerdoc', 'easy2sign', 'signflow', 'comsign', 'adobe-sign', 'pandadoc']
const VERDICT_3 = ['google-forms', 'zoho-forms', 'tofsy']
const slugsWith = (verdict: number) => comparisonPages.filter(page => page.hostVerdict === verdict).map(page => page.slug).sort()

describe('compare pages: reading verdicts and dates', () => {
  it('gives every page its rival\'s verdict', () => {
    expect(slugsWith(1)).toEqual([])
    expect(comparisonSwitchPages.map(page => page.slug).sort()).toEqual([...VERDICT_1].sort())
    for (const page of comparisonSwitchPages) expect(page.hostVerdict, page.slug).toBe(1)
    expect(slugsWith(2)).toEqual([...VERDICT_2].sort())
    expect(slugsWith(3)).toEqual([...VERDICT_3].sort())
    expect(comparisonPages).toHaveLength(VERDICT_2.length + VERDICT_3.length)
  })

  it('dates the later read on every verdict-2 page, and on no other', () => {
    for (const page of comparisonPages) {
      if (page.hostVerdict === 2) {
        expect(page.rereadOnIso, page.slug).toBe('2026-11-04')
        expect(page.rereadOn, page.slug).toBe('4 בנובמבר 2026')
      } else {
        expect(page.rereadOnIso, page.slug).toBeUndefined()
      }
    }
  })

  // The rendered notes are pinned by the hero render test in
  // compare-switch-reasons.test.ts.
  it('ties the not-read-again notes to the verdict', () => {
    const template = readFileSync(new URL('../../pages/compare/[slug].vue', import.meta.url), 'utf8')
    expect(template).toContain('const notReread = page.hostVerdict === 2')
  })

  // IsraeliSign has no link left on the site since 2026-11-18 (competitor-market-facts.test.ts).
  it('links PowerDoc only at its home page', () => {
    const urls = JSON.stringify([comparisonPages, comparisonSwitchPages]).match(/https?:\/\/[^"'\s)]+/g) ?? []
    for (const url of urls) {
      const { hostname, pathname } = new URL(url)
      if (/(^|\.)powerdoc\.co\.il$/.test(hostname)) expect(pathname, url).toBe('/')
      expect(hostname, url).not.toMatch(/(^|\.)israelisign\.com$/)
    }
  })
})
