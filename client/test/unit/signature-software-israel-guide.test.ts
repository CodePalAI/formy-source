// /blog/digital-signature-software-israel promises a comparison "לפי שבעה
// קריטריונים", with the date each vendor was checked. Batch H1b (lane H,
// 2026-11-18) took "השוואה מלאה" and "השוואת כל הספקים" out of its titles; these
// tests hold the two promises its titles, description and card still make
// (docs/seo/decision-log/2026-11-18-compare-h1b-switching-pages.md). Each row's
// date is held to the day its facts were read, and to 90 days, by
// blog-vendor-facts.test.ts.
import { describe, expect, it } from 'vitest'
import { blogPosts } from '../../data/seo/blog-posts.js'
import { PAGE_CARDS } from '../../data/seo/page-images.generated.js'
import blogCards from '../../data/seo/page-image-cards/blog.js'

const path = '/blog/digital-signature-software-israel'
const post = blogPosts.find(entry => entry.slug === 'digital-signature-software-israel')!

const plain = (value: unknown): string => {
  if (typeof value === 'string') return value
  if (Array.isArray(value)) return value.map(plain).join(' ')
  if (value && typeof value === 'object') return Object.values(value as Record<string, unknown>).map(plain).join(' ')
  return ''
}

// A count before "קריטריונים": a numeral or a Hebrew number word.
const NUMBER = /^(?:\d+|אחד|אחת|שני|שניים|שתיים|שתי|שלוש|שלושה|שלושת|ארבע|ארבעה|ארבעת|חמש|חמישה|חמשת|שש|שישה|ששת|שבע|שבעה|שבעת|שמונה|שמונת|תשע|תשעה|תשעת|עשר|עשרה|עשרת)$/
const SEVEN = new Set(['שבע', 'שבעה', 'שבעת', '7'])

describe('/blog/digital-signature-software-israel: seven criteria, each vendor dated', () => {
  it('lists exactly the seven criteria it names, and every count of them says seven', () => {
    const criteria = post.sections.find(section => section.heading === 'שבעת הקריטריונים — ולמה דווקא הם')!
    expect(criteria.list).toHaveLength(7)

    const card = (blogCards as Record<string, { headline: string, sub?: string }>)[path]
    const surfaces = [
      plain(post), // title, metaTitle, metaDescription, excerpt, intro, how-to, sections, FAQs
      `${card.headline} ${card.sub ?? ''}`,
      (PAGE_CARDS as Record<string, [string, string]>)[path][1],
    ]
    // Each surface counts them at least once, and only ever as seven.
    for (const text of surfaces) {
      const counts = [...text.matchAll(/(\S+) (?:ה)?קריטריונים/g)].map(match => match[1]).filter(word => NUMBER.test(word))
      expect(counts.length).toBeGreaterThanOrEqual(1)
      for (const word of counts) expect(SEVEN.has(word), `"${word} קריטריונים"`).toBe(true)
    }
    expect(post.metaTitle).toContain('שבעה קריטריונים')
    expect(post.metaDescription).toContain('שבעה קריטריונים')
    expect((PAGE_CARDS as Record<string, [string, string]>)[path][1]).toContain('שבעה קריטריונים')
  })

  it('dates every vendor row of its table, as its description promises', () => {
    expect(post.metaDescription).toContain('עם התאריך שבו נבדק כל ספק')
    const vendors = post.sections.map(section => section.table).find(table => table?.caption.startsWith('ספקי חתימה דיגיטלית בישראל'))!
    expect(vendors.headers.at(-1)).toBe('נבדק')
    // Formy and the three vendors read in October. easy2sign and Comsign left on 18 November 2026 (the
    // coordinator's 90-day ruling of 18:35), when their last read for this post was 14 August, and IsraeliSign
    // (20:11 + 20:13), which is named among the systems not in the table.
    expect(vendors.rows.map(row => row[0])).toEqual(['Formy', 'Tofsy', 'SignFlow', 'PowerDoc'])
    for (const row of vendors.rows) {
      expect(row, row[0]).toHaveLength(vendors.headers.length)
      expect(row.at(-1), row[0]).toMatch(/^\d{1,2} ב(?:ינואר|פברואר|מרץ|אפריל|מאי|יוני|יולי|אוגוסט|ספטמבר|אוקטובר|נובמבר|דצמבר) 20\d\d(?:, מול המוצר)?$/)
    }
    // Formy's own row is checked against the product, on the post's provenance date.
    expect(vendors.rows.find(row => row[0] === 'Formy')!.at(-1)).toBe('16 באוקטובר 2026, מול המוצר')
    expect(post.provenance.lastVerified).toBe('2026-10-16')
    // The paragraph above the table names the same vendors it dates, says that each row shows its own date,
    // and promises nothing about later reads.
    const intro = plain(post.sections.find(section => section.table === vendors)!.paragraphs)
    expect(intro).toContain('בעמודה האחרונה מופיע התאריך שבו נבדקה כל שורה')
    for (const row of vendors.rows.slice(1)) expect(intro, row[0]).toContain(row[0])
    expect(intro).not.toMatch(/לא קראנו שוב|לא עדכנו|נבדקה ב-14 באוגוסט|14 באוגוסט/)
    expect(post.intro).not.toContain('14 באוגוסט')
  })

  it('no longer promises a full comparison of every vendor', () => {
    for (const text of [post.title, post.metaTitle, post.metaDescription]) {
      expect(text).not.toMatch(/השוואה מלאה|כל הספקים|עודכן ב|20\d\d/)
    }
    for (const entry of blogPosts) {
      for (const link of entry.relatedLinks ?? []) {
        if (link.to === path) expect(link.label, entry.slug).not.toMatch(/השוואה מלאה|המדריך המלא|כל הספקים/)
      }
    }
    // The label /blog/free-digital-signature already gave the link, now on the three that said "full" (the
    // fourth, the form systems comparison, answers 301 to /compare since H1b).
    for (const slug of ['free-digital-signature', 'digital-signature-pricing-israel', 'digital-signature-hidden-costs', 'switch-to-formy']) {
      const link = blogPosts.find(entry => entry.slug === slug)!.relatedLinks!.find(item => item.to === path)!
      expect(link.label, slug).toBe('מערכות חתימה דיגיטלית בישראל: השוואה לפי קריטריונים גלויים')
    }
  })
})
