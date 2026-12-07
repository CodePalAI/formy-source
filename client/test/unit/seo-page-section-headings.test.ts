import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { solutionPages } from '../../data/seo/solution-pages.js'
import { comparisonPages } from '../../data/seo/comparison-pages.js'

// SEO report P1-1 (26 November 2026): every /solutions/* and /compare/* page
// carried the same H2 set, so the pages read as one template with the nouns
// swapped. Each page's data now supplies its own section headings, worded from
// what that section on that page lists.
const clientRoot = resolve(__dirname, '../..')
const read = (path: string) => readFileSync(resolve(clientRoot, path), 'utf8')

const RETIRED_FRAMES = [
  'איפה זה פוגש את העסק?',
  'להפיק יותר מכל פנייה',
  'מתחילים מטופס אחד, משפרים תהליך שלם.',
  'התחילו מתבנית קיימת והתאימו אותה',
  'להעמיק לפני שמתחילים',
  'שאלות נפוצות לפני שמתחילים',
  'ההבדלים שמרגישים בעבודה היומיומית',
  'מוכנים לטפסים בעברית, בלי פשרות?',
  'לפני שעוברים — מה שחשוב לדעת',
  'להעמיק לפני שעוברים',
  'התחילו מתבנית מוכנה',
]

type Page = { slug: string, sectionHeadings?: Record<string, string> }

const families = [
  {
    name: 'solutions',
    vue: 'pages/solutions/[slug].vue',
    pages: solutionPages as Page[],
    keys: ['useCases', 'templates', 'guides', 'features', 'faq', 'closing'],
  },
  {
    name: 'compare',
    vue: 'pages/compare/[slug].vue',
    pages: comparisonPages as Page[],
    keys: ['reasons', 'templates', 'guides', 'faq', 'closing'],
  },
]

describe.each(families)('$name section headings come from each page', ({ vue, pages, keys }) => {
  it('the shared layout hard-codes none of the retired frames', () => {
    const source = read(vue)
    for (const frame of RETIRED_FRAMES) expect(source).not.toContain(frame)
    for (const key of keys) expect(source).toContain(`page.sectionHeadings.${key}`)
  })

  it.each(pages.map((page) => [page.slug, page]))('%s supplies every heading, plainly', (_slug, page) => {
    const headings = (page as Page).sectionHeadings
    expect(headings).toBeTruthy()
    for (const key of keys) {
      const heading = headings![key]
      expect(heading, key).toMatch(/[\u0590-\u05FF]/)
      expect(heading.length, key).toBeLessThanOrEqual(70)
      expect(heading, key).not.toMatch(/[\u2014\u00AB\u00BB]/)
      expect(RETIRED_FRAMES).not.toContain(heading)
    }
  })

  it('no heading repeats on another page', () => {
    const seen = new Map<string, string>()
    const repeats: string[] = []
    for (const page of pages) {
      for (const key of keys) {
        const heading = page.sectionHeadings![key]
        if (seen.has(heading)) repeats.push(`${heading} (${seen.get(heading)}, ${page.slug})`)
        else seen.set(heading, page.slug)
      }
    }
    expect(repeats).toEqual([])
  })
})
