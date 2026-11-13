import { readFileSync } from 'node:fs'
import { parse } from '@vue/compiler-sfc'
import { computed, ref, type ComputedRef } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import { describe, expect, it, vi } from 'vitest'
import { localCatalogRecords, ownTemplateContentHe as templateContent } from '../support/template-content.js'
import { getBlogPost } from '../../data/seo/blog-posts.js'
import { authorPersonJsonLd, getAuthor } from '../../data/authors.js'
import { FALLBACK_PLAN_MATRIX } from '../../lib/billing/plan-matrix.js'

const slug = 'digital-signature-pricing-israel'
const post = getBlogPost(slug)!
const checkedOn = '5 בספטמבר 2026'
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
  it('keeps four explicit dated workloads rather than a full-quota price ranking', () => {
    expect(scenarios).toHaveLength(4)
    for (const scenario of scenarios) {
      expect(text(scenario.paragraphs[0])).toContain(checkedOn)
      expect(text(scenario)).toContain('ILS')
      expect(text(scenario)).toContain('מע״מ')
      expect(text(scenario)).toMatch(/חבר אחד בחשבון/)
    }
    expect(post.updatedAt).toBe('2026-10-16')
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

  it('uses explicit annual 2SIGN, Tofsy and PowerDoc totals and does not invent annual easy2sign offers', () => {
    const table = suppliers.table!
    for (const [name, monthly, annual, quota] of [
      ['Starter', 39, 421, 25],
      ['Pro', 79, 853, 100],
      ['Business', 175, 1890, 250],
    ] as const) {
      const row = table.rows.find(([label]) => label === `2SIGN ${name}`)!
      expect(numbers(row[1])).toEqual([monthly, annual])
      expect(numbers(row[2])).toEqual([quota])
      expect(row[2]).toContain('שליחות')
      expect(row[3]).toBe('ללא מע״מ')
    }
    // Re-checked 2026-10-10: MyTofsy moved from annual caps to monthly quotas
    // and now prints the annual charge for annual billing.
    for (const [name, monthly, annual, quota, yearly] of [
      ['Lite', 39.9, 418.8, 15, 180],
      ['Basic', 69.9, 718.8, 100, 1200],
      ['Pro', 114.9, 1198.8, 250, 3000],
    ] as const) {
      const row = table.rows.find(([label]) => label === `Tofsy ${name}`)!
      expect(numbers(row[1])).toEqual([monthly, annual])
      expect(numbers(row[2])).toEqual([quota, yearly])
      expect(row[2]).toContain('לחודש')
      expect(row[3]).toBe('לא אומת')
    }
    for (const [name, monthly, annual, quota, yearly] of [
      ['Power', 35, 350, 15, 200],
      ['Power Plus', 57, 564, 30, 360],
      ['Power Pro', 99, 1068, 70, 840],
    ] as const) {
      const row = table.rows.find(([label]) => label === `PowerDoc ${name}`)!
      expect(numbers(row[1])).toEqual([monthly, annual])
      expect(numbers(row[2])).toEqual([quota, yearly])
      expect(row[2]).toContain('שליחות')
      expect(row[3]).toBe('ללא מע״מ')
    }
    expect(text(suppliers)).toContain('https://tofsy.co.il/מסלולים/')
    expect(text(suppliers)).toContain('https://powerdoc.co.il/prices/')
    expect(text(suppliers)).toContain('תקופת ההתחדשות אינה מפורטת')
    expect(text(suppliers)).toContain('API')
    expect(text(suppliers)).toContain('webhooks')
    const easyAnnualCells = recurring.table!.rows.filter(([name]) => name.includes('easy2sign')).map(row => row[2])
    expect(easyAnnualCells).toEqual(['לא אומתה', 'לא אומתה'])
  })

  it('keeps public counting contradictions, tax uncertainty and workflow restrictions explicit', () => {
    const copy = text(post)
    expect(text(suppliers)).toContain('תקנון easy2sign')
    expect(text(suppliers)).toContain('שליחות ללא תלות בחתימה')
    expect(text(suppliers)).toContain('חודשית, שנתית או מוסכמת, ללא צבירה')
    expect(text(suppliers)).toContain('שליחה חוזרת')
    expect(text(suppliers)).toContain('אשרו את חלון המכסה בהצעה שלכם')
    expect(copy).toContain('ב-Formy לא מתווסף מע״מ בקופה')
    expect(copy).toContain('בסיס המע״מ והמחיר הסופי בקופה של Tofsy לא אומתו')
    expect(copy).toContain('WhatsApp אינו זמין בסבבים')
    expect(copy).toContain('השאלת שליחות מהחודש הבא')
    expect(copy).toContain('בתשלום חד-פעמי וניכוי בחודש הבא')
    expect(copy).toContain('תבניות ואנשי קשר ללא הגבלה וסבבי חתימה')
  })

  it('computes twelve monthly payments without turning them into an annual contract', () => {
    for (const row of recurring.table!.rows) {
      const [months, monthly, total] = numbers(row[1])
      expect(months).toBe(12)
      expect(total).toBe(months * monthly)
    }
    expect(text(recurring)).toContain('לא התחייבות למחיר עתידי, הצעה שנתית או מאגר שנתי')
    expect(text(recurring)).toContain('אותו מספר שקלים אינו אומר אותו מס')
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
    expect(text(seasonal)).toContain('₪125 לחודש ללא מע״מ')
    expect(text(seasonal)).toContain('₪175 לחודש ללא מע״מ')
    expect(text(seasonal)).toContain('חודש שירות אינו שנה של גישה למסמכים')
    expect(text(seasonal)).toContain('אין להניח שגישה או שמירה ממשיכות בחינם')
  })

  it('credits template-metered high volume while distinguishing stages and archive options', () => {
    const copy = text(repeated)
    expect(copy).toContain('12 × ₪120 = ₪1,440')
    expect(copy).toContain('12 × ₪200 = ₪2,400')
    expect(copy).toContain('24,000 מסמכים')
    expect(2000 * 12).toBeGreaterThan(FALLBACK_PLAN_MATRIX.tiers.pro.limits.signed_submissions_limit * 12)
    expect(copy).toContain('אינם מכסים את העומס המתמשך')
    expect(copy).toContain('אינה מכסה של 15 חתימות')
    expect(copy).toContain('30 יום ממועד החתימה')
    expect(copy).toContain('90 יום אם לא נחתם')
    expect(copy).toContain('לא בדקנו מחיקה בפועל')
    expect(copy).toContain('8.3')
    expect(copy).toContain('Amazon S3')
    expect(copy).toContain('לא נקוב שם מחיר לארכיון')
    expect(copy).toContain('תחילת מניין 90 הימים לממתין אינה מפורטת בבירור')
    expect(copy).toContain('16.2')
    expect(copy).toContain('עלות הקמה ותחזוקה נוספת')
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
      'https://easy2sign.co.il/תקנון-ותנאי-שימוש/',
      'https://www.iforms.co.il/Prices',
      'https://www.iforms.co.il/Terms',
      'https://www.2sign.co.il/pricing/',
      'https://www.2sign.co.il/תקנון-ותנאי-שימוש-מערכת-2sign/',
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
      useJourneyAnalytics: () => ({ record: recordJourney }),
      useJourneyCta: () => {},
      definePageMeta: () => {},
      defineRouteRules: () => {},
      useRoute: () => ({ params: { slug } }),
      useRuntimeConfig: () => ({ public: { appUrl: 'https://formy.co.il', appName: 'Formy' } }),
      usePublicAssetUrl: () => (path: string) => path,
      useOpnSeoMeta: (value: Record<string, unknown>) => { metadata = value },
      useHead: (value: typeof head[number]) => { head.push(value) },
      createError: ({ statusMessage }: { statusMessage: string }) => new Error(statusMessage),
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
      dateModified: '2026-10-16',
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
