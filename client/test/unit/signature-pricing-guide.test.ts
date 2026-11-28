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
const suppliers = section('מה מפרסמים הספקים האחרים — בלי לאחד יחידות שונות')
const recurring = section('תרחיש 2: 25 או 100 מסמכים בכל חודש לאורך שנה')
const seasonal = section('תרחיש 3: 240 מסמכים בחודש עמוס אחד')
const repeated = section('תרחיש 4: שלוש תבניות ו-2,000 מסמכים בכל חודש')

describe('signature pricing guide: workload and offer truth', () => {
  it('keeps four explicit workloads rather than a full-quota price ranking', () => {
    expect(scenarios).toHaveLength(4)
    // 2026-11-20 (lane H, H1c; the coordinator's ruling of 06:05): the 5 September read left the post before its
    // 90 days ran out on 4 December. The scenarios state their assumptions without that date, and the oldest
    // vendor read the post shows is 10 October (test/support/blog-vendor-facts.js).
    expect(text(post)).not.toContain('5 בספטמבר')
    for (const scenario of scenarios) {
      expect(text(scenario.paragraphs[0])).toMatch(/^הנחות: /)
      expect(text(scenario)).toContain('ILS')
      expect(text(scenario)).toContain('מע״מ')
      expect(text(scenario)).toMatch(/חבר אחד בחשבון/)
    }
    expect(post.updatedAt).toBe('2026-11-20')
    expect(post.publishedAt).toBe('2026-08-14')
    expect(post.title).not.toContain('כל הספקים')
    expect(post.metaDescription).not.toContain('כולל מע״מ')
    expect(text(post)).not.toMatch(/הנמוכה בטבלה|פי שלושה|8 לכל החיים|כל משתתף נוסף.*מוסיף יחידה|הכפילו ב-1\.18/)
    expect(post.sections.some((item) => item.table?.headers.includes('עלות ליחידה'))).toBe(false)
  })

  it.each(['lite', 'basic', 'pro'] as const)('%s quotes the current monthly rate and full annual pool', (key) => {
    const tier = FALLBACK_PLAN_MATRIX.tiers[key]
    const row = formyTable.rows.find(([name]) => name === tier.name)!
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
    expect(plans).toContain('העלאת קבצים, הסרת מיתוג ושליחה מרוכזת נפתחות ב-Lite')
    expect(plans).toContain('שיתוף צוות נפתח ב-Basic')
    expect(plans).toContain('Free ו-Lite כוללים חבר אחד')
    expect(plans).toContain('גם מאשרים ונמעני עותק')
    // Rounds are sequential only; the guide says so instead of counting parallel steps.
    expect(plans).toContain('השלבים רצים אחד אחרי השני')
    expect(plans).not.toMatch(/במקביל|מקבילי/)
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
    expect(plans).toContain(`עד ${Number(rule![1])} ב-Pro וב-Unlimited`)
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
    expect(recurring.table!.rows.map(([name]) => name)).toEqual(['25 בחודש: Formy Lite', '100 בחודש: Formy Basic'])
  })

  it('keeps tax uncertainty and the counting questions explicit', () => {
    const copy = text(post)
    expect(text(suppliers)).toContain('שליחה חוזרת')
    expect(copy).toContain('ב-Formy לא מתווסף מע״מ בקופה')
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
    expect(copy).toContain('המחיר המוצג הוא הסכום הסופי ולא מתווסף מע״מ בקופה; החשבונית היא של Paddle ולא חשבונית מס ישראלית')
    expect(copy).toContain('הצעה לנפח גבוה אינה בהכרח ארכיון ללא הגבלת זמן')
  })
})

describe('signature pricing guide: existing navigation and server metadata', () => {
  it('uses primary-source links, real clean template previews and the existing Free signup ref', () => {
    const links = post.sections.flatMap(item => item.paragraphs.flatMap(paragraph =>
      Array.isArray(paragraph) ? paragraph.filter(segment => typeof segment === 'object' && segment.to).map(segment => segment.to) : [],
    ))
    for (const source of [
      'https://my.tofsy.co.il/',
      'https://easy2sign.co.il/מחירון/',
      'https://powerdoc.co.il/',
    ]) expect(links).toContain(source)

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
      dateModified: '2026-11-20',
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
