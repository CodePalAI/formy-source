import { readFileSync } from 'node:fs'
import { compileScript, parse } from '@vue/compiler-sfc'
import { computed, ref, unref } from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { blogPosts } from '../../data/seo/blog-posts.js'
import templateMeta from '../../data/forms/templates/meta.he.js'
import { GOV_FORM_SOURCES_VERIFIED_ON, getGovFormSource } from '../../data/seo/gov-form-sources.js'
import { SEASONAL_CLUSTERS } from '../../scripts/seo-seasonal-window.mjs'
import { LEGACY_MARKETING_REDIRECTS } from '../../lib/seo/indexability-contract.js'
import { ownTemplateContentHe } from '../support/template-content.js'
import { deriveTemplateDescription, deriveTemplateTitle } from '../../lib/seo/serp-appearance.js'
import { extractAnchorIds } from '../../lib/seo/jump-links.js'
import { TOMER_GAL, authorPersonJsonLd } from '../../data/authors.js'
import { formyOrganizationRef } from '../../lib/seo/global-jsonld.js'
import he from '../../i18n/lang/he.json'
import en from '../../i18n/lang/en.json'

const root = new URL('../../', import.meta.url)
const read = (path: string) => readFileSync(new URL(path, root), 'utf8')
const form101 = ownTemplateContentHe['form-101']
const source = getGovFormSource('form-101')
const explainer = blogPosts.find(entry => entry.slug === 'form-101-explained')
const descriptor = parse(read('pages/templates/[slug].vue')).descriptor
const statements = compileScript(descriptor, { id: 'form101-contract' }).scriptSetupAst || []

// Execute the route's real bindings, not a reimplementation of its year/CTA rules.
// This is isolated rendering evidence, not canonical intake/PDF runtime acceptance.
function declaration(name: string) {
  const statement = statements.find(node => node.type === 'VariableDeclaration'
    && node.declarations.some(entry => entry.id.type === 'Identifier' && entry.id.name === name))
  if (!statement || statement.start == null || statement.end == null) {
    throw new Error(`Missing route binding: ${name}`)
  }
  return descriptor.scriptSetup!.content.slice(statement.start, statement.end)
}

const NAMES = [
  'templateHeading', 'templateSeoTitle', 'templateSeoDescription',
  'templateCanonicalUrl', 'templateDownloadUrl', 'templateDownloadLabel',
  'templateFillCtaUrl', 'isExternalTemplateUrl', 'isExternalTemplateFillCta', 'templateFillCtaTo',
  'templateFillCtaLabel', 'templatePdfEditionNote', 'templateSourceReview',
  'form101QuickFacts', 'form101JumpLinks', 'form101PageSections',
  'templateGuideAuthorJsonLd',
  'form101HowToJsonLd', 'form101ServiceJsonLd', 'form101ArticleJsonLd',
  'form101ItemListJsonLd', 'templateCreativeWorkJsonLd',
]

/**
 * Every *other* template flag is false, because this renders the route as form-101.
 *
 * Discovered rather than listed. The route carries one `isSomethingTemplate`
 * predicate per template, and a new template routinely adds a branch to a
 * binding this test already renders — `templatePdfEditionNote` gained
 * `isWorkLogTemplate` that way. A hand-kept list turns that ordinary addition
 * into a ReferenceError here, which reads as four broken form-101 assertions
 * and says nothing about form-101. Deriving the falses keeps the failure
 * surface honest: this test fails when form-101's own contract moves.
 */
function siblingTemplateFlags(source: string, declared: Set<string>) {
  const flags: Record<string, ReturnType<typeof ref<boolean>>> = {}
  for (const [, name] of source.matchAll(/\b(is[A-Z]\w*Template)\b/g)) {
    if (!declared.has(name)) flags[name] = ref(false)
  }
  return flags
}

function renderBindings() {
  const body = NAMES.map(declaration).join('\n')
  const known = {
    computed, unref, deriveTemplateDescription, deriveTemplateTitle, getGovFormSource,
    TOMER_GAL, authorPersonJsonLd, formyOrganizationRef,
    localizedTemplate: ref({ ...form101, slug: 'form-101' }),
    template: ref({ ...form101, slug: 'form-101' }),
    // form-101 has no page override file (data/templates/pages/).
    templatePageOverride: ref(null),
    // Its images (its cover, data/templates/covers/form-101.json) only add
    // image references, which nothing here asserts.
    templateImageRefs: ref(null),
    seoOrigin: ref('https://formy.co.il'),
    isForm101Template: ref(true),
    // form-101 is not Formy-owned, so its page keeps the packages selected by its slug.
    legacySlug: ref('form-101'),
    legacyRouteSlug: ref('form-101'),
    isGovernmentFormTemplate: ref(true),
    templateContentDateModified: ref('2026-09-05'),
    templateArticleImage: ref(null),
    templateDownloadAbsoluteUrl: ref(source!.pdfUrl),
    createFormWithTemplateUrl: ref({ name: 'register', query: { template: 'form-101' } }),
    t: (key: string) => key,
  }
  const dependencies = {
    ...known,
    ...siblingTemplateFlags(body, new Set([...Object.keys(known), ...NAMES])),
  }
  return new Function(...Object.keys(dependencies), `
    ${body}
    return { ${NAMES.map(name => `${name}: unref(${name})`).join(',')} }
  `)(...Object.values(dependencies)) as Record<string, unknown>
}

afterEach(() => vi.useRealTimers())

describe('Form 101 official evidence and employer boundary', () => {
  it('keeps the official free download and existing evidence dates intact', () => {
    expect(form101.download_url).toBe(source!.pdfUrl)
    expect(new URL(form101.download_url).hostname).toBe('www.gov.il')
    expect(form101.download_label).toContain('חינם')
    expect(form101.fill_cta_url).toBe('/templates/industries/human_resources_forms')
    expect(source!.pdfEdition).toEqual({
      catalogueNumber: '0101/130', revision: '11.2025', pages: 2,
      fillable: false, printedTaxYear: null, verifiedOn: '2026-07-30',
    })
    expect(GOV_FORM_SOURCES_VERIFIED_ON).toBe('2026-09-07')
  })

  it.each(['2026-09-05', '2027-01-01', '2031-01-01'])('does not invent annual validity at %s', (date) => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(`${date}T12:00:00Z`))
    const rendered = renderBindings()
    expect(rendered.templateHeading).toBe(form101.h1)
    expect(rendered.templateSeoTitle).toBe(form101.seo_title)
    expect(rendered.templateSeoDescription).toBe(form101.seo_description)
    expect(form101.seo_title).not.toMatch(/\b20\d{2}\b/)
    expect(rendered.templateSourceReview).toBeNull()
    expect(rendered.templatePdfEditionNote).toContain('11.2025')
    expect(rendered.templateCanonicalUrl).toBe('https://formy.co.il/templates/form-101')
    expect(rendered.templateFillCtaTo).toBe('/templates/industries/human_resources_forms')
    expect(rendered.templateCreativeWorkJsonLd).not.toHaveProperty('temporalCoverage')
    expect(rendered.templateCreativeWorkJsonLd).toMatchObject({
      '@id': 'https://formy.co.il/templates/form-101#template',
      encoding: { contentUrl: source!.pdfUrl },
      potentialAction: [
        { '@type': 'DownloadAction', target: { urlTemplate: source!.pdfUrl } },
        { '@type': 'ReadAction', target: { urlTemplate: 'https://formy.co.il/templates/industries/human_resources_forms' } },
      ],
    })
    for (const key of ['form101HowToJsonLd', 'form101ServiceJsonLd', 'form101ArticleJsonLd', 'form101PageSections']) {
      expect(JSON.stringify(rendered[key])).not.toMatch(/(?:לשנת המס|טופס 101) 20\d{2}|withTaxYear/)
    }
    expect(rendered.form101ServiceJsonLd).toMatchObject({
      description: expect.stringContaining('Formy אינה מערכת מאושרת'),
      serviceType: expect.stringContaining('קישור חינמי'),
    })
  })

  it('keeps old anchor destinations and the corrected schema topics attached to the body', () => {
    const rendered = renderBindings()
    const anchors = extractAnchorIds(form101.description)
    for (const id of ['form-101-tax-year-2026', 'form-101-whats-new-2026', 'form-101-mid-year-changes']) {
      expect(anchors.has(id), id).toBe(true)
    }
    const links = rendered.form101JumpLinks as Array<{ href: string }>
    const sections = rendered.form101PageSections as Array<{ id: string }>
    for (const target of [...links.map(link => link.href), ...sections.map(section => section.id)]) {
      expect(anchors.has(target.slice(1)), target).toBe(true)
    }
    expect(rendered.form101ItemListJsonLd).toMatchObject({ numberOfItems: sections.length })
  })

  it('removes replacement, bundle, signature and annual-value promises from every owned surface', () => {
    const publicCopy = JSON.stringify({
      description: form101.description, questions: form101.questions, explainer,
      hr: templateMeta.industries.human_resources_forms,
    })
    for (const phrase of [
      'מערכת טופס 101 דיגיטלית עצמאית', 'לבנות ב-Formy טופס 101',
      'אפשר לשכפל ב-Formy את ההגשה הקודמת', 'PDF חתום נשמר אוטומטית לתיק העובד',
      'שווי נקודת זיכוי אחת הוא כ-', 'נקבעים על ידי רשות המסים ומתעדכנים מדי שנה',
      'with signature, document uploads', 'можно собрать в Formy',
      'הורים זכאים לנקודות זיכוי לפי מספר הילדים', 'משנה את הזכאות',
      'כל נקודת זיכוי שמגיעה לכם וכל מקור הכנסה', 'מנוכה מס בשיעור מירבי',
      'ולצידן ניתנות נקודות נוספות בגין',
    ]) {
      expect(publicCopy, phrase).not.toContain(phrase)
    }
    expect(form101.description).toContain('גם כאשר הטופס נשמר אצל המעסיק ולא משודר')
    expect(form101.description).toContain('ללא חתימה')
    expect(form101.description).toContain('התראות')
    expect(form101.description).toContain('שמירה ומחיקה')
    expect(form101.description).toContain('רק אם השתנו הפרטים')
  })

  it('keeps every in-app bulk-send string from proposing a Form 101 batch', () => {
    // Formy is not on the 2026 list of approved electronic Form 101 systems, so
    // no label, help line, tour step or example in the wizard may suggest
    // sending one. The batch-name example was "הצהרות שנתיות 2026" until
    // 2026-10-17; the product's copy is held here, its code comments by review.
    const strings = (node: unknown): string[] => typeof node === 'string'
      ? [node]
      : node && typeof node === 'object' ? Object.values(node).flatMap(strings) : []
    for (const [locale, messages] of Object.entries({ he, en })) {
      const copy = strings(messages.bulk_send)
      expect(copy.length, locale).toBeGreaterThan(100)
      for (const text of copy) {
        expect(text, `${locale}: ${text}`)
          .not.toMatch(/101|הצהרות שנתיות|annual declarations|כרטיס עובד|employee card|שנת המס|tax year/i)
      }
    }
  })

  it('merges the filling guide into the template, with the corrected part map', () => {
    // /blog/how-to-fill-form-101 merged into the template on 2026-11-06 (owner's
    // list item 10; docs/seo/decision-log/2026-11-06-helpful-content-form-101.md).
    expect(blogPosts.find(entry => entry.slug === 'how-to-fill-form-101')).toBeUndefined()
    expect(LEGACY_MARKETING_REDIRECTS['/blog/how-to-fill-form-101']).toBe('/templates/form-101')
    expect(LEGACY_MARKETING_REDIRECTS['/blog/how-to-create-form-101-online']).toBe('/templates/form-101')
    expect(extractAnchorIds(form101.description).has('form-101-how-to-fill')).toBe(true)
    expect(form101.description).toContain('חלק א׳, פרטי המעסיק')
    expect(form101.description).not.toContain('חלק א\' — פרטים אישיים')
    expect(form101.description).toContain('https://www.gov.il/he/service/itc-application-for-electronic-101')
    expect(explainer!.commercialCallout).toMatchObject({ to: '/templates/form-101#form-101-employer-packet' })
    expect(explainer!.commercialCallout!.text).toContain('Formy אינה מערכת כזו')
    expect(explainer!.officialSources).toEqual(expect.arrayContaining([
      expect.objectContaining({ url: source!.officialUrl }),
    ]))
  })

  it('routes tax-card queries to official utility and generic employee-file intent to HR boundaries', () => {
    const map = JSON.parse(read('data/seo/keyword-map.json'))
    const cluster = map.clusters.find((entry: { id: string }) => entry.id === 'employee-card-personnel-file')
    const govCluster = map.clusters.find((entry: { id: string }) => entry.id === 'gov-tax-forms')
    expect(govCluster.keywords).toEqual(expect.arrayContaining([
      { keyword: 'כרטיס עובד מקוון', intent: 'navigational-gov', target: '/templates/form-101', status: 'live' },
      { keyword: 'תיק עובד באינטרנט טופס 101', intent: 'navigational-gov', target: '/templates/form-101', status: 'live' },
    ]))
    expect(cluster.keywords).not.toContainEqual(expect.objectContaining({ target: '/templates/form-101' }))
    expect(cluster.keywords).toHaveLength(5)
    // The process query moved to the onboarding workflow guide (SEO #29).
    expect(cluster.keywords).not.toContainEqual(expect.objectContaining({ keyword: 'תהליך קליטת עובד' }))
    const guideCluster = map.clusters.find((entry: { id: string }) => entry.id === 'employee-onboarding-guide')
    // The HR solution merged into the HR hub on 26 Nov 2026; the employee-file query went to the guide.
    expect(guideCluster.keywords).toContainEqual(
      { keyword: 'תיק עובד דיגיטלי', intent: 'commercial', target: '/guides/employee-onboarding', status: 'live' },
    )
    expect(guideCluster.keywords).toContainEqual(expect.objectContaining({
      keyword: 'תהליך קליטת עובד',
      target: '/guides/employee-onboarding',
    }))
  })

  it('treats the annual window as evidence review, not an automatic release', () => {
    const cluster = SEASONAL_CLUSTERS.find(entry => entry.id === 'form-101')
    expect(cluster!.canonical).toEqual(['/templates/form-101', '/blog/form-101-explained'])
    expect(cluster!.action).toContain('No automatic year stamp')
    expect(cluster!.constraint).toContain('verifiedOn')
    expect(cluster!.constraint).toContain('no-op reviews privately')
    const doc = read('../docs/seo/form-101-employer-boundaries.mdx')
    expect(doc).toContain('not a claim that they have passed')
    expect(doc).toContain('two independent browser sessions')
    expect(doc).toContain('actual generated PDFs')
  })

  it('links the Form 101 post to the video guide at the player\'s real anchor, as a guide only', () => {
    const anchor = read('components/pages/templates/TemplateVideo.vue').match(/const sectionId = '([^']+)'/)?.[1]
    expect(anchor).toBe('template-video')
    for (const slug of ['form-101-explained']) {
      const links = blogPosts.find(entry => entry.slug === slug)!.sections
        .flatMap((section: { paragraphs?: unknown[] }) => section.paragraphs || [])
        .filter(Array.isArray)
        .flat()
        .filter((segment: { to?: string }) => segment?.to === `/templates/form-101#${anchor}`)
      expect(links, slug).toHaveLength(1)
      expect(links[0].text, slug).toContain('מדריך הווידאו')
      expect(links[0].text, slug).not.toMatch(/תבנית|דיגיטלי/)
    }
  })
})
