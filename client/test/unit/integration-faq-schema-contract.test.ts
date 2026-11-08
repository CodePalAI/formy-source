import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import templateMetaHe from '../../data/forms/templates/meta.he.js'
import integrationMetaHe from '../../data/integrations/meta.he.js'
import { PUBLISHED_INTEGRATION_SLUGS } from '../../lib/seo/indexability-contract.js'
import {
  INDUSTRY_HUB_GUIDE_SLUGS,
  hasIndustryHubGuide,
  industryHubFaqs,
  industryHubPageFaqs,
  loadIndustryHubGuideSource,
} from '../../lib/templates/industry-hub-guide.js'
import {
  INTEGRATION_FAQ_SOURCE_COMPONENTS,
  getIntegrationFaqs,
  integrationFaqs,
} from '../../data/seo/integration-faqs.js'

/**
 * GEN-SCHEMA. Two page families rendered a visible FAQ accordion that emitted no FAQPage
 * JSON-LD, so the Q&A was readable by humans and invisible to search and answer engines.
 *
 * 1. /integrations/* - the curated Hebrew article bodies hand-write their FAQ as
 *    static <dl>/<dt>/<dd> markup, so pages/integrations/[slug].vue had no array to build
 *    FAQPage from and simply never emitted one.
 *
 * 2. /templates/industries/* - the JSON-LD read `industry.seo_content.faqs`, but the
 *    curated FAQs then lived at the top level of the industry entry (`industry.faqs`),
 *    which is what the visible accordion renders. The guard expression was always
 *    undefined, so the block returned '' on every industry page that had a FAQ to show.
 *    The fix read `industry.faqs` alone, and so missed the FAQ the page's own seo_content
 *    section shows: human resources, the one indexable hub with a FAQ and no guide, keeps
 *    its questions there (found by the helpful content audit, 2026-11-05). The JSON-LD now
 *    reads every FAQ the page shows, in the page's order (industryHubPageFaqs).
 *
 * Verified on production 2026-08-15: all eight /integrations/* URLs then live and all three industry
 * pages carrying curated FAQs rendered the questions in HTML with no FAQPage node.
 *
 * Google requires that FAQPage answers are visible on the page. Because the integration
 * strings are duplicated out of markup rather than rendered from data, the first test below
 * pins every question and answer to the component it claims to describe: change the markup
 * without changing the data (or vice versa) and the build fails.
 */

const root = fileURLToPath(new URL('../../', import.meta.url))

const readComponent = (fileName: string) =>
  readFileSync(join(root, 'components/pages/integrations', fileName), 'utf8')

// Collapse markup and whitespace so the comparison survives the inline <span dir="ltr">
// wrappers the RTL bodies use around Latin product names.
const stripMarkup = (value: string) =>
  value
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

describe('integration FAQ JSON-LD mirrors the visible accordion', () => {
  const slugs = Object.keys(integrationFaqs)

  it('covers every published integration guide', () => {
    const published = new Set(PUBLISHED_INTEGRATION_SLUGS)
    expect(slugs.filter((slug) => published.has(slug)).sort()).toEqual([...published].sort())
    // Beyond the published set, only an `unlisted` guide (meta.he.js) carries
    // a FAQ, ready for the day it is listed.
    for (const slug of slugs.filter((slug) => !published.has(slug))) {
      expect(integrationMetaHe[slug]?.unlisted, `${slug} has a FAQ but is neither published nor an unlisted guide`).toBe(true)
    }
    expect(Object.keys(INTEGRATION_FAQ_SOURCE_COMPONENTS).sort()).toEqual(slugs.sort())
  })

  it.each(slugs)('%s: every question and answer is rendered on the page', (slug) => {
    const fileName = INTEGRATION_FAQ_SOURCE_COMPONENTS[slug]
    const rendered = stripMarkup(readComponent(fileName))
    const faqs = integrationFaqs[slug]

    expect(faqs.length, `${slug} should declare at least two Q&A`).toBeGreaterThanOrEqual(2)

    for (const faq of faqs) {
      expect(faq.question.length, `${slug} has an empty question`).toBeGreaterThan(10)
      expect(faq.answer.length, `${slug} has an empty answer`).toBeGreaterThan(20)
      expect(
        rendered.includes(faq.question),
        `${fileName} no longer renders the question "${faq.question}" - update data/seo/integration-faqs.js together with the markup`,
      ).toBe(true)
      expect(
        rendered.includes(faq.answer),
        `${fileName} no longer renders the answer to "${faq.question}" - update data/seo/integration-faqs.js together with the markup`,
      ).toBe(true)
    }
  })

  it('emits FAQPage from that data on the integration route', () => {
    const page = readFileSync(join(root, 'pages/integrations/[slug].vue'), 'utf8')
    expect(page).toContain('getIntegrationFaqs')
    expect(page).toContain("'@type': 'FAQPage'")
    expect(page, 'FAQPage needs a stable #faq anchor').toContain('#faq')
  })

  it('returns nothing for a slug with no curated FAQ', () => {
    expect(getIntegrationFaqs('how-to-connect-a-tool-we-do-not-publish')).toEqual([])
    expect(getIntegrationFaqs('')).toEqual([])
    expect(getIntegrationFaqs(undefined)).toEqual([])
  })
})

describe('JSON-LD blocks are dropped rather than emitted empty', () => {
  /**
   * useHead renders `innerHTML: ''` as an empty application/ld+json script tag, which
   * structured-data parsers report as a syntax error. Verified on production 2026-08-15:
   * 50 of the 61 /templates/industries/* URLs shipped one, because the FAQ block returned
   * '' for every industry with no curated FAQ.
   *
   * Any page that registers a JSON-LD builder which can return '' must filter the entry
   * out before handing it to useHead.
   */
  const pagesWithConditionalJsonLd = [
    'pages/templates/industries/[slug].vue',
    'pages/templates/types/[slug].vue',
    'pages/integrations/[slug].vue',
  ]

  it.each(pagesWithConditionalJsonLd)('%s filters empty JSON-LD entries', (relativePath) => {
    const src = readFileSync(join(root, relativePath), 'utf8')

    expect(
      src.includes('filter((entry) => entry.innerHTML)'),
      `${relativePath} must drop empty JSON-LD entries instead of emitting an empty script tag`,
    ).toBe(true)

    // The builders must stay outside the head entry so the filter can see their value.
    expect(
      /innerHTML: computed\(/.test(src),
      `${relativePath} should reference a named computed, not build JSON-LD inline in the head entry`,
    ).toBe(false)
  })
})

describe('template industry FAQ JSON-LD reads every FAQ the hub shows', () => {
  const industries = Object.entries(templateMetaHe.industries ?? {}) as Array<[string, any]>
  // What pages/templates/industries/[slug].vue shows on a hub without a guide:
  // the category's FAQ (TemplateCategorySeoContent), then its seo_content section's.
  const shownOnPage = (entry: any) => [...(entry?.faqs || []), ...(entry?.seo_content?.faqs || [])]
  const slugsWithFaqs = industries
    .filter(([slug, entry]) => !hasIndustryHubGuide(slug) && shownOnPage(entry).length > 0)
    .map(([slug]) => slug)

  it('still has industry hubs whose FAQ the JSON-LD describes', async () => {
    // Guards against this suite silently passing because the data moved or emptied.
    // On a hub with a guide the JSON-LD reads the guide's FAQ, so those count too.
    // Since the 2026-11-05 hub merges no industry has a top-level FAQ: aerospace and
    // plastics, the last two, merged
    // (docs/seo/decision-log/2026-11-05-helpful-content-template-hub-merges.md).
    // The FAQs left outside the guides are in seo_content.
    const guides = await Promise.all(INDUSTRY_HUB_GUIDE_SLUGS.map((slug) => loadIndustryHubGuideSource(slug)))
    const guidesWithFaqs = guides.filter((guide) => industryHubFaqs(guide).length > 0)
    expect(guidesWithFaqs.length).toBeGreaterThan(0)
    expect(slugsWithFaqs).toContain('human_resources_forms')
  })

  it.each(slugsWithFaqs)('%s: the JSON-LD names every question the page shows, word for word', (slug) => {
    const entry = templateMetaHe.industries[slug]
    expect(industryHubPageFaqs({ industry: entry })).toEqual(shownOnPage(entry))
  })

  it('describes only the guide FAQ on a hub with a guide, as the page shows only that', async () => {
    const guide = await loadIndustryHubGuideSource(INDUSTRY_HUB_GUIDE_SLUGS[0])
    const industry = {
      faqs: [{ question: 'שאלה של הקטגוריה', answer: 'תשובה של הקטגוריה' }],
      seo_content: { faqs: [{ question: 'שאלה של המדריך הישן', answer: 'תשובה של המדריך הישן' }] },
    }
    expect(industryHubFaqs(guide).length).toBeGreaterThan(0)
    expect(industryHubPageFaqs({ guide, industry })).toEqual(industryHubFaqs(guide))
  })

  it('builds the FAQPage from that list', () => {
    const page = readFileSync(join(root, 'pages/templates/industries/[slug].vue'), 'utf8')
    const faqBuilder = page.slice(page.indexOf('const industryFaqJsonLd'), page.indexOf('useHead({'))

    expect(faqBuilder, 'industryFaqJsonLd must be defined before useHead').not.toBe('')
    expect(faqBuilder).toContain('industryHubPageFaqs({ guide: hubGuide.value, industry: industry.value })')
  })

  it('renders the arrays it describes, in the same order', () => {
    const component = readFileSync(
      join(root, 'components/pages/templates/TemplateCategorySeoContent.vue'),
      'utf8',
    )
    expect(component, 'the visible accordion must read category.faqs').toContain('props.category?.faqs')
    const page = readFileSync(join(root, 'pages/templates/industries/[slug].vue'), 'utf8')
    const template = page.slice(0, page.indexOf('<script'))
    const categoryFaqAt = template.indexOf('<TemplateCategorySeoContent')
    const sectionFaqAt = template.indexOf('in seoContent.faqs"')
    expect(categoryFaqAt).toBeGreaterThan(-1)
    expect(sectionFaqAt, 'the seo_content section must render seoContent.faqs after the category FAQ')
      .toBeGreaterThan(categoryFaqAt)
  })
})
