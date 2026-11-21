import * as Vue from 'vue'
import { describe, expect, it } from 'vitest'

import integrationMetaHe from '../../data/integrations/meta.he.js'
import { getIntegrationFaqs } from '../../data/seo/integration-faqs.js'
import { stripBidiMarks } from '../../lib/bidi.js'
import { featurePageComposables, ldJsonBlocksOf, pageHeadInputs } from '../support/page-setup-head'

// The coordinator's rulings of 20 Nov 2026 (12:11, 12:25 and 18:04): the bidi marks that keep Latin runs in order on
// screen never reach text a machine reads. These pages build their FAQPage from answers that carry such marks, so
// each one strips them on the way into the JSON-LD. The page's own setup runs here with its composables stubbed, and
// every ld+json block it hands to useHead is checked (the pattern of form-analytics-jsonld.test.ts).
const MARKS = /[\u200E\u200F\u202A-\u202E\u2066-\u2069]/

async function ldJsonBlocks(file: string, composables: Record<string, unknown>) {
  return ldJsonBlocksOf(await pageHeadInputs(file, composables))
}

const featurePage = featurePageComposables

function expectNoMarks(blocks: Array<{ key: string, json: string }>, faqKey: string) {
  expect(blocks.map(block => block.key)).toContain(faqKey)
  for (const block of blocks) {
    expect(() => JSON.parse(block.json), block.key).not.toThrow()
    expect(block.json, block.key).not.toMatch(MARKS)
  }
}

describe('stripBidiMarks', () => {
  it('removes every bidi mark and control, and nothing else', () => {
    expect(stripBidiMarks('Zapier,\u200F Make,\u200F n8n')).toBe('Zapier, Make, n8n')
    expect(stripBidiMarks('https://hooks.slack.com/\u200E')).toBe('https://hooks.slack.com/')
    expect(stripBidiMarks('\u2068x\u2069 \u202Ay\u202C')).toBe('x y')
    expect(stripBidiMarks('בלי Make.\u200F מה')).toBe('בלי Make. מה')
    expect(stripBidiMarks(null)).toBe('')
  })
})

describe('FAQPage structured data carries no bidi marks', () => {
  it('/features/slack-integration', async () => {
    expectNoMarks(await ldJsonBlocks('pages/features/slack-integration.vue', featurePage), 'sl-faq-jsonld')
  })

  it('/features/zapier-make-integration', async () => {
    const blocks = await ldJsonBlocks('pages/features/zapier-make-integration.vue', featurePage)
    expectNoMarks(blocks, blocks.find(block => block.json.includes('"FAQPage"'))?.key ?? 'faq')
  })

  // Every guide that has an FAQPage, the Make guide among them.
  const guides = Object.keys(integrationMetaHe).filter(slug => getIntegrationFaqs(slug).length)
  it.each(guides)('/integrations/%s', async (slug) => {
    const blocks = await ldJsonBlocks('pages/integrations/[slug].vue', {
      useRoute: () => ({ params: { slug }, path: `/integrations/${slug}` }),
      useAppDirection: () => ({ direction: Vue.ref('rtl'), isRtl: Vue.ref(true) }),
      useRequestEvent: () => undefined,
      setResponseStatus: () => {},
    })
    expectNoMarks(blocks, 'integration-faq-jsonld')
  })

  it('includes the Make guide, whose answers carry a mark', () => {
    expect(guides).toContain('how-to-connect-your-form-with-make')
    expect(getIntegrationFaqs('how-to-connect-your-form-with-make').some(faq => MARKS.test(faq.answer))).toBe(true)
  })
})
