import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { getSolutionPage, solutionPages } from '../../data/seo/solution-pages.js'

const hasHebrew = (value: unknown) => /[\u0590-\u05FF]/.test(String(value || ''))
const clientRoot = resolve(__dirname, '../..')
const read = (path: string) => readFileSync(resolve(clientRoot, path), 'utf8')

/** Width and height of a baseline or progressive JPEG, from its frame header. */
function jpegSize(bytes: Buffer) {
  expect(bytes.readUInt16BE(0)).toBe(0xFFD8)
  for (let offset = 2; offset + 9 <= bytes.length; offset += 2 + bytes.readUInt16BE(offset + 2)) {
    const marker = bytes.readUInt16BE(offset)
    if (marker === 0xFFC0 || marker === 0xFFC2) {
      return { width: bytes.readUInt16BE(offset + 7), height: bytes.readUInt16BE(offset + 5) }
    }
  }
  throw new Error('No SOF marker')
}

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

    // 2 since 2026-11-21: /solutions/google-forms-alternative, the third, merged into
    // /compare/google-forms, which keeps the same Form 101 link (google-forms-comparison.test.ts).
    expect(form101Labels.length).toBeGreaterThanOrEqual(2)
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

// The hero is the page's own (PageImageFigure, test/nuxt/page-heroes.spec.ts)
// or, without one, a product capture: the page reserves its box with the
// file's own size, offers modern copies through CaptureSources, loads it first
// as the LCP image, and names it in JSON-LD by the URL its img element loads
// (docs/seo/images/README.md).
describe('solution page hero', () => {
  it('gives each hero the real pixel size of its file', () => {
    for (const page of solutionPages) {
      expect(page.heroImage, `${page.slug} heroImage`).toMatch(/^\/img\/product\/[a-z0-9-]+\.jpg$/)
      const size = jpegSize(readFileSync(resolve(clientRoot, `public${page.heroImage}`)))
      expect({ width: page.heroImageWidth, height: page.heroImageHeight }, `${page.slug} hero size`).toEqual(size)
    }
  })

  it('shows the hero through CaptureSources as the prioritised LCP image, at its size', () => {
    const source = read('pages/solutions/[slug].vue')
    expect(source).toMatch(/<PageImageFigure\s+v-if="heroFigure"\s+:figure="heroFigure"\s+frame="hero"\s+eager\s*\/>\s*<picture v-else>/)
    const hero = source.match(/<picture v-else>\s*<CaptureSources\s+:jpg="page\.heroImage"\s+:sizes="heroSizes"\s*\/>\s*(<img\b[^>]*>)\s*<\/picture>/)
    expect(hero, 'hero picture with CaptureSources').toBeTruthy()
    // lg:col-span-5 of the max-w-7xl lg:grid-cols-12 lg:gap-14 grid inside lg:px-10, a
    // 4:3 frame. object-cover crops a 1554×978 capture to it, so that one draws about
    // 1.19 times the frame's width (597 = 501 × 1.19).
    expect(source).toContain("const HERO_FRAME_SIZES = '(min-width: 1360px) 501px, (min-width: 1024px) calc(41.67vw - 66px), calc(100vw - 2.5rem)'")
    expect(source).toContain("const HERO_CROPPED_SIZES = '(min-width: 1360px) 597px, (min-width: 1024px) calc(50vw - 78px), calc(120vw - 47px)'")
    expect(source).toContain('const heroSizes = page.heroImageWidth * 3 > page.heroImageHeight * 4 ? HERO_CROPPED_SIZES : HERO_FRAME_SIZES')
    for (const page of solutionPages) {
      // The cropped sizes hold for the 1554×978 aspect only; a hero of another
      // shape needs its own (4:3 fills the frame).
      const ratio = page.heroImageWidth / page.heroImageHeight
      expect([4 / 3, 1554 / 978].some((known) => Math.abs(ratio - known) < 0.001), `${page.slug} hero aspect`).toBe(true)
    }
    for (const attribute of [
      ':src="publicAssetUrl(page.heroImage)"',
      ':width="page.heroImageWidth"',
      ':height="page.heroImageHeight"',
      'loading="eager"',
      'fetchpriority="high"',
    ]) expect(hero![1], attribute).toContain(attribute)
    expect(source.match(/fetchpriority="high"/g)).toHaveLength(1)
  })

  it('names the hero, by the URL the page loads and at its size, as primaryImageOfPage', () => {
    const source = read('pages/solutions/[slug].vue')
    expect(source).toMatch(/const absoluteAsset = \(assetPath\) => \{\s+const url = publicAssetUrl\(assetPath\)\n/)
    expect(source).toMatch(/: \{\s+'@type': 'ImageObject',\s+url: absoluteAsset\(page\.heroImage\),\s+width: page\.heroImageWidth,\s+height: page\.heroImageHeight,\s+caption: page\.heroAlt,\s+\}\)\)/)
    expect(source).toContain('primaryImageOfPage: heroImageObject.value,')
  })
})
