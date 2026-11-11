import { describe, expect, it } from 'vitest'
import { createMemoryHistory, createRouter } from 'vue-router'

import {
  canonicalMarketingLocation,
  canonicalTemplateSlug,
  CONSOLIDATED_TEMPLATE_SLUGS,
  isConsolidatedTemplateSlug,
  isRetiredTemplateSlug,
  LEGACY_MARKETING_REDIRECTS,
  normalizeInternalNavigationRef,
  resolveInternalNavigationRef,
  withoutConsolidatedTemplates,
} from '../../lib/seo/internal-ref.js'
import {
  PRUNED_TEMPLATE_INDUSTRY_PATHS,
  PRUNED_TEMPLATE_TYPE_PATHS,
  RETIRED_MARKETING_PATHS,
} from '../../lib/seo/indexability-contract.js'
import { getLocalTemplates } from '../support/template-content.js'

describe('SEO internal ref handling', () => {
  it.each([
    ['https://formy.co.il/?ref=pricing_enterprise', '/'],
    ['https://formy.co.il/pricing?ref=features_white_label', '/pricing'],
    ['https://formy.co.il/templates?ref=solution_digital-forms', '/templates'],
    [
      'https://formy.co.il/templates/types/payment_forms?ref=features_payment_forms',
      '/templates/types/payment_forms',
    ],
    [
      'https://formy.co.il/templates/contact-form-template?ref=features_form_analytics',
      '/templates/client-inquiry-service-request-form-template',
    ],
    [
      'https://formy.co.il/templates/donation-form-template-for-online-fundraising?ref=features_form_analytics',
      '/templates/donation-form-template',
    ],
    [
      'https://formy.co.il/templates/international-job-application-form-template?ref=solution_lead-generation-forms',
      '/templates/job-application-form-template',
    ],
    [
      'https://formy.co.il/templates/warehouse-inventory-check-in-template?ref=features_payment_forms_related',
      '/templates/warehouse-inventory-check-in-form-template',
    ],
    [
      'https://formy.co.il/templates/types/quiz_forms?ref=features_quiz_builder',
      '/templates/types/quiz_forms',
    ],
    ['https://formy.co.il/integrations?ref=features_crm_integration_related', '/integrations'],
  ])('builds a clean permanent-redirect target for %s', (url, expected) => {
    expect(canonicalMarketingLocation(url)).toBe(expected)
  })

  it('preserves non-ref query parameters when cleaning a marketing URL', () => {
    expect(
      canonicalMarketingLocation(
        'https://formy.co.il/pricing?utm_source=google&ref=features_x&yearly=true',
      ),
    ).toBe('/pricing?utm_source=google&yearly=true')
  })

  it('hands a partner or referral credit over in the fragment, never in the canonical URL', () => {
    expect(canonicalMarketingLocation('https://formy.co.il/?ref=partner_example')).toBe('/#ref=partner_example')
    expect(canonicalMarketingLocation('https://formy.co.il/pricing?utm_source=x&ref=Referral_K7M2Q9'))
      .toBe('/pricing?utm_source=x#ref=referral_k7m2q9')
    expect(canonicalMarketingLocation(
      'https://formy.co.il/templates/donation-form-template-for-online-fundraising?ref=partner_example',
    )).toBe('/templates/donation-form-template#ref=partner_example')
    // An anchor the visitor asked for wins; a CTA ref or a repeated ref carries nothing.
    expect(canonicalMarketingLocation('https://formy.co.il/pricing?ref=partner_example#org-quote')).toBe('/pricing#org-quote')
    expect(canonicalMarketingLocation('https://formy.co.il/pricing?ref=home_hero')).toBe('/pricing')
    expect(canonicalMarketingLocation('https://formy.co.il/pricing?ref=partner_a&ref=partner_b')).toBe('/pricing')
    expect(canonicalMarketingLocation('https://formy.co.il/pricing?ref=partner')).toBe('/pricing')
  })

  it('consolidates a legacy template in one hop even without a ref', () => {
    expect(
      canonicalMarketingLocation(
        'https://formy.co.il/templates/donation-form-template-for-online-fundraising?utm_source=email',
      ),
    ).toBe('/templates/donation-form-template?utm_source=email')
  })

  it('leaves functional and noindex ref parameters alone', () => {
    expect(canonicalMarketingLocation('https://formy.co.il/verify?ref=SUB-9')).toBeNull()
    expect(canonicalMarketingLocation('https://formy.co.il/login?ref=features_x')).toBeNull()
    expect(canonicalMarketingLocation('https://formy.co.il/templates/my-templates?ref=dashboard')).toBeNull()
    expect(canonicalMarketingLocation('https://formy.co.il/forms/public-form/?ref=answer')).toBeNull()
    for (const path of ['/_nuxt/', '/html/head/title', '/*', '/forms']) {
      expect(canonicalMarketingLocation(`https://formy.co.il${path}`)).toBeNull()
    }
    expect(canonicalMarketingLocation('https://formy.co.il//external.example/?ref=x')).toBeNull()
  })

  it('normalizes trailing slashes and strips attribution in one hop for every legacy destination', () => {
    for (const [source, destination] of Object.entries(LEGACY_MARKETING_REDIRECTS)) {
      expect(canonicalMarketingLocation(`https://formy.co.il${source}/?ref=internal&utm_source=email`))
        .toBe(`${destination}?utm_source=email`)
    }
    expect(canonicalMarketingLocation('https://formy.co.il/pricing/')).toBe('/pricing')
    expect(canonicalMarketingLocation('https://formy.co.il/templates/types/quiz_forms/?ref=internal'))
      .toBe('/templates/types/quiz_forms')
    expect(canonicalMarketingLocation('https://formy.co.il/pricing?yearly=true')).toBeNull()
    expect(canonicalMarketingLocation('https://formy.co.il/templates?search=contact')).toBeNull()
  })

  it('strips a ref and a trailing slash from every noindexed template hub in one hop', () => {
    // A noindexed hub stays live as a browse page, so its links still carry
    // refs; the clean URL is the one its canonical names.
    expect(PRUNED_TEMPLATE_TYPE_PATHS.length).toBeGreaterThan(0)
    expect(PRUNED_TEMPLATE_INDUSTRY_PATHS.length).toBeGreaterThan(0)
    for (const path of [...PRUNED_TEMPLATE_TYPE_PATHS, ...PRUNED_TEMPLATE_INDUSTRY_PATHS]) {
      expect(canonicalMarketingLocation(`https://formy.co.il${path}/?ref=internal&utm_source=email`), path)
        .toBe(`${path}?utm_source=email`)
      expect(canonicalMarketingLocation(`https://formy.co.il${path}?ref=partner_example`), path)
        .toBe(`${path}#ref=partner_example`)
      expect(canonicalMarketingLocation(`https://formy.co.il${path}`), path).toBeNull()
    }
  })

  it('keeps internal attribution in history state without changing the href', async () => {
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [{ path: '/pricing', name: 'pricing', component: {} }],
    })

    const target = { name: 'pricing', state: { ref: 'features_form_analytics_final' } }
    expect(router.resolve(target).href).toBe('/pricing')

    await router.push(target)
    expect(
      resolveInternalNavigationRef({ historyState: router.options.history.state }),
    ).toBe('features_form_analytics_final')
  })

  it('accepts only bounded internal source identifiers and prefers legacy query state', () => {
    expect(normalizeInternalNavigationRef('solution_forms-for-clinics')).toBe(
      'solution_forms-for-clinics',
    )
    expect(normalizeInternalNavigationRef('not a valid ref')).toBeNull()
    expect(
      resolveInternalNavigationRef({
        queryRef: 'legacy_query',
        historyState: { ref: 'router_state' },
      }),
    ).toBe('legacy_query')
  })
})

// GSC "Page with redirect" grew to 285 URLs because catalog listings rendered a
// card for every consolidated template slug. Each href was a permanent redirect
// to a template that was already on the same page, so Googlebot re-discovered
// and re-crawled the 301 on every pass while the duplicate card added nothing.
describe('consolidated template slugs', () => {
  it('derives exactly the template-to-template entries of the redirect contract', () => {
    const expected = Object.entries(LEGACY_MARKETING_REDIRECTS)
      .filter(([source, destination]) => source.startsWith('/templates/')
        && destination.startsWith('/templates/'))
      .map(([source]) => source.slice('/templates/'.length))
      .sort()

    expect([...CONSOLIDATED_TEMPLATE_SLUGS].sort()).toEqual(expected)
    expect(CONSOLIDATED_TEMPLATE_SLUGS.length).toBeGreaterThan(0)
  })

  it('resolves every consolidated slug to a destination that serves 200', () => {
    for (const slug of CONSOLIDATED_TEMPLATE_SLUGS) {
      const canonical = canonicalTemplateSlug(slug)

      expect(isConsolidatedTemplateSlug(slug)).toBe(true)
      expect(canonical).not.toBe(slug)
      // No chains: the destination must itself be a terminal template page, so
      // a rewritten link never costs a second hop.
      expect(isConsolidatedTemplateSlug(canonical)).toBe(false)
      expect(canonicalMarketingLocation(`https://formy.co.il/templates/${slug}`))
        .toBe(`/templates/${canonical}`)
    }
  })

  it('leaves ordinary slugs untouched', () => {
    // A synthetic slug, so this stays true as the redirect table grows.
    const ordinary = 'not-a-consolidated-template-slug'
    expect(canonicalTemplateSlug(ordinary)).toBe(ordinary)
    expect(isConsolidatedTemplateSlug(ordinary)).toBe(false)
    expect(isConsolidatedTemplateSlug(undefined)).toBe(false)
  })

  it('drops consolidated entries from a catalog list and passes anything else through', () => {
    const ordinary = 'not-a-consolidated-template-slug'
    const consolidated = 'donation-form-template-for-online-fundraising'
    expect(isConsolidatedTemplateSlug(consolidated)).toBe(true)

    const list = [
      { slug: ordinary },
      { slug: consolidated },
      { slug: `${ordinary}-2` },
    ]

    expect(withoutConsolidatedTemplates(list).map(({ slug }) => slug)).toEqual([
      ordinary,
      `${ordinary}-2`,
    ])
    expect(withoutConsolidatedTemplates(undefined)).toBeUndefined()
  })

  it('drops retired templates from a catalog list, though the API still serves their records', () => {
    const retired = RETIRED_MARKETING_PATHS
      .filter((path) => path.startsWith('/templates/'))
      .map((path) => path.slice('/templates/'.length))
    expect(retired.length).toBeGreaterThan(0)

    const ordinary = 'not-a-retired-template-slug'
    for (const slug of retired) {
      expect(isRetiredTemplateSlug(slug)).toBe(true)
      expect(withoutConsolidatedTemplates([{ slug: ordinary }, { slug }]).map((template) => template.slug))
        .toEqual([ordinary])
    }
    expect(isRetiredTemplateSlug(ordinary)).toBe(false)
    expect(isRetiredTemplateSlug(undefined)).toBe(false)
  })

  it('never lets a locally authored catalog entry claim a consolidated slug', () => {
    // Local templates (content files with a `fallback`) are merged straight into the gallery, the type hubs
    // and the industry hubs, so a consolidated slug here would re-create the
    // redirecting card the filter exists to remove.
    const localSlugs = getLocalTemplates().map((template) => template.slug)

    expect(localSlugs.filter((slug) => isConsolidatedTemplateSlug(slug))).toEqual([])
  })

  it('points every catalog-metadata related_templates slug at a page that serves 200', () => {
    // Related cards resolve `related_templates` through canonicalTemplateSlug,
    // so the rewritten slug must correspond to a real local/API template.
    const templates = getLocalTemplates()
    const knownSlugs = new Set(templates.map((template) => template.slug))

    for (const template of templates) {
      for (const related of template.related_templates || []) {
        const canonical = canonicalTemplateSlug(related)
        expect(isConsolidatedTemplateSlug(canonical)).toBe(false)
        if (knownSlugs.has(related)) expect(knownSlugs.has(canonical)).toBe(true)
      }
    }
  })
})
