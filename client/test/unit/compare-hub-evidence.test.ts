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
        return { primaryCta, groups, hubCardTitle, faqs, canonicalUrl }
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
    expect(faqSection.textContent).toContain('Formy מפרסמת את ההשוואות')
    expect(faqSection.textContent).toContain('לא בדיקה עצמאית בחשבונות המתחרים')
    expect(faqSection.textContent).not.toMatch(/ללא תמיכת RTL|תוך דקות|שרוב כלי הטפסים|בלי תיקונים ידניים/)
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
    expect(faqSection.textContent).toContain('את המקור על Google Forms API שמקושר כאן קראנו ב-17 באוקטובר 2026')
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
    expect(document.body.textContent).not.toMatch(/iSign|Fillout|SurveyMonkey|Wix|Microsoft/)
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
