import { describe, expect, it } from 'vitest'
import { prepareTemplateCatalog } from '../../composables/query/useTemplates.js'
import fieldFallbacks from '../../data/templates/field-fallbacks.json'
import industries from '../../data/forms/templates/industries.json'
import types from '../../data/forms/templates/types.json'

// An API template's tags are replaced from field-fallbacks.json's
// catalog_metadata (data/templates/README.md, "The template content"). The
// 2026-11-05 hub noindex (docs/seo/decision-log/2026-11-05-helpful-content-template-hub-noindex.md)
// untagged these templates from hubs they do not belong to.
const UNTAGGED_INDUSTRIES: Record<string, string[]> = {
  'residents-meeting-protocol-form-template': ['charity_forms'],
  'committee-election-protocol-form-template': ['charity_forms'],
  'garbage-collection-form-template': ['charity_forms'],
  'account-statement-request-form-template': ['insurance_forms', 'customer_service_forms'],
  'patient-satisfaction-survey-template': ['customer_service_forms'],
  'donor-feedback-and-satisfaction-survey-template': ['customer_service_forms', 'healthcare_forms'],
  'alumni-feedback-and-suggestions-form-template': ['customer_service_forms'],
  'employee-feedback-and-satisfaction-survey-template': ['customer_service_forms'],
  'job-application-form-template': ['customer_service_forms'],
  'hardware-or-software-purchase-request-form-template': ['ecommerce_forms'],
  'political-petition-form-template': ['education_forms'],
  'legal-petition-form-template': ['education_forms'],
  'workplace-incident-report-form-template': ['healthcare_forms'],
  'beneficiary-assistance-application-form-template': ['healthcare_forms', 'insurance_forms'],
  'volunteer-application-form-template': ['healthcare_forms'],
  'transaction-dispute-resolution-form-template': ['insurance_forms'],
  'activepieces-lead-capture-automation-template': ['it_forms'],
  'alumni-yearbook-submission-form-template': ['photography_forms'],
  'joint-account-opening-form-template': ['services_forms'],
  'clothing-and-goods-donation-form-template': ['services_forms'],
  // The 2026-11-05 hub merges (docs/seo/decision-log/2026-11-05-helpful-content-template-hub-merges.md):
  // a proxied template the merge would leave off its hub's target, retagged with it.
  'product-review-template': ['advertising_forms'],
}

const UNTAGGED_TYPES: Record<string, string[]> = {
  'form-119': ['request_forms'],
  'form-1345': ['request_forms'],
  'form-1346': ['request_forms'],
  'form-135': ['request_forms'],
  'form-501': ['request_forms'],
  'form-5329': ['request_forms'],
  'donation-form-template': ['event_registration_forms'],
  'event-sponsorship-proposal-form-template': ['event_registration_forms'],
  'artist-booking-inquiry-form-template': ['event_registration_forms'],
  'venue-rental-request-form-template': ['event_registration_forms'],
  'film-or-movie-screening-request-form-template': ['event_registration_forms'],
  'alumni-travel-interest-survey-template': ['event_registration_forms'],
  'interactive-feedback-qr-scan-form-template': ['event_registration_forms'],
  // The 2026-11-05 hub merges: the customer complaint template's only type merges away.
  'customer-complaint-form-template': ['complaint_forms'],
}

const metadataOf = (slug: string): Record<string, string[]> => (fieldFallbacks as Record<string, any>)[slug]?.catalog_metadata ?? {}

// The API record as the upstream catalog proxies it: the tags from before the untag.
const upstreamRecord = (slug: string, overrides: Record<string, unknown> = {}) => ({
  id: 7000,
  slug,
  name: slug,
  creator_id: null,
  types: [...(metadataOf(slug).types ?? ['survey_templates']), ...(UNTAGGED_TYPES[slug] ?? [])],
  industries: [...(metadataOf(slug).industries ?? ['business_forms']), ...(UNTAGGED_INDUSTRIES[slug] ?? [])],
  ...overrides,
})

describe('catalog_metadata retags an API template in the catalog', () => {
  it('names only industries and types the taxonomy has', () => {
    for (const [slug, entry] of Object.entries(fieldFallbacks as Record<string, any>)) {
      for (const industry of entry.catalog_metadata?.industries ?? []) {
        expect(Object.keys(industries), `${slug}: ${industry}`).toContain(industry)
      }
      for (const type of entry.catalog_metadata?.types ?? []) {
        expect(Object.keys(types), `${slug}: ${type}`).toContain(type)
      }
    }
  })

  it.each(Object.keys(UNTAGGED_INDUSTRIES))('%s leaves the hubs it was untagged from', (slug) => {
    const [record] = prepareTemplateCatalog([upstreamRecord(slug)])

    expect(record.industries).toEqual(metadataOf(slug).industries)
    expect(record.industries.length).toBeGreaterThan(0)
    for (const hub of UNTAGGED_INDUSTRIES[slug]) expect(record.industries).not.toContain(hub)
  })

  it.each(Object.keys(UNTAGGED_TYPES))('%s leaves the type hubs it was untagged from', (slug) => {
    const [record] = prepareTemplateCatalog([upstreamRecord(slug)])

    expect(record.types).toEqual(metadataOf(slug).types)
    expect(record.types.length).toBeGreaterThan(0)
    for (const hub of UNTAGGED_TYPES[slug]) expect(record.types).not.toContain(hub)
  })

  it('applies to a proxied record and leaves a template a user authored alone', () => {
    const slug = 'patient-satisfaction-survey-template'
    const authored = upstreamRecord(slug, { creator_id: 42 })
    const proxied = upstreamRecord(slug, { creator_id: 42, from_prod: true })

    const [ownRecord, proxiedRecord] = prepareTemplateCatalog([authored, proxied])

    expect(ownRecord.industries).toEqual(authored.industries)
    expect(ownRecord.industries).toContain('customer_service_forms')
    expect(proxiedRecord.industries).toEqual(metadataOf(slug).industries)
  })

  it('changes only the tags: the record keeps its own image fields', () => {
    const slug = 'form-135'
    const record = upstreamRecord(slug, { image_url: '/img/templates/stock.jpg' })

    const [retagged] = prepareTemplateCatalog([record])

    expect(retagged.image_url).toBe('/img/templates/stock.jpg')
    expect(retagged).not.toHaveProperty('cover_image_url')
  })

  it('copies the override, so a caller cannot change the registry through a record', () => {
    const slug = 'job-application-form-template'
    const [record] = prepareTemplateCatalog([upstreamRecord(slug)])

    record.industries.push('customer_service_forms')

    expect(metadataOf(slug).industries).not.toContain('customer_service_forms')
  })
})
