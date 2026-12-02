import { readFileSync } from 'node:fs'
import { parse } from '@vue/compiler-sfc'
import { computed, ref, type ComputedRef } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import { describe, expect, it, vi } from 'vitest'
import { localCatalogRecords, ownTemplateContentHe as templateContent } from '../support/template-content.js'
import { getBlogPost } from '../../data/seo/blog-posts.js'
import { authorPersonJsonLd, getAuthor } from '../../data/authors.js'
import { FALLBACK_PLAN_MATRIX } from '../../lib/billing/plan-matrix.js'
import { isNoindexedMarketingPath } from '../../lib/seo/indexability-contract.js'

const slug = 'digital-signature-pricing-israel'
const post = getBlogPost(slug)!
const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8')
const renderer = read('../../pages/blog/[slug].vue')

function text(value: unknown): string {
  if (typeof value === 'string') return value
  if (Array.isArray(value)) return value.map(text).join('\n')
  if (value && typeof value === 'object') return Object.values(value).map(text).join('\n')
  return ''
}

function numbers(value: string): number[] {
  return [...value.matchAll(/\d+(?:,\d{3})*(?:\.\d+)?/g)].map(([number]) => Number(number.replaceAll(',', '')))
}

function section(heading: string) {
  const result = post.sections.find((item) => item.heading === heading)
  expect(result, heading).toBeDefined()
  return result!
}

const scenarios = post.sections.filter((item) => item.heading.startsWith('תרחיש '))
const formyTable = section('מסלולי Formy: מחיר חודשי, סכום שנתי ומאגר מסמכים').table!
const suppliers = section('מה מפרסמים הספקים האחרים, בלי לאחד יחידות שונות')
const recurring = section('תרחיש 2: 25 או 100 מסמכים בכל חודש לאורך שנה')
const seasonal = section('תרחיש 3: 240 מסמכים בחודש עמוס אחד')
const repeated = section('תרחיש 4: שלוש תבניות ו-2,000 מסמכים בכל חודש')
// Lane H, H3 (21 Nov 2026): the post names Formy's plans by their Hebrew labels.
const HEBREW_LABEL = { lite: 'לייט', basic: 'בייסיק', pro: 'פרו' } as const

describe('signature pricing guide: workload and offer truth', () => {
  it('keeps four explicit workloads rather than a full-quota price ranking', () => {
    expect(scenarios).toHaveLength(4)
    // 2026-11-20 (lane H, H1c; the coordinator's ruling of 06:05): the 5 September read left the post before its
    // 90 days ran out on 4 December. The scenarios state their assumptions without that date, and the oldest
    // vendor read the post shows is 10 October (test/support/blog-vendor-facts.js).
    expect(text(post)).not.toContain('5 בספטמבר')
    // Lane H, H3 (21 Nov 2026): Formy's VAT basis is stated once, in the opening section and in the answer about
    // VAT, so the scenarios no longer repeat it (see "states Formy's VAT basis once" below).
    for (const scenario of scenarios) {
      expect(text(scenario.paragraphs[0])).toMatch(/^הנחות: /)
      expect(text(scenario)).toContain('ILS')
      expect(text(scenario)).toMatch(/חבר אחד בחשבון/)
    }
    expect(post.updatedAt).toBe('2026-12-01')
    expect(post.publishedAt).toBe('2026-08-14')
    expect(post.title).not.toContain('כל הספקים')
    expect(post.metaDescription).not.toContain('כולל מע״מ')
    expect(text(post)).not.toMatch(/הנמוכה בטבלה|פי שלושה|8 לכל החיים|כל משתתף נוסף.*מוסיף יחידה|הכפילו ב-1\.18/)
    expect(post.sections.some((item) => item.table?.headers.includes('עלות ליחידה'))).toBe(false)
  })

  it.each(['lite', 'basic', 'pro'] as const)('%s quotes the current monthly rate and full annual pool', (key) => {
    const tier = FALLBACK_PLAN_MATRIX.tiers[key]
    const row = formyTable.rows.find(([name]) => name === HEBREW_LABEL[key])!
    expect(row).toBeDefined()
    expect(numbers(row[1])).toEqual([tier.price.monthly, tier.limits.signed_submissions_limit])
    expect(numbers(row[2])).toEqual([tier.price.yearly * 12, tier.limits.signed_submissions_limit * 12])
    expect(numbers(row[3])).toEqual([tier.price.yearly])
    expect(row[2]).toContain('בשנה')
  })

  it('does not sell more forms, ordinary unsigned responses or signer-count units', () => {
    const free = FALLBACK_PLAN_MATRIX.tiers.free
    const intro = text(post.sections[0])
    const plans = text(section('מסלולי Formy: מחיר חודשי, סכום שנתי ומאגר מסמכים'))
    expect(intro).toContain('מסמך אחד הוא יחידה אחת, ללא תלות במספר החותמים')
    expect(intro).toContain('ממתין לחתימה יכול לשריין יחידה')
    expect(intro).toContain('חתימה שכבר ניתנה אינה נמחקת מהספירה')
    expect(plans).toContain(`${free.limits.fields_per_form} שדות`)
    expect(plans).toContain(`${free.limits.max_signing_steps} משתתפים נוספים`)
    expect(plans).toContain('אינו כולל העלאת קבצים')
    // Lane H, H3, the claims review of 21 Nov 2026 (rows 18, 19): the no-card trial unlocks uploads and branding but
    // withholds bulk send and team invitations (PlanPolicy::TRIAL_WITHHELD_FEATURES).
    expect(plans).toContain('העלאת קבצים והסרת מיתוג נכללות במסלול לייט ומעלה, וגם בתקופת הניסיון המתאימה')
    expect(plans).toContain('שליחה מרוכזת זמינה ממסלול לייט בתשלום ואינה נפתחת בתקופת הניסיון ללא כרטיס')
    expect(plans).toContain('הזמנת חברי צוות נפתחת במסלול בייסיק בתשלום, ולא בתקופת הניסיון ללא כרטיס')
    expect(plans).toContain('המסלול החינמי ולייט כוללים חבר אחד')
    expect(formyTable.rows.map(([name]) => name)).toEqual(['החינמי', 'לייט', 'בייסיק', 'פרו'])
    expect(plans).toContain('גם מאשרים ונמעני עותק')
    // The editor sets the steps in order; copy recipients do not hold the round up, and the API also takes several
    // participants at one stage (the claims review of 21 Nov 2026, row 16: SigningFlowService waits for the earliest
    // blocking stage, and UpdateSigningStepsRequest accepts an explicit routing order).
    expect(plans).toContain('בעורך השלבים מוגדרים לפי הסדר שקבעתם; נמעני עותק אינם מעכבים את ההתקדמות, וה-API מאפשר גם כמה משתתפים באותו שלב')
    expect(plans).not.toContain('השלבים רצים אחד אחרי השני')
    expect(text(scenarios[0])).toContain('₪0 (ILS)')
    expect(text(scenarios[0])).toContain('ללא חתימה או המשך לחותם')
    expect(text(scenarios[0])).toContain('4 מסמכים חתומים או ממתינים')
    expect(text(scenarios[0])).toContain(`מכסת ${free.limits.signed_submissions_limit} המסמכים`)
    expect(free.limits.forms).toBeNull()
    expect(free.limits.submissions_per_month).toBeNull()
    expect(free.features.file_upload).toBe(false)
  })

  it('distinguishes the actual participant save ceiling from nominal uncapped plans', () => {
    const rule = read('../../../api/app/Http/Requests/Forms/UpdateSigningStepsRequest.php')
      .match(/'steps'\s*=>\s*\[[^\]]*'max:(\d+)'/)
    expect(rule).not.toBeNull()
    const plans = text(section('מסלולי Formy: מחיר חודשי, סכום שנתי ומאגר מסמכים'))
    // Lane H, H3 (21 Nov 2026): the enterprise tier is not a plan bought on the site, so the post never names it.
    expect(plans).toContain(`בפרו אין תקרת משתתפים נוספת מצד המסלול, ואפשר להגדיר עד ${Number(rule![1])} לפי תקרת השמירה הנוכחית`)
    expect(text(post)).not.toMatch(/Unlimited|מסלול ללא הגבלה|ללא הגבלה, שהמחיר/)
    expect(plans).toContain('תקרת השמירה הנוכחית')
    expect(plans).toContain('אין תקרת משתתפים נוספת מצד המסלול')
    expect(plans).not.toContain('ב-Pro אין תקרת משתתפים מוגדרת')
    for (const role of ['חותמים', 'מאשרים', 'מאשרי קבלה', 'נמעני עותק']) {
      expect(plans).toContain(role)
    }
    expect(plans).toContain('נספרים במגבלת המשתתפים, אך לא כיחידות מסמך נוספות')
    expect(plans).toContain('משיב הטופס המקורי אינו נספר בין המשתתפים הנוספים')
    expect(FALLBACK_PLAN_MATRIX.tiers.pro.limits.max_signing_steps).toBeNull()
    expect(FALLBACK_PLAN_MATRIX.tiers.enterprise.limits.max_signing_steps).toBeNull()
  })

  // 2SIGN and iForms left the guide on 2026-11-18 (lane H, batch H1b): no row,
  // figure or link of theirs is left. The easy2sign and PowerDoc rows name no
  // plan: the 10 October record of their price lists names none (the
  // coordinator's rulings of 18 Nov 2026, 20:11 and 20:13), while it names
  // Tofsy's.
  it('leaves no row, figure or link of 2SIGN or iForms', () => {
    expect(text(post)).not.toMatch(/2SIGN|iForms|\/\/(?:www\.)?2sign\.co\.il|iforms\.co\.il/)
    expect(suppliers.table!.rows.map(([label]) => label)).toEqual([
      'easy2sign', 'easy2sign', 'easy2sign',
      'Tofsy Lite', 'Tofsy Basic', 'Tofsy Pro',
      'PowerDoc', 'PowerDoc', 'PowerDoc',
    ])
    expect(text(post)).not.toMatch(/Power Plus|Power Pro|PowerDoc Power|easy2sign Pro/)
  })

  it('uses explicit annual Tofsy and PowerDoc totals and does not invent annual easy2sign offers', () => {
    const table = suppliers.table!
    // Re-checked 2026-10-10: MyTofsy moved from annual caps to monthly quotas
    // and now prints the annual charge for annual billing.
    // The 10 October record gives a yearly count for Lite only (180); Basic and Pro show their monthly quota.
    for (const [name, monthly, annual, quotas] of [
      ['Lite', 39.9, 418.8, [15, 180]],
      ['Basic', 69.9, 718.8, [100]],
      ['Pro', 114.9, 1198.8, [250]],
    ] as const) {
      const row = table.rows.find(([label]) => label === `Tofsy ${name}`)!
      expect(numbers(row[1])).toEqual([monthly, annual])
      expect(numbers(row[2])).toEqual([...quotas])
      expect(row[2]).toContain('לחודש')
      expect(row[3]).toBe('לא אומת')
    }
    const powerDocRows = table.rows.filter(([label]) => label === 'PowerDoc')
    for (const [index, [monthly, annual, quota, yearly]] of [
      [35, 350, 15, 200],
      [57, 564, 30, 360],
      [99, 1068, 70, 840],
    ].entries()) {
      const row = powerDocRows[index]
      expect(numbers(row[1])).toEqual([monthly, annual])
      expect(numbers(row[2])).toEqual([quota, yearly])
      expect(row[2]).toContain('שליחות')
      expect(row[3]).toBe('ללא מע״מ')
    }
    expect(text(suppliers)).toContain('https://tofsy.co.il/מסלולים/')
    // PowerDoc is linked at its home page only (the 2026-11-18 ruling on its site).
    expect(text(suppliers)).toContain('https://powerdoc.co.il/')
    expect(text(post)).not.toContain('https://powerdoc.co.il/prices/')
    expect(text(suppliers)).toContain('תקופת ההתחדשות אינה מפורטת')
    expect(text(suppliers)).toContain('API')
    expect(text(suppliers)).toContain('webhooks')
    // Scenario 2's easy2sign rows were read on 5 September and left with that read (H1c).
    expect(recurring.table!.rows.map(([name]) => name)).toEqual(['25 בחודש: מסלול לייט של Formy', '100 בחודש: מסלול בייסיק של Formy'])
  })

  it('keeps tax uncertainty and the counting questions explicit', () => {
    const copy = text(post)
    expect(text(suppliers)).toContain('שליחה חוזרת')
    expect(copy).toContain('ב-Formy המחיר המוצג הוא הסכום הסופי ולא מתווסף מע״מ בקופה')
    expect(copy).toContain('בסיס המע״מ והמחיר הסופי בקופה של Tofsy לא אומתו')
    // easy2sign's terms, its scenario offers and its features were read on 5 September and left the post with
    // that read (H1c); its 10 October price list stays.
    expect(copy).not.toMatch(/תקנון easy2sign|ללא תלות בחתימה|ללא צבירה|easy2sign Basic|easy2sign Business|תבניות ואנשי קשר ללא הגבלה|הסתייגות התקנון/)
    expect(text(suppliers)).toContain('מחירון easy2sign')
  })

  it('computes twelve monthly payments without turning them into an annual contract', () => {
    for (const row of recurring.table!.rows) {
      const [months, monthly, total] = numbers(row[1])
      expect(months).toBe(12)
      expect(total).toBe(months * monthly)
    }
    expect(text(recurring)).toContain('לא התחייבות למחיר עתידי, הצעה שנתית או מאגר שנתי')
    expect(text(recurring)).toContain('אין כאן הבטחה למספר מסמכים שהושלמו')
  })

  it('shows a cheaper one-month Formy option without promising a year of retained access', () => {
    const { lite, basic, pro } = FALLBACK_PLAN_MATRIX.tiers
    expect(lite.limits.signed_submissions_limit).toBeLessThan(240)
    expect(basic.limits.signed_submissions_limit).toBeLessThan(240)
    expect(lite.limits.signed_submissions_limit * 12).toBeGreaterThanOrEqual(240)
    expect(pro.limits.signed_submissions_limit).toBeGreaterThanOrEqual(240)
    expect(pro.price.monthly).toBeLessThan(lite.price.yearly * 12)
    expect(text(seasonal)).toContain('₪179')
    expect(text(seasonal)).toContain('₪348')
    expect(text(seasonal)).toContain('חודש שירות אינו שנה של גישה למסמכים')
    expect(text(seasonal)).toContain('אין להניח שגישה או שמירה ממשיכות בחינם')
  })

  it('credits template-metered pricing for high volume without stating any vendor\'s ladder', () => {
    const copy = text(repeated)
    const { pro } = FALLBACK_PLAN_MATRIX.tiers
    expect(copy).toContain('24,000 מסמכים')
    expect(2000 * 12).toBeGreaterThan(pro.limits.signed_submissions_limit * 12)
    expect(copy).toContain('אינם מכסים את העומס המתמשך')
    expect(copy).toContain('ספק שמתמחר לפי מספר התבניות ולא לפי נפח עשוי להתאים יותר לעומס הזה')
    expect(copy).toContain(`מסלול פרו של Formy עולה ₪${pro.price.monthly} בחיוב חודשי או ₪${(pro.price.yearly * 12).toLocaleString('en-US')} לשנה`)
    expect(copy).not.toContain('לא מתווסף מע״מ בקופה')
    expect(copy).toContain('הצעה לנפח גבוה אינה בהכרח ארכיון ללא הגבלת זמן')
  })

  // Lane H, H3 (21 Nov 2026; the coordinator's conditions for the plan of 21:55): the note was repeated nine times.
  // It stays in the opening section and in the answer about VAT, which stands on its own in FAQPage.
  it('states Formy\'s VAT basis once, in the opening section and in the answer about VAT', () => {
    const note = 'ב-Formy המחיר המוצג הוא הסכום הסופי ולא מתווסף מע״מ בקופה; החשבונית היא של Paddle ולא חשבונית מס ישראלית'
    expect(text(post.sections[0].paragraphs)).toContain(note)
    const vatAnswer = post.faqs.find(faq => faq.question === 'האם המחירים במדריך כוללים מע״מ?')!.answer
    expect(vatAnswer).toContain(note)
    expect(text(post).split('לא מתווסף מע״מ בקופה')).toHaveLength(3)
    expect(post.intro).toContain('והם הסכום הסופי לתשלום')
    expect(post.intro).not.toContain('מע״מ בקופה')
  })

  // Lane H, H3 (21 Nov 2026): /blog/digital-signature-hidden-costs answers 301 to this post, and what it had that
  // this post lacked moved here as one section after the scenarios.
  it('moves in what else counts besides documents, with Formy\'s own meter stated truly', () => {
    const moved = section('מה עוד נספר חוץ ממסמכים')
    expect(post.sections.indexOf(moved)).toBe(post.sections.indexOf(repeated) + 1)
    const copy = text(moved)
    const { lite, basic, pro, free } = FALLBACK_PLAN_MATRIX.tiers
    expect(moved.list).toHaveLength(6)
    expect(copy).toContain('Formy היא אחד השירותים שבהשוואה')
    expect(copy).toContain('https://signflow.co.il/pricing/')
    expect(copy).toContain('https://powerdoc.co.il/')
    expect(copy).not.toContain('https://powerdoc.co.il/prices/')
    // The facts review of 21 Nov 2026 (M1): each add-on line names its later partial read, then "מאז לא קראנו שוב".
    expect(copy).not.toContain('ולא קראנו שוב מאז')
    expect(copy).toContain('כפי שקראנו אותו ב-17 באוקטובר 2026 (את מחירי התבנית והשליחה המרוכזת קראנו בו שוב ב-4 בנובמבר 2026, ומאז לא קראנו אותו שוב)')
    expect(copy).toContain('כפי שקראנו ב-10 באוקטובר 2026 ושוב ב-17 באוקטובר 2026 (את קרדיטי הוואטסאפ גם ב-4 בנובמבר 2026, ומאז לא קראנו שוב)')
    expect(text(suppliers)).toContain('קראנו ב-10 באוקטובר 2026 ושוב ב-17 באוקטובר 2026, ואת חלק מהנתונים גם ב-4 בנובמבר 2026; מאז לא קראנו אותם שוב')
    // Approvers and copy recipients count toward the participants of a round, never as document units
    // (FormSigningStepController counts every step; only a sign step is metered).
    expect(copy).toContain('מספר המשתתפים בכל סבב, שבו נספרים גם מאשרים ונמעני עותק, אבל לא כיחידות מסמך')
    expect(copy).not.toMatch(/אינם נספרים כלל|תעודת (?:ה)?השלמה|שובל הביקורת|קוד חד-פעמי|18%/)
    // The claims review of 21 Nov 2026, rows 45 and 46: a bulk batch is metered by the ordinary rules (a fill invitation
    // reserves nothing at dispatch), and an unsigned response routed to a signer can reserve a unit.
    expect(copy).toContain('שליחה מרוכזת זמינה ממסלול לייט בתשלום, ולא בתקופת הניסיון ללא כרטיס, ללא דמי שליחה מרוכזת נפרדים')
    expect(copy).toContain('הזמנה למילוי אינה משריינת יחידה בעת השליחה')
    expect(copy).toContain('גם תגובה שטרם נחתמה יכולה לשריין יחידה אם היא נשלחת לחותם')
    expect(copy).not.toMatch(/כל מסמך שנשלח בה נספר|כל עוד אין בו חתימה/)
    expect(lite.features.bulk_send).toBe(true)
    expect(free.features.bulk_send).toBe(false)
    expect(copy).toContain('והזמנת חברי צוות נפתחת במסלול בייסיק (לא בתקופת הניסיון)')
    expect(lite.features.team_invites).toBe(false)
    expect(basic.features.team_invites).toBe(true)
    expect(copy).toContain(`המסלול החינמי ולייט כוללים מושב אחד, בייסיק כולל ${basic.limits.included_seats} ופרו כולל ${pro.limits.included_seats}`)
    expect([free.limits.included_seats, lite.limits.included_seats]).toEqual([1, 1])
    const seat = FALLBACK_PLAN_MATRIX.extra_seat_price
    expect(copy).toContain(`כל מושב נוסף עולה ${seat.monthly} ₪ לחודש, או ${seat.yearly} ₪ לחודש בחיוב שנתי`)
    expect(copy).toContain('סבבי חתימה זמינים בכל המסלולים, כולל המסלול החינמי')
    expect(free.features.signing_flows).toBe(true)
    expect(copy).toContain('הגישה נשארת עד סוף התקופה ששולמה, ואז החשבון עובר למסלול החינמי')
    // Its proofreading fixes (the Hebrew review): "בררו", "לאותו בסיס", and the Hebrew plan label.
    expect(copy).toContain('בררו מולם')
    expect(copy).toContain('לאותו בסיס')
    expect(copy).not.toMatch(/ברור אם|\b(?:Free|Lite|Basic|Pro|Unlimited)\b/)
    expect(text(post)).not.toContain('digital-signature-hidden-costs')
  })

  it('writes no dash, guillemet or bidi mark, and names Formy\'s plans in Hebrew', () => {
    const { provenance, ...rendered } = post
    expect(provenance.approvedBy).toContain('\u2014')
    expect(text(rendered)).not.toMatch(/[\u2013\u2014\u00ab\u00bb\u200e\u200f\u202a-\u202e\u2066-\u2069]/)
    expect(text(rendered)).not.toMatch(/Formy (?:Free|Lite|Basic|Pro)\b|\b(?:Free|Lite|Basic|Pro) (?:חודשי|שנתי)/)
    expect(post.intro).toMatch(/^ב-Formy המסלול החינמי כולל 5 מסמכים חתומים בחודש/)
  })
})

describe('signature pricing guide: existing navigation and server metadata', () => {
  it('uses primary-source links, real clean template previews and the existing Free signup ref', () => {
    const links = post.sections.flatMap(item => item.paragraphs.flatMap(paragraph =>
      Array.isArray(paragraph) ? paragraph.filter(segment => typeof segment === 'object' && segment.to).map(segment => segment.to) : [],
    ))
    // Vendor pages are outside links: href segments, which open in a new tab with rel="noopener nofollow".
    const outside = post.sections.flatMap(item => item.paragraphs.flatMap(paragraph =>
      Array.isArray(paragraph) ? paragraph.filter(segment => typeof segment === 'object' && segment.href).map(segment => segment.href) : [],
    ))
    for (const source of [
      'https://my.tofsy.co.il/',
      'https://easy2sign.co.il/מחירון/',
      'https://powerdoc.co.il/',
    ]) {
      expect(outside).toContain(source)
      expect(links).not.toContain(source)
    }

    const catalog: Array<{ slug: string }> = localCatalogRecords()
    const knownTemplates = new Set([...catalog.map(template => template.slug), ...Object.keys(templateContent)])
    const previews = links.filter(link => link.startsWith('/templates/'))
    expect(previews).toHaveLength(2)
    for (const preview of previews) {
      expect(preview).not.toMatch(/[?#]/)
      expect(knownTemplates.has(preview.slice('/templates/'.length)), preview).toBe(true)
    }
    expect(post.commercialCallout.to).toBe('/pricing')
    expect(post.cta.to).toBe('/pricing')
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [{ path: '/register', name: 'register', component: {} }],
    })
    const registration = router.resolve({ name: 'register', query: { ref: post.cta.ref } })
    expect(registration.href).toBe('/register?ref=blog_digital_signature_pricing_israel')
    expect(registration.query).not.toHaveProperty('plan')
    expect(renderer).toContain("query: { ref: post.cta.ref }")
  })

  it('executes the real blog server setup with matching visible content, canonical and schema', async () => {
    const head: Array<{
      link: Array<{ rel: string; href: ComputedRef<string> }>
      script: Array<{ key: string; innerHTML: ComputedRef<string> }>
    }> = []
    let metadata: Record<string, unknown> = {}
    const recordJourney = vi.fn()
    const dependencies = {
      computed,
      ref,
      getBlogPost,
      getAuthor,
      authorPersonJsonLd,
      isNoindexedMarketingPath,
      useJourneyAnalytics: () => ({ record: recordJourney }),
      useJourneyCta: () => {},
      definePageMeta: () => {},
      defineRouteRules: () => {},
      useRoute: () => ({ params: { slug } }),
      useRuntimeConfig: () => ({ public: { appUrl: 'https://formy.co.il', appName: 'Formy' } }),
      usePublicAssetUrl: () => (path: string) => path,
      useOpnSeoMeta: (value: Record<string, unknown>) => { metadata = value },
      useHead: (value: typeof head[number]) => { head.push(value) },
      createError: ({ message, statusMessage }: { message?: string; statusMessage?: string }) => new Error(message ?? statusMessage),
      usePageImages: async () => computed(() => null),
    }
    // Follow the route-SEO suite's pattern: execute actual SFC setup, not a duplicate schema builder.
    // The setup awaits the post's images, so it runs as an async function.
    const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor
    const source = parse(renderer).descriptor.scriptSetup!.content
      .replace(/^[\t ]*import\s[\s\S]*?\sfrom\s+['"][^'"]+['"];?\s*$/gm, '')
    await new AsyncFunction('dependencies', `const { ${Object.keys(dependencies).join(', ')} } = dependencies\n${source}`)(dependencies)

    expect(recordJourney).not.toHaveBeenCalled()
    const canonical = `https://formy.co.il/blog/${slug}`
    expect(metadata.title).toBe(post.metaTitle)
    expect(metadata.description).toBe(post.metaDescription)
    expect(head).toHaveLength(1)
    expect(head[0].link.find(link => link.rel === 'canonical')!.href.value).toBe(canonical)
    const schema = (key: string) => JSON.parse(head[0].script.find(script => script.key === key)!.innerHTML.value)
    const article = schema('blog-post-jsonld')
    expect(article).toMatchObject({
      '@type': 'BlogPosting',
      headline: post.title,
      description: post.metaDescription,
      datePublished: '2026-08-14',
      dateModified: '2026-12-01',
      url: canonical,
      inLanguage: 'he-IL',
    })
    expect(article).not.toHaveProperty('offers')
    expect(schema('blog-post-faq-jsonld').mainEntity).toEqual(post.faqs.map(faq => ({
      '@type': 'Question',
      name: faq.question,
      acceptedAnswer: { '@type': 'Answer', text: faq.answer },
    })))
    const howTo = schema('blog-post-howto-jsonld')
    expect(howTo.step.map((step: { text: string }) => step.text)).toEqual(post.howTo.steps.map(step => step.text))
    expect(howTo).not.toHaveProperty('estimatedCost')
    expect(renderer).toContain('dir="rtl"')
    expect(renderer).toContain('v-for="faq in post.faqs"')
    expect(renderer).toContain('v-for="(section, sIndex) in post.sections"')
  })
})
