import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { pathIsInSitemapExclude } from '../../lib/seo/indexability-contract.js'
import { buildTemplateSitemapEntries } from '../../lib/templates/template-sitemap-entries.js'
import { buildTemplateDetailSitemapEntry } from '../../sitemap.js'
import { ownTemplateContentHe } from '../support/template-content.js'

const clientRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const readClientFile = (relativePath: string) => readFileSync(resolve(clientRoot, relativePath), 'utf8')

const affectedIndexedTemplateSlugs = [
  'customer-complaint-form-template',
  'newsletter-subscription-and-updates-preferences-template',
  'tutoring-request-form-template',
  'student-enrollment-application-form-template',
  'healthcare-provider-feedback-form-template',
  'health-declaration-form-template',
  'form-135',
]

describe('buildTemplateSitemapEntries', () => {
  it('includes affected template pages from their content files', () => {
    const entries = buildTemplateSitemapEntries({ templateContent: ownTemplateContentHe })
    const labelsByUrl = new Map(entries.map((entry) => [entry.url, entry.label]))

    // Since 2026-11-26 the translated skeletons among them are noindexed and
    // out of the sitemap (NOINDEXED_TEMPLATES); the rest must still be listed.
    const stillIndexed = affectedIndexedTemplateSlugs.filter((slug) => !pathIsInSitemapExclude(`/templates/${slug}`))
    expect(stillIndexed.length).toBeGreaterThanOrEqual(3)
    for (const templateSlug of affectedIndexedTemplateSlugs.filter((slug) => !stillIndexed.includes(slug))) {
      expect(labelsByUrl.has(`/templates/${templateSlug}`), templateSlug).toBe(false)
    }
    for (const templateSlug of stillIndexed) {
      const templateUrl = `/templates/${templateSlug}`

      expect(labelsByUrl.get(templateUrl), templateUrl).toEqual(expect.stringMatching(/\S/))
      expect(entries.filter((entry) => entry.url === templateUrl), templateUrl).toHaveLength(1)
    }

    expect(labelsByUrl.get('/templates/form-101')).toBe('טופס 101 להורדה PDF להדפסה')
    expect(labelsByUrl.has('/templates/product-inquiry-and-quote-request-form-template-1')).toBe(false)
    expect(pathIsInSitemapExclude('/templates/product-inquiry-and-quote-request-form-template-1')).toBe(true)
  })

  it('prioritizes Form 101 in the XML sitemap crawl hints', () => {
    expect(buildTemplateDetailSitemapEntry('form-101', '2026-05-18T00:00:00.000Z')).toEqual({
      url: '/templates/form-101',
      changefreq: 'weekly',
      priority: 0.9,
      lastmod: '2026-05-18T00:00:00.000Z',
    })

    expect(buildTemplateDetailSitemapEntry('client-inquiry-service-request-form-template', '2026-05-18T00:00:00.000Z')).toEqual({
      url: '/templates/client-inquiry-service-request-form-template',
      changefreq: 'monthly',
      priority: 0.8,
      lastmod: '2026-05-18T00:00:00.000Z',
    })
  })

  it('prioritizes every built government-form landing page consistently', () => {
    for (const slug of ['form-101', 'form-116', 'form-119', 'form-135', 'form-250', 'form-501', 'form-1345', 'form-1346', 'form-5329', 'form-6101']) {
      expect(buildTemplateDetailSitemapEntry(slug, '2026-05-18T00:00:00.000Z')).toEqual({
        url: `/templates/${slug}`,
        changefreq: 'weekly',
        priority: 0.9,
        lastmod: '2026-05-18T00:00:00.000Z',
      })
    }
  })

  it('keeps the Form 101 page wired for download and how-to rich results', () => {
    const templatePageSource = readClientFile('pages/templates/[slug].vue')

    expect(templatePageSource).toContain('DownloadAction')
    expect(templatePageSource).toContain('DigitalDocument')
    expect(templatePageSource).toContain('CreateAction')
    expect(templatePageSource).toContain('hasPart')
    expect(templatePageSource).toContain('temporalCoverage')
    expect(templatePageSource).toContain('טופס 101 בקצרה')
    expect(templatePageSource).toContain('form101QuickFacts')
    expect(templatePageSource).toContain('מקבלי קצבת פנסיה')
    expect(templatePageSource).toContain('טופס 101 2026')
    expect(templatePageSource).toContain('https://www.gov.il/he/service/itc101')
    expect(templatePageSource).toContain('https://www.kolzchut.org.il/he/טופס_101')
    expect(templatePageSource).toContain('https://www.gov.il/BlobFolder/service/itc101/he/Service_Pages_Income_tax_annual-report-2024_itc101.pdf')
    expect(templatePageSource).toContain('template-form-101-howto-jsonld')
    expect(templatePageSource).toContain('איך למלא טופס 101')
    expect(templatePageSource).toContain('עבודה נוספת או קצבה: איפה מקבלים את נקודות הזיכוי')
    expect(templatePageSource).toContain('אילו מסמכים לצרף לטופס 101')
    expect(templatePageSource).toContain('נקודות זיכוי בטופס 101')
    expect(templatePageSource).toContain('טופס 101 PDF להדפסה')
  })

  it('keeps exact Form 101 anchor text in crawlable template surfaces', () => {
    expect(readClientFile('pages/templates/index.vue')).toContain("label: 'טופס 101 להורדה PDF'")
    expect(readClientFile('components/pages/templates/TemplatePageFooter.vue')).toContain("label: 'טופס 101 PDF להורדה'")
  })
})