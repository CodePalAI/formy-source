import { readFileSync } from 'node:fs'
import { compile } from '@vue/compiler-dom'
import { parse } from '@vue/compiler-sfc'
import { JSDOM } from 'jsdom'
import * as Vue from 'vue'
import { renderToString } from 'vue/server-renderer'
import { createMemoryHistory, createRouter } from 'vue-router'
import { describe, expect, it } from 'vitest'
import { comparisonCategories, comparisonPages, getComparisonPagesByCategory, INDEXED_SWITCH_PAGE_SLUGS } from '../../data/seo/comparison-pages.js'
import { FALLBACK_PLAN_MATRIX } from '../../lib/billing/plan-matrix.js'
import { useMarketingCtaAuth } from '../../composables/useMarketingCtaAuth.js'

const source = readFileSync(new URL('../../pages/compare/index.vue', import.meta.url), 'utf8')
const descriptor = parse(source).descriptor

type Faq = { question: string, answer: string, links?: { label: string, to: string }[] }
type HubState = {
  primaryCta: Vue.ComputedRef<{ to: { name: string, query: { ref: string } }, label: string }>
  groups: ReturnType<typeof getComparisonPagesByCategory>
  faqs: Faq[]
  canonicalUrl: Vue.ComputedRef<string>
  methodPoints: string[]
  choiceQuestions: { label: string, question: string }[]
  scoringSteps: string[]
  formyMisfits: string[]
  toCompetitor: (name: string) => string
  fromCompetitor: (name: string) => string
  hubCardLink: (entry: { kind?: string, competitor: string }) => { label: string, context: string }
}

async function renderHub({ authenticated = false, localActor = false, selfHosted = false, publicRegistration = false } = {}) {
  const heads: {
    link: { rel: string, href: Vue.ComputedRef<string> }[]
    script: { key: string, innerHTML: Vue.ComputedRef<string> }[]
  }[] = []
  let metadata: Record<string, unknown> = {}
  const dependencies = {
    computed: Vue.computed,
    useMarketingCtaAuth,
    getComparisonPagesByCategory,
    definePageMeta: () => {},
    defineRouteRules: () => {},
    useRuntimeConfig: () => ({ public: { appName: 'Formy', appUrl: 'https://formy.test' } }),
    useCurrentActor: () => ({
      isAuthenticated: Vue.ref(authenticated),
      isLocalActorMode: Vue.ref(localActor),
    }),
    useFeatureFlag: (key: string) => key === 'self_hosted' ? selfHosted : publicRegistration,
    useOpnSeoMeta: (value: Record<string, unknown>) => { metadata = value },
    useHead: (value: typeof heads[number]) => { heads.push(value) },
  }
  const script = descriptor.scriptSetup!.content
    .replace(/^[\t ]*import\s[\s\S]*?\sfrom\s+['"][^'"]+['"];?\s*$/gm, '')
  let page: HubState | undefined
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/register', name: 'register', component: {} },
      { path: '/login', name: 'login', component: {} },
      { path: '/forms/create', name: 'forms-create', component: {} },
      { path: '/:pathMatch(.*)*', component: {} },
    ],
  })
  const render = new Function('Vue', compile(descriptor.template!.content, { mode: 'function', prefixIdentifiers: true }).code)(Vue)
  const app = Vue.createSSRApp({
    setup() {
      page = new Function('dependencies', `
        const { ${Object.keys(dependencies).join(', ')} } = dependencies
        ${script}
        return { primaryCta, groups, hubCardTitle, hubCardLink, faqs, canonicalUrl, methodPoints, choiceQuestions, scoringSteps, formyMisfits, toCompetitor, fromCompetitor }
      `)(dependencies)
      return page
    },
    render,
  })
  const warnings: string[] = []
  app.config.warnHandler = message => warnings.push(message)
  app.component('NuxtLink', Vue.defineComponent({
    props: ['to'],
    setup: (props, { slots }) => () => Vue.h('a', {
      href: typeof props.to === 'string' && props.to.startsWith('https://')
        ? props.to : router.resolve(props.to).href,
    }, slots.default?.()),
  }))
  // The owner-review line (OwnerReviewNote.vue) is checked by owner-reviews.test.ts;
  // it shows nothing until data/seo/owner-reviews.js lists the page.
  app.component('OwnerReviewNote', { render: () => null })
  // The provenance note (ContentProvenanceNote.vue) is checked by ai-disclosure and authorship-notes.
  app.component('ContentProvenanceNote', { render: () => null })
  // Nuxt Icon's <UIcon> in CSS mode: a span with the icon's class.
  app.component('UIcon', Vue.defineComponent({
    props: ['name'],
    setup: props => () => Vue.h('span', { class: ['iconify', props.name] }),
  }))
  const html = await renderToString(app)
  if (!page) throw new Error('Comparison page setup did not run')
  expect(warnings).toEqual([])
  const document = new JSDOM(html).window.document
  const faqSection = document.querySelector('[aria-labelledby="compare-faq-heading"]')!
  const schemas = heads.flatMap(head => head.script.map(item => JSON.parse(item.innerHTML.value)))
  return { page, heads, metadata, document, faqSection, schemas }
}

describe('comparison hub evidence and decision boundaries', () => {
  it('offers a reason to keep a working tool and identifies the publisher and source limits', async () => {
    const { document, faqSection } = await renderHub()
    expect(document.querySelector('[dir="rtl"]')).not.toBeNull()
    expect(faqSection.textContent).toContain('אין צורך לעבור')
    expect(faqSection.textContent).not.toMatch(/ללא תמיכת RTL|תוך דקות|שרוב כלי הטפסים|בלי תיקונים ידניים/)
  })

  // Lane H, compare item 2 (2026-11-21): the method moved out of the last FAQ answer into a visible
  // section under the intro (helpful content verdict on /compare, fix 1), and every comparison links to it.
  it('shows how the comparisons are made, by whom, with what interest and how often they are re-read', async () => {
    const { document, faqSection } = await renderHub()
    const method = document.getElementById('method')!
    expect(method.getAttribute('aria-labelledby')).toBe('method-heading')
    expect(method.querySelector('h2')?.textContent?.trim()).toBe('איך אנחנו משווים')
    // Right under the intro, before the first group of comparisons.
    expect(method.compareDocumentPosition(document.getElementById('israeli-signature')!) & 4).toBe(4)
    const text = method.textContent!
    // The commercial interest comes first, before the method.
    expect(method.querySelector('h2 + p')?.textContent).toContain('Formy היא אחד הצדדים בכל השוואה כאן, ויש לה עניין מסחרי בבחירה שלכם')
    expect(text).toContain('לא בדקנו את הכלים האחרים בחשבון משלנו')
    expect(text).toContain('נשארים בעמוד לכל היותר 90 יום מהקריאה האחרונה')
    expect(text).toContain('ואם לא הצלחנו, הם יורדים מהעמוד')
    expect(text).toContain('במדריכי המעבר אין עובדות על הכלי השני')
    // Who, in /editorial-policy's words: written with AI tools, and each comparison names who is responsible for it.
    // The hub itself names no one (the coordinator's ruling of 1 Dec 2026, 09:32; Tomer's decision of 27 Nov 2026).
    expect(text).toContain('ההשוואות נכתבות בסיוע כלי בינה מלאכותית, לפי מדיניות התוכן שלנו, ובכל השוואה מצוין מי אחראי לה.')
    expect(text).not.toMatch(/תומר גל (?:בודק|השווה|ניסה)/)
    expect(method.querySelector('a[href="/authors/tomer-gal"]')).toBeNull()
    expect(method.querySelector('[rel="author"]')).toBeNull()
    expect(method.querySelector('a[href="/editorial-policy"]')).not.toBeNull()
    expect(method.querySelector('a[href="/editorial-policy#corrections"]')).not.toBeNull()
    expect(method.querySelector('a[href="#how-to-choose"]')).not.toBeNull()
    // No machine words for the reader.
    expect(text).not.toMatch(/אוטומטית|robots|verdict/i)
    // The rule the hub states is the repository's rule.
    const cadence = readFileSync(new URL('../../../docs/seo/content-freshness-cadence.md', import.meta.url), 'utf8')
    expect(cadence).toContain('## Comparison pages')
    expect(cadence).toContain('Every 90 days at the latest, and before any release that changes the page\'s own')
    expect(cadence).toContain('never later than the 90th day')
    // The method is no longer an FAQ answer.
    expect(faqSection.textContent).not.toContain('מי מפרסם את ההשוואות')
    const template = readFileSync(new URL('../../pages/compare/[slug].vue', import.meta.url), 'utf8')
    expect(template).toContain('to="/compare#method"')
    expect(template).toContain('id="when-to-stay"')
  })

  it('carries the merged guide\'s ten questions and scoring sheet, naming no product, and where Formy is the wrong choice', async () => {
    const { document, page } = await renderHub()
    const choose = document.getElementById('how-to-choose')!
    expect(choose.querySelectorAll('ol')[0].querySelectorAll('li')).toHaveLength(10)
    expect(page.choiceQuestions.map(item => item.label)).toEqual([
      'עברית וכיוון', 'חתימה', 'PDF', 'טלפון', 'מחיר', 'תבניות', 'לוגיקה ובדיקות', 'חיבורים', 'פרטיות ואבטחה', 'תמיכה ונגישות',
    ])
    expect(page.scoringSteps).toHaveLength(5)
    // The card's screen-reader text joins "ל" to a Hebrew name and hyphenates it before a Latin one.
    expect(page.toCompetitor('טופסי')).toBe('לטופסי')
    expect(page.toCompetitor('Jotform')).toBe('ל-Jotform')
    expect(choose.textContent).toContain('הכפילו פי 2 את הציונים של שאלות החובה')
    expect(JSON.stringify(page.choiceQuestions)).not.toMatch(/Google|Jotform|Typeform|Tally|Wix|Zoho|Fillout|טופסי|PowerDoc|easy2sign|SignFlow|Adobe|ComSign|PandaDoc|Gravity|לא תומך|שבור/)
    // Where Formy is the wrong choice, on Formy's own plans.
    const free = FALLBACK_PLAN_MATRIX.tiers.free
    const misfits = page.formyMisfits.join('\n')
    expect(page.formyMisfits).toHaveLength(4)
    expect(misfits).toContain('Formy אינה גורם מאשר ואינה מנפיקה חתימה מאושרת')
    expect(misfits).toContain(`יותר מ-${free.limits.signed_submissions_limit} מסמכים חתומים בחודש`)
    expect(free.features.file_upload).toBe(false)
    expect(FALLBACK_PLAN_MATRIX.tiers.lite.features.file_upload).toBe(true)
    expect(misfits).toContain('העלאת קבצים מתחילה במסלול לייט')
    expect(misfits).toContain('שיתוף צוות מתחיל במסלול בייסיק')
    expect(choose.textContent).toContain('מתי Formy לא מתאימה')
  })

  it('links each card to its comparison\'s stay section, only where the comparison has one', async () => {
    const { document, page } = await renderHub()
    const template = readFileSync(new URL('../../pages/compare/[slug].vue', import.meta.url), 'utf8')
    expect(template).toMatch(/<section v-if="page\.whenCompetitorWins" id="when-to-stay"/)
    const entries = page.groups.flatMap(group => group.pages)
    expect(entries.some(entry => entry.whenCompetitorWins)).toBe(true)
    for (const entry of entries) {
      const links = [...document.querySelectorAll(`#${entry.category} a[href="/compare/${entry.slug}#when-to-stay"]`)]
      expect(links, entry.slug).toHaveLength(entry.whenCompetitorWins ? 1 : 0)
      if (entry.whenCompetitorWins) expect(links[0].textContent?.trim()).toBe(`מתי להישאר עם ${entry.competitor}`)
    }
  })

  it('names a switching card\'s link for the move its title names, with no read date and no stay link', async () => {
    const { document, page } = await renderHub()
    const switching = page.groups.find(group => group.id === 'switching')!
    expect(switching.pages.map(entry => entry.slug)).toEqual([...INDEXED_SWITCH_PAGE_SLUGS])
    for (const entry of switching.pages) {
      const link = document.querySelector(`#switching a[href="/compare/${entry.slug}"]`)!
      const card = link.closest('article')!
      // The link's name starts with its visible text and names the move the card's title names.
      expect(link.textContent?.trim(), entry.slug).toBe(`לפרטי המעבר ${page.fromCompetitor(entry.competitor)} ל-Formy`)
      expect(card.querySelector('h3')?.textContent?.trim(), entry.slug).toBe(`מעבר ${page.fromCompetitor(entry.competitor)}`)
      // A switching page states no fact about the other product and has no stay section.
      expect(card.querySelector('time'), entry.slug).toBeNull()
      expect(card.textContent, entry.slug).not.toContain(`נתוני ${entry.competitor} נבדקו`)
      expect(card.querySelector('a[href$="#when-to-stay"]'), entry.slug).toBeNull()
    }
    expect(document.querySelector('#switching a[href="/compare/typeform"]')?.textContent?.trim()).toBe('לפרטי המעבר מ-Typeform ל-Formy')
    // A comparison card keeps its link.
    expect(document.querySelector('#form-builders a[href="/compare/jotform"]')?.textContent?.trim()).toBe('לפרטי ההשוואה בין Formy ל-Jotform')
    expect(page.fromCompetitor('טופסי')).toBe('מטופסי')
    expect(page.fromCompetitor('Typeform')).toBe('מ-Typeform')
  })

  it('answers the PDF-versus-form question on Formy\'s facts, naming no other product', async () => {
    const { faqSection } = await renderHub()
    const answer = [...faqSection.querySelectorAll('details')].find(item =>
      item.querySelector('summary')?.textContent?.includes('PDF קיים'))!
    expect(answer).toBeDefined()
    expect(answer.textContent).toContain('PDF חדש מההגשה')
    expect(answer.textContent).toContain('מעלים PDF שלא נחתם, עד 10MB ו-30 עמודים')
    expect(answer.textContent).not.toContain('אינה חתימה על קובץ המקור')
    // The hub states no other product's facts (Jotform's and Fillout's lines left on 2026-11-18).
    expect(answer.textContent).not.toMatch(/Jotform|Fillout/)
    expect([...answer.querySelectorAll('a')].map(link => link.getAttribute('href')))
      .toEqual(['/features/digital-signature', '/blog/how-to-sign-a-pdf'])
    // The one vendor source the hub still links (Google Forms API) carries its read date.
    expect(faqSection.textContent).toContain('את המקור על Google Forms API שמקושר כאן קראנו ב-21 בנובמבר 2026')
  })

  it('describes the current definition-JSON import instead of lossless or nonexistent migration', async () => {
    const { faqSection } = await renderHub()
    expect(faqSection.textContent).toContain('JSON של הגדרת הטופס')
    expect(faqSection.textContent).toContain('מיפוי בסיסי')
    expect(faqSection.textContent).toContain('לא קישור שיתוף או קובץ תגובות')
    expect(faqSection.textContent).toContain('אין הבטחה לשימור העיצוב, הלוגיקה או האינטגרציות')
    expect(faqSection.textContent).toContain('בנייה ידנית')
    expect(faqSection.querySelector('a[href="/compare/google-forms"]')).not.toBeNull()
    expect(faqSection.textContent).not.toMatch(/אין ייבוא|אותם שדות ולוגיקה/)
  })

  it('keeps free unsigned use and a bounded customer trial without implying free payments', async () => {
    const { document, faqSection } = await renderHub()
    const free = FALLBACK_PLAN_MATRIX.tiers.free
    expect(faqSection.textContent).toContain(`${free.limits.signed_submissions_limit} מסמכים בחודש קלנדרי`)
    expect(faqSection.textContent).toContain('ללא חתימה וללא המשך לתהליך חתימה')
    expect(faqSection.textContent).toContain('אין צורך בשדרוג רק כדי לקבל יותר תגובות ללא חתימה')
    expect(faqSection.textContent).toContain('מסמך שממתין לחתימה')
    const ctaSection = [...document.querySelectorAll('section')].at(-1)!
    expect(ctaSection.textContent).toContain('פרטים בדויים')
    expect(ctaSection.textContent).toContain('חתימת בעל החשבון אינה אישור של הלקוח')
    expect(ctaSection.textContent).not.toMatch(/תשלום עובדים|כרטיס אשראי|העלאת קבצים/)
    expect(ctaSection.querySelector('a[href="/features/send-for-signature"]')).not.toBeNull()
    expect(ctaSection.querySelector('a[href="/pricing"]')).not.toBeNull()
  })

  it('keeps the comparison collection, canonical and existing schema types with visible FAQ parity', async () => {
    const { document, page, heads, metadata, faqSection, schemas } = await renderHub()
    for (const entry of comparisonPages) {
      expect(document.querySelectorAll(`#${entry.category} a[href="/compare/${entry.slug}"]`)).toHaveLength(1)
    }
    expect(heads.flatMap(head => head.link).map(link => Vue.unref(link.href))).toEqual(['https://formy.test/compare'])
    expect(Vue.unref(metadata.ogUrl)).toBe('https://formy.test/compare')
    expect(metadata.title).toBe('השוואת מערכות טפסים וחתימה דיגיטלית | Formy')
    expect(metadata.description).toBe('השוואות בעברית בין Formy לטופסי, ל-easy2sign, ל-PowerDoc, ל-Google Forms, ל-Jotform ולמערכות נוספות: עובדות עם תאריך בדיקה, חתימה דיגיטלית ומתי להישאר.')
    expect(schemas.map(schema => schema['@type'])).toEqual(['CollectionPage', 'BreadcrumbList', 'FAQPage'])
    expect(schemas[0].hasPart.map((entry: { url: string }) => entry.url))
      .toEqual(page.groups.flatMap(group => group.pages).map(entry => `https://formy.test/compare/${entry.slug}`))
    expect([...faqSection.querySelectorAll('details')].map(item => ({
      '@type': 'Question',
      name: item.querySelector('summary > span')?.textContent,
      acceptedAnswer: { '@type': 'Answer', text: item.querySelector('p')?.textContent },
    }))).toEqual(schemas[2].mainEntity)
    expect(faqSection.querySelector('details[open]')).not.toBeNull()
    expect(source).not.toMatch(/noindex|nosnippet|data-nosnippet|llms\.txt/)
  })

  it('leads with Israeli signing rivals and lets visitors jump to each category', async () => {
    const { document, page } = await renderHub()
    expect(page.groups.map(group => group.id)).toEqual(comparisonCategories.map(category => category.id))
    expect(page.groups[0].id).toBe('israeli-signature')
    expect(page.groups[0].pages.slice(0, 4).map(entry => entry.slug)).toEqual(['tofsy', 'easy2sign', 'powerdoc', 'signflow'])

    const placed = page.groups.flatMap(group => group.pages.map(entry => entry.slug))
    expect([...placed].sort()).toEqual([...comparisonPages.map(entry => entry.slug), ...INDEXED_SWITCH_PAGE_SLUGS].sort())
    for (const group of page.groups) {
      for (const entry of group.pages) {
        if (group.id === 'switching') expect(entry.kind).toBe('switch')
        else expect(entry.category).toBe(group.id)
      }
    }

    const chips = [...document.querySelectorAll('nav[aria-label="קטגוריות השוואה"] a')]
    expect(chips.map(chip => chip.getAttribute('href'))).toEqual(comparisonCategories.map(category => `#${category.id}`))
    for (const category of comparisonCategories) {
      const section = document.getElementById(category.id)!
      expect(section.getAttribute('aria-labelledby')).toBe(`${category.id}-heading`)
      expect(section.querySelector('h2')?.textContent?.trim()).toBe(category.title)
    }
    expect(document.querySelectorAll('h1')).toHaveLength(1)
    const firstCards = [...document.getElementById('israeli-signature')!.querySelectorAll('h3')].map(h => h.textContent?.trim())
    expect(firstCards.slice(0, 2)).toEqual(['Formy מול טופסי', 'Formy מול easy2sign'])
    // Only the indexed switching pages (INDEXED_SWITCH_PAGE_SLUGS) are on the hub.
    expect(document.body.textContent).not.toMatch(/Fillout|SurveyMonkey|Wix|Microsoft/)
  })

  it.each([
    [{}, '/register'],
    [{ authenticated: true }, '/register'],
    [{ localActor: true }, '/forms/create'],
    [{ selfHosted: true }, '/login'],
    [{ selfHosted: true, publicRegistration: true }, '/register'],
  ])('preserves the deterministic SSR CTA and ref for %j', async (options, destination) => {
    const { document, page } = await renderHub(options)
    expect(document.querySelector(`a[href="${destination}?ref=compare_hub"]`)).not.toBeNull()
    expect(page.primaryCta.value.to.query).toEqual({ ref: 'compare_hub' })
  })
})
