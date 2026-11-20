import { readFileSync } from 'node:fs'
import { computed, unref, type Ref } from 'vue'
import { parse } from '@vue/compiler-sfc'
import { describe, expect, it } from 'vitest'
import { comparisonPages, getComparisonPage, getCompareRoutePage } from '../../data/seo/comparison-pages.js'
import { getSolutionPage, solutionPages } from '../../data/seo/solution-pages.js'
import { FALLBACK_PLAN_MATRIX } from '../../lib/billing/plan-matrix'
import { resolvePostAuthDestination } from '../../lib/auth/post-auth-destination'
import { buildAuthSwitchTarget, normalizeTemplateRef } from '../../lib/auth/template-intent'
import { canonicalMarketingLocation, LEGACY_MARKETING_REDIRECTS } from '../../lib/seo/internal-ref'
import { isNoindexedMarketingPath } from '../../lib/seo/indexability-contract.js'
import { pageFigureImageObject, pageHeroFigure } from '../../lib/seo/page-images.js'
import { sitemapEntryDay } from '../../lib/seo/page-dates.js'
import { PAGE_HEROES } from '../../data/seo/page-heroes.generated.js'
import { TOMER_GAL, authorPersonJsonLd } from '../../data/authors.js'

const comparison = getComparisonPage('google-forms')!
const solution = getSolutionPage('google-forms-alternative')!
const pages = [comparison, solution]
const templateSlug = 'work-completion-confirmation-form-template'
const row = (feature: string) => comparison.matrixRows.find(item => item.feature === feature)!

describe('Google Forms comparison and migration buyer fit', () => {
  it.each([
    ['compare', comparison],
    ['solutions', solution],
  ] as const)('keeps %s server metadata, canonical and FAQ tied to its visible page data', (family, page) => {
    const file = new URL(`../../pages/${family}/[slug].vue`, import.meta.url)
    const { descriptor } = parse(readFileSync(file, 'utf8'))
    const head: {
      link: { rel: string, href: Ref<string> }[]
      script: { key: string, innerHTML: Ref<string> }[]
    }[] = []
    let metadata: Record<string, unknown> = {}
    const dependencies = {
      computed, getComparisonPage, getCompareRoutePage, comparisonPages, getSolutionPage, solutionPages, TOMER_GAL, authorPersonJsonLd,
      createError: (value: unknown) => new Error(JSON.stringify(value)),
      useRoute: () => ({ params: { slug: page.slug } }),
      useRuntimeConfig: () => ({ public: { appName: 'Formy', appUrl: 'https://formy.co.il' } }),
      usePublicAssetUrl: () => (path: string) => path,
      definePageMeta: () => {},
      defineRouteRules: () => {},
      useOpnSeoMeta: (value: Record<string, unknown>) => { metadata = value },
      useHead: (value: typeof head[number]) => { head.push(value) },
      // Client-only: the solution page remembers its audience after mount.
      onMounted: () => {},
      rememberSolutionIntent: () => {},
      isNoindexedMarketingPath,
      // The solution page's hero (docs/seo/images/README.md, "Heroes").
      pageHeroFigure, pageFigureImageObject, PAGE_HEROES,
      // The solution page's visible updated date (lib/seo/page-dates.js).
      sitemapEntryDay,
    }
    // Run the real route setup with deterministic Nuxt inputs, not a copied metadata builder.
    const source = descriptor.scriptSetup!.content.replace(/^import[^\n]*$/gm, '')
    new Function(...Object.keys(dependencies), source)(...Object.values(dependencies))

    expect(metadata.title).toBe(page.metaTitle)
    expect(metadata.description).toBe(page.metaDescription)
    expect(metadata.robots).toBeUndefined()
    expect(head[0].link.filter(link => link.rel === 'canonical').map(link => unref(link.href)))
      .toEqual([`https://formy.co.il/${family}/${page.slug}`])
    const faq = head[0].script.find(script => script.key.endsWith('-faq-jsonld'))!
    expect(JSON.parse(unref(faq.innerHTML)).mainEntity).toEqual(page.faqs.map(item => ({
      '@type': 'Question',
      name: item.question,
      acceptedAnswer: { '@type': 'Answer', text: item.answer },
    })))
    expect(descriptor.template!.content).toMatch(/v-for="[^"]* in page\.faqs"/)
    expect(descriptor.template!.content).toContain('dir="rtl"')
  })

  it('keeps distinct comparison and migration owners rather than creating a redirect', () => {
    expect(comparison.title).toContain('Formy מול Google Forms')
    expect(solution.title).toContain('מעבר')
    expect(solution.workflow.title).toContain('ניסיון')
    expect(solution.comparison).toBeUndefined()
    expect(comparison.metaTitle).not.toBe(solution.metaTitle)
    expect(comparison.guideLinks.some(link => link.to === '/solutions/google-forms-alternative')).toBe(true)
    expect(solution.relatedFeatureLinks.some(link => link.to === '/compare/google-forms')).toBe(true)
    for (const path of ['/compare/google-forms', '/solutions/google-forms-alternative']) {
      expect(canonicalMarketingLocation(`https://formy.co.il${path}`)).toBeNull()
      expect(LEGACY_MARKETING_REDIRECTS).not.toHaveProperty(path)
    }
  })

  it('credits Google Hebrew, sections, branching, styling and automation without universal defects', () => {
    expect(row('עברית וכיווניות').competitor).toContain('עברית')
    expect(row('מקטעים ולוגיקה').competitor).toContain('בחירה מרובה')
    expect(row('מקטעים ולוגיקה').competitor).toContain('רשימה נפתחת')
    expect(row('עיצוב ומיתוג').competitor).toContain('גופנים')
    expect(row('תשובות ואוטומציות').competitor).toContain('Apps Script')
    for (const page of pages) {
      expect(JSON.stringify(page)).not.toMatch(/יישור שבור|באגים בכיווניות|לא נבנה לעברית|נבנו סביב אנגלית|הוצמדה בדיעבד|בלי לאבד אף שאלה|בדקות|דקות ספורות/)
    }
  })

  it('keeps Form 101 links on official PDF guidance without promising interactive intake', () => {
    for (const page of pages) {
      const links = page.templateLinks.filter(link => link.to === '/templates/form-101')
      expect(links).toEqual([
        { label: 'טופס 101: PDF רשמי והנחיות', to: '/templates/form-101' },
      ])
    }
  })

  it('distinguishes native Forms questions, add-ons and Workspace document eSignature', () => {
    expect(row('חתימה בטופס ובמסמך').competitor).toContain('אין שדה חתימה מובנה')
    expect(row('חתימה בטופס ובמסמך').competitor).toContain('תוספים')
    expect(row('חתימה בטופס ובמסמך').competitor).toContain('Docs')
    expect(row('חתימה בטופס ובמסמך').competitor).toContain('Drive')
    expect(row('חתימה בטופס ובמסמך').competitor).toContain('Business Standard')
    expect(JSON.stringify(comparison.whenCompetitorWins)).toContain('eSignature')
    expect(JSON.stringify(comparison.whenCompetitorWins)).toContain('בעברית')
    expect(JSON.stringify(comparison.whenCompetitorWins)).toContain('Sheets')
  })

  it('qualifies upload login and paid Formy uploads rather than requiring login for all respondents', () => {
    const uploads = row('העלאת קבצים ממשיבים')
    expect(uploads.competitor).toContain('חשבון Google')
    expect(uploads.competitor).toContain('Drive')
    expect(uploads.formy).toContain('ממסלול לייט')
    expect(row('מילוי טופס ציבורי').competitor).toContain('ללא התחברות')
    expect(JSON.stringify(comparison.faqs)).toContain('DLP')
    expect(FALLBACK_PLAN_MATRIX.tiers.free.features.file_upload).toBe(false)
    expect(FALLBACK_PLAN_MATRIX.tiers.lite.features.file_upload).toBe(true)
  })

  it('describes current definition-JSON import and the technical prerequisite, not a lossless URL transfer', () => {
    for (const page of pages) {
      const copy = JSON.stringify(page)
      expect(copy).toContain('JSON')
      expect(copy).toContain('הגדרת הטופס')
      expect(copy).toContain('Google Forms API')
      expect(copy).toContain('לא קובץ CSV')
      expect(copy).toContain('מקטעים')
      expect(copy).toContain('לוגיקה')
      expect(copy).toContain('תגובות היסטוריות')
      expect(copy).toContain('ידנית')
      expect(copy).not.toMatch(/אין ייבוא אוטומטי|חברו חשבון Google|הדביקו.*קישור.*עריכה/)
    }
  })

  it('preserves free unsigned use, the calendar-month signing allowance and real paid reasons', () => {
    for (const page of pages) {
      const copy = JSON.stringify(page)
      expect(copy).toContain('ללא המשך לתהליך חתימה')
      expect(copy).toContain(`${FALLBACK_PLAN_MATRIX.tiers.free.limits.signed_submissions_limit} מסמכים`)
      expect(copy).toContain('חודש קלנדרי')
      expect(copy).toContain('ללא הגבלה')
      // The comparison names Formy's plans by their Hebrew labels (the coordinator's ruling of 17 Nov 2026);
      // the solution page still says them in Latin.
      expect(copy).toMatch(/Lite|לייט/)
      expect(copy).toMatch(/Basic|בייסיק/)
      expect(copy).toMatch(/Google Sheets, Webhook ו-Make זמינים גם (?:ב-Free|במסלול החינמי)/)
      expect(copy).not.toMatch(/נפחי תגובות גבוהים|אינטגרציות בתשלום בלבד|חותמים ללא הגבלה|משתתפים ללא הגבלה/)
    }
    const teams = row('עבודה בצוות').formy
    expect(teams).toContain(`ממסלול בייסיק, שכולל ${FALLBACK_PLAN_MATRIX.tiers.basic.limits.included_seats} מושבים`)
    expect(teams).toContain(`מסלול פרו כולל ${FALLBACK_PLAN_MATRIX.tiers.pro.limits.included_seats}`)
  })

  it('keeps a matched selected-template handoff through register/login for both ref variants', () => {
    expect(solution.templateLinks.some(link => link.to === `/templates/${templateSlug}`)).toBe(true)
    const entry = comparison.templateLinks.find(link => link.to.startsWith('/register?'))!
    const url = new URL(entry.to, 'https://formy.co.il')
    expect(url.searchParams.get('template')).toBe(templateSlug)
    expect(url.searchParams.get('ref')).toBe('compare_google-forms')
    for (const ref of ['compare_google_forms', 'compare_google-forms']) {
      expect(normalizeTemplateRef(ref)).toBe(ref)
      expect(buildAuthSwitchTarget('register', `/register?ref=${ref}&template=${templateSlug}`)).toEqual({
        name: 'login', query: { template: templateSlug, ref },
      })
      expect(buildAuthSwitchTarget('login', `/login?ref=${ref}&template=${templateSlug}`)).toEqual({
        name: 'register', query: { template: templateSlug, ref },
      })
      for (const isNewUser of [true, false]) {
        expect(resolvePostAuthDestination({ isNewUser, template: templateSlug, templateRef: ref })).toEqual({
          name: 'forms-create',
          query: { template: templateSlug, ref },
        })
      }
    }
  })

  it('requires bilingual validation, independent completion, a clean second attempt and reversible cutover', () => {
    const steps = [
      comparison.migrationSteps.map(step => step.body).join('\n'),
      solution.workflow.steps.map(step => step.description).join('\n'),
    ]
    for (const copy of steps) {
      for (const requirement of ['דנה לוי / Dana Levi', 'שדות חובה', 'נמען', 'שני', 'PDF', 'קישורים', 'הטופס הישן']) {
        expect(copy).toContain(requirement)
      }
    }
    expect(JSON.stringify(solution)).toContain('חתימה רק')
    expect(JSON.stringify(solution)).toContain('ללא פרטים או חתימה מהניסיון הראשון')
  })

  it('prints its checked primary sources in the dated note and links the correct import API resource', () => {
    expect(comparison.verifiedOn).toBe('17 באוקטובר 2026')
    for (const source of [
      'https://support.google.com/docs/answer/7322334?hl=en',
      'https://support.google.com/docs/answer/141062?hl=en',
      'https://support.google.com/docs/answer/2839588?hl=en',
      'https://support.google.com/docs/answer/2942256?hl=en',
      'https://workspace.google.com/intl/en/resources/esignature/',
    ]) {
      expect(comparison.sources!.some(entry => entry.href === source)).toBe(true)
    }
    expect(solution.guideLinks.some(link =>
      link.to === 'https://developers.google.com/workspace/forms/api/reference/rest/v1/forms/get',
    )).toBe(true)
  })
})
