import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { blogPosts } from '../../data/seo/blog-posts.js'
import { comparisonPages, comparisonSwitchPages, getComparisonPage } from '../../data/seo/comparison-pages.js'

// Market facts re-checked against the vendors' live pages on 2026-10-10
// (growth board #38). These guards keep the corrections from regressing to
// the August/September snapshot.

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8')
const json = (value: unknown) => JSON.stringify(value)
const PRICE = /₪|\$|דולר/

describe('competitor prices on comparison pages carry a date and a source', () => {
  const priced = comparisonPages.filter(page => page.matrixRows.some(row => PRICE.test(row.competitor)) || page.faqs.some(faq => PRICE.test(faq.answer)))

  it.each(priced.map(page => [page.slug, page]))('%s dates and sources its competitor prices', (_slug, page) => {
    expect(page.verifiedOn).toMatch(/\d{1,2} ב\S+ 20\d\d/)
    const sourceLinks = [
      ...(page.sources ?? []).map(source => source.href),
      ...(page.guideLinks ?? []).map(link => typeof link.to === 'string' ? link.to : '').filter(to => to.startsWith('https://')),
    ]
    expect(sourceLinks.length).toBeGreaterThan(0)
  })

  it('gives every explicit source an https vendor URL and a Hebrew label', () => {
    for (const page of comparisonPages) {
      for (const source of page.sources ?? []) {
        expect(source.href).toMatch(/^https:\/\//)
        expect(source.label).toMatch(/[\u0590-\u05FF]/)
      }
    }
  })

  it('renders the sources next to the verification date on the page', () => {
    const renderer = read('../../pages/compare/[slug].vue')
    expect(renderer).toContain('v-for="(source, index) in page.sources"')
    expect(renderer).toContain(':href="source.href"')
    expect(renderer).toContain('נפתח בכרטיסייה חדשה')
  })

  it('describes PowerDoc monthly plans alongside the annual ones', () => {
    const page = getComparisonPage('powerdoc')!
    expect(page.verifiedOn).toBe('17 באוקטובר 2026')
    const pricing = page.matrixRows.find(row => row.feature === 'מחיר וחבילות')!
    expect(pricing.competitor).toMatch(/35.*57.*99.*15.*30.*70/)
    expect(pricing.competitor).toMatch(/350.*564.*1,068.*200.*360.*840/)
    expect(json(page)).not.toContain('מסלולים בתשלום בלבד')
    expect(page.subtitle).toContain('שנתית או חודשית')
  })
})

describe('retired market facts stay retired', () => {
  const site = json(blogPosts) + json(comparisonPages) + json(comparisonSwitchPages)

  // 2026-11-18 (lane H, H1b; the coordinator's ruling of 20:11): the site states no status, plan or price for
  // IsraeliSign. It is a bare name in one sentence, the signing systems post's list of systems that are not in
  // its table.
  it('makes no claim about IsraeliSign\'s status, plans or prices', () => {
    expect(site).not.toMatch(/IsraeliSign נותנים|המסלול החינמי של IsraeliSign|כמו זה של IsraeliSign/)
    expect(site).not.toMatch(/השהתה הצטרפות|הצטרפות לקוחות חדשים|אי אפשר לפתוח חשבון חדש/)
    expect(site).not.toMatch(/israelisign\.(?:com|co\.il)/i)
    // Every clause that names it, across the blog and the comparisons: exactly this one.
    const clauses = site.split(/[.;"]/).filter(clause => clause.includes('IsraeliSign')).map(clause => clause.trim())
    // The signing systems post writes no bidi mark since lane H's H3 (its own test, signature-software-israel-guide).
    expect(clauses).toEqual(['יש גם מערכות שאינן בטבלה, כמו IsraeliSign, SimpleSign ו-Frondy'])
  })

  it('drops the old Tofsy ladder and the unsourced per-document price range', () => {
    expect(site).not.toMatch(/Free מציג 8 יחידות|150 טפסים חתומים בשנה|2,500 טפסים חתומים בשנה|0\.38|1\.84|כשליש שקל/)
    expect(site).not.toMatch(/2SIGN מתירים 20 תבניות במסלול הפתיחה/)
    expect(site).not.toMatch(/8 ההגשות לכל החיים/)
  })
})

describe('no unverifiable AI uniqueness claim', () => {
  it('does not say Israeli tools lack form generation from a description', () => {
    const page = read('../../pages/features/ai-form-builder.vue')
    expect(page).not.toMatch(/הכלים הישראליים[^.]*לא מציעים יצירת טופס/)
    expect(page).not.toMatch(/אף אחד מהם אינו מציג יצירת טופס/)
    // 2026-11-20 (lane H, H1c): Formalingo's terms bar commercial use of its site's content (docs/competitive/hosts.md),
    // so its line left; SimpleSign's and Frondy's stay under the 17 October record.
    expect(page).not.toContain('Formalingo')
    expect(page).toContain('את הכלים הישראליים שבכרטיס בדקנו באתרי הספקים ב-<time :datetime="vendorsReadOn">17 באוקטובר 2026</time>')
    // 2026-10-17: okdoc.ai served only "Truly Hands-Free AI Assistant", so OKDOC was dropped;
    // frondy.co.il states its AI assistant and its MCP connection for ChatGPT or Claude.
    expect(page).not.toContain('OKDOC')
    expect(page).toContain('Frondy מציגה עוזר AI')
  })
})

describe('/features/ai-form-builder Formy claims (re-checked 2026-10-17)', () => {
  it('claims no custom domain while it is off, and gates uploads, respondent email and Slack by plan', () => {
    const page = read('../../pages/features/ai-form-builder.vue')
    expect(page).not.toContain('דומיין')
    expect(page).toContain('ומ-Lite גם הסרת המיתוג של Formy')
    expect(page).toContain('מ-Lite: העלאת קבצים')
    expect(page).toContain('לשלוח אותו במייל לעסק, ומ-Lite גם ללקוח')
    expect(page).toContain('ומ-Basic גם התראת Slack')
    expect(page).toContain('אפשר לשתף את הקישור בוואטסאפ')
    expect(page).not.toContain('ייצוא שבועי')
  })
})

describe('templates index vendor table', () => {
  const page = read('../../pages/templates/index.vue')

  // 2026-11-20 (lane H, H1c): EasyDo, iSign, 2SIGN and iForms are verdict 1 (docs/competitive/hosts.md) and left the
  // table; PowerDoc, easy2sign and Tofsy stay as the 17 October record states them, PowerDoc linked at its home page.
  it('lists only the vendors whose facts the site may use, from the 17 October record, dated in the data', () => {
    expect(page).not.toMatch(/EasyDo|\biSign\b|\b2SIGN\b|iForms|easydo\.co\.il|\/\/(?:www\.)?isign\.co\.il|\/\/(?:www\.)?2sign\.co\.il|iforms\.co\.il/)
    expect(page).not.toContain('אין מחירון פומבי באתרים')
    expect([...page.matchAll(/sourceHref: '([^']+)'/g)].map(match => match[1])).toEqual([
      'https://powerdoc.co.il/', 'https://easy2sign.co.il/מחירון/', 'https://my.tofsy.co.il/',
    ])
    expect(page).not.toContain('powerdoc.co.il/prices')
    expect(page).toContain("const TEMPLATE_DATA_VERIFIED_ON = '17 באוקטובר 2026'")
    expect(page).toContain("const TEMPLATE_DATA_VERIFIED_ISO = '2026-10-17'")
    expect(page).toContain('<time :datetime="TEMPLATE_DATA_VERIFIED_ISO">{{ TEMPLATE_DATA_VERIFIED_ON }}</time>')
    expect(read('../../../docs/seo/briefs/compare/_batch-2026-10-17-refresh.md')).toContain('נבדקו ב-17 באוקטובר 2026')
  })

  it('states Formy forms are unlimited on every plan, as api/config/plans.php does', () => {
    const plans = read('../../../api/config/plans.php')
    expect(plans.match(/'forms' => null/g)?.length).toBe(5)
    expect(page).not.toMatch(/3 בחינמי, 50 ב-Pro|מספר הטפסים הפעילים בחשבון — 3/)
    expect(page).toContain('מספר הטפסים אינו מוגבל באף מסלול')
  })
})
