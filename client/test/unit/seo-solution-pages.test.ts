import { describe, expect, it } from 'vitest'
import { getSolutionPage, solutionPages } from '../../data/seo/solution-pages.js'

const hasHebrew = (value: unknown) => /[\u0590-\u05FF]/.test(String(value || ''))

describe('solution page SEO catalog', () => {
  it('has unique slugs and slash-tolerant lookup', () => {
    const slugs = solutionPages.map((page) => page.slug)

    expect(new Set(slugs).size).toBe(slugs.length)
    expect(slugs).not.toContain('form-101')
    for (const slug of slugs) {
      expect(getSolutionPage(`/${slug}/`)?.slug).toBe(slug)
    }
  })

  it('keeps Form 101 exact intent on the canonical template page', () => {
    expect(getSolutionPage('form-101')).toBeNull()

    const hrPage = getSolutionPage('hr-forms-and-recruitment')
    expect(hrPage?.templateLinks?.some((link) => link.to === '/templates/form-101')).toBe(true)

    const form101Labels = solutionPages
      .flatMap((page) => page.templateLinks || [])
      .filter((link) => link.to === '/templates/form-101')
      .map((link) => link.label)

    expect(form101Labels.length).toBeGreaterThanOrEqual(3)
    for (const label of form101Labels) {
      expect(label, 'Form 101 internal anchor text').toMatch(/PDF|הורדה|חתימה/)
    }

    for (const page of solutionPages) {
      expect((page.templateLinks || []).map((link) => link.to), `${page.slug} template links`).not.toContain('/solutions/form-101')
    }
  })

  it('keeps solution template links focused on existing template surfaces', () => {
    const expectedLinksBySolution = {
      'digital-forms': [
        '/templates/form-101',
        '/templates/field-trip-permission-slip-form-template',
        '/templates/sales-lead-capture-form-template',
        '/templates/newsletter-subscription-and-updates-preferences-template',
      ],
      'online-form-builder': [
        '/templates/sales-lead-capture-form-template',
        '/templates/newsletter-subscription-and-updates-preferences-template',
        '/templates/employee-feedback-and-satisfaction-survey-template',
        '/templates',
      ],
      'customer-service-forms': [
        '/templates/customer-complaint-form-template',
        '/templates/customer-support-and-inquiry-form-template',
        '/templates/customer-feedback-and-survey-form-template',
        '/templates/product-return-and-exchange-form-template',
        '/templates/industries/customer_service_forms',
      ],
      'hr-forms-and-recruitment': [
        '/templates/form-101',
        '/templates/employee-performance-appraisal-form-template',
        '/templates/performance-evaluation-form-template',
        '/templates/industries/human_resources_forms',
      ],
    }

    for (const [slug, expectedLinks] of Object.entries(expectedLinksBySolution)) {
      const page = getSolutionPage(slug)
      const links = (page?.templateLinks || []).map((link) => link.to)

      for (const expectedLink of expectedLinks) {
        expect(links, `${slug} template links`).toContain(expectedLink)
      }
    }

    for (const page of solutionPages) {
      const links = (page.templateLinks || []).map((link) => link.to)

      expect(new Set(links).size, `${page.slug} duplicate template links`).toBe(links.length)
      for (const link of links) {
        expect(link, `${page.slug} template link`).toMatch(/^\/templates(?:\/|$)/)
      }
    }
  })

  it('keeps each solution page Hebrew-rich and indexable', () => {
    for (const page of solutionPages) {
      expect(page.slug, 'slug').toEqual(expect.stringMatching(/^[a-z0-9-]+$/))
      expect(hasHebrew(page.title), `${page.slug} title`).toBe(true)
      expect(hasHebrew(page.metaTitle), `${page.slug} metaTitle`).toBe(true)
      expect(hasHebrew(page.metaDescription), `${page.slug} metaDescription`).toBe(true)
      expect(hasHebrew(page.heroAlt), `${page.slug} heroAlt`).toBe(true)
      expect(page.sections?.length, `${page.slug} sections`).toBeGreaterThanOrEqual(2)
      expect(page.faqs?.length, `${page.slug} faqs`).toBeGreaterThanOrEqual(2)

      for (const faq of page.faqs || []) {
        expect(hasHebrew(faq.question), `${page.slug} faq question`).toBe(true)
        expect(hasHebrew(faq.answer), `${page.slug} faq answer`).toBe(true)
      }
    }
  })
})
