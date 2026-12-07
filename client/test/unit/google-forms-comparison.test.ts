import { readFileSync } from 'node:fs'
import { computed, unref, type Ref } from 'vue'
import { parse } from '@vue/compiler-sfc'
import { describe, expect, it } from 'vitest'
import { comparisonPages, getComparisonPage, getCompareRoutePage } from '../../data/seo/comparison-pages.js'
import { getSolutionPage, solutionPages } from '../../data/seo/solution-pages.js'
import keywordMap from '../../data/seo/keyword-map.json'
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
const pages = [comparison]
const templateSlug = 'work-completion-confirmation-form-template'
const row = (feature: string) => comparison.matrixRows.find(item => item.feature === feature)!

describe('Google Forms comparison and migration buyer fit', () => {
  it.each([
    ['compare', comparison],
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

  // Lane H, compare item 1 (2026-11-21): the migration page merged into the
  // comparison (docs/seo/decision-log/2026-11-21-google-forms-cluster.md).
  it('merges the migration page into the comparison with one 301 and one keyword owner', () => {
    expect(comparison.title).toContain('Formy מול Google Forms')
    expect(getSolutionPage('google-forms-alternative')).toBeNull()
    expect(solutionPages.some(page => page.slug === 'google-forms-alternative')).toBe(false)
    expect(LEGACY_MARKETING_REDIRECTS['/solutions/google-forms-alternative']).toBe('/compare/google-forms')
    expect(LEGACY_MARKETING_REDIRECTS).not.toHaveProperty('/compare/google-forms')
    expect(canonicalMarketingLocation('https://formy.co.il/compare/google-forms')).toBeNull()
    expect(isNoindexedMarketingPath('/compare/google-forms')).toBe(false)
    expect(JSON.stringify(comparison)).not.toContain('/solutions/google-forms-alternative')
    expect(JSON.stringify(keywordMap)).not.toContain('/solutions/google-forms-alternative')

    // What moved from the migration page: the definition, the time question and the reconnect step.
    const questions = comparison.faqs.map(item => item.question)
    expect(questions).toContain('מהי חלופה ל-Google Forms?')
    expect(questions).toContain('כמה זמן לוקח לעבור מ-Google Forms ל-Formy?')
    expect(comparison.migrationSteps.at(-1)!.body).toContain('הגדירו ובדקו מחדש את החיבורים ל-Google Sheets, ל-Webhook או ל-Make')
    for (const keyword of ['חלופה לגוגל פורמס', 'מעבר מגוגל פורמס']) {
      expect(comparison.keywords).toContain(keyword)
    }
  })

  it('answers the Hebrew question first, scoped to the Google help it read, without describing the display', () => {
    const answer = comparison.answerFirst!
    expect(answer.title).toBe('האם Google Forms מתאים לטופס בעברית?')
    const copy = answer.paragraphs.join(' ')
    expect(copy).toContain('21 בנובמבר 2026')
    expect(copy).toContain('לא בנינו טופס ב-Google Forms')
    expect(copy).not.toContain('אפשר לכתוב שאלות בעברית')
    expect(answer.sources!.readOnIso).toBe('2026-11-21')
    expect(answer.sources!.items.map(item => item.href)).toEqual([
      'https://support.google.com/docs/topic/6063584?hl=en',
      'https://support.google.com/docs/answer/145737?hl=en',
    ])
    expect(answer.link).toEqual({ label: 'איך בודקים טופס Google Forms בעברית לפני ששולחים', to: '/blog/google-forms-rtl-guide' })
    expect(row('עברית וכיווניות').competitor).toContain('לא בדקנו')
    // No how-to about making Google Forms right-to-left on the comparison: that is the guide's job.
    expect(JSON.stringify(comparison.faqs)).not.toMatch(/RLM|שפת החשבון|מיישר/)
  })

  it('credits Google sections, branching, styling and automation without universal defects', () => {
    expect(row('עברית וכיווניות').competitor).toContain('מימין לשמאל')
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
    expect(row('חתימה בטופס ובמסמך').competitor).toContain('תוספי חתימה לא בדקנו')
    expect(row('חתימה בטופס ובמסמך').competitor).toContain('Docs')
    expect(row('חתימה בטופס ובמסמך').competitor).toContain('Drive')
    // The eSignature page read on 2026-11-21 names Google Workspace Individual and "more plans in the
    // coming months", and no business plan, so the row says that and names none.
    expect(row('חתימה בטופס ובמסמך').competitor).toContain('Google Workspace Individual')
    expect(row('חתימה בטופס ובמסמך').competitor).toContain('בחודשים הקרובים')
    expect(row('חתימה בטופס ובמסמך').competitor).not.toContain('Business Standard')
    expect(JSON.stringify(comparison.whenCompetitorWins)).toContain('eSignature')
    expect(JSON.stringify(comparison.whenCompetitorWins)).toContain('בעברית')
    expect(JSON.stringify(comparison.whenCompetitorWins)).toContain('Sheets')
  })

  it('qualifies upload login and paid Formy uploads rather than requiring login for all respondents', () => {
    const uploads = row('העלאת קבצים ממשיבים')
    expect(uploads.competitor).toContain('חשבון Google')
    expect(uploads.competitor).toContain('Drive')
    expect(uploads.formy).toContain('ממסלול לייט')
    expect(row('מילוי טופס ציבורי').competitor).toContain('לכל מי שיש לו את הקישור')
    expect(row('מילוי טופס ציבורי').competitor).toContain('הגבלה לתגובה אחת')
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
      // The comparison names Formy's plans by their Hebrew labels (the coordinator's ruling of 17 Nov 2026).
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
    expect(comparison.templateLinks.some(link => link.to === `/templates/${templateSlug}`)).toBe(true)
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
    const copy = comparison.migrationSteps.map(step => step.body).join('\n')
    for (const requirement of ['דנה לוי / Dana Levi', 'שדות חובה', 'נמען', 'שני', 'PDF', 'קישורים', 'הטופס הישן']) {
      expect(copy).toContain(requirement)
    }
    expect(copy).toContain('ללא פרטים או חתימה מהניסיון הראשון')
  })

  it('prints its checked primary sources in the dated note and links the correct import API resource', () => {
    expect(comparison.verifiedOn).toBe('21 בנובמבר 2026')
    expect(comparison.verifiedOnIso).toBe('2026-11-21')
    for (const source of [
      'https://support.google.com/docs/topic/6063584?hl=en',
      'https://support.google.com/docs/answer/7322334?hl=en',
      'https://support.google.com/docs/answer/141062?hl=en',
      'https://support.google.com/docs/answer/2839588?hl=en',
      'https://support.google.com/docs/answer/2942256?hl=en',
      // workspace.google.com's robots.txt disallows /intl/*/ (except /intl/iw/), so the page cites the root path.
      'https://workspace.google.com/resources/esignature/',
      'https://developers.google.com/workspace/forms/api/reference/rest/v1/forms/get',
    ]) {
      expect(comparison.sources!.some(entry => entry.href === source), source).toBe(true)
    }
    expect(comparison.sources!.some(entry => entry.href.includes('/intl/'))).toBe(false)
  })
})
