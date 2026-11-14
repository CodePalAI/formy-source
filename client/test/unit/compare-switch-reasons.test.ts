import { readFileSync } from 'node:fs'
import { compile } from '@vue/compiler-dom'
import { parse } from '@vue/compiler-sfc'
import { JSDOM } from 'jsdom'
import * as Vue from 'vue'
import { renderToString } from 'vue/server-renderer'
import { createMemoryHistory, createRouter } from 'vue-router'
import { describe, expect, it } from 'vitest'
import { comparisonCategories, comparisonPages, getComparisonPage } from '../../data/seo/comparison-pages.js'
import { FALLBACK_PLAN_MATRIX } from '../../lib/billing/plan-matrix.js'
import { auditTitle, BRAND, renderTitleWithBrand } from '../../lib/seo/serp-appearance.js'
import { TOMER_GAL, authorPersonJsonLd } from '../../data/authors.js'
import { contentProvenanceNote } from '../../lib/seo/content-provenance-note.js'

const HEBREW_MONTHS = ['ינואר', 'פברואר', 'מרץ', 'אפריל', 'מאי', 'יוני', 'יולי', 'אוגוסט', 'ספטמבר', 'אוקטובר', 'נובמבר', 'דצמבר']
const { free, lite, basic } = FALLBACK_PLAN_MATRIX.tiers

const source = readFileSync(new URL('../../pages/compare/[slug].vue', import.meta.url), 'utf8')
const descriptor = parse(source).descriptor

async function renderComparison(slug: string) {
  const heads: { script: { key: string, innerHTML: Vue.ComputedRef<string> }[] }[] = []
  let metadata: Record<string, unknown> = {}
  const dependencies = {
    computed: Vue.computed,
    getComparisonPage,
    comparisonPages,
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
  const script = descriptor.scriptSetup!.content
    .replace(/^[\t ]*import\s[\s\S]*?\sfrom\s+['"][^'"]+['"];?\s*$/gm, '')
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/register', name: 'register', component: {} },
      { path: '/templates', name: 'templates', component: {} },
      { path: '/:pathMatch(.*)*', component: {} },
    ],
  })
  const render = new Function('Vue', compile(descriptor.template!.content, { mode: 'function', prefixIdentifiers: true }).code)(Vue)
  const app = Vue.createSSRApp({
    setup() {
      return new Function('dependencies', `
        const { ${Object.keys(dependencies).join(', ')} } = dependencies
        ${script}
        return { page, relatedComparisons, switchTitle, author, publicAssetUrl }
      `)(dependencies)
    },
    render,
  })
  const warnings: string[] = []
  app.config.warnHandler = message => warnings.push(message)
  app.component('NuxtLink', Vue.defineComponent({
    props: ['to'],
    setup: (props, { slots }) => () => Vue.h('a', {
      href: typeof props.to === 'string' && /^https?:/.test(props.to) ? props.to : router.resolve(props.to).href,
    }, slots.default?.()),
  }))
  // The "how this page was made" note (components/global/ContentProvenanceNote.vue),
  // rendered from the same module, since this harness compiles templates only.
  app.component('ContentProvenanceNote', Vue.defineComponent({
    props: ['lastVerified', 'author', 'extra'],
    setup: props => () => Vue.h('p', { 'data-testid': 'content-provenance-note' }, contentProvenanceNote({
      lastVerified: props.lastVerified ?? null,
      ...(props.author ? { author: props.author } : {}),
    })?.text),
  }))
  // Nuxt Icon's <UIcon> in CSS mode: a span with the icon's class.
  app.component('UIcon', Vue.defineComponent({
    props: ['name'],
    setup: props => () => Vue.h('span', { class: ['iconify', props.name] }),
  }))
  const html = await renderToString(app)
  expect(warnings).toEqual([])
  const schemas = heads.flatMap(head => head.script.map(item => JSON.parse(item.innerHTML.value)))
  return { document: new JSDOM(html).window.document, metadata, schemas }
}

describe('compare pages: dated facts and switch reasons above the fold', () => {
  it.each(comparisonPages.map(page => [page.slug, page]))('%s carries a dated, machine-readable verification', (_slug, page) => {
    expect(page.verifiedOnIso).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    const [year, month, day] = page.verifiedOnIso.split('-').map(Number)
    expect(page.verifiedOn).toBe(`${day} ב${HEBREW_MONTHS[month - 1]} ${year}`)
    expect(new Date(`${page.verifiedOnIso}T00:00:00Z`).getTime()).toBeLessThanOrEqual(Date.now())
  })

  it.each(comparisonPages.map(page => [page.slug, page]))('%s has exactly three short, competitor-specific switch reasons', (_slug, page) => {
    expect(page.switchReasons).toHaveLength(3)
    const needs = new Set<string>()
    for (const reason of page.switchReasons) {
      for (const key of ['need', 'formy', 'competitor'] as const) {
        expect(reason[key].trim().length, `${page.slug} ${key}`).toBeGreaterThan(0)
        // A phone renders two columns at ~150px; longer cells push the CTA below the fold.
        expect(reason[key].length, `${page.slug} ${key}: ${reason[key]}`).toBeLessThanOrEqual(80)
      }
      needs.add(reason.need)
    }
    expect(needs.size).toBe(3)
    // A digit right after a Latin plan name joins its left-to-right run and the
    // Hebrew reader sees "Free, 5" reversed; separate them with Hebrew or U+200F.
    for (const reason of page.switchReasons) {
      for (const key of ['need', 'formy', 'competitor'] as const) {
        expect(reason[key], `${page.slug} ${key}`).not.toMatch(/[A-Za-z$][,;:)]? (?=\d)/)
      }
    }
  })

  it('states Formy prices, quotas and signing steps exactly as the plan matrix does', () => {
    const formyCells = comparisonPages.flatMap(page => page.switchReasons.map(reason => `${page.slug}: ${reason.formy}`))
    const checks: [RegExp, number][] = [
      [/Lite:\s*\u200f?(\d+) ₪/, lite.price.monthly],
      [/Lite ‏(\d+) ₪/, lite.price.monthly],
      [/Free:\s*\u200f?(\d+) מסמכים חתומים/, free.limits.signed_submissions_limit],
      [/ב-Free עד (\d+) מסמכים/, free.limits.signed_submissions_limit],
      [/Lite[^;]*?(\d+) מסמכים(?! ב-89)/, lite.limits.signed_submissions_limit],
      [/עד (\d+) משתתפים נוספים/, free.limits.max_signing_steps],
      [/ועד (\d+) ב-Lite/, lite.limits.max_signing_steps],
      [/ועד (\d+) ב-Basic/, basic.limits.max_signing_steps],
      [/עד (\d+) שדות/, free.limits.fields_per_form],
      [/Basic(?: כולל)?:? ‏?(\d+) מושבים/, basic.limits.included_seats],
    ]
    // Every number in a Formy cell must be a live plan value, so a changed price
    // or quota cannot leave a stale figure behind even if no pattern above names it.
    const planNumbers = new Set([
      free.limits.signed_submissions_limit, free.limits.fields_per_form, free.limits.max_signing_steps,
      lite.price.monthly, lite.limits.signed_submissions_limit, lite.limits.max_signing_steps,
      basic.price.monthly, basic.limits.signed_submissions_limit, basic.limits.included_seats, basic.limits.max_signing_steps,
    ])
    for (const cell of formyCells) {
      for (const number of cell.replace(/^[^:]+: /, '').match(/\d[\d,]*/g) ?? []) {
        expect(planNumbers.has(Number(number.replace(/,/g, ''))), `${cell}: ${number}`).toBe(true)
      }
    }
    for (const cell of formyCells) {
      if (/Basic: ‏3 מושבים ו-150 מסמכים ב-89 ₪/.test(cell)) {
        expect([basic.limits.included_seats, basic.limits.signed_submissions_limit, basic.price.monthly]).toEqual([3, 150, 89])
        continue
      }
      for (const [pattern, expected] of checks) {
        const match = cell.match(pattern)
        if (match) expect(Number(match[1]), `${cell} (${pattern})`).toBe(expected)
      }
    }
  })

  it('places every page in exactly one hub category, in the order the hub shows', () => {
    const ids = comparisonCategories.map(category => category.id)
    const placed = comparisonCategories.flatMap(category => category.slugs)
    expect([...placed].sort()).toEqual(comparisonPages.map(page => page.slug).sort())
    expect(new Set(placed).size).toBe(placed.length)
    for (const category of comparisonCategories) {
      for (const slug of category.slugs) expect(getComparisonPage(slug)?.category).toBe(category.id)
    }
    expect(ids[0]).toBe('israeli-signature')
  })

  it.each(['powerdoc', '2sign', 'easy2sign', 'tofsy', 'signflow'])(
    '%s snippet frames a comparison by Formy, not the rival\'s own site',
    (slug) => {
      const page = getComparisonPage(slug)!
      expect(auditTitle(page.metaTitle, BRAND)).toEqual([])
      expect(renderTitleWithBrand(page.metaTitle, BRAND).endsWith('| Formy')).toBe(true)
      expect(page.metaTitle).toMatch(/השוואה/)
      expect(page.metaDescription.startsWith(`השוואה של Formy, לא האתר של ${page.competitor}`)).toBe(true)
      expect(page.metaDescription).toContain('17 באוקטובר 2026')
      expect(page.metaDescription.length).toBeLessThanOrEqual(160)
    },
  )
})

describe('compare page hero render', () => {
  it.each(['tofsy', 'jotform', 'comsign', 'easydo', 'zoho-forms', 'pandadoc', 'fillout'])('renders %s reasons, date and CTA before the long copy', async (slug) => {
    const page = getComparisonPage(slug)!
    const { document, schemas } = await renderComparison(slug)
    expect(document.querySelectorAll('h1')).toHaveLength(1)
    const hero = document.querySelector('section')!
    const panel = hero.querySelector('[aria-labelledby="compare-switch-heading"]')!
    expect(panel).not.toBeNull()
    const heading = panel.querySelector('#compare-switch-heading')!.textContent!.trim()
    expect(heading).toBe(page.switchTitle ?? `כדאי לעבור ${/^[\u0590-\u05FF]/.test(page.competitor) ? 'מ' : 'מ-'}${page.competitor} אם צריך:`)
    if (slug === 'tofsy') expect(heading).toBe('כדאי לעבור מטופסי אם צריך:')
    if (slug === 'jotform') expect(heading).toBe('כדאי לעבור מ-Jotform אם צריך:')

    const rows = [...panel.querySelectorAll('li')]
    expect(rows).toHaveLength(3)
    rows.forEach((row, index) => {
      const reason = page.switchReasons[index]
      expect(row.querySelector('p')!.textContent!.trim()).toBe(reason.need)
      expect([...row.querySelectorAll('dt')].map(dt => dt.textContent!.trim())).toEqual(['Formy', page.competitor])
      expect([...row.querySelectorAll('dd')].map(dd => dd.textContent!.trim())).toEqual([reason.formy, reason.competitor])
    })
    const time = panel.querySelector('time')!
    expect(time.getAttribute('datetime')).toBe(page.verifiedOnIso)
    expect(time.textContent).toBe(page.verifiedOn)
    expect(panel.querySelector('a[href="#compare-matrix"]')).not.toBeNull()
    expect(document.getElementById('compare-matrix')).not.toBeNull()
    // How the comparison was made (plan item #6): under the byline, dated by
    // the page's own provenance record, never by the competitor check.
    const byline = document.querySelector('[data-testid="compare-byline"]')!
    const note = document.querySelector('[data-testid="content-provenance-note"]')!
    expect(byline.nextElementSibling).toBe(note)
    expect(note.textContent).toBe(contentProvenanceNote({ lastVerified: page.provenance.lastVerified })!.text)

    // DOM order is the phone order: heading, reasons, CTA, then the long subtitle.
    const cta = hero.querySelector(`a[href="/register?ref=compare_${slug}"]`)!
    expect(cta).not.toBeNull()
    const subtitle = [...hero.querySelectorAll('p')].find(p => p.textContent!.trim() === page.subtitle)!
    const follows = (a: Element, b: Element) => Boolean(a.compareDocumentPosition(b) & 4)
    expect(follows(hero.querySelector('h1')!, panel)).toBe(true)
    expect(follows(panel, cta)).toBe(true)
    expect(follows(cta, subtitle)).toBe(true)
    expect(hero.querySelector('img')).toBeNull()
    expect(hero.textContent).not.toContain(page.eyebrow)

    const webPage = schemas.find(schema => schema['@type'] === 'WebPage')
    expect(webPage.dateModified).toBe(page.verifiedOnIso)
    expect(webPage.primaryImageOfPage).toBeUndefined()
  })

  // Typeform and SurveyMonkey: Formy's claims were re-checked against production
  // on 2026-11-12; the competitor facts were not read again.
  it.each(['typeform', 'surveymonkey'])('%s dates the competitor and product checks apart, and its JSON-LD carries the later', async (slug) => {
    const page = getComparisonPage(slug)!
    expect(page.verifiedOnIso).toBe('2026-10-17')
    expect(page.provenance.lastVerified).toBe('2026-11-12')
    const { document, schemas } = await renderComparison(slug)
    const competitorDates = [...document.querySelectorAll('time')].map(time => time.getAttribute('datetime'))
    expect(competitorDates.length).toBeGreaterThanOrEqual(2)
    expect(new Set(competitorDates)).toEqual(new Set([page.verifiedOnIso]))
    const note = document.querySelector('[data-testid="content-provenance-note"]')!
    expect(note.textContent).toBe(contentProvenanceNote({ lastVerified: page.provenance.lastVerified })!.text)
    expect(note.textContent).toContain('12 בנובמבר 2026')
    const webPage = schemas.find(schema => schema['@type'] === 'WebPage')
    expect(webPage.dateModified).toBe(page.provenance.lastVerified)
  })
})
