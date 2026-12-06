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
    const criteria = post.sections.find(section => section.heading === 'שבעת הקריטריונים, ולמה דווקא הם')!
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
    // Lane H, H3 (21 Nov 2026): Tofsy was read again on 21 November 2026 (docs/competitive/tofsy-2026-11-21.md).
    for (const row of vendors.rows) {
      expect(row, row[0]).toHaveLength(vendors.headers.length)
      expect(row.at(-1), row[0]).toMatch(/^\d{1,2} ב(?:ינואר|פברואר|מרץ|אפריל|מאי|יוני|יולי|אוגוסט|ספטמבר|אוקטובר|נובמבר|דצמבר) 20\d\d(?:, מול המוצר|, לפי בדיקת הקוד ורשומת בדיקת המוצר)?$/)
    }
    // Formy's own row is checked against the product, on the post's provenance date.
    // The claims review of 21 Nov 2026 (row 67): the check was of the code and the product record, not a new run.
    expect(vendors.rows.find(row => row[0] === 'Formy')!.at(-1)).toBe('21 בנובמבר 2026, לפי בדיקת הקוד ורשומת בדיקת המוצר')
    expect(post.provenance.lastVerified).toBe('2026-11-21')
    // The paragraph above the table names the same vendors it dates and says that each row shows its own date.
    const paragraphs = post.sections.find(section => section.table === vendors)!.paragraphs
    const intro = plain(paragraphs)
    expect(intro).toContain('בעמודה האחרונה מופיע התאריך שבו נבדקה כל שורה')
    for (const row of vendors.rows.slice(1)) expect(intro, row[0]).toContain(row[0])
    // Lane H, H3 (21 Nov 2026): the paragraph links each vendor it dates, beside its date (the renderer's table cells
    // take no links): Tofsy's app, PowerDoc's home page only, SignFlow's pricing page of the 17 October record; and
    // the hub's method section.
    // Vendor pages are outside links (href: a new tab, rel="noopener nofollow"); the method is an inside link (to).
    const links = paragraphs.flatMap(paragraph => (Array.isArray(paragraph) ? paragraph : []))
      .filter((segment): segment is { text: string, to?: string, href?: string } => typeof segment === 'object' && segment !== null && ('to' in segment || 'href' in segment))
    expect(links.map(link => [link.text, link.href ? 'href' : 'to', link.href ?? link.to])).toEqual([
      ['Tofsy', 'href', 'https://my.tofsy.co.il/'],
      ['PowerDoc', 'href', 'https://powerdoc.co.il/'],
      ['SignFlow', 'href', 'https://signflow.co.il/pricing/'],
      ['איך אנחנו משווים', 'to', '/compare#method'],
    ])
    // The facts review of 21 Nov 2026 (M3): PowerDoc and SignFlow are verdict 2, so the paragraph says which of their
    // facts were read again on 4 November 2026 and that none was read since.
    expect(intro).toContain('את חלק מהנתונים של PowerDoc ושל SignFlow קראנו שוב ב-4 בנובמבר 2026, ומאז לא קראנו אותם שוב')
    expect(intro).not.toMatch(/לא עדכנו|נבדקה ב-14 באוגוסט|14 באוגוסט/)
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
    // The label /blog/free-digital-signature already gave the link, now on the two left of the three that said
    // "full" (the form systems comparison answers 301 to /compare since H1b, the hidden-costs post to the pricing
    // guide since H3).
    for (const slug of ['free-digital-signature', 'digital-signature-pricing-israel', 'switch-to-formy']) {
      const link = blogPosts.find(entry => entry.slug === slug)!.relatedLinks!.find(item => item.to === path)!
      expect(link.label, slug).toBe('מערכות חתימה דיגיטלית בישראל: השוואה לפי קריטריונים גלויים')
    }
  })

  // Lane H, H3 (21 Nov 2026): the cost criterion follows the pricing guide's method (a budget for the use and the
  // period, in each vendor's own unit), not a cost per signed document a year, VAT included.
  it('budgets cost the pricing guide\'s way and points to its scenarios', () => {
    const copy = plain(post)
    expect(copy).not.toMatch(/לעלות למסמך חתום בשנה|מחולקת במכסה|כשמנרמלים/)
    const cost = plain(post.sections.find(section => section.heading === 'עלות אמיתית: המספר בכותרת אינו המספר שמשלמים')!.paragraphs)
    expect(cost).toContain('/blog/digital-signature-pricing-israel')
    expect(cost).toContain('ארבעה תרחישי שימוש')
    expect(cost).toContain('מה שנספר חוץ ממסמכים')
    expect(copy).not.toContain('digital-signature-hidden-costs')
  })

  it('writes no dash, guillemet or bidi mark, and names Formy\'s plans in Hebrew', () => {
    const { provenance, ...rendered } = post
    expect(provenance.approvedBy).toContain('\u2014')
    expect(plain(rendered)).not.toMatch(/[\u2013\u2014\u00ab\u00bb\u200e\u200f\u202a-\u202e\u2066-\u2069]/)
    expect(plain(rendered)).not.toContain('ציינּו')
    expect(plain(rendered)).toContain('SMS זמין ממסלול לייט בתשלום, ולא בתקופת הניסיון הרגילה ללא כרטיס')
    expect(plain(rendered)).not.toMatch(/ממסלול Lite|Unlimited/)
  })
})
