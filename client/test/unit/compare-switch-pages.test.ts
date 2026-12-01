// The switching pages (comparisonSwitchPages in data/seo/comparison-pages.js):
// /compare/<slug> pages for a reader moving from the product the page names.
// They state Formy's facts and the law only, ask neutral questions the reader
// answers from their own account, stay live with the site's default share
// card, and leave the comparison lists
// (docs/seo/decision-log/2026-11-18-compare-h1b-switching-pages.md). Since
// 2026-11-26 five of them are indexed again and listed as switching pages
// (INDEXED_SWITCH_PAGE_SLUGS,
// docs/seo/decision-log/2026-11-26-seo-geo-helpful-content-sweep.md); the
// rest say "noindex, follow".
import { readFileSync } from 'node:fs'
import { compile } from '@vue/compiler-dom'
import { parse } from '@vue/compiler-sfc'
import { JSDOM } from 'jsdom'
import * as Vue from 'vue'
import { renderToString } from 'vue/server-renderer'
import { createMemoryHistory, createRouter } from 'vue-router'
import { describe, expect, it } from 'vitest'
import {
  comparisonCategories,
  comparisonPages,
  comparisonSwitchPages,
  getCompareRoutePage,
  getComparisonPage,
  INDEXED_SWITCH_PAGE_SLUGS,
  SWITCH_SHARE_CARD_ALT,
  switchLawLevels,
} from '../../data/seo/comparison-pages.js'
import { STANDING_APPROVAL } from '../../data/editorial/standing-approval.js'
import { TOMER_GAL, authorPersonJsonLd } from '../../data/authors.js'
import { FALLBACK_PLAN_MATRIX } from '../../lib/billing/plan-matrix.js'
import { contentProvenanceNote } from '../../lib/seo/content-provenance-note.js'
import {
  NOINDEXED_MARKETING_PAGES,
  isNoindexedMarketingPath,
  pathIsInSitemapExclude,
  pathIsIndexableMarketingRoute,
} from '../../lib/seo/indexability-contract.js'
import { auditTitle, BRAND, renderTitleWithBrand } from '../../lib/seo/serp-appearance.js'

type Link = { label: string, to: string }
type SwitchPage = {
  slug: string, kind: string, competitor: string, eyebrow: string, title: string, subtitle: string
  metaTitle: string, metaDescription: string, heroAlt: string, primaryCta: string, secondaryCta: string
  hostVerdict: number, lawLevels: boolean, vendorLinks: { label: string, href: string }[]
  provenance: { capabilities: string[], lastVerified: string, author: string, approvedBy: string }
  checks: { title: string, items: { title: string, body: string }[] }
  formyFacts: { title: string, rows: { need: string, formy: string }[] }
  migrationTitle: string, migrationSteps: { title: string, body: string }[]
  templateLinks: Link[], guideLinks: Link[], faqs: { question: string, answer: string }[]
}

const pages = comparisonSwitchPages as SwitchPage[]
const cases = pages.map(page => [page.slug, page] as const)
const indexed = new Set<string>(INDEXED_SWITCH_PAGE_SLUGS)
const noindexedCases = cases.filter(([slug]) => !indexed.has(slug))
const indexedCases = cases.filter(([slug]) => indexed.has(slug))

const SLUGS = ['typeform', 'microsoft-forms', 'surveymonkey', 'wix', 'fillout', 'docusign', 'easydo', 'iforms', 'isign', '2sign']
const SIGNING = ['fillout', 'docusign', 'easydo', 'iforms', 'isign', '2sign']
// The products of the switching pages, by the names the pages give them.
const PRODUCTS = ['Typeform', 'Microsoft', 'SurveyMonkey', 'Wix', 'Fillout', 'DocuSign', 'EasyDo', 'iForms', 'iSign', '2SIGN']
const HOMES: Record<string, string[]> = {
  'typeform': ['https://www.typeform.com/'],
  'microsoft-forms': ['https://forms.office.com/'],
  'surveymonkey': ['https://www.surveymonkey.com/'],
  'wix': ['https://www.wix.com/'],
  'fillout': ['https://www.fillout.com/'],
  'docusign': ['https://www.docusign.com/', 'https://ecom.docusign.com/plans-and-pricing/esignature'],
  'easydo': ['https://easydo.co.il/'],
  'iforms': ['https://www.iforms.co.il/'],
  'isign': ['https://isign.co.il/'],
  '2sign': ['https://www.2sign.co.il/'],
}
const KEYS = [
  'slug', 'kind', 'provenance', 'competitor', 'eyebrow', 'title', 'subtitle', 'metaTitle', 'metaDescription', 'heroAlt',
  'primaryCta', 'secondaryCta', 'hostVerdict', 'lawLevels', 'vendorLinks', 'checks', 'formyFacts', 'migrationTitle',
  'migrationSteps', 'templateLinks', 'guideLinks', 'faqs',
]
const { lite, basic, pro } = FALLBACK_PLAN_MATRIX.tiers
const yearly = (price: number) => (price * 12).toLocaleString('en-US')
const PRICES = `לייט: ${lite.price.monthly} ₪ לחודש, או ${lite.price.yearly} ₪ לחודש בחיוב שנתי (${yearly(lite.price.yearly)} ₪ לשנה). `
  + `בייסיק: ${basic.price.monthly} ₪ לחודש, או ${basic.price.yearly} ₪ לחודש בחיוב שנתי (${yearly(basic.price.yearly)} ₪ לשנה). `
  + `פרו: ${pro.price.monthly} ₪ לחודש, או ${pro.price.yearly} ₪ לחודש בחיוב שנתי (${yearly(pro.price.yearly)} ₪ לשנה). `
  + 'המחיר המוצג הוא הסכום הסופי ולא מתווסף מע״מ בקופה; החשבונית היא של Paddle ולא חשבונית מס ישראלית.'

describe('switching pages: what they are', () => {
  it('are the ten verdict-1 pages left (the DocuSign alternatives page merged into /compare/docusign on 26 Nov 2026), out of the comparison data', () => {
    expect(pages.map(page => page.slug).sort()).toEqual([...SLUGS].sort())
    for (const page of pages) {
      expect(getComparisonPage(page.slug), page.slug).toBeNull()
      expect(getCompareRoutePage(page.slug), page.slug).toBe(page)
      expect(getCompareRoutePage(`/${page.slug}/`), page.slug).toBe(page)
      const listed = comparisonCategories.flatMap(category => category.slugs)
      if (indexed.has(page.slug)) expect(listed.filter(slug => slug === page.slug)).toHaveLength(1)
      else expect(listed).not.toContain(page.slug)
      expect(comparisonPages.map(entry => entry.slug)).not.toContain(page.slug)
    }
    expect(getCompareRoutePage('jotform')).toBe(getComparisonPage('jotform'))
    expect(getCompareRoutePage('no-such-page')).toBeNull()
  })

  it('indexes exactly the six pages of the owner\'s decisions (26 Nov 2026, and iSign on 28 Nov 2026)', () => {
    expect([...INDEXED_SWITCH_PAGE_SLUGS].sort()).toEqual(['2sign', 'docusign', 'easydo', 'iforms', 'isign', 'typeform'])
  })

  it.each(indexedCases)('%s is indexable and in the sitemap', (slug) => {
    const path = `/compare/${slug}`
    expect(isNoindexedMarketingPath(path)).toBe(false)
    expect(pathIsInSitemapExclude(path)).toBe(false)
    expect(pathIsIndexableMarketingRoute(path)).toBe(true)
  })

  it.each(noindexedCases)('%s leaves the index but stays crawlable', (slug) => {
    const path = `/compare/${slug}`
    expect(isNoindexedMarketingPath(path)).toBe(true)
    expect(NOINDEXED_MARKETING_PAGES[path].approval).toBe('host verdict 1')
    expect(pathIsInSitemapExclude(path)).toBe(true)
    expect(pathIsIndexableMarketingRoute(path)).toBe(false)
  })

  it.each(cases)('%s carries only the fields of a switching page', (_slug, page) => {
    expect(Object.keys(page)).toEqual(KEYS)
    expect(page.kind).toBe('switch')
    expect(page.hostVerdict).toBe(1)
    expect(page.provenance).toEqual({
      capabilities: expect.any(Array),
      lastVerified: '2026-11-18',
      author: 'tomer-gal',
      approvedBy: STANDING_APPROVAL.approval,
    })
    expect(page.provenance.capabilities.length).toBeGreaterThan(3)
    expect(new Set(page.provenance.capabilities).size).toBe(page.provenance.capabilities.length)
    expect(page.lawLevels).toBe(SIGNING.includes(page.slug))
    expect(page.checks.items.length).toBeGreaterThanOrEqual(5)
    expect(page.checks.items.length).toBeLessThanOrEqual(7)
    expect(page.formyFacts.rows.length).toBeGreaterThanOrEqual(6)
    expect(page.formyFacts.rows.at(-1)).toEqual({ need: 'מחיר', formy: PRICES })
    expect(page.migrationSteps.length).toBeGreaterThanOrEqual(4)
    expect(page.faqs.length).toBeGreaterThanOrEqual(3)
    // The image a switching page shares is the site's default card.
    expect(page.heroAlt).toBe(SWITCH_SHARE_CARD_ALT)
  })
})

describe('switching pages: Formy\'s facts and the law, nothing about the other product', () => {
  it.each(cases)('%s names its product only to identify it', (_slug, page) => {
    const own = page.competitor.split(' ')[0]
    const others = PRODUCTS.filter(name => !page.competitor.startsWith(name))
    const copy = JSON.stringify(page)
    for (const name of others) expect(copy, name).not.toContain(name)
    // What Formy includes, and what it answers, is about Formy.
    for (const row of page.formyFacts.rows) expect(`${row.need} ${row.formy}`, row.need).not.toContain(own)
    for (const faq of page.faqs) expect(`${faq.question} ${faq.answer}`, faq.question).not.toContain(own)
    for (const item of page.checks.items) expect(`${item.title} ${item.body}`, item.title).not.toContain(own)
  })

  it.each(cases)('%s compares nothing and names no plan in Latin', (_slug, page) => {
    const copy = JSON.stringify(page)
    expect(copy).not.toMatch(/לעומת|במקום|בניגוד|זול|יקר|עדיף|מתחר|טוב יותר/)
    expect(copy).not.toMatch(/\b(?:Free|Lite|Basic|Pro|Plus|Business|Starter|Enterprise|Unlimited|Premium|Team)\b/)
    expect(copy).not.toMatch(/\$|דולר|יורו|USD|EUR/)
    expect(copy).not.toMatch(/[\u00AB\u00BB]/)
    // Never why the page states no facts about the other product.
    expect(copy).not.toMatch(/תנאי השימוש|robots|לא מורשים|אסור לנו/)
  })

  it.each(cases)('%s states the billing words exactly as /pricing and the claims guard allow', (_slug, page) => {
    const copy = JSON.stringify(page)
    // Paddle's invoice is not an Israeli tax invoice; Formy issues none.
    expect(copy).not.toMatch(/Formy\s+(?:מנפיקה|מוציאה|מפיקה|שולחת)\s+חשבונית/)
    expect(copy).not.toMatch(/Formy מנפיקה חתימה מאושרת|חתימה מאושרת של Formy|אימות זהות ב-?SMS|מאמת את זהות החותם/)
    // A one-time code shows access to an inbox or a phone, never who signed.
    if (/קוד חד-פעמי/.test(copy)) expect(copy).toMatch(/ולא (?:מוכיח )?זהות|ולא זהות/)
  })

  it('imports a form the way the product does: one JSON file of the definition, never a link', () => {
    const he = JSON.parse(readFileSync(new URL('../../i18n/lang/he.json', import.meta.url), 'utf8'))
    expect(he.forms.create.wizard.import_link).toBe('ייבוא מכלי טפסים אחרים')
    expect(he.forms.create.import.title).toBe('ייבוא טופס קיים')
    expect(he.forms.create.import.drop_hint).toContain('5 MB')
    for (const [slug, product] of [['typeform', 'Typeform'], ['fillout', 'Fillout']]) {
      const step = (getCompareRoutePage(slug) as SwitchPage).migrationSteps[0]
      expect(step.body).toContain(`ביצירת טופס חדש, לוחצים על "ייבוא מכלי טפסים אחרים", ובחלון "ייבוא טופס קיים" בוחרים ${product} כמערכת המקורית ומעלים קובץ JSON אחד עם הגדרת הטופס, עד 5 MB`)
      expect(step.body).toContain('תנאים, חישובים ותגובות לא עוברים')
    }
    // FormImportService maps every Typeform choice question to a single choice and reads only top-level fields.
    expect((getCompareRoutePage('typeform') as SwitchPage).migrationSteps[0].body)
      .toContain('כל שאלת בחירה נוצרת כבחירה יחידה, ושאלות שנמצאות בקובץ בתוך קבוצה לא עוברות')
    expect(JSON.stringify(pages)).not.toMatch(/כתובת ציבורית של טופס|מדביקים כתובת|הדביקו קישור/)
  })

  it('quotes the law\'s three levels and section 2 as the consolidated text reads', () => {
    expect(switchLawLevels.levels.map(level => level.name)).toEqual(['חתימה אלקטרונית', 'חתימה אלקטרונית מאובטחת', 'חתימה אלקטרונית מאושרת'])
    expect(switchLawLevels.levels[0].body).toBe('"חתימה שהיא מידע אלקטרוני או סימן אלקטרוני, שהוצמד או שנקשר למסר אלקטרוני".')
    expect(switchLawLevels.levels[1].body).toContain('הופקה באמצעי חתימה הניתן לשליטתו הבלעדית')
    expect(switchLawLevels.levels[2].body).toContain('"חתימה אלקטרונית מאובטחת אשר גורם מאשר הנפיק תעודה אלקטרונית מאושרת בדבר אמצעי אימות החתימה המזהה אותה"')
    expect(switchLawLevels.levels[2].body).toContain('"גורם המנפיק תעודות אלקטרוניות מאושרות, והרשום במרשם לפי הוראות חוק זה"')
    expect(switchLawLevels.requirement).toContain('"חתימה אלקטרונית אחרת, ובלבד שמתקיימות, ברמת ודאות מספקת בנסיבות העניין, התכליות לדרישת החתימה בהתאם לאותו חיקוק"')
    // Section 2(ב), not 2(א), sets the First Schedule's exceptions: some documents need an approved signature,
    // and some cannot be signed electronically at all.
    expect(switchLawLevels.requirement).toContain('סעיף 2(ב) קובע חריגים לסוגי המסמכים שבתוספת הראשונה לחוק')
    expect(switchLawLevels.requirement).not.toContain('למעט סוגי המסמכים')
    expect(switchLawLevels.formy).toContain('Formy אינה גורם מאשר ואינה מנפיקה חתימה מאושרת')
    expect(switchLawLevels.disclaimer).toBe('זה הסבר כללי, לא ייעוץ משפטי למסמך מסוים.')
    expect(switchLawLevels.links.map(link => link.href)).toEqual([
      'https://he.wikisource.org/wiki/חוק_חתימה_אלקטרונית#סעיף_1',
      'https://he.wikisource.org/wiki/חוק_חתימה_אלקטרונית#סעיף_2',
      'https://he.wikisource.org/wiki/חוק_חתימה_אלקטרונית#תוספת_ראשונה',
    ])
    for (const link of switchLawLevels.links) expect(link.label).toContain('נקרא ב-18 בנובמבר 2026')
  })
})

describe('switching pages: titles, links and the reader\'s next step', () => {
  it.each(cases)('%s titles itself as a switching guide, Hebrew first', (_slug, page) => {
    expect(auditTitle(page.metaTitle, BRAND)).toEqual([])
    expect(renderTitleWithBrand(page.metaTitle, BRAND).length).toBeLessThanOrEqual(60)
    expect(page.metaTitle.startsWith(`מעבר מ-${page.competitor.split(' ')[0]}`)).toBe(true)
    expect(page.metaDescription.length).toBeLessThanOrEqual(160)
    expect(page.title).toMatch(/^[\u0590-\u05FF]/)
    expect(page.eyebrow).toBe(`מעבר מ-${page.competitor}`)
  })

  it.each(cases)('%s links the other product\'s site only at its home page', (slug, page) => {
    expect(page.vendorLinks.map(link => link.href)).toEqual(HOMES[slug])
    for (const link of page.vendorLinks) expect(link.label).toMatch(/^(?:האתר|עמוד המחירים) של /)
  })

  it.each(cases)('%s links only indexable Formy pages, and no switching page', (_slug, page) => {
    for (const link of [...page.templateLinks, ...page.guideLinks]) {
      expect(link.to, link.label).toMatch(/^\//)
      expect(pathIsIndexableMarketingRoute(link.to), link.to).toBe(true)
      expect(isNoindexedMarketingPath(link.to), link.to).toBe(false)
    }
    expect(page.guideLinks.map(link => link.to)).toContain('/pricing')
  })
})

// The page renders through pages/compare/[slug].vue, which hands a switching
// page to components/pages/compare/CompareSwitchBody.vue.
const stripImports = (code: string) => code.replace(/^[\t ]*import\s[\s\S]*?\sfrom\s+['"][^'"]+['"];?\s*$/gm, '')
const routeSfc = parse(readFileSync(new URL('../../pages/compare/[slug].vue', import.meta.url), 'utf8')).descriptor
const bodySfc = parse(readFileSync(new URL('../../components/pages/compare/CompareSwitchBody.vue', import.meta.url), 'utf8')).descriptor
const compileTemplate = (template: string) => new Function('Vue', compile(template, { mode: 'function', prefixIdentifiers: true }).code)(Vue)

const CompareSwitchBody = Vue.defineComponent({
  props: ['page', 'author'],
  setup(props) {
    const script = stripImports(bodySfc.scriptSetup!.content).replace(/const props = defineProps\(\{[\s\S]*?\n\}\)\n/, '')
    return new Function('props', 'deps', `
      const { computed, switchLawLevels, usePublicAssetUrl } = deps
      ${script}
      return { lawLevels, formyLinks, publicAssetUrl }
    `)(props, { computed: Vue.computed, switchLawLevels, usePublicAssetUrl: () => (path: string) => path })
  },
  render: compileTemplate(bodySfc.template!.content),
})

async function renderRoute(slug: string) {
  const heads: { script: { key: string, innerHTML: Vue.ComputedRef<string> }[] }[] = []
  let metadata: Record<string, unknown> = {}
  const dependencies = {
    computed: Vue.computed,
    getCompareRoutePage,
    comparisonPages,
    isNoindexedMarketingPath,
    TOMER_GAL,
    authorPersonJsonLd,
    usePublicAssetUrl: () => (path: string) => path,
    definePageMeta: () => {},
    defineRouteRules: () => {},
    useRoute: () => ({ params: { slug } }),
    useRuntimeConfig: () => ({ public: { appName: 'Formy', appUrl: 'https://formy.test' } }),
    createError: (value: unknown) => new Error(JSON.stringify(value)),
    useOpnSeoMeta: (value: Record<string, unknown>) => { metadata = value },
    useHead: (value: typeof heads[number]) => { heads.push(value) },
  }
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/register', name: 'register', component: {} },
      { path: '/templates', name: 'templates', component: {} },
      { path: '/:pathMatch(.*)*', component: {} },
    ],
  })
  const app = Vue.createSSRApp({
    setup() {
      return new Function('dependencies', `
        const { ${Object.keys(dependencies).join(', ')} } = dependencies
        ${stripImports(routeSfc.scriptSetup!.content)}
        return { page, isSwitchPage, relatedComparisons, switchTitle, notReread, author, publicAssetUrl }
      `)(dependencies)
    },
    render: compileTemplate(routeSfc.template!.content),
  })
  const warnings: string[] = []
  app.config.warnHandler = message => warnings.push(message)
  app.component('NuxtLink', Vue.defineComponent({
    props: ['to'],
    setup: (props, { slots }) => () => Vue.h('a', {
      href: typeof props.to === 'string' && /^https?:/.test(props.to) ? props.to : router.resolve(props.to).href,
    }, slots.default?.()),
  }))
  app.component('ContentProvenanceNote', Vue.defineComponent({
    props: ['lastVerified', 'author', 'extra'],
    setup: props => () => Vue.h('p', { 'data-testid': 'content-provenance-note' }, contentProvenanceNote({
      lastVerified: props.lastVerified ?? null,
      ...(props.author ? { author: props.author } : {}),
    })?.text),
  }))
  app.component('UIcon', Vue.defineComponent({
    props: ['name'],
    setup: props => () => Vue.h('span', { class: ['iconify', props.name] }),
  }))
  app.component('CompareSwitchBody', CompareSwitchBody)
  const html = await renderToString(app)
  expect(warnings).toEqual([])
  const schemas = heads.flatMap(head => head.script.map(item => JSON.parse(item.innerHTML.value)))
  return { document: new JSDOM(html).window.document, metadata, schemas }
}

describe('switching pages: the rendered page', () => {
  it.each(cases)('%s renders Formy\'s facts, the byline and the trademark line', async (slug, page) => {
    const { document } = await renderRoute(slug)
    const body = document.querySelector('[data-testid="compare-switch-page"]')!
    expect(body).not.toBeNull()
    expect(body.getAttribute('dir')).toBe('rtl')
    expect([...document.querySelectorAll('h1')].map(h1 => h1.textContent!.trim())).toEqual([page.title])
    expect(document.getElementById('compare-matrix')).toBeNull()
    expect(document.querySelector('[aria-labelledby="compare-switch-heading"]')).toBeNull()

    const byline = document.querySelector('[data-testid="compare-byline"]')!
    expect(byline.textContent!.replace(/\s+/g, ' ')).toContain('מדריך מעבר מאת')
    expect(byline.textContent).toContain('ל-Formy יש עניין מסחרי בבחירה שלכם')
    // "ועל החוק" only where the page renders the law's block.
    expect(byline.textContent!.replace(/\s+/g, ' ')).toContain(page.lawLevels
      ? 'העובדות בעמוד הן על Formy ועל החוק, ואת התשובות לשאלות על החשבון הקיים בודקים בחשבון שלכם.'
      : 'העובדות בעמוד הן על Formy, ואת התשובות לשאלות על החשבון הקיים בודקים בחשבון שלכם.')
    expect(byline.querySelector('a[rel="author"]')!.getAttribute('href')).toBe(TOMER_GAL.path)
    const note = document.querySelector('[data-testid="content-provenance-note"]')!
    expect(note.textContent).toBe(contentProvenanceNote({ lastVerified: '2026-11-18' })!.text)
    expect(note.textContent).toContain('18 בנובמבר 2026')

    const checks = document.getElementById('compare-switch-checks')!.closest('section')!
    expect([...checks.querySelectorAll('li h3')].map(h3 => h3.textContent!.trim())).toEqual(page.checks.items.map(item => item.title))
    const facts = document.getElementById('compare-switch-formy')!.closest('section')!
    expect([...facts.querySelectorAll('tbody th[scope="row"]')].map(th => th.textContent!.trim())).toEqual(page.formyFacts.rows.map(row => row.need))
    expect(facts.querySelector('[role="region"][tabindex="0"]')!.getAttribute('aria-labelledby')).toBe('compare-switch-formy')
    // One landmark per name: the scroll region carries the heading's name, the section none.
    expect(facts.hasAttribute('aria-labelledby')).toBe(false)
    expect(facts.querySelector('caption')!.textContent!.trim()).toBe(page.formyFacts.title)

    const law = document.getElementById('compare-switch-law')
    expect(Boolean(law)).toBe(page.lawLevels)
    if (law) {
      const lawSection = law.closest('section')!
      // The signature Formy provides, in the block every signing page renders.
      expect(lawSection.textContent).toContain(switchLawLevels.formy)
      expect(lawSection.textContent).toContain('חתימה אלקטרונית רגילה')
      const links = [...lawSection.querySelectorAll('a')]
      expect(links.map(link => link.getAttribute('href'))).toEqual(switchLawLevels.links.map(link => link.href))
      for (const link of links) {
        expect(link.getAttribute('rel')).toBe('noopener')
        expect(link.getAttribute('target')).toBe('_blank')
        expect(link.querySelector('.sr-only')!.textContent).toBe(' (נפתח בכרטיסייה חדשה)')
      }
    }

    const vendor = [...document.querySelectorAll('a')].filter(link => /^https:/.test(link.getAttribute('href')!) && !link.getAttribute('href')!.includes('wikisource'))
    expect(vendor.map(link => link.getAttribute('href'))).toEqual(HOMES[slug])
    for (const link of vendor) {
      expect(link.getAttribute('rel')).toBe('noopener nofollow')
      expect(link.getAttribute('target')).toBe('_blank')
      expect(link.querySelector('.sr-only')!.textContent).toBe(' (נפתח בכרטיסייה חדשה)')
    }
    expect(document.querySelector('[data-testid="compare-trademark"]')!.textContent!.trim())
      .toBe(`השם ${page.competitor} מופיע כאן רק כדי לזהות את המוצר. זהו סימן מסחרי, ו-Formy אינה קשורה לבעליו.`)
    expect(document.querySelector(`a[href="/register?ref=compare_${slug}"]`)).not.toBeNull()
    expect(document.querySelector('img:not([alt=""])')).toBeNull()
  })

  it.each(cases)('%s gives its robots line, shares the default card and marks up no review', async (slug, page) => {
    const { metadata, schemas } = await renderRoute(slug)
    if (indexed.has(slug)) expect(metadata).not.toHaveProperty('robots')
    else expect(metadata.robots).toBe('noindex, follow')
    expect(metadata.pageCard).toBe(false)
    expect(metadata.ogImageAlt).toBe(SWITCH_SHARE_CARD_ALT)
    expect(SWITCH_SHARE_CARD_ALT).toBe('כרטיס Formy: טפסים דיגיטליים בעברית מלאה, לצד הדמיה של טופס יצירת קשר')
    expect(metadata.keywords && (metadata.keywords as Vue.ComputedRef).value).toBeUndefined()
    expect(metadata.title).toBe(page.metaTitle)
    expect(Vue.unref(metadata.ogUrl)).toBe(`https://formy.test/compare/${slug}`)
    expect(schemas.map(schema => schema['@type'])).toEqual(['WebPage', 'FAQPage', 'BreadcrumbList'])
    const webPage = schemas[0]
    expect(webPage.dateModified).toBe('2026-11-18')
    expect(webPage.headline).toBe(page.title)
    expect(webPage).not.toHaveProperty('keywords')
    expect(schemas[1].mainEntity.map((entry: { name: string }) => entry.name)).toEqual(page.faqs.map(faq => faq.question))
    expect(schemas[2].itemListElement.at(-1)).toMatchObject({ name: page.eyebrow, item: `https://formy.test/compare/${slug}` })
    expect(JSON.stringify(schemas)).not.toMatch(/Review|AggregateRating|"Product"/)
  })

  it('leaves an indexable comparison as it was', async () => {
    const { metadata, document } = await renderRoute('jotform')
    expect(metadata).not.toHaveProperty('robots')
    expect(metadata).not.toHaveProperty('pageCard')
    expect(document.querySelector('[data-testid="compare-switch-page"]')).toBeNull()
    expect(document.getElementById('compare-matrix')).not.toBeNull()
  })
})
