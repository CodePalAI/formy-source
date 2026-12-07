import { existsSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import templateIndustries from '../../data/forms/templates/industries.json'
import templateTypes from '../../data/forms/templates/types.json'
import templateMetaHe from '../../data/forms/templates/meta.he.js'
import { TEMPLATE_CONTENT_ALIASES } from '../../lib/templates/template-content-aliases.js'
import {
  LEGACY_MARKETING_REDIRECTS,
  REDIRECTED_MARKETING_PATHS,
  STATIC_MARKETING_SITEMAP_ENTRIES,
} from '../../lib/seo/indexability-contract.js'

const clientRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const readClientFile = (relativePath: string) => readFileSync(resolve(clientRoot, relativePath), 'utf8')
const hasHebrew = (value: unknown) => /[\u0590-\u05FF]/.test(String(value || ''))
const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

describe('template Hebrew metadata source', () => {
  it('covers every type and industry label used by public template pages', () => {
    for (const slug of Object.keys(templateTypes)) {
      expect(hasHebrew(templateMetaHe.types?.[slug]?.name), `missing Hebrew type label for ${slug}`).toBe(true)
    }

    for (const slug of Object.keys(templateIndustries)) {
      expect(hasHebrew(templateMetaHe.industries?.[slug]?.name), `missing Hebrew industry label for ${slug}`).toBe(true)
    }
  })

  it('keeps no taxonomy entry or Hebrew copy for a hub that answers a 301', () => {
    // A merged hub leaves the taxonomy with its 301: a hub page that still
    // rendered could never be reached, and a template tagged with it would
    // link a redirect
    // (docs/seo/decision-log/2026-11-05-helpful-content-template-hub-merges.md).
    const taxonomies: Record<string, Record<string, unknown>> = { types: templateTypes, industries: templateIndustries }
    const meta = templateMetaHe as Record<string, Record<string, unknown> | undefined>
    const redirectedHubs = Object.keys(LEGACY_MARKETING_REDIRECTS)
      .map((path) => path.match(/^\/templates\/(types|industries)\/([^/]+)$/))
      .filter((match): match is RegExpMatchArray => match !== null)

    expect(redirectedHubs.length).toBeGreaterThan(0)
    for (const [path, family, slug] of redirectedHubs) {
      expect(Object.keys(taxonomies[family]), path).not.toContain(slug)
      expect(meta[family]?.[slug], path).toBeUndefined()
    }
  })

  it('features no redirected template on a hub', () => {
    // Every template list drops a redirected template, so a hub that features
    // one silently shows a card fewer, as auction_forms did until 2026-10-14.
    const redirected = new Set(REDIRECTED_MARKETING_PATHS)
    const featured = Object.entries({ types: templateMetaHe.types, industries: templateMetaHe.industries })
      .flatMap(([family, hubs]) => Object.entries(hubs ?? {}).flatMap(([hub, meta]: [string, any]) => (
        (meta?.featured_template_slugs ?? [])
          .filter((slug: string) => redirected.has(`/templates/${slug}`))
          .map((slug: string) => `${family}.${hub}: ${slug}`)
      )))

    expect(featured).toEqual([])
  })

  it('features on an industry hub only templates that have Hebrew content', () => {
    // A card renders only from a template's Hebrew content
    // (localizeTemplateCards), so a featured slug with none is a card the hub
    // never shows, and copy that names it promises a template the catalog
    // lacks: medical_device_forms featured product-defect-report-template and
    // described a product defect report until 2026-11-07. Only the industry
    // hub page reads the list.
    const contentDir = resolve(clientRoot, 'data/templates/content')
    const missing = Object.entries(templateMetaHe.industries ?? {}).flatMap(([hub, meta]: [string, any]) => (
      (meta?.featured_template_slugs ?? [])
        .filter((slug: string) => !existsSync(resolve(contentDir, `${slug}.json`)) && !Object.hasOwn(TEMPLATE_CONTENT_ALIASES, slug))
        .map((slug: string) => `${hub}: ${slug}`)
    ))

    expect(missing).toEqual([])
  })

  it('says under the heading what the legal and payment type hubs do not do', () => {
    // Helpful content audit, 2026-11: both are browse pages out of the index,
    // and their cards could read as legal drafting or as taking a payment.
    const types = templateMetaHe.types as Record<string, any>
    expect(types.legal_forms.scope_note.text).toContain('אינה נותנת ייעוץ משפטי')
    expect(types.payment_forms.scope_note.links.map((link: { to: string }) => link.to)).toContain('/features/payment-forms')
    // B8.2: a browse page given to a field that opens on a paid plan names
    // the plan before the cards.
    expect(types.file_upload_forms.scope_note.text).toContain('ממסלול לייט')
    expect(types.file_upload_forms.scope_note.links.map((link: { to: string }) => link.to)).toContain('/features/file-upload')
    for (const [slug, meta] of Object.entries(types)) {
      for (const link of meta?.scope_note?.links ?? []) {
        expect(link.label?.trim().length, slug).toBeGreaterThan(0)
        expect(link.to, slug).toMatch(/^(\/[a-z0-9/_-]+|https:\/\/\S+)$/)
      }
    }
    expect(readClientFile('pages/templates/types/[slug].vue')).toContain('currentType.scope_note')
  })

  it('keeps the HTML sitemap on the live metadata source', () => {
    const htmlSitemapSource = readClientFile('pages/sitemap.vue')

    expect(htmlSitemapSource).toContain("~/data/forms/templates/meta.he.js")
    expect(htmlSitemapSource).not.toContain("~/data/forms/templates/meta.he.json")
  })

  it('keeps integration HTML sitemap labels on the Hebrew metadata source', () => {
    const htmlSitemapSource = readClientFile('pages/sitemap.vue')

    expect(htmlSitemapSource).toContain("~/data/integrations/meta.he.js")
    expect(htmlSitemapSource).toContain('meta.card_title || meta.h1')
  })

  it('keeps static HTML sitemap labels aligned with the indexability contract', () => {
    const htmlSitemapSource = readClientFile('pages/sitemap.vue')

    for (const entry of STATIC_MARKETING_SITEMAP_ENTRIES) {
      const labelPattern = new RegExp(`['"]${escapeRegExp(entry.url)}['"]:\\s*['"]([^'"]+)['"]`)
      const label = htmlSitemapSource.match(labelPattern)?.[1]

      expect(hasHebrew(label), `missing Hebrew static sitemap label for ${entry.url}`).toBe(true)
    }
  })

  it('keeps the HR category linked to the canonical Form 101 template', () => {
    expect(templateIndustries.human_resources_forms.slug).toBe('human_resources_forms')
    const hrMeta = templateMetaHe.industries?.human_resources_forms

    expect(hasHebrew(hrMeta?.meta_title), 'HR category meta title').toBe(true)
    expect(hasHebrew(hrMeta?.meta_description), 'HR category meta description').toBe(true)
    expect(hasHebrew(hrMeta?.description), 'HR category description').toBe(true)
    expect(hrMeta?.featured_template_slugs?.slice(0, 6)).toEqual([
      'form-101',
      'employee-onboarding-form-template',
      'hr-policy-acknowledgment-form-template',
      'leave-request-form-template',
      'employee-performance-appraisal-form-template',
      'employee-feedback-and-satisfaction-survey-template',
    ])
  })

  it('keeps GSC-adjacent absence and leave type hubs SEO-enriched', () => {
    const expectedFeaturedByType = {
      absence_reporting_forms: [
        'employee-absence-report-template',
        'sick-leave-reporting-form-template',
        'student-absence-note-template',
      ],
      leave_forms: [
        'annual-leave-request-template',
        'vacation-request-form-template',
        'sick-leave-reporting-form-template',
      ],
    }

    for (const [slug, featuredSlugs] of Object.entries(expectedFeaturedByType)) {
      const typeMeta = templateMetaHe.types?.[slug]

      expect(hasHebrew(typeMeta?.meta_title), `${slug} meta title`).toBe(true)
      expect(hasHebrew(typeMeta?.meta_description), `${slug} meta description`).toBe(true)
      expect(hasHebrew(typeMeta?.description), `${slug} description`).toBe(true)
      expect(typeMeta?.featured_template_slugs?.slice(0, featuredSlugs.length), `${slug} featured templates`).toEqual(featuredSlugs)
    }
  })

  it('keeps the customer-service industry hub SEO-enriched', () => {
    const customerServiceMeta = templateMetaHe.industries?.customer_service_forms

    expect(hasHebrew(customerServiceMeta?.meta_title), 'customer service industry meta title').toBe(true)
    expect(hasHebrew(customerServiceMeta?.meta_description), 'customer service industry meta description').toBe(true)
    expect(hasHebrew(customerServiceMeta?.description), 'customer service industry description').toBe(true)
    expect(customerServiceMeta?.featured_template_slugs?.slice(0, 4)).toEqual([
      'customer-support-and-inquiry-form-template',
      'customer-complaint-form-template',
      'customer-feedback-and-survey-form-template',
      'product-return-and-exchange-form-template',
    ])
  })

  it('keeps newly surfaced page hubs SEO-enriched', () => {
    const purchaseOrderMeta = templateMetaHe.types?.purchase_order_forms

    expect(hasHebrew(purchaseOrderMeta?.meta_title), 'purchase order type meta title').toBe(true)
    expect(hasHebrew(purchaseOrderMeta?.meta_description), 'purchase order type meta description').toBe(true)
    expect(hasHebrew(purchaseOrderMeta?.description), 'purchase order type description').toBe(true)
    expect(purchaseOrderMeta?.featured_template_slugs?.slice(0, 4)).toEqual([
      'purchase-order-form-template',
      'hardware-or-software-purchase-request-form-template',
      'vendor-registration-form-template',
    ])
  })

  it('keeps the pharmacy hub to the clinics position', () => {
    // Out of the index since the 2026-11 helpful content audit. Formy has no
    // template written for pharmacies, and since 2026-11-07 no template carries
    // the tag: the prescription example for a private clinic is a healthcare
    // card only, so the hub shows its empty state. It features no clinic
    // templates, and its description says what the prescription example is
    // without placing it on the hub.
    const pharmacyMeta = templateMetaHe.industries?.pharmacy_forms

    expect(pharmacyMeta?.featured_template_slugs).toBeUndefined()
    expect(pharmacyMeta?.meta_description).toContain('ב-Formy אין תבניות שנכתבו לבתי מרקחת')
    expect(pharmacyMeta?.meta_description).toContain('Formy הוא בונה טפסים כללי')
    expect(pharmacyMeta?.description).toContain('דוגמה לטופס של מרפאה פרטית')
    expect(pharmacyMeta?.description).not.toContain('בעמוד הזה')
    expect(JSON.stringify(pharmacyMeta)).not.toMatch(/מינון|בין-תרופתיות|אלרגיות|חידוש מרשמים/)
    expect(pharmacyMeta?.seo_content?.guideLinks?.map(link => link.to)).toEqual(['/solutions/forms-for-clinics'])
  })

  it('keeps the insurance hub to agents and fleets, with no clinic intake', () => {
    // The patient's health insurance details came from a template retired on
    // 2026-11-05; the clinics' administrative registration lives on their own pages.
    const insuranceMeta = templateMetaHe.industries?.insurance_forms

    expect(JSON.stringify(insuranceMeta)).not.toMatch(/מרפא|מטופל|ביטוח בריאות/)
  })

  // The NDA template is a form that collects the details for an agreement,
  // with no agreement wording and no signature field; a hub that links it
  // says so.
  it('calls the NDA template a details form on every hub that links it', () => {
    const ndaPath = '/templates/non-disclosure-agreement-nda-request-template'
    const links = (['types', 'industries'] as const).flatMap(group => Object.entries(templateMetaHe[group] || {})
      .flatMap(([slug, entry]: [string, any]) => (entry?.seo_content?.templateLinks || entry?.templateLinks || [])
        .filter((link: { to: string }) => link.to === ndaPath)
        .map((link: { label: string }) => [`${group}.${slug}`, link.label])))
    expect(links).toContainEqual(['industries.defense_forms', 'טופס פרטים להסכם סודיות (NDA)'])
    for (const [hub, label] of links) expect(label, hub).toBe('טופס פרטים להסכם סודיות (NDA)')
  })

  it('states the clinics position on the healthcare hub', () => {
    // The clinics record's fix 4 (helpful content audit 2026-11): a template
    // is not approval to collect medical information in it.
    const healthcareMeta = templateMetaHe.industries?.healthcare_forms

    expect(healthcareMeta?.meta_description).toContain('Formy הוא בונה טפסים כללי')
    expect(healthcareMeta?.meta_description).toContain('אינה אישור לאסוף בה מידע רפואי')
    expect(healthcareMeta?.description).toContain('בנתונים פיקטיביים בלבד')
    expect(healthcareMeta?.seo_content?.guideLinks?.map(link => link.to)).toEqual(['/solutions/forms-for-clinics'])
  })
})
