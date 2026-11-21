import { readFileSync } from 'node:fs'
import { parse as parseScript } from '@babel/parser'
import { parse as parseSfc } from '@vue/compiler-sfc'
import { JSDOM } from 'jsdom'
import { computed } from 'vue'
import { describe, expect, it } from 'vitest'
import { localCatalogRecords, localizeTemplateForLocale, getTemplatePageFallback } from '../support/template-content.js'
import { getGovFormSource } from '../../data/seo/gov-form-sources.js'
import { blogPosts } from '../../data/seo/blog-posts.js'
import { TOMER_GAL, authorPersonJsonLd } from '../../data/authors.js'
import { formyOrganizationRef } from '../../lib/seo/global-jsonld.js'
import pageOverride from '../../data/templates/pages/form-119.json'

// /templates/form-119 and /blog/form-119-explained, checked against the Tax
// Authority's itc119 service page (updated 18.03.2026), the form's PDF
// (revision 11.2024), the Income Tax Ordinance on Nevo (sections 33א and 40ג
// to 40ה, version of 27.09.2026) and the 2026 deductions booklet (updated
// April 2026), all read on 2026-11-05. The decision log is
// docs/seo/decision-log/2026-11-05-helpful-content-degree-credit-points.md.

const template = localizeTemplateForLocale(getTemplatePageFallback('form-119'), 'he')
const officialUrl = 'https://www.gov.il/BlobFolder/service/itc119/he/Service_Pages_Income_tax_annual-report-2024_itc119-2024.pdf'
const accessibleUrl = 'https://www.gov.il/BlobFolder/service/itc119/he/Service_Pages_Income_tax_annual-report-2024_itc119-2024-ACC.pdf'
const servicePage = 'https://www.gov.il/he/service/itc119'
const onlineCoordination = 'https://www.gov.il/he/service/tax-coordination-online'
const ordinance = 'https://www.nevo.co.il/law_html/law00/84255.htm'
const booklet = 'https://www.gov.il/he/pages/income-tax-monthly-deductions-booklet'
const document = new JSDOM(template.description).window.document
const routeSource = readFileSync(new URL('../../pages/templates/[slug].vue', import.meta.url), 'utf8')
const script = parseSfc(routeSource).descriptor.scriptSetup?.content
if (!script) throw new Error('Template route must have script setup')
const declarations = parseScript(script, { sourceType: 'module' }).program.body

function declaration(name: string) {
  const node = declarations.find((node) =>
    node.type === 'VariableDeclaration'
    && node.declarations.some((entry) => entry.id.type === 'Identifier' && entry.id.name === name),
  )
  if (!node || node.start == null || node.end == null) throw new Error(`Missing declaration: ${name}`)
  return script.slice(node.start, node.end)
}

// Evaluate the real data/schema expressions, without replacing their copy with fixtures.
const routeModel = (computed: unknown, isForm119Template: unknown) => routeModelSource(computed, isForm119Template, TOMER_GAL, authorPersonJsonLd, formyOrganizationRef)
const routeModelSource = new Function('computed', 'isForm119Template', 'TOMER_GAL', 'authorPersonJsonLd', 'formyOrganizationRef', `
  const seoOrigin = { value: 'https://formy.co.il' }
  const templateCanonicalUrl = { value: 'https://formy.co.il/templates/form-119' }
  const templateContentDateModified = { value: '2026-11-05' }
  const localizedTemplate = { value: {} }
  const templateArticleImage = { value: 'https://assets.formy.co.il/br/img/shown-on-page.webp' }
  const templateGuideAuthorJsonLd = { value: authorPersonJsonLd(TOMER_GAL, 'https://formy.co.il', { image: 'avatar' }) }
  ${['form119QuickFacts', 'form119JumpLinks', 'form119PageSections', 'form119SeoKeywords',
    'form119HowToJsonLd', 'form119ArticleJsonLd'].map(declaration).join('\n')}
  return { facts: form119QuickFacts, jumps: form119JumpLinks, sections: form119PageSections,
    keywords: form119SeoKeywords, howTo: form119HowToJsonLd.value, article: form119ArticleJsonLd.value }
`)

function section(id: string) {
  const heading = document.getElementById(id)
  if (!heading) throw new Error(`Missing heading: ${id}`)
  const content = []
  for (let sibling = heading.nextElementSibling; sibling && sibling.tagName !== 'H2'; sibling = sibling.nextElementSibling) {
    content.push(sibling.outerHTML)
  }
  return new JSDOM(content.join('')).window.document
}

const tableRows = (doc: Document) => [...doc.querySelectorAll('tbody tr')]
  .map((row) => [...row.querySelectorAll('th, td')].map((cell) => cell.textContent?.trim()))

function post(slug: string) {
  const value = blogPosts.find((entry) => entry.slug === slug)
  if (!value) throw new Error(`Missing blog post: ${slug}`)
  return value
}

const explainer = post('form-119-explained')
const sectionText = (index: number) => {
  const entry = explainer.sections[index]
  return (entry.paragraphs || []).map((paragraph: unknown) => (Array.isArray(paragraph)
    ? paragraph.map((part: string | { text: string }) => (typeof part === 'string' ? part : part.text)).join('')
    : paragraph)).join(' ')
}
const sectionLinks = (index: number) => (explainer.sections[index].paragraphs || [])
  .flatMap((paragraph: unknown) => (Array.isArray(paragraph) ? paragraph : []))
  .filter((part: unknown) => typeof part === 'object')
  .map((part: { to: string }) => part.to)

// Multi-year totals of one year's value (4, 3 and 2 years of 2,904): a point
// is worth what each year's booklet says, and saves no more than the tax paid.
const MULTI_YEAR_TOTALS = /11,616|8,712|5,808/

describe('Form 119 evidence boundaries', () => {
  it('links the official PDF at its recorded edition, and says there is no online form 119', () => {
    expect(template.download_url).toBe(officialUrl)
    expect(getGovFormSource('form-119')?.pdfUrl).toBe(officialUrl)
    expect(getGovFormSource('form-119')?.pdfEdition).toMatchObject({
      revision: '11.2024',
      pages: 2,
      printedTaxYear: null,
    })
    const download = section('form-119-pdf-download')
    expect(download.querySelector(`a[href="${officialUrl}"]`)).not.toBeNull()
    expect(download.querySelector(`a[href="${accessibleUrl}"]`)).not.toBeNull()
    expect(download.body.textContent).toContain('מעודכן ל-11.2024')

    const overview = section('form-119-overview')
    expect(overview.body.textContent).toContain('אין טופס 119 מקוון')
    expect(overview.body.textContent).toContain('עודכן 18.03.2026')
    expect(overview.querySelector(`a[href="${servicePage}"]`)).not.toBeNull()
    expect(overview.querySelector(`a[href="${onlineCoordination}"]`)).not.toBeNull()
    expect(overview.body.textContent).toContain('Formy אינה שירות ממשלתי')
    expect(template.questions[1].answer).toMatch(/^לא\./)
  })

  it('states the points per track from the ordinance, with its version, and the 2014-2022 rule', () => {
    const points = section('form-119-tax-credit-points')
    expect(points.querySelector(`a[href="${ordinance}"]`)).not.toBeNull()
    expect(points.body.textContent).toContain('27.09.2026')
    const rows = tableRows(points)
    expect(rows.map((row) => row[0])).toEqual([
      'תואר ראשון (1)', 'תואר שני (2)', 'תואר שלישי ברפואה או ברפואת שיניים (3)',
      'תואר שלישי במסלול ישיר (4)', 'תעודת מקצוע (5)',
    ])
    expect(rows[0].slice(1, 3)).toEqual(['נקודה אחת', 'כמספר שנות הלימוד, עד 3'])
    expect(rows[1].slice(1, 3)).toEqual(['חצי נקודה', 'כמספר שנות הלימוד, עד 2'])
    expect(rows[2].slice(1, 3)).toEqual(['נקודה אחת, ואחריה חצי נקודה', '3 שנים, ואחריהן עוד 2'])
    expect(rows[4].slice(1, 3)).toEqual(['נקודה אחת', 'כמספר שנות הלימוד, עד 3'])
    // The service page sums up medicine and the direct track in one line; the
    // form's notes and section 40ג(ד) separate them, and the page says the law prevails.
    expect(points.body.textContent).toContain('גוברות הוראות הדין')
    expect(points.body.textContent).toContain('סעיף 40ה')
    expect(points.body.textContent).toContain('1,700 שעות')

    const earlier = tableRows(section('form-119-year-by-year'))
    expect(earlier).toHaveLength(5)
    for (const row of earlier) expect(row[1]).toContain('או בזו שאחריה')

    // The explainer states the same table, row for row.
    const explainerTable = explainer.sections.find((entry: { table?: { caption: string } }) =>
      entry.table?.caption === 'נקודות זיכוי למי שסיים את לימודיו מ-2023 ואילך').table
    expect(explainerTable.rows).toEqual(rows)
    expect(sectionLinks(2)).toContain(ordinance)
  })

  it('times the internship rule from the form notes and section 40ג(ג1)', () => {
    const internship = section('form-119-interns-residents').body.textContent
    expect(internship).toContain('סעיף 6')
    expect(internship).toContain('40ג(ג1)')
    expect(internship).toContain('לא יאוחר משנת המס שאחרי השנה שבה הסתיים התואר')
    expect(explainer.faqs[4].answer).toContain('לא יאוחר מהשנה שאחרי סיום התואר')
  })

  it("gives 2026's credit point value from the booklet, and no multi-year totals", () => {
    const value = section('form-119-credit-value-2026')
    expect(value.querySelector(`a[href="${booklet}"]`)).not.toBeNull()
    expect(value.body.textContent).toContain('242 ש"ח לחודש')
    expect(value.body.textContent).toContain('2,904 ש"ח לשנה')
    expect(value.body.textContent).toContain('2025 עד 2027')
    expect(value.body.textContent).toContain('לכל שנת מס בנפרד')
    expect(sectionText(4)).toContain('242 ש"ח לחודש')
    expect(sectionLinks(4)).toContain(booklet)
    for (const text of [template.description, JSON.stringify(template.questions), JSON.stringify(explainer)]) {
      expect(text).not.toMatch(MULTI_YEAR_TOTALS)
    }
    // The worked example counts points and years, never shekels.
    expect(sectionText(3)).toContain('2026, 2027 ו-2028')
    expect(sectionText(3)).not.toMatch(/ש"ח|₪/)
  })

  it('lists the attachments, the four routes and the refund window as the service page does', () => {
    const attachments = [...section('form-119-attachments').querySelectorAll('li')].map((item) => item.textContent)
    expect(attachments).toHaveLength(3)
    expect(attachments[0]).toContain('תלוש שכר אחרון')
    expect(attachments[1]).toContain('אישור זכאות לתואר')
    expect(section('form-119-attachments').body.textContent).toContain('בקשה חדשה')

    const routes = section('form-119-employer-submission')
    expect(routes.querySelectorAll('li')).toHaveLength(4)
    expect(routes.body.textContent).toContain('181/182')
    expect(routes.querySelector('a[href="/templates/form-116"]')).not.toBeNull()

    const refund = section('form-119-refund-6-years')
    expect(refund.body.textContent).toContain('עד 6 שנים אחורה')
    expect(refund.body.textContent).toContain('2020 עד 2025')
    expect(refund.querySelector('a[href="/templates/form-135"]')).not.toBeNull()
  })

  it('sends foreign degrees to the assessing officer instead of inventing a rule', () => {
    expect(section('form-119-tax-credit-points').body.textContent).toContain('שואלים את פקיד השומה')
    expect(explainer.faqs[9].answer).toContain('שואלים את פקיד השומה')
    for (const text of [template.description, JSON.stringify(template.questions), JSON.stringify(explainer)]) {
      expect(text).not.toMatch(/אישור שקילות|שקילות תואר/)
    }
  })

  it('keeps the actual 17-field template as typed-name intake with optional files, not a signature workflow', () => {
    const catalog = localCatalogRecords()
    const actual = catalog.find((entry: { slug: string }) => entry.slug === 'form-119')
    expect(actual).toBeDefined()
    const localized = localizeTemplateForLocale(actual, 'he')
    const expected = [
      ['form-119-header', 'nf-text', false],
      ['form-119-first-name', 'text', true],
      ['form-119-last-name', 'text', true],
      ['form-119-id-number', 'text', true],
      ['form-119-email', 'text', true],
      ['form-119-phone', 'text', false],
      ['form-119-degree-type', 'select', true],
      ['form-119-institution', 'text', true],
      ['form-119-field', 'text', false],
      ['form-119-start-date', 'date', false],
      ['form-119-end-date', 'date', true],
      ['form-119-eligibility-year', 'text', false],
      ['form-119-attachment-files', 'files', false],
      ['form-119-notes', 'text', false],
      ['form-119-declaration', 'nf-text', false],
      ['form-119-fill-date', 'date', false],
      ['form-119-signature', 'text', true],
    ]
    for (const entry of [actual, localized]) {
      expect(entry.structure.properties).toHaveLength(17)
      expect(entry.structure.properties.map((field: { id: string, type: string, required: boolean }) =>
        [field.id, field.type, field.required])).toEqual(expected)
      // The page renders the Hebrew overlay, which names the typed-name field like
      // the other government forms (SEO #30); the local record, and the API row
      // `content-refresh-2026-11-15.json` refreshes, carry the same label.
      expect(entry.structure.properties.find((field: { id: string }) => field.id === 'form-119-signature'))
        .toMatchObject({ name: 'אישור בשם מלא', type: 'text', required: true })
      expect(entry.structure.properties.some((field: { type: string }) => field.type === 'signature')).toBe(false)
      expect(entry.structure.properties.find((field: { id: string }) => field.id === 'form-119-attachment-files'))
        .toMatchObject({ type: 'files', required: false, multiple: true })
    }

    // The mapping table says what the template collects, and what it lacks.
    const formy = section('form-119-digital-vs-pdf')
    const mapping = tableRows(formy)
    expect(mapping.map((row) => row[0])).toContain('מספר שנות הלימוד ותאריכי ההתמחות')
    expect(formy.body.textContent).toContain('אין מסלול התמחות')
    expect(formy.body.textContent).toContain('הקלדת השם היא אישור, לא חתימה')
    expect(formy.body.textContent).toContain('המסלול לייט ומעלה')
    expect(formy.querySelector('a[href="/features/file-upload"]')).not.toBeNull()
    expect(template.questions[8].answer).toContain('אישור, לא חתימה')
    expect(sectionText(11)).toContain('לא חתימה')
    expect(sectionText(11)).toContain('ממסלול לייט')
    expect(sectionLinks(11)).toEqual(['/templates/form-119'])
  })

  it('names plans in Hebrew and makes no submission or signature claim for Formy', () => {
    for (const text of [template.description, JSON.stringify(template.questions), JSON.stringify(explainer)]) {
      expect(text).not.toMatch(/\b(Lite|Free|Basic|Pro)\b/)
      expect(text).not.toMatch(/וחותמים אלקטרונית|חתימה אלקטרונית|מוכנים להגשה הרשמית|הגשה ישירה לרשות המסים/)
    }
    expect(explainer.toolCallout.to).toBe('/templates/form-119')
    expect(explainer.toolCallout.text).not.toContain('הרשמי של רשות המסים')
    expect(explainer.commercialCallout.to).toBe('/solutions/forms-for-accountants')
  })

  it('keeps every field id apart from the guide anchors the page links to', () => {
    // The page renders the form preview and the guide together, so a shared id
    // sends the "מה מצרפים" jump link to the upload field instead.
    const anchors = new Set([...document.querySelectorAll('[id]')].map((node) => node.id))
    const actual = localCatalogRecords().find((entry: { slug: string }) => entry.slug === 'form-119')
    const fieldIds = actual.structure.properties.map((field: { id: string }) => field.id)
    expect(anchors.has('form-119-attachments')).toBe(true)
    expect(fieldIds.filter((id: string) => anchors.has(id))).toEqual([])
  })

  it('gives the explainer no calculator, no year in its title and dated sources', () => {
    expect(explainer.interactiveTool).toBeUndefined()
    expect(explainer.metaTitle).not.toMatch(/20\d\d/)
    expect(explainer.updatedAt).toBe('2026-11-15')
    expect(explainer.provenance.lastVerified).toBe('2026-11-05')
    expect(explainer.officialSources.map((source: { url: string }) => source.url)).toEqual([
      servicePage, officialUrl, ordinance, booklet, onlineCoordination,
    ])
    for (const source of explainer.officialSources) expect(source.label).toContain('עודכן')
    expect(explainer.howTo.steps).toHaveLength(4)
    expect(explainer.howTo.totalTime).toBeUndefined()
    expect(explainer.relatedLinks.map((link: { to: string }) => link.to)).toContain('/templates/form-119')
    expect(explainer.relatedLinks.map((link: { to: string }) => link.to)).not.toContain('/blog/tuition-tax-credit-guide')
  })

  it('mirrors the page override in the route model, and its structured data says only what the page says', () => {
    const model = routeModel(computed, { value: true })
    expect(model.facts).toEqual(pageOverride.quick_facts.map((fact) => ({ label: fact.label, value: fact.value })))
    expect(model.jumps).toEqual(pageOverride.page_sections.map((entry) => ({ label: entry.name, href: `#${entry.id}` })))
    expect(model.sections).toEqual(pageOverride.page_sections.map((entry) => ({
      name: entry.name, id: `#${entry.id}`, description: entry.description,
    })))
    for (const entry of pageOverride.page_sections) expect(document.getElementById(entry.id), entry.id).not.toBeNull()

    expect(model.howTo.step).toHaveLength(4)
    expect(model.howTo.totalTime).toBeUndefined()
    expect(model.howTo.step[2].text).toContain('1.1 עד 31.12')
    expect(model.howTo.supply.map((entry: { name: string }) => entry.name).join(' ')).toContain('1,700 שעות')
    expect(model.article.headline).toBe(template.h1)
    expect(model.article.description).not.toMatch(/20\d\d|מדריך מקיף/)
    // The article names the images the page shows, in the page's order, by the URLs it loads.
    expect(model.article.image).toBe('https://assets.formy.co.il/br/img/shown-on-page.webp')
    // The page has no calculator, no online form and no refund promise.
    for (const keyword of model.keywords) expect(keyword).not.toMatch(/מחשבון|החזר מס|מקוון|דיגיטלי|אונליין/)
    expect(routeModel(computed, { value: false })).toMatchObject({ howTo: null, article: null })

    expect(routeSource).not.toMatch(/form119CredentialJsonLd|form119DatasetJsonLd|template-form-119-dataset-jsonld/)
    expect(routeSource).not.toContain('<ToolsDegreeCreditCalculator')
  })
})
