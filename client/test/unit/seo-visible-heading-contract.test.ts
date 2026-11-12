import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'

import { stripBrandSuffix, BRAND } from '../../lib/seo/serp-appearance.js'

const clientRoot = path.resolve(__dirname, '../..')
const read = (rel: string) => fs.readFileSync(path.join(clientRoot, rel), 'utf8')

// The curated Hebrew meta_titles deliberately end with " | Formy" so Google's
// desktop title link truncates the brand rather than the keywords. That string
// is correct for <title> and wrong for a visible <h1>: without stripping, the
// heading on every template type/industry landing page reads
// "טפסי הנהלת חשבונות ... | Formy".
describe('stripBrandSuffix', () => {
  it('strips a separated terminal brand', () => {
    expect(stripBrandSuffix('טפסי הנהלת חשבונות ותיעוד פיננסי | Formy'))
      .toBe('טפסי הנהלת חשבונות ותיעוד פיננסי')
    expect(stripBrandSuffix('טפסי משוב עובדים בעברית - Formy'))
      .toBe('טפסי משוב עובדים בעברית')
    expect(stripBrandSuffix('טפסים \u2013 Formy')).toBe('טפסים')
  })

  it('keeps a brand woven into the sentence', () => {
    // "ב-Formy" has no whitespace around the hyphen, so it is prose, not a
    // suffix. Stripping it would mangle real Hebrew copy.
    expect(stripBrandSuffix('איך משתמשים בטפסי משוב עובדים ב-Formy'))
      .toBe('איך משתמשים בטפסי משוב עובדים ב-Formy')
    expect(stripBrandSuffix('חלופה ל-Google Forms')).toBe('חלופה ל-Google Forms')
    expect(stripBrandSuffix('Formy הוא מחולל טפסים')).toBe('Formy הוא מחולל טפסים')
  })

  it('never returns an empty heading', () => {
    // A blank <h1> is worse than a suffixed one.
    expect(stripBrandSuffix('Formy')).toBe('Formy')
    expect(stripBrandSuffix('| Formy')).toBe('| Formy')
  })

  it('handles nullish input', () => {
    expect(stripBrandSuffix(null)).toBe('')
    expect(stripBrandSuffix(undefined)).toBe('')
    expect(stripBrandSuffix('')).toBe('')
  })
})

describe('curated template meta titles', () => {
  const source = read('data/forms/templates/meta.he.js')
  const titles = [...source.matchAll(/meta_title:\s*'([^']*)'|meta_title:\s*"([^"]*)"/g)]
    .map((m) => m[1] ?? m[2])

  it('covers the real catalog', () => {
    expect(titles.length).toBeGreaterThan(50)
  })

  it('every entry yields a non-empty, brand-free heading', () => {
    const bad = titles.filter((t) => {
      const heading = stripBrandSuffix(t)
      return !heading.trim() || heading.includes(BRAND)
    })
    expect(bad).toEqual([])
  })
})

describe('template landing pages render the stripped heading', () => {
  for (const rel of [
    'pages/templates/types/[slug].vue',
    'pages/templates/industries/[slug].vue',
  ]) {
    it(`${rel} binds its <h1> to headingTitle, not meta_title`, () => {
      const source = read(rel)
      const h1 = source.match(/<h1[\s\S]*?<\/h1>/)
      expect(h1, `${rel} has no <h1>`).toBeTruthy()
      expect(h1![0]).toContain('headingTitle')
      expect(h1![0]).not.toContain('meta_title')
      expect(source).toContain('stripBrandSuffix')
    })
  }
})

// "כל הסוגים" / "כל התחומים" head top-level <section>s of link grids. As <h4>
// they produced h1 -> h4 on the type/industry pages and h2 -> h4 on /templates,
// misrepresenting the outline for screen-reader heading navigation.
describe('TemplatesList heading levels', () => {
  const source = read('components/pages/templates/TemplatesList.vue')

  it('uses h2 for the all-types and all-industries sections', () => {
    for (const key of ['all_types_label', 'all_industries_label']) {
      const block = source.match(
        new RegExp(`<h([1-6])[^>]*>\\s*\\{\\{ t\\('templates_page\\.${key}'\\) \\}\\}\\s*</h\\1>`),
      )
      expect(block, `no heading found for ${key}`).toBeTruthy()
      expect(block![1]).toBe('2')
    }
  })

  it('introduces no heading level deeper than h3', () => {
    const levels = [...source.matchAll(/<h([1-6])[\s>]/g)].map((m) => Number(m[1]))
    expect(levels.length).toBeGreaterThan(0)
    expect(Math.max(...levels)).toBeLessThanOrEqual(3)
  })
})
